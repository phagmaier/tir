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
import { renaming, type SpeakerName } from "../core/dialogue.ts";
import { type Finder, type FindQuery, finder } from "../core/find.ts";
import { displayedText } from "../core/format.ts";
import { cueNameRange } from "../core/formatting-check.ts";
import type { Element, Span } from "../core/model.ts";
import { withoutControlCharacters } from "../core/styled-text.ts";
import { anchorIdOf, elementTypeOf, fromDocument, schema } from "./editor-model.ts";
import { navigationMapping } from "./move-scene.ts";
import { changedElements, MANY_STEPS, type Projection, positionsOf } from "./projection.ts";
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

interface Scene {
  readonly heading: number | null;
  readonly end: number;
}

interface Search {
  readonly scene: Scene | "lost" | null;
  readonly found: Found | null;
}

interface Meta {
  readonly query?: FindQuery | null;
  readonly scene?: Scene | "keep" | null;
  readonly selectFrom?: number;
}

export interface FindStatus {
  readonly count: number;
  readonly current: number;
  readonly sceneLost?: boolean;
}

const NO_CURRENT_MATCH = -1;

const key = new PluginKey<Search>("find");
const idle: Search = { scene: null, found: null };
const lost: Search = { scene: "lost", found: null };
const HIT = { class: "find-hit" };
const CURRENT = { class: "find-current" };
const HIGHLIGHT = "tir-find-hit";
const paintsRanges =
  typeof Highlight !== "undefined" &&
  typeof StaticRange !== "undefined" &&
  !!globalThis.CSS?.highlights;

export function sceneForFind(projection: Projection, element: number): Scene {
  const { map, doc } = projection;
  const index = map.sceneAt(element);
  const heading = map.scenes[index];
  const next = map.scenes[index + 1];
  return {
    heading: heading ? (projection.positionOf(heading.element) as number) : null,
    end: next ? (projection.positionOf(next.element) as number) : doc.content.size,
  };
}

function mapScene(scene: Scene, tr: Transaction): Scene | "lost" {
  const mapping = navigationMapping(tr);
  const { doc } = tr;
  const headingAt = (pos: number) => {
    const before = mapping.mapResult(pos + 1, -1);
    if (before.deletedAcross) return null;
    const $before = doc.resolve(before.pos);
    const $after = doc.resolve(mapping.map(pos + 1));
    const splitOff = $after.parent !== $before.parent && $after.parentOffset === 0;
    const $text = splitOff ? $after : $before;
    if ($text.depth === 0 || $text.parentOffset !== 0) return null;
    return elementTypeOf($text.parent) === "sceneHeading" ? $text.before() : null;
  };
  const heading = scene.heading === null ? null : headingAt(scene.heading);
  if (scene.heading !== null && heading === null) return "lost";
  if (scene.end !== tr.before.content.size && headingAt(scene.end) === null) return "lost";
  let end = heading ?? 0;
  for (let i = doc.resolve(end).index(0); i < doc.childCount; i++) {
    const node = doc.child(i);
    if (end !== heading && elementTypeOf(node) === "sceneHeading") break;
    end += node.nodeSize;
  }
  return end === 0 ? "lost" : { heading, end };
}

export const find = new Plugin<Search>({
  key,
  state: {
    init: () => idle,
    apply(tr, previous, _before, state) {
      const meta = tr.getMeta(key) as Meta | undefined;
      let { scene, found } = previous;
      if (meta?.query !== undefined) {
        scene = meta.scene === "keep" ? (scene ?? "lost") : (meta.scene ?? null);
        if (scene === "lost") return lost;
        const find = meta.query && finder(meta.query);
        found = find ? search(state.doc, find, scene) : null;
      } else if (tr.docChanged) {
        if (scene && scene !== "lost") scene = mapScene(scene, tr);
        if (scene === "lost") return lost;
        if (found) found = patch(found, tr, scene);
      }
      if (found) found = withCurrent(found, state);
      return scene === previous.scene && found === previous.found ? previous : { scene, found };
    },
  },
  appendTransaction(transactions, _before, state) {
    let selectFrom: number | undefined;
    for (const tr of transactions) {
      if (selectFrom !== undefined) selectFrom = tr.mapping.map(selectFrom);
      const meta = tr.getMeta(key) as Meta | undefined;
      if (meta?.selectFrom !== undefined) selectFrom = meta.selectFrom;
    }
    const matches = key.getState(state)?.found?.matches;
    if (selectFrom === undefined || !matches?.length) return null;
    const match = matches[firstMatchFrom(matches, selectFrom)] ?? matches[0];
    return selectMatch(state, match as Match);
  },
  props: {
    decorations: (state) => key.getState(state)?.found?.decorations ?? null,
  },
  view: (view) => (paintsRanges ? highlightRanges(view) : {}),
});

function highlightRanges(view: EditorView) {
  const registry = CSS.highlights;
  const paint = () => {
    const found = key.getState(view.state)?.found;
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
    if (key.getState(view.state)?.found?.matches.length) {
      textChanges.observe(view.dom, { subtree: true, childList: true, characterData: true });
    }
  };
  paintAndWatchTheText();
  return {
    update(_view: EditorView, before: EditorState) {
      if (key.getState(view.state)?.found !== key.getState(before)?.found) paintAndWatchTheText();
    },
    destroy() {
      textChanges.disconnect();
      registry.delete(HIGHLIGHT);
    },
  };
}

export function findStatus(state: EditorState): FindStatus | null {
  const { scene, found } = key.getState(state) ?? idle;
  if (scene === "lost") return { count: 0, current: NO_CURRENT_MATCH, sceneLost: true };
  return found ? { count: found.matches.length, current: found.current } : null;
}

export function selectedText({ doc, selection }: EditorState): string | null {
  const { from, to, $from, $to } = selection;
  if (from === to || !$from.parent.isTextblock || !$from.sameParent($to)) return null;
  const text = doc.textBetween(from, to);
  if (text.includes("\n")) return null;
  return displayedText(elementTypeOf($from.parent), text);
}

export function setFindQuery(query: FindQuery | null): Command {
  return (state, dispatch) => {
    dispatch?.(state.tr.setMeta(key, { query } satisfies Meta));
    return true;
  };
}

export function findAndSelect(
  query: FindQuery | null,
  scene: Scene | "keep" | null = null,
): Command {
  return (state, dispatch) => {
    dispatch?.(
      state.tr.setMeta(key, { query, scene, selectFrom: state.selection.from } satisfies Meta),
    );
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
  const found = key.getState(state)?.found;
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

export function replaceMatch(replacement: string): Command {
  const text = withoutControlCharacters(replacement);
  return (state, dispatch) => {
    const found = key.getState(state)?.found;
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

export function replaceAll(replacement: string): Command {
  const text = withoutControlCharacters(replacement);
  return (state, dispatch) => {
    const found = key.getState(state)?.found;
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

export interface RenamedCues {
  readonly from: SpeakerName;
  readonly to: SpeakerName;
}

const RENAMED_CUES = "renamedCues";

export const cuesRenamedBy = (tr: Transaction): RenamedCues | undefined =>
  tr.getMeta(RENAMED_CUES) as RenamedCues | undefined;

export function renameCues(key: string, typed: string): Command {
  return (state, dispatch) => {
    const elements = fromDocument(state.doc);
    const plan = renaming(elements, key, typed);
    if (!plan.ok) return false;
    if (dispatch) {
      const positions = positionsOf(state.doc);
      const tr = state.tr;
      for (let i = plan.cues.length - 1; i >= 0; i--) {
        const cue = plan.cues[i] as number;
        const [from, to] = cueNameRange((elements[cue] as Element).text);
        const start = (positions[cue] as number) + 1;
        replace(tr, { from: start + from, to: start + to }, plan.name);
      }
      dispatch(
        ownStep(tr.setMeta(RENAMED_CUES, { from: plan.from, to: plan.to } satisfies RenamedCues)),
      );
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
      const from = $match.start() + (spans[0] as Span)[0];
      tr.replaceWith(from, match.to, replacedContent($match.parent, spans, text));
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
  tr.setSelection(TextSelection.create(tr.doc, anchor, head));
}

function replacedContent(node: Node, spans: readonly Span[], text: string): Fragment {
  let content = Fragment.empty;
  let keptFrom = (spans[0] as Span)[0];
  for (const [from, to] of spans) {
    content = content.append(node.content.cut(keptFrom, from));
    if (text) {
      const after = to < node.content.size ? node.childAfter(to).node?.marks : undefined;
      const marks = node
        .childAfter(from)
        .node?.marks.filter(
          (mark) => anchorIdOf(mark) === undefined || (!!after && mark.isInSet(after)),
        );
      content = content.append(Fragment.from(schema.text(text, marks)));
    }
    keptFrom = to;
  }
  return content;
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
  scene: Scene | null,
  spansByNode: SpansByNode = new WeakMap(),
): Found {
  const matches: Match[] = [];
  doc.nodesBetween(scene?.heading ?? 0, scene?.end ?? doc.content.size, (node, pos) => {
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

function patch(found: Found, tr: Transaction, scene: Scene | null): Found {
  const { doc } = tr;
  if (scene || !found.fallbackHits) return search(doc, found.find, scene, found.spansByNode);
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
