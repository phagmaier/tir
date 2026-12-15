import {
  CHARS_PER_INCH,
  type Column,
  capitals,
  DUAL_FORMATS,
  ELEMENT_FORMATS,
  type ElementFormat,
  isSpeech,
} from "./format.ts";
import type { Element } from "./model.ts";

export interface Line {
  readonly start: number;
  readonly end: number;
  readonly text: string;
  readonly x: number;
}

export interface Layout {
  readonly spaceBefore: number;
  readonly lines: readonly Line[];
}

export function layoutElement(element: Element, column?: Column): Layout {
  return layOutText(element.text, formatFor(element, column));
}

type LayoutsByText = Map<string, Layout>;

export class LayoutCache {
  private current = new Map<ElementFormat, LayoutsByText>();
  private previous = new Map<ElementFormat, LayoutsByText>();

  startRun(): void {
    this.previous = this.current;
    this.current = new Map();
  }

  layout(element: Element, column?: Column): Layout {
    const format = formatFor(element, column);
    let layouts = this.current.get(format);
    if (!layouts) {
      layouts = new Map();
      this.current.set(format, layouts);
    }
    let layout = layouts.get(element.text);
    if (!layout) {
      layout = this.previous.get(format)?.get(element.text) ?? layOutText(element.text, format);
      layouts.set(element.text, layout);
    }
    return layout;
  }
}

function formatFor(element: Element, column: Column | undefined): ElementFormat {
  const type = element.type;
  const format = column && isSpeech(type) ? DUAL_FORMATS[column][type] : ELEMENT_FORMATS[type];
  return element.centred ? centredFormat(format) : format;
}

const centredFormats = new Map<ElementFormat, ElementFormat>();

function centredFormat(format: ElementFormat): ElementFormat {
  let centred = centredFormats.get(format);
  if (!centred) {
    centred = { ...format, align: "centre" };
    centredFormats.set(format, centred);
  }
  return centred;
}

function layOutText(text: string, format: ElementFormat): Layout {
  const lines: Line[] = [];
  let offset = 0;
  for (const paragraph of text.split("\n")) {
    const firstWidth = lines.length === 0 ? format.firstWidth : format.width;
    for (const [start, end] of wrap(paragraph, firstWidth, format.width)) {
      const left = format.left + (lines.length === 0 ? format.firstIndent : 0);
      const slice = text.slice(offset + start, offset + end);
      const shown = format.capitals ? capitals(slice) : slice;
      lines.push({
        start: offset + start,
        end: offset + end,
        text: shown,
        x: lineX(shown, left, format),
      });
    }
    offset += paragraph.length + 1;
  }
  return { spaceBefore: format.spaceBefore, lines };
}

function lineX(shown: string, left: number, format: ElementFormat): number {
  if (format.align === "left") return roundedToMillionths(left);
  const width = graphemeCount(shown.trimEnd()) / CHARS_PER_INCH;
  return roundedToMillionths(
    format.align === "centre" ? left + (format.right - left - width) / 2 : format.right - width,
  );
}

function roundedToMillionths(inches: number): number {
  return Math.round(inches * 1e6) / 1e6;
}

function wrap(paragraph: string, firstWidth: number, width: number): [number, number][] {
  const cells = new Cells(paragraph);
  const lines: [number, number][] = [];
  let lineWidth = firstWidth;
  let start = 0;
  do {
    const end = cells.restFits(start, lineWidth) ? cells.count : lastBreak(cells, start, lineWidth);
    lines.push([cells.offset(start), cells.offset(end)]);
    start = cells.afterSpaces(end);
    lineWidth = width;
  } while (start < cells.count);
  return lines;
}

function lastBreak(cells: Cells, start: number, width: number): number {
  const full = start + width;
  for (let cell = full + 1; cell > start; cell--) {
    if (cells.isSpace(cell) && (cell <= full || cells.isHyphen(cell - 1))) {
      const spaces = cells.spacesBefore(cell, start);
      return spaces > start ? spaces : full;
    }
    if (cell - 1 > start && cells.isHyphenInWord(cell - 1)) return cell;
  }
  return full;
}

class Cells {
  readonly count: number;
  private readonly text: string;
  private readonly starts: number[] | null;

  constructor(text: string) {
    this.text = text;
    this.starts = graphemeStarts(text);
    this.count = this.starts ? this.starts.length - 1 : text.length;
  }

  offset(cell: number): number {
    return this.starts ? (this.starts[cell] as number) : cell;
  }

  isSpace(cell: number): boolean {
    const char = this.text[this.offset(cell)];
    return char === " " || char === "\t";
  }

  isHyphen(cell: number): boolean {
    return this.text[this.offset(cell)] === "-";
  }

  isHyphenInWord(cell: number): boolean {
    return (
      this.isHyphen(cell) &&
      cell > 0 &&
      cell + 1 < this.count &&
      !this.isSpace(cell - 1) &&
      !this.isSpace(cell + 1) &&
      !this.isHyphen(cell + 1)
    );
  }

  restFits(start: number, width: number): boolean {
    const rest = this.count - start;
    return rest <= width || (rest === width + 1 && this.isHyphen(this.count - 1));
  }

  spacesBefore(cell: number, start: number): number {
    let first = cell;
    while (first > start && this.isSpace(first - 1)) first--;
    return first;
  }

  afterSpaces(cell: number): number {
    let next = cell;
    while (next < this.count && this.isSpace(next)) next++;
    return next;
  }
}

const NEEDS_SEGMENTING =
  /\p{M}|\p{Grapheme_Extend}|[\u200D\u0600-\u0605\u06DD\u070F\u0890\u0891\u08E2\u0D4E\u0E33\u0EB3\u1100-\u11FF\uA960-\uA97F\uD7B0-\uD7FF\uD800-\uDFFF\u{10000}-\u{10FFFF}]/u;
const segmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" });

function graphemeStarts(text: string): number[] | null {
  if (!NEEDS_SEGMENTING.test(text)) return null;
  const starts = Array.from(segmenter.segment(text), (segment) => segment.index);
  starts.push(text.length);
  return starts;
}

export function cellStarts(text: string): number[] {
  const cells = new Cells(text);
  return Array.from({ length: cells.count + 1 }, (_, cell) => cells.offset(cell));
}

export function graphemeCount(text: string): number {
  return new Cells(text).count;
}

export function shortened(text: string, characters: number): string {
  const cells = new Cells(text);
  return cells.count > characters ? `${text.slice(0, cells.offset(characters)).trimEnd()}…` : text;
}

const TITLE_TAB_STOP = 8;

export function expandTitleTabs(text: string): string {
  if (!text.includes("\t")) return text;
  return text.replace(/[^\t\n]*\t|[^\t\n]+/g, (part) => {
    if (!part.endsWith("\t")) return part;
    const beforeTab = part.slice(0, -1);
    return beforeTab + titleTab(beforeTab);
  });
}

export function titleTab(sincePreviousTab: string): string {
  return " ".repeat(TITLE_TAB_STOP - (graphemeCount(sincePreviousTab) % TITLE_TAB_STOP));
}
