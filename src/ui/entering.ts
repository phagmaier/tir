import type { Node } from "prosemirror-model";
import { type EditorState, Plugin, PluginKey, type Transaction } from "prosemirror-state";
import type { Mapping } from "prosemirror-transform";
import type { EditorView } from "prosemirror-view";
import type { Entering } from "../core/formatting-check.ts";
import { elementTypeOf } from "./editor-model.ts";
import { navigationMapping } from "./move-scene.ts";

interface Entry extends Entering {
  readonly start: number;
}

const key = new PluginKey<Entry | null>("entering");

const STOP = "stop";

const isSpokenUnderACue = (node: Node) => {
  const type = elementTypeOf(node);
  return type === "parenthetical" || type === "dialogue";
};

function cueOrHeadingAtTheCaret({ doc, selection }: EditorState): Entry | null {
  const { $head } = selection;
  if ($head.depth === 0) return null;
  let element = $head.index(0);
  let start = $head.before(1);
  let node = doc.child(element);
  if (elementTypeOf(node) === "sceneHeading") return { element, start, caretInIt: true };
  while (isSpokenUnderACue(node) && element > 0) {
    element--;
    node = doc.child(element);
    start -= node.nodeSize;
  }
  return elementTypeOf(node) === "character"
    ? { element, start, caretInIt: element === $head.index(0) }
    : null;
}

function writtenAtTheCaret(tr: Transaction, back: Mapping, { selection }: EditorState): boolean {
  if (tr.getMeta("uiEvent") === "replace") return false;
  const { $head } = selection;
  const now = $head.node(1);
  const was = tr.before.nodeAt(back.map($head.before(1)));
  if (was === now) return false;
  return (
    !was ||
    tr.before.content.size !== tr.doc.content.size ||
    elementTypeOf(was) !== elementTypeOf(now) ||
    was.textContent !== now.textContent
  );
}

const sameEntry = (a: Entry | null, b: Entry) =>
  a?.element === b.element && a.start === b.start && a.caretInIt === b.caretInIt;

export const entering = new Plugin<Entry | null>({
  key,
  state: {
    init: () => null,
    apply(tr, was, _before, state) {
      if (tr.getMeta(key) === STOP) return null;
      if (!tr.docChanged && !tr.selectionSet) return was;
      const entry = cueOrHeadingAtTheCaret(state);
      if (!entry) return null;
      const back = tr.docChanged ? navigationMapping(tr).invert() : null;
      const stillIn = was !== null && (back ? back.map(entry.start) : entry.start) === was.start;
      if (!stillIn && !(back && writtenAtTheCaret(tr, back, state))) return null;
      return sameEntry(was, entry) ? was : entry;
    },
  },
});

export const enteringIn = (state: EditorState): Entering | null => key.getState(state) ?? null;

export function stopEntering(view: EditorView): void {
  if (key.getState(view.state)) view.dispatch(view.state.tr.setMeta(key, STOP));
}
