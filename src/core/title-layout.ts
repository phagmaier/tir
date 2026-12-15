import {
  CENTRED_TITLE_FIELDS,
  CHARS_PER_INCH,
  LINES_PER_INCH,
  PAGE,
  TEXT_RIGHT_IN,
  TITLE_PAGE,
} from "./format.ts";
import { graphemeCount, titleTab } from "./layout.ts";
import type { TitleField, TitlePage } from "./model.ts";

const TEXT_LEFT_IN = PAGE.leftMarginIn;
const CENTRED_BELOW_TITLE = CENTRED_TITLE_FIELDS.filter((field) => field !== "title");

interface PrintedLine {
  readonly text: string;
  readonly typedAt: readonly number[];
}

export interface TitleLine extends PrintedLine {
  readonly field: TitleField;
  readonly xIn: number;
  readonly topIn: number;
}

const BLANK_TITLE: readonly PrintedLine[] = [{ text: "", typedAt: [0] }];

export function titlePageLines(page: TitlePage): TitleLine[] {
  const lines = centredLines(page);
  if (page.contact.trim()) lines.push(...footLines(page, "contact", () => TEXT_LEFT_IN));
  if (page.showDraftDate) {
    lines.push(...footLines(page, "draftDate", (text) => TEXT_RIGHT_IN - widthIn(text)));
  }
  return lines;
}

function centredLines(page: TitlePage): TitleLine[] {
  const fields: [TitleField, readonly PrintedLine[]][] = [
    ["title", page.title.trim() ? fieldLines(page.title, true) : BLANK_TITLE],
  ];
  for (const field of CENTRED_BELOW_TITLE) {
    if (page[field].trim()) fields.push([field, fieldLines(page[field])]);
  }
  const lines: TitleLine[] = [];
  let row = 0;
  fields.forEach(([field, printed], i) => {
    if (i > 0) row++;
    for (const line of printed) {
      const indentIn = Math.max(0, (TEXT_RIGHT_IN - TEXT_LEFT_IN - widthIn(line.text)) / 2);
      const topIn = TITLE_PAGE.centreTopIn + row / LINES_PER_INCH;
      lines.push({ ...line, field, xIn: TEXT_LEFT_IN + indentIn, topIn });
      row++;
    }
  });
  return lines;
}

function footLines(page: TitlePage, field: TitleField, xIn: (text: string) => number): TitleLine[] {
  const printed = fieldLines(page[field]);
  const bottomIn = PAGE.heightIn - PAGE.bottomMarginIn;
  return printed.map((line, k) => ({
    ...line,
    field,
    xIn: xIn(line.text),
    topIn: bottomIn - (printed.length - k) / LINES_PER_INCH,
  }));
}

function fieldLines(typed: string, inCapitals = false): PrintedLine[] {
  const lines: PrintedLine[] = [];
  let start = 0;
  for (const line of typed.split("\n")) {
    lines.push(printedLine(line, start, inCapitals));
    start += line.length + 1;
  }
  if (lines.length > 1 && lines.at(-1)?.text === "") lines.pop();
  return lines;
}

function printedLine(typed: string, start: number, inCapitals: boolean): PrintedLine {
  let text = "";
  let sinceTab = "";
  const typedAt: number[] = [];
  let at = start;
  for (const char of typed) {
    const printed = char === "\t" ? titleTab(sinceTab) : inCapitals ? char.toUpperCase() : char;
    sinceTab = char === "\t" ? "" : sinceTab + printed;
    text += printed;
    for (let unit = 0; unit < printed.length; unit++) typedAt.push(at);
    at += char.length;
  }
  typedAt.push(at);
  return { text, typedAt };
}

export function widthIn(text: string): number {
  return graphemeCount(text) / CHARS_PER_INCH;
}
