import type { Fragment, Node } from "prosemirror-model";
import { type EditorState, Plugin, Selection } from "prosemirror-state";
import type { Clipping } from "../core/clipping.ts";
import { elementTypeOf, fromNode, textRange } from "./editor-model.ts";
import { SceneSelection } from "./scene-focus.ts";

export function isBlank(node: Node): boolean {
  const { start, end } = textRange(node);
  return start === end;
}

type Cover = "whole" | "part" | "none";

export interface Reach {
  readonly doc: Node;
  readonly firstIndex: number;
  readonly lastIndex: number;
  readonly start: number;
  readonly end: number;
  readonly first: Node;
  readonly last: Node;
  readonly from: number;
  readonly to: number;
  readonly within: boolean;
  readonly firstCover: Cover;
  readonly lastCover: Cover;
}

interface TextRange {
  readonly start: number;
  readonly end: number;
}

function coverFrom(from: number, { start, end }: TextRange): Cover {
  if (from <= start) return "whole";
  if (from >= end) return "none";
  return "part";
}

function coverTo(to: number, { start, end }: TextRange): Cover {
  if (to <= start) return "none";
  if (to >= end) return "whole";
  return "part";
}

export function reach(selection: Selection): Reach | null {
  const { $from, $to } = selection;
  const { doc } = $from;
  const firstIndex = $from.index(0);
  const lastIndex = $to.depth === 0 ? $to.index(0) - 1 : $to.index(0);
  if (lastIndex < firstIndex) return null;
  const first = doc.child(firstIndex);
  const last = doc.child(lastIndex);
  const from = $from.depth === 0 ? 0 : $from.parentOffset;
  const to = $to.depth === 0 ? last.content.size : $to.parentOffset;
  const wholeScene = selection instanceof SceneSelection;
  const endsInText = !wholeScene && $to.depth === 1;
  const within = endsInText && $from.depth === 1 && firstIndex === lastIndex;
  const firstText = textRange(first);
  let lastCover: Cover = "whole";
  if (endsInText) {
    const lastText = firstIndex === lastIndex ? firstText : textRange(last);
    lastCover = coverTo(to, lastText);
  }
  return {
    doc,
    firstIndex,
    lastIndex,
    start: $from.depth === 0 ? $from.pos : $from.before(1),
    end: $to.depth === 0 ? $to.pos : $to.after(1),
    first,
    last,
    from,
    to,
    within,
    firstCover: coverFrom(from, firstText),
    lastCover,
  };
}

export const isCaret = (selection: Selection) =>
  selection.empty && !(selection instanceof SceneSelection);

const isCaretBetweenElements = (selection: Selection) =>
  selection.empty && selection.$head.depth === 0;

export const caretInText = new Plugin({
  appendTransaction(_transactions, _before, state) {
    const { selection } = state;
    if (!isCaretBetweenElements(selection)) return null;
    return state.tr.setSelection(Selection.near(selection.$head, -1));
  },
});

export function selectedReach({ selection }: EditorState): Reach | null {
  if (isCaret(selection)) return null;
  const r = reach(selection);
  if (!r) return null;
  return r.firstCover === "none" && r.lastCover === "none" && r.lastIndex === r.firstIndex + 1
    ? null
    : r;
}

export function across(state: EditorState): Reach | null {
  if (state.selection.empty) return null;
  const r = selectedReach(state);
  return r && !r.within ? r : null;
}

export function endPart(node: Node, content: Fragment): Node {
  return node.type.create({ type: elementTypeOf(node), centred: node.attrs.centred }, content);
}

function coveredPiece(r: Reach, index: number): Node | null {
  const node = r.doc.child(index);
  const startCover = index === r.firstIndex ? r.firstCover : "whole";
  const endCover = index === r.lastIndex ? r.lastCover : "whole";
  if (startCover === "none" || endCover === "none") return null;
  const content = node.content.cut(
    startCover === "part" ? r.from : 0,
    endCover === "part" ? r.to : node.content.size,
  );
  return startCover === "part" ? endPart(node, content) : node.copy(content);
}

export function clippingOf(state: EditorState): Clipping | null {
  const r = selectedReach(state);
  if (!r) return null;
  if (r.within) {
    const text = r.first.type.create(
      { type: elementTypeOf(r.first) },
      r.first.content.cut(r.from, r.to),
    );
    return { elements: [fromNode(text)], openStart: true, openEnd: true };
  }
  const pieces: Node[] = [];
  for (let i = r.firstIndex; i <= r.lastIndex; i++) {
    const piece = coveredPiece(r, i);
    if (piece) pieces.push(piece);
  }
  if (pieces.length === 0) return null;
  return {
    elements: pieces.map(fromNode),
    openStart: r.firstCover === "part",
    openEnd: r.lastCover === "part",
  };
}

function beforeSelection({ first, firstCover, from }: Reach): Node | null {
  if (firstCover === "whole") return null;
  if (firstCover === "none") return first;
  return first.copy(first.content.cut(0, from));
}

function afterSelection({ last, lastCover, to }: Reach): Node | null {
  if (lastCover === "whole") return null;
  if (lastCover === "none") return last;
  return endPart(last, last.content.cut(to));
}

export function remainders(r: Reach): { before: Node | null; after: Node | null } {
  return { before: beforeSelection(r), after: afterSelection(r) };
}
