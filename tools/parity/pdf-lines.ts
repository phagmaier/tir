import {
  CHARS_PER_INCH,
  ELEMENT_FORMATS,
  LINE_PT,
  PAGE,
  POINTS_PER_INCH,
} from "../../src/core/format.ts";
import type { PdfPage, PdfText, Run } from "./pdf-text.ts";

export const CELL_PT = POINTS_PER_INCH / CHARS_PER_INCH;
export const columnAt = (inches: number): number => Math.round(inches * CHARS_PER_INCH);
export const ACTION_COLUMN = columnAt(ELEMENT_FORMATS.action.left);

const FIRST_SCRIPT_COLUMN = ACTION_COLUMN - 1;
const RIGHT_MARGIN_COLUMN = ACTION_COLUMN + ELEMENT_FORMATS.action.width;
const DUAL_DIVIDE_PT = 4.5 * POINTS_PER_INCH;
const DUAL_GAP_PT = 2 * CELL_PT;
const PAGE_NUMBERS_FROM_PT = 5 * POINTS_PER_INCH;
const LEFT_EDGES_PT = { from: 90, to: 140 };
const SMALLEST_SHIFT_PT = 2;
const SAME_ROW_PT = 2;
const TOUCHING_PT = 1;
const PAGE_NUMBER = /^\d+[A-Z]*\.?$/;
const CONTINUED_MARKER = /^(?:CONTINUED:(?:\s*\(\d+\))?|\(CONTINUED\))$/;
const LIGATURES = /[ﬀ-ﬆ]/g;

type Row = readonly [Run, ...Run[]];

export interface Segment {
  readonly x: number;
  readonly text: string;
}

export interface Halves {
  readonly left: Segment;
  readonly right: Segment;
}

export interface PdfLine {
  readonly row: number;
  readonly col: number;
  readonly x: number;
  readonly text: string;
  readonly halves: Halves | null;
}

export interface PageLines {
  readonly label: string | null;
  readonly lines: readonly PdfLine[];
  readonly marks: number;
  readonly continueds: number;
}

export interface PdfLines {
  readonly pages: readonly PageLines[];
  readonly rightOfMarginsPt: number;
}

export function readLines(pdf: PdfText): PdfLines {
  const rightOfMarginsPt = shiftRightOfMargins(pdf);
  const rowZero = firstBodyBaseline(pdf);
  return {
    pages: pdf.pages.map((page) => readPage(page, rightOfMarginsPt, rowZero)),
    rightOfMarginsPt,
  };
}

export function blankRowsBetween(above: PdfLine, below: PdfLine): number {
  return below.row - above.row - 1;
}

export function startsInRightColumn(x: number): boolean {
  return x >= DUAL_DIVIDE_PT - CELL_PT;
}

function mostCommon(values: readonly number[]): number | undefined {
  const counts = new Map<number, number>();
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1])[0]?.[0];
}

function shiftRightOfMargins(pdf: PdfText): number {
  const leftEdge = mostCommon(
    pdf.pages
      .flatMap((page) => page.runs)
      .filter(({ x }) => x >= LEFT_EDGES_PT.from && x <= LEFT_EDGES_PT.to)
      .map(({ x }) => Math.round(x)),
  );
  if (leftEdge === undefined) return 0;
  const shift = leftEdge - ACTION_COLUMN * CELL_PT;
  return Math.abs(shift) >= SMALLEST_SHIFT_PT ? shift : 0;
}

function bodyTop(page: PdfPage): number {
  return page.height - PAGE.topMarginIn * POINTS_PER_INCH;
}

function firstBodyBaseline(pdf: PdfText): number {
  const baselines = pdf.pages.flatMap((page) => {
    const body = page.runs.map(({ y }) => y).filter((y) => y <= bodyTop(page));
    return body.length > 0 ? [Math.round(Math.max(...body))] : [];
  });
  return mostCommon(baselines) ?? 0;
}

function readPage(page: PdfPage, rightOfMarginsPt: number, rowZero: number): PageLines {
  const headerBottom = page.height - PAGE.headerIn * POINTS_PER_INCH - LINE_PT;
  const lines: PdfLine[] = [];
  let label: string | null = null;
  let marks = 0;
  let continueds = 0;
  for (const row of rowsOf(page, rightOfMarginsPt)) {
    const { y } = row[0];
    const pageNumber = y > bodyTop(page) ? pageNumberIn(row) : null;
    if (pageNumber !== null) {
      label = pageNumber;
      continue;
    }
    if (y >= headerBottom) continue;
    const { script, hasMarks } = withoutMarginMarks(row);
    if (hasMarks) marks++;
    const text = textOf(script);
    if (CONTINUED_MARKER.test(text.trim())) {
      continueds++;
      continue;
    }
    lines.push({
      row: Math.round((rowZero - y) / LINE_PT),
      col: text.length - text.trimStart().length,
      x: script[0].x,
      text: text.trim(),
      halves: halvesOf(script),
    });
  }
  return { label, lines, marks, continueds };
}

function rowsOf(page: PdfPage, rightOfMarginsPt: number): Row[] {
  const rows: [Run, ...Run[]][] = [];
  const runs = page.runs.map((run) => ({ ...run, x: run.x - rightOfMarginsPt }));
  for (const run of runs.sort((a, b) => b.y - a.y || a.x - b.x)) {
    const row = rows.at(-1);
    if (row && Math.abs(row[0].y - run.y) < SAME_ROW_PT) row.push(run);
    else rows.push([run]);
  }
  for (const row of rows) row.sort((a, b) => a.x - b.x);
  return rows;
}

function pageNumberIn(row: Row): string | null {
  const last = row.at(-1) as Run;
  const text = last.text.trim();
  return PAGE_NUMBER.test(text) && last.x > PAGE_NUMBERS_FROM_PT ? text : null;
}

function withoutMarginMarks(row: Row): { script: Row; hasMarks: boolean } {
  const [first, ...rest] = row.filter(({ x }) => {
    const column = cellsIn(x);
    return column >= FIRST_SCRIPT_COLUMN && column < RIGHT_MARGIN_COLUMN;
  });
  if (!first) return { script: row, hasMarks: false };
  const script: Row = [first, ...rest];
  return { script, hasMarks: script.length < row.length };
}

function cellsIn(points: number): number {
  return Math.round(points / CELL_PT);
}

function halvesOf(runs: Row): Halves | null {
  if (runs[0].x >= DUAL_DIVIDE_PT) return null;
  const divide = runs.findIndex((run, i) => {
    const before = runs[i - 1];
    if (!before || !startsInRightColumn(run.x)) return false;
    return run.x - (before.x + before.text.length * CELL_PT) >= DUAL_GAP_PT;
  });
  const right = runs[divide];
  if (!right) return null;
  return {
    left: { x: runs[0].x, text: textOf(runs.slice(0, divide)).trim() },
    right: { x: right.x, text: textOf(runs.slice(divide)).trim() },
  };
}

function textOf(runs: readonly Run[]): string {
  let line = "";
  let end = 0;
  for (const run of runs) {
    const text = run.text.replace(LIGATURES, (ligature) => ligature.normalize("NFKC"));
    const gap = run.x - end;
    const printedTwice = line !== "" && gap < -CELL_PT / 2 && line.endsWith(text);
    if (printedTwice) continue;
    if (line === "") line = " ".repeat(Math.max(0, cellsIn(run.x))) + text;
    else line += gap < TOUCHING_PT ? text : " ".repeat(Math.max(1, cellsIn(gap))) + text;
    end = run.x + text.length * CELL_PT;
  }
  return line;
}
