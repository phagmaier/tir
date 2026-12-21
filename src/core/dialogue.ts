import {
  capitals,
  displayedText,
  type SpeechRange,
  speechAt,
  speechPairedWith,
  straightApostrophes,
} from "./format.ts";
import { cueName, isSpoken } from "./formatting-check.ts";
import type { Element } from "./model.ts";
import type { ScriptMap } from "./script-map.ts";
import { withoutControlCharacters } from "./styled-text.ts";
import { mostUsed } from "./suggestions.ts";

export interface Speech extends SpeechRange {
  readonly scene: number | null;
  readonly page: number;
  readonly dualWith?: string;
  readonly partner?: SpeechRange;
}

export interface Speaker {
  readonly key: string;
  readonly name: string;
  readonly speeches: readonly Speech[];
}

export interface SpeechInScene {
  readonly found?: Speech;
  readonly before?: Speech;
  readonly after?: Speech;
}

export type RenameRefusal =
  | { readonly kind: "gone" | "empty" | "multiline" | "parenthesised" | "unchanged" }
  | { readonly kind: "taken"; readonly speaker: string };

export type SpeakerName = Pick<Speaker, "key" | "name">;

export type Renaming =
  | {
      readonly ok: true;
      readonly name: string;
      readonly from: SpeakerName;
      readonly to: SpeakerName;
      readonly cues: readonly number[];
    }
  | { readonly ok: false; readonly refusal: RenameRefusal; readonly cues: readonly number[] };

interface Part {
  readonly forms: Map<string, number>;
  readonly speeches: Speech[];
}

const LINE_BREAK = /[\n\r\u2028\u2029]/u;
const PARENTHESIS = /[()]/u;

function speakerKey(name: string): string {
  return straightApostrophes(name).toLowerCase().normalize("NFC");
}

export function spokenBy(element: Element, key: string): boolean {
  return element.type === "character" && speakerKey(cueName(element.text)) === key;
}

function cuesOf(elements: readonly Element[], key: string): number[] {
  const cues: number[] = [];
  elements.forEach((element, index) => {
    if (spokenBy(element, key)) cues.push(index);
  });
  return cues;
}

function usualName(elements: readonly Element[], cues: readonly number[]): string {
  const forms = new Map<string, number>();
  for (const cue of cues) {
    const form = cueName((elements[cue] as Element).text);
    forms.set(form, (forms.get(form) ?? 0) + 1);
  }
  return mostUsed(forms);
}

export function renaming(elements: readonly Element[], key: string, typed: string): Renaming {
  const cues = cuesOf(elements, key);
  const name = withoutControlCharacters(typed).trim();
  const refused = (refusal: RenameRefusal): Renaming => ({ ok: false, refusal, cues });
  if (cues.length === 0) return refused({ kind: "gone" });
  if (!name) return refused({ kind: "empty" });
  if (LINE_BREAK.test(name)) return refused({ kind: "multiline" });
  if (PARENTHESIS.test(name)) return refused({ kind: "parenthesised" });
  const renamed = speakerKey(cueName(name));
  if (renamed === key) return refused({ kind: "unchanged" });
  const taken = cuesOf(elements, renamed);
  if (taken.length) return refused({ kind: "taken", speaker: usualName(elements, taken) });
  return {
    ok: true,
    name,
    from: { key, name: usualName(elements, cues) },
    to: { key: renamed, name: cueName(name) },
    cues,
  };
}

export function reviewCue(
  elements: readonly Element[],
  at: number,
  key: string,
): number | undefined {
  for (let i = at; i < elements.length; i++) {
    if (spokenBy(elements[i] as Element, key)) return i;
  }
  for (let i = at - 1; i >= 0; i--) {
    if (spokenBy(elements[i] as Element, key)) return i;
  }
  return undefined;
}

export function speechInScene(speeches: readonly Speech[], scene: number | null): SpeechInScene {
  const part = scene ?? 0;
  const at = speeches.findIndex((speech) => (speech.scene ?? 0) >= part);
  const after = at < 0 ? undefined : speeches[at];
  if (after && (after.scene ?? 0) === part) return { found: after };
  const before = speeches[(at < 0 ? speeches.length : at) - 1];
  return { ...(before ? { before } : {}), ...(after ? { after } : {}) };
}

export function surroundingText(elements: readonly Element[], { cue, end, partner }: Speech) {
  const before = Math.min(cue, partner?.cue ?? cue) - 1;
  const after = Math.max(end, partner?.end ?? end);
  return { before: nearby(elements, before), after: nearby(elements, after) };
}

function nearby(elements: readonly Element[], at: number): string {
  const element = elements[at];
  if (!element || element.type === "sceneHeading") return "";
  if (element.type === "character") {
    const next = elements[at + 1];
    return capitals(element.text) + (next && isSpoken(next) ? `\n${next.text}` : "");
  }
  if (isSpoken(element)) {
    let i = at - 1;
    while (i >= 0 && isSpoken(elements[i] as Element)) i--;
    const cue = elements[i];
    if (cue?.type === "character") return `${capitals(cue.text)}\n${element.text}`;
  }
  return displayedText(element.type, element.text);
}

export function speakersIn(map: ScriptMap): Speaker[] {
  const { elements } = map;
  const parts = new Map<string, Part>();
  const paired: { dualWith: string }[] = [];
  const full = (range: SpeechRange): SpeechRange => {
    let { end } = range;
    while (end < elements.length && isSpoken(elements[end] as Element)) end++;
    return end === range.end ? range : { cue: range.cue, end };
  };
  const add = ({ cue, end }: SpeechRange, name: string, partner?: SpeechRange) => {
    if (!name) return end;
    const key = speakerKey(name);
    let part = parts.get(key);
    if (!part) {
      part = { forms: new Map(), speeches: [] };
      parts.set(key, part);
    }
    part.forms.set(name, (part.forms.get(name) ?? 0) + 1);
    const scene = map.sceneAt(cue);
    const speech = { cue, end, scene: scene < 0 ? null : scene + 1, page: map.pageAt(cue, 0) };
    if (partner) {
      const dualWith = speakerKey(cueName((elements[partner.cue] as Element).text));
      const dual = { ...speech, partner, dualWith };
      if (dualWith) paired.push(dual);
      part.speeches.push(dual);
    } else {
      part.speeches.push(speech);
    }
    return end;
  };

  let at = 0;
  while (at < elements.length) {
    const element = elements[at] as Element;
    if (element.type !== "character") {
      at++;
      continue;
    }
    const left = speechAt(elements, at);
    const right = speechPairedWith(elements, left);
    const name = cueName(element.text);
    if (right) {
      const partner = full(right);
      add(left, name, partner);
      at = add(partner, cueName((elements[right.cue] as Element).text), left);
    } else {
      at = add(full(left), name);
    }
  }
  for (const speech of paired) {
    const partner = parts.get(speech.dualWith) as Part;
    speech.dualWith = mostUsed(partner.forms);
  }
  return Array.from(parts, ([key, { forms, speeches }]) => ({
    key,
    name: mostUsed(forms),
    speeches,
  })).sort((a, b) => b.speeches.length - a.speeches.length);
}
