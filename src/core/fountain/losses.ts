import { shortened } from "../layout.ts";
import {
  type Element,
  type Script,
  STYLES,
  TITLE_FIELD_NAMES,
  type TitleField,
  type TitlePage,
} from "../model.ts";
import { paginate } from "../paginate.ts";
import { visibleStyles } from "./inline.ts";
import { shownLines, writeFountainKept } from "./write.ts";

export interface FountainExport {
  readonly fountain: string;
  readonly losses: string | null;
}

export function fountainExport(script: Script): FountainExport {
  const { fountain, kept } = writeFountainKept(script);
  const losses = new Losses();
  titlePageLosses(script.titlePage, losses);

  let pages: Map<number, number> | undefined;
  script.elements.forEach((element, at) => {
    const found = elementLosses(element, kept.elements[at]);
    if (found.length === 0) return;
    pages ??= startingPages(script.elements);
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
const TITLE_EMPTY_LINE = "an empty line, which would end Fountain's title page";
const TITLE_INDENTATION = "spaces at the start of a line, which Fountain's title page drops";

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
  if (styled && visibleStyles(element) !== visibleStyles(held)) found.push(EMPHASIS);
  return found;
}

function titlePageLosses(page: TitlePage, losses: Losses): void {
  for (const [field, name] of Object.entries(TITLE_FIELD_NAMES) as [TitleField, string][]) {
    if (!page[field].trim() || (field === "draftDate" && !page.showDraftDate)) continue;
    const lines = page[field].replace(/\n$/, "").split("\n");
    const where = `Title page, ${name}`;
    if (lines.some((line) => !line.trim())) losses.add(TITLE_EMPTY_LINE, where);
    if (lines.some((line) => line.trim() && line !== line.trimStart())) {
      losses.add(TITLE_INDENTATION, where);
    }
  }
}

function startingPages(elements: readonly Element[]): Map<number, number> {
  const pages = new Map<number, number>();
  for (const page of paginate(elements)) {
    for (const line of page.lines) {
      if (line.kind === "element" && !pages.has(line.element)) pages.set(line.element, page.number);
    }
  }
  return pages;
}

const OPENING_LENGTH = 30;

function opening(element: Element): string {
  const line = element.text
    .split("\n")
    .map((text) => text.trim())
    .find(Boolean);
  return line ? shortened(line, OPENING_LENGTH) : "";
}

const LISTED_KINDS = 6;

class Losses {
  private readonly found = new Map<string, { readonly where: string; more: number }>();

  add(loss: string, where: string): void {
    const seen = this.found.get(loss);
    if (seen) seen.more++;
    else this.found.set(loss, { where, more: 0 });
  }

  message(): string | null {
    if (this.found.size === 0) return null;
    const lines = [...this.found].slice(0, LISTED_KINDS).map(([loss, { where, more }]) => {
      const also = more ? ` It is in ${more} more ${more === 1 ? "place" : "places"}.` : "";
      return `• ${where}: ${loss}.${also}`;
    });
    if (this.found.size > LISTED_KINDS) lines.push(`…and ${this.found.size - LISTED_KINDS} more.`);
    return (
      `A Fountain file of this draft would leave out some of what Tir shows:\n\n${lines.join("\n")}\n\n` +
      "The draft in Tir keeps all of it, and so does a file from Export Final Draft…"
    );
  }
}
