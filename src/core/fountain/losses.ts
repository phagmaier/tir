/**
 * What a Fountain file of a draft would not hold of what Tir shows, for
 * Export Fountain… to list before it writes one (brief, "Projects"). It
 * compares each element with what the file reads back as
 * (`writeFountainKept`). Changes too small to list are left out: a tab
 * written as the space it prints as, whitespace ending a line, and styles
 * on a space, where an underline may break or run on under it.
 */
import { graphemeStarts } from "../layout.ts";
import {
  type Element,
  type Script,
  STYLES,
  TITLE_FIELD_NAMES,
  type TitleField,
  type TitlePage,
} from "../model.ts";
import { paginate } from "../paginate.ts";
import { writeFountainKept } from "./write.ts";

export interface FountainExport {
  readonly fountain: string;
  /** What the file would leave out, for the writer to read first; null when it holds all of it. */
  readonly losses: string | null;
}

export function fountainExport(script: Script): FountainExport {
  const { fountain, kept } = writeFountainKept(script);
  const losses = new Losses();
  titlePageLosses(script.titlePage, kept.titlePage, losses);

  let pages: Map<number, number> | undefined;
  script.elements.forEach((element, at) => {
    const found = elementLosses(element, kept.elements[at]);
    if (found.length === 0) return;
    pages ??= firstPages(script.elements);
    const start = opening(element);
    const where = `Page ${pages.get(at) ?? 1}${start ? `, “${start}”` : ""}`;
    for (const loss of found) losses.add(loss, where);
  });
  return { fountain, losses: losses.message() };
}

const CUE_LINE_BREAK = "a line break in a character cue, which Fountain puts on one line";
const LINE_BREAK = "an empty line or line break Fountain cannot place here";
const INDENTATION = "spaces at the start of a line, which Fountain keeps only in action";
const CENTRING = "centring, which Fountain cannot give a cue, parenthetical or dialogue";
const EMPHASIS =
  "bold, italic or underline Fountain cannot mark, as where bold and italic cross inside a word";
const MISREAD = "text Fountain would read back differently";

/** What differs, as the page shows it, between an element and what Fountain holds of it. */
function elementLosses(element: Element, held: Element | undefined): string[] {
  if (!held || held.type !== element.type || !!held.dual !== !!element.dual) return [MISREAD];
  const found: string[] = [];
  const lines = element.text === held.text ? [] : shownLines(element);
  const heldLines = element.text === held.text ? [] : shownLines(held);
  if (lines.length !== heldLines.length) {
    found.push(element.type === "character" ? CUE_LINE_BREAK : LINE_BREAK);
  } else if (lines.some((line, i) => line !== heldLines[i])) {
    const indented = lines.every((line, i) => line.trimStart() === heldLines[i]?.trimStart());
    found.push(indented ? INDENTATION : MISREAD);
  }
  if (element.centred && !held.centred) found.push(CENTRING);
  const styled = STYLES.some((style) => element[style] || held[style]);
  if (styled && shownStyles(element) !== shownStyles(held)) found.push(EMPHASIS);
  return found;
}

/** Lines as they print: a tab as a space, without the whitespace ending them. */
function shownLines(element: Element): string[] {
  return element.text.split("\n").map((line) => line.replaceAll("\t", " ").trimEnd());
}

/** The styles of each visible character, in order. */
function shownStyles(element: Element): string {
  const styles: string[] = [];
  for (let i = 0; i < element.text.length; i++) {
    if (/\s/.test(element.text[i] as string)) continue;
    styles.push(STYLES.filter((style) => element[style]?.some(([s, e]) => s <= i && i < e)).join());
  }
  return styles.join("|");
}

/** Fountain's title page trims each line of a field and drops its empty lines. */
function titlePageLosses(page: TitlePage, held: TitlePage, losses: Losses): void {
  for (const [field, name] of Object.entries(TITLE_FIELD_NAMES) as [TitleField, string][]) {
    if (!page[field].trim() || (field === "draftDate" && !page.showDraftDate)) continue;
    // A line break ending a field starts no line on the title page.
    const lines = page[field].replace(/\n$/, "").split("\n");
    const heldLines = held[field].split("\n");
    const where = `Title page, ${name}`;
    if (lines.length !== heldLines.length) {
      losses.add("an empty line, which would end Fountain's title page", where);
    } else if (lines.some((line, i) => line.trimEnd() !== heldLines[i])) {
      losses.add("spaces at the start of a line, which Fountain's title page drops", where);
    }
  }
}

/** The page each element starts on. */
function firstPages(elements: readonly Element[]): Map<number, number> {
  const pages = new Map<number, number>();
  for (const page of paginate(elements)) {
    for (const line of page.lines) {
      if (line.kind === "element" && !pages.has(line.element)) pages.set(line.element, page.number);
    }
  }
  return pages;
}

/** The first words of an element, to find it by. */
function opening(element: Element): string {
  const line = element.text
    .split("\n")
    .map((text) => text.trim())
    .find(Boolean);
  if (!line) return "";
  const end = graphemeStarts(line)?.[30] ?? 30;
  return end < line.length ? `${line.slice(0, end).trimEnd()}…` : line;
}

/** How many kinds of loss the message lists; it counts the rest. */
const LISTED = 6;

/** Each kind of loss, where it is first found, and how many more places hold it. */
class Losses {
  private readonly found = new Map<string, { readonly where: string; more: number }>();

  add(loss: string, where: string): void {
    const seen = this.found.get(loss);
    if (seen) seen.more++;
    else this.found.set(loss, { where, more: 0 });
  }

  message(): string | null {
    if (this.found.size === 0) return null;
    const lines = [...this.found].slice(0, LISTED).map(([loss, { where, more }]) => {
      const also = more ? ` It is in ${more} more ${more === 1 ? "place" : "places"}.` : "";
      return `• ${where}: ${loss}.${also}`;
    });
    if (this.found.size > LISTED) lines.push(`…and ${this.found.size - LISTED} more.`);
    return (
      `A Fountain file of this draft would leave out some of what Tir shows:\n\n${lines.join("\n")}\n\n` +
      "The draft in Tir keeps all of it, and so does a file from Export Final Draft…"
    );
  }
}
