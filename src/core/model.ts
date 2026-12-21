export const ELEMENT_TYPES = [
  "sceneHeading",
  "action",
  "character",
  "parenthetical",
  "dialogue",
  "transition",
  "shot",
  "general",
] as const;
export type ElementType = (typeof ELEMENT_TYPES)[number];

export const STYLES = ["bold", "italic", "underline"] as const;
export type Style = (typeof STYLES)[number];

export const FLAGS = ["centred", "dual", "pageBreakBefore"] as const;
export type Flag = (typeof FLAGS)[number];

export type Span = readonly [start: number, end: number];

export interface Element
  extends Readonly<Partial<Record<Style, readonly Span[]>>>,
    Readonly<Partial<Record<Flag, true>>> {
  readonly type: ElementType;
  readonly text: string;
}

export const TITLE_FIELDS = [
  "title",
  "credit",
  "authors",
  "source",
  "contact",
  "draftDate",
] as const;
export type TitleField = (typeof TITLE_FIELDS)[number];

export interface TitlePage extends Readonly<Record<TitleField, string>> {
  readonly showDraftDate: boolean;
}

export const TITLE_FIELD_NAMES: Readonly<Record<TitleField, string>> = {
  title: "Title",
  credit: "Credit",
  authors: "Author(s)",
  source: "Source",
  contact: "Contact",
  draftDate: "Draft and date",
};

export const ANNOTATION_KINDS = ["bookmark", "note"] as const;
export type AnnotationKind = (typeof ANNOTATION_KINDS)[number];

export interface Annotation {
  readonly id: string;
  readonly kind: AnnotationKind;
  readonly text?: string;
  readonly detached?: string;
}

export type Anchor = readonly [start: number, end: number, id: string];

export interface Annotations {
  readonly list: readonly Annotation[];
  readonly anchors: readonly (readonly Anchor[])[];
}

export interface Script {
  readonly titlePage: TitlePage;
  readonly elements: readonly Element[];
  readonly annotations?: Annotations;
}

export function titlePageWith(
  fieldText: (field: TitleField) => string,
  showDraftDate: boolean,
): TitlePage {
  const fields = Object.fromEntries(TITLE_FIELDS.map((field) => [field, fieldText(field)]));
  return { ...(fields as Record<TitleField, string>), showDraftDate };
}

const EMPTY_TITLE_PAGE = titlePageWith(() => "", false);

export function emptyTitlePage(): TitlePage {
  return { ...EMPTY_TITLE_PAGE };
}

export function newTitlePage(): TitlePage {
  return { ...emptyTitlePage(), credit: "Written by" };
}

export function sameTitlePage(a: TitlePage, b: TitlePage): boolean {
  return (
    a === b ||
    (TITLE_FIELDS.every((field) => a[field] === b[field]) && a.showDraftDate === b.showDraftDate)
  );
}

export type TitlePageChoice = "standard" | "titleOnly" | "none";

export function exportedTitlePage(page: TitlePage, choice: TitlePageChoice): TitlePage | null {
  switch (choice) {
    case "standard":
      return page;
    case "titleOnly":
      return { ...emptyTitlePage(), title: page.title };
    case "none":
      return null;
  }
}

export interface DraftInfo {
  readonly name: string;
  readonly file: string;
  readonly id?: string;
}

export interface ProjectInfo {
  readonly name: string;
  readonly id?: string;
  readonly cover?: string;
  readonly drafts: readonly DraftInfo[];
  readonly activeDraft: DraftInfo["file"];
}

export function normaliseAnchors(anchors: readonly Anchor[]): Anchor[] {
  const byId = new Map<string, Span[]>();
  for (const [start, end, id] of anchors) {
    const spans = byId.get(id) ?? [];
    spans.push([start, end]);
    byId.set(id, spans);
  }
  const merged: Anchor[] = [];
  for (const [id, spans] of byId) {
    for (const [start, end] of normaliseSpans(spans)) merged.push([start, end, id]);
  }
  return merged.sort(
    (a, b) => a[0] - b[0] || a[1] - b[1] || (a[2] < b[2] ? -1 : a[2] > b[2] ? 1 : 0),
  );
}

export function normaliseSpans(spans: readonly Span[]): Span[] {
  const sorted = spans.filter(([start, end]) => end > start).sort((a, b) => a[0] - b[0]);
  const merged: [number, number][] = [];
  for (const [start, end] of sorted) {
    const last = merged.at(-1);
    if (last && start <= last[1]) last[1] = Math.max(last[1], end);
    else merged.push([start, end]);
  }
  return merged;
}
