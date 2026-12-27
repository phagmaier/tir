import { matchedScenes } from "./comparison.ts";
import { speakersIn } from "./dialogue.ts";
import { nameKey } from "./formatting-check.ts";
import type { Element } from "./model.ts";
import { paginate } from "./paginate.ts";
import { locationIn } from "./scene-headings.ts";
import type { SceneMatch, SceneText } from "./scene-matches.ts";
import { ScriptMap } from "./script-map.ts";
import { mostUsed } from "./suggestions.ts";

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

export type LengthChange = SceneMatch<SceneLength>;

export interface SceneRun {
  readonly from: number;
  readonly to: number;
}

export interface SpeakingCharacter {
  readonly name: string;
  readonly words: number;
  readonly speeches: number;
  readonly beforeScenes: boolean;
  readonly speaksIn: readonly SceneRun[];
  readonly longestSilences: readonly SceneRun[];
}

export interface SpeakingCharacters {
  readonly ranked: readonly SpeakingCharacter[];
  readonly unnamedWords: number;
}

export interface SceneLocation {
  readonly name: string;
  readonly scenes: readonly SceneRun[];
}

export interface SceneLocations {
  readonly ranked: readonly SceneLocation[];
  readonly empty: readonly SceneRun[];
  readonly unread: readonly SceneRun[];
}

export interface Overview {
  readonly totals: ScriptTotals;
  readonly lengths: SceneLengths;
  readonly characters: SpeakingCharacters;
  readonly locations: SceneLocations;
}

interface Place {
  readonly forms: Map<string, number>;
  readonly scenes: number[];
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

export function lengthChanges(baseline: readonly Element[], current: ScriptMap): LengthChange[] {
  const original = new ScriptMap(baseline, paginate(baseline));
  const before = sceneLengths(original).scenes;
  const after = sceneLengths(current).scenes;
  const was = ({ index }: SceneText) => before[index] as SceneLength;
  const now = ({ index }: SceneText) => after[index] as SceneLength;
  return matchedScenes(original, current).map((match) => {
    switch (match.kind) {
      case "removed":
        return { kind: match.kind, from: was(match.from) };
      case "added":
        return { kind: match.kind, to: now(match.to) };
      case "ambiguous":
        return { kind: match.kind, from: match.from.map(was), to: match.to.map(now) };
      default:
        return { kind: match.kind, from: was(match.from), to: now(match.to) };
    }
  });
}

export function scenesIn(runs: readonly SceneRun[]): number {
  return runs.reduce((sum, { from, to }) => sum + to - from + 1, 0);
}

function runsOf(scenes: readonly number[]): SceneRun[] {
  const runs: SceneRun[] = [];
  for (const scene of scenes) {
    const last = runs.at(-1);
    if (last && scene <= last.to + 1) runs[runs.length - 1] = { from: last.from, to: scene };
    else runs.push({ from: scene, to: scene });
  }
  return runs;
}

function longestSilences(spoken: readonly SceneRun[], sceneCount: number): SceneRun[] {
  const silences: SceneRun[] = [];
  let from = 1;
  for (const run of spoken) {
    if (run.from > from) silences.push({ from, to: run.from - 1 });
    from = run.to + 1;
  }
  if (from <= sceneCount) silences.push({ from, to: sceneCount });
  const longest = Math.max(...silences.map((run) => scenesIn([run])));
  return silences.filter((run) => scenesIn([run]) === longest);
}

export function speakingCharacters(map: ScriptMap): SpeakingCharacters {
  const words = map.elements.map(({ type, text }) => (type === "dialogue" ? wordCount(text) : 0));
  const wordsFrom = (from: number, to: number) =>
    words.slice(from, to).reduce((sum, count) => sum + count, 0);
  const ranked = speakersIn(map)
    .map(({ name, speeches }) => {
      const speaksIn = runsOf(speeches.flatMap(({ scene }) => scene ?? []));
      return {
        name,
        words: speeches.reduce((sum, { cue, end }) => sum + wordsFrom(cue, end), 0),
        speeches: speeches.length,
        beforeScenes: speeches.some(({ scene }) => scene === null),
        speaksIn,
        longestSilences: longestSilences(speaksIn, map.scenes.length),
      };
    })
    .sort((a, b) => b.words - a.words);
  const named = ranked.reduce((sum, character) => sum + character.words, 0);
  return { ranked, unnamedWords: wordsFrom(0, words.length) - named };
}

export function sceneLocations({ elements, scenes }: ScriptMap): SceneLocations {
  const places = new Map<string, Place>();
  const empty: number[] = [];
  const unread: number[] = [];
  scenes.forEach(({ element }, index) => {
    const { text } = elements[element] as Element;
    const name = locationIn(text);
    if (!name) {
      (text.trim() ? unread : empty).push(index + 1);
      return;
    }
    const key = nameKey(name);
    const place: Place = places.get(key) ?? { forms: new Map(), scenes: [] };
    place.forms.set(name, (place.forms.get(name) ?? 0) + 1);
    place.scenes.push(index + 1);
    places.set(key, place);
  });
  const ranked = [...places.values()]
    .sort((a, b) => b.scenes.length - a.scenes.length)
    .map(({ forms, scenes }) => ({ name: mostUsed(forms), scenes: runsOf(scenes) }));
  return { ranked, empty: runsOf(empty), unread: runsOf(unread) };
}

export function overviewOf(map: ScriptMap): Overview {
  return {
    totals: scriptTotals(map),
    lengths: sceneLengths(map),
    characters: speakingCharacters(map),
    locations: sceneLocations(map),
  };
}
