import { expect, it } from "vitest";
import type { Placement } from "./in-page.ts";
import { missesIn, report } from "./report.ts";

const CLEAN: Placement = {
  zoom: 1.25,
  focus: true,
  paper: "light",
  pages: 3,
  lines: 90,
  empty: 1,
  marks: 2,
  characters: 40,
  placed: [],
  cells: [],
  clicked: [],
  shown: [],
  printed: [],
};

it("says what was checked, and where", () => {
  expect(report(CLEAN).split("\n")[0]).toBe(
    "At 125% in focus mode on white paper: 3 pages, 90 lines checked (1 of them empty), 40 characters in lines with tabs or text beyond ASCII, and 2 printed marks besides page numbers.",
  );
  expect(report({ ...CLEAN, paper: "eink" })).toContain("on E-ink paper");
  expect(missesIn(CLEAN)).toBe(0);
});

it.each(["placed", "cells", "clicked", "shown", "printed"] as const)(
  "counts a miss in %s",
  (kind) => {
    expect(missesIn({ ...CLEAN, [kind]: [{ page: 1 }] })).toBe(1);
  },
);

it("shows the first ten misses of a kind and how many there are", () => {
  const placed = Array.from({ length: 12 }, (_, row) => ({ row }));
  const lines = report({ ...CLEAN, placed }).split("\n");
  expect(lines[1]).toBe("Lines not where the engine puts them: 12");
  expect(lines.filter((line) => line.startsWith("  "))).toHaveLength(10);
});
