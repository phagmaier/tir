import { type SpeechRange, speechAt, speechPairedWith, straightApostrophes } from "./format.ts";
import { cueName, isSpoken } from "./formatting-check.ts";
import type { Element } from "./model.ts";
import type { ScriptMap } from "./script-map.ts";
import { mostUsed } from "./suggestions.ts";

export interface Speech extends SpeechRange {
  readonly scene: number | null;
  readonly page: number;
  readonly dualWith?: string;
}

export interface Speaker {
  readonly key: string;
  readonly name: string;
  readonly speeches: readonly Speech[];
}

interface Part {
  readonly forms: Map<string, number>;
  readonly speeches: Speech[];
}

function speakerKey(name: string): string {
  return straightApostrophes(name).toLowerCase().normalize("NFC");
}

export function speakersIn(map: ScriptMap): Speaker[] {
  const { elements } = map;
  const parts = new Map<string, Part>();
  const paired: { dualWith: string }[] = [];
  const add = ({ cue, end }: SpeechRange, name: string, partner?: string) => {
    while (end < elements.length && isSpoken(elements[end] as Element)) end++;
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
      const dual = { ...speech, dualWith: speakerKey(partner) };
      paired.push(dual);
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
      const partner = cueName((elements[right.cue] as Element).text);
      add(left, name, partner);
      at = add(right, partner, name);
    } else {
      at = add(left, name);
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
