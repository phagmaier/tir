import {
  type Overview,
  type SceneLength,
  type SceneLengths,
  type SceneLocation,
  type SceneLocations,
  type SceneRun,
  type ScriptTotals,
  type SpeakingCharacter,
  type SpeakingCharacters,
  scenesIn,
} from "../core/overview.ts";
import { el } from "./dom.ts";
import { COUNT, counted } from "./messages.ts";

export const SCREENPLAY_OVERVIEW = "Screenplay overview";
export const WHAT_COUNTS =
  "Words include headings, character names and parentheticals, but not the title page, notes or printed continuations. Percentages compare the words of dialogue with those of action.";
export const WHAT_LENGTHS_COUNT =
  "Lengths count printed lines, the scene’s heading included, as if no page break split a speech or action. Blank lines, page numbers and printed continuations don’t count, and lines side by side in dual dialogue count once. Text before the first scene belongs to no scene.";
export const WHAT_CHARACTERS_COUNT =
  "Most words of dialogue first, parentheticals left out. Names and speeches are as in the Dialogue pane, with each side of dual dialogue under its own character. A mention in action isn’t speech.";
export const WHAT_LINES_SHOW =
  "Each line runs from the first scene to the last, thick where the character speaks.";
export const WHAT_A_LOCATION_IS =
  "A location is what the heading says between its prefix, such as INT. or EXT., and a time of day. Rooms and other parts of a place count on their own, and an ending Tir doesn’t know as a time stays in the name.";

const SCRIPT_ID = "overview-script";
const SCENES_ID = "overview-scenes";
const CHARACTERS_ID = "overview-characters";
const LOCATIONS_ID = "overview-locations";
const UNDER_ONE = "Under 1%";
const OVER_NINETY_NINE = "Over 99%";
const NO_SCENES = "No scenes in this draft";
const LINES = new Intl.NumberFormat("en-US", { maximumFractionDigits: 1 });

function shares(dialogue: number, action: number): readonly string[] {
  const both = dialogue + action;
  if (both === 0) return [];
  const percent = (100 * dialogue) / both;
  if (percent > 0 && percent < 1) return [UNDER_ONE, OVER_NINETY_NINE];
  if (percent > 99 && percent < 100) return [OVER_NINETY_NINE, UNDER_ONE];
  const rounded = Math.round(percent);
  return [`${rounded}%`, `${100 - rounded}%`];
}

export function section(id: string, name: string, ...content: readonly Node[]): HTMLElement {
  const dom = el("section");
  const heading = el("h3", "", name);
  heading.id = id;
  dom.setAttribute("aria-labelledby", id);
  dom.append(heading, ...content);
  return dom;
}

function figure(label: string, value: string, share?: string): HTMLElement {
  const row = el("div");
  row.append(el("dt", "", label), el("dd", "", value));
  if (share) row.append(el("dd", "overview-share", share));
  return row;
}

function scriptSection({ pages, scenes, words, dialogue, action }: ScriptTotals): HTMLElement {
  const [ofDialogue, ofAction] = shares(dialogue, action);
  const figures = el("dl", "overview-figures");
  figures.append(
    figure("Script pages", COUNT.format(pages)),
    figure("Scenes", COUNT.format(scenes)),
    figure("Words", COUNT.format(words)),
    figure("Dialogue words", COUNT.format(dialogue), ofDialogue),
    figure("Action words", COUNT.format(action), ofAction),
  );
  return section(SCRIPT_ID, "Script", figures, el("p", "overview-about", WHAT_COUNTS));
}

function unitOf(shown: string): string {
  return shown === "1" ? "line" : "lines";
}

function inLines(lines: number): string {
  const shown = LINES.format(lines);
  return `${shown} ${unitOf(shown)}`;
}

export function headingOf({ heading }: SceneLength): HTMLElement {
  return heading
    ? el("span", "overview-heading", heading)
    : el("span", "overview-heading blank", "Empty heading");
}

function pageOf({ page }: SceneLength): HTMLElement {
  return el("span", "overview-page", `p. ${page}`);
}

function longestFigure({ scenes, longest }: SceneLengths): HTMLElement {
  const row = figure(
    longest.length === 1 ? "Longest scene" : "Longest scenes",
    inLines(longest[0]?.lines ?? 0),
  );
  if (longest.length > 1 && longest.length === scenes.length) {
    row.append(el("dd", "overview-longest", "Every scene"));
    return row;
  }
  for (const scene of longest) {
    const named = el("dd", "overview-longest");
    const name = el("span");
    name.append(`Scene ${scene.number} · `, headingOf(scene));
    named.append(name, " ", pageOf(scene));
    row.append(named);
  }
  return row;
}

function lengthRow(scene: SceneLength, most: number): HTMLElement {
  const row = el("li");
  const track = el("span", "overview-track");
  track.setAttribute("aria-hidden", "true");
  if (scene.lines) {
    const bar = el("span", "overview-bar");
    bar.style.width = `${(100 * scene.lines) / most}%`;
    track.append(bar);
  }
  const lines = LINES.format(scene.lines);
  const cells = [
    el("span", "overview-number", String(scene.number)),
    headingOf(scene),
    pageOf(scene),
    track,
    el("span", "overview-count", lines),
    el("span", "overview-unit", unitOf(lines)),
  ];
  for (const cell of cells) row.append(cell, " ");
  return row;
}

function scenesSection(lengths: SceneLengths): HTMLElement {
  const { scenes, average, longest } = lengths;
  if (!scenes.length) return section(SCENES_ID, "Scenes", el("p", "overview-none", NO_SCENES));
  const figures = el("dl", "overview-figures");
  figures.append(figure("Average scene", inLines(average)));
  if (longest.length) figures.append(longestFigure(lengths));
  const list = el("ol", "overview-lengths");
  list.setAttribute("aria-label", "Scene lengths in script order");
  const most = longest[0]?.lines ?? 0;
  list.append(...scenes.map((scene) => lengthRow(scene, most)));
  return section(SCENES_ID, "Scenes", figures, el("p", "overview-about", WHAT_LENGTHS_COUNT), list);
}

function sceneNumbers(runs: readonly SceneRun[]): (Node | string)[] {
  return runs.flatMap(({ from, to }, index) => [
    ...(index ? [", "] : []),
    from === to ? String(from) : el("span", "overview-range", `${from}–${to}`),
  ]);
}

function speakingPlaces(
  { beforeScenes, speaksIn }: SpeakingCharacter,
  sceneCount: number,
): HTMLElement {
  const places = el("p", "overview-presence");
  const spoken = scenesIn(speaksIn);
  const before = beforeScenes ? "before scene 1 and " : "";
  if (!spoken) places.append("Speaks only before scene 1");
  else if (spoken === sceneCount) places.append(`Speaks ${before}in every scene`);
  else
    places.append(
      `Speaks ${before}in ${spoken} of ${sceneCount} scenes: `,
      ...sceneNumbers(speaksIn),
    );
  return places;
}

function silences([first, ...ties]: readonly SceneRun[]): HTMLElement[] {
  if (!first) return [];
  const longest = el("p", "overview-presence");
  const scenes = counted(scenesIn([first]), "scene");
  longest.append(
    ties.length ? `Longest silences: ${scenes} each (` : `Longest silence: ${scenes} (`,
    ...sceneNumbers([first, ...ties]),
    ")",
  );
  return [longest];
}

function presenceLine(speaksIn: readonly SceneRun[], sceneCount: number): HTMLElement {
  const strip = el("span", "overview-strip");
  strip.setAttribute("aria-hidden", "true");
  strip.dataset.last = String(sceneCount);
  const line = el("span", "overview-line");
  for (const run of speaksIn) {
    const spoken = el("span", "overview-spoken");
    spoken.style.left = `${(100 * (run.from - 1)) / sceneCount}%`;
    spoken.style.width = `${(100 * scenesIn([run])) / sceneCount}%`;
    line.append(spoken);
  }
  strip.append(line);
  return strip;
}

function characterRow(character: SpeakingCharacter, sceneCount: number): HTMLElement {
  const { name, words, speeches, speaksIn, longestSilences } = character;
  const row = el("li");
  const cells = [
    el("span", "overview-name", name),
    el("span", "overview-count", COUNT.format(words)),
    el("span", "overview-unit", words === 1 ? "word" : "words"),
    el("span", "overview-count", COUNT.format(speeches)),
    el("span", "overview-unit", speeches === 1 ? "speech" : "speeches"),
  ];
  for (const cell of cells) row.append(cell, " ");
  if (sceneCount > 1) row.append(presenceLine(speaksIn, sceneCount));
  if (sceneCount) row.append(speakingPlaces(character, sceneCount), ...silences(longestSilences));
  return row;
}

function charactersSection(
  { ranked, unnamedWords }: SpeakingCharacters,
  sceneCount: number,
): HTMLElement {
  const content: HTMLElement[] = [];
  if (ranked.length) {
    const about =
      sceneCount > 1 ? `${WHAT_CHARACTERS_COUNT} ${WHAT_LINES_SHOW}` : WHAT_CHARACTERS_COUNT;
    content.push(el("p", "overview-about", about));
  }
  if (unnamedWords) {
    const words = unnamedWords === 1 ? "word of dialogue has" : "words of dialogue have";
    const unnamed = `${COUNT.format(unnamedWords)} ${words} no character name.`;
    content.push(el("p", "overview-unlisted", unnamed));
  }
  if (ranked.length) {
    const list = el("ol", "overview-speakers");
    list.setAttribute("aria-label", "Characters by words of dialogue, most first");
    list.append(...ranked.map((character) => characterRow(character, sceneCount)));
    content.push(list);
  }
  if (!content.length) content.push(el("p", "overview-none", "No dialogue in this draft"));
  return section(CHARACTERS_ID, "Characters", ...content);
}

function locationRow({ name, scenes }: SceneLocation): HTMLElement {
  const row = el("li");
  const count = scenesIn(scenes);
  const numbers = el("p", "overview-presence");
  numbers.append(count === 1 ? "Scene " : "Scenes ", ...sceneNumbers(scenes));
  const cells = [
    el("span", "overview-name", name),
    el("span", "overview-count", COUNT.format(count)),
    el("span", "overview-unit", count === 1 ? "scene" : "scenes"),
  ];
  for (const cell of cells) row.append(cell, " ");
  row.append(numbers);
  return row;
}

function scenesWith(what: string, runs: readonly SceneRun[]): HTMLElement[] {
  const count = scenesIn(runs);
  if (!count) return [];
  const line = el("p", "overview-unlisted");
  const numbers = sceneNumbers(runs);
  if (count === 1) line.append("Scene ", ...numbers, ` has ${what}.`);
  else line.append(`${COUNT.format(count)} scenes have ${what}: `, ...numbers, ".");
  return [line];
}

function locationsSection({ ranked, empty, unread }: SceneLocations): HTMLElement {
  const content: HTMLElement[] = [];
  if (ranked.length || unread.length) {
    const order = ranked.length ? "Most scenes first. " : "";
    content.push(el("p", "overview-about", order + WHAT_A_LOCATION_IS));
  }
  content.push(
    ...scenesWith("an empty heading", empty),
    ...scenesWith("no location Tir can read", unread),
  );
  if (ranked.length) {
    const list = el("ol", "overview-places");
    list.setAttribute("aria-label", "Locations by number of scenes, most first");
    list.append(...ranked.map(locationRow));
    content.push(list);
  }
  if (!content.length) content.push(el("p", "overview-none", NO_SCENES));
  return section(LOCATIONS_ID, "Locations", ...content);
}

export function overviewSections({
  totals,
  lengths,
  characters,
  locations,
}: Overview): HTMLElement {
  const sections = el("div", "overview");
  sections.append(
    scriptSection(totals),
    scenesSection(lengths),
    charactersSection(characters, totals.scenes),
    locationsSection(locations),
  );
  return sections;
}
