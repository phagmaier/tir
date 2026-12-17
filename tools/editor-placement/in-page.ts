import type { Node as Doc } from "prosemirror-model";
import type { EditorView } from "prosemirror-view";
import { CHARS_PER_INCH, DUAL_FORMATS, PAGE } from "../../src/core/format.ts";
import { type Page, type PageLine, pageLabel, paginate } from "../../src/core/paginate.ts";
import type { Settings, Theme } from "../../src/core/settings.ts";
import { fromDocument } from "../../src/ui/editor-model.ts";
import { PITCH_PX, PX_PER_INCH, positionsOf, ROW_PX } from "../../src/ui/projection.ts";
import { handles } from "../page-handles.ts";

const MISS_PX = 1;
const PAGE_NUMBER_RIGHT_IN = PAGE.widthIn - 1;
const CLICK_INSIDE_PX = 2;
const CLEAR_OF_EDGES_PX = 20;
const SMALLEST_BLANK_PX = 4;
const TAB_OR_BEYOND_ASCII = /[^\x20-\x7e]/;

export interface Miss {
  readonly element?: number;
  readonly page?: number;
  readonly row?: number;
  readonly text?: string;
  readonly cell?: number;
  readonly end?: true;
  readonly blank?: true;
  readonly dx?: number;
  readonly dy?: number;
  readonly got?: string | number | null | undefined;
  readonly want?: string | number | null;
  readonly sheets?: number;
  readonly pages?: number;
}

export interface Placement {
  readonly zoom: number;
  readonly focus: boolean;
  readonly paper: Theme;
  readonly pages: number;
  readonly lines: number;
  readonly empty: number;
  readonly marks: number;
  readonly characters: number;
  readonly placed: readonly Miss[];
  readonly cells: readonly Miss[];
  readonly clicked: readonly Miss[];
  readonly shown: readonly Miss[];
  readonly printed: readonly Miss[];
}

interface ElementLine {
  readonly line: PageLine;
  readonly typed: string;
  readonly textStart: number;
  readonly position: number;
  readonly left: number;
  readonly top: number;
  readonly nextLineStart: number;
  readonly where: Miss;
}

const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });

function characterStarts(text: string): number[] {
  return Array.from(graphemes.segment(text), ({ index }) => index);
}

const isElementLine = (line: PageLine) => line.kind === "element";
const rowTopOnSheet = (row: number) => PAGE.topMarginIn * PX_PER_INCH + row * ROW_PX;
const sheetTop = (sheet: number) => sheet * PITCH_PX;
const widthOf = (characters: number) => (characters * PX_PER_INCH) / CHARS_PER_INCH;

function elementLines(pages: readonly Page[], doc: Doc): ElementLine[] {
  const positions = positionsOf(doc);
  return pages.flatMap((page, sheet) =>
    page.lines.filter(isElementLine).map((line): ElementLine => {
      const textStart = (positions[line.element] as number) + 1;
      const next = page.lines.find(
        ({ element, start }) => element === line.element && start > line.start,
      );
      return {
        line,
        typed: doc.child(line.element).textContent.slice(line.start, line.end),
        textStart,
        position: textStart + line.start,
        left: line.x * PX_PER_INCH,
        top: sheetTop(sheet) + rowTopOnSheet(line.row),
        nextLineStart: textStart + (next?.start ?? line.end),
        where: { element: line.element, page: sheet + 1, row: line.row, text: line.text },
      };
    }),
  );
}

function replaceRange(text: string, from: number, to: number, by: string): string {
  return text.slice(0, from) + by + text.slice(to);
}

interface DroppedAtPageBreak {
  readonly element: number;
  readonly from: number;
  readonly to: number;
}

function textDroppedAtPageBreaks(pages: readonly Page[]): DroppedAtPageBreak[] {
  const dropped: DroppedAtPageBreak[] = [];
  const lastLine = new Map<number, { page: Page; end: number }>();
  for (const page of pages) {
    for (const { element, start, end } of page.lines.filter(isElementLine)) {
      const before = lastLine.get(element);
      if (before && before.page !== page) dropped.push({ element, from: before.end, to: start });
      lastLine.set(element, { page, end });
    }
  }
  return dropped;
}

function textsAsTheEngineShowsThem(pages: readonly Page[], doc: Doc): string[] {
  const texts = doc.children.map((node) => node.textContent);
  for (const { element, start, end, text } of pages.flatMap((page) =>
    page.lines.filter(isElementLine),
  )) {
    texts[element] = replaceRange(texts[element] as string, start, end, text);
  }
  for (const { element, from, to } of textDroppedAtPageBreaks(pages).reverse()) {
    const text = texts[element] as string;
    const keepsOneLineBreak = text.slice(from, to).includes("\n");
    if (keepsOneLineBreak) texts[element] = replaceRange(text, from, to, "\n");
  }
  return texts;
}

function textShownBy(paragraph: HTMLElement): string {
  const { innerText, lastChild } = paragraph;
  const endsInProseMirrorsBreak = lastChild?.nodeName === "BR";
  return endsInProseMirrorsBreak ? innerText.replace(/\n$/, "") : innerText;
}

function boxOfFirstCharacter(mark: Element): DOMRect {
  const range = document.createRange();
  range.setStart(mark.firstChild as Node, 0);
  range.setEnd(mark.firstChild as Node, 1);
  return range.getBoundingClientRect();
}

function boxOfText(element: Element): DOMRect {
  const range = document.createRange();
  range.selectNodeContents(element);
  return range.getBoundingClientRect();
}

function coveredByBars({ focus, sidebarCollapsed }: Settings): { top: number; left: number } {
  const topbar = document.querySelector("#topbar") as HTMLElement;
  const sidebar = document.querySelector("#sidebar") as HTMLElement;
  return {
    top: focus ? 0 : topbar.offsetHeight,
    left: focus || sidebarCollapsed ? 0 : sidebar.offsetWidth,
  };
}

class PlacementCheck {
  readonly placed: Miss[] = [];
  readonly cells: Miss[] = [];
  readonly clicked: Miss[] = [];
  readonly shown: Miss[] = [];
  readonly printed: Miss[] = [];
  characters = 0;
  marks = 0;
  private readonly view: EditorView;
  private readonly zoom: number;
  private readonly covered: { top: number; left: number };
  private characterTopInRow: number | undefined;

  constructor(view: EditorView, settings: Settings, zoom: number) {
    this.view = view;
    this.zoom = zoom;
    this.covered = coveredByBars(settings);
  }

  lineStart({ position, left, top, where }: ElementLine): void {
    const corner = this.editorBox();
    const start = this.view.coordsAtPos(position, 1);
    const dx = start.left - corner.left - this.zoom * left;
    const belowRowTop = start.top - corner.top - this.zoom * top;
    this.characterTopInRow ??= belowRowTop;
    const dy = belowRowTop - this.characterTopInRow;
    if (Math.abs(dx) >= MISS_PX || Math.abs(dy) >= MISS_PX) this.placed.push({ ...where, dx, dy });
  }

  charactersInCells({ line, typed, position, where }: ElementLine): void {
    if (!TAB_OR_BEYOND_ASCII.test(line.text)) return;
    const corner = this.editorBox();
    const [, ...laterStarts] = characterStarts(typed);
    const ends = [...laterStarts, typed.length];
    for (const [cell, end] of ends.entries()) {
      this.characters++;
      const want = corner.left + this.zoom * (line.x * PX_PER_INCH + widthOf(cell + 1));
      const dx = this.view.coordsAtPos(position + end, -1).left - want;
      if (Math.abs(dx) > MISS_PX) this.cells.push({ ...where, cell, dx });
    }
  }

  clicksOnFirstAndLastCharacter({ typed, position, left, top, where }: ElementLine): void {
    const middle = top + ROW_PX / 2;
    const first = this.positionClickedAt(left + CLICK_INSIDE_PX, middle);
    if (first !== position) this.clicked.push({ ...where, got: first, want: position });
    const starts = characterStarts(typed);
    if (starts.length <= 1) return;
    const want = position + (starts.at(-1) as number);
    const lastLeft = left + widthOf(starts.length - 1);
    const last = this.positionClickedAt(lastLeft + CLICK_INSIDE_PX, middle);
    if (last !== want) this.clicked.push({ ...where, end: true, got: last, want });
  }

  clickInBlankPartOfColumn(shown: ElementLine): void {
    const { line, typed, textStart, left, top, nextLineStart, where } = shown;
    if (!line.column) return;
    const columnRight = DUAL_FORMATS[line.column].dialogue.right * PX_PER_INCH - CLICK_INSIDE_PX;
    const textRight = left + widthOf(characterStarts(typed).length);
    if (columnRight <= textRight + SMALLEST_BLANK_PX) return;
    const lineEnd = textStart + line.end;
    const got = this.positionClickedAt(columnRight, top + ROW_PX / 2);
    const atLineEnd = got !== undefined && got >= lineEnd && got <= nextLineStart;
    if (!atLineEnd) this.clicked.push({ ...where, blank: true, got, want: lineEnd });
  }

  textShown(pages: readonly Page[]): void {
    const wanted = textsAsTheEngineShowsThem(pages, this.view.state.doc);
    for (const [element, paragraph] of [...this.view.dom.children].entries()) {
      const got = textShownBy(paragraph as HTMLElement);
      const want = wanted[element] as string;
      if (got !== want) this.shown.push({ element, got, want });
    }
  }

  sheets(pages: readonly Page[]): void {
    const sheets = document.querySelectorAll(".sheets > .sheet");
    for (const [index, page] of pages.entries()) {
      this.printedMarks(page, index, sheets[index]);
      this.pageNumber(page, index, sheets[index]);
    }
    if (sheets.length !== pages.length) {
      this.printed.push({ sheets: sheets.length, pages: pages.length });
    }
  }

  private printedMarks({ lines }: Page, index: number, sheet: Element | undefined): void {
    const marks = lines.filter((line) => !isElementLine(line));
    const drawn = [...(sheet?.querySelectorAll(".printed") ?? [])];
    this.marks += marks.length;
    for (const [i, { text, row, x }] of marks.entries()) {
      const where = { page: index + 1, text };
      const mark = drawn[i];
      if (mark?.textContent !== text) {
        this.printed.push({ ...where, got: mark?.textContent });
        continue;
      }
      const { left, top } = boxOfFirstCharacter(mark);
      this.printedAt(
        where,
        { x: left, top },
        x * PX_PER_INCH,
        sheetTop(index) + rowTopOnSheet(row),
      );
    }
    if (drawn.length !== marks.length) {
      this.printed.push({ page: index + 1, got: drawn.length, want: marks.length });
    }
  }

  private pageNumber({ number }: Page, index: number, sheet: Element | undefined): void {
    const label = pageLabel(number);
    const drawn = sheet?.querySelector(".page-number");
    if ((drawn?.textContent ?? null) !== label) {
      this.printed.push({ page: index + 1, got: drawn?.textContent, want: label });
      return;
    }
    if (!drawn || label === null) return;
    const { right, top } = boxOfText(drawn);
    const headerTop = sheetTop(index) + PAGE.headerIn * PX_PER_INCH;
    const where = { page: index + 1, text: label };
    this.printedAt(where, { x: right, top }, PAGE_NUMBER_RIGHT_IN * PX_PER_INCH, headerTop);
  }

  private printedAt(where: Miss, drawn: { x: number; top: number }, x: number, top: number): void {
    const corner = this.editorBox();
    const dx = drawn.x - corner.left - this.zoom * x;
    const dy = drawn.top - corner.top - this.zoom * top - (this.characterTopInRow ?? 0);
    if (Math.abs(dx) >= MISS_PX || Math.abs(dy) >= MISS_PX) this.printed.push({ ...where, dx, dy });
  }

  private positionClickedAt(left: number, top: number): number | undefined {
    this.scrollClearOfBars(left, top);
    return this.view.posAtCoords(this.inWindow(left, top))?.pos;
  }

  private scrollClearOfBars(left: number, top: number): void {
    const { covered } = this;
    const at = this.inWindow(left, top);
    if (at.left < covered.left + CLEAR_OF_EDGES_PX || at.left > innerWidth - CLEAR_OF_EDGES_PX) {
      scrollBy(at.left - (covered.left + innerWidth) / 2, 0);
    }
    if (at.top < covered.top + CLEAR_OF_EDGES_PX || at.top > innerHeight - CLEAR_OF_EDGES_PX) {
      scrollBy(0, at.top - (covered.top + innerHeight) / 2);
    }
  }

  private inWindow(left: number, top: number): { left: number; top: number } {
    const corner = this.editorBox();
    return { left: corner.left + this.zoom * left, top: corner.top + this.zoom * top };
  }

  private editorBox(): DOMRect {
    return this.view.dom.getBoundingClientRect();
  }
}

export function checkPlacement(): Placement {
  const { view, desk } = handles();
  const { zoom } = desk;
  const { focus, theme: paper } = desk.settings;
  const scroll = [scrollX, scrollY] as const;
  const pages = paginate(fromDocument(view.state.doc));
  const lines = elementLines(pages, view.state.doc);
  const check = new PlacementCheck(view, desk.settings, zoom);
  for (const line of lines) {
    check.lineStart(line);
    check.charactersInCells(line);
    check.clicksOnFirstAndLastCharacter(line);
    check.clickInBlankPartOfColumn(line);
  }
  check.textShown(pages);
  check.sheets(pages);
  scrollTo(...scroll);
  const { marks, characters, placed, cells, clicked, shown, printed } = check;
  return {
    zoom,
    focus,
    paper,
    pages: pages.length,
    lines: lines.length,
    empty: lines.filter(({ line }) => line.start === line.end).length,
    marks,
    characters,
    placed,
    cells,
    clicked,
    shown,
    printed,
  };
}
