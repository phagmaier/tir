// @vitest-environment happy-dom
import { expect, it } from "vitest";
import type { ScriptTotals } from "../core/overview.ts";
import { overviewFigures } from "./screenplay-overview.ts";

const TOTALS: ScriptTotals = { pages: 1, scenes: 1, words: 8, dialogue: 2, action: 3 };

const rows = (totals: Partial<ScriptTotals>) =>
  [...overviewFigures({ ...TOTALS, ...totals }).querySelectorAll("dl > div")].map((row) =>
    [...row.children].map((cell) => cell.textContent),
  );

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
