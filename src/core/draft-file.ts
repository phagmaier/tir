import { isRecord, JsonFile, oneLineJson, Refusal } from "./json.ts";
import {
  ANNOTATION_KINDS,
  type Anchor,
  type Annotation,
  type AnnotationKind,
  type Annotations,
  ELEMENT_TYPES,
  type Element,
  type ElementType,
  FLAGS,
  normaliseAnchors,
  normaliseSpans,
  type Script,
  type Span,
  STYLES,
  TITLE_FIELDS,
  type TitleField,
  type TitlePage,
  titlePageWith,
} from "./model.ts";
import {
  offsetsWithoutControlCharacters,
  styledWithoutControlCharacters,
  withoutControlCharacters,
} from "./styled-text.ts";

const DRAFT_FORMAT = "tir-draft";
const PLAIN_VERSION = 1;
const ANNOTATED_VERSION = 2;
export const DRAFT_VERSION = ANNOTATED_VERSION;

export type ReadResult =
  | { readonly ok: true; readonly script: Script }
  | { readonly ok: false; readonly error: string };

const DRAFT_FILE = new JsonFile("draft", DRAFT_FORMAT, DRAFT_VERSION);

const PLAIN_KEYS = ["format", "version", "titlePage", "elements"] as const;
const ANNOTATED_KEYS = [...PLAIN_KEYS, "annotations"] as const;
const TITLE_PAGE_KEYS = [...TITLE_FIELDS, "showDraftDate"] as const;
const ELEMENT_KEYS = ["type", "text", ...STYLES, ...FLAGS] as const;
const ANCHORED_ELEMENT_KEYS = [...ELEMENT_KEYS, "anchors"] as const;
const ANNOTATION_KEYS = ["id", "kind", "text", "detached"] as const;

export function writeDraft(script: Script): string {
  const titlePage = TITLE_PAGE_KEYS.map(
    (key) => `    ${JSON.stringify(key)}: ${JSON.stringify(script.titlePage[key])}`,
  ).join(",\n");
  const annotations = script.annotations?.list.length ? script.annotations : undefined;
  const elements = script.elements
    .map((element, i) => `    ${elementLine(element, annotations?.anchors[i])}`)
    .join(",\n");
  const listed = annotations ? annotationLines(annotations) : [];
  const text = [
    "{",
    `  "format": ${JSON.stringify(DRAFT_FORMAT)},`,
    `  "version": ${annotations ? ANNOTATED_VERSION : PLAIN_VERSION},`,
    `  "titlePage": {\n${titlePage}\n  },`,
    `${elements ? `  "elements": [\n${elements}\n  ]` : `  "elements": []`}${annotations ? "," : ""}`,
    ...(annotations ? [`  "annotations": [\n${listed.join(",\n")}\n  ]`] : []),
    "}",
    "",
  ].join("\n");
  return DRAFT_FILE.readBack(text, readScript);
}

function elementLine(element: Element, anchors: readonly Anchor[] = []): string {
  const ordered: Record<string, unknown> = { type: element.type, text: element.text };
  for (const style of STYLES) {
    const spans = normaliseSpans(element[style] ?? []);
    if (spans.length > 0) ordered[style] = spans;
  }
  const anchored = normaliseAnchors(anchors);
  if (anchored.length > 0) ordered.anchors = anchored;
  for (const flag of FLAGS) if (element[flag]) ordered[flag] = true;
  return oneLineJson(ordered);
}

function annotationLines({ list, anchors }: Annotations): string[] {
  const anchored = new Set(anchors.flatMap((spans) => spans.map(([, , id]) => id)));
  return list.map((annotation) => {
    const ordered: Record<string, unknown> = { id: annotation.id, kind: annotation.kind };
    if (annotation.kind === "note") ordered.text = annotation.text ?? "";
    if (!anchored.has(annotation.id)) ordered.detached = annotation.detached ?? "";
    return `    ${oneLineJson(ordered)}`;
  });
}

export function readDraft(text: string): ReadResult {
  const read = DRAFT_FILE.read(text, readScript);
  return read.ok ? { ok: true, script: read.value } : read;
}

function readScript(data: Record<string, unknown>, version: number): Script {
  const annotated = version >= ANNOTATED_VERSION;
  DRAFT_FILE.rejectUnknownKeys(data, annotated ? ANNOTATED_KEYS : PLAIN_KEYS, "the file");
  if (!Array.isArray(data.elements)) throw DRAFT_FILE.damaged("the element list is missing");
  const titlePage = readTitlePage(data.titlePage);
  if (!annotated) {
    return {
      titlePage,
      elements: data.elements.map((element, index) => readElement(element, index + 1)),
    };
  }
  const elements: Element[] = [];
  const typed: string[] = [];
  const written: Anchor[][] = [];
  data.elements.forEach((item, index) => {
    elements.push(readElement(item, index + 1, ANCHORED_ELEMENT_KEYS));
    const record = item as Record<string, unknown>;
    typed.push(record.text as string);
    written.push(readAnchors(record, index + 1));
  });
  const list = readAnnotations(data.annotations, written);
  if (list.length === 0) return { titlePage, elements };
  const anchors = written.map((spans, i) =>
    anchorsWithoutControlCharacters(spans, typed[i] as string),
  );
  const kept = new Set(anchors.flatMap((spans) => spans.map(([, , id]) => id)));
  return {
    titlePage,
    elements,
    annotations: {
      list: list.map((annotation) =>
        kept.has(annotation.id) || annotation.detached !== undefined
          ? annotation
          : { ...annotation, detached: "" },
      ),
      anchors,
    },
  };
}

function readTitlePage(data: unknown): TitlePage {
  if (!isRecord(data)) throw DRAFT_FILE.damaged("the title page is missing");
  DRAFT_FILE.rejectUnknownKeys(data, TITLE_PAGE_KEYS, "the title page");
  const text = (key: TitleField): string => {
    const value = data[key];
    if (typeof value !== "string")
      throw DRAFT_FILE.damaged(`the title page's "${key}" is missing or not text`);
    return withoutControlCharacters(value);
  };
  if (typeof data.showDraftDate !== "boolean") {
    throw DRAFT_FILE.damaged(`the title page's "showDraftDate" is missing or not true or false`);
  }
  return titlePageWith(text, data.showDraftDate);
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

function readElement(
  data: unknown,
  number: number,
  keys: readonly string[] = ELEMENT_KEYS,
): Element {
  const where = `element ${number}`;
  if (!isRecord(data)) throw DRAFT_FILE.damaged(`${where} is not an element`);
  DRAFT_FILE.rejectUnknownKeys(data, keys, where);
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
  return styledWithoutControlCharacters(element);
}

function readSpans(data: unknown, length: number, what: string): Span[] {
  if (!Array.isArray(data)) throw DRAFT_FILE.damaged(`${what} is not a list of spans`);
  return data.map((span): Span => {
    if (!Array.isArray(span) || span.length !== 2 || !withinText(span[0], span[1], length)) {
      throw DRAFT_FILE.damaged(`${what} has a span outside the text: ${JSON.stringify(span)}`);
    }
    return [span[0], span[1]];
  });
}

function withinText(start: unknown, end: unknown, length: number): boolean {
  return (
    Number.isInteger(start) &&
    Number.isInteger(end) &&
    (start as number) >= 0 &&
    (start as number) < (end as number) &&
    (end as number) <= length
  );
}

function readAnchors(data: Record<string, unknown>, number: number): Anchor[] {
  if (data.anchors === undefined) return [];
  const what = `element ${number}'s anchors`;
  const { length } = data.text as string;
  if (!Array.isArray(data.anchors)) throw DRAFT_FILE.damaged(`${what} are not a list`);
  return data.anchors.map((anchor): Anchor => {
    if (!Array.isArray(anchor) || anchor.length !== 3 || !isId(anchor[2])) {
      throw DRAFT_FILE.damaged(
        `${what} include one without an annotation: ${JSON.stringify(anchor)}`,
      );
    }
    if (!withinText(anchor[0], anchor[1], length)) {
      throw DRAFT_FILE.damaged(`${what} include one outside the text: ${JSON.stringify(anchor)}`);
    }
    return [anchor[0], anchor[1], anchor[2]];
  });
}

function anchorsWithoutControlCharacters(anchors: readonly Anchor[], text: string): Anchor[] {
  const keptBefore = offsetsWithoutControlCharacters(text);
  if (!keptBefore) return normaliseAnchors(anchors);
  return normaliseAnchors(
    anchors.map(
      ([start, end, id]): Anchor => [keptBefore[start] as number, keptBefore[end] as number, id],
    ),
  );
}

function readAnnotations(data: unknown, anchors: readonly (readonly Anchor[])[]): Annotation[] {
  const anchored = new Set<string>();
  for (const spans of anchors) for (const [, , id] of spans) anchored.add(id);
  if (data !== undefined && !Array.isArray(data)) {
    throw DRAFT_FILE.damaged("the annotation list is not a list");
  }
  const listed = new Set<string>();
  const list = (data ?? []).map((item: unknown, index: number): Annotation => {
    const where = `annotation ${index + 1}`;
    if (!isRecord(item)) throw DRAFT_FILE.damaged(`${where} is not an annotation`);
    DRAFT_FILE.rejectUnknownKeys(item, ANNOTATION_KEYS, where);
    const { id, kind, text, detached } = item;
    if (!isId(id)) throw DRAFT_FILE.damaged(`${where} has no identity`);
    if (listed.has(id)) throw DRAFT_FILE.damaged(`${where} repeats another's identity`);
    listed.add(id);
    if (!isAnnotationKind(kind)) {
      throw DRAFT_FILE.damaged(`${where} has an unknown kind ${JSON.stringify(kind)}`);
    }
    if (kind === "note" ? typeof text !== "string" : text !== undefined) {
      throw DRAFT_FILE.damaged(
        kind === "note" ? `${where} is a note without text` : `${where} is a ${kind} with text`,
      );
    }
    if (detached !== undefined && typeof detached !== "string") {
      throw DRAFT_FILE.damaged(`${where}'s detached text is not text`);
    }
    if (anchored.has(id) === (detached !== undefined)) {
      throw DRAFT_FILE.damaged(
        anchored.has(id)
          ? `${where} is marked as detached but is anchored in the script`
          : `${where} is anchored nowhere but is not marked as detached`,
      );
    }
    return {
      id,
      kind,
      ...(typeof text === "string" ? { text: withoutControlCharacters(text) } : {}),
      ...(typeof detached === "string" ? { detached: withoutControlCharacters(detached) } : {}),
    };
  });
  for (const id of anchored) {
    if (!listed.has(id)) {
      throw DRAFT_FILE.damaged(`the script anchors an annotation the draft does not list: ${id}`);
    }
  }
  return list;
}

function isId(value: unknown): value is string {
  return typeof value === "string" && value !== "";
}

function isAnnotationKind(value: unknown): value is AnnotationKind {
  return (ANNOTATION_KINDS as readonly unknown[]).includes(value);
}

function isElementType(value: unknown): value is ElementType {
  return (ELEMENT_TYPES as readonly unknown[]).includes(value);
}
