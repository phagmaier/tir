import type { ScriptMap } from "./script-map.ts";

export interface ScriptTotals {
  readonly pages: number;
  readonly scenes: number;
  readonly words: number;
  readonly dialogue: number;
  readonly action: number;
}

export interface SceneLength {
  readonly number: number;
  readonly heading: string;
  readonly page: number;
  readonly lines: number;
}

export interface SceneLengths {
  readonly scenes: readonly SceneLength[];
  readonly average: number;
  readonly longest: readonly SceneLength[];
}

export interface Overview {
  readonly totals: ScriptTotals;
  readonly lengths: SceneLengths;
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

export function sceneLengths(map: ScriptMap): SceneLengths {
  const counts = map.linesInScenes();
  const scenes = map.scenes.map(({ heading, page }, index) => ({
    number: index + 1,
    heading: heading.trim(),
    page,
    lines: counts[index] as number,
  }));
  const most = Math.max(0, ...counts);
  const total = counts.reduce((sum, lines) => sum + lines, 0);
  return {
    scenes,
    average: scenes.length ? total / scenes.length : 0,
    longest: most ? scenes.filter(({ lines }) => lines === most) : [],
  };
}

export function overviewOf(map: ScriptMap): Overview {
  return { totals: scriptTotals(map), lengths: sceneLengths(map) };
}
