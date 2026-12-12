import { describe, expect, it } from "vitest";
import { action, cue, dialogue, heading } from "../../src/core/fixtures/scripts.ts";
import type { Comparison, PageResult } from "./compare.ts";
import { rebuiltFrom } from "./fixtures/rebuilt.ts";
import { report, showPage } from "./report.ts";

const LONG = "The lamp swings over the harbour wall all night long.";
const script = [heading("INT. LAMP ROOM - NIGHT"), action(LONG), action("Rain.\nWind.")];
const rebuilt = rebuiltFrom(script, [
  { element: 0, offset: 0 },
  { element: 1, offset: 0 },
  { element: 2, offset: 0 },
]);
const [first, long, twoLines] = rebuilt.starts;
const result = (page: number, finalDraft: PageResult["finalDraft"] | undefined, tir = finalDraft) =>
  ({ page, same: finalDraft === tir, finalDraft: finalDraft ?? null, tir: tir ?? null }) as const;

const differing: Comparison = {
  starts: [result(1, first), result(2, long, twoLines), result(3, twoLines, null)],
  ends: [result(1, long, twoLines), result(2, twoLines)],
  tirPageCount: 2,
};
const matching: Comparison = {
  starts: [result(1, first), result(2, long)],
  ends: [result(1, long, twoLines)],
  tirPageCount: 3,
};
const file = { name: "salt.pdf", producer: "Final Draft 12", rebuilt };

describe("a file's report", () => {
  it("names the file, its producer and both page counts", () => {
    const firstLine = (more: object) =>
      report({ ...file, comparison: differing, ...more }, "differences").split("\n")[0];
    expect(firstLine({})).toBe("salt.pdf — Final Draft 12; 3 script pages; Tir makes 2");
    expect(firstLine({ producer: null, rebuilt: { ...rebuilt, titlePage: true } })).toBe(
      "salt.pdf — no producer named; 3 script pages, title page skipped; Tir makes 2",
    );
  });

  it("lists the pages that start differently, quoting one short line of each start", () => {
    const lines = report({ ...file, comparison: differing }, "differences").split("\n");
    expect(lines.slice(1, 5)).toEqual([
      '  page    2  differs: Final Draft starts at element 2, "The lamp swings over the harbour wall al…"; Tir at element 3, "Rain."',
      '  page    3  differs: Final Draft starts at element 3, "Rain."; Tir at nothing',
      "  summary: 1 of 3 pages start on the same line; first difference on page 2.",
      "  page by page: 1 of 2 pages end where Final Draft's do when Tir starts each where Final Draft does (left out: 0 pages, 0 ending inside action and 0 with blank gaps).",
    ]);
  });

  it("lists pages that match and every page's end when asked for every page", () => {
    const lines = report({ ...file, comparison: differing }, "every page").split("\n");
    expect(lines[1]).toBe('  page    1  same: element 1, "INT. LAMP ROOM - NIGHT"');
    expect(lines).toContain(
      '    page    1 ends differently: Final Draft\'s next page starts at element 2, "The lamp swings over the harbour wall al…"; Tir\'s at element 3, "Rain."',
    );
    expect(lines.filter((line) => line.includes("ends differently"))).toHaveLength(1);
  });

  it("lists the ends that differ only once every page starts the same", () => {
    const ends = (comparison: Comparison) =>
      report({ ...file, comparison }, "differences").match(/ends differently/g) ?? [];
    expect(ends(differing)).toHaveLength(0);
    expect(ends(matching)).toHaveLength(1);
    expect(report({ ...file, comparison: matching }, "differences")).toContain(
      "  summary: 2 of 2 pages start on the same line.",
    );
  });

  it("counts a page left out for two reasons once", () => {
    const both = { ...rebuilt, actionBreaks: new Set([1, 2]), unreadable: new Set([2, 3, 4]) };
    expect(report({ ...file, rebuilt: both, comparison: matching }, "differences")).toContain(
      "(left out: 4 pages, 2 ending inside action and 3 with blank gaps)",
    );
  });

  it("ends with the first page number found, what was set aside and the notes", () => {
    const read = {
      ...rebuilt,
      labels: [null, "2.", "3."],
      found: { marks: 4, continueds: 3, mores: 2, emptyLines: 1 },
      notes: [{ page: 2, text: "a smudge" }],
    };
    const lines = (from: typeof rebuilt) =>
      report({ ...file, rebuilt: from, comparison: matching }, "differences").split("\n");
    expect(lines(read).slice(-3)).toEqual([
      '  page numbers read like "2."',
      "  set aside: 2 (MORE), 3 CONTINUED, 4 lines with scene numbers or revision marks; read 1 empty lines",
      "  note, page 2: a smudge",
    ]);
    expect(lines(rebuilt).join("\n")).not.toContain("page numbers");
  });
});

describe("one page shown row by row", () => {
  const speech = [cue("MAYA"), dialogue("Wait. Go.")];
  const shown = [{ row: 0, col: 25, text: "Go.", read: "dialogue joins element 2" }];
  const page = {
    ...rebuiltFrom(speech, [
      { element: 0, offset: 0 },
      { element: 1, offset: 6 },
    ]),
    pages: [[], shown],
  };

  it("sets Final Draft's rows above Tir's, with what each line is", () => {
    const row = (number: string, indent: string, text: string, read: string) =>
      `    ${number}  ${indent}  ${text.padEnd(62)} ${read}`;
    expect(showPage(page, 2, 54).split("\n")).toEqual([
      "  page 2 as Final Draft set it (row, indent, text — how it was read):",
      row(" 0", "2.5", "Go.", "dialogue joins element 2"),
      "  page 2 as Tir sets it, starting where Final Draft does:",
      row("-1", "3.5", "MAYA", "element 1 continued"),
      row(" 0", "2.5", "Go.", "element 2"),
    ]);
  });

  it("cuts text too long for its column", () => {
    const long = "x".repeat(70);
    const wide = { ...page, pages: [[{ row: 0, col: 15, text: long, read: "action" }]] };
    expect(showPage(wide, 1, 54)).toContain(`  1.5  ${"x".repeat(62)} action`);
  });

  it("shows no rows for a page the file doesn't have", () => {
    expect(showPage(page, 9, 54).split("\n")).toHaveLength(2);
  });
});
