// @vitest-environment happy-dom

import type { EditorView } from "prosemirror-view";
import { afterEach, expect, test } from "vitest";
import { action, cue } from "../core/fixtures/scripts.ts";
import { type Editor, mountEditor } from "./editor.ts";
import { belowTheLastElement, betweenElementsBefore, show } from "./editor-harness.ts";

let mounted: Editor | undefined;

afterEach(() => {
  mounted?.view.destroy();
  mounted = undefined;
  document.body.replaceChildren();
});

function typeAsWebKitGtkAims(editor: Editor, text: string, aimedAt: () => number): void {
  const { view } = editor;
  for (const data of text) {
    const { node, offset } = view.domAtPos(aimedAt());
    const event = Object.assign(new Event("beforeinput", { bubbles: true, cancelable: true }), {
      inputType: "insertText",
      data,
      isComposing: false,
      getTargetRanges: () => [
        { startContainer: node, startOffset: offset, endContainer: node, endOffset: offset },
      ],
    });
    view.dom.dispatchEvent(event);
    if (!event.defaultPrevented) throw new Error(`WebKit would have typed ${data} itself`);
  }
}

const caretInsideOr = (view: EditorView, aimAtGap: (gap: number) => number) => () => {
  const { $head } = view.state.selection;
  return $head.depth === 0 ? aimAtGap($head.pos) : $head.pos;
};

test("a word typed between two elements, which WebKitGTK aims at the element below, continues the element above", () => {
  mounted = mountEditor(document.body, [action("The bell rings."), cue("MARA")]);
  const { view } = mounted;
  view.dispatch(view.state.tr.setSelection(betweenElementsBefore(view.state.doc, 1)));
  const startOfTheElementBelow = (gap: number) => gap + 1;
  typeAsWebKitGtkAims(mounted, "Gust", caretInsideOr(view, startOfTheElementBelow));
  expect(show(view.state)).toEqual([action("The bell rings.Gust|"), cue("MARA")]);
});

test("a word typed below the last element, which WebKitGTK aims at its end, continues it", () => {
  mounted = mountEditor(document.body, [action("The bell rings."), cue("MARA")]);
  const { view } = mounted;
  view.dispatch(view.state.tr.setSelection(belowTheLastElement(view.state.doc)));
  const endOfTheElementAbove = (gap: number) => gap - 1;
  typeAsWebKitGtkAims(mounted, "Gust", caretInsideOr(view, endOfTheElementAbove));
  expect(show(view.state)).toEqual([action("The bell rings."), cue("MARAGust|")]);
});
