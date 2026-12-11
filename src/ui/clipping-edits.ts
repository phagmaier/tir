import type { Node } from "prosemirror-model";
import {
  type Command,
  type EditorState,
  Selection,
  TextSelection,
  type Transaction,
} from "prosemirror-state";
import { type Clipping, isText } from "../core/clipping.ts";
import { caretOffsetInNew, elementTypeOf, newElement, toNode } from "./editor-model.ts";
import { type SceneRange, sceneRange } from "./scene-focus.ts";
import {
  across,
  endPart,
  isBlank,
  type Reach,
  reach,
  remainders,
  selectedReach,
  textRange,
} from "./selection-reach.ts";
import { ownStep } from "./undo.ts";

interface Placed {
  readonly nodes: Node[];
  readonly caret: { index: number; offset: number };
}

function afterPiece(nodes: Node[], index: number): Placed {
  return { nodes, caret: { index, offset: (nodes[index] as Node).content.size } };
}

function assemble(
  nodes: Node[],
  { openStart, openEnd }: Clipping,
  before: Node | null,
  after: Node | null,
): Placed {
  if (before) {
    if (openStart) nodes[0] = before.copy(before.content.append((nodes[0] as Node).content));
    else nodes.unshift(before);
  }
  const last = nodes.length - 1;
  const placed = afterPiece(nodes, last);
  if (after) {
    if (openEnd) {
      const piece = nodes[last] as Node;
      nodes[last] = piece.copy(piece.content.append(after.content));
    } else nodes.push(after);
  }
  return placed;
}

function placeElements(r: Reach, clipping: Clipping): Placed {
  const pieces = clipping.elements.map(toNode);
  if (!r.within) {
    const { before, after } = remainders(r);
    return assemble(pieces, clipping, before, after);
  }
  const element = r.first;
  const head = element.content.cut(0, r.from);
  const tail = element.content.cut(r.to);
  const rest = element.copy(head.append(tail));
  if (isBlank(rest)) return afterPiece(pieces, pieces.length - 1);
  if (!clipping.openStart && !clipping.openEnd) {
    const { start, end } = textRange(element);
    if (r.from <= start) return assemble(pieces, clipping, null, rest);
    if (r.to >= end) return assemble(pieces, clipping, rest, null);
  }
  const before = clipping.openStart || head.size > 0 ? element.copy(head) : null;
  return assemble(pieces, clipping, before, tail.size > 0 ? endPart(element, tail) : null);
}

interface Replacement {
  readonly from: number;
  readonly to: number;
  readonly nodes: readonly Node[];
}

function changedRange(r: Reach, nodes: readonly Node[]): Replacement {
  let from = r.start;
  let to = r.end;
  const shared = Math.min(nodes.length, r.lastIndex - r.firstIndex + 1);
  let same = 0;
  while (same < shared) {
    const node = r.doc.child(r.firstIndex + same);
    if (!(nodes[same] as Node).eq(node)) break;
    from += node.nodeSize;
    same++;
  }
  let kept = 0;
  while (kept < shared - same) {
    const node = r.doc.child(r.lastIndex - kept);
    if (!(nodes[nodes.length - 1 - kept] as Node).eq(node)) break;
    to -= node.nodeSize;
    kept++;
  }
  return { from, to, nodes: same || kept ? nodes.slice(same, nodes.length - kept) : nodes };
}

function replaceElements(tr: Transaction, { from, to, nodes }: Replacement) {
  tr.replaceWith(from, to, nodes);
}

function insertClipping(tr: Transaction, clipping: Clipping): boolean {
  const [only] = clipping.elements;
  const r = reach(tr.selection);
  if (!only || !r) return false;
  if (isText(clipping)) {
    const { from, to } = tr.selection;
    const start = tr.steps.length;
    tr.replaceWith(from, to, toNode(only).content);
    const after = tr.mapping.maps[start]?.map(to, 1) ?? to;
    tr.setSelection(Selection.near(tr.doc.resolve(after), -1));
  } else {
    const { nodes, caret } = placeElements(r, clipping);
    replaceElements(tr, changedRange(r, nodes));
    let pos = r.start + 1 + caret.offset;
    for (let i = 0; i < caret.index; i++) pos += (nodes[i] as Node).nodeSize;
    tr.setSelection(TextSelection.create(tr.doc, pos));
  }
  return true;
}

export function dispatchPaste(
  tr: Transaction,
  clipping: Clipping,
  dispatch: (tr: Transaction) => void,
) {
  if (!insertClipping(tr, clipping)) return false;
  dispatch(ownStep(tr.scrollIntoView().setMeta("uiEvent", "paste")));
  return true;
}

export function paste(clipping: Clipping): Command {
  return (state, dispatch) => {
    if (!dispatch) return clipping.elements.length > 0 && reach(state.selection) !== null;
    return dispatchPaste(state.tr, clipping, dispatch);
  };
}

interface Removal extends Replacement {
  readonly caret: number;
  readonly keepLeft: boolean;
}

function removal(r: Reach): Removal {
  const { before, after } = remainders(r);
  let nodes = [before, after].filter((node): node is Node => node !== null);
  let caret =
    before && after && r.firstCover === "none" && r.lastCover === "part"
      ? r.start + before.nodeSize + 1
      : before
        ? r.start + before.nodeSize - 1
        : r.start + 1;
  if (before && after && r.firstCover === "part" && r.lastCover === "part") {
    nodes = [before.copy(before.content.append(after.content))];
  } else if (nodes.length === 0 && r.start === 0 && r.end === r.doc.content.size) {
    const empty = newElement(elementTypeOf(r.first));
    nodes = [empty];
    caret += caretOffsetInNew(empty);
  }
  return {
    ...changedRange(r, nodes),
    caret: nodes.length === 0 ? r.start : caret,
    keepLeft: before !== null,
  };
}

function removeAcross(tr: Transaction, r: Reach) {
  const change = removal(r);
  replaceElements(tr, change);
  tr.setSelection(Selection.near(tr.doc.resolve(change.caret), 1));
}

function removeClipping(tr: Transaction, r: Reach): void {
  if (r.within) tr.delete(r.start + 1 + r.from, r.start + 1 + r.to);
  else removeAcross(tr, r);
}

export const cut: Command = (state, dispatch) => {
  const r = selectedReach(state);
  if (!r) return false;
  if (!dispatch) return true;
  const tr = state.tr;
  removeClipping(tr, r);
  dispatch(ownStep(tr.scrollIntoView().setMeta("uiEvent", "cut")));
  return true;
};

function deleteBesideTyping(tr: Transaction, change: Removal, range: SceneRange) {
  const { from, to, nodes, keepLeft } = change;
  if (nodes.length === 0 && from < to) {
    const left = from > range.from && (keepLeft || to === range.to);
    if (left || to < range.to) {
      const edge = left ? from - 1 : to;
      tr.replace(left ? edge : from, left ? to : edge + 1, tr.doc.slice(edge, edge + 1));
      return;
    }
  }
  replaceElements(tr, change);
}

export const deleteAcross: Command = (state, dispatch) => {
  const r = across(state);
  if (!r) return false;
  if (dispatch) {
    const tr = state.tr;
    const change = removal(r);
    deleteBesideTyping(tr, change, sceneRange(state) ?? { from: 0, to: state.doc.content.size });
    tr.setSelection(Selection.near(tr.doc.resolve(change.caret), 1));
    dispatch(tr.scrollIntoView());
  }
  return true;
};

export function clearAcross(state: EditorState): Transaction | null {
  const r = across(state);
  if (!r) return null;
  const tr = state.tr;
  if (r.firstCover === "part" || r.lastCover === "part") {
    removeAcross(tr, r);
  } else {
    const { before, after } = remainders(r);
    const covered =
      r.firstCover === "whole" || r.firstIndex === r.lastIndex
        ? r.first
        : r.doc.child(r.firstIndex + 1);
    const typed = newElement(elementTypeOf(covered));
    const nodes = [before, typed, after].filter((node): node is Node => node !== null);
    replaceElements(tr, changedRange(r, nodes));
    const caret = r.start + (before?.nodeSize ?? 0) + 1 + caretOffsetInNew(typed);
    tr.setSelection(TextSelection.create(tr.doc, caret));
  }
  return tr;
}

export function dropAt(
  state: EditorState,
  pos: number,
  clipping: Clipping,
  source?: Selection,
): Transaction | null {
  const tr = state.tr;
  if (source) {
    const r = reach(source);
    if (!r) return null;
    const from = !r.within && r.firstCover === "whole" ? r.start : source.from;
    const to = !r.within && r.lastCover === "whole" ? r.end : source.to;
    if (pos >= from && pos <= to) return null;
    removeClipping(tr, r);
    if (pos > to) pos += tr.doc.content.size - state.doc.content.size;
  }
  const before = tr.doc;
  tr.setSelection(Selection.near(before.resolve(pos)));
  if (!insertClipping(tr, clipping) || tr.doc.eq(before) || (source && tr.doc.eq(state.doc))) {
    return null;
  }
  return ownStep(tr.scrollIntoView().setMeta("uiEvent", "drop"));
}
