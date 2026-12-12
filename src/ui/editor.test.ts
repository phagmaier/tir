// @vitest-environment happy-dom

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

const atTheCaret = (editor: Editor) => () => editor.view.state.selection.head;

test("a word typed where a double-click leaves the caret between two elements continues the element above", () => {
  mounted = mountEditor(document.body, [action("The bell rings."), cue("MARA")]);
  const { view } = mounted;
  view.dispatch(view.state.tr.setSelection(betweenElementsBefore(view.state.doc, 1)));
  typeAsWebKitGtkAims(mounted, "Gust", atTheCaret(mounted));
  expect(show(view.state)).toEqual([action("The bell rings.Gust|"), cue("MARA")]);
});

test("a word typed where a double-click leaves the caret below the last element continues it", () => {
  mounted = mountEditor(document.body, [action("The bell rings."), cue("MARA")]);
  const { view } = mounted;
  view.dispatch(view.state.tr.setSelection(belowTheLastElement(view.state.doc)));
  typeAsWebKitGtkAims(mounted, "Gust", atTheCaret(mounted));
  expect(show(view.state)).toEqual([action("The bell rings."), cue("MARAGust|")]);
});

test("the script tells assistive technology that F6 and Shift+F6 leave it for the bars", () => {
  mounted = mountEditor(document.body, [action("The bell rings.")]);
  expect(mounted.view.dom.getAttribute("aria-keyshortcuts")).toBe("F6 Shift+F6");
});
