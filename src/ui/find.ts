/**
 * Find and replace in the active draft (brief, "Find and replace"). The find
 * bar (`find-bar.ts`) sets the query; this plugin keeps its matches,
 * highlights them, and holds the commands that move between them and
 * replace them. The current match is the selection: Next and Previous
 * select a match, and Replace replaces the selected one, or first selects
 * the next.
 *
 * Paint the other matches as ranges over the text, not thousands of
 * inline spans that force ProseMirror and WebKit to redraw every paragraph.
 * The current match stays an inline decoration for scrolling and its ring.
 */
import { Fragment, type Node } from "prosemirror-model";
import {
  type Command,
  type EditorState,
  Plugin,
  PluginKey,
  TextSelection,
  type Transaction,
} from "prosemirror-state";
import { Decoration, DecorationSet, type EditorView } from "prosemirror-view";
import { type Finder, type FindQuery, finder } from "../core/find.ts";
import { ELEMENT_FORMATS } from "../core/format.ts";
import { capitals } from "../core/layout.ts";
import type { ElementType, Span } from "../core/model.ts";
import { schema } from "./editor-model.ts";
import { changedElements, MANY_STEPS } from "./projection.ts";
import { type SceneRange, SceneSelection, sceneRange } from "./scene-focus.ts";
import { ownStep } from "./undo.ts";

interface Match {
  readonly from: number;
  readonly to: number;
}

interface Found {
  readonly find: Finder;
  /** Each element's matches by its node, which any change replaces. */
  readonly spans: WeakMap<Node, readonly Span[]>;
  readonly matches: readonly Match[];
  /** Fallback highlights on engines without the CSS Custom Highlight API. */
  readonly hits: DecorationSet | null;
  /** The match the selection covers exactly, as an index into `matches`, or -1. */
  readonly current: number;
  /** The highlights, the current match's included. */
  readonly decorations: DecorationSet;
}

/**
 * A new query, null to stop finding; and a position whose first match at
 * or after it, or else the first, becomes the selection.
 */
interface Meta {
  readonly query?: FindQuery | null;
  readonly select?: number;
}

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
        next = search(state.doc, found.find, scope, found.spans);
      } else if (found && tr.docChanged) {
        next = patch(found, tr);
      }
      return next && withCurrent(next, state);
    },
  },
  appendTransaction(transactions, _before, state) {
    let select: number | undefined;
    for (const tr of transactions) {
      if (select !== undefined) select = tr.mapping.map(select);
      const meta = tr.getMeta(key) as Meta | undefined;
      if (meta?.select !== undefined) select = meta.select;
    }
    const matches = key.getState(state)?.matches;
    if (select === undefined || !matches?.length) return null;
    return selectMatch(state, (matches[firstFrom(matches, select)] ?? matches[0]) as Match);
  },
  props: {
    decorations: (state) => key.getState(state)?.decorations ?? null,
  },
  view: (view) => (paintsRanges ? highlightView(view) : {}),
});

/** Rebind the ranges when ProseMirror replaces text DOM, even for decoration-only changes. */
function highlightView(view: EditorView) {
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
  const observer = new MutationObserver(paint);
  const update = () => {
    // Painting the new state uses the new DOM, including any queued mutations.
    observer.disconnect();
    paint();
    if (key.getState(view.state)?.matches.length) {
      observer.observe(view.dom, { subtree: true, childList: true, characterData: true });
    }
  };
  update();
  return {
    update(_view: EditorView, before: EditorState) {
      if (key.getState(view.state) !== key.getState(before)) update();
    },
    destroy() {
      observer.disconnect();
      registry.delete(HIGHLIGHT);
    },
  };
}

/** How many matches the query has, and which is selected (-1 for none); null when not finding. */
export function findStatus(state: EditorState): { count: number; current: number } | null {
  const found = key.getState(state);
  return found ? { count: found.matches.length, current: found.current } : null;
}

/**
 * The selection's text as the page shows it, in capitals where its element
 * calls for them, for the find bar's query; null unless the selection lies
 * on one line of one element.
 */
export function selectedText({ doc, selection }: EditorState): string | null {
  const { from, to, $from, $to } = selection;
  if (from === to || !$from.parent.isTextblock || !$from.sameParent($to)) return null;
  const text = doc.textBetween(from, to);
  if (text.includes("\n")) return null;
  return ELEMENT_FORMATS[$from.parent.attrs.type as ElementType].capitals ? capitals(text) : text;
}

/**
 * Finds `query`, or stops finding when it is null, selecting the first
 * match at or after the selection's start.
 */
export function setFindQuery(query: FindQuery | null, selectMatch = true): Command {
  return (state, dispatch) => {
    const meta: Meta = selectMatch ? { query, select: state.selection.from } : { query };
    dispatch?.(state.tr.setMeta(key, meta));
    return true;
  };
}

/**
 * Selects the match after the current one, or the first at or after the
 * selection's start when none is current; from the last, the first.
 */
export const findNext: Command = (state, dispatch) => step(state, dispatch, true);

/**
 * Selects the match before the current one, or the last before the
 * selection's start when none is current; from the first, the last.
 */
export const findPrevious: Command = (state, dispatch) => step(state, dispatch, false);

function step(
  state: EditorState,
  dispatch: ((tr: Transaction) => void) | undefined,
  forward: boolean,
): boolean {
  const found = key.getState(state);
  const count = found?.matches.length;
  if (!found || !count) return false;
  let index: number;
  if (found.current >= 0) {
    index = (found.current + (forward ? 1 : count - 1)) % count;
  } else {
    const after = firstFrom(found.matches, state.selection.from);
    index = forward ? after % count : (after + count - 1) % count;
  }
  dispatch?.(selectMatch(state, found.matches[index] as Match));
  return true;
}

/**
 * Replaces the current match with `text`, as an undo step of its own, and
 * selects the next match after it; with no current match, selects the next
 * one instead.
 */
export function replaceMatch(text: string): Command {
  return (state, dispatch) => {
    const found = key.getState(state);
    if (!found?.matches.length) return false;
    const match = found.matches[found.current];
    if (!match) return findNext(state, dispatch);
    if (dispatch) {
      const tr = replace(state.tr, match, text).setMeta(key, {
        select: match.from + text.length,
      } satisfies Meta);
      dispatch(ownStep(tr));
    }
    return true;
  };
}

/** Replaces every match with `text`, as one undo step. */
export function replaceAll(text: string): Command {
  return (state, dispatch) => {
    const found = key.getState(state);
    if (!found?.matches.length) return false;
    if (dispatch) {
      const tr = state.tr.setMeta("uiEvent", "replace");
      // Work backwards across elements so their original positions hold.
      for (let i = found.matches.length - 1; i >= 0; ) {
        const match = found.matches[i] as Match;
        const $match = state.doc.resolve(match.from);
        const spans = spansOf(found.find, found.spans, $match.parent);
        if (spans.length === 1) replace(tr, match, text);
        else {
          const start = $match.start();
          const from = (spans[0] as Span)[0];
          tr.replaceWith(start + from, match.to, replacedContent($match.parent, spans, from, text));
        }
        i -= spans.length;
      }
      // A paragraph-sized step hides the untouched runs from ProseMirror's
      // mapping. Map the two text selection endpoints through the actual matches.
      const { selection } = state;
      if (selection instanceof TextSelection) {
        const anchor = replacedPosition(found.matches, selection.anchor, text.length);
        const head = selection.empty
          ? anchor
          : replacedPosition(found.matches, selection.head, text.length);
        const selectionType = selection instanceof SceneSelection ? SceneSelection : TextSelection;
        tr.setSelection(selectionType.create(tr.doc, anchor, head));
      }
      dispatch(ownStep(tr));
    }
    return true;
  };
}

/** Keep unmodified runs and inherit the marks on each match's first character. */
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

/** Like an individual replace step: starts stay put, interiors and ends go to the new end. */
function replacedPosition(matches: readonly Match[], pos: number, length: number): number {
  let shift = 0;
  for (const { from, to } of matches) {
    if (pos <= from) break;
    if (pos <= to) return from + shift + length;
    shift += length - (to - from);
  }
  return pos + shift;
}

/**
 * Puts `text` in place of `match`, with the formats of its first character.
 * A replacement names itself in `uiEvent`, as paste and cut do, since it is
 * not typing and opens no autocomplete popup.
 */
function replace(tr: Transaction, { from, to }: Match, text: string): Transaction {
  tr.setMeta("uiEvent", "replace");
  if (!text) return tr.delete(from, to);
  const marks = tr.doc.resolve(from).marksAcross(tr.doc.resolve(to)) ?? [];
  return tr.replaceWith(from, to, schema.text(text, marks));
}

function selectMatch(state: EditorState, { from, to }: Match): Transaction {
  return state.tr.setSelection(TextSelection.create(state.doc, from, to));
}

/** `find`'s matches throughout `doc`, highlighted. */
function search(
  doc: Node,
  find: Finder,
  scope: SceneRange | null,
  spans = new WeakMap<Node, readonly Span[]>(),
): Found {
  const matches: Match[] = [];
  doc.nodesBetween(scope?.from ?? 0, scope?.to ?? doc.content.size, (node, pos) => {
    for (const [start, end] of spansOf(find, spans, node)) {
      matches.push({ from: pos + 1 + start, to: pos + 1 + end });
    }
    return false;
  });
  const hits = paintsRanges
    ? null
    : DecorationSet.create(
        doc,
        matches.map(({ from, to }) => Decoration.inline(from, to, HIT)),
      );
  return { find, spans, matches, hits, current: -1, decorations: hits ?? DecorationSet.empty };
}

/**
 * Follows `tr`: the elements it changed are searched again, and their
 * highlights replaced; after `MANY_STEPS`, every highlight is made afresh.
 */
function patch(found: Found, tr: Transaction): Found {
  const { doc } = tr;
  if (!found.hits) return search(doc, found.find, null, found.spans);
  const positions: number[] = [];
  doc.forEach((_node, pos) => {
    positions.push(pos);
  });
  const { first, last } = changedElements(tr, positions);
  const afresh = tr.steps.length > MANY_STEPS;
  const matches: Match[] = [];
  const fresh: Decoration[] = [];
  doc.forEach((node, pos, index) => {
    const changed = afresh || (index >= first && index <= last);
    for (const [start, end] of spansOf(found.find, found.spans, node)) {
      const match = { from: pos + 1 + start, to: pos + 1 + end };
      matches.push(match);
      if (changed) fresh.push(Decoration.inline(match.from, match.to, HIT));
    }
  });
  let hits: DecorationSet;
  if (afresh) {
    hits = DecorationSet.create(doc, fresh);
  } else {
    hits = found.hits.map(tr.mapping, doc);
    if (first <= last) {
      const end = (positions[last] as number) + doc.child(last).nodeSize;
      const stale = hits.find(positions[first], end);
      if (stale.length) hits = hits.remove(stale);
    }
    if (fresh.length) hits = hits.add(doc, fresh);
  }
  return { ...found, matches, hits, current: -1, decorations: hits };
}

function spansOf(find: Finder, spans: WeakMap<Node, readonly Span[]>, node: Node): readonly Span[] {
  let found = spans.get(node);
  if (!found) {
    found = find(node.attrs.type as ElementType, node.textContent);
    spans.set(node, found);
  }
  return found;
}

/** `found` with the match the selection covers as the current one. */
function withCurrent(found: Found, { doc, selection }: EditorState): Found {
  const at = firstFrom(found.matches, selection.from);
  const match = found.matches[at];
  const current = match && match.from === selection.from && match.to === selection.to ? at : -1;
  if (current === found.current) return found;
  const hits = found.hits ?? DecorationSet.empty;
  const decorations =
    match && current >= 0
      ? hits.add(doc, [Decoration.inline(match.from, match.to, CURRENT)])
      : hits;
  return { ...found, current, decorations };
}

/** The index of the first match starting at or after `pos`; past the last when none does. */
function firstFrom(matches: readonly Match[], pos: number): number {
  let low = 0;
  let high = matches.length;
  while (low < high) {
    const mid = (low + high) >> 1;
    if ((matches[mid] as Match).from < pos) low = mid + 1;
    else high = mid;
  }
  return low;
}
