import { type Column, capitals, LINES_PER_INCH, PAGE, PAGINATION, speechAt } from "./format.ts";
import {
  type Element,
  TITLE_FIELD_NAMES,
  TITLE_FIELDS,
  type TitleField,
  type TitlePage,
} from "./model.ts";
import { listedText, type Noted, NoteList, quotedOpening } from "./note-list.ts";
import type { Page, PageLine } from "./paginate.ts";
import { type TitleLine, titlePageLines, widthIn } from "./title-layout.ts";

export interface Unprintable {
  readonly at: number;
  readonly end: number;
  readonly grapheme: string;
}

export interface ScriptRange {
  readonly element: number;
  readonly from: number;
  readonly to: number;
}

export interface TitleRange {
  readonly field: TitleField;
  readonly from: number;
  readonly to: number;
}

export type RefusedPlace = ScriptRange | TitleRange;

export type Refusal = Noted<RefusedPlace>;

export const REFUSAL_REASON =
  "The PDF would not print the script as Tir shows it. Change the following, then export again";

export function refusalMessage(refusal: Refusal): string {
  return `${REFUSAL_REASON}:\n\n${listedText(refusal)}`;
}

export class PdfRefusal extends Error {
  readonly refusal: Refusal;

  constructor(refusal: Refusal) {
    super(refusalMessage(refusal));
    this.name = "PdfRefusal";
    this.refusal = refusal;
  }
}

interface Extent {
  readonly from: number;
  readonly to: number;
}

interface PastFoot {
  readonly text: string;
  readonly place: ScriptRange;
}

interface UnprintableWord {
  readonly end: number;
  readonly graphemes: Set<string>;
  readonly from: number;
  to: number;
}

const LINE_IN = 1 / LINES_PER_INCH;
const TOUCHING_IN = 1e-6;
const CHARACTERS_NAMED = 3;
const UNNAMED_SPEAKER = "a speaker with no name";
const INVISIBLE = /[\p{C}\p{Z}]|^\p{M}/u;

export class Misprints {
  private readonly notes = new NoteList<RefusedPlace>();
  private readonly fieldsOffPaper = new Set<TitleField>();

  get found(): boolean {
    return this.notes.count > 0;
  }

  checkTitleLine(line: TitleLine, unprintable: readonly Unprintable[]): void {
    const where = `Title page, ${TITLE_FIELD_NAMES[line.field]}`;
    if (runsOffPaper(line) && !this.fieldsOffPaper.has(line.field)) {
      this.fieldsOffPaper.add(line.field);
      this.notes.add(`${where}: a line runs off the paper. Shorten it.`, typedLine(line));
    }
    this.characters(where, line.text, unprintable, (from, to) => typedRange(line, from, to));
  }

  checkFoot(page: Page, elements: readonly Element[]): void {
    const past = page.lines.find(isPastFoot);
    if (!past) return;
    const { text, place } = whatRunsPastFoot(past, elements);
    this.notes.add(`Page ${page.number}: ${text}`, place);
  }

  checkPageLine(page: Page, line: PageLine, unprintable: readonly Unprintable[]): void {
    const element = line.kind === "more" ? null : line.element;
    this.characters(`Page ${page.number}`, line.text, unprintable, (from, to) =>
      element === null ? null : { element, from: line.start + from, to: line.start + to },
    );
  }

  refusal(): Refusal {
    return this.notes.noted();
  }

  private characters(
    where: string,
    text: string,
    unprintable: readonly Unprintable[],
    placed: (from: number, to: number) => RefusedPlace | null,
  ): void {
    for (const [start, { end, graphemes, from, to }] of unprintableWords(text, unprintable)) {
      const unique = [...graphemes];
      this.notes.addOnce(
        unique.join("\u0000"),
        () => {
          const word = text.slice(start, end).normalize("NFC");
          const place = !word || word === unique[0] ? where : `${where}, in “${word}”`;
          return `${place}: ${describeCharacters(unique)}`;
        },
        () => placed(from, to),
      );
    }
  }
}

export type TitleWarning =
  | { readonly kind: "untitled"; readonly place: TitleRange }
  | { readonly kind: "uncredited"; readonly credit: string; readonly place: TitleRange }
  | {
      readonly kind: "overlapping";
      readonly fields: readonly [TitleField, TitleField];
      readonly place: TitleRange;
    };

export function titlePageWarnings(page: TitlePage | null): TitleWarning[] {
  if (!page) return [];
  const warnings: TitleWarning[] = [];
  if (!page.title.trim()) warnings.push({ kind: "untitled", place: wholeField(page, "title") });
  if (page.credit.trim() && !page.authors.trim()) {
    warnings.push({ kind: "uncredited", credit: page.credit, place: wholeField(page, "authors") });
  }
  warnings.push(...overlappingFields(titlePageLines(page)));
  return warnings;
}

export function titleWarningText(warning: TitleWarning): string {
  switch (warning.kind) {
    case "untitled":
      return `${TITLE_FIELD_NAMES.title} is blank. The “TITLE” in the preview is a placeholder and does not print.`;
    case "uncredited":
      return `${TITLE_FIELD_NAMES.authors} is blank, so no name prints under “${quotedOpening(warning.credit)}”.`;
    case "overlapping": {
      const [first, second] = warning.fields;
      return `${TITLE_FIELD_NAMES[first]} overlaps ${TITLE_FIELD_NAMES[second]}, so they print over each other.`;
    }
  }
}

function wholeField(page: TitlePage, field: TitleField): TitleRange {
  return { field, from: 0, to: page[field].length };
}

function overlappingFields(lines: readonly TitleLine[]): TitleWarning[] {
  const fields = TITLE_FIELDS.map((field) => ({
    field,
    lines: lines.filter((line) => line.field === field && isOnPaperRow(line)),
  }));
  return fields.flatMap((first, i) =>
    fields.slice(i + 1).flatMap((second): TitleWarning[] => {
      const over = first.lines.filter((a) => second.lines.some((b) => linesOverlap(a, b)));
      const top = over[0];
      const bottom = over.at(-1);
      if (!top || !bottom) return [];
      const place = { field: first.field, from: typedLine(top).from, to: typedLine(bottom).to };
      return [{ kind: "overlapping", fields: [first.field, second.field], place }];
    }),
  );
}

function linesOverlap(a: TitleLine, b: TitleLine): boolean {
  if (!extentsOverlap(rowOf(a), rowOf(b))) return false;
  const words = wordsOf(b);
  return wordsOf(a).some((word) => words.some((other) => extentsOverlap(word, other)));
}

function extentsOverlap(a: Extent, b: Extent): boolean {
  return a.from + TOUCHING_IN < b.to && b.from + TOUCHING_IN < a.to;
}

function rowOf({ topIn }: TitleLine): Extent {
  return { from: topIn, to: topIn + LINE_IN };
}

function wordsOf({ text, xIn }: TitleLine): Extent[] {
  return [...text.matchAll(/\S+/g)].map(({ index, 0: word }) => {
    const from = xIn + widthIn(text.slice(0, index));
    return { from, to: from + widthIn(word) };
  });
}

function runsOffPaper(line: TitleLine): boolean {
  const rightIn = line.xIn + widthIn(line.text);
  return line.xIn < 0 || rightIn > PAGE.widthIn || !isOnPaperRow(line);
}

function isOnPaperRow({ topIn }: TitleLine): boolean {
  return topIn >= 0 && topIn <= PAGE.heightIn - LINE_IN;
}

function isPastFoot(line: PageLine): boolean {
  const lowestRow = line.kind === "more" ? PAGINATION.linesPerPage : PAGINATION.linesPerPage - 1;
  return line.row > lowestRow;
}

function whatRunsPastFoot(line: PageLine, elements: readonly Element[]): PastFoot {
  if (line.column) {
    const cues = dualCues(line.element, line.column, elements);
    const speakers = cues.map((i) => capitals(elements[i]?.text ?? "").trim() || UNNAMED_SPEAKER);
    return {
      text:
        `the dual dialogue of ${speakers.join(" and ")} is longer than a page. ` +
        "Shorten a speech, or put the two in one column with Ctrl+Alt+D.",
      place: wholeElement(cues[0], elements),
    };
  }
  const text = quotedOpening(elements[line.element]?.text ?? "");
  return {
    text: `the text from “${text}” runs past the foot of the page. Shorten it.`,
    place: wholeElement(line.element, elements),
  };
}

function dualCues(
  element: number,
  column: Column,
  elements: readonly Element[],
): [first: number, second: number] {
  const cue = cueAtOrBefore(element, elements);
  return column === "left"
    ? [cue, speechAt(elements, cue).end]
    : [cueAtOrBefore(cue - 1, elements), cue];
}

function wholeElement(element: number, elements: readonly Element[]): ScriptRange {
  return { element, from: 0, to: elements[element]?.text.length ?? 0 };
}

function typedLine({ field, typedAt }: TitleLine): TitleRange {
  return { field, from: typedAt[0] as number, to: typedAt.at(-1) as number };
}

function typedRange({ field, typedAt }: TitleLine, from: number, to: number): TitleRange {
  const lastTyped = typedAt[to - 1] as number;
  const end = typedAt.find((at, i) => i >= to && at > lastTyped) as number;
  return { field, from: typedAt[from] as number, to: end };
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
  for (const { at, end, grapheme } of unprintable) {
    const start = wordStart(text, at);
    const word = words.get(start) ?? {
      end: wordEnd(text, at),
      graphemes: new Set<string>(),
      from: at,
      to: end,
    };
    word.graphemes.add(grapheme);
    word.to = end;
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
