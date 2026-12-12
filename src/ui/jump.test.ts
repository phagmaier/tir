// @vitest-environment happy-dom

import { EditorView } from "prosemirror-view";
import { afterEach, expect, it, vi } from "vitest";
import { action, heading } from "../core/fixtures/scripts.ts";
import { stateOf, textStart } from "./editor-harness.ts";
import { jumpTo } from "./jump.ts";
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

it("goes nowhere outside the focused scene", () => {
  const { view, projection } = viewOf(SCRIPT);
  projection.setScene(2);
  const scrolled = vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  const head = view.state.selection.head;
  jumpTo(view, projection, { element: 1, offset: 0, page: 1, row: 2 }, 1);
  expect(view.state.selection.head).toBe(head);
  expect(scrolled).not.toHaveBeenCalled();
});
