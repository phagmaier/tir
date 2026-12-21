import { describe, expect, it } from "vitest";
import { quotation } from "./quotation.ts";

const a = (length: number) => "a".repeat(length);
const b = (length: number) => "b".repeat(length);
const d = (length: number) => "d".repeat(length);

describe("quoting a passage", () => {
  it.each([
    ["one line", "hammers the window"],
    ["one line per element", "SHOULD GO.\nA signal"],
    ["a gap between parts", "Split […] here"],
    ["four lines", "MARA\n(quietly)\nWe should go.\nBEN"],
  ])("keeps a short passage whole: %s", (_, passage) => {
    expect(quotation(passage)).toBe(passage);
  });

  it("keeps the opening and ending of a long line, cut between words", () => {
    expect(quotation(`${a(70)} ${b(30)} ${"c".repeat(30)} ${d(30)}`)).toBe(`${a(70)} […] ${d(30)}`);
  });

  it("keeps two lines and the last of many, the omission on a line of its own", () => {
    expect(quotation("MARA\n(QUIETLY)\nWe should go.\nBEN\nNow.")).toBe(
      "MARA\n(QUIETLY)\n[…]\nNow.",
    );
    expect(quotation(`${a(50)} ${b(80)}\nBEN\nNow.`)).toBe(`${a(50)}\n[…]\nNow.`);
  });

  it("omits within the last line when the opening reaches it", () => {
    expect(quotation(`MARA\n${a(60)} ${b(60)} ${d(30)}`)).toBe(`MARA\n${a(60)} […] ${d(30)}`);
  });

  it.each([
    ["without spaces", "雨".repeat(200), `${"雨".repeat(80)} […] ${"雨".repeat(40)}`],
    ["of surrogate pairs", "👍".repeat(100), `${"👍".repeat(40)} […] ${"👍".repeat(20)}`],
    [
      "of clusters ending off their boundaries",
      `${"👍🏽".repeat(50)}x`,
      `${"👍🏽".repeat(20)} […] ${"👍🏽".repeat(9)}x`,
    ],
    [
      "of flags paired from the start of the line",
      `${"🇬🇧🇫🇷".repeat(30)}x`,
      `${"🇬🇧🇫🇷".repeat(10)} […] 🇫🇷${"🇬🇧🇫🇷".repeat(4)}x`,
    ],
  ])("cuts text %s between whole characters", (_, passage, expected) => {
    expect(quotation(passage)).toBe(expected);
  });

  it.each([
    ["opening", `A ${b(200)}`, `A ${b(78)} […] ${b(40)}`],
    ["ending", `${b(200)} A`, `${b(80)} […] ${b(38)} A`],
  ])("cuts within a word when a space would leave the %s short", (_, passage, expected) => {
    expect(quotation(passage)).toBe(expected);
  });

  it.each([
    ["a space", `${a(80)} ${d(40)}`],
    ["a line break", `${a(50)}\n${b(29)}\n${d(40)}`],
  ])("marks no omission when only %s would go", (_, passage) => {
    expect(quotation(passage)).toBe(passage);
  });

  it("marks a cut beside a gap once", () => {
    expect(quotation(`${a(70)} […] ${b(100)}`)).toBe(`${a(70)} […] ${b(40)}`);
    expect(quotation(`${a(100)} […] ${b(30)}`)).toBe(`${a(80)} […] ${b(30)}`);
  });
});
