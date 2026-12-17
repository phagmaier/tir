// @vitest-environment happy-dom
import { Plugin, TextSelection } from "prosemirror-state";
import { describe, expect, it, vi } from "vitest";
import { action, cue, dialogue } from "../core/fixtures/scripts.ts";
import { PAGE } from "../core/format.ts";
import { textStart } from "./editor-harness.ts";
import {
  type Box,
  caretAt,
  FLOOR,
  IN_SIGHT,
  inMountedEditors,
  type LaidOutEditor,
  laidOutEditor,
} from "./fixtures/mounted-editor.ts";
import { placeOf } from "./fixtures/popups.ts";
import { painted } from "./fixtures/waits.ts";
import { BARS, STATUS_BAR_HEIGHT, WINDOW } from "./fixtures/window.ts";
import { PX_PER_INCH } from "./projection.ts";
import { openSpellingMenu } from "./spelling.ts";
import { SpellingMenuView } from "./spelling-menu.ts";

inMountedEditors();

const SCRIPT = [
  cue("MARA"),
  dialogue("Go."),
  cue("MAYA"),
  dialogue("No."),
  action("The bell rings over the harbour."),
  cue(""),
];
const LAST = SCRIPT.length - 1;
const PAPER_PX = PAGE.widthIn * PX_PER_INCH;

const sizeOf = (dom: HTMLElement) => [dom.style.width, dom.style.height].map(Number.parseFloat);

function focusedAt(m: LaidOutEditor, pos: number): void {
  m.view.focus();
  m.view.dispatch(m.view.state.tr.setSelection(TextSelection.create(m.view.state.doc, pos)));
  m.scrolls.length = 0;
}

function revealing(m: LaidOutEditor, caret: Box): [number, number][] {
  if (!m.view.hasFocus()) focusedAt(m, 1);
  m.scrolls.length = 0;
  m.caretAt(caret);
  m.view.dispatch(m.view.state.tr.scrollIntoView());
  return m.scrolls;
}

function nativeCaretAt(box: Box | null, where: (range: Range) => boolean = () => true) {
  vi.spyOn(Range.prototype, "getBoundingClientRect").mockImplementation(function (this: Range) {
    const shown = box && where(this) ? box : { left: 0, right: 0, top: 0, bottom: 0 };
    return new DOMRect(shown.left, shown.top, shown.right - shown.left, shown.bottom - shown.top);
  });
}

function atTheSelectionsFocus(range: Range): boolean {
  const selection = document.getSelection();
  return (
    range.startContainer === selection?.focusNode && range.startOffset === selection.focusOffset
  );
}

describe("bringing the caret into view", () => {
  it("scrolls a caret below the status bar up to 5 px above it, in place of ProseMirror's own scrolling", () => {
    expect(revealing(laidOutEditor(SCRIPT), caretAt(400, 790))).toEqual([[0, 806 - FLOOR + 5]]);
  });

  it("counts a caret reaching the status bar's top as below it", () => {
    expect(revealing(laidOutEditor(SCRIPT), caretAt(400, FLOOR - 16))).toEqual([[0, 5]]);
  });

  it("scrolls a caret up to 5 px above the window's bottom in focus mode, which hides the status bar", () => {
    document.body.classList.add("focus");
    const m = laidOutEditor(SCRIPT, { bars: { top: 0, left: 0 } });
    expect(revealing(m, caretAt(400, FLOOR - 16))).toEqual([]);
    expect(revealing(m, caretAt(400, WINDOW.height - 16))).toEqual([[0, 5]]);
  });

  it("scrolls a caret under the top bar down to 5 px below it, but not one just at its edge", () => {
    expect(revealing(laidOutEditor(SCRIPT), caretAt(400, 30))).toEqual([[0, 30 - BARS.top - 5]]);
    expect(revealing(laidOutEditor(SCRIPT), caretAt(400, BARS.top))).toEqual([]);
  });

  it("takes the top overlay's height when no top bar is covered, and the bar's when one is", () => {
    const overlaid = laidOutEditor(SCRIPT, { topOverlay: () => 48, bars: { ...BARS, top: 0 } });
    expect(revealing(overlaid, caretAt(400, 44))).toEqual([[0, 44 - 48 - 5]]);
    const barred = laidOutEditor(SCRIPT, { topOverlay: () => 48 });
    expect(revealing(barred, caretAt(400, 44))).toEqual([]);
  });

  it("scrolls across to a caret beside the sidebar or reaching the window's right edge", () => {
    const sidebar = { ...BARS, left: 260 };
    expect(revealing(laidOutEditor(SCRIPT, { bars: sidebar }), caretAt(250, 300))).toEqual([
      [250 - 260 - 5, 0],
    ]);
    expect(revealing(laidOutEditor(SCRIPT), caretAt(WINDOW.width - 1, 300))).toEqual([[5, 0]]);
    expect(revealing(laidOutEditor(SCRIPT), caretAt(WINDOW.width - 2, 300))).toEqual([]);
  });

  it("scrolls once, across and down together", () => {
    const m = laidOutEditor(SCRIPT, { bars: { ...BARS, left: 260 } });
    expect(revealing(m, caretAt(250, 790))).toEqual([[250 - 260 - 5, 806 - FLOOR + 5]]);
  });

  it("leaves the page still when the caret is in sight", () => {
    expect(revealing(laidOutEditor(SCRIPT), IN_SIGHT)).toEqual([]);
  });

  it("measures the caret where WebKit shows it, which at an engine line break can be either line", () => {
    const m = laidOutEditor(SCRIPT);
    nativeCaretAt(caretAt(400, 790), atTheSelectionsFocus);
    expect(revealing(m, IN_SIGHT)).toEqual([[0, 806 - FLOOR + 5]]);
  });

  it("measures a selection at its moving end", () => {
    const m = laidOutEditor(SCRIPT);
    const text = textStart(m.view.state.doc, 4);
    m.view.focus();
    m.view.dispatch(
      m.view.state.tr.setSelection(TextSelection.create(m.view.state.doc, text, text + 8)),
    );
    nativeCaretAt(caretAt(400, 790), (range) => range.collapsed && range.startOffset === 8);
    expect(revealing(m, IN_SIGHT)).toEqual([[0, 806 - FLOOR + 5]]);
  });

  it("measures the caret at its document position where WebKit shows no box for it", () => {
    const m = laidOutEditor(SCRIPT);
    nativeCaretAt(null);
    expect(revealing(m, caretAt(400, 790))).toEqual([[0, 806 - FLOOR + 5]]);
  });
});

describe("the bars' cover", () => {
  it("brings the caret back across when the sidebar returns over it", () => {
    const m = laidOutEditor(SCRIPT);
    focusedAt(m, 1);
    m.caretAt(caretAt(250, 300));
    m.editor.setCovered({ ...BARS, left: 260 });
    expect(m.scrolls).toEqual([[250 - 260 - 5, 0]]);
  });

  it("leaves the page still when the sidebar narrows, stays, or the script isn't focused", () => {
    const m = laidOutEditor(SCRIPT, { bars: { ...BARS, left: 300 } });
    focusedAt(m, 1);
    m.caretAt(caretAt(250, 300));
    m.editor.setCovered({ ...BARS, left: 260 });
    m.editor.setCovered({ ...BARS, left: 260 });
    expect(m.scrolls).toEqual([]);
    const unfocused = laidOutEditor(SCRIPT);
    unfocused.caretAt(caretAt(250, 300));
    unfocused.editor.setCovered({ ...BARS, left: 260 });
    expect(unfocused.scrolls).toEqual([]);
  });

  it("leaves the page still when the returning sidebar leaves the caret in sight", () => {
    const m = laidOutEditor(SCRIPT);
    focusedAt(m, 1);
    m.editor.setCovered({ ...BARS, left: 260 });
    expect(m.scrolls).toEqual([]);
  });

  it("reveals a zoomed caret beyond the right edge when the window gets too narrow to dock", () => {
    const m = laidOutEditor(SCRIPT, { zoom: 2, bars: { ...BARS, left: 280 } });
    focusedAt(m, 1);
    m.caretAt(caretAt(WINDOW.width + 100, 300));
    m.editor.setCovered(BARS, "undock");
    expect(m.scrolls).toEqual([[106, 0]]);
  });

  it("keeps a pan away from the caret while widening the dock", () => {
    const m = laidOutEditor(SCRIPT, { zoom: 2, bars: { ...BARS, left: 280 } });
    focusedAt(m, 1);
    m.caretAt(caretAt(200, 300));
    m.editor.setCovered({ ...BARS, left: 480 });
    expect(m.scrolls).toEqual([]);
    expect(revealing(m, caretAt(465, 300))).toEqual([[-20, 0]]);
  });

  it("preserves a horizontal pan away from the caret when the writer hides the dock", () => {
    const m = laidOutEditor(SCRIPT, { zoom: 2, bars: { ...BARS, left: 280 } });
    focusedAt(m, 1);
    m.caretAt(caretAt(WINDOW.width + 100, 300));
    m.editor.setCovered(BARS);
    expect(m.scrolls).toEqual([]);
  });

  it("uncovers a caret that a taller top bar comes down over, whatever has the keys", () => {
    const m = laidOutEditor(SCRIPT);
    m.caretAt(caretAt(400, BARS.top));
    m.editor.setCovered({ top: BARS.top + 32, left: 0 });
    expect(m.scrolls).toEqual([[0, -32 - 5]]);
  });

  it("leaves the page still when a taller top bar leaves the caret as it was, in sight or out of it", () => {
    const tall = { top: BARS.top + 32, left: 0 };
    for (const top of [BARS.top - 1, tall.top, FLOOR + 100]) {
      const m = laidOutEditor(SCRIPT);
      m.caretAt(caretAt(400, top));
      m.editor.setCovered(tall);
      m.editor.setCovered(BARS);
      expect(m.scrolls, `caret at ${top}`).toEqual([]);
    }
  });

  it("leaves the page still when the top bar returns after focus mode", () => {
    const m = laidOutEditor(SCRIPT, { bars: { top: 0, left: 0 } });
    m.caretAt(caretAt(400, BARS.top - 10));
    m.editor.setCovered(BARS);
    expect(m.scrolls).toEqual([]);
  });

  it("measures the sidebar's return against the window's width", () => {
    const m = laidOutEditor(SCRIPT);
    focusedAt(m, 1);
    m.caretAt(caretAt(WINDOW.width, 300));
    m.editor.setCovered({ ...BARS, left: 260 });
    expect(m.scrolls).toEqual([[6, 0]]);
  });
});

describe("zoom", () => {
  it("scales the script from its top left with no transform at 100%, which would make it a layer of its own", () => {
    const m = laidOutEditor(SCRIPT);
    const height = m.projection.heightPx;
    expect(m.script.style.transform).toBe("");
    expect(sizeOf(m.frame)).toEqual([PAPER_PX, height]);
    m.editor.setZoom(1.5);
    expect(m.script.style.transform).toBe("scale(1.5)");
    expect(sizeOf(m.frame)).toEqual([PAPER_PX * 1.5, height * 1.5]);
    expect(m.zoom()).toBe(1.5);
    m.editor.setZoom(1);
    expect(m.script.style.transform).toBe("");
    expect(m.zoom()).toBe(1);
  });

  it("starts at the zoom it is mounted with", () => {
    const m = laidOutEditor(SCRIPT, { zoom: 1.25 });
    expect(m.script.style.transform).toBe("scale(1.25)");
    expect(sizeOf(m.frame)).toEqual([PAPER_PX * 1.25, m.projection.heightPx * 1.25]);
    expect(m.zoom()).toBe(1.25);
  });

  it("keeps the caret's line where it was in the window", () => {
    const m = laidOutEditor(SCRIPT);
    m.frameAt(-1000);
    m.editor.setZoom(1.5);
    expect(m.scrolls).toEqual([[0, (IN_SIGHT.top + 1000) * 0.5]]);
  });

  it("keeps the caret's line through many zooms on whole-pixel scrolling, as a fit does while the window is resized", () => {
    const m = laidOutEditor(SCRIPT, { zoom: 0.71 });
    m.scrollsAsLaidOut(0, () => WINDOW.width);
    vi.stubGlobal("scrollBy", (x: number, y: number) =>
      scrollTo(Math.floor(scrollX + x), Math.floor(scrollY + y)),
    );
    const caretTop = () => m.frame.getBoundingClientRect().top + 1000 * m.zoom();
    m.view.coordsAtPos = () => caretAt(400, caretTop(), 16 * m.zoom());
    scrollTo(0, 400);
    const before = caretTop();
    for (let pass = 0; pass < 5; pass++) {
      for (const zoom of [0.67, 0.63, 0.58, 0.5, 0.58, 0.63, 0.67, 0.71]) m.editor.setZoom(zoom);
    }
    expect(Math.abs(caretTop() - before)).toBeLessThanOrEqual(0.5);
  });

  it("keeps the whole caret above the footer after a zoom behind the title page", () => {
    const m = laidOutEditor(SCRIPT);
    m.scrollsAsLaidOut(0, () => WINDOW.width);
    scrollTo(0, 1000);
    m.caretAt(caretAt(400, FLOOR - 16));
    const back = m.editor.rememberPlace();
    m.editor.setZoom(2);
    scrollTo(0, 0);
    back();
    expect(m.frame.getBoundingClientRect().top + (1000 + FLOOR) * 2).toBe(FLOOR - 5);
  });

  it("counts a caret at the top bar's edge or reaching the status bar as in sight", () => {
    const atTheTop = laidOutEditor(SCRIPT);
    atTheTop.frameAt(-1000);
    atTheTop.caretAt(caretAt(400, BARS.top, 10));
    atTheTop.editor.setZoom(1.5);
    expect(atTheTop.scrolls).toEqual([[0, (BARS.top + 1000) * 0.5]]);
    const atTheFloor = laidOutEditor(SCRIPT);
    atTheFloor.frameAt(-1000);
    atTheFloor.caretAt(caretAt(400, FLOOR - 10, 10));
    atTheFloor.editor.setZoom(0.5);
    expect(atTheFloor.scrolls).toEqual([[0, (FLOOR - 10 + 1000) * -0.5]]);
  });

  it("then brings the scaled line into view above the status bar the zoomed page leaves", () => {
    const scaled = () => !!document.querySelector<HTMLElement>(".script")?.style.transform;
    const m = laidOutEditor(SCRIPT, {
      clientHeight: () => (scaled() ? WINDOW.height - 20 : WINDOW.height),
    });
    m.frameAt(-1000);
    m.caretAt(caretAt(400, 640));
    m.editor.setZoom(2);
    const bottom = 640 + 16 * 2;
    expect(m.scrolls).toEqual([[0, 640 + 1000 + (bottom - (FLOOR - 20) + 5)]]);
  });

  it("keeps the middle of the window in place when the caret is out of sight", () => {
    const below = laidOutEditor(SCRIPT);
    below.frameAt(-1000);
    below.caretAt(caretAt(400, FLOOR - 15));
    below.editor.setZoom(1.5);
    const middle = (BARS.top + FLOOR) / 2;
    expect(below.scrolls).toEqual([[0, Math.round((middle + 1000) * 0.5)]]);
    const above = laidOutEditor(SCRIPT, { topOverlay: () => 48, bars: { ...BARS, top: 0 } });
    above.frameAt(-1000);
    above.caretAt(caretAt(400, 47));
    above.editor.setZoom(1.5);
    expect(above.scrolls).toEqual([[0, Math.round(((48 + FLOOR) / 2 + 1000) * 0.5)]]);
  });

  it("brings a caret that was in sight back across after the zoom moves it", () => {
    const m = laidOutEditor(SCRIPT, { bars: { ...BARS, left: 260 } });
    m.frameAt(0);
    m.view.coordsAtPos = () =>
      m.script.style.transform ? caretAt(WINDOW.width, 450) : caretAt(260, 300);
    m.editor.setZoom(1.5);
    expect(m.scrolls).toEqual([
      [0, 300 * 0.5],
      [6, 0],
    ]);
  });

  it("leaves a caret alone across when it was out of sight before the zoom", () => {
    const left = laidOutEditor(SCRIPT, { bars: { ...BARS, left: 260 } });
    left.frameAt(0);
    left.view.coordsAtPos = () =>
      left.script.style.transform ? caretAt(WINDOW.width, 450) : caretAt(259, 300);
    left.editor.setZoom(1.5);
    expect(left.scrolls).toEqual([[0, 300 * 0.5]]);
    const right = laidOutEditor(SCRIPT);
    right.frameAt(0);
    right.view.coordsAtPos = () =>
      right.script.style.transform ? caretAt(WINDOW.width, 450) : caretAt(WINDOW.width - 1, 300);
    right.editor.setZoom(1.5);
    expect(right.scrolls).toEqual([[0, 300 * 0.5]]);
    const down = laidOutEditor(SCRIPT);
    down.frameAt(0);
    down.view.coordsAtPos = () =>
      down.script.style.transform ? caretAt(WINDOW.width, 450) : caretAt(400, 800);
    down.editor.setZoom(1.5);
    expect(down.scrolls).toEqual([[0, Math.round(((BARS.top + FLOOR) / 2) * 0.5)]]);
  });

  it("measures the caret at its document position while the script isn't focused", () => {
    const m = laidOutEditor(SCRIPT);
    focusedAt(m, textStart(m.view.state.doc, 4));
    (document.activeElement as HTMLElement).blur();
    m.frameAt(0);
    nativeCaretAt(caretAt(400, 800));
    m.editor.setZoom(1.5);
    expect(m.scrolls).toEqual([[0, IN_SIGHT.top * 0.5]]);
  });

  it("measures the caret at its document position while WebKit's selection is outside the script", () => {
    const m = laidOutEditor(SCRIPT);
    focusedAt(m, textStart(m.view.state.doc, 4));
    document.getSelection()?.collapse(document.body, 0);
    m.frameAt(0);
    nativeCaretAt(caretAt(400, 800));
    m.editor.setZoom(1.5);
    expect(m.scrolls).toEqual([[0, IN_SIGHT.top * 0.5]]);
  });

  it("keeps the middle in place, not the far caret, in a window shorter than the zoomed line", () => {
    const m = laidOutEditor(SCRIPT, { clientHeight: () => 100 });
    m.frameAt(-1000);
    m.caretAt(caretAt(400, 800));
    m.editor.setZoom(2);
    const middle = (BARS.top + 100 - STATUS_BAR_HEIGHT) / 2;
    expect(m.scrolls).toEqual([[0, middle + 1000]]);
  });

  it("does nothing at the zoom it already has", () => {
    const m = laidOutEditor(SCRIPT, { zoom: 1.5 });
    m.caretAt(caretAt(400, FLOOR - 15));
    m.editor.setZoom(1.5);
    expect(m.scrolls).toEqual([]);
  });

  it("moves the autocomplete popup and the spelling menu to the caret's new place", () => {
    const spellingMenu = new Plugin({ view: (view) => new SpellingMenuView(view, () => {}) });
    const m = laidOutEditor(SCRIPT, { plugins: [spellingMenu] });
    const list = document.getElementById("completion") as HTMLElement;
    const menu = document.getElementById("spelling-menu") as HTMLElement;
    focusedAt(m, textStart(m.view.state.doc, LAST));
    m.view.dispatch(m.view.state.tr.insertText("ma"));
    expect(list.hidden).toBe(false);
    const listWas = placeOf(list);
    m.caretAt(caretAt(500, 400));
    m.editor.setZoom(1.5);
    expect(placeOf(list)).not.toEqual(listWas);
    const text = textStart(m.view.state.doc, 4);
    openSpellingMenu(text, text + 3, ["The"])(m.view.state, m.view.dispatch);
    expect(menu.hidden).toBe(false);
    const menuWas = placeOf(menu);
    m.caretAt(caretAt(600, 200));
    m.editor.setZoom(1);
    expect(placeOf(menu)).not.toEqual(menuWas);
  });

  it("moves them as the window changes size too, once the layout has followed it", async () => {
    const m = laidOutEditor(SCRIPT);
    const list = document.getElementById("completion") as HTMLElement;
    focusedAt(m, textStart(m.view.state.doc, LAST));
    m.view.dispatch(m.view.state.tr.insertText("ma"));
    const listWas = placeOf(list);
    window.dispatchEvent(new Event("resize"));
    m.caretAt(caretAt(500, 400));
    await painted();
    expect(placeOf(list)).not.toEqual(listWas);
  });
});
