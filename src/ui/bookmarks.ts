import type { Node } from "prosemirror-model";
import { type Command, type EditorState, Plugin, type Transaction } from "prosemirror-state";
import type { Annotation } from "../core/model.ts";
import { annotationsIn, listingAnnotations } from "./annotation-list.ts";
import { anchorIdOf, annotationsOf, schema } from "./editor-model.ts";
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

export const addBookmark =
  (id: string): Command =>
  (state, dispatch) => {
    const ranges = bookmarkedRanges(state);
    if (ranges.length === 0) return false;
    if (dispatch) {
      const tr = state.tr;
      const mark = schema.marks.anchor.create({ id });
      for (const { from, to } of ranges) tr.addMark(from, to, mark);
      const bookmark: Annotation = { id, kind: "bookmark" };
      dispatch(ownStep(listingAnnotations(tr, [...annotationsIn(state.doc), bookmark])));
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
  readonly element: number;
  readonly from: number;
  readonly to: number;
}

export interface DetachedBookmark {
  readonly id: string;
  readonly detached: string;
}

export interface Bookmarks {
  readonly placed: readonly PlacedBookmark[];
  readonly detached: readonly DetachedBookmark[];
}

export function bookmarksIn(doc: Node): Bookmarks {
  const annotations = annotationsOf(doc);
  const list = annotations?.list.filter(({ kind }) => kind === "bookmark") ?? [];
  if (!annotations || list.length === 0) return { placed: [], detached: [] };
  const wanted = new Set(list.map(({ id }) => id));
  const found = new Map<string, PlacedBookmark>();
  annotations.anchors.forEach((anchors, element) => {
    for (const [from, to, id] of anchors) {
      if (wanted.has(id) && !found.has(id)) found.set(id, { id, element, from, to });
    }
  });
  const detached = list.flatMap(({ id, detached }) =>
    found.has(id) ? [] : [{ id, detached: detached ?? "" }],
  );
  return { placed: [...found.values()], detached };
}
