import { describe, expect, it } from "vitest";
import { optionsFrom } from "./options.ts";

const TRIAL = "/tmp/tir-trial/trial";

describe("the placement check's arguments", () => {
  it("checks the script that is open with the window's own settings unless told otherwise", () => {
    expect(optionsFrom([TRIAL])).toEqual({ trial: TRIAL, fixture: undefined, settings: {} });
  });

  it("changes only the settings it is given", () => {
    const args = ["--fixture", "spike", TRIAL, "--zoom", "1.25", "--focus", "--paper", "light"];
    expect(optionsFrom(args)).toEqual({
      trial: TRIAL,
      fixture: "spike",
      settings: { zoom: 1.25, focus: true, theme: "light" },
    });
  });

  it.each(["0", "-1", "big", "", "125", "1.3"])("refuses “%s” as a zoom", (zoom) => {
    expect(() => optionsFrom([TRIAL, `--zoom=${zoom}`])).toThrow("--zoom needs a scale");
  });

  it("can check E-ink paper even when the window uses another theme", () => {
    expect(optionsFrom([TRIAL, "--paper", "eink"]).settings).toEqual({ theme: "eink" });
  });

  it("refuses a paper it doesn't have", () => {
    expect(() => optionsFrom([TRIAL, "--paper", "cream"])).toThrow("not “cream”");
  });

  it("refuses to guess the trial", () => {
    expect(() => optionsFrom([])).toThrow("one isolated trial");
    expect(() => optionsFrom([TRIAL, "/elsewhere"])).toThrow("one isolated trial");
  });
});
