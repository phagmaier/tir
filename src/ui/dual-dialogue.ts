import type { Node } from "prosemirror-model";
import type { Command, EditorState } from "prosemirror-state";
import { elementTypeOf } from "./editor-model.ts";
import { ownStep } from "./undo.ts";

const continuesSpeech = (node: Node) =>
  elementTypeOf(node) === "dialogue" || elementTypeOf(node) === "parenthetical";

const isCue = (node: Node) => elementTypeOf(node) === "character";

function cueOfSpeechHolding(doc: Node, index: number): number | undefined {
  for (let i = index; i >= 0; i--) {
    const node = doc.child(i);
    if (isCue(node)) return i;
    if (!continuesSpeech(node)) return undefined;
  }
  return undefined;
}

function cueOfSpeechBefore(doc: Node, cue: number): number | undefined {
  return cue > 0 ? cueOfSpeechHolding(doc, cue - 1) : undefined;
}

function cueDirectlyAfterSpeech(doc: Node, cue: number): number | undefined {
  let i = cue + 1;
  while (i < doc.childCount && continuesSpeech(doc.child(i))) i++;
  return i < doc.childCount && isCue(doc.child(i)) ? i : undefined;
}

function cueToMarkOrClear(doc: Node, cue: number): number | undefined {
  const isDual = (i: number | undefined) => i !== undefined && !!doc.child(i).attrs.dual;
  if (isDual(cue)) return cue;
  const after = cueDirectlyAfterSpeech(doc, cue);
  if (after !== undefined) {
    const wouldMakeThreeSideBySide = !isDual(after) && isDual(cueDirectlyAfterSpeech(doc, after));
    return wouldMakeThreeSideBySide ? undefined : after;
  }
  const before = cueOfSpeechBefore(doc, cue);
  return before === undefined || isDual(before) ? undefined : cue;
}

function noBreakKeepsFromSpeechBefore(doc: Node, cue: number): boolean {
  const before = cueOfSpeechBefore(doc, cue);
  if (before === undefined) return false;
  for (let i = before + 1; i <= cue; i++) if (doc.child(i).attrs.pageBreakBefore) return false;
  return true;
}

function markedPartnerBefore(doc: Node, cue: number): number | undefined {
  const marked = !!doc.child(cue).attrs.dual && noBreakKeepsFromSpeechBefore(doc, cue);
  return marked ? cueOfSpeechBefore(doc, cue) : undefined;
}

function pageSetsBesideSpeechBefore(doc: Node, cue: number): boolean {
  let marksBackToTheRunsFirst = 0;
  for (
    let partner = markedPartnerBefore(doc, cue);
    partner !== undefined;
    partner = markedPartnerBefore(doc, partner)
  ) {
    marksBackToTheRunsFirst++;
  }
  return marksBackToTheRunsFirst % 2 === 1;
}

export function breakWouldPartSpeechesSideBySide(doc: Node, index: number): boolean {
  const cue = cueOfSpeechHolding(doc, index);
  if (cue === undefined) return false;
  const right = cue === index ? cue : cueDirectlyAfterSpeech(doc, cue);
  return right !== undefined && pageSetsBesideSpeechBefore(doc, right);
}

function cueToMarkOrClearAtSelection({ doc, selection }: EditorState): number | undefined {
  const cue = cueOfSpeechHolding(doc, selection.$from.index(0));
  return cue === undefined ? undefined : cueToMarkOrClear(doc, cue);
}

function startOfElement(doc: Node, index: number): number {
  let pos = 0;
  for (let i = 0; i < index; i++) pos += doc.child(i).nodeSize;
  return pos;
}

export const toggleDual: Command = (state, dispatch) => {
  const { doc } = state;
  const target = cueToMarkOrClearAtSelection(state);
  if (target === undefined) return false;
  const node = doc.child(target);
  if (!node.attrs.dual && !noBreakKeepsFromSpeechBefore(doc, target)) return false;
  if (dispatch) {
    const attrs = { ...node.attrs, dual: !node.attrs.dual };
    dispatch(ownStep(state.tr.setNodeMarkup(startOfElement(doc, target), undefined, attrs)));
  }
  return true;
};

export function inDual(state: EditorState): boolean {
  const target = cueToMarkOrClearAtSelection(state);
  return target !== undefined && !!state.doc.child(target).attrs.dual;
}
