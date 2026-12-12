import { describe, expect, it } from "vitest";
import { optionsFrom } from "./options.ts";

const TRIAL = "/tmp/tir-trial/trial";

describe("the typing timer's arguments", () => {
  it("times 15 pairs at 100% outside focus mode unless told otherwise", () => {
    expect(optionsFrom([TRIAL])).toEqual({
      trial: TRIAL,
      pairs: 15,
      zoom: 1,
      focus: false,
      only: undefined,
    });
  });

  it("takes the trial and its options in any order", () => {
    const args = ["--pairs", "2", "--focus", TRIAL, "--page-boundary", "--zoom", "1.25"];
    expect(optionsFrom(args)).toEqual({
      trial: TRIAL,
      pairs: 2,
      zoom: 1.25,
      focus: true,
      only: "page boundary",
    });
  });

  it.each(["0", "2.5", "many"])("refuses “%s” pairs", (pairs) => {
    expect(() => optionsFrom([TRIAL, "--pairs", pairs])).toThrow(
      "--pairs needs a whole number from 1",
    );
  });
});
