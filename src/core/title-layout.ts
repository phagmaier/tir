import {
  CENTRED_TITLE_FIELDS,
  CHARS_PER_INCH,
  LINES_PER_INCH,
  PAGE,
  TEXT_RIGHT_IN,
  TITLE_PAGE,
} from "./format.ts";
import { expandTitleTabs, graphemeCount } from "./layout.ts";
import type { TitleField, TitlePage } from "./model.ts";

const TEXT_LEFT_IN = PAGE.leftMarginIn;
const CENTRED_BELOW_TITLE = CENTRED_TITLE_FIELDS.filter((field) => field !== "title");

export interface TitleLine {
  readonly field: TitleField;
  readonly text: string;
  readonly xIn: number;
  readonly topIn: number;
}

export function titlePageLines(page: TitlePage): TitleLine[] {
  const lines = centredLines(page);
  if (page.contact.trim()) lines.push(...footLines(page, "contact", () => TEXT_LEFT_IN));
  if (page.showDraftDate) {
    lines.push(...footLines(page, "draftDate", (text) => TEXT_RIGHT_IN - widthIn(text)));
  }
  return lines;
}

function centredLines(page: TitlePage): TitleLine[] {
  const fields: [TitleField, string][] = [
    ["title", page.title.trim() ? page.title.toUpperCase() : ""],
  ];
  for (const field of CENTRED_BELOW_TITLE) {
    if (page[field].trim()) fields.push([field, page[field]]);
  }
  const lines: TitleLine[] = [];
  let row = 0;
  fields.forEach(([field, text], i) => {
    if (i > 0) row++;
    for (const line of fieldLines(text)) {
      const indentIn = Math.max(0, (TEXT_RIGHT_IN - TEXT_LEFT_IN - widthIn(line)) / 2);
      const topIn = TITLE_PAGE.centreTopIn + row / LINES_PER_INCH;
      lines.push({ field, text: line, xIn: TEXT_LEFT_IN + indentIn, topIn });
      row++;
    }
  });
  return lines;
}

function footLines(page: TitlePage, field: TitleField, xIn: (text: string) => number): TitleLine[] {
  const texts = fieldLines(page[field]);
  const bottomIn = PAGE.heightIn - PAGE.bottomMarginIn;
  return texts.map((text, k) => ({
    field,
    text,
    xIn: xIn(text),
    topIn: bottomIn - (texts.length - k) / LINES_PER_INCH,
  }));
}

function fieldLines(text: string): string[] {
  const lines = expandTitleTabs(text).split("\n");
  if (lines.length > 1 && lines.at(-1) === "") lines.pop();
  return lines;
}

export function widthIn(text: string): number {
  return graphemeCount(text) / CHARS_PER_INCH;
}
