import {
  CHARS_PER_INCH,
  type Column,
  capitals,
  LINES_PER_INCH,
  PAGE,
  PAGINATION,
  speechAt,
} from "./format.ts";
import { graphemeCount } from "./layout.ts";
import { type Element, TITLE_FIELD_NAMES, type TitleField, type TitlePage } from "./model.ts";
import { NoteList, quotedOpening } from "./note-list.ts";
import type { Page, PageLine } from "./paginate.ts";

export interface Unprintable {
  readonly at: number;
  readonly grapheme: string;
}

export interface TitleLine {
  readonly field: TitleField;
  readonly text: string;
  readonly xIn: number;
  readonly topIn: number;
}

interface UnprintableWord {
  readonly end: number;
  readonly graphemes: Set<string>;
}

const CHARACTERS_NAMED = 3;
const UNNAMED_SPEAKER = "a speaker with no name";
const INVISIBLE = /[\p{C}\p{Z}]|^\p{M}/u;

export class Misprints {
  private readonly notes = new NoteList();
  private readonly fieldsOffPaper = new Set<TitleField>();

  get found(): boolean {
    return this.notes.count > 0;
  }

  checkTitleLine(line: TitleLine, unprintable: readonly Unprintable[]): void {
    const where = `Title page, ${TITLE_FIELD_NAMES[line.field]}`;
    if (runsOffPaper(line) && !this.fieldsOffPaper.has(line.field)) {
      this.fieldsOffPaper.add(line.field);
      this.notes.add(`${where}: a line runs off the paper. Shorten it.`);
    }
    this.characters(where, line.text, unprintable);
  }

  checkFoot(page: Page, elements: readonly Element[]): void {
    const past = page.lines.find(isPastFoot);
    if (past) this.notes.add(`Page ${page.number}: ${whatRunsPastFoot(past, elements)}`);
  }

  checkPageLine(page: Page, line: PageLine, unprintable: readonly Unprintable[]): void {
    this.characters(`Page ${page.number}`, line.text, unprintable);
  }

  message(): string {
    return (
      "The PDF would not print the script as Tir shows it. " +
      `Change the following, then export again:\n\n${this.notes.listed()}`
    );
  }

  private characters(where: string, text: string, unprintable: readonly Unprintable[]): void {
    for (const [start, { end, graphemes }] of unprintableWords(text, unprintable)) {
      const unique = [...graphemes];
      this.notes.addOnce(unique.join("\u0000"), () => {
        const word = text.slice(start, end).normalize("NFC");
        const place = !word || word === unique[0] ? where : `${where}, in “${word}”`;
        return `${place}: ${describeCharacters(unique)}`;
      });
    }
  }
}

export function titlePageWarnings(page: TitlePage | null): string[] {
  if (!page) return [];
  const warnings: string[] = [];
  if (!page.title.trim()) {
    warnings.push(
      `${TITLE_FIELD_NAMES.title} is blank. The “TITLE” in the preview is a placeholder and does not print.`,
    );
  }
  if (page.credit.trim() && !page.authors.trim()) {
    const credit = quotedOpening(page.credit);
    warnings.push(`${TITLE_FIELD_NAMES.authors} is blank, so no name prints under “${credit}”.`);
  }
  return warnings;
}

function runsOffPaper({ text, xIn, topIn }: TitleLine): boolean {
  const rightIn = xIn + graphemeCount(text) / CHARS_PER_INCH;
  const lowestTopIn = PAGE.heightIn - 1 / LINES_PER_INCH;
  return xIn < 0 || rightIn > PAGE.widthIn || topIn < 0 || topIn > lowestTopIn;
}

function isPastFoot(line: PageLine): boolean {
  const lowestRow = line.kind === "more" ? PAGINATION.linesPerPage : PAGINATION.linesPerPage - 1;
  return line.row > lowestRow;
}

function whatRunsPastFoot(line: PageLine, elements: readonly Element[]): string {
  if (line.column) {
    return (
      `the dual dialogue of ${dualSpeakers(line.element, line.column, elements)} is longer than a page. ` +
      "Shorten a speech, or put the two in one column with Ctrl+Alt+D."
    );
  }
  const text = quotedOpening(elements[line.element]?.text ?? "");
  return `the text from “${text}” runs past the foot of the page. Shorten it.`;
}

function dualSpeakers(element: number, column: Column, elements: readonly Element[]): string {
  const cue = cueAtOrBefore(element, elements);
  const pair =
    column === "left"
      ? [cue, speechAt(elements, cue).end]
      : [cueAtOrBefore(cue - 1, elements), cue];
  return pair.map((i) => capitals(elements[i]?.text ?? "").trim() || UNNAMED_SPEAKER).join(" and ");
}

function cueAtOrBefore(index: number, elements: readonly Element[]): number {
  let i = index;
  while (i >= 0 && elements[i]?.type !== "character") i--;
  return i;
}

function unprintableWords(
  text: string,
  unprintable: readonly Unprintable[],
): Map<number, UnprintableWord> {
  const words = new Map<number, UnprintableWord>();
  for (const { at, grapheme } of unprintable) {
    const start = wordStart(text, at);
    const word = words.get(start) ?? { end: wordEnd(text, at), graphemes: new Set<string>() };
    word.graphemes.add(grapheme);
    words.set(start, word);
  }
  return words;
}

function wordStart(text: string, at: number): number {
  let start = at;
  while (start > 0 && !/\s/.test(text[start - 1] as string)) start--;
  return start;
}

function wordEnd(text: string, at: number): number {
  let end = at;
  while (end < text.length && !/\s/.test(text[end] as string)) end++;
  return end;
}

function describeCharacters(graphemes: readonly string[]): string {
  const shown = graphemes.filter((grapheme) => !INVISIBLE.test(grapheme));
  const hidden = graphemes.filter((grapheme) => INVISIBLE.test(grapheme));
  const parts: string[] = [];
  if (shown.length) {
    const named = shown.map((grapheme) => `“${grapheme}” (${codePoints(grapheme)})`);
    parts.push(`Courier Prime, the script’s font, has no ${listed(named, "or")}.`);
  }
  if (hidden.length) {
    const one = hidden.length === 1;
    parts.push(
      `The invisible ${one ? "character" : "characters"} ${listed(hidden.map(codePoints), "and")} ` +
        `would not print as ${one ? "it shows" : "they show"}.`,
    );
  }
  return parts.join(" ");
}

function codePoints(grapheme: string): string {
  return [...grapheme]
    .map(
      (char) => `U+${(char.codePointAt(0) as number).toString(16).toUpperCase().padStart(4, "0")}`,
    )
    .join(" ");
}

function listed(items: readonly string[], conjunction: string): string {
  if (items.length > CHARACTERS_NAMED) {
    const rest = items.length - CHARACTERS_NAMED;
    return `${items.slice(0, CHARACTERS_NAMED).join(", ")} ${conjunction} ${rest} more`;
  }
  return items.length > 1
    ? `${items.slice(0, -1).join(", ")} ${conjunction} ${items.at(-1)}`
    : `${items[0]}`;
}
