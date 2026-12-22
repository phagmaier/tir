import type { Overview, SceneLength, SceneLengths, ScriptTotals } from "../core/overview.ts";
import { el } from "./dom.ts";
import { COUNT } from "./messages.ts";

export const SCREENPLAY_OVERVIEW = "Screenplay overview";
export const WHAT_COUNTS =
  "Words include headings, character names and parentheticals, but not the title page, notes or printed continuations. Percentages compare the words of dialogue with those of action.";
export const WHAT_LENGTHS_COUNT =
  "Lengths count printed lines, the scene’s heading included. Blank lines, page numbers and printed continuations don’t count, and lines side by side in dual dialogue count once. Text before the first scene belongs to no scene.";

const SCRIPT_ID = "overview-script";
const SCENES_ID = "overview-scenes";
const UNDER_ONE = "Under 1%";
const OVER_NINETY_NINE = "Over 99%";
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

function section(id: string, name: string, ...content: readonly Node[]): HTMLElement {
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

function headingOf({ heading }: SceneLength): HTMLElement {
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
    el("span", "overview-lines", lines),
    el("span", "overview-unit", unitOf(lines)),
  ];
  for (const cell of cells) row.append(cell, " ");
  return row;
}

function scenesSection(lengths: SceneLengths): HTMLElement {
  const { scenes, average, longest } = lengths;
  if (!scenes.length)
    return section(SCENES_ID, "Scenes", el("p", "overview-none", "No scenes in this draft"));
  const figures = el("dl", "overview-figures");
  figures.append(figure("Average scene", inLines(average)));
  if (longest.length) figures.append(longestFigure(lengths));
  const list = el("ol", "overview-lengths");
  list.setAttribute("aria-label", "Scene lengths in script order");
  const most = longest[0]?.lines ?? 0;
  list.append(...scenes.map((scene) => lengthRow(scene, most)));
  return section(SCENES_ID, "Scenes", figures, el("p", "overview-about", WHAT_LENGTHS_COUNT), list);
}

export function overviewSections({ totals, lengths }: Overview): HTMLElement {
  const sections = el("div", "overview");
  sections.append(scriptSection(totals), scenesSection(lengths));
  return sections;
}
