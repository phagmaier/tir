import type { Node } from "prosemirror-model";
import { type Command, type EditorState, Plugin, type Transaction } from "prosemirror-state";
import { displayedText } from "../core/format.ts";
import type { Annotation, ElementType } from "../core/model.ts";
import { OMITTED } from "../core/quotation.ts";
import { annotationsIn, listingAnnotations } from "./annotation-list.ts";
import { anchorIdOf, anchorsIn, annotationsOf, elementTypeOf, schema } from "./editor-model.ts";
import { ownStep } from "./undo.ts";

interface Range {
  readonly from: number;
  readonly to: number;
}

const words = new Intl.Segmenter(undefined, { granularity: "word" });

export function wordAround(text: string, offset: number): readonly [number, number] | null {
  if (!text) return null;
  const segments = [...words.segment(text)];
  const holds = (at: number) =>
    segments.find(
      ({ index, segment, isWordLike }) => isWordLike && index <= at && at < index + segment.length,
    );
  const word =
    holds(offset) ??
    holds(offset - 1) ??
    segments.find(({ index, isWordLike }) => isWordLike && index >= offset) ??
    segments.findLast(({ index, isWordLike }) => isWordLike && index < offset);
  return word ? [word.index, word.index + word.segment.length] : [0, text.length];
}

function selectedText({ doc, selection }: EditorState): Range[] {
  const ranges: Range[] = [];
  if (selection.empty) return ranges;
  doc.nodesBetween(selection.from, selection.to, (node, pos) => {
    if (!node.isTextblock) return true;
    const from = Math.max(selection.from, pos + 1);
    const to = Math.min(selection.to, pos + 1 + node.content.size);
    if (from < to) ranges.push({ from, to });
    return false;
  });
  return ranges;
}

function wordAtTheCaret({ selection }: EditorState): Range[] {
  const { $head } = selection;
  if (!$head.parent.isTextblock) return [];
  const word = wordAround($head.parent.textContent, $head.parentOffset);
  if (!word) return [];
  const start = $head.start();
  return [{ from: start + word[0], to: start + word[1] }];
}

export function bookmarkedRanges(state: EditorState): Range[] {
  const selected = selectedText(state);
  return selected.length > 0 ? selected : wordAtTheCaret(state);
}

function anchor(tr: Transaction, id: string, ranges: readonly Range[]): void {
  const mark = schema.marks.anchor.create({ id });
  for (const { from, to } of ranges) tr.addMark(from, to, mark);
}

const addAnnotation =
  (annotation: Annotation): Command =>
  (state, dispatch) => {
    const ranges = annotation.kind === "note" ? selectedText(state) : bookmarkedRanges(state);
    if (ranges.length === 0) return false;
    if (dispatch) {
      const tr = state.tr;
      anchor(tr, annotation.id, ranges);
      dispatch(ownStep(listingAnnotations(tr, [...annotationsIn(state.doc), annotation])));
    }
    return true;
  };

export const addBookmark = (id: string): Command => addAnnotation({ id, kind: "bookmark" });

export const addNote = (id: string, text: string): Command =>
  addAnnotation({ id, kind: "note", text });

export function noteAtCaret({ doc, selection }: EditorState): Annotation | undefined {
  const { $head, empty } = selection;
  if (!empty || !$head.parent.isTextblock) return;
  const list = annotationsIn(doc);
  if (!list.length) return;
  const at = $head.parentOffset;
  let previous: Annotation | undefined;
  for (const [from, to, id] of anchorsIn($head.parent)) {
    if (from > at || to < at) continue;
    const note = list.find((entry) => entry.id === id && entry.kind === "note");
    if (!note) continue;
    if (at < to) return note;
    previous = note;
  }
  return previous;
}

export const editNote =
  (id: string, text: string): Command =>
  (state, dispatch) => {
    const list = annotationsIn(state.doc);
    const note = list.find((entry) => entry.id === id && entry.kind === "note");
    if (!note) return false;
    if (dispatch && text !== note.text) {
      const next = list.map((entry) => (entry === note ? { ...note, text } : entry));
      dispatch(ownStep(listingAnnotations(state.tr, next)));
    }
    return true;
  };

export const attachNote =
  (id: string): Command =>
  (state, dispatch) => {
    const list = annotationsIn(state.doc);
    const note = list.find((entry) => entry.id === id && entry.kind === "note");
    if (note?.detached === undefined) return false;
    const ranges = selectedText(state);
    if (!ranges.length) return false;
    if (dispatch) {
      const tr = state.tr;
      anchor(tr, id, ranges);
      const { detached, ...attached } = note;
      dispatch(
        ownStep(
          listingAnnotations(
            tr,
            list.map((entry) => (entry === note ? attached : entry)),
          ),
        ),
      );
    }
    return true;
  };

export const removeAnnotation =
  (id: string): Command =>
  (state, dispatch) => {
    const list = annotationsIn(state.doc);
    if (!list.some((annotation) => annotation.id === id)) return false;
    if (dispatch) {
      const tr = state.tr;
      state.doc.descendants((node, pos) => {
        for (const mark of node.marks) {
          if (anchorIdOf(mark) === id) tr.removeMark(pos, pos + node.nodeSize, mark);
        }
      });
      const kept = list.filter((annotation) => annotation.id !== id);
      dispatch(ownStep(listingAnnotations(tr, kept)));
    }
    return true;
  };

function removesAnAnchor(tr: Transaction): boolean {
  return tr.steps.some((step, i) => {
    const before = tr.docs[i] as Node;
    let removes = false;
    step.getMap().forEach((from, to) => {
      removes ||= to > from && before.rangeHasMark(from, to, schema.marks.anchor);
    });
    return removes;
  });
}

function anchoredIds(doc: Node): Set<string> {
  const ids = new Set<string>();
  doc.descendants((node) => {
    for (const mark of node.marks) {
      const id = anchorIdOf(mark);
      if (id !== undefined) ids.add(id);
    }
    return node.isBlock;
  });
  return ids;
}

export function markedText(doc: Node, ids: ReadonlySet<string>): Map<string, string> {
  const pieces = new Map<string, { text: string; end: number }>();
  doc.descendants((node, pos) => {
    if (!node.isText) return true;
    for (const mark of node.marks) {
      const id = anchorIdOf(mark);
      if (id === undefined || !ids.has(id)) continue;
      const piece = pieces.get(id);
      const text = node.text ?? "";
      if (!piece) pieces.set(id, { text, end: pos + node.nodeSize });
      else
        pieces.set(id, {
          text: piece.end === pos ? piece.text + text : `${piece.text}\n${text}`,
          end: pos + node.nodeSize,
        });
    }
    return false;
  });
  return new Map([...pieces].map(([id, { text }]) => [id, text]));
}

function passageBetween(
  doc: Node,
  from: number,
  to: number,
  marked: (text: Node) => boolean,
): string {
  let passage = "";
  let element = -1;
  let type: ElementType = "action";
  let quoted = -1;
  let gap = false;
  doc.nodesBetween(from, to, (node, pos) => {
    if (node.isTextblock) {
      element = pos;
      type = elementTypeOf(node);
      return true;
    }
    if (!marked(node)) {
      gap ||= quoted >= 0;
      return false;
    }
    if (quoted >= 0) {
      if (element !== quoted) passage += gap ? ` ${OMITTED}\n` : "\n";
      else if (gap) passage += ` ${OMITTED} `;
    }
    passage += displayedText(type, (node.text ?? "").slice(Math.max(0, from - pos), to - pos));
    quoted = element;
    gap = false;
    return false;
  });
  return passage;
}

export const selectedPassage = ({ doc, selection }: EditorState): string =>
  passageBetween(doc, selection.from, selection.to, () => true);

export const notePassage = (doc: Node, id: string): string =>
  passageBetween(doc, 0, doc.content.size, ({ marks }) =>
    marks.some((mark) => anchorIdOf(mark) === id),
  );

export const detaching = new Plugin({
  appendTransaction(transactions, before, after) {
    const list = annotationsIn(after.doc);
    if (!list.some(({ detached }) => detached === undefined)) return null;
    if (!transactions.some(removesAnAnchor)) return null;
    const anchored = anchoredIds(after.doc);
    const lost = new Set(
      list
        .filter(({ id, detached }) => detached === undefined && !anchored.has(id))
        .map(({ id }) => id),
    );
    if (lost.size === 0) return null;
    const last = markedText(before.doc, lost);
    return listingAnnotations(
      after.tr,
      list.map((annotation) =>
        lost.has(annotation.id)
          ? { ...annotation, detached: last.get(annotation.id) ?? "" }
          : annotation,
      ),
    );
  },
});

export interface PlacedBookmark {
  readonly id: string;
  readonly text?: string;
  readonly element: number;
  readonly from: number;
  readonly to: number;
}

export interface DetachedBookmark {
  readonly id: string;
  readonly text?: string;
  readonly detached: string;
}

export interface Bookmarks {
  readonly placed: readonly PlacedBookmark[];
  readonly detached: readonly DetachedBookmark[];
}

export function bookmarksIn(doc: Node): Bookmarks {
  const annotations = annotationsOf(doc);
  if (!annotations) return { placed: [], detached: [] };
  const { list } = annotations;
  const wanted = new Map(list.map(({ id, text }) => [id, text]));
  const found = new Map<string, PlacedBookmark>();
  annotations.anchors.forEach((anchors, element) => {
    for (const [from, to, id] of anchors) {
      if (found.has(id)) continue;
      const text = wanted.get(id);
      found.set(id, { id, element, from, to, ...(text === undefined ? {} : { text }) });
    }
  });
  const detached = list.flatMap(({ id, detached, text }) =>
    detached === undefined ? [] : [{ id, detached, ...(text === undefined ? {} : { text }) }],
  );
  return { placed: [...found.values()], detached };
}
