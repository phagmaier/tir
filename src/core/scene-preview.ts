import { speakersIn } from "./dialogue.ts";
import type { Scene, ScriptMap } from "./script-map.ts";

export interface ScenePreview {
  readonly number: number;
  readonly page: number;
  readonly heading: string;
  readonly action: string;
  readonly speakers: readonly string[];
  readonly speakersNotNamed: number;
}

const ACTION_LENGTH = 160;
const SPEAKERS_NAMED = 5;
const WHITESPACE = /\s+/gu;
const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });

function wholeCharactersWithin(text: string, length: number): string {
  let end = 0;
  for (const { index, segment } of graphemes.segment(text.slice(0, length * 2))) {
    if (index + segment.length > length) break;
    end = index + segment.length;
  }
  return text.slice(0, end);
}

function excerpt(text: string): string {
  const line = text.trim().replace(WHITESPACE, " ");
  if (line.length <= ACTION_LENGTH) return line;
  const lastWordEnd = line.lastIndexOf(" ", ACTION_LENGTH);
  const kept =
    lastWordEnd > 0 ? line.slice(0, lastWordEnd) : wholeCharactersWithin(line, ACTION_LENGTH);
  return `${kept}…`;
}

function firstAction(map: ScriptMap, from: number, to: number): string {
  for (let i = from; i < to; i++) {
    const element = map.elements[i];
    if (element?.type === "action" && element.text.trim()) return excerpt(element.text);
  }
  return "";
}

function speakersInOrder(map: ScriptMap, number: number): string[] {
  const first: { readonly name: string; readonly cue: number }[] = [];
  for (const { name, speeches } of speakersIn(map)) {
    const speech = speeches.find((each) => each.scene === number);
    if (speech) first.push({ name, cue: speech.cue });
  }
  return first.sort((a, b) => a.cue - b.cue).map(({ name }) => name);
}

export function scenePreview(map: ScriptMap, index: number): ScenePreview | undefined {
  const range = map.sceneRange(index);
  if (!range) return undefined;
  const { heading, page } = map.scenes[index] as Scene;
  const speakers = speakersInOrder(map, index + 1);
  return {
    number: index + 1,
    page,
    heading: heading.trim(),
    action: firstAction(map, range.from + 1, range.to),
    speakers: speakers.slice(0, SPEAKERS_NAMED),
    speakersNotNamed: Math.max(0, speakers.length - SPEAKERS_NAMED),
  };
}
