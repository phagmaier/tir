// @vitest-environment happy-dom

import { describe, expect, it } from "vitest";
import { PITCH_PX, type Printed, type Sheet } from "./projection.ts";
import { SheetLayer } from "./sheets.ts";

const MORE: Printed = { text: "(MORE)", topPx: 960, xIn: 3.5 };
const CONTINUED: Printed = { text: "MAYA (CONT’D)", topPx: 80, xIn: 3.5 };
const FIRST: Sheet = { label: null, printed: [MORE] };
const SECOND: Sheet = { label: "2.", printed: [CONTINUED] };
const THIRD: Sheet = { label: "3.", printed: [] };

const sheetsOf = (layer: SheetLayer) => [...layer.dom.children] as HTMLElement[];

const firstMarks = (layer: SheetLayer) => sheetsOf(layer).map((sheet) => sheet.firstElementChild);

const drawn = (layer: SheetLayer) =>
  sheetsOf(layer).map((sheet) => ({
    className: sheet.className,
    top: sheet.style.top,
    marks: [...sheet.children].map((mark) => ({
      className: mark.className,
      style: (mark as HTMLElement).style.cssText,
      text: mark.textContent,
    })),
  }));

function layerShowing(sheets: readonly Sheet[]): SheetLayer {
  const layer = new SheetLayer();
  layer.update(sheets);
  return layer;
}

describe("the sheets behind the script", () => {
  it("draws each page a pitch below the last, with its number and the marks no element holds", () => {
    const layer = layerShowing([FIRST, SECOND]);
    expect(layer.dom.className).toBe("sheets");
    expect(drawn(layer)).toEqual([
      {
        className: "sheet",
        top: "0px",
        marks: [{ className: "printed", style: "top: 960px; left: 3.5in;", text: "(MORE)" }],
      },
      {
        className: "sheet",
        top: `${PITCH_PX}px`,
        marks: [
          { className: "page-number", style: "", text: "2." },
          { className: "printed", style: "top: 80px; left: 3.5in;", text: "MAYA (CONT’D)" },
        ],
      },
    ]);
  });

  it("is hidden from assistive technology, since the editor holds the script's text", () => {
    expect(new SheetLayer().dom.getAttribute("aria-hidden")).toBe("true");
  });

  it("adds and removes sheets as the page count changes", () => {
    const layer = layerShowing([FIRST]);
    layer.update([FIRST, SECOND, THIRD]);
    expect(drawn(layer)).toEqual(drawn(layerShowing([FIRST, SECOND, THIRD])));
    layer.update([FIRST]);
    expect(drawn(layer)).toEqual(drawn(layerShowing([FIRST])));
  });

  it("keeps drawn a sheet whose marks equal those it shows", () => {
    const layer = layerShowing([FIRST, SECOND]);
    const before = firstMarks(layer);
    layer.update(structuredClone([FIRST, SECOND]));
    firstMarks(layer).forEach((mark, p) => {
      expect(mark).toBe(before[p]);
    });
  });

  it.each<[string, Sheet]>([
    ["its number", { ...SECOND, label: "4." }],
    ["the number of its marks", { ...SECOND, printed: [CONTINUED, MORE] }],
    ["a mark's text", { ...SECOND, printed: [{ ...CONTINUED, text: "ADA (CONT’D)" }] }],
    ["a mark's row", { ...SECOND, printed: [{ ...CONTINUED, topPx: 96 }] }],
    ["a mark's indent", { ...SECOND, printed: [{ ...CONTINUED, xIn: 3.7 }] }],
  ])("redraws a sheet when %s changes", (_change, changed) => {
    const layer = layerShowing([FIRST, SECOND]);
    const [first, second] = firstMarks(layer);
    layer.update([FIRST, changed]);
    expect(firstMarks(layer)[0]).toBe(first);
    expect(firstMarks(layer)[1]).not.toBe(second);
    expect(drawn(layer)).toEqual(drawn(layerShowing([FIRST, changed])));
  });
});
