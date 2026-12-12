import { describe, expect, it } from "vitest";
import { optionsFrom } from "./options.ts";

describe("the parity tool's arguments", () => {
  it("asks for the differences in the calibration PDFs when there are none", () => {
    expect(optionsFrom([])).toEqual({
      files: [],
      detail: "differences",
      lines: undefined,
      show: undefined,
    });
  });

  it("takes files and options in any order", () => {
    expect(optionsFrom(["a.pdf", "--lines", "50", "--all", "b.pdf", "--show", "12"])).toEqual({
      files: ["a.pdf", "b.pdf"],
      detail: "every page",
      lines: 50,
      show: 12,
    });
  });

  it.each(["0", "abc", "2.5", ""])("refuses “%s” as a number of lines or a page", (value) => {
    expect(() => optionsFrom(["--lines", value])).toThrow("--lines needs a whole number from 1");
    expect(() => optionsFrom(["--show", value])).toThrow("--show needs a whole number from 1");
  });

  it("refuses an option it doesn't have and one missing its number", () => {
    expect(() => optionsFrom(["--bogus"])).toThrow("--bogus");
    expect(() => optionsFrom(["--lines"])).toThrow("--lines");
  });
});
