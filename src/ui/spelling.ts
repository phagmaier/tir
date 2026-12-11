import { keydownHandler } from "prosemirror-keymap";
import type { Node } from "prosemirror-model";
import {
  type Command,
  type EditorState,
  Plugin,
  PluginKey,
  TextSelection,
  type Transaction,
} from "prosemirror-state";
import { Decoration, DecorationSet, type EditorView } from "prosemirror-view";
import { accepts, type Word } from "../core/spelling.ts";
import { schema } from "./editor-model.ts";
import { changedRange } from "./projection.ts";
import { sceneRange } from "./scene-focus.ts";
import { ownStep } from "./undo.ts";

export interface SpellingMenu {
  readonly from: number;
  readonly to: number;
  readonly word: string;
  readonly options: readonly string[];
  readonly chosen: number;
}

interface State {
  readonly squiggles: DecorationSet;
  readonly menu: SpellingMenu | null;
}

type Meta =
  | { readonly squiggles: DecorationSet }
  | { readonly menu: SpellingMenu | null }
  | { readonly choose: number };

const key = new PluginKey<State>("spelling");
export const SQUIGGLE_CLASS = "misspelled";
const SQUIGGLE = { class: SQUIGGLE_CLASS };
const BETWEEN_ELEMENTS = "\n";

const wordAdders = new WeakMap<EditorView, (word: string) => void>();

export function menuAddsWordsWith(view: EditorView, add: (word: string) => void): () => void {
  wordAdders.set(view, add);
  return () => wordAdders.delete(view);
}

const stillUnder = (doc: Node, { from, to, spec }: Decoration) =>
  doc.textBetween(from, to, BETWEEN_ELEMENTS) === spec.word;

function follow(squiggles: DecorationSet, tr: Transaction): DecorationSet {
  const next = squiggles.map(tr.mapping, tr.doc);
  const changed = changedRange(tr);
  if (!changed) return next;
  const stale = next
    .find(changed.from, changed.to)
    .filter((squiggle) => !stillUnder(tr.doc, squiggle));
  return stale.length ? next.remove(stale) : next;
}

export const spelling = new Plugin<State>({
  key,
  state: {
    init: () => ({ squiggles: DecorationSet.empty, menu: null }),
    apply(tr, value, _before, state) {
      const meta = tr.getMeta(key) as Meta | undefined;
      let { squiggles, menu } = value;
      if (meta && "squiggles" in meta) squiggles = meta.squiggles;
      else if (tr.docChanged) squiggles = follow(squiggles, tr);
      if (meta && "menu" in meta) {
        menu = meta.menu;
      } else if (meta && "choose" in meta) {
        menu = menu && { ...menu, chosen: meta.choose };
      } else if (menu) {
        const { from, to } = state.selection;
        if (tr.docChanged || from !== menu.from || to !== menu.to) menu = null;
      }
      return squiggles === value.squiggles && menu === value.menu ? value : { squiggles, menu };
    },
  },
  props: {
    decorations: (state) => key.getState(state)?.squiggles ?? null,
    handleKeyDown: (view, event) => menuKeys(view, event),
    handleDOMEvents: {
      blur(view) {
        closeSpellingMenu(view.state, view.dispatch);
        return false;
      },
    },
  },
});

export function spellingMenu(state: EditorState): SpellingMenu | null {
  return key.getState(state)?.menu ?? null;
}

export function squigglesOf(state: EditorState): readonly Decoration[] {
  return (key.getState(state)?.squiggles ?? DecorationSet.empty).find();
}

export function squigglesAt(state: EditorState, pos: number): readonly Decoration[] {
  return key.getState(state)?.squiggles.find(pos, pos) ?? [];
}

export const squigglesRedrawn = (previous: EditorState, next: EditorState) =>
  key.getState(next)?.squiggles !== key.getState(previous)?.squiggles;

export function openSpellingMenu(from: number, to: number, options: readonly string[]): Command {
  return (state, dispatch) => {
    if (dispatch) {
      const word = state.doc.textBetween(from, to);
      const menu: SpellingMenu = { from, to, word, options, chosen: 0 };
      const tr = state.tr.setSelection(TextSelection.create(state.doc, from, to));
      dispatch(tr.setMeta(key, { menu } satisfies Meta).scrollIntoView());
    }
    return true;
  };
}

export const closeSpellingMenu: Command = (state, dispatch) => {
  if (!spellingMenu(state)) return false;
  dispatch?.(state.tr.setMeta(key, { menu: null } satisfies Meta));
  return true;
};

export function applySpelling(index: number, add?: (word: string) => void): Command {
  return (state, dispatch) => {
    const menu = spellingMenu(state);
    if (!menu) return false;
    if (!dispatch) return true;
    const option = menu.options[index];
    if (option === undefined) {
      add?.(menu.word);
      dispatch(state.tr.setMeta(key, { menu: null } satisfies Meta));
      return true;
    }
    const { from, to } = menu;
    const marks = state.doc.resolve(from).marksAcross(state.doc.resolve(to)) ?? [];
    const tr = state.tr.setMeta("uiEvent", "spelling");
    tr.replaceWith(from, to, schema.text(option, marks));
    tr.setSelection(TextSelection.create(tr.doc, from + option.length));
    dispatch(ownStep(tr.scrollIntoView()));
    return true;
  };
}

const chooseRow =
  (by: number): Command =>
  (state, dispatch) => {
    const menu = spellingMenu(state);
    if (!menu) return false;
    const rows = menu.options.length + 1;
    dispatch?.(state.tr.setMeta(key, { choose: (menu.chosen + by + rows) % rows } satisfies Meta));
    return true;
  };

const applyChosen: Command = (state, dispatch, view) => {
  const menu = spellingMenu(state);
  return !!menu && applySpelling(menu.chosen, view && wordAdders.get(view))(state, dispatch);
};

const menuKeys = keydownHandler({
  ArrowDown: chooseRow(1),
  ArrowUp: chooseRow(-1),
  Enter: applyChosen,
  "Shift-Enter": applyChosen,
  Tab: applyChosen,
  "Shift-Tab": applyChosen,
  Escape: closeSpellingMenu,
});

export interface Place {
  readonly from: number;
  readonly to: number;
}

export function drawSquiggles(
  state: EditorState,
  flagged: (element: Node) => readonly Word[] | undefined,
  known: ReadonlySet<string>,
): { tr: Transaction | null; held: Place | null } {
  const { doc, selection } = state;
  const drawn = key.getState(state)?.squiggles ?? DecorationSet.empty;
  const caret = selection.empty ? selection.head : -1;
  const squiggles: Decoration[] = [];
  let held: Place | null = null;
  doc.forEach((node, pos) => {
    const words = flagged(node);
    if (!words) {
      for (const squiggle of drawn.find(pos, pos + node.nodeSize)) {
        if (!accepts(known, squiggle.spec.word)) squiggles.push(squiggle);
      }
      return;
    }
    for (const word of words) {
      if (accepts(known, word.text)) continue;
      const from = pos + 1 + word.start;
      const to = pos + 1 + word.end;
      if (to === caret) held = { from, to };
      else squiggles.push(Decoration.inline(from, to, SQUIGGLE, { word: word.text }));
    }
  });
  const before = drawn.find();
  const same =
    before.length === squiggles.length &&
    before
      .sort((a, b) => a.from - b.from)
      .every(({ from, to }, i) => from === squiggles[i]?.from && to === squiggles[i]?.to);
  if (same) return { tr: null, held };
  const meta: Meta = { squiggles: DecorationSet.create(doc, squiggles) };
  return { tr: state.tr.setMeta(key, meta), held };
}

export function nextMisspelling(state: EditorState, held: Place | null): Place | null {
  const scope = sceneRange(state);
  if (held && (!scope || (held.from > scope.from && held.to < scope.to))) return held;
  const { selection } = state;
  const squiggles = (key.getState(state)?.squiggles.find(scope?.from, scope?.to) ?? []).sort(
    (a, b) => a.from - b.from,
  );
  return (
    squiggles.find((squiggle) =>
      selection.empty ? squiggle.to >= selection.from : squiggle.from >= selection.to,
    ) ??
    squiggles[0] ??
    null
  );
}
