import { describe, expect, it } from "vitest";
import { toolsStart } from "./top-bar.ts";

describe("toolsStart", () => {
  // A 1,400 px bar: a 300 px title, 600 px of tools, 100 px of buttons.
  const widths = { left: 300, tools: 600, right: 100 };

  it("centres the tools on the page's centre when both sides leave room", () => {
    // Centred on 840, the tools run from 540 to 1,140: clear of 316 and 1,284.
    expect(toolsStart(widths, 1400, 840, 16)).toBe(540);
  });

  it("stops a gap short of the title when the page's centre is further left", () => {
    // Centred on 500 they would start at 200, inside the title.
    expect(toolsStart(widths, 1400, 500, 16)).toBe(316);
  });

  it("stops a gap short of the right end when the page's centre is further right", () => {
    // The right end starts at 1,300; a gap and 600 px of tools before it is 684.
    expect(toolsStart(widths, 1400, 1200, 16)).toBe(684);
  });

  it("fits exactly when the parts and two gaps fill the room", () => {
    expect(toolsStart(widths, 1032, 516, 16)).toBe(316);
  });

  it("is null when the parts and their gaps are wider than the room", () => {
    expect(toolsStart(widths, 1031, 516, 16)).toBeNull();
  });
});
