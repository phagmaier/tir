import { isHistoryTransaction } from "prosemirror-history";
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
import type { EditorView } from "prosemirror-view";
import { displayedText, NEXT_ON_RETURN } from "../core/format.ts";
import { isSpoken } from "../core/formatting-check.ts";
import {
  type Source,
  type Suggestion,
  type Suggestions,
  suggest,
  suggestNextSpeaker,
  Tally,
  type Use,
  usesOf,
} from "../core/suggestions.ts";
import { el } from "./dom.ts";
import { elementTypeOf, startElement } from "./editor-model.ts";
import { isAHeldEnter } from "./key-records.ts";
import { type LineAt, ListPopup, lineAt } from "./list-popup.ts";
import { ownStep } from "./undo.ts";
import { scriptOf } from "./viewport.ts";

const MOST_SHOWN = 12;

const KEYS_HINT = "Enter accepts · ↑↓ choose · Esc";

const TITLES: Readonly<Record<Source, string>> = {
  character: "Character",
  extension: "Extension",
  prefix: "Prefix",
  location: "Location",
  time: "Time of day",
  transition: "Transition",
};

interface Open {
  readonly source: Source;
  readonly typedFrom: number;
  readonly typedTo: number;
  readonly suffix: string;
  readonly options: readonly Suggestion[];
  readonly chosen: number;
}

interface State {
  readonly tally: Tally;
  readonly open: Open | null;
}

type Meta = { readonly choose: number } | { readonly close: true };

const key = new PluginKey<State>("autocomplete");

const usesByElement = new WeakMap<Node, Use[]>();

function usesOfElement(node: Node): Use[] {
  let uses = usesByElement.get(node);
  if (!uses) {
    uses = usesOf(elementTypeOf(node), node.textContent);
    usesByElement.set(node, uses);
  }
  return uses;
}

function usesOfElements(doc: Node, from: number, to: number): Use[] {
  const uses: Use[] = [];
  for (let i = from; i < to; i++) uses.push(...usesOfElement(doc.child(i)));
  return uses;
}

const sameUses = (a: readonly Use[], b: readonly Use[]) =>
  a.length === b.length &&
  a.every((use, i) => use.source === b[i]?.source && use.text === b[i].text);

interface ChangedOrAdded {
  readonly index: number;
  readonly was: Node | null;
}

interface Replaced {
  readonly first: number;
  readonly keptAfter: number;
}

function replacedElements(before: Node, after: Node): Replaced {
  const most = Math.min(before.childCount, after.childCount);
  let first = 0;
  while (first < most && before.child(first) === after.child(first)) first++;
  let keptAfter = 0;
  while (
    keptAfter < most - first &&
    before.child(before.childCount - 1 - keptAfter) ===
      after.child(after.childCount - 1 - keptAfter)
  ) {
    keptAfter++;
  }
  return { first, keptAfter };
}

function followEdit(
  tally: Tally,
  before: Node,
  after: Node,
): { tally: Tally; only: ChangedOrAdded | null } {
  const { first, keptAfter } = replacedElements(before, after);
  const removed = usesOfElements(before, first, before.childCount - keptAfter);
  const added = usesOfElements(after, first, after.childCount - keptAfter);
  const inTheirPlace = before.childCount - keptAfter - first;
  const one = after.childCount - keptAfter === first + 1 && inTheirPlace <= 1;
  return {
    tally: sameUses(removed, added) ? tally : tally.with(removed, added),
    only: one ? { index: first, was: inTheirPlace ? before.child(first) : null } : null,
  };
}

const isPlainTyping = (tr: Transaction) =>
  !tr.getMeta("composition") && !tr.getMeta("uiEvent") && !isHistoryTransaction(tr);

const isBlank = (element: Node) => element.textContent.trim() === "";

function opensThePopup(tr: Transaction, only: ChangedOrAdded | null): boolean {
  if (!only || !isPlainTyping(tr)) return false;
  const { selection } = tr;
  if (!selection.empty || selection.$from.index(0) !== only.index) return false;
  const { was } = only;
  const now = tr.doc.child(only.index);
  if (was && elementTypeOf(was) === elementTypeOf(now)) return was.textContent !== now.textContent;
  return isBlank(now);
}

function* sceneCuesAbove(doc: Node, index: number): Generator<string> {
  for (let i = index - 1; i >= 0; i--) {
    const node = doc.child(i);
    const type = elementTypeOf(node);
    if (type === "sceneHeading") return;
    if (type === "character") yield node.textContent;
  }
}

function suggestionsIn(doc: Node, index: number, tally: Tally): Suggestions | null {
  const node = doc.child(index);
  const type = elementTypeOf(node);
  const text = node.textContent;
  if (type === "character" && isBlank(node)) {
    return suggestNextSpeaker(tally, text, sceneCuesAbove(doc, index));
  }
  const found = suggest(tally, type, text, usesOfElement(node), sceneCuesAbove(doc, index));
  return found && { ...found, options: found.options.slice(0, MOST_SHOWN) };
}

function openAtCaret(state: EditorState, tally: Tally): Open | null {
  const { selection } = state;
  if (!(selection instanceof TextSelection) || !selection.empty) return null;
  const { $from } = selection;
  const node = $from.parent;
  if ($from.depth !== 1 || $from.parentOffset !== node.content.size) return null;
  const found = suggestionsIn(state.doc, $from.index(0), tally);
  if (!found) return null;
  return {
    source: found.source,
    typedFrom: $from.start() + found.start,
    typedTo: $from.pos,
    suffix: found.suffix,
    options: found.options,
    chosen: 0,
  };
}

const caretStaysAtTheTypedEnd = (state: EditorState, open: Open) =>
  state.selection.empty && state.selection.head === open.typedTo;

const openIn = (state: EditorState) => key.getState(state)?.open ?? null;

export const autocompleteOpen = (state: EditorState) => openIn(state) !== null;

export function tallyOf(state: EditorState): Tally | undefined {
  return key.getState(state)?.tally;
}

const moveHighlight =
  (by: number): Command =>
  (state, dispatch) => {
    const open = openIn(state);
    if (!open) return false;
    const count = open.options.length;
    dispatch?.(state.tr.setMeta(key, { choose: (open.chosen + by + count) % count }));
    return true;
  };

function startsTheSpeech({ doc }: EditorState, { typedTo }: Open): boolean {
  const $caret = doc.resolve(typedTo);
  const { parent } = $caret;
  const next = doc.maybeChild($caret.index(0) + 1);
  return (
    elementTypeOf(parent) === "character" &&
    isBlank(parent) &&
    !(next && isSpoken({ type: elementTypeOf(next) }))
  );
}

const acceptOption =
  (index: number): Command =>
  (state, dispatch) => {
    const open = openIn(state);
    const option = open?.options[index];
    if (!open || !option) return false;
    if (dispatch) {
      const text = option.text + open.suffix;
      const tr = state.tr.insertText(text, open.typedFrom, open.typedTo);
      const end = open.typedFrom + text.length;
      if (startsTheSpeech(state, open)) startElement(tr, end + 1, NEXT_ON_RETURN.character);
      else tr.setSelection(TextSelection.create(tr.doc, end));
      dispatch(ownStep(tr.scrollIntoView()));
    }
    return true;
  };

const acceptChosen: Command = (state, dispatch, view) => {
  const open = openIn(state);
  return !!open && acceptOption(open.chosen)(state, dispatch, view);
};

export const closeAutocomplete: Command = (state, dispatch) => {
  if (!openIn(state)) return false;
  dispatch?.(state.tr.setMeta(key, { close: true }));
  return true;
};

const tab: Command = (state, dispatch, view) => {
  const open = openIn(state);
  if (open && isBlank(state.doc.resolve(open.typedTo).parent)) return false;
  return acceptChosen(state, dispatch, view);
};

const popupKeys = keydownHandler({
  Enter: acceptChosen,
  "Shift-Enter": acceptChosen,
  Tab: tab,
  "Shift-Tab": tab,
  ArrowDown: moveHighlight(1),
  ArrowUp: moveHighlight(-1),
  Escape: closeAutocomplete,
});

export interface Popup {
  readonly title: string;
  readonly options: readonly Pick<Suggestion, "text" | "uses">[];
  readonly chosen: number;
  readonly ghost: string;
}

function popupFrom(state: EditorState, open: Open): Popup {
  const type = elementTypeOf(state.doc.resolve(open.typedTo).parent);
  const chosen = open.options[open.chosen] as Suggestion;
  return {
    title: TITLES[open.source],
    options: open.options.map(({ text, uses }) => ({ text: displayedText(type, text), uses })),
    chosen: open.chosen,
    ghost: displayedText(type, chosen.rest),
  };
}

export function popupOf(state: EditorState): Popup | null {
  const open = openIn(state);
  return open && popupFrom(state, open);
}

const popupViews = new WeakMap<EditorView, PopupView>();

export const autocomplete: Plugin<State> = new Plugin<State>({
  key,
  state: {
    init: (_config, state) => ({
      tally: Tally.of(
        Array.from({ length: state.doc.childCount }, (_, i) => {
          const node = state.doc.child(i);
          return { type: elementTypeOf(node), text: node.textContent };
        }),
      ),
      open: null,
    }),
    apply(tr, value, _before, state) {
      let { tally } = value;
      let opening = false;
      if (tr.docChanged) {
        const followed = followEdit(tally, tr.before, tr.doc);
        tally = followed.tally;
        opening = opensThePopup(tr, followed.only);
      }
      const meta = tr.getMeta(key) as Meta | undefined;
      let open: Open | null;
      if (meta && "close" in meta) {
        open = null;
      } else if (meta && "choose" in meta) {
        open = value.open && { ...value.open, chosen: meta.choose };
      } else if (tr.docChanged) {
        open = opening ? openAtCaret(state, tally) : null;
      } else {
        open = value.open && caretStaysAtTheTypedEnd(state, value.open) ? value.open : null;
      }
      return open === value.open && tally === value.tally ? value : { tally, open };
    },
  },
  props: {
    handleKeyDown: (view, event) =>
      (isAHeldEnter(event) && autocompleteOpen(view.state)) || popupKeys(view, event),
    handleDOMEvents: {
      blur(view) {
        closeAutocomplete(view.state, view.dispatch);
        return false;
      },
    },
  },
  view(view) {
    const popup = new PopupView(view);
    popupViews.set(view, popup);
    return popup;
  },
});

export function placePopup(view: EditorView): void {
  popupViews.get(view)?.place(view);
}

class PopupView {
  private readonly ghost = el("span", "completion-ghost");
  private readonly list: ListPopup;
  private shown: Open | null = null;

  constructor(view: EditorView) {
    this.ghost.setAttribute("aria-hidden", "true");
    this.ghost.hidden = true;
    this.list = new ListPopup(view, {
      id: "completion",
      className: "completion",
      optionIdPrefix: "completion",
      choose: (index) => acceptOption(index)(view.state, view.dispatch),
    });
    scriptOf(view).append(this.ghost);
  }

  update(view: EditorView): void {
    const open = openIn(view.state);
    if (open === this.shown) return;
    this.shown = open;
    if (!open) {
      this.hide();
      return;
    }
    const popup = popupFrom(view.state, open);
    const caretLine = lineAt(view, open.typedTo, -1);
    this.list.show({
      title: popup.title,
      rows: popup.options.map(({ text, uses }, index) => ({
        option: text,
        aside: index === popup.chosen && uses > 0 ? `used ${uses}×` : undefined,
      })),
      chosen: popup.chosen,
      keysHint: KEYS_HINT,
    });
    this.dressGhost(view.state, open);
    this.ghost.textContent = popup.ghost;
    this.ghost.hidden = false;
    this.position(caretLine);
  }

  place(view: EditorView): void {
    if (this.shown) this.position(lineAt(view, this.shown.typedTo, -1));
  }

  private dressGhost(state: EditorState, open: Open): void {
    const marks = state.storedMarks ?? state.doc.resolve(open.typedTo).marks();
    const has = (name: string) => marks.some((mark) => mark.type.name === name);
    const { style } = this.ghost;
    style.fontWeight = has("bold") ? "700" : "";
    style.fontStyle = has("italic") ? "italic" : "";
    style.textDecoration = has("underline") ? "underline" : "";
  }

  private position(caretLine: LineAt): void {
    const { left, top, zoom, script } = caretLine;
    this.ghost.style.left = `${(left - script.left) / zoom}px`;
    this.ghost.style.top = `${(top - script.top) / zoom}px`;
    this.list.place(caretLine);
  }

  private hide(): void {
    this.ghost.hidden = true;
    this.list.hide();
  }

  destroy(): void {
    this.ghost.remove();
    this.list.destroy();
  }
}
