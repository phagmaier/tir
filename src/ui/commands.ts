import { keydownHandler } from "prosemirror-keymap";
import type { MarkType, Node, ResolvedPos } from "prosemirror-model";
import {
  type Command,
  type EditorState,
  Plugin,
  TextSelection,
  type Transaction,
} from "prosemirror-state";
import { NEXT_ON_RETURN, NEXT_ON_TAB, NEXT_ON_TAB_AFTER_TEXT } from "../core/format.ts";
import type { ElementType } from "../core/model.ts";
import { popupOf } from "./autocomplete.ts";
import { breakWouldPartSpeechesSideBySide } from "./dual-dialogue.ts";
import { elementTypeOf, newElement, schema, startElement } from "./editor-model.ts";
import { isAHeldEnter } from "./key-records.ts";
import { newStep, ownStep } from "./undo.ts";

const isParenthetical = (node: Node) => elementTypeOf(node) === "parenthetical";

const FORMAT_EDIT = "formatEdit";

export const asFormatEdit =
  (command: Command): Command =>
  (state, dispatch, view) =>
    command(state, dispatch && ((tr) => dispatch(tr.setMeta(FORMAT_EDIT, true))), view);

export const isFormatEdit = (tr: Transaction): boolean => tr.getMeta(FORMAT_EDIT) === true;

function holdsNothingTyped(node: Node): boolean {
  const text = node.textContent;
  return text === "" || (isParenthetical(node) && text === "()");
}

export function caretInEmptyElement({ selection }: EditorState): boolean {
  return (
    selection instanceof TextSelection &&
    selection.empty &&
    holdsNothingTyped(selection.$from.parent)
  );
}

function endsTypedText(node: Node, offset: number): boolean {
  const text = node.textContent;
  if (offset === text.length) return true;
  return isParenthetical(node) && offset === text.length - 1 && text.endsWith(")");
}

function startsOfTouchedElements(state: EditorState): number[] {
  const { from, to } = state.selection;
  const starts: number[] = [];
  state.doc.nodesBetween(from, to, (_node, pos) => {
    starts.push(pos);
    return false;
  });
  return starts;
}

type InsertText = (tr: Transaction, pos: number, text: string) => void;

const insertText: InsertText = (tr, pos, text) => {
  tr.insert(pos, schema.text(text));
};

const insertTextAfterTextSelectionEndsThere: InsertText = (tr, pos, text) => {
  const { anchor, head } = tr.selection;
  const earlierSteps = tr.steps.length;
  insertText(tr, pos, text);
  const insertion = tr.mapping.slice(earlierSteps);
  const before = (end: number) => insertion.map(end, -1);
  tr.setSelection(TextSelection.create(tr.doc, before(anchor), before(head)));
};

function retype(tr: Transaction, pos: number, type: ElementType, close: InsertText): void {
  const node = tr.doc.nodeAt(pos) as Node;
  const was = elementTypeOf(node);
  if (was === type) return;
  const onlyACueKeepsDual = type === "character" && node.attrs.dual;
  tr.setNodeMarkup(pos, undefined, { ...node.attrs, type, dual: onlyACueKeepsDual });
  const text = node.textContent;
  const start = pos + 1;
  const end = start + node.content.size;
  if (type === "parenthetical") {
    if (!text.endsWith(")")) close(tr, end, ")");
    if (!text.startsWith("(")) insertText(tr, start, "(");
  } else if (was === "parenthetical") {
    if (text.endsWith(")")) tr.delete(end - 1, end);
    if (text.startsWith("(")) tr.delete(start, start + 1);
  }
}

export function setElementType(type: ElementType): Command {
  return (state, dispatch) => {
    if (!dispatch) return true;
    const tr = state.tr;
    const { selection } = state;
    const close =
      selection instanceof TextSelection ? insertTextAfterTextSelectionEndsThere : insertText;
    const lastFirst = startsOfTouchedElements(state).reverse();
    for (const pos of lastFirst) retype(tr, pos, type, close);
    if (tr.docChanged) dispatch(ownStep(tr.scrollIntoView()));
    return true;
  };
}

function splitOffEmptyElementAbove(tr: Transaction, $start: ResolvedPos): void {
  const node = $start.parent;
  const empty = newElement(elementTypeOf(node));
  tr.setNodeMarkup($start.before(), undefined, empty.attrs);
  tr.insert($start.pos, empty.content);
  tr.split($start.pos + empty.content.size, 1, [{ type: schema.nodes.element, attrs: node.attrs }]);
}

function splitInTwoOfItsType(tr: Transaction, $inside: ResolvedPos): void {
  const { type, centred } = $inside.parent.attrs;
  tr.split($inside.pos, 1, [{ type: schema.nodes.element, attrs: { type, centred } }]);
}

export const enter: Command = (state, dispatch) => {
  if (!(state.selection instanceof TextSelection)) return false;
  if (!dispatch || caretInEmptyElement(state)) return true;
  const tr = state.tr;
  if (!state.selection.empty) tr.deleteSelection();
  const { $from } = tr.selection;
  const node = $from.parent;
  const type = elementTypeOf(node);
  if (endsTypedText(node, $from.parentOffset)) {
    startElement(tr, $from.after(), NEXT_ON_RETURN[type]);
  } else if ($from.parentOffset > 0) {
    splitInTwoOfItsType(tr, $from);
  } else {
    splitOffEmptyElementAbove(tr, $from);
  }
  dispatch(newStep(tr.scrollIntoView()));
  return true;
};

const atTheStartOfAnElement = keydownHandler({
  Enter: ({ selection }) =>
    selection instanceof TextSelection && selection.empty && selection.$from.parentOffset === 0,
});

export const heldEnterAddsNoMore = new Plugin({
  props: {
    handleKeyDown: (view, event) => isAHeldEnter(event) && atTheStartOfAnElement(view, event),
  },
});

export const tab: Command = (state, dispatch) => {
  const { selection } = state;
  if (!(selection instanceof TextSelection) || !selection.empty) return true;
  const { $from } = selection;
  const node = $from.parent;
  if (holdsNothingTyped(node)) {
    const next = NEXT_ON_TAB[elementTypeOf(node)];
    if (next) setElementType(next)(state, dispatch);
  } else if (endsTypedText(node, $from.parentOffset)) {
    const next = NEXT_ON_TAB_AFTER_TEXT[elementTypeOf(node)];
    if (next && dispatch)
      dispatch(newStep(startElement(state.tr, $from.after(), next).scrollIntoView()));
  }
  return true;
};

export const tabWhileSuggesting: Command = (state, dispatch, view) =>
  popupOf(state) ? tab(state, dispatch, view) : true;

function caretInParenthetical(state: EditorState): ResolvedPos | null {
  const { selection } = state;
  if (!(selection instanceof TextSelection) || !selection.empty) return null;
  return isParenthetical(selection.$from.parent) ? selection.$from : null;
}

export const stepOverClosingParenthesis: Command = (state, dispatch) => {
  const $caret = caretInParenthetical(state);
  if ($caret?.parent.textContent.slice($caret.parentOffset) !== ")") return false;
  dispatch?.(state.tr.setSelection(TextSelection.create(state.doc, $caret.pos + 1)));
  return true;
};

export const addNoSecondOpeningParenthesis: Command = (state) => {
  const $caret = caretInParenthetical(state);
  return !!$caret && $caret.parentOffset === 1 && $caret.parent.textContent.startsWith("(");
};

export const removeEmptyParenthetical: Command = (state, dispatch) => {
  const $caret = caretInParenthetical(state);
  if (!$caret || !holdsNothingTyped($caret.parent)) return false;
  if (dispatch) {
    const before = $caret.before();
    const tr = state.tr;
    let caret: number;
    if (state.doc.childCount === 1) {
      tr.replaceWith(before, $caret.after(), newElement("action"));
      caret = before + 1;
    } else {
      tr.delete(before, $caret.after());
      caret = $caret.index(0) > 0 ? before - 1 : before + 1;
    }
    dispatch(tr.setSelection(TextSelection.create(tr.doc, caret)).scrollIntoView());
  }
  return true;
};

export const toggleCentred: Command = (state, dispatch) => {
  if (dispatch) {
    const starts = startsOfTouchedElements(state);
    const nodes = starts.map((pos) => state.doc.nodeAt(pos) as Node);
    const centred = nodes.some((node) => !node.attrs.centred);
    const tr = state.tr;
    starts.forEach((pos, i) => {
      tr.setNodeMarkup(pos, undefined, { ...nodes[i]?.attrs, centred });
    });
    dispatch(ownStep(tr));
  }
  return true;
};

export const togglePageBreak: Command = (state, dispatch) => {
  const { $from } = state.selection;
  if ($from.depth === 0) return false;
  const node = $from.node(1);
  if (!node.attrs.pageBreakBefore && breakWouldPartSpeechesSideBySide(state.doc, $from.index(0)))
    return false;
  if (dispatch) {
    const attrs = { ...node.attrs, pageBreakBefore: !node.attrs.pageBreakBefore };
    dispatch(ownStep(state.tr.setNodeMarkup($from.before(1), undefined, attrs).scrollIntoView()));
  }
  return true;
};

export const hasMark =
  (type: MarkType) =>
  (state: EditorState): boolean => {
    const { from, to, empty, $from } = state.selection;
    if (empty) return !!type.isInSet(state.storedMarks ?? $from.marks());
    return state.doc.rangeHasMark(from, to, type);
  };

export function allCentred(state: EditorState): boolean {
  const { from, to } = state.selection;
  let all = true;
  state.doc.nodesBetween(from, to, (node) => {
    all &&= !!node.attrs.centred;
    return false;
  });
  return all;
}

export function hasPageBreak(state: EditorState): boolean {
  const { $from } = state.selection;
  return $from.depth > 0 && !!$from.node(1).attrs.pageBreakBefore;
}
