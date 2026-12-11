import type { Node } from "prosemirror-model";
import type { Transaction } from "prosemirror-state";
import { Decoration, type DecorationAttrs, DecorationSet } from "prosemirror-view";
import { type Column, ELEMENT_FORMATS, keepsCase, LINES_PER_INCH, PAGE } from "../core/format.ts";
import { LayoutCache } from "../core/layout.ts";
import { type Page, pageLabel, paginate } from "../core/paginate.ts";
import { type Scene, ScriptMap, type Spot } from "../core/script-map.ts";
import { elementTypeOf, fromDocument } from "./editor-model.ts";

export const PX_PER_INCH = 96;
export const ROW_PX = PX_PER_INCH / LINES_PER_INCH;
export const SHEET_PX = PAGE.heightIn * PX_PER_INCH;
export const GUTTER_PX = 30;
export const PITCH_PX = SHEET_PX + GUTTER_PX;
const TOP_MARGIN_PX = PAGE.topMarginIn * PX_PER_INCH;

export function rowTop(row: number): number {
  return TOP_MARGIN_PX + row * ROW_PX;
}

export function spotTop({ page, row }: Pick<Spot, "page" | "row">, firstPage: number): number {
  return (page - firstPage) * PITCH_PX + rowTop(row);
}

export interface Block {
  readonly gapPx: number;
  readonly xIn: number;
  readonly column?: Column;
  readonly belowPx?: number;
}

export interface Printed {
  readonly text: string;
  readonly topPx: number;
  readonly xIn: number;
}

export interface Sheet {
  readonly label: string | null;
  readonly printed: readonly Printed[];
}

export interface Restyle {
  readonly index: number;
  readonly before?: number;
}

export type Direction = "up" | "down";

export interface LineAcrossGap {
  readonly caretLineStart: number;
  readonly start: number;
  readonly end: number;
}

interface LaterLine {
  readonly start: number;
  readonly xIn: number;
  readonly gapAbovePx: number;
  readonly endBefore: number;
}

interface PlacedElement {
  readonly xIn: number;
  readonly topPx: number;
  lastTopPx: number;
  lastEnd: number;
  readonly laterLines: LaterLine[];
}

interface Placement {
  readonly block: Block;
  readonly laterLines: readonly LaterLine[];
}

interface Paginated {
  readonly heightPx: number;
  readonly sheets: readonly Sheet[];
  readonly printedElements: readonly (readonly number[])[];
  readonly map: ScriptMap;
  readonly placements: readonly Placement[];
}

interface Projected extends Paginated {
  readonly doc: Node;
  readonly positions: readonly number[];
  readonly decorations: DecorationSet;
}

interface FocusedScene {
  readonly scene: Scene;
  readonly end: number;
  readonly lastPage: number;
  readonly heading: Block;
  readonly sheets: readonly Sheet[];
}

export class Projection {
  private projected: Projected;
  private focused: FocusedScene | undefined;
  private readonly layouts = new LayoutCache();

  constructor(doc: Node) {
    this.projected = this.afresh(doc);
  }

  get doc(): Node {
    return this.projected.doc;
  }

  get decorations(): DecorationSet {
    return this.projected.decorations;
  }

  get heightPx(): number {
    return this.projected.heightPx;
  }

  get sheets(): readonly Sheet[] {
    return this.projected.sheets;
  }

  get map(): ScriptMap {
    return this.projected.map;
  }

  apply(tr: Transaction): Restyle[] {
    const was = this.projected;
    if (tr.before !== was.doc) {
      this.rebuild(tr.doc);
      return this.projected.placements.map((_, index) => ({ index }));
    }
    const doc = tr.doc;
    const paginated = paginatedFor(doc, this.layouts);
    const positions = positionsOf(doc);
    const { first, last } = changedElements(tr, positions);
    const shift = doc.childCount - was.placements.length;
    const indexBefore = (index: number) =>
      index < first ? index : index > last ? index - shift : undefined;
    const redecorateAll = tr.steps.length > MANY_STEPS;
    let decorations = redecorateAll ? DecorationSet.empty : was.decorations.map(tr.mapping, doc);
    const stale: Decoration[] = [];
    const fresh: Decoration[] = [];
    const restyle: Restyle[] = [];
    paginated.placements.forEach((placement, index) => {
      const before = indexBefore(index);
      const old = before === undefined ? undefined : was.placements[before];
      if (!old || !sameBlock(old.block, placement.block)) {
        restyle.push(
          before === undefined ? { index } : { index, before: was.positions[before] as number },
        );
      }
      if (redecorateAll || !old || !sameLaterLines(old.laterLines, placement.laterLines)) {
        const pos = positions[index] as number;
        const node = doc.child(index);
        stale.push(...decorations.find(pos + 1, pos + node.nodeSize - 1));
        decorate(node, pos, placement, fresh);
      }
    });
    if (stale.length) decorations = decorations.remove(stale);
    if (fresh.length) decorations = decorations.add(doc, fresh);
    this.projected = { ...paginated, doc, positions, decorations };
    return restyle;
  }

  block(index: number): Block | undefined {
    return this.projected.placements[index]?.block;
  }

  setScene(heading?: number): void {
    this.focused = heading === undefined ? undefined : this.focusOn(heading);
  }

  get focusedScene(): Scene | undefined {
    return this.focused?.scene;
  }

  get firstPage(): number {
    return this.focused?.scene.page ?? 1;
  }

  get lastPage(): number {
    return this.focused?.lastPage ?? this.map.pageCount;
  }

  get displayHeightPx(): number {
    return this.focused ? this.focused.sheets.length * PITCH_PX - GUTTER_PX : this.heightPx;
  }

  get displaySheets(): readonly Sheet[] {
    return this.focused?.sheets ?? this.sheets;
  }

  visibleBlock(index: number): Block | undefined {
    const { focused } = this;
    if (!focused) return this.block(index);
    if (index < focused.scene.element || index >= focused.end) return undefined;
    return index === focused.scene.element ? focused.heading : this.block(index);
  }

  indexAt(pos: number): number {
    return lastStartingAtOrBefore(this.projected.positions, pos);
  }

  pageAt(pos: number): number {
    const element = this.indexAt(pos);
    const offset = pos - (this.projected.positions[element] as number) - 1;
    return this.map.pageAt(element, Math.max(0, offset));
  }

  sceneAt(pos: number): number {
    return this.map.sceneAt(this.indexAt(pos));
  }

  positionOf(index: number): number | undefined {
    return this.projected.positions[index];
  }

  lineAcrossGap(index: number, offset: number, direction: Direction): LineAcrossGap | null {
    const placement = this.projected.placements[index] as Placement;
    const lines = elementLines(placement, this.doc.child(index).textContent.length);
    let at = 0;
    while (at + 1 < lines.length && (lines[at + 1] as ElementLine).start <= offset) at++;
    const caretLine = lines[at] as ElementLine;
    const down = direction === "down";
    const target = lines[down ? at + 1 : at - 1];
    if (!target) return null;
    const gapCrossed = down ? target.gapAbovePx : caretLine.gapAbovePx;
    if (gapCrossed <= 0) return null;
    return { caretLineStart: caretLine.start, start: target.start, end: target.end };
  }

  rebuild(doc: Node): void {
    this.projected = this.afresh(doc);
  }

  private afresh(doc: Node): Projected {
    const paginated = paginatedFor(doc, this.layouts);
    const decorations: Decoration[] = [];
    doc.forEach((node, pos, index) => {
      decorate(node, pos, paginated.placements[index] as Placement, decorations);
    });
    return {
      ...paginated,
      doc,
      positions: positionsOf(doc),
      decorations: DecorationSet.create(doc, decorations),
    };
  }

  private focusOn(heading: number): FocusedScene {
    const { map, doc, sheets, printedElements } = this.projected;
    const index = map.sceneAt(heading);
    const scene = map.scenes[index] as Scene;
    const end = map.scenes[index + 1]?.element ?? doc.childCount;
    const lastPage = map.pageAt(end - 1, doc.child(end - 1).content.size);
    const inScene = (element: number) => heading <= element && element < end;
    return {
      scene,
      end,
      lastPage,
      heading: { ...(this.block(heading) as Block), gapPx: rowTop(scene.row) },
      sheets: sheets.slice(scene.page - 1, lastPage).map((sheet, i) => {
        const elements = printedElements[scene.page - 1 + i] as readonly number[];
        if (elements.every(inScene)) return sheet;
        return {
          label: sheet.label,
          printed: sheet.printed.filter((_, j) => inScene(elements[j] as number)),
        };
      }),
    };
  }
}

function paginatedFor(doc: Node, layouts: LayoutCache): Paginated {
  const elements = fromDocument(doc);
  const pages = paginate(elements, { layouts });
  return {
    heightPx: pages.length * PITCH_PX - GUTTER_PX,
    sheets: pages.map(sheetOf),
    printedElements: pages.map(printedElementsOf),
    map: new ScriptMap(elements, pages),
    placements: placementsOf(pages, doc.childCount),
  };
}

function placementsOf(pages: readonly Page[], count: number): Placement[] {
  const placed: PlacedElement[] = new Array(count);
  const columns: (Column | undefined)[] = [];
  pages.forEach((page, p) => {
    const pageTop = p * PITCH_PX;
    for (const line of page.lines) {
      if (line.kind !== "element") continue;
      const { start, end, x: xIn } = line;
      const topPx = pageTop + rowTop(line.row);
      const element = placed[line.element];
      if (element) {
        const gapAbovePx = topPx - element.lastTopPx - ROW_PX;
        element.laterLines.push({ start, xIn, gapAbovePx, endBefore: element.lastEnd });
        element.lastTopPx = topPx;
        element.lastEnd = end;
      } else {
        placed[line.element] = { xIn, topPx, lastTopPx: topPx, lastEnd: end, laterLines: [] };
      }
      columns[line.element] = line.column;
    }
  });
  const below = reachOfShorterColumns(placed, columns);
  let bottom = 0;
  return placed.map(({ xIn, topPx, lastTopPx, laterLines }, index) => {
    const column = columns[index];
    const extra = below[index];
    const block: Block = {
      gapPx: topPx - bottom,
      xIn,
      ...(column ? { column } : {}),
      ...(extra ? { belowPx: extra } : {}),
    };
    bottom = lastTopPx + ROW_PX + (extra ?? 0);
    return { block, laterLines };
  });
}

function reachOfShorterColumns(
  placed: readonly PlacedElement[],
  columns: readonly (Column | undefined)[],
): number[] {
  const below: number[] = [];
  const bottomOf = (i: number) => (placed[i] as PlacedElement).lastTopPx + ROW_PX;
  for (let i = 0; i < placed.length; i++) {
    if (columns[i] !== "left") continue;
    let right = i;
    while (columns[right] === "left") right++;
    let after = right;
    while (columns[after] === "right") after++;
    const leftBottom = bottomOf(right - 1);
    const rightBottom = bottomOf(after - 1);
    if (leftBottom < rightBottom) below[right - 1] = rightBottom - leftBottom;
    else if (rightBottom < leftBottom) below[after - 1] = leftBottom - rightBottom;
    i = after - 1;
  }
  return below;
}

function sheetOf(page: Page): Sheet {
  const printed: Printed[] = [];
  for (const line of page.lines) {
    if (line.kind !== "element")
      printed.push({ text: line.text, topPx: rowTop(line.row), xIn: line.x });
  }
  return { label: pageLabel(page.number), printed };
}

function printedElementsOf(page: Page): number[] {
  const elements: number[] = [];
  for (const line of page.lines) if (line.kind !== "element") elements.push(line.element);
  return elements;
}

interface ElementLine {
  readonly start: number;
  readonly end: number;
  readonly gapAbovePx: number;
}

function elementLines({ laterLines }: Placement, length: number): ElementLine[] {
  const lines: ElementLine[] = [];
  let start = 0;
  let gapAbovePx = 0;
  for (const later of laterLines) {
    lines.push({ start, end: later.endBefore, gapAbovePx });
    start = later.start;
    gapAbovePx = later.gapAbovePx;
  }
  lines.push({ start, end: length, gapAbovePx });
  return lines;
}

const LINE_END = { class: "line-end" };

const SKIPPED = { class: "skipped" };

const KEEP_CASE = { class: "keep-case" };

const TAB = { class: "tab" };

function inline(from: number, to: number, attrs: DecorationAttrs): Decoration {
  return Decoration.inline(from, to, attrs, attrs);
}

function decorate(
  node: Node,
  pos: number,
  { block, laterLines }: Placement,
  out: Decoration[],
): void {
  const text = node.textContent;
  const at = pos + 1;
  if (ELEMENT_FORMATS[elementTypeOf(node)].capitals) keepLongerCapitalsAsTyped(text, at, out);
  for (let i = text.indexOf("\t"); i >= 0; i = text.indexOf("\t", i + 1)) {
    out.push(inline(at + i, at + i + 1, TAB));
  }
  for (const line of laterLines) {
    const { start, xIn, gapAbovePx, endBefore } = line;
    const attrs =
      gapAbovePx > 0 ? { class: "page-gap", style: `--gap: ${gapAbovePx}px` } : LINE_END;
    const lastDroppedLineBreak = gapAbovePx > 0 ? text.lastIndexOf("\n", start - 1) : -1;
    if (lastDroppedLineBreak >= endBefore) {
      hideTheDroppedSpaceButTheLastLineBreak(at, line, lastDroppedLineBreak, out);
      out.push(inline(at + lastDroppedLineBreak, at + lastDroppedLineBreak + 1, attrs));
    } else if (text[start - 1] !== "\n") {
      out.push(inline(at + lastCodePointBefore(text, start), at + start, attrs));
    }
    if (xIn !== block.xIn && start < text.length && text[start] !== "\n") {
      const indent = { style: `margin-left: ${Math.round((xIn - block.xIn) * 1e6) / 1e6}in` };
      out.push(inline(at + start, at + start + codePointLengthAt(text, start), indent));
    }
  }
}

function hideTheDroppedSpaceButTheLastLineBreak(
  at: number,
  { start, endBefore }: LaterLine,
  lastDroppedLineBreak: number,
  out: Decoration[],
): void {
  if (lastDroppedLineBreak > endBefore) {
    out.push(inline(at + endBefore, at + lastDroppedLineBreak, SKIPPED));
  }
  if (start > lastDroppedLineBreak + 1) {
    out.push(inline(at + lastDroppedLineBreak + 1, at + start, SKIPPED));
  }
}

function lastCodePointBefore(text: string, offset: number): number {
  return (text.codePointAt(offset - 2) ?? 0) > 0xffff ? offset - 2 : offset - 1;
}

function codePointLengthAt(text: string, offset: number): number {
  return (text.codePointAt(offset) ?? 0) > 0xffff ? 2 : 1;
}

function keepLongerCapitalsAsTyped(text: string, at: number, out: Decoration[]): void {
  const someCapitalIsLonger = text.toUpperCase().length !== text.length;
  if (!someCapitalIsLonger) return;
  let offset = 0;
  for (const char of text) {
    if (keepsCase(char)) out.push(inline(at + offset, at + offset + char.length, KEEP_CASE));
    offset += char.length;
  }
}

export function positionsOf(doc: Node): number[] {
  const positions: number[] = [];
  doc.forEach((_node, pos) => {
    positions.push(pos);
  });
  return positions;
}

function lastStartingAtOrBefore(positions: readonly number[], pos: number): number {
  let low = 0;
  let high = positions.length - 1;
  while (low < high) {
    const mid = (low + high + 1) >> 1;
    if ((positions[mid] as number) <= pos) low = mid;
    else high = mid - 1;
  }
  return low;
}

export const MANY_STEPS = 100;

export function changedElements(
  tr: Transaction,
  positions: readonly number[],
): { first: number; last: number } {
  const { first, last } = elementsNotTheNodesTheyWere(tr);
  const touched = changedRange(tr);
  if (!touched) return { first, last };
  const from = lastStartingAtOrBefore(positions, touched.from);
  const endingAtTheChange = from > 0 && positions[from] === touched.from ? from - 1 : from;
  return {
    first: Math.min(first, endingAtTheChange),
    last: Math.max(last, lastStartingAtOrBefore(positions, touched.to)),
  };
}

function elementsNotTheNodesTheyWere({ doc, before }: Transaction): {
  first: number;
  last: number;
} {
  const most = Math.min(doc.childCount, before.childCount);
  let first = 0;
  while (first < most && doc.child(first) === before.child(first)) first++;
  let keptAtTheEnd = 0;
  while (
    keptAtTheEnd < most - first &&
    doc.child(doc.childCount - 1 - keptAtTheEnd) ===
      before.child(before.childCount - 1 - keptAtTheEnd)
  ) {
    keptAtTheEnd++;
  }
  return { first, last: doc.childCount - 1 - keptAtTheEnd };
}

export function changedRange(tr: Transaction): { from: number; to: number } | null {
  let from = Number.POSITIVE_INFINITY;
  let to = Number.NEGATIVE_INFINITY;
  for (const map of tr.mapping.maps) {
    if (from <= to) {
      from = map.map(from, -1);
      to = map.map(to, 1);
    }
    map.forEach((_oldStart, _oldEnd, start, end) => {
      from = Math.min(from, start);
      to = Math.max(to, end);
    });
  }
  return from <= to ? { from, to } : null;
}

export function sameBlock(a: Block, b: Block): boolean {
  return a.gapPx === b.gapPx && a.xIn === b.xIn && a.column === b.column && a.belowPx === b.belowPx;
}

function sameLaterLines(a: readonly LaterLine[], b: readonly LaterLine[]): boolean {
  if (a.length !== b.length) return false;
  for (let k = 0; k < a.length; k++) {
    const line = a[k] as LaterLine;
    const other = b[k] as LaterLine;
    if (
      line.start !== other.start ||
      line.xIn !== other.xIn ||
      line.gapAbovePx !== other.gapAbovePx ||
      line.endBefore !== other.endBefore
    ) {
      return false;
    }
  }
  return true;
}
