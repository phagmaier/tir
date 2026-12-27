import { CONTINUED, hasContinued, straightApostrophes } from "./format.ts";
import { cueName, cueNameRange, nameKey } from "./formatting-check.ts";
import type { Element, ElementType } from "./model.ts";
import { SCENE_PREFIX, TIME_SEPARATOR } from "./scene-headings.ts";

export type Source = "character" | "extension" | "prefix" | "location" | "time" | "transition";

const BUILT_IN: Readonly<Record<Source, readonly string[]>> = {
  character: [],
  extension: ["(V.O.)", "(O.S.)", "(O.C.)", "(SUBTITLE)", CONTINUED],
  prefix: ["INT.", "EXT.", "INT./EXT.", "I/E.", "EST."],
  location: [],
  time: [
    "DAY",
    "NIGHT",
    "MORNING",
    "AFTERNOON",
    "EVENING",
    "DAWN",
    "DUSK",
    "LATER",
    "MOMENTS LATER",
    "CONTINUOUS",
    "SAME",
    "THE NEXT DAY",
  ],
  transition: [
    "CUT TO:",
    "FADE IN:",
    "FADE OUT",
    "FADE TO:",
    "DISSOLVE TO:",
    "BACK TO:",
    "MATCH CUT TO:",
    "JUMP CUT TO:",
    "FADE TO BLACK",
    "SMASH CUT TO:",
  ],
};

export interface Use {
  readonly source: Source;
  readonly text: string;
}

const prefixStem = (prefix: string) => prefix.toLowerCase().replace(/[.\s]/g, "");

const SUGGESTED_PREFIXES: ReadonlyMap<string, string> = new Map(
  BUILT_IN.prefix.map((prefix) => [prefixStem(prefix), prefix]),
);

export function usesOf(type: ElementType, text: string): Use[] {
  const uses: Use[] = [];
  const add = (source: Source, part: string) => {
    const trimmed = part.trim();
    if (trimmed) uses.push({ source, text: trimmed });
  };
  if (type === "character") {
    const open = text.indexOf("(");
    add("character", open < 0 ? text : text.slice(0, open));
    for (const [extension] of text.matchAll(/\([^()]*\)/g)) add("extension", extension);
  } else if (type === "sceneHeading") {
    const prefix = SCENE_PREFIX.exec(text);
    const dash = text.lastIndexOf(TIME_SEPARATOR);
    if (prefix) {
      const suggested = SUGGESTED_PREFIXES.get(prefixStem(prefix[1] as string));
      if (suggested) add("prefix", suggested);
      const start = prefix[0].length;
      add("location", dash >= start ? text.slice(start, dash) : text.slice(start));
    }
    if (dash >= 0) add("time", text.slice(dash + TIME_SEPARATOR.length));
  } else if (type === "transition") {
    add("transition", text);
  }
  return uses;
}

function tallyKey(text: string): string {
  const composed = text.normalize("NFC");
  const lower = composed.toLowerCase();
  if (lower.length === composed.length) return lower;
  let out = "";
  for (const char of composed) {
    const small = char.toLowerCase();
    out += small.length === char.length ? small : char;
  }
  return out;
}

function entryKey(source: Source, text: string): string {
  return tallyKey(source === "extension" ? straightApostrophes(text) : text);
}

const CONTINUED_KEY = entryKey("extension", CONTINUED);

function restAfter(text: string, typedLength: number): string | null {
  const typedPart = text.normalize("NFC").slice(0, typedLength);
  for (let end = 0; end <= text.length; end++) {
    if (text.slice(0, end).normalize("NFC") === typedPart) return text.slice(end);
  }
  return null;
}

interface Entry {
  readonly uses: number;
  readonly forms: ReadonlyMap<string, number>;
}

export class Tally {
  private readonly sources: ReadonlyMap<Source, ReadonlyMap<string, Entry>>;

  private constructor(sources: ReadonlyMap<Source, ReadonlyMap<string, Entry>>) {
    this.sources = sources;
  }

  static of(elements: Iterable<Pick<Element, "type" | "text">>): Tally {
    const uses: Use[] = [];
    for (const { type, text } of elements) uses.push(...usesOf(type, text));
    return new Tally(new Map()).with([], uses);
  }

  with(removed: readonly Use[], added: readonly Use[]): Tally {
    if (removed.length === 0 && added.length === 0) return this;
    const sources = new Map(this.sources);
    const copied = new Map<Source, Map<string, Entry>>();
    const count = ({ source, text }: Use, by: number) => {
      let entries = copied.get(source);
      if (!entries) {
        entries = new Map(this.sources.get(source));
        copied.set(source, entries);
        sources.set(source, entries);
      }
      const key = entryKey(source, text);
      const entry = entries.get(key);
      const forms = new Map(entry?.forms);
      const form = (forms.get(text) ?? 0) + by;
      if (form > 0) forms.set(text, form);
      else forms.delete(text);
      const uses = (entry?.uses ?? 0) + by;
      if (uses > 0) entries.set(key, { uses, forms });
      else entries.delete(key);
    };
    for (const use of removed) count(use, -1);
    for (const use of added) count(use, 1);
    return new Tally(sources);
  }

  entries(source: Source): ReadonlyMap<string, Entry> {
    return this.sources.get(source) ?? new Map();
  }
}

export function mostUsed(forms: ReadonlyMap<string, number>): string {
  let best = "";
  let most = 0;
  for (const [form, uses] of forms) {
    if (uses > most || (uses === most && form < best)) {
      best = form;
      most = uses;
    }
  }
  return best;
}

export interface Suggestion {
  readonly text: string;
  readonly uses: number;
  readonly rest: string;
}

export interface Suggestions {
  readonly source: Source;
  readonly start: number;
  readonly suffix: string;
  readonly options: readonly Suggestion[];
}

function leadingSpace(text: string): number {
  return text.length - text.trimStart().length;
}

function slotOf(type: ElementType, text: string): Omit<Suggestions, "options"> | null {
  switch (type) {
    case "character": {
      const open = text.lastIndexOf("(");
      if (open >= 0) {
        return text.includes(")", open) ? null : { source: "extension", start: open, suffix: "" };
      }
      const start = leadingSpace(text);
      return start < text.length ? { source: "character", start, suffix: "" } : null;
    }
    case "transition":
      return { source: "transition", start: leadingSpace(text), suffix: "" };
    case "sceneHeading": {
      if (!/\s/.test(text)) return text ? { source: "prefix", start: 0, suffix: " " } : null;
      const dash = text.lastIndexOf(TIME_SEPARATOR);
      if (dash >= 0) return { source: "time", start: dash + TIME_SEPARATOR.length, suffix: "" };
      const prefix = SCENE_PREFIX.exec(text);
      if (!prefix) return null;
      const start = prefix[0].length + leadingSpace(text.slice(prefix[0].length));
      return { source: "location", start, suffix: TIME_SEPARATOR };
    }
    default:
      return null;
  }
}

function speaksAgain(cue: string, sceneCuesNearestFirst: Iterable<string>): boolean {
  const speaker = nameKey(cueName(cue));
  if (!speaker || hasContinued(cue)) return false;
  for (const above of sceneCuesNearestFirst) {
    const last = nameKey(cueName(above));
    if (last) return last === speaker;
  }
  return false;
}

export function suggest(
  tally: Tally,
  type: ElementType,
  text: string,
  own: readonly Use[],
  sceneCuesNearestFirst: Iterable<string> = [],
): Suggestions | null {
  const slot = slotOf(type, text);
  if (!slot) return null;
  const typed = entryKey(slot.source, text.slice(slot.start));
  const counted = tally.with(own, []).entries(slot.source);
  const builtIn = BUILT_IN[slot.source];
  const known = new Map<
    string,
    { readonly text: string; readonly uses: number; readonly order: number }
  >();
  builtIn.forEach((form, order) => {
    known.set(entryKey(slot.source, form), { text: form, uses: 0, order });
  });
  for (const [key, { uses, forms }] of counted) {
    known.set(key, { text: mostUsed(forms), uses, order: known.get(key)?.order ?? builtIn.length });
  }
  if (known.has(typed)) return null;
  const continuedPlace =
    slot.source === "extension" && speaksAgain(text, sceneCuesNearestFirst) ? -1 : 1;
  const place = (key: string) => (key === CONTINUED_KEY ? continuedPlace : 0);
  const options = [...known]
    .filter(([key]) => key.startsWith(typed))
    .flatMap(([key, { text, uses, order }]) => {
      const rest = restAfter(text, typed.length);
      return rest === null ? [] : [{ key, text, uses, order, rest }];
    })
    .sort(
      (a, b) =>
        place(a.key) - place(b.key) ||
        b.uses - a.uses ||
        a.order - b.order ||
        (a.key < b.key ? -1 : 1),
    )
    .map(({ text, uses, rest }) => ({ text, uses, rest }));
  return options.length ? { ...slot, options } : null;
}

export function suggestNextSpeaker(
  tally: Tally,
  text: string,
  sceneCuesNearestFirst: Iterable<string>,
): Suggestions | null {
  const names = new Map<string, string>();
  for (const cue of sceneCuesNearestFirst) {
    const name = cue.slice(...cueNameRange(cue));
    const key = nameKey(cueName(cue));
    if (name && !names.has(key)) names.set(key, name);
  }
  const [last, ...others] = names.values();
  if (last === undefined) return null;
  const known = tally.entries("character");
  const options = [...others, last].map((name) => {
    const entry = known.get(entryKey("character", name));
    const written = entry ? mostUsed(entry.forms) : name;
    return { text: written, uses: entry?.uses ?? 0, rest: written };
  });
  return { source: "character", start: text.length, suffix: "", options };
}
