import { CHARS_PER_INCH, capitals, LINES_PER_INCH, PAGE, PAGINATION } from "./format.ts";
import { graphemeCount, graphemeStarts } from "./layout.ts";
import { type Element, TITLE_FIELD_NAMES, type TitleField } from "./model.ts";
import type { Page, PageLine } from "./paginate.ts";

export interface Refused {
  readonly at: number;
  readonly grapheme: string;
}

export interface TitleLine {
  readonly field: TitleField;
  readonly text: string;
  readonly xIn: number;
  readonly topIn: number;
}

interface Note {
  readonly text: string;
  more: number;
}

interface RefusedWord {
  readonly end: number;
  readonly graphemes: Set<string>;
}

const NOTES_LISTED = 6;
const CHARACTERS_NAMED = 3;
const QUOTED_LENGTH = 30;
const UNNAMED_SPEAKER = "a speaker with no name";
const INVISIBLE = /[\p{C}\p{Z}]|^\p{M}/u;

export class Misprints {
  private readonly notes: Note[] = [];
  private readonly noteByCharacters = new Map<string, Note>();
  private readonly fieldsOffPaper = new Set<TitleField>();

  get found(): boolean {
    return this.notes.length > 0;
  }

  checkTitleLine(line: TitleLine, refused: readonly Refused[]): void {
    const where = `Title page, ${TITLE_FIELD_NAMES[line.field]}`;
    if (runsOffPaper(line) && !this.fieldsOffPaper.has(line.field)) {
      this.fieldsOffPaper.add(line.field);
      this.add(`${where}: a line runs off the paper. Shorten it.`);
    }
    this.characters(where, line.text, refused);
  }

  checkFoot(page: Page, elements: readonly Element[]): void {
    const past = page.lines.find(isPastFoot);
    if (past) this.add(`Page ${page.number}: ${whatRunsPastFoot(past, elements)}`);
  }

  checkPageLine(page: Page, line: PageLine, refused: readonly Refused[]): void {
    this.characters(`Page ${page.number}`, line.text, refused);
  }

  message(): string {
    const listed = this.notes.slice(0, NOTES_LISTED).map(({ text, more }) => {
      const also = more ? ` It is in ${more} more ${more === 1 ? "place" : "places"}.` : "";
      return `• ${text}${also}`;
    });
    if (this.notes.length > NOTES_LISTED) {
      listed.push(`…and ${this.notes.length - NOTES_LISTED} more.`);
    }
    return (
      "The PDF would not print the script as Tir shows it. " +
      `Change the following, then export again:\n\n${listed.join("\n")}`
    );
  }

  private add(text: string): void {
    this.notes.push({ text, more: 0 });
  }

  private characters(where: string, text: string, refused: readonly Refused[]): void {
    for (const [start, { end, graphemes }] of refusedWords(text, refused)) {
      const unique = [...graphemes];
      const key = unique.join("\u0000");
      const seen = this.noteByCharacters.get(key);
      if (seen) {
        seen.more++;
        continue;
      }
      const word = text.slice(start, end).normalize("NFC");
      const place = !word || word === unique[0] ? where : `${where}, in “${word}”`;
      const note = { text: `${place}: ${describeCharacters(unique)}`, more: 0 };
      this.noteByCharacters.set(key, note);
      this.notes.push(note);
    }
  }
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
      `the dual dialogue of ${dualSpeakers(line.element, elements)} is longer than a page. ` +
      "Shorten a speech, or put the two in one column with Ctrl+Alt+D."
    );
  }
  const text = elements[line.element]?.text.split("\n")[0]?.trim() ?? "";
  const end = graphemeStarts(text)?.[QUOTED_LENGTH] ?? QUOTED_LENGTH;
  const start = graphemeCount(text) > QUOTED_LENGTH ? `${text.slice(0, end).trimEnd()}…` : text;
  return `the text from “${start}” runs past the foot of the page. Shorten it.`;
}

function dualSpeakers(element: number, elements: readonly Element[]): string {
  const cue = cueAtOrBefore(element, elements);
  const other = elements[cue]?.dual ? cueAtOrBefore(cue - 1, elements) : cueAfter(cue, elements);
  return [cue, other]
    .sort((a, b) => a - b)
    .map((i) => capitals(elements[i]?.text ?? "").trim() || UNNAMED_SPEAKER)
    .join(" and ");
}

function cueAtOrBefore(index: number, elements: readonly Element[]): number {
  let i = index;
  while (i >= 0 && elements[i]?.type !== "character") i--;
  return i;
}

function cueAfter(index: number, elements: readonly Element[]): number {
  let i = index + 1;
  while (i < elements.length && elements[i]?.type !== "character") i++;
  return i;
}

function refusedWords(text: string, refused: readonly Refused[]): Map<number, RefusedWord> {
  const words = new Map<number, RefusedWord>();
  for (const { at, grapheme } of refused) {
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
