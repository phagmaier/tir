import { describe, expect, it } from "vitest";
import { action, cue, dialogue, heading, paren } from "../../src/core/fixtures/scripts.ts";
import type { Element } from "../../src/core/model.ts";
import { compare, localPages } from "./compare.ts";
import { rebuiltFrom } from "./fixtures/rebuilt.ts";

const LINES_PER_PAGE = 8;
const FULL_LINE = `${"x".repeat(60)}.`;
const actionOf = (lines: number): Element => action(Array(lines).fill(FULL_LINE).join("\n"));
const spoken = (sentences: number): string =>
  Array.from({ length: sentences }, (_, i) => `Line ${i + 1} of the speech as it runs.`).join(" ");

describe("where each page starts, paginating from page 1", () => {
  const script = [actionOf(8), actionOf(8), actionOf(8)];

  it("is the same only at the same character of the same element", () => {
    const starts = [
      { element: 0, offset: 0 },
      { element: 1, offset: 62 },
      { element: 1, offset: 0 },
    ];
    const { starts: results } = compare(rebuiltFrom(script, starts), LINES_PER_PAGE);
    expect(results.map(({ page, same }) => ({ page, same }))).toEqual([
      { page: 1, same: true },
      { page: 2, same: false },
      { page: 3, same: false },
    ]);
  });

  it("differs on a page only one side has", () => {
    const short = compare(rebuiltFrom(script, [{ element: 0, offset: 0 }]), LINES_PER_PAGE);
    expect(short.tirPageCount).toBe(3);
    expect(short.starts.map(({ same, finalDraft }) => [same, finalDraft === null])).toEqual([
      [true, false],
      [false, true],
      [false, true],
    ]);

    const everyPage = script.map((_, element) => ({ element, offset: 0 }));
    const long = compare(
      rebuiltFrom(script, [...everyPage, { element: 2, offset: 62 }]),
      LINES_PER_PAGE,
    );
    expect(long.starts.at(-1)).toMatchObject({ page: 4, same: false, tir: null });
  });

  it("differs on a page whose start neither side has", () => {
    const { starts } = compare(rebuiltFrom([], [null]), LINES_PER_PAGE);
    expect(starts).toEqual([{ page: 1, same: false, finalDraft: null, tir: null }]);
  });

  it("is the first line of the script itself, past a repeated cue", () => {
    const script = [cue("MAYA"), dialogue(spoken(12))];
    const { starts } = compare(rebuiltFrom(script, [{ element: 0, offset: 0 }]), LINES_PER_PAGE);
    expect(starts[1]?.tir).toMatchObject({ element: 1 });
    expect(starts[1]?.tir?.text).toMatch(/^Line \d+ of/);
  });
});

describe("where each page ends, starting it where Final Draft does", () => {
  const script = [actionOf(8), actionOf(8), actionOf(8), actionOf(8)];
  const starts = [
    { element: 0, offset: 0 },
    { element: 0, offset: 62 * 4 },
    { element: 2, offset: 0 },
    { element: 3, offset: 0 },
  ];

  it("keeps one difference from moving the pages after it", () => {
    const { starts: fromPageOne, ends } = compare(rebuiltFrom(script, starts), LINES_PER_PAGE);
    expect(fromPageOne.map(({ same }) => same)).toEqual([true, false, true, true]);
    expect(ends.map(({ page, same }) => ({ page, same }))).toEqual([
      { page: 1, same: false },
      { page: 2, same: false },
      { page: 3, same: true },
    ]);
  });

  it("counts offsets from the start of the whole element", () => {
    const script = [actionOf(12), actionOf(8)];
    const starts = [
      { element: 0, offset: 0 },
      { element: 0, offset: 62 * 4 },
      { element: 1, offset: 0 },
    ];
    const rebuilt = rebuiltFrom(script, starts);
    const { ends } = compare(rebuilt, LINES_PER_PAGE);
    expect(ends.map(({ tir }) => tir)).toEqual([
      { element: 0, offset: 62 * 8, text: FULL_LINE },
      { element: 1, offset: 0, text: FULL_LINE },
    ]);
    const lines = localPages(rebuilt, 2, LINES_PER_PAGE)?.flatMap((page) => page.lines) ?? [];
    expect(lines).toHaveLength(16);
    for (const { element, start, end, text } of lines) {
      expect(script[element]?.text.slice(start, end)).toBe(text);
    }
    expect(lines[0]?.start).toBe(62 * 4);
  });

  it("quotes Tir's line as set, where page starts quote it as typed", () => {
    const script = [actionOf(8), heading("Int. Lamp Room")];
    const starts = [0, 1].map((element) => ({ element, offset: 0 }));
    const compared = compare(rebuiltFrom(script, starts), LINES_PER_PAGE);
    expect(compared.starts[1]?.tir?.text).toBe("Int. Lamp Room");
    expect(compared.ends[0]?.tir?.text).toBe("INT. LAMP ROOM");
  });

  it("leaves out pages that can't be read or that end inside action", () => {
    const unreadable = { ...rebuiltFrom(script, starts), unreadable: new Set([1]) };
    expect(compare(unreadable, LINES_PER_PAGE).ends.map(({ page }) => page)).toEqual([2, 3]);
    const broken = { ...rebuiltFrom(script, starts), actionBreaks: new Set([2]) };
    expect(compare(broken, LINES_PER_PAGE).ends.map(({ page }) => page)).toEqual([1, 3]);
  });

  it("leaves out a page with no script line at its start or at the next page's", () => {
    const blankSecond = rebuiltFrom(script, [starts[0], null, starts[2], starts[3]]);
    expect(compare(blankSecond, LINES_PER_PAGE).ends.map(({ page }) => page)).toEqual([3]);
  });
});

describe("a page that starts inside a speech", () => {
  const speech = dialogue(spoken(24));
  const inside = speech.text.indexOf("Line 5 ");
  const pagesFrom = (script: readonly Element[], element: number, offset: number) =>
    (localPages(rebuiltFrom(script, [{ element, offset }]), 1, LINES_PER_PAGE) ?? []).map((page) =>
      page.lines.map(({ kind, element, row }) => ({ kind, element, row })),
    );
  const kinds = (...from: Parameters<typeof pagesFrom>) => pagesFrom(...from)[0] ?? [];

  it("repeats the cue above the page's rows, so the speech still ends with a (MORE)", () => {
    const [lines = [], next = []] = pagesFrom(
      [heading("INT. LAMP ROOM"), cue("MAYA"), speech],
      2,
      inside,
    );
    expect(lines[0]).toEqual({ kind: "continued", element: 1, row: -1 });
    expect(lines[1]).toEqual({ kind: "element", element: 2, row: 0 });
    expect(lines.at(-1)).toEqual({ kind: "more", element: 2, row: LINES_PER_PAGE });
    expect(next.slice(0, 2)).toEqual(lines.slice(0, 2));
  });

  it("finds the cue past the speech's parentheticals", () => {
    const script = [cue("MAYA"), dialogue("Wait."), paren("(low)"), dialogue("Go.")];
    expect(kinds(script, 2, 0)[0]).toEqual({ kind: "continued", element: 0, row: -1 });
    expect(kinds(script, 3, 0)[0]).toEqual({ kind: "continued", element: 0, row: -1 });
  });

  it("repeats no cue for dialogue without one, for the right of dual dialogue, at a cue or after one without dialogue", () => {
    const noCue = [action("Rain."), dialogue("Wait.")];
    expect(kinds(noCue, 1, 0)).toEqual([{ kind: "element", element: 1, row: 0 }]);
    const dual = [cue("MAYA"), dialogue("Left."), cue("ISLA", { dual: true }), dialogue("Right.")];
    expect(kinds(dual, 3, 0)).toEqual([{ kind: "element", element: 3, row: 0 }]);
    expect(kinds(dual, 0, 0)[0]).toMatchObject({ kind: "element", element: 0, row: 0 });
    const silent = [cue("MAYA"), action("Rain.")];
    expect(kinds(silent, 1, 0)).toEqual([{ kind: "element", element: 1, row: 0 }]);
  });

  it("repeats a cue that wraps on every row it takes", () => {
    const long = cue("THE KEEPER OF THE OLD HARBOUR LIGHTHOUSE");
    const lines = kinds([long, speech], 1, inside);
    expect(lines.slice(0, 3)).toEqual([
      { kind: "continued", element: 0, row: -2 },
      { kind: "continued", element: 0, row: -1 },
      { kind: "element", element: 1, row: 0 },
    ]);
  });
});
