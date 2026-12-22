// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import type { SceneLength, SceneLengths, ScriptTotals } from "../core/overview.ts";
import { overviewSections, WHAT_LENGTHS_COUNT } from "./screenplay-overview.ts";

const TOTALS: ScriptTotals = { pages: 1, scenes: 1, words: 8, dialogue: 2, action: 3 };
const NO_LENGTHS: SceneLengths = { scenes: [], average: 0, longest: [] };

function sectionNamed(name: string, totals: Partial<ScriptTotals>, lengths: SceneLengths) {
  const sections = overviewSections({ totals: { ...TOTALS, ...totals }, lengths });
  const named = [...sections.querySelectorAll("section")].find((section) => {
    const label = section.getAttribute("aria-labelledby");
    return section.querySelector(`#${label}`)?.textContent === name;
  });
  if (!named) throw new Error(`No ${name} section`);
  return named;
}

const text = (node: Element) => (node.textContent ?? "").replace(/\s+/g, " ").trim();
const figures = (section: Element) =>
  [...section.querySelectorAll("dl > div")].map((row) => [...row.children].map(text));

describe("the script's totals", () => {
  const rows = (totals: Partial<ScriptTotals>) =>
    figures(sectionNamed("Script", totals, NO_LENGTHS));

  it("labels each figure, with dialogue's and action's shares of the two together", () => {
    expect(rows({ pages: 112, words: 21034 })).toEqual([
      ["Script pages", "112"],
      ["Scenes", "1"],
      ["Words", "21,034"],
      ["Dialogue words", "2", "40%"],
      ["Action words", "3", "60%"],
    ]);
  });

  it.each([
    ["neither", 0, 0, [], []],
    ["dialogue alone", 4, 0, ["100%"], ["0%"]],
    ["halves of a percent, which still add to 100", 5, 3, ["63%"], ["37%"]],
    ["next to no dialogue", 1, 400, ["Under 1%"], ["Over 99%"]],
    ["next to no action", 400, 1, ["Over 99%"], ["Under 1%"]],
  ])("gives shares for %s", (_, dialogue, action, ofDialogue, ofAction) => {
    expect(rows({ dialogue, action }).slice(3)).toEqual([
      ["Dialogue words", String(dialogue), ...ofDialogue],
      ["Action words", String(action), ...ofAction],
    ]);
  });
});

describe("the scenes' lengths", () => {
  const scene = (number: number, heading: string, page: number, lines: number): SceneLength => ({
    number,
    heading,
    page,
    lines,
  });
  const ROOM = scene(1, "INT. ROOM", 1, 40);
  const PIER = scene(2, "", 1, 1);
  const BOAT = scene(3, "EXT. BOAT", 12, 40);
  const shown = (scenes: readonly SceneLength[], average: number, longest = scenes) =>
    sectionNamed("Scenes", {}, { scenes, average, longest });

  it("gives every scene in script order its number, heading, page and length with its unit", () => {
    const section = shown([ROOM, PIER, BOAT], 27, [ROOM, BOAT]);
    expect([...section.querySelectorAll("ol > li")].map(text)).toEqual([
      "1 INT. ROOM p. 1 40 lines",
      "2 Empty heading p. 1 1 line",
      "3 EXT. BOAT p. 12 40 lines",
    ]);
    expect(section.textContent).toContain(WHAT_LENGTHS_COUNT);
  });

  it("draws each length against the longest, for the eye alone, and nothing for no lines", () => {
    const section = shown([ROOM, scene(2, "INT. HALL", 1, 10), scene(3, "", 2, 0)], 16.7, [ROOM]);
    const tracks = [...section.querySelectorAll('li [aria-hidden="true"]')];
    expect(tracks.map((track) => track.querySelector<HTMLElement>("*")?.style.width)).toEqual([
      "100%",
      "25%",
      undefined,
    ]);
  });

  it("names one longest scene, or each that ties", () => {
    expect(figures(shown([ROOM, PIER], 20.5, [ROOM]))).toEqual([
      ["Average scene", "20.5 lines"],
      ["Longest scene", "40 lines", "Scene 1 · INT. ROOM p. 1"],
    ]);
    expect(figures(shown([ROOM, PIER, BOAT], 27, [ROOM, BOAT]))[1]).toEqual([
      "Longest scenes",
      "40 lines",
      "Scene 1 · INT. ROOM p. 1",
      "Scene 3 · EXT. BOAT p. 12",
    ]);
  });

  it("says every scene is the longest when they all are, unless there is only one", () => {
    expect(figures(shown([ROOM, BOAT], 40))[1]).toEqual([
      "Longest scenes",
      "40 lines",
      "Every scene",
    ]);
    expect(figures(shown([ROOM], 40))[1]).toEqual([
      "Longest scene",
      "40 lines",
      "Scene 1 · INT. ROOM p. 1",
    ]);
  });

  it("rounds the average to a tenth, its unit agreeing with what shows", () => {
    const average = (lines: number) => figures(shown([PIER], lines))[0]?.[1];
    expect([1.04, 1.06, 1234.56].map(average)).toEqual(["1 line", "1.1 lines", "1,234.6 lines"]);
  });

  it("names no longest scene while none has any lines", () => {
    expect(figures(shown([scene(1, "", 1, 0)], 0, []))).toEqual([["Average scene", "0 lines"]]);
  });

  it("says a draft has no scenes, without figures", () => {
    const section = shown([], 0);
    expect([...section.children].map(text)).toEqual(["Scenes", "No scenes in this draft"]);
    expect(section.querySelector("dl, ol")).toBeNull();
  });
});
