import {
  CONTINUED,
  type Column,
  ELEMENT_FORMATS,
  LINES_PER_INCH,
  MORE,
  PAGE,
  PAGINATION,
  straightApostrophes,
} from "./format.ts";
import { type Layout, LayoutCache, type Line } from "./layout.ts";
import type { Element, ElementType } from "./model.ts";
import {
  AT_ANY_LINE,
  AT_SENTENCE_ENDS,
  type Block,
  firstIndex,
  layoutPiece,
  type Piece,
  type PieceCut,
  pieceCuts,
  type Speech,
  type SpeechCut,
  speechCuts,
  toBlocks,
} from "./paginate-cuts.ts";

const ROWS_BETWEEN_NUMBER_AND_BODY =
  Math.ceil((PAGE.topMarginIn - PAGE.headerIn) * LINES_PER_INCH) - 1;

const MORE_LINE: Line = { start: 0, end: 0, text: MORE, x: ELEMENT_FORMATS.character.left };

export type PageLineKind = "element" | "more" | "continued";

export interface PageLine extends Line {
  readonly kind: PageLineKind;
  readonly element: number;
  readonly row: number;
  readonly column?: Column;
}

export interface Page {
  readonly number: number;
  readonly lines: readonly PageLine[];
}

export interface PaginateOptions {
  readonly linesPerPage?: number;
  readonly layouts?: LayoutCache;
}

export function pageLabel(number: number): string | null {
  return number < PAGINATION.firstNumberShown ? null : `${number}${PAGINATION.numberSuffix}`;
}

export interface ForcedStart {
  readonly page: number;
  readonly element: number;
}

export function forcedPageStarts(
  elements: readonly Element[],
  pages: readonly Page[],
): ForcedStart[] {
  const starts: ForcedStart[] = [];
  for (let p = 1; p < pages.length; p++) {
    const { number, lines } = pages[p] as Page;
    const first = lines[0];
    if (
      first?.kind === "element" &&
      first.start === 0 &&
      elements[first.element]?.pageBreakBefore
    ) {
      starts.push({ page: number, element: first.element });
    }
  }
  return starts;
}

export function paginate(elements: readonly Element[], options: PaginateOptions = {}): Page[] {
  const layouts = options.layouts ?? new LayoutCache();
  layouts.startRun();
  const perPage = options.linesPerPage ?? PAGINATION.linesPerPage;
  return new Pager({ elements, blocks: toBlocks(elements), layouts, perPage }).paginate();
}

interface Run {
  readonly elements: readonly Element[];
  readonly blocks: readonly Block[];
  readonly layouts: LayoutCache;
  readonly perPage: number;
}

const STRAIGHT_CONTINUED = straightApostrophes(CONTINUED);

function hasContinued(cue: string): boolean {
  return straightApostrophes(cue.toUpperCase()).includes(STRAIGHT_CONTINUED);
}

class Keeps {
  private readonly elements: readonly Element[];
  private readonly blocks: readonly Block[];
  private readonly layouts: LayoutCache;
  private readonly perPage: number;
  private readonly starts = new Map<number, number>();
  private readonly startsWithKeeps = new Map<number, number>();

  constructor({ elements, blocks, layouts, perPage }: Run) {
    this.elements = elements;
    this.blocks = blocks;
    this.layouts = layouts;
    this.perPage = perPage;
  }

  breaksBefore(block: Block): boolean {
    return !!this.elements[firstIndex(block)]?.pageBreakBefore;
  }

  transitionRows(from: number, height: number): number {
    let first = 0;
    let rows = 0;
    for (let j = from; ; j++) {
      const next = this.blocks[j];
      if (next?.kind !== "single" || next.piece.type !== "transition" || this.breaksBefore(next)) {
        return rows;
      }
      const layout = layoutPiece(this.layouts, next.piece);
      rows += layout.spaceBefore + layout.lines.length;
      if (j === from) first = rows;
      if (height + rows > this.perPage) return first;
    }
  }

  keptAfter(type: ElementType, height: number, next: number): number {
    if (!this.keepsWith(type, next)) return this.transitionRows(next, height);
    if (type === "sceneHeading") {
      const chain = this.rowsToStartWithKeeps(next);
      if (height + chain <= this.perPage) return chain;
    }
    return this.rowsToStart(next);
  }

  private keepsWith(type: ElementType, next: number): boolean {
    const after = this.blocks[next];
    return (type === "sceneHeading" || type === "shot") && !!after && !this.breaksBefore(after);
  }

  private rowsToStart(i: number): number {
    const known = this.starts.get(i);
    if (known !== undefined) return known;
    const rows = this.measureStart(i, () => 0);
    this.starts.set(i, rows);
    return rows;
  }

  private rowsToStartWithKeeps(i: number): number {
    const known = this.startsWithKeeps.get(i);
    if (known !== undefined) return known;
    const headingChains = (j: number) => {
      const block = this.blocks[j];
      return (
        block?.kind === "single" &&
        block.piece.type === "sceneHeading" &&
        this.keepsWith("sceneHeading", j + 1)
      );
    };
    let end = i;
    while (headingChains(end) && !this.startsWithKeeps.has(end + 1)) end++;
    for (let j = end; j > i; j--) this.rowsToStartWithKeeps(j);
    const { type } = this.elements[firstIndex(this.blocks[i] as Block)] as Element;
    const rows = this.measureStart(i, (height) => this.keptAfter(type, height, i + 1));
    this.startsWithKeeps.set(i, rows);
    return rows;
  }

  private measureStart(i: number, kept: (height: number) => number): number {
    const block = this.blocks[i] as Block;
    if (block.kind === "single") {
      const { piece } = block;
      const layout = layoutPiece(this.layouts, piece);
      const whole = layout.lines.length;
      const overlong =
        whole > this.perPage ? pieceCuts(this.layouts, piece, AT_ANY_LINE)[0] : undefined;
      if (overlong) return layout.spaceBefore + overlong.headLines;
      const cut =
        piece.type === "action" ? pieceCuts(this.layouts, piece, AT_SENTENCE_ENDS)[0] : undefined;
      return (
        layout.spaceBefore +
        Math.min(whole + kept(whole), cut?.headLines ?? Number.POSITIVE_INFINITY)
      );
    }
    if (block.kind === "speech") {
      const cue = this.layouts.layout(this.elements[block.speech.cue] as Element);
      const whole = block.speech.items.reduce(
        (sum, piece) => sum + layoutPiece(this.layouts, piece).lines.length,
        0,
      );
      const height = cue.lines.length + whole;
      const rule = height > this.perPage ? AT_ANY_LINE : AT_SENTENCE_ENDS;
      const cut = speechCuts(this.layouts, block.speech.items, rule)[0];
      return (
        cue.spaceBefore +
        cue.lines.length +
        Math.min(whole + kept(height), cut?.linesAfterCue ?? Number.POSITIVE_INFINITY)
      );
    }
    const tallest = Math.max(
      this.columnHeight(block.left, "left"),
      this.columnHeight(block.right, "right"),
    );
    return ELEMENT_FORMATS.character.spaceBefore + tallest + kept(tallest);
  }

  private columnHeight(speech: Speech, column: Column): number {
    return speech.items.reduce(
      (sum, piece) => sum + layoutPiece(this.layouts, piece, column).lines.length,
      this.layouts.layout(this.elements[speech.cue] as Element, column).lines.length,
    );
  }
}

class Pager {
  private readonly pages: Page[] = [];
  private lines: PageLine[] = [];
  private row = 0;
  private readonly elements: readonly Element[];
  private readonly blocks: readonly Block[];
  private readonly layouts: LayoutCache;
  private readonly perPage: number;
  private readonly keeps: Keeps;

  constructor(run: Run) {
    this.elements = run.elements;
    this.blocks = run.blocks;
    this.layouts = run.layouts;
    this.perPage = run.perPage;
    this.keeps = new Keeps(run);
  }

  paginate(): Page[] {
    for (let i = 0; i < this.blocks.length; i++) this.place(this.blocks[i] as Block, i + 1);
    if (this.row > 0 || this.pages.length === 0) this.newPage();
    return this.pages;
  }

  private place(block: Block, next: number): void {
    if (this.keeps.breaksBefore(block) && this.row > 0) this.newPage();
    if (block.kind === "single") this.placeSingle(block.piece, next);
    else if (block.kind === "speech") this.placeSpeech(block.speech, next);
    else this.placeDual(block.left, block.right, next);
  }

  private layout(piece: Piece, column?: Column): Layout {
    return layoutPiece(this.layouts, piece, column);
  }

  private get room(): number {
    return this.perPage - this.row;
  }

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

  private mayCutAtAnyLine(height: number): boolean {
    if (height <= this.perPage) return false;
    if (this.row === 0) return true;
    const last = this.lines.at(-1);
    const type = last && this.elements[last.element]?.type;
    return type === "sceneHeading" || type === "shot";
  }

  private placeSingle(piece: Piece, next: number): void {
    const layout = this.layout(piece);
    const height = layout.lines.length;
    const gap = this.gap(layout.spaceBefore);
    if (gap + height + this.keeps.keptAfter(piece.type, height, next) <= this.room) {
      this.put(layout.lines, piece.index, "element", gap);
      return;
    }
    const cut = this.singleCut(piece, gap, height);
    if (cut) {
      this.put(this.layout(cut.head).lines, piece.index, "element", gap);
      this.newPage();
      this.placeSingle(cut.tail, next);
    } else if (this.row > 0) {
      this.newPage();
      this.placeSingle(piece, next);
    } else {
      this.put(layout.lines, piece.index, "element");
    }
  }

  private singleCut(piece: Piece, gap: number, height: number): PieceCut | undefined {
    const fits = (cut: PieceCut) => gap + cut.headLines <= this.room;
    const atSentenceEnd =
      piece.type === "action"
        ? pieceCuts(this.layouts, piece, AT_SENTENCE_ENDS).findLast(fits)
        : undefined;
    if (atSentenceEnd || !this.mayCutAtAnyLine(height)) return atSentenceEnd;
    return pieceCuts(this.layouts, piece, AT_ANY_LINE).findLast(fits);
  }

  private continuedCue(cue: Element): Layout {
    if (hasContinued(cue.text)) return this.layouts.layout(cue);
    const { spaceBefore, lines } = this.layouts.layout({
      ...cue,
      text: `${cue.text} ${CONTINUED}`,
    });
    const end = cue.text.length;
    return {
      spaceBefore,
      lines: lines.map((line) =>
        line.end <= end ? line : { ...line, start: Math.min(line.start, end), end },
      ),
    };
  }

  private placeSpeech(speech: Speech, next: number): void {
    const character = this.elements[speech.cue] as Element;
    let kind: PageLineKind = "element";
    let items = speech.items;
    for (;;) {
      const cue =
        kind === "continued" ? this.continuedCue(character) : this.layouts.layout(character);
      const rowsAboveBody =
        kind === "continued" ? Math.min(ROWS_BETWEEN_NUMBER_AND_BODY, cue.lines.length) : 0;
      const cueRows = cue.lines.length - rowsAboveBody;
      const gap = this.gap(cue.spaceBefore);
      const itemLayouts = items.map((piece) => this.layout(piece));
      const height = itemLayouts.reduce((sum, layout) => sum + layout.lines.length, 0);
      const total = cueRows + height;
      let cut: SpeechCut | undefined;
      if (gap + total + this.keeps.transitionRows(next, total) > this.room) {
        cut = this.speechCut(items, gap + cueRows, total);
        if (!cut && this.row > 0) {
          this.newPage();
          continue;
        }
      }
      this.row -= rowsAboveBody;
      this.put(cue.lines, speech.cue, kind, gap);
      if (!cut) {
        items.forEach((piece, j) => {
          this.put((itemLayouts[j] as Layout).lines, piece.index, "element");
        });
        return;
      }
      for (const piece of cut.placed) this.put(this.layout(piece).lines, piece.index, "element");
      this.put([MORE_LINE], (cut.placed.at(-1) as Piece).index, "more");
      this.newPage();
      items = cut.remainder;
      kind = "continued";
    }
  }

  private speechCut(items: readonly Piece[], above: number, total: number): SpeechCut | undefined {
    const fits = (cut: SpeechCut) => above + cut.linesAfterCue <= this.room;
    const atSentenceEnd = speechCuts(this.layouts, items, AT_SENTENCE_ENDS).findLast(fits);
    if (atSentenceEnd || !this.mayCutAtAnyLine(total)) return atSentenceEnd;
    return speechCuts(this.layouts, items, AT_ANY_LINE).findLast(fits);
  }

  private dualColumn(speech: Speech, column: Column) {
    const cue = this.layouts.layout(this.elements[speech.cue] as Element, column);
    const lines = [
      ...cue.lines.map((line) => ({ line, element: speech.cue })),
      ...speech.items.flatMap((piece) =>
        this.layout(piece, column).lines.map((line) => ({ line, element: piece.index })),
      ),
    ];
    return { column, spaceBefore: cue.spaceBefore, lines };
  }

  private placeDual(left: Speech, right: Speech, next: number): void {
    const columns = [this.dualColumn(left, "left"), this.dualColumn(right, "right")] as const;
    const height = Math.max(columns[0].lines.length, columns[1].lines.length);
    const { spaceBefore } = columns[0];
    const transitions = this.keeps.transitionRows(next, height);
    if (this.gap(spaceBefore) + height + transitions > this.room && this.row > 0) this.newPage();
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
}
