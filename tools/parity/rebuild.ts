import { ELEMENT_FORMATS, MORE, PAGINATION } from "../../src/core/format.ts";
import { type PageJoin, settleActionBreaks } from "./action-breaks.ts";
import { type Building, building, built, joinAcrossPage, joinLine, placeOf } from "./building.ts";
import { inBlocks, isDual, readDual } from "./dual-blocks.ts";
import { isContinuedCue, isMore, isTitlePage, type LineReading, readLine } from "./line-kinds.ts";
import { blankRowsBetween, type PdfLine, readLines } from "./pdf-lines.ts";
import type { PdfText } from "./pdf-text.ts";
import type { LinePosition, Note, Rebuilt, ShownLine } from "./rebuilt.ts";

const MOST_EMPTY_LINES = 3;
const IMAGE_BLANK_ROWS = 4;

export function rebuild(pdf: PdfText, linesPerPage: number = PAGINATION.linesPerPage): Rebuilt {
  const { pages, rightOfMarginsPt } = readLines(pdf);
  const titlePage = isTitlePage(pages[0]?.lines ?? []);
  const scriptPages = titlePage ? pages.slice(1) : pages;
  const reading = new ScriptReading(linesPerPage);
  for (const page of scriptPages) reading.readPage(page.lines);

  const elements = reading.elements.map(built);
  const { starts, joins, shown, mores, emptyLines } = reading;
  const unsettled = settleActionBreaks({ elements, starts }, joins);
  const gaps = scriptPages.flatMap((page, index) => imageGapNote(page.lines, index + 1));
  const notes = [...reading.notes, ...gaps, ...unsettled, ...shiftNote(rightOfMarginsPt)];
  const total = (count: "marks" | "continueds") =>
    pages.reduce((sum, page) => sum + page[count], 0);
  return {
    elements,
    titlePage,
    labels: scriptPages.map((page) => page.label),
    starts,
    pages: shown,
    notes: notes.sort((a, b) => a.page - b.page),
    found: {
      marks: total("marks") + reading.sceneNumbersDropped,
      continueds: total("continueds"),
      mores,
      emptyLines,
    },
    unreadable: new Set(gaps.map((note) => note.page)),
    actionBreaks: new Set(joins.map((join) => join.page - 1)),
  };
}

function imageGapNote(lines: readonly PdfLine[], page: number): Note[] {
  const blank = lines
    .slice(1)
    .map((line, i) => blankRowsBetween(lines[i] as PdfLine, line))
    .find((rows) => rows >= IMAGE_BLANK_ROWS);
  if (blank === undefined) return [];
  const text = `${blank} blank rows inside the page, perhaps an image: left out of the page-by-page comparison`;
  return [{ page, text }];
}

function shiftNote(points: number): Note[] {
  if (points === 0) return [];
  const text = `text sits ${points} pt right of Final Draft's margins; read as if it did not`;
  return [{ page: 1, text }];
}

class ScriptReading {
  readonly elements: Building[] = [];
  readonly starts: (LinePosition | null)[] = [];
  readonly shown: ShownLine[][] = [];
  readonly notes: Note[] = [];
  readonly joins: PageJoin[] = [];
  mores = 0;
  emptyLines = 0;
  sceneNumbersDropped = 0;
  private readonly linesPerPage: number;
  private lastRowBefore = 0;
  private afterMore = false;
  private underRepeatedCue = false;

  constructor(linesPerPage: number) {
    this.linesPerPage = linesPerPage;
  }

  private get page(): number {
    return this.starts.length;
  }

  private get current(): Building | undefined {
    return this.elements.at(-1);
  }

  readPage(lines: readonly PdfLine[]): void {
    this.starts.push(null);
    this.shown.push([]);
    this.underRepeatedCue = false;
    let above: PdfLine | null = null;
    for (const block of inBlocks(lines)) {
      const [line] = block;
      if (isMore(line)) {
        this.mores++;
        this.afterMore = true;
        this.show(line, MORE);
        continue;
      }
      if (!above && isContinuedCue(line) && (this.afterMore || line.row < 0)) {
        this.underRepeatedCue = true;
        this.show(line, "repeated cue");
        continue;
      }
      if (isDual(block)) {
        if (!above) this.startPage(this.elements.length, 0, block[0].halves.left.text);
        this.elements.push(...readDual(block));
        for (const row of block) this.show(row, "dual dialogue");
      } else this.readScriptLine(line, above);
      this.afterMore = false;
      above = block.at(-1) as PdfLine;
    }
    this.lastRowBefore = above?.row ?? this.lastRowBefore;
  }

  private readScriptLine(line: PdfLine, above: PdfLine | null): void {
    const { current } = this;
    const reading = readLine(line, { above, current, onFirstPage: this.page === 1 });
    if (reading.note) this.notes.push({ page: this.page, text: reading.note });
    if (reading.sceneNumberDropped) this.sceneNumbersDropped++;

    const { underRepeatedCue } = this;
    const place = placeOf(line, reading, { above, current, underRepeatedCue });
    let offset = 0;
    if (!current || place === "new") {
      if (above) this.addEmptyLines(blankRowsBetween(above, line), reading);
      this.elements.push(building({ ...reading, format: ELEMENT_FORMATS[reading.type] }));
    } else if (place === "next page") offset = this.continueFromPageBefore(current, reading);
    else offset = joinLine(current, reading.text, place);

    if (!above) this.startPage(this.elements.length - 1, offset, reading.text);
    const did = place === "new" ? "starts" : "joins";
    this.show(line, `${reading.type} ${did} element ${this.elements.length}`, reading.text);
  }

  private addEmptyLines(blankRows: number, { type }: LineReading): void {
    const extra = blankRows - ELEMENT_FORMATS[type].spaceBefore;
    if (extra < 1 || extra > MOST_EMPTY_LINES) return;
    this.emptyLines += extra;
    for (let i = 0; i < extra; i++) {
      this.elements.push(building({ type: "general", text: "", format: ELEMENT_FORMATS.general }));
    }
  }

  private continueFromPageBefore(current: Building, { type, text }: LineReading): number {
    const startOnPageBefore = current.startOnThisPage;
    const endOnPageBefore = current.text.length;
    const offset = joinAcrossPage(current, text);
    if (type === "action") {
      this.joins.push({
        element: this.elements.length - 1,
        startOnPageBefore,
        endOnPageBefore,
        offset,
        rowsLeftBefore: this.linesPerPage - (this.lastRowBefore + 1),
        page: this.page,
      });
    }
    return offset;
  }

  private startPage(element: number, offset: number, text: string): void {
    this.starts[this.page - 1] = { element, offset, text };
  }

  private show({ row, col, text }: PdfLine, read: string, readText = text): void {
    this.shown[this.page - 1]?.push({ row, col, text: readText, read });
  }
}
