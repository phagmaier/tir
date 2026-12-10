import { expect, it } from "vitest";
import { emptyTitlePage, normaliseSpans, sameTitlePage, TITLE_FIELDS } from "./model.ts";

it("puts one style's spans in one form, so elements styled alike compare equal", () => {
  expect(
    normaliseSpans([
      [6, 9],
      [0, 0],
      [2, 4],
      [4, 6],
      [3, 5],
    ]),
  ).toEqual([[2, 9]]);
  expect(
    normaliseSpans([
      [5, 7],
      [0, 2],
    ]),
  ).toEqual([
    [0, 2],
    [5, 7],
  ]);
});

it("tells title pages apart by every field", () => {
  const page = emptyTitlePage();
  expect(sameTitlePage(page, { ...page })).toBe(true);
  for (const field of TITLE_FIELDS) {
    expect(sameTitlePage(page, { ...page, [field]: "Salt Line" })).toBe(false);
  }
  expect(sameTitlePage(page, { ...page, showDraftDate: true })).toBe(false);
});
