import { expect, test } from "vitest";
import type { KeyTimes } from "./in-page.ts";
import { tableRow } from "./report.ts";

const pressed = (layout: number, frame: number, blocked?: number): KeyTimes => ({
  key: "x",
  pressed: 1000,
  laidOut: 1000 + layout,
  framed: 1000 + frame,
  ...(blocked === undefined ? {} : { blocked }),
});

test("a row shows the median and 95th percentile to layout and frame, and the median busy time", () => {
  const alone = [pressed(40, 90), pressed(10, 20), pressed(20, 30), pressed(30, 60)];
  const watched = [pressed(1, 2, 12), pressed(1, 2, 50), pressed(1, 2, 14)];
  expect(tableRow("Typing", "x", { alone, watched })).toBe(
    "| Typing | x | 25 (40) | 45 (90) | 14 |",
  );
});

test("a press whose busy time was not recorded is left out of the busy median", () => {
  const watched = [pressed(1, 2), pressed(1, 2, 8)];
  expect(tableRow("Typing", "x", { alone: [pressed(5, 9)], watched })).toBe(
    "| Typing | x | 5 (5) | 9 (9) | 8 |",
  );
});
