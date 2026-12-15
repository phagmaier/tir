import { isRecord } from "./json.ts";

export interface Caret {
  readonly element: number;
  readonly offset: number;
}

export interface DraftAt {
  readonly project: string;
  readonly draft: string;
  readonly folder: string;
  readonly file: string;
}

export interface KeptPlace extends DraftAt, Caret {
  readonly library: string | null;
  readonly digest: string;
  readonly nearby: string;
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

export function keptPlace(
  library: string | null,
  at: DraftAt,
  texts: readonly string[],
  { element, offset }: Caret,
): KeptPlace {
  const { project, draft, folder, file } = at;
  return {
    library,
    project,
    draft,
    folder,
    file,
    element,
    offset,
    digest: ownDigest(texts, element),
    nearby: nearbyDigest(texts, element),
  };
}

export function restoredCaret(texts: readonly string[], place: KeptPlace): Caret | null {
  const ownMatches = (element: number) => ownDigest(texts, element) === place.digest;
  const nearbyMatches = (element: number) => nearbyDigest(texts, element) === place.nearby;
  const at = (element: number): Caret => ({
    element,
    offset: Math.min(place.offset, texts[element]?.length ?? 0),
  });
  if (place.element < texts.length && ownMatches(place.element) && nearbyMatches(place.element)) {
    return at(place.element);
  }
  const owners = texts.flatMap((_, element) => (ownMatches(element) ? [element] : []));
  const [only, ...others] = owners.length === 1 ? owners : owners.filter(nearbyMatches);
  return only !== undefined && others.length === 0 ? at(only) : null;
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

const samePlace = (a: KeptPlace, b: KeptPlace) => FIELDS.every((field) => a[field] === b[field]);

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

function readPlace(data: unknown): KeptPlace | null {
  if (!isRecord(data)) return null;
  const { library = null, project, draft, folder, file, element, offset, digest, nearby } = data;
  if (library !== null && typeof library !== "string") return null;
  if (!isName(project) || !isName(draft) || !isName(folder) || !isName(file)) return null;
  if (!isCount(element) || !isCount(offset) || !isName(digest) || !isName(nearby)) return null;
  return { library, project, draft, folder, file, element, offset, digest, nearby };
}

export function readPlaces(data: unknown): readonly KeptPlace[] {
  if (!Array.isArray(data)) return [];
  return data.flatMap((place) => readPlace(place) ?? []).slice(0, MOST_PLACES);
}
