import { isRecord } from "./json.ts";

export interface TextPoint {
  readonly element: number;
  readonly offset: number;
}

export type Caret = TextPoint;

export interface View {
  readonly line: TextPoint;
  readonly below: number;
  readonly pan: number;
}

export interface ScriptPlace {
  readonly texts: readonly string[];
  readonly caret: Caret;
  readonly view?: View;
}

export interface Restored {
  readonly caret: Caret;
  readonly view?: View;
}

export interface DraftAt {
  readonly project: string;
  readonly draft: string;
  readonly folder: string;
  readonly file: string;
}

interface KeptPoint extends TextPoint {
  readonly digest: string;
  readonly nearby: string;
}

export interface KeptView extends KeptPoint {
  readonly below: number;
  readonly pan: number;
}

export interface KeptPlace extends DraftAt, KeptPoint {
  readonly library: string | null;
  readonly view?: KeptView;
}

export const MOST_PLACES = 50;

function digestOf(text: string): string {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const unit = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ unit, 2654435761);
    h2 = Math.imul(h2 ^ unit, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (0x100000000 * (h2 & 0x1fffff) + (h1 >>> 0)).toString(36);
}

const ownDigest = (texts: readonly string[], element: number) => digestOf(texts[element] ?? "");

const nearbyDigest = (texts: readonly string[], element: number) =>
  digestOf(
    JSON.stringify([texts[element - 1] ?? null, texts[element], texts[element + 1] ?? null]),
  );

const keptPoint = (texts: readonly string[], { element, offset }: TextPoint): KeptPoint => ({
  element,
  offset,
  digest: ownDigest(texts, element),
  nearby: nearbyDigest(texts, element),
});

export function keptPlace(
  library: string | null,
  at: DraftAt,
  { texts, caret, view }: ScriptPlace,
): KeptPlace {
  const { project, draft, folder, file } = at;
  return {
    library,
    project,
    draft,
    folder,
    file,
    ...keptPoint(texts, caret),
    ...(view ? { view: { ...keptPoint(texts, view.line), below: view.below, pan: view.pan } } : {}),
  };
}

function foundPoint(texts: readonly string[], kept: KeptPoint): TextPoint | null {
  const ownMatches = (element: number) => ownDigest(texts, element) === kept.digest;
  const nearbyMatches = (element: number) => nearbyDigest(texts, element) === kept.nearby;
  const at = (element: number): TextPoint => ({
    element,
    offset: Math.min(kept.offset, texts[element]?.length ?? 0),
  });
  if (kept.element < texts.length && ownMatches(kept.element) && nearbyMatches(kept.element)) {
    return at(kept.element);
  }
  const owners = texts.flatMap((_, element) => (ownMatches(element) ? [element] : []));
  const [only, ...others] = owners.length === 1 ? owners : owners.filter(nearbyMatches);
  return only !== undefined && others.length === 0 ? at(only) : null;
}

export function restoredPlace(texts: readonly string[], place: KeptPlace): Restored | null {
  const caret = foundPoint(texts, place);
  if (!caret) return null;
  const { view } = place;
  const line = view && foundPoint(texts, view);
  return view && line ? { caret, view: { line, below: view.below, pan: view.pan } } : { caret };
}

const sameDraft = (place: KeptPlace, library: string | null, at: DraftAt) =>
  place.library === library && place.project === at.project && place.draft === at.draft;

const sameLocation = (place: KeptPlace, at: DraftAt) =>
  place.folder === at.folder && place.file === at.file;

export function placeFor(
  places: readonly KeptPlace[],
  library: string | null,
  at: DraftAt,
  heldElsewhere: boolean,
): KeptPlace | undefined {
  return places.find(
    (place) => sameDraft(place, library, at) && (!heldElsewhere || sameLocation(place, at)),
  );
}

const FIELDS = [
  "library",
  "project",
  "draft",
  "folder",
  "file",
  "element",
  "offset",
  "digest",
  "nearby",
] as const satisfies readonly (keyof KeptPlace)[];

const VIEW_FIELDS = [
  "element",
  "offset",
  "digest",
  "nearby",
  "below",
  "pan",
] as const satisfies readonly (keyof KeptView)[];

const sameView = (a: KeptView | undefined, b: KeptView | undefined) =>
  a && b ? VIEW_FIELDS.every((field) => a[field] === b[field]) : a === b;

const samePlace = (a: KeptPlace, b: KeptPlace) =>
  FIELDS.every((field) => a[field] === b[field]) && sameView(a.view, b.view);

export function withPlace(places: readonly KeptPlace[], kept: KeptPlace): readonly KeptPlace[] {
  if (places[0] && samePlace(places[0], kept)) return places;
  const others = places.filter(
    (place) => !(sameDraft(place, kept.library, kept) && sameLocation(place, kept)),
  );
  return [kept, ...others].slice(0, MOST_PLACES);
}

const isName = (value: unknown): value is string => typeof value === "string" && value !== "";

const isCount = (value: unknown): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 0;

const isShare = (value: unknown): value is number =>
  typeof value === "number" && value >= 0 && value <= 1;

const isDepth = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value) && value >= 0;

function readPoint(data: Record<string, unknown>): KeptPoint | null {
  const { element, offset, digest, nearby } = data;
  if (!isCount(element) || !isCount(offset) || !isName(digest) || !isName(nearby)) return null;
  return { element, offset, digest, nearby };
}

function readView(data: unknown): KeptView | null {
  if (!isRecord(data) || !isDepth(data.below) || !isShare(data.pan)) return null;
  const point = readPoint(data);
  return point && { ...point, below: data.below, pan: data.pan };
}

function readPlace(data: unknown): KeptPlace | null {
  if (!isRecord(data)) return null;
  const { library = null, project, draft, folder, file } = data;
  if (library !== null && typeof library !== "string") return null;
  if (!isName(project) || !isName(draft) || !isName(folder) || !isName(file)) return null;
  const point = readPoint(data);
  if (!point) return null;
  const view = readView(data.view);
  return { library, project, draft, folder, file, ...point, ...(view ? { view } : {}) };
}

export function readPlaces(data: unknown): readonly KeptPlace[] {
  if (!Array.isArray(data)) return [];
  return data.flatMap((place) => readPlace(place) ?? []).slice(0, MOST_PLACES);
}
