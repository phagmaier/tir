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

const isMarked = (doc: Node, cue: number) => !!doc.child(cue).attrs.dual;

function cueOfUnbrokenSpeechBefore(doc: Node, cue: number): number | undefined {
  const before = cueOfSpeechBefore(doc, cue);
  if (before === undefined) return undefined;
  for (let i = before + 1; i <= cue; i++) if (doc.child(i).attrs.pageBreakBefore) return undefined;
  return before;
}

function markedPartnerBefore(doc: Node, cue: number): number | undefined {
  return isMarked(doc, cue) ? cueOfUnbrokenSpeechBefore(doc, cue) : undefined;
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

function markingPairsWithSpeechBefore(doc: Node, unmarked: number): boolean {
  const before = cueOfUnbrokenSpeechBefore(doc, unmarked);
  const after = cueDirectlyAfterSpeech(doc, unmarked);
  const besideTheNextAlready = after !== undefined && markedPartnerBefore(doc, after) !== undefined;
  return before !== undefined && !pageSetsBesideSpeechBefore(doc, before) && !besideTheNextAlready;
}

function cueToMarkOrClear(doc: Node, cue: number): number | undefined {
  if (isMarked(doc, cue)) return cue;
  const after = cueDirectlyAfterSpeech(doc, cue);
  if (after !== undefined && (isMarked(doc, after) || markingPairsWithSpeechBefore(doc, after))) {
    return after;
  }
  return markingPairsWithSpeechBefore(doc, cue) ? cue : undefined;
}

function cueToMarkOrClearAtSelection({ doc, selection }: EditorState): number | undefined {
  const index = selection.$from.index(0);
  const pastTheLastElement = index === doc.childCount;
  const cue = pastTheLastElement ? undefined : cueOfSpeechHolding(doc, index);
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
  if (dispatch) {
    const attrs = { ...node.attrs, dual: !node.attrs.dual };
    dispatch(ownStep(state.tr.setNodeMarkup(startOfElement(doc, target), undefined, attrs)));
  }
  return true;
};

export function inDual(state: EditorState): boolean {
  const target = cueToMarkOrClearAtSelection(state);
  return target !== undefined && isMarked(state.doc, target);
}
