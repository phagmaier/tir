import type { ScriptMap } from "./script-map.ts";

export interface ScriptTotals {
  readonly pages: number;
  readonly scenes: number;
  readonly words: number;
  readonly dialogue: number;
  readonly action: number;
}

const segmenter = new Intl.Segmenter("en-US", { granularity: "word" });

export function wordCount(text: string): number {
  let words = 0;
  for (const { isWordLike } of segmenter.segment(text)) if (isWordLike) words++;
  return words;
}

export function scriptTotals({ elements, pageCount, scenes }: ScriptMap): ScriptTotals {
  let words = 0;
  let dialogue = 0;
  let action = 0;
  for (const { type, text } of elements) {
    const count = wordCount(text);
    words += count;
    if (type === "dialogue") dialogue += count;
    else if (type === "action") action += count;
  }
  return { pages: pageCount, scenes: scenes.length, words, dialogue, action };
}
