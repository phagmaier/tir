import { Fragment, type Node } from "prosemirror-model";
import {
  type Command,
  type EditorState,
  Plugin,
  PluginKey,
  type Selection,
  TextSelection,
  type Transaction,
} from "prosemirror-state";
import { Decoration, DecorationSet, type EditorView } from "prosemirror-view";
import { type Finder, type FindQuery, finder } from "../core/find.ts";
import { displayedText } from "../core/format.ts";
import type { Span } from "../core/model.ts";
import { elementTypeOf, schema } from "./editor-model.ts";
import { changedElements, MANY_STEPS, positionsOf } from "./projection.ts";
import {
  type SceneRange,
  SceneSelection,
  sceneRange,
  sceneSelectionWhileWhole,
} from "./scene-focus.ts";
import { ownStep } from "./undo.ts";

interface Match {
  readonly from: number;
  readonly to: number;
}

type SpansByNode = WeakMap<Node, readonly Span[]>;

interface Found {
  readonly find: Finder;
  readonly spansByNode: SpansByNode;
  readonly matches: readonly Match[];
  readonly fallbackHits: DecorationSet | null;
  readonly current: number;
  readonly decorations: DecorationSet;
}

interface Meta {
  readonly query?: FindQuery | null;
  readonly selectFrom?: number;
}

export interface FindStatus {
  readonly count: number;
  readonly current: number;
}

const NO_CURRENT_MATCH = -1;

const key = new PluginKey<Found | null>("find");
const HIT = { class: "find-hit" };
const CURRENT = { class: "find-current" };
const HIGHLIGHT = "tir-find-hit";
const paintsRanges =
  typeof Highlight !== "undefined" &&
  typeof StaticRange !== "undefined" &&
  !!globalThis.CSS?.highlights;

export const find = new Plugin<Found | null>({
  key,
  state: {
    init: () => null,
    apply(tr, found, before, state) {
      const meta = tr.getMeta(key) as Meta | undefined;
      const scope = sceneRange(state);
      let next = found;
      if (meta?.query !== undefined) {
        const find = meta.query && finder(meta.query);
        next = find ? search(state.doc, find, scope) : null;
      } else if (found && (scope !== sceneRange(before) || (scope && tr.docChanged))) {
        next = search(state.doc, found.find, scope, found.spansByNode);
      } else if (found && tr.docChanged) {
        next = patch(found, tr);
      }
      return next && withCurrent(next, state);
    },
  },
  appendTransaction(transactions, _before, state) {
    let selectFrom: number | undefined;
    for (const tr of transactions) {
      if (selectFrom !== undefined) selectFrom = tr.mapping.map(selectFrom);
      const meta = tr.getMeta(key) as Meta | undefined;
      if (meta?.selectFrom !== undefined) selectFrom = meta.selectFrom;
    }
    const matches = key.getState(state)?.matches;
    if (selectFrom === undefined || !matches?.length) return null;
    const match = matches[firstMatchFrom(matches, selectFrom)] ?? matches[0];
    return selectMatch(state, match as Match);
  },
  props: {
    decorations: (state) => key.getState(state)?.decorations ?? null,
  },
  view: (view) => (paintsRanges ? highlightRanges(view) : {}),
});

function highlightRanges(view: EditorView) {
  const registry = CSS.highlights;
  const paint = () => {
    const found = key.getState(view.state);
    if (!found?.matches.length) {
      registry.delete(HIGHLIGHT);
      return;
    }
    const highlight = new Highlight();
    for (let i = 0; i < found.matches.length; i++) {
      if (i === found.current) continue;
      const { from, to } = found.matches[i] as Match;
      const start = view.domAtPos(from, 1);
      const end = view.domAtPos(to, -1);
      highlight.add(
        new StaticRange({
          startContainer: start.node,
          startOffset: start.offset,
          endContainer: end.node,
          endOffset: end.offset,
        }),
      );
    }
    registry.set(HIGHLIGHT, highlight);
  };
  const textChanges = new MutationObserver(paint);
  const paintAndWatchTheText = () => {
    textChanges.disconnect();
    paint();
    if (key.getState(view.state)?.matches.length) {
      textChanges.observe(view.dom, { subtree: true, childList: true, characterData: true });
    }
  };
  paintAndWatchTheText();
  return {
    update(_view: EditorView, before: EditorState) {
      if (key.getState(view.state) !== key.getState(before)) paintAndWatchTheText();
    },
    destroy() {
      textChanges.disconnect();
      registry.delete(HIGHLIGHT);
    },
  };
}

export function findStatus(state: EditorState): FindStatus | null {
  const found = key.getState(state);
  return found ? { count: found.matches.length, current: found.current } : null;
}

export function selectedText({ doc, selection }: EditorState): string | null {
  const { from, to, $from, $to } = selection;
  if (from === to || !$from.parent.isTextblock || !$from.sameParent($to)) return null;
  const text = doc.textBetween(from, to);
  if (text.includes("\n")) return null;
  return displayedText(elementTypeOf($from.parent), text);
}

export function setFindQuery(query: FindQuery | null, selectMatch = true): Command {
  return (state, dispatch) => {
    const meta: Meta = selectMatch ? { query, selectFrom: state.selection.from } : { query };
    dispatch?.(state.tr.setMeta(key, meta));
    return true;
  };
}

type Direction = "next" | "previous";

export const findNext: Command = (state, dispatch) => step(state, dispatch, "next");

export const findPrevious: Command = (state, dispatch) => step(state, dispatch, "previous");

function step(
  state: EditorState,
  dispatch: ((tr: Transaction) => void) | undefined,
  direction: Direction,
): boolean {
  const found = key.getState(state);
  const count = found?.matches.length;
  if (!found || !count) return false;
  const forward = direction === "next";
  let index: number;
  if (found.current !== NO_CURRENT_MATCH) {
    index = (found.current + (forward ? 1 : count - 1)) % count;
  } else {
    const after = firstMatchFrom(found.matches, state.selection.from);
    index = forward ? after % count : (after + count - 1) % count;
  }
  dispatch?.(selectMatch(state, found.matches[index] as Match));
  return true;
}

export function replaceMatch(text: string): Command {
  return (state, dispatch) => {
    const found = key.getState(state);
    if (!found?.matches.length) return false;
    const match = found.matches[found.current];
    if (!match) return findNext(state, dispatch);
    if (dispatch) {
      const tr = replace(state.tr, match, text).setMeta(key, {
        selectFrom: match.from + text.length,
      } satisfies Meta);
      dispatch(ownStep(tr));
    }
    return true;
  };
}

export function replaceAll(text: string): Command {
  return (state, dispatch) => {
    const found = key.getState(state);
    if (!found?.matches.length) return false;
    if (dispatch) {
      const tr = state.tr.setMeta("uiEvent", "replace");
      replaceElementByElementFromTheLast(tr, state.doc, found, text);
      selectAsSeparateReplacementsWould(tr, state.selection, found.matches, text.length);
      dispatch(ownStep(tr));
    }
    return true;
  };
}

function replaceElementByElementFromTheLast(
  tr: Transaction,
  doc: Node,
  found: Found,
  text: string,
): void {
  for (let i = found.matches.length - 1; i >= 0; ) {
    const match = found.matches[i] as Match;
    const $match = doc.resolve(match.from);
    const spans = spansOf(found.find, found.spansByNode, $match.parent);
    if (spans.length === 1) replace(tr, match, text);
    else {
      const start = $match.start();
      const from = (spans[0] as Span)[0];
      tr.replaceWith(start + from, match.to, replacedContent($match.parent, spans, from, text));
    }
    i -= spans.length;
  }
}

function selectAsSeparateReplacementsWould(
  tr: Transaction,
  selection: Selection,
  matches: readonly Match[],
  length: number,
): void {
  if (!(selection instanceof TextSelection)) return;
  const anchor = positionAfterReplacing(matches, selection.anchor, length);
  const head = selection.empty ? anchor : positionAfterReplacing(matches, selection.head, length);
  const replaced = TextSelection.create(tr.doc, anchor, head);
  tr.setSelection(
    selection instanceof SceneSelection ? sceneSelectionWhileWhole(replaced) : replaced,
  );
}

function replacedContent(node: Node, spans: readonly Span[], from: number, text: string): Fragment {
  const content: Node[] = [];
  let { node: child, offset: start, index: i } = node.childAfter(from);
  let at = from;
  const advance = (to: number, keep: boolean) => {
    while (child && at < to) {
      const end = Math.min(to, start + child.nodeSize);
      if (keep) content.push(child.cut(at - start, end - start));
      at = end;
      if (at === start + child.nodeSize) {
        start = at;
        child = node.maybeChild(++i);
      }
    }
  };
  for (const [from, to] of spans) {
    advance(from, true);
    if (text) content.push(schema.text(text, child?.marks));
    advance(to, false);
  }
  return Fragment.fromArray(content);
}

function positionAfterReplacing(matches: readonly Match[], pos: number, length: number): number {
  let shift = 0;
  for (const { from, to } of matches) {
    if (pos <= from) break;
    if (pos <= to) return from + shift + length;
    shift += length - (to - from);
  }
  return pos + shift;
}

function replace(tr: Transaction, { from, to }: Match, text: string): Transaction {
  tr.setMeta("uiEvent", "replace");
  if (!text) return tr.delete(from, to);
  const marks = tr.doc.resolve(from).marksAcross(tr.doc.resolve(to)) ?? [];
  return tr.replaceWith(from, to, schema.text(text, marks));
}

function selectMatch(state: EditorState, { from, to }: Match): Transaction {
  return state.tr.setSelection(TextSelection.create(state.doc, from, to));
}

function search(
  doc: Node,
  find: Finder,
  scope: SceneRange | null,
  spansByNode: SpansByNode = new WeakMap(),
): Found {
  const matches: Match[] = [];
  doc.nodesBetween(scope?.from ?? 0, scope?.to ?? doc.content.size, (node, pos) => {
    for (const [start, end] of spansOf(find, spansByNode, node)) {
      matches.push({ from: pos + 1 + start, to: pos + 1 + end });
    }
    return false;
  });
  const fallbackHits = paintsRanges
    ? null
    : DecorationSet.create(
        doc,
        matches.map(({ from, to }) => Decoration.inline(from, to, HIT)),
      );
  return {
    find,
    spansByNode,
    matches,
    fallbackHits,
    current: NO_CURRENT_MATCH,
    decorations: fallbackHits ?? DecorationSet.empty,
  };
}

function patch(found: Found, tr: Transaction): Found {
  const { doc } = tr;
  if (!found.fallbackHits) return search(doc, found.find, null, found.spansByNode);
  const positions = positionsOf(doc);
  const { first, last } = changedElements(tr, positions);
  const afresh = tr.steps.length > MANY_STEPS;
  const matches: Match[] = [];
  const fresh: Decoration[] = [];
  doc.forEach((node, pos, index) => {
    const changed = afresh || (index >= first && index <= last);
    for (const [start, end] of spansOf(found.find, found.spansByNode, node)) {
      const match = { from: pos + 1 + start, to: pos + 1 + end };
      matches.push(match);
      if (changed) fresh.push(Decoration.inline(match.from, match.to, HIT));
    }
  });
  let fallbackHits: DecorationSet;
  if (afresh) {
    fallbackHits = DecorationSet.create(doc, fresh);
  } else {
    fallbackHits = found.fallbackHits.map(tr.mapping, doc);
    if (first <= last) {
      const end = (positions[last] as number) + doc.child(last).nodeSize;
      const stale = fallbackHits.find(positions[first], end);
      if (stale.length) fallbackHits = fallbackHits.remove(stale);
    }
    if (fresh.length) fallbackHits = fallbackHits.add(doc, fresh);
  }
  return {
    ...found,
    matches,
    fallbackHits,
    current: NO_CURRENT_MATCH,
    decorations: fallbackHits,
  };
}

function spansOf(find: Finder, spansByNode: SpansByNode, node: Node): readonly Span[] {
  let spans = spansByNode.get(node);
  if (!spans) {
    spans = find(elementTypeOf(node), node.textContent);
    spansByNode.set(node, spans);
  }
  return spans;
}

function withCurrent(found: Found, { doc, selection }: EditorState): Found {
  const at = firstMatchFrom(found.matches, selection.from);
  const match = found.matches[at];
  const current =
    match && match.from === selection.from && match.to === selection.to ? at : NO_CURRENT_MATCH;
  if (current === found.current) return found;
  const hits = found.fallbackHits ?? DecorationSet.empty;
  const decorations =
    match && current !== NO_CURRENT_MATCH
      ? hits.add(doc, [Decoration.inline(match.from, match.to, CURRENT)])
      : hits;
  return { ...found, current, decorations };
}

function firstMatchFrom(matches: readonly Match[], pos: number): number {
  let low = 0;
  let high = matches.length;
  while (low < high) {
    const mid = (low + high) >> 1;
    if ((matches[mid] as Match).from < pos) low = mid + 1;
    else high = mid;
  }
  return low;
}
