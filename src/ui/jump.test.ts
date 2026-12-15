// @vitest-environment happy-dom

import { EditorView } from "prosemirror-view";
import { afterEach, expect, it, vi } from "vitest";
import { action, heading } from "../core/fixtures/scripts.ts";
import { stateOf, textStart } from "./editor-harness.ts";
import { jumpTo, selectInScript } from "./jump.ts";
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
