import { describe, expect, it } from "vitest";
import { el, everyFormat, featureScript, revisitedPlaces } from "./fixtures/scripts.ts";
import type { Element } from "./model.ts";
import { paginate } from "./paginate.ts";
import { headingMatcher, type Scene, ScriptMap } from "./script-map.ts";

const mapOf = (elements: Element[], linesPerPage?: number) =>
  new ScriptMap(elements, paginate(elements, linesPerPage ? { linesPerPage } : {}));

describe("the scene list", () => {
  it("numbers scenes in order, each with the page and row its heading starts on", () => {
    const map = mapOf([
      el("sceneHeading", "int. lamp room - night"),
      el("action", "The lamp turns."),
      el("sceneHeading", "ext. große straße - dawn"),
      el("action", "Wind."),
      el("sceneHeading", "INT. STAIR - NIGHT", { pageBreakBefore: true }),
      el("action", "Steps."),
    ]);
    expect(map.scenes).toEqual([
      { element: 0, offset: 0, page: 1, row: 0, heading: "INT. LAMP ROOM - NIGHT" },
      { element: 2, offset: 0, page: 1, row: 5, heading: "EXT. GROßE STRAßE - DAWN" },
      { element: 4, offset: 0, page: 2, row: 0, heading: "INT. STAIR - NIGHT" },
    ]);
    expect(map.pageCount).toBe(2);
  });

  it("gives a heading that would fall on a page's last line the next page, as the engine moves it", () => {
    const map = mapOf(
      [
        el("action", "One."),
        el("action", "Two."),
        el("sceneHeading", "INT. HOLD - NIGHT"),
        el("action", "Three."),
      ],
      6,
    );
    expect(map.scenes).toEqual([
      { element: 2, offset: 0, page: 2, row: 0, heading: "INT. HOLD - NIGHT" },
    ]);
    expect(map.pageStart(2)).toEqual({ element: 2, offset: 0, page: 2, row: 0 });
  });

  it("keeps an empty heading as a scene", () => {
    const map = mapOf([el("action", "Fog."), el("sceneHeading", "")]);
    expect(map.scenes).toEqual([{ element: 1, offset: 0, page: 1, row: 3, heading: "" }]);
  });

  it("is empty for a script without scene headings, and for an empty script", () => {
    const map = mapOf([el("action", "Fog."), el("transition", "CUT TO:")]);
    expect(map.scenes).toEqual([]);
    expect(map.sceneAt(1)).toBe(-1);
    const empty = mapOf([]);
    expect([empty.scenes, empty.pageCount, empty.pageStart(1)]).toEqual([[], 1, undefined]);
  });

  it("finds the scene holding an element, none before the first heading", () => {
    const map = mapOf([
      el("transition", "FADE IN:"),
      el("sceneHeading", "EXT. PIER - DUSK"),
      el("action", "Gulls."),
      el("sceneHeading", "INT. CABIN - NIGHT"),
      el("character", "MAYA"),
      el("dialogue", "Here."),
    ]);
    expect([0, 1, 2, 3, 4, 5].map((element) => map.sceneAt(element))).toEqual([-1, 0, 0, 1, 1, 1]);
  });
});

describe("the previous and next scene", () => {
  const map = mapOf([
    el("transition", "FADE IN:"),
    el("sceneHeading", "EXT. PIER - DUSK"),
    el("action", "Gulls."),
    el("sceneHeading", ""),
    el("action", "Fog."),
    el("sceneHeading", "INT. CABIN - NIGHT"),
    el("action", "Rain."),
  ]);
  const headingOf = (scene: Scene | undefined) => scene?.element;

  it("are none and the first from before the first heading", () => {
    expect(map.previousScene(0, 3)).toBeUndefined();
    expect(headingOf(map.nextScene(0))).toBe(1);
  });

  it("go back to the start of the caret's own heading first, from its text or its scene", () => {
    expect(headingOf(map.previousScene(1, 4))).toBe(1);
    expect(headingOf(map.previousScene(2, 0))).toBe(1);
    expect(headingOf(map.previousScene(6, 5))).toBe(5);
  });

  it("go back from the start of a heading, an empty one included, to the heading before, and no further than the first", () => {
    expect(headingOf(map.previousScene(5, 0))).toBe(3);
    expect(headingOf(map.previousScene(3, 0))).toBe(1);
    expect(map.previousScene(1, 0)).toBeUndefined();
  });

  it("go on from anywhere in a scene to the next heading, and no further than the last", () => {
    expect(headingOf(map.nextScene(1))).toBe(3);
    expect(headingOf(map.nextScene(2))).toBe(3);
    expect(headingOf(map.nextScene(3))).toBe(5);
    expect(map.nextScene(5)).toBeUndefined();
    expect(map.nextScene(6)).toBeUndefined();
  });

  it("are none in a script without headings", () => {
    const none = mapOf([el("action", "Fog."), el("transition", "CUT TO:")]);
    expect([none.previousScene(1, 0), none.nextScene(0)]).toEqual([undefined, undefined]);
  });
});

describe("filtering scenes by heading", () => {
  const revisited = mapOf(revisitedPlaces());
  const numbersMatching = (filter: string) => {
    const matches = headingMatcher(filter);
    if (!matches) throw new Error(`no filter in ${JSON.stringify(filter)}`);
    return revisited.scenes.flatMap((scene, i) => (matches(scene.heading) ? [i + 1] : []));
  };

  it("finds every scene at a place, whatever its time of day", () => {
    expect(numbersMatching("kitchen")).toEqual([1, 5, 9, 13, 21, 25, 29, 33]);
  });

  it("finds every scene at a time of day, wherever it is", () => {
    expect(numbersMatching("Night")).toEqual([5, 6, 8, 21, 22, 23, 24, 38, 39, 40]);
  });

  it("needs every word, in any order", () => {
    expect(numbersMatching("night kitchen")).toEqual([5, 21]);
    expect(numbersMatching("  kitchen\u00a0 night ")).toEqual([5, 21]);
    expect(numbersMatching("night kitchen dawn")).toEqual([]);
  });

  it("matches the displayed heading, including its prefix and dash", () => {
    expect(numbersMatching("ext. salt")).toEqual([4, 8, 12, 16, 20, 24, 28, 32, 36, 40]);
    expect(numbersMatching("wall -")).toEqual([2, 6, 10, 14, 18, 22, 26, 30, 34, 38]);
  });

  it("ignores case, canonical differences and the kind of apostrophe", () => {
    const matches = (filter: string, heading: string) => headingMatcher(filter)?.(heading);
    expect(matches("keeper’s", "INT. KEEPER'S KITCHEN - DAY")).toBe(true);
    expect(matches("CAFE\u0301", "EXT. CAF\u00c9 - DAY")).toBe(true);
    expect(matches("caf\u00e9", "EXT. CAFE\u0301 - DAY")).toBe(true);
    expect(matches("straße", "EXT. GROßE STRAßE - DAWN")).toBe(true);
    expect(matches("cafe", "EXT. CAF\u00c9 - DAY")).toBe(false);
  });

  it("never matches an empty heading", () => {
    expect(headingMatcher("-")?.("")).toBe(false);
    expect(revisited.scenes.filter((scene) => scene.heading === "")).toHaveLength(4);
  });

  it("filters nothing without a word to find", () => {
    expect(headingMatcher("")).toBeNull();
    expect(headingMatcher(" \t\u00a0")).toBeNull();
  });
});

describe("page positions", () => {
  it("follows an action split across pages, and starts page 2 where it resumes", () => {
    const filler = Array.from({ length: 17 }, () =>
      el("action", "Rain on the glass. ".repeat(4).trim()),
    );
    const split = el(
      "action",
      "The lamp goes out. The keeper climbs the stair in the dark, one hand on the rail. He counts the steps under his breath, all the way to the top. Below him the sea keeps on at the rocks, slow and patient, as it has all night.",
    );
    const map = mapOf([...filler, split]);
    expect([0, 143, 144, split.text.length].map((offset) => map.pageAt(17, offset))).toEqual([
      1, 1, 2, 2,
    ]);
    expect(map.pageAt(16, 0)).toBe(1);
    expect(map.firstSpot(17)).toEqual({ element: 17, offset: 0, page: 1, row: 51 });
    expect(map.pageStart(1)).toEqual({ element: 0, offset: 0, page: 1, row: 0 });
    expect(map.pageStart(2)).toEqual({ element: 17, offset: 144, page: 2, row: 0 });
    expect(map.pageStart(3)).toBeUndefined();
  });

  it("starts a page after a split speech at its dialogue, not at the repeated cue above it", () => {
    const map = mapOf([
      ...Array.from({ length: 24 }, () => el("action", "Rain.")),
      el("character", "MAYA"),
      el("dialogue", "One.\nTwo.\nThree.\nFour.\nFive.\nSix.\nSeven."),
    ]);
    expect([map.pageAt(25, 28), map.pageAt(25, 29), map.pageAt(24, 0)]).toEqual([1, 2, 1]);
    expect(map.pageStart(2)).toEqual({ element: 25, offset: 29, page: 2, row: 0 });
  });

  it("agrees with the engine's pages for every line of long scripts", () => {
    for (const elements of [featureScript(150), [...everyFormat.elements]]) {
      const pages = paginate(elements);
      const map = new ScriptMap(elements, pages);
      const misses: unknown[] = [];
      const firstLine = new Map<number, { page: number; row: number }>();
      for (const page of pages) {
        const lines = page.lines.filter((line) => line.kind === "element");
        const [top] = lines;
        const start = top && { element: top.element, offset: top.start, page: page.number };
        const got = map.pageStart(page.number);
        if (!start || got?.element !== start.element || got.offset !== start.offset) {
          misses.push({ page: page.number, start: got, want: start });
        }
        for (const line of lines) {
          if (!firstLine.has(line.element)) {
            firstLine.set(line.element, { page: page.number, row: line.row });
          }
          for (const offset of [line.start, line.end]) {
            const at = map.pageAt(line.element, offset);
            if (at !== page.number) misses.push({ element: line.element, offset, at });
          }
        }
      }
      const headings = elements.flatMap((element, index) =>
        element.type === "sceneHeading" ? [index] : [],
      );
      expect(map.scenes.map((scene) => scene.element)).toEqual(headings);
      for (const scene of map.scenes) {
        const want = firstLine.get(scene.element);
        if (scene.page !== want?.page || scene.row !== want.row) misses.push({ scene, want });
      }
      expect(misses).toEqual([]);
      expect(map.pageCount).toBe(pages.length);
    }
  });
});

describe("lines", () => {
  const TWO_PAGES = [
    el("sceneHeading", "INT. LAMP ROOM - NIGHT"),
    el("action", "The lamp turns."),
    el("sceneHeading", "EXT. CLIFF - DAY", { pageBreakBefore: true }),
    el("action", "Wind."),
  ];

  it("finds the first line at or below a row, else the next page's first, else the script's last", () => {
    const map = mapOf(TWO_PAGES);
    expect(map.lineFrom(1, 0)).toEqual({ element: 0, offset: 0, page: 1, row: 0 });
    expect(map.lineFrom(1, 1)).toEqual({ element: 1, offset: 0, page: 1, row: 2 });
    expect(map.lineFrom(1, 3)).toEqual({ element: 2, offset: 0, page: 2, row: 0 });
    expect(map.lineFrom(0, 40)).toEqual({ element: 0, offset: 0, page: 1, row: 0 });
    expect(map.lineFrom(2, 3)).toEqual({ element: 3, offset: 0, page: 2, row: 2 });
    expect(map.lineFrom(9, 0)).toEqual({ element: 3, offset: 0, page: 2, row: 2 });
    expect(mapOf([]).lineFrom(1, 0)).toBeUndefined();
  });

  it("takes the left column's line where dual dialogue sets two on a row", () => {
    const map = mapOf([
      el("character", "MARA"),
      el("dialogue", "Go."),
      el("character", "TEO", { dual: true }),
      el("dialogue", "No."),
    ]);
    const { row } = map.firstSpot(2) as { row: number };
    expect(map.firstSpot(0)?.row).toBe(row);
    expect(map.lineFrom(1, row)?.element).toBe(0);
    expect(map.lineFrom(1, row + 1)?.element).toBe(1);
  });

  it("finds the line holding an offset, on whichever page its element continues", () => {
    const filler = Array.from({ length: 17 }, () =>
      el("action", "Rain on the glass. ".repeat(4).trim()),
    );
    const split = el("action", "The lamp goes out. ".repeat(12).trim());
    const map = mapOf([...filler, split]);
    const resumed = map.pageStart(2);
    expect(resumed?.element).toBe(17);
    const offset = resumed?.offset as number;
    expect(map.lineAt(17, offset + 3)).toEqual({ element: 17, offset, page: 2, row: 0 });
    expect(map.lineAt(17, 0)).toEqual(map.firstSpot(17));
    expect(map.lineAt(18, 0)).toBeUndefined();
  });

  it("agrees with the engine's lines in long scripts", () => {
    for (const elements of [featureScript(60), [...everyFormat.elements]]) {
      const pages = paginate(elements);
      const map = new ScriptMap(elements, pages);
      const misses: unknown[] = [];
      for (const page of pages) {
        for (const line of page.lines) {
          if (line.kind !== "element") continue;
          const want = {
            element: line.element,
            offset: line.start,
            page: page.number,
            row: line.row,
          };
          for (const offset of new Set([line.start, Math.max(line.start, line.end - 1)])) {
            const got = map.lineAt(line.element, offset);
            if (JSON.stringify(got) !== JSON.stringify(want)) misses.push({ offset, got, want });
          }
        }
      }
      expect(misses).toEqual([]);
    }
  });
});
