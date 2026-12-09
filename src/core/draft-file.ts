import { isRecord, JsonFile, oneLineJson, Refusal } from "./json.ts";
import {
  ELEMENT_TYPES,
  type Element,
  type ElementType,
  normaliseSpans,
  type Script,
  type Span,
  STYLES,
  type TitlePage,
} from "./model.ts";

export const DRAFT_FORMAT = "tir-draft";
export const DRAFT_VERSION = 1;

export type ReadResult =
  | { readonly ok: true; readonly script: Script }
  | { readonly ok: false; readonly error: string };

const DRAFT_FILE = new JsonFile("draft", DRAFT_FORMAT, DRAFT_VERSION);

const TOP_KEYS = ["format", "version", "titlePage", "elements"] as const;
const TITLE_PAGE_TEXT_KEYS = [
  "title",
  "credit",
  "authors",
  "source",
  "contact",
  "draftDate",
] as const satisfies readonly (keyof TitlePage)[];
const TITLE_PAGE_KEYS = [...TITLE_PAGE_TEXT_KEYS, "showDraftDate"] as const;
const FLAGS = ["centred", "dual", "pageBreakBefore"] as const;
const ELEMENT_KEYS = ["type", "text", ...STYLES, ...FLAGS] as const;

export function writeDraft(script: Script): string {
  const titlePage = TITLE_PAGE_KEYS.map(
    (key) => `    ${JSON.stringify(key)}: ${JSON.stringify(script.titlePage[key])}`,
  ).join(",\n");
  const elements = script.elements.map((element) => `    ${elementLine(element)}`).join(",\n");
  const text = [
    "{",
    `  "format": ${JSON.stringify(DRAFT_FORMAT)},`,
    `  "version": ${DRAFT_VERSION},`,
    `  "titlePage": {\n${titlePage}\n  },`,
    elements ? `  "elements": [\n${elements}\n  ]` : `  "elements": []`,
    "}",
    "",
  ].join("\n");
  return DRAFT_FILE.readBack(text, readScript);
}

function elementLine(element: Element): string {
  const ordered: Record<string, unknown> = { type: element.type, text: element.text };
  for (const style of STYLES) {
    const spans = normaliseSpans(element[style] ?? []);
    if (spans.length > 0) ordered[style] = spans;
  }
  for (const flag of FLAGS) if (element[flag]) ordered[flag] = true;
  return oneLineJson(ordered);
}

export function readDraft(text: string): ReadResult {
  const read = DRAFT_FILE.read(text, readScript);
  return read.ok ? { ok: true, script: read.value } : read;
}

function readScript(data: Record<string, unknown>): Script {
  DRAFT_FILE.rejectUnknownKeys(data, TOP_KEYS, "the file");
  if (!Array.isArray(data.elements)) throw DRAFT_FILE.damaged("the element list is missing");
  return {
    titlePage: readTitlePage(data.titlePage),
    elements: data.elements.map((element, index) => readElement(element, index + 1)),
  };
}

function readTitlePage(data: unknown): TitlePage {
  if (!isRecord(data)) throw DRAFT_FILE.damaged("the title page is missing");
  DRAFT_FILE.rejectUnknownKeys(data, TITLE_PAGE_KEYS, "the title page");
  const text = (key: (typeof TITLE_PAGE_TEXT_KEYS)[number]): string => {
    const value = data[key];
    if (typeof value !== "string")
      throw DRAFT_FILE.damaged(`the title page's "${key}" is missing or not text`);
    return value;
  };
  if (typeof data.showDraftDate !== "boolean") {
    throw DRAFT_FILE.damaged(`the title page's "showDraftDate" is missing or not true or false`);
  }
  return {
    title: text("title"),
    credit: text("credit"),
    authors: text("authors"),
    source: text("source"),
    contact: text("contact"),
    draftDate: text("draftDate"),
    showDraftDate: data.showDraftDate,
  };
}

export function readElementList(data: unknown): Element[] | null {
  if (!Array.isArray(data)) return null;
  try {
    return data.map((element, index) => readElement(element, index + 1));
  } catch (error) {
    if (error instanceof Refusal) return null;
    throw error;
  }
}

function readElement(data: unknown, number: number): Element {
  const where = `element ${number}`;
  if (!isRecord(data)) throw DRAFT_FILE.damaged(`${where} is not an element`);
  DRAFT_FILE.rejectUnknownKeys(data, ELEMENT_KEYS, where);
  const type = data.type;
  if (!isElementType(type)) {
    throw DRAFT_FILE.damaged(`${where} has an unknown type ${JSON.stringify(type)}`);
  }
  const text = data.text;
  if (typeof text !== "string") throw DRAFT_FILE.damaged(`${where} has no text`);

  const element: { -readonly [K in keyof Element]: Element[K] } = { type, text };
  for (const style of STYLES) {
    if (data[style] === undefined) continue;
    const spans = normaliseSpans(
      readSpans(data[style], text.length, `${where}'s ${style} styling`),
    );
    if (spans.length > 0) element[style] = spans;
  }
  for (const flag of FLAGS) {
    if (data[flag] === undefined) continue;
    if (data[flag] !== true) throw DRAFT_FILE.damaged(`${where}'s "${flag}" can only be true`);
    element[flag] = true;
  }
  if (element.dual && type !== "character") {
    throw DRAFT_FILE.damaged(`${where} is marked as dual dialogue but is not a character cue`);
  }
  return element;
}

function readSpans(data: unknown, length: number, what: string): Span[] {
  if (!Array.isArray(data)) throw DRAFT_FILE.damaged(`${what} is not a list of spans`);
  return data.map((span): Span => {
    const valid =
      Array.isArray(span) &&
      span.length === 2 &&
      Number.isInteger(span[0]) &&
      Number.isInteger(span[1]) &&
      span[0] >= 0 &&
      span[0] < span[1] &&
      span[1] <= length;
    if (!valid) {
      throw DRAFT_FILE.damaged(`${what} has a span outside the text: ${JSON.stringify(span)}`);
    }
    return [span[0], span[1]];
  });
}

function isElementType(value: unknown): value is ElementType {
  return (ELEMENT_TYPES as readonly unknown[]).includes(value);
}
