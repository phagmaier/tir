import type { Fragment, Node } from "prosemirror-model";
import type { EditorState, Selection } from "prosemirror-state";
import type { Clipping } from "../core/clipping.ts";
import { fromNode } from "./editor-model.ts";
import { SceneSelection } from "./scene-focus.ts";

export function textRange(node: Node) {
  const text = node.textContent;
  if (node.attrs.type !== "parenthetical") return { start: 0, end: text.length };
  const start = text.startsWith("(") ? 1 : 0;
  const end = text.endsWith(")") ? text.length - 1 : text.length;
  return { start, end };
}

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
  const within = !wholeScene && $from.depth === 1 && $to.depth === 1 && firstIndex === lastIndex;
  const firstText = textRange(first);
  const lastText = firstIndex === lastIndex ? firstText : textRange(last);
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
    firstCover: from <= firstText.start ? "whole" : from >= firstText.end ? "none" : "part",
    lastCover: wholeScene
      ? "whole"
      : to <= lastText.start && $to.depth === 1
        ? "none"
        : to >= lastText.end
          ? "whole"
          : "part",
  };
}

export const isCaret = (selection: Selection) =>
  selection.empty && !(selection instanceof SceneSelection);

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
  return node.type.create({ type: node.attrs.type, centred: node.attrs.centred }, content);
}

export function clippingOf(state: EditorState): Clipping | null {
  const r = selectedReach(state);
  if (!r) return null;
  if (r.within) {
    const text = r.first.type.create(
      { type: r.first.attrs.type },
      r.first.content.cut(r.from, r.to),
    );
    return { elements: [fromNode(text)], openStart: true, openEnd: true };
  }
  const pieces: Node[] = [];
  if (r.firstIndex === r.lastIndex) {
    pieces.push(r.first);
  } else {
    if (r.firstCover === "whole") pieces.push(r.first);
    if (r.firstCover === "part") pieces.push(endPart(r.first, r.first.content.cut(r.from)));
    for (let i = r.firstIndex + 1; i < r.lastIndex; i++) pieces.push(r.doc.child(i));
    if (r.lastCover === "whole") pieces.push(r.last);
    if (r.lastCover === "part") pieces.push(r.last.copy(r.last.content.cut(0, r.to)));
  }
  return {
    elements: pieces.map(fromNode),
    openStart: r.firstCover === "part",
    openEnd: r.lastCover === "part",
  };
}

export function remainders(r: Reach): { before: Node | null; after: Node | null } {
  const { first, last } = r;
  const before =
    r.firstCover === "part"
      ? first.copy(first.content.cut(0, r.from))
      : r.firstCover === "none"
        ? first
        : null;
  const after =
    r.lastCover === "part"
      ? endPart(last, last.content.cut(r.to))
      : r.lastCover === "none"
        ? last
        : null;
  return { before, after };
}
