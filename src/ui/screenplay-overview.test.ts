// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import type {
  Overview,
  SceneLength,
  SceneLengths,
  SceneLocations,
  SceneRun,
  ScriptTotals,
  SpeakingCharacter,
} from "../core/overview.ts";
import {
  overviewSections,
  WHAT_A_LOCATION_IS,
  WHAT_CHARACTERS_COUNT,
  WHAT_LENGTHS_COUNT,
  WHAT_LINES_SHOW,
} from "./screenplay-overview.ts";

const TOTALS: ScriptTotals = { pages: 1, scenes: 1, words: 8, dialogue: 2, action: 3 };
const NOTHING: Overview = {
  totals: TOTALS,
  lengths: { scenes: [], average: 0, longest: [] },
  characters: { ranked: [], unnamedWords: 0 },
  locations: { ranked: [], empty: [], unread: [] },
};

function sectionNamed(name: string, overview: Partial<Overview>) {
  const sections = overviewSections({ ...NOTHING, ...overview });
  const named = [...sections.querySelectorAll("section")].find((section) => {
    const label = section.getAttribute("aria-labelledby");
    return section.querySelector(`#${label}`)?.textContent === name;
  });
  if (!named) throw new Error(`No ${name} section`);
  return named;
}

const text = (node: Element) => (node.textContent ?? "").replace(/\s+/g, " ").trim();
const run = (from: number, to = from): SceneRun => ({ from, to });
const figures = (section: Element) =>
  [...section.querySelectorAll("dl > div")].map((row) => [...row.children].map(text));

describe("the script's totals", () => {
  const rows = (totals: Partial<ScriptTotals>) =>
    figures(sectionNamed("Script", { totals: { ...TOTALS, ...totals } }));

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
    sectionNamed("Scenes", { lengths: { scenes, average, longest } satisfies SceneLengths });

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

describe("the characters who speak", () => {
  const ELIN: SpeakingCharacter = {
    name: "ELIN",
    words: 4210,
    speeches: 312,
    beforeScenes: false,
    speaksIn: [run(1, 40), run(63), run(65, 108)],
    longestSilences: [run(41, 62)],
  };
  const shown = (ranked: readonly SpeakingCharacter[], scenes = 108, unnamedWords = 0) =>
    sectionNamed("Characters", {
      totals: { ...TOTALS, scenes },
      characters: { ranked, unnamedWords },
    });
  const rows = (section: Element) => [...section.querySelectorAll("ol > li")].map(text);
  const presence = (character: Partial<SpeakingCharacter>, scenes?: number) =>
    [...shown([{ ...ELIN, ...character }], scenes).querySelectorAll("li p")].map(text);

  it("gives each one's words, speeches, scenes and longest silence in words, in rank order", () => {
    const section = shown([
      ELIN,
      { ...ELIN, name: "JONAH", words: 1, speeches: 1, speaksIn: [run(2)] },
    ]);
    expect(rows(section)).toEqual([
      "ELIN 4,210 words 312 speeches Speaks in 85 of 108 scenes: 1–40, 63, 65–108Longest silence: 22 scenes (41–62)",
      "JONAH 1 word 1 speech Speaks in 1 of 108 scenes: 2Longest silence: 22 scenes (41–62)",
    ]);
    expect(text(section)).toContain(`${WHAT_CHARACTERS_COUNT} ${WHAT_LINES_SHOW}`);
  });

  it("names every silence that ties for the longest", () => {
    expect(presence({ longestSilences: [run(2, 6), run(8, 12)] })[1]).toBe(
      "Longest silences: 5 scenes each (2–6, 8–12)",
    );
    expect(presence({ longestSilences: [run(2)] })[1]).toBe("Longest silence: 1 scene (2)");
  });

  it("says when they speak in every scene, which leaves no silence", () => {
    const always = { speaksIn: [run(1, 3)], longestSilences: [] };
    expect(presence(always, 3)).toEqual(["Speaks in every scene"]);
    expect(presence({ ...always, beforeScenes: true }, 3)).toEqual([
      "Speaks before scene 1 and in every scene",
    ]);
  });

  it("says when they speak before the first scene, there alone or not", () => {
    expect(presence({ beforeScenes: true, speaksIn: [run(2)] })[0]).toBe(
      "Speaks before scene 1 and in 1 of 108 scenes: 2",
    );
    expect(presence({ beforeScenes: true, speaksIn: [] })[0]).toBe("Speaks only before scene 1");
  });

  it("draws the scenes on one line for the eye alone, one mark for each run and none for a gap", () => {
    const section = shown([{ ...ELIN, speaksIn: [run(1, 2), run(4)] }], 4);
    const drawn = section.querySelector('li [aria-hidden="true"]') as HTMLElement;
    expect(drawn.dataset.last).toBe("4");
    const marks = [...drawn.querySelectorAll<HTMLElement>("[style]")];
    expect(marks.map(({ style }) => [style.left, style.width])).toEqual([
      ["0%", "50%"],
      ["75%", "25%"],
    ]);
    expect(text(drawn)).toBe("");
    expect(section.querySelector("button, a, [tabindex], [title]")).toBeNull();
  });

  it("draws no line of one scene, and speaks of no scenes in a draft without them", () => {
    const one = shown([{ ...ELIN, speaksIn: [run(1)], longestSilences: [] }], 1);
    expect(rows(one)).toEqual(["ELIN 4,210 words 312 speeches Speaks in every scene"]);
    const unheaded = { ...ELIN, beforeScenes: true, speaksIn: [], longestSilences: [] };
    const none = shown([unheaded], 0);
    expect(rows(none)).toEqual(["ELIN 4,210 words 312 speeches"]);
    for (const section of [one, none]) {
      expect(section.querySelector("[aria-hidden]")).toBeNull();
      expect(text(section)).not.toContain(WHAT_LINES_SHOW);
    }
  });

  it("accounts for words without a character name", () => {
    expect(text(shown([ELIN], 108, 1200))).toContain(
      "1,200 words of dialogue have no character name.",
    );
    expect([...shown([], 1, 1).children].map(text)).toEqual([
      "Characters",
      "1 word of dialogue has no character name.",
    ]);
  });

  it("says a draft has no dialogue, without a list", () => {
    expect([...shown([], 1).children].map(text)).toEqual([
      "Characters",
      "No dialogue in this draft",
    ]);
  });
});

describe("the locations", () => {
  const shown = (locations: Partial<SceneLocations>, scenes = 108) =>
    sectionNamed("Locations", {
      totals: { ...TOTALS, scenes },
      locations: { ...NOTHING.locations, ...locations },
    });
  const TERMINAL = { name: "FERRY TERMINAL", scenes: [run(1), run(7), run(19, 1218)] };
  const DECK = { name: "FERRY - DECK", scenes: [run(4)] };

  it("gives each one's scenes, by count and number, in rank order", () => {
    const section = shown({ ranked: [TERMINAL, DECK] });
    expect([...section.querySelectorAll("ol > li")].map(text)).toEqual([
      "FERRY TERMINAL 1,202 scenes Scenes 1, 7, 19–1218",
      "FERRY - DECK 1 scene Scene 4",
    ]);
    expect(text(section)).toContain(`Most scenes first. ${WHAT_A_LOCATION_IS}`);
    expect(section.querySelector("button, a, [tabindex], [title]")).toBeNull();
  });

  it("accounts for headings that are empty or have no location, saying what one is", () => {
    const section = shown({ empty: [run(2), run(5)], unread: [run(3, 4), run(9)] });
    expect([...section.children].map(text)).toEqual([
      "Locations",
      WHAT_A_LOCATION_IS,
      "2 scenes have an empty heading: 2, 5.",
      "3 scenes have no location Tir can read: 3–4, 9.",
    ]);
    expect([...shown({ empty: [run(2)], unread: [run(3)] }).children].map(text).slice(2)).toEqual([
      "Scene 2 has an empty heading.",
      "Scene 3 has no location Tir can read.",
    ]);
  });

  it("says no more than that of a new draft's one empty heading", () => {
    expect([...shown({ empty: [run(1)] }, 1).children].map(text)).toEqual([
      "Locations",
      "Scene 1 has an empty heading.",
    ]);
  });

  it("says a draft has no scenes, without a list", () => {
    expect([...shown({}, 0).children].map(text)).toEqual(["Locations", "No scenes in this draft"]);
  });
});
