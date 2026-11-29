/**
 * Pagination: breaks the laid-out lines into pages as Final Draft does
 * (brief, "Page parity"; findings, "Final Draft's default screenplay
 * format"). Space before an element is dropped at the top of a page. Scene
 * headings and shots stay with what follows them, and a transition with
 * what precedes it; a cue never ends a page. Action and dialogue prefer a
 * sentence end, and both parts are wrapped afresh. A split speech ends with
 * (MORE) and resumes under its cue with (CONT'D), and a speaker who returns
 * after action gets an automatic (CONT'D). Settings live in format.ts.
 */
import {
  CHARS_PER_INCH,
  CONTINUED,
  type Column,
  DUAL_FORMATS,
  ELEMENT_FORMATS,
  LINES_PER_INCH,
  MORE,
  PAGE,
  PAGINATION,
} from "./format.ts";
import { graphemeCount, type Layout, LayoutCache, type Line } from "./layout.ts";
import type { Element, ElementType } from "./model.ts";

// Repeated cues may use the rows between the page number and the body.
const CUE_ROWS_ABOVE = Math.ceil((PAGE.topMarginIn - PAGE.headerIn) * LINES_PER_INCH) - 1;

export type PageLineKind = "element" | "more" | "continued";

export interface PageLine extends Line {
  /** An element's own line, a (MORE), or a cue repeated after a split speech. */
  readonly kind: PageLineKind;
  /** The element shown; for (MORE), the dialogue it follows. */
  readonly element: number;
  /**
   * Lines down from the top margin, counting from 0. A repeated cue starts
   * above the first line; (MORE) may sit on the row after the last.
   */
  readonly row: number;
  /** The column of dual dialogue the line sits in, if any. */
  readonly column?: Column;
}

export interface Page {
  readonly number: number;
  readonly lines: readonly PageLine[];
}

export interface PaginateOptions {
  /** Body lines on a page: Final Draft's 54 unless a test or the parity tool asks for another. */
  readonly linesPerPage?: number;
  /**
   * Layouts kept from earlier runs. An editor passes the same cache on every
   * edit, so only changed elements are laid out again.
   */
  readonly layouts?: LayoutCache;
}

/** The number a page shows, or null on page 1. */
export function pageLabel(number: number): string | null {
  return number < PAGINATION.firstNumberShown ? null : `${number}${PAGINATION.numberSuffix}`;
}

export function paginate(elements: readonly Element[], options: PaginateOptions = {}): Page[] {
  const layouts = options.layouts ?? new LayoutCache();
  layouts.startRun();
  const blocks = toBlocks(elements);
  const pager = new Pager(
    elements,
    blocks,
    options.linesPerPage ?? PAGINATION.linesPerPage,
    layouts,
  );
  for (let i = 0; i < blocks.length; i++) pager.place(i);
  return pager.finish();
}

/** Part of an element: all of it, or what is left after a split. */
interface Piece {
  readonly index: number;
  readonly type: ElementType;
  readonly text: string;
  /** Where `text` starts in the element's own text. */
  readonly offset: number;
  readonly centred: boolean;
}

interface Speech {
  readonly cue: number;
  readonly items: readonly Piece[];
}

type Block =
  | { readonly kind: "single"; readonly piece: Piece }
  | { readonly kind: "speech"; readonly speech: Speech }
  | { readonly kind: "dual"; readonly left: Speech; readonly right: Speech };

function wholePiece(elements: readonly Element[], index: number): Piece {
  const element = elements[index] as Element;
  return { index, type: element.type, text: element.text, offset: 0, centred: !!element.centred };
}

/** Groups the elements: a cue with its parentheticals and dialogue is one speech. */
function toBlocks(elements: readonly Element[]): Block[] {
  const blocks: Block[] = [];
  const speechAt = (cue: number): Speech => {
    const items: Piece[] = [];
    let i = cue + 1;
    for (; i < elements.length; i++) {
      const element = elements[i] as Element;
      if (element.pageBreakBefore) break;
      if (element.type !== "parenthetical" && element.type !== "dialogue") break;
      items.push(wholePiece(elements, i));
    }
    return { cue, items };
  };
  let i = 0;
  while (i < elements.length) {
    if (elements[i]?.type !== "character") {
      blocks.push({ kind: "single", piece: wholePiece(elements, i) });
      i++;
      continue;
    }
    const left = speechAt(i);
    i = left.cue + left.items.length + 1;
    const next = elements[i];
    if (next?.type === "character" && next.dual && !next.pageBreakBefore) {
      const right = speechAt(i);
      i = right.cue + right.items.length + 1;
      blocks.push({ kind: "dual", left, right });
    } else {
      blocks.push({ kind: "speech", speech: left });
    }
  }
  return blocks;
}

/**
 * Cues that get an automatic (CONT'D): the same speaker again after action,
 * with nobody else speaking between, within one scene.
 */
export function automaticContinueds(elements: readonly Element[]): Set<number> {
  const cues = new Set<number>();
  let speaker: string | null = null;
  let interrupted = false;
  elements.forEach((element, index) => {
    if (element.type === "sceneHeading") {
      speaker = null;
    } else if (element.type === "character") {
      const name = (element.text.split("(")[0] as string).trim().toUpperCase();
      if (element.dual) {
        speaker = null;
      } else {
        if (name === speaker && interrupted && !hasContinued(element.text)) cues.add(index);
        speaker = name;
      }
      interrupted = false;
    } else if (element.type !== "parenthetical" && element.type !== "dialogue") {
      interrupted = true;
    }
  });
  return cues;
}

function hasContinued(cue: string): boolean {
  const straight = (text: string) => text.toUpperCase().replaceAll("’", "'");
  return straight(cue).includes(straight(CONTINUED));
}

/** Lays out a piece, with offsets into its element's whole text. */
function layoutPiece(layouts: LayoutCache, piece: Piece, column?: Column): Layout {
  const element: Element = piece.centred
    ? { type: piece.type, text: piece.text, centred: true }
    : { type: piece.type, text: piece.text };
  const layout = layouts.layout(element, column);
  if (piece.offset === 0) return layout;
  return {
    spaceBefore: layout.spaceBefore,
    lines: layout.lines.map((line) => ({
      ...line,
      start: line.start + piece.offset,
      end: line.end + piece.offset,
    })),
  };
}

interface Split {
  /** End of the first part, in the piece's text. */
  readonly end: number;
  /** Start of the second part. */
  readonly resume: number;
}

/**
 * Where a piece may split, first to last: after a sentence end, or at a line
 * break inside it. With `anyLine`, at any line of `layout` as well, for an
 * element too long for a page that has no sentence end to split at.
 */
function splitPoints(piece: Piece, layout: Layout, anyLine: boolean): Split[] {
  const points: Split[] = [];
  for (const match of piece.text.matchAll(/([.!?]+["'”’)\]]*)?(\s+)/g)) {
    const [whole, sentenceEnd, space] = match as unknown as [string, string | undefined, string];
    if (sentenceEnd === undefined && !space.includes("\n")) continue;
    const end = match.index + whole.length - space.length;
    const resume = match.index + whole.length;
    if (end > 0 && resume < piece.text.length) points.push({ end, resume });
  }
  if (anyLine) {
    for (const line of layout.lines.slice(1)) {
      const resume = line.start - piece.offset;
      const end = piece.text.slice(0, resume).trimEnd().length;
      if (end > 0 && !points.some((p) => p.resume === resume)) points.push({ end, resume });
    }
    points.sort((a, b) => a.end - b.end);
  }
  return points;
}

function head(piece: Piece, split: Split): Piece {
  return { ...piece, text: piece.text.slice(0, split.end) };
}

function tail(piece: Piece, split: Split): Piece {
  return { ...piece, text: piece.text.slice(split.resume), offset: piece.offset + split.resume };
}

/** A way to end a page partway through a speech, with what it places and leaves. */
interface SpeechCut {
  /**
   * Lines it puts on the page after the cue. (MORE) is not counted: Final
   * Draft sets it on the line below the last one (findings, "Pagination").
   */
  readonly height: number;
  readonly placed: readonly Piece[];
  readonly remainder: readonly Piece[];
}

/**
 * The ways a speech can end a page, from least placed to most: inside
 * dialogue at a sentence end, or between its parts, with at least two lines
 * of dialogue on the page and more of the speech to follow. Final Draft lets
 * a parenthetical end the page that way ("(beat)" then "(MORE)"; findings,
 * "Pagination").
 */
function speechCuts(
  layouts: LayoutCache,
  items: readonly Piece[],
  anyLine: boolean,
  column?: Column,
): SpeechCut[] {
  const cuts: SpeechCut[] = [];
  // A speech longer than a page must split somewhere, so the minimum relaxes.
  const min = anyLine ? 1 : PAGINATION.minSplitLines;
  let before = 0;
  // Final Draft puts at least `min` lines of dialogue above a (MORE).
  let dialogue = 0;
  items.forEach((piece, j) => {
    const layout = layoutPiece(layouts, piece, column);
    if (piece.type === "dialogue") {
      for (const split of splitPoints(piece, layout, anyLine)) {
        const first = layoutPiece(layouts, head(piece, split), column).lines.length;
        const rest = layoutPiece(layouts, tail(piece, split), column).lines.length;
        if (dialogue + first < min || first < min || rest < min) continue;
        cuts.push({
          height: before + first,
          placed: [...items.slice(0, j), head(piece, split)],
          remainder: [tail(piece, split), ...items.slice(j + 1)],
        });
      }
      dialogue += layout.lines.length;
    }
    if (j + 1 < items.length && dialogue >= min) {
      cuts.push({
        height: before + layout.lines.length,
        placed: items.slice(0, j + 1),
        remainder: items.slice(j + 1),
      });
    }
    before += layout.lines.length;
  });
  return cuts;
}

function firstIndex(block: Block): number {
  if (block.kind === "single") return block.piece.index;
  return block.kind === "speech" ? block.speech.cue : block.left.cue;
}

/** The ways a piece can split, from least placed to most, with the lines it puts first. */
function cuts(
  layouts: LayoutCache,
  piece: Piece,
  anyLine: boolean,
): { split: Split; first: number }[] {
  const layout = layoutPiece(layouts, piece);
  // An element longer than a page must split somewhere, so the minimum relaxes.
  const min = anyLine ? 1 : PAGINATION.minSplitLines;
  return splitPoints(piece, layout, anyLine)
    .map((split) => ({
      split,
      first: layoutPiece(layouts, head(piece, split)).lines.length,
      rest: layoutPiece(layouts, tail(piece, split)).lines.length,
    }))
    .filter(({ first, rest }) => first >= min && rest >= min);
}

class Pager {
  private readonly pages: Page[] = [];
  private lines: PageLine[] = [];
  private row = 0;
  private readonly continueds: Set<number>;
  private readonly elements: readonly Element[];
  private readonly blocks: readonly Block[];
  private readonly perPage: number;
  private readonly layouts: LayoutCache;
  /** `lead`'s answers this run, by block and whether keeps count: they do not depend on the row. */
  private readonly leads = new Map<number, number>();

  constructor(
    elements: readonly Element[],
    blocks: readonly Block[],
    perPage: number,
    layouts: LayoutCache,
  ) {
    this.elements = elements;
    this.blocks = blocks;
    this.perPage = perPage;
    this.layouts = layouts;
    this.continueds = automaticContinueds(elements);
  }

  private layout(piece: Piece, column?: Column): Layout {
    return layoutPiece(this.layouts, piece, column);
  }

  finish(): Page[] {
    if (this.row > 0 || this.pages.length === 0) this.newPage();
    return this.pages;
  }

  /** Places block `i`, keeping room for what must stay with it. */
  place(i: number): void {
    const block = this.blocks[i] as Block;
    if (this.breaksBefore(block) && this.row > 0) this.newPage();
    if (block.kind === "single") this.placeSingle(block.piece, i + 1);
    else if (block.kind === "speech") this.placeSpeech(block.speech, i + 1);
    else this.placeDual(block.left, block.right, i + 1);
  }

  /**
   * Rows the transitions from block `i` on need after what is `height`
   * lines tall: a transition never starts a page, so whatever comes before
   * it keeps room for it or moves on with it. A run that would fill more
   * than a page with it fits no page better, so then only the first counts.
   */
  private trailing(i: number, height: number): number {
    let first = 0;
    let rows = 0;
    for (let j = i; ; j++) {
      const next = this.blocks[j];
      if (next?.kind !== "single" || next.piece.type !== "transition" || this.breaksBefore(next)) {
        return rows;
      }
      const layout = this.layout(next.piece);
      rows += layout.spaceBefore + layout.lines.length;
      if (j === i) first = rows;
      if (height + rows > this.perPage) return first;
    }
  }

  /** Whether a piece is a scene heading or shot, which stays with block `next` after it. */
  private keepsWith(piece: Piece, next: number): boolean {
    const after = this.blocks[next];
    return (
      (piece.type === "sceneHeading" || piece.type === "shot") &&
      !!after &&
      !this.breaksBefore(after)
    );
  }

  private get room(): number {
    return this.perPage - this.row;
  }

  /** Space before an element, dropped at the top of a page. */
  private gap(spaceBefore: number): number {
    return this.row === 0 ? 0 : spaceBefore;
  }

  private newPage(): void {
    this.pages.push({ number: this.pages.length + 1, lines: this.lines });
    this.lines = [];
    this.row = 0;
  }

  private put(lines: readonly Line[], element: number, kind: PageLineKind, gap = 0): void {
    this.row += gap;
    for (const line of lines) this.lines.push({ ...line, kind, element, row: this.row++ });
  }

  /** A line cut is a last resort, but don't strand a heading or shot to get to it. */
  private mayCutAtLine(): boolean {
    if (this.row === 0) return true;
    const last = this.lines.at(-1);
    const type = last && this.elements[last.element]?.type;
    return type === "sceneHeading" || type === "shot";
  }

  /**
   * Places a piece before block `next`. A scene heading never ends a page,
   * so it keeps room for all that block needs to start there; a shot keeps
   * room for that block's start alone (findings, "Pagination").
   */
  private placeSingle(piece: Piece, next: number): void {
    const layout = this.layout(piece);
    const height = layout.lines.length;
    const keep = this.keepsWith(piece, next)
      ? this.kept(piece, height, next)
      : this.trailing(next, height);
    if (this.gap(layout.spaceBefore) + height + keep <= this.room) {
      this.put(layout.lines, piece.index, "element", this.gap(layout.spaceBefore));
      return;
    }
    if (piece.type === "action" && this.split(piece, layout, false, next)) return;
    if (height > this.perPage && this.mayCutAtLine() && this.split(piece, layout, true, next)) {
      return;
    }
    if (this.row > 0) {
      this.newPage();
      this.placeSingle(piece, next);
      return;
    }
    this.put(layout.lines, piece.index, "element");
  }

  /** Puts as much of a piece as fits, split at a sentence end (or any line), and the rest after. */
  private split(piece: Piece, layout: Layout, anyLine: boolean, next: number): boolean {
    const gap = this.gap(layout.spaceBefore);
    const cut = cuts(this.layouts, piece, anyLine)
      .filter(({ first }) => gap + first <= this.room)
      .at(-1);
    if (!cut) return false;
    this.put(this.layout(head(piece, cut.split)).lines, piece.index, "element", gap);
    this.newPage();
    this.placeSingle(tail(piece, cut.split), next);
    return true;
  }

  private breaksBefore(block: Block): boolean {
    return !!this.elements[firstIndex(block)]?.pageBreakBefore;
  }

  private cueLayout(cue: number, kind: PageLineKind, column?: Column): Layout {
    const { text: own, centred } = this.elements[cue] as Element;
    const append = (kind === "continued" || this.continueds.has(cue)) && !hasContinued(own);
    const input = (text: string) => ({
      type: "character" as const,
      text,
      ...(centred ? { centred } : {}),
    });
    if (column && append && own) {
      // Centre the authored name, not its automatic (CONT'D). The left
      // cue can use the gutter, but the suffix must not enter the right column.
      const { spaceBefore, lines } = this.layouts.layout(input(own), column);
      const last = lines.at(-1) as Line;
      const suffix = ` ${CONTINUED}`;
      const right = DUAL_FORMATS.right.character[column === "left" ? "left" : "right"];
      if (last.x + (graphemeCount(last.text) + suffix.length) / CHARS_PER_INCH <= right) {
        return {
          spaceBefore,
          lines: [...lines.slice(0, -1), { ...last, text: last.text + suffix }],
        };
      }
      const [mark] = this.layouts.layout(input(CONTINUED), column).lines;
      return {
        spaceBefore,
        lines: [...lines, { ...(mark as Line), start: own.length, end: own.length }],
      };
    }
    const layout = this.layouts.layout(input(append ? `${own} ${CONTINUED}` : own), column);
    if (!append) return layout;
    // A suffix shown after the cue is not part of its text.
    const clamp = (offset: number) => Math.min(offset, own.length);
    return {
      spaceBefore: layout.spaceBefore,
      lines: layout.lines.map((line) => ({
        ...line,
        start: clamp(line.start),
        end: clamp(line.end),
      })),
    };
  }

  /** Places a speech, keeping room for the transitions from block `next` on. */
  private placeSpeech(speech: Speech, next: number): void {
    let kind: PageLineKind = "element";
    let items = speech.items;
    for (;;) {
      const cue = this.cueLayout(speech.cue, kind);
      // A repeated cue normally fits above the body. Reserve body rows
      // for any extra lines rather than drawing into the page number.
      const above = kind === "continued" ? Math.min(CUE_ROWS_ABOVE, cue.lines.length) : 0;
      const cueRows = cue.lines.length - above;
      const gap = this.gap(cue.spaceBefore);
      const placeCue = () => {
        this.row -= above;
        this.put(cue.lines, speech.cue, kind, gap);
      };
      const itemLayouts = items.map((piece) => this.layout(piece));
      const height = itemLayouts.reduce((sum, layout) => sum + layout.lines.length, 0);
      const total = cueRows + height;
      const trailing = this.trailing(next, total);
      if (gap + total + trailing <= this.room) {
        placeCue();
        items.forEach((piece, j) => {
          this.put((itemLayouts[j] as Layout).lines, piece.index, "element");
        });
        return;
      }
      const fits = (cut: SpeechCut) => gap + cueRows + cut.height <= this.room;
      let cut = speechCuts(this.layouts, items, false).filter(fits).at(-1);
      if (!cut && total > this.perPage && this.mayCutAtLine()) {
        cut = speechCuts(this.layouts, items, true).filter(fits).at(-1);
      }
      if (!cut && this.row > 0) {
        this.newPage();
        continue;
      }
      if (!cut) {
        placeCue();
        items.forEach((piece, j) => {
          this.put((itemLayouts[j] as Layout).lines, piece.index, "element");
        });
        return;
      }
      placeCue();
      for (const piece of cut.placed) this.put(this.layout(piece).lines, piece.index, "element");
      const last = cut.placed.at(-1) as Piece;
      this.put(
        [{ start: 0, end: 0, text: MORE, x: ELEMENT_FORMATS.character.left }],
        last.index,
        "more",
      );
      this.newPage();
      items = cut.remainder;
      kind = "continued";
    }
  }

  /** A dual dialogue block: two speeches side by side, kept together, before block `next`. */
  private placeDual(left: Speech, right: Speech, next: number): void {
    const columns = (
      [
        [left, "left"],
        [right, "right"],
      ] as const
    ).map(([speech, column]) => {
      const cue = this.cueLayout(speech.cue, "element", column);
      const lines = [
        ...cue.lines.map((line) => ({ line, element: speech.cue })),
        ...speech.items.flatMap((piece) =>
          this.layout(piece, column).lines.map((line) => ({ line, element: piece.index })),
        ),
      ];
      return { column, spaceBefore: cue.spaceBefore, lines };
    });
    const height = Math.max(...columns.map((column) => column.lines.length));
    const spaceBefore = columns[0]?.spaceBefore ?? 0;
    const trailing = this.trailing(next, height);
    if (this.gap(spaceBefore) + height + trailing > this.room && this.row > 0) this.newPage();
    this.row += this.gap(spaceBefore);
    const top = this.row;
    for (const { column, lines } of columns) {
      lines.forEach(({ line, element }, k) => {
        this.lines.push({ ...line, kind: "element", element, row: top + k, column });
      });
    }
    this.lines.sort((a, b) => a.row - b.row || a.x - b.x);
    this.row = top + height;
  }

  /**
   * Rows a heading or shot `height` lines tall keeps for block `next`: a
   * heading all that block needs to start on the page, that block's own
   * keeps included, unless they fill more than a page with it, which no
   * page would hold better; a shot that block's start alone.
   */
  private kept(piece: Piece, height: number, next: number): number {
    if (piece.type === "sceneHeading") {
      const chain = this.lead(next, true);
      if (height + chain <= this.perPage) return chain;
    }
    return this.lead(next, false);
  }

  /**
   * Rows block `i` needs at the foot of a page to start there: its space
   * before and the least it can put on the page. With `keeps`, also what it
   * keeps there: a transition after it, or what follows a heading or shot.
   */
  private lead(i: number, keeps: boolean): number {
    const key = i * 2 + (keeps ? 1 : 0);
    const known = this.leads.get(key);
    if (known !== undefined) return known;
    if (keeps) {
      // A heading keeps what the block after it keeps, so a run of headings
      // (an outline) chains. Measure the run from its far end, each heading
      // once, rather than recurse down it.
      const chains = (j: number) => {
        const block = this.blocks[j];
        return (
          block?.kind === "single" &&
          block.piece.type === "sceneHeading" &&
          this.keepsWith(block.piece, j + 1)
        );
      };
      let end = i;
      while (chains(end) && !this.leads.has((end + 1) * 2 + 1)) end++;
      for (let j = end; j > i; j--) this.lead(j, true);
    }
    const rows = this.measureLead(i, keeps);
    this.leads.set(key, rows);
    return rows;
  }

  private measureLead(i: number, keeps: boolean): number {
    const block = this.blocks[i] as Block;
    const trailing = (height: number) => (keeps ? this.trailing(i + 1, height) : 0);
    if (block.kind === "single") {
      const { piece } = block;
      const layout = this.layout(piece);
      const whole = layout.lines.length;
      if (whole > this.perPage) {
        const cut = cuts(this.layouts, piece, true)[0];
        if (cut) return layout.spaceBefore + cut.first;
      }
      if (keeps && this.keepsWith(piece, i + 1)) {
        return layout.spaceBefore + whole + this.kept(piece, whole, i + 1);
      }
      const cut = piece.type === "action" ? cuts(this.layouts, piece, false)[0] : undefined;
      return (
        layout.spaceBefore +
        Math.min(whole + trailing(whole), cut?.first ?? Number.POSITIVE_INFINITY)
      );
    }
    if (block.kind === "speech") {
      const cue = this.cueLayout(block.speech.cue, "element");
      const whole = block.speech.items.reduce(
        (sum, piece) => sum + this.layout(piece).lines.length,
        0,
      );
      const cut = speechCuts(
        this.layouts,
        block.speech.items,
        cue.lines.length + whole > this.perPage,
      )[0];
      return (
        cue.spaceBefore +
        cue.lines.length +
        Math.min(
          whole + trailing(cue.lines.length + whole),
          cut?.height ?? Number.POSITIVE_INFINITY,
        )
      );
    }
    const height = (speech: Speech, column: Column) =>
      this.cueLayout(speech.cue, "element", column).lines.length +
      speech.items.reduce((sum, piece) => sum + this.layout(piece, column).lines.length, 0);
    const tallest = Math.max(height(block.left, "left"), height(block.right, "right"));
    return ELEMENT_FORMATS.character.spaceBefore + tallest + trailing(tallest);
  }
}
