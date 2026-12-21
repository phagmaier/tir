// @vitest-environment happy-dom

import { EditorView } from "prosemirror-view";
import { afterEach, describe, expect, it, vi } from "vitest";
import { action, heading } from "../core/fixtures/scripts.ts";
import { elementStart, stateOf, textStart } from "./editor-harness.ts";
import { jumpTo, MOST_STOPS, Stops, selectInScript } from "./jump.ts";
import { Projection } from "./projection.ts";

let mounted: EditorView | undefined;

afterEach(() => {
  mounted?.destroy();
  mounted = undefined;
  document.body.replaceChildren();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function viewOf(elements: Parameters<typeof stateOf>[0]) {
  const state = stateOf(elements);
  const mount = document.createElement("div");
  document.body.append(mount);
  mounted = new EditorView(mount, { state });
  return { view: mounted, projection: new Projection(state.doc) };
}

const SCRIPT = [
  heading("INT. LAMP ROOM - NIGHT"),
  action("The lamp turns."),
  heading("EXT. CLIFF - DAY|"),
  action("Wind."),
];

it("scrolls to the left edge, and down so the spot's line sits where the first line does at the top", () => {
  const { view, projection } = viewOf(SCRIPT);
  vi.stubGlobal("scrollX", 300);
  const scrolled = vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  jumpTo(view, projection, { element: 1, offset: 4, page: 1, row: 2 }, 2);
  expect(scrolled).toHaveBeenCalledWith(0, 2 * 2 * 16);
  expect(view.state.selection.head).toBe(textStart(view.state.doc, 1) + 4);
  expect(document.activeElement).toBe(view.dom);
});

it("selects a range from the top of its element's first line, and refuses one the script no longer holds", () => {
  const { view, projection } = viewOf(SCRIPT);
  const scrolled = vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  expect(selectInScript(view, projection, { element: 1, from: 4, to: 8 }, 1)).toBe(true);
  expect(scrolled).toHaveBeenCalledWith(0, 2 * 16);
  const start = textStart(view.state.doc, 1);
  expect(view.state.selection).toMatchObject({ anchor: start + 4, head: start + 8 });
  expect(view.state.doc.textBetween(start + 4, start + 8)).toBe("lamp");
  expect(document.activeElement).toBe(view.dom);

  scrolled.mockClear();
  const before = view.state.selection;
  expect(selectInScript(view, projection, { element: 1, from: 9, to: 16 }, 1)).toBe(false);
  expect(selectInScript(view, projection, { element: 4, from: 0, to: 1 }, 1)).toBe(false);
  expect(view.state.selection.eq(before)).toBe(true);
  expect(scrolled).not.toHaveBeenCalled();
});

describe("stops", () => {
  const STOPPED_IN = [
    heading("|INT. LAMP ROOM - NIGHT"),
    action("The lamp turns."),
    heading("EXT. CLIFF - DAY"),
    action("Wind."),
  ];

  it("come back latest first, keeping only the latest", () => {
    const stops = new Stops();
    for (let caret = 1; caret <= MOST_STOPS + 1; caret++) stops.push({ caret });
    const back: number[] = [];
    for (let stop = stops.pop(); stop; stop = stops.pop()) back.push(stop.caret);
    expect(back).toEqual(Array.from({ length: MOST_STOPS }, (_, i) => MOST_STOPS + 1 - i));
  });

  it("follow their text, caret and line alike, through an edit before them", () => {
    const state = stateOf(STOPPED_IN);
    const caret = textStart(state.doc, 3) + 2;
    const line = textStart(state.doc, 2);
    const stops = new Stops();
    stops.push({ caret, view: { line, below: 12, pan: 0.5 } });
    const tr = state.tr.insertText("Old ", textStart(state.doc, 1));
    stops.map([tr], tr.doc);
    expect(stops.pop()).toEqual({
      caret: caret + 4,
      view: { line: line + 4, below: 12, pan: 0.5 },
    });
  });

  it("go when the text around the caret, or its element, is deleted, and stay beside deleted text", () => {
    const state = stateOf(STOPPED_IN);
    const lamp = textStart(state.doc, 1) + 4;
    const stops = new Stops();
    stops.push({ caret: lamp + 2 });
    stops.push({ caret: textStart(state.doc, 3) + 1 });
    stops.push({ caret: lamp + 4 });
    const tr = state.tr.delete(textStart(state.doc, 1), lamp + 4);
    tr.delete(
      tr.mapping.map(elementStart(state.doc, 3)),
      tr.mapping.map(elementStart(state.doc, 4)),
    );
    expect(tr.doc.textContent).toBe("INT. LAMP ROOM - NIGHT turns.EXT. CLIFF - DAY");
    stops.map([tr], tr.doc);
    expect(stops.pop()).toEqual({ caret: textStart(tr.doc, 1) });
    expect(stops.pop()).toBeUndefined();
  });

  it("keep their caret without a view when only the view's line is deleted", () => {
    const state = stateOf(STOPPED_IN);
    const caret = textStart(state.doc, 3) + 2;
    const stops = new Stops();
    stops.push({ caret, view: { line: textStart(state.doc, 1) + 4, below: 0, pan: 0 } });
    const tr = state.tr.delete(elementStart(state.doc, 1), elementStart(state.doc, 2));
    stops.map([tr], tr.doc);
    expect(stops.pop()).toEqual({ caret: caret - state.doc.child(1).nodeSize });
  });

  it("follow every transaction of a change, as a plugin's appended one follows the first", () => {
    const state = stateOf(STOPPED_IN);
    const caret = textStart(state.doc, 3) + 2;
    const stops = new Stops();
    stops.push({ caret });
    const first = state.tr.insertText("Old ", textStart(state.doc, 1));
    const after = state.apply(first);
    const appended = after.tr.delete(caret + 4 - 1, caret + 4 + 1);
    stops.map([first, appended], after.apply(appended).doc);
    expect(stops.pop()).toBeUndefined();
  });

  it("tracks a comparison independently of Go back and drops it when its element is cut", () => {
    const state = stateOf(STOPPED_IN);
    const stops = new Stops();
    stops.change = { caret: textStart(state.doc, 2) };
    const tr = state.tr.insertText("Old ", 1);
    stops.map([tr], tr.doc);
    expect(stops.pop()).toBeUndefined();
    expect(stops.change?.caret).toBe(textStart(tr.doc, 2));
    const cut = state.apply(tr).tr.delete(elementStart(tr.doc, 2), elementStart(tr.doc, 3));
    stops.map([cut], cut.doc);
    expect(stops.change).toBeUndefined();
  });

  it("are dropped all at once by clear", () => {
    const stops = new Stops();
    stops.push({ caret: 1 });
    stops.push({ caret: 2 });
    stops.clear();
    expect(stops.pop()).toBeUndefined();
  });
});
