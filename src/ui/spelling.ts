/**
 * Spell check (brief, "Spell check"). The dictionary is a worker's
 * (`spell-checker.ts`): after a pause in typing, `spellCheck` sends it the
 * elements it has not checked, each a node, which any change replaces, and
 * draws a squiggle under each misspelled word it finds, unless the script's
 * names and locations or the writer's dictionary know it. Between checks,
 * typing only maps the squiggles, so a keystroke never waits for the
 * dictionary (findings, "Spell check"). A word the caret ends is not marked
 * until the caret leaves it: it may still be being typed.
 *
 * A right click on a squiggle, or F7, which goes to the next, selects the
 * word and opens a menu of spellings, then "Add to dictionary". Its keys
 * are this plugin's, ahead of the screenplay's: the arrows choose, Enter or
 * Tab takes the highlighted row and Esc closes it. A spelling replaces the
 * word as an undo step of its own.
 *
 * The squiggles are decorations and the menu sits in the script's frame, so
 * neither reaches the document, the clipboard or an export.
 */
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
import { ELEMENT_FORMATS } from "../core/format.ts";
import { capitals } from "../core/layout.ts";
import type { ElementType } from "../core/model.ts";
import { accepts, fold, type Word, wordSet, wordToAdd } from "../core/spelling.ts";
import type { Tally } from "../core/suggestions.ts";
import { tallyOf } from "./autocomplete.ts";
import { schema } from "./editor-model.ts";
import { changedRange, ROW_PX } from "./projection.ts";
import { sceneRange } from "./scene-focus.ts";
import type { Checker } from "./spell-checker.ts";
import { scriptFloor } from "./status-bar.ts";
import { ownStep } from "./undo.ts";

/** The menu for a misspelled word: its spellings, then "Add to dictionary". */
export interface SpellingMenu {
  /** The word, which the selection covers while the menu is open. */
  readonly from: number;
  readonly to: number;
  readonly word: string;
  readonly options: readonly string[];
  /** The highlighted row: a spelling, or `options.length` for "Add to dictionary". */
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
const MISSPELLED = { class: "misspelled" };
/** The pause in typing after which the elements typed in are checked. */
export const SPELL_CHECK_DELAY_MS = 300;

/** What adds a word to the writer's dictionary, for each editor that can. */
const adders = new WeakMap<EditorView, (word: string) => void>();

/**
 * `squiggles` after `tr`: each moves with its word, and goes when its word
 * is no longer what it marked, as when a spelling replaces it or a letter
 * is typed or deleted in it, until the next check. Typing just before or
 * after a word keeps its squiggle. Only the squiggles where `tr` changed
 * the script are read, so a Replace all of many matches stays one pass.
 */
function follow(squiggles: DecorationSet, tr: Transaction): DecorationSet {
  const next = squiggles.map(tr.mapping, tr.doc);
  const changed = changedRange(tr);
  if (!changed) return next;
  const stale = next
    .find(changed.from, changed.to)
    // A word is never across a line break: one an element splits is stale too.
    .filter(({ from, to, spec }) => tr.doc.textBetween(from, to, "\n") !== spec.word);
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
        // Any edit, or the selection leaving the word, closes the menu.
        if (tr.docChanged || from !== menu.from || to !== menu.to) menu = null;
      }
      return squiggles === value.squiggles && menu === value.menu ? value : { squiggles, menu };
    },
  },
  props: {
    decorations: (state) => key.getState(state)?.squiggles ?? null,
    handleKeyDown(view, event) {
      const menu = spellingMenu(view.state);
      if (!menu || event.ctrlKey || event.altKey || event.metaKey || view.composing) return false;
      const rows = menu.options.length + 1;
      const choose = (chosen: number) => {
        view.dispatch(view.state.tr.setMeta(key, { choose: chosen } satisfies Meta));
        return true;
      };
      switch (event.shiftKey ? "" : event.key) {
        case "ArrowDown":
          return choose((menu.chosen + 1) % rows);
        case "ArrowUp":
          return choose((menu.chosen + rows - 1) % rows);
        case "Enter":
        case "Tab":
          return applySpelling(menu.chosen, adders.get(view))(view.state, view.dispatch);
        case "Escape":
          return closeSpellingMenu(view.state, view.dispatch);
        default:
          return false;
      }
    },
    handleDOMEvents: {
      blur(view) {
        closeSpellingMenu(view.state, view.dispatch);
        return false;
      },
    },
  },
});

/** The open spelling menu, if any. */
export function spellingMenu(state: EditorState): SpellingMenu | null {
  return key.getState(state)?.menu ?? null;
}

/** The squiggles under the misspelled words. */
export function squigglesOf(state: EditorState): readonly Decoration[] {
  return (key.getState(state)?.squiggles ?? DecorationSet.empty).find();
}

/** Selects the word from `from` to `to` and opens the menu of its `options` and "Add to dictionary". */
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

/**
 * Takes the menu's row `index`: a spelling replaces the word, with the
 * formats of its first letter, as an undo step of its own, the caret after
 * it; the last row closes the menu and hands the word to `add`.
 */
export function applySpelling(index: number, add?: (word: string) => void): Command {
  return (state, dispatch) => {
    const menu = spellingMenu(state);
    if (!menu || index < 0 || index > menu.options.length) return false;
    if (!dispatch) return true;
    const option = menu.options[index];
    if (option === undefined) {
      add?.(menu.word);
      dispatch(state.tr.setMeta(key, { menu: null } satisfies Meta));
      return true;
    }
    const { from, to } = menu;
    const marks = state.doc.resolve(from).marksAcross(state.doc.resolve(to)) ?? [];
    // Named in `uiEvent`, as find's replacements are: not typing, so no autocomplete popup.
    const tr = state.tr.setMeta("uiEvent", "spelling");
    tr.replaceWith(from, to, schema.text(option, marks));
    tr.setSelection(TextSelection.create(tr.doc, from + option.length));
    dispatch(ownStep(tr.scrollIntoView()));
    return true;
  };
}

const learnedByTally = new WeakMap<Tally, Set<string>>();

/** Every word of the script's character names and locations, folded (`fold`). */
export function learnedWords(state: EditorState): ReadonlySet<string> {
  const tally = tallyOf(state);
  if (!tally) return new Set();
  let learned = learnedByTally.get(tally);
  if (!learned) {
    learned = wordSet([...tally.entries("character").keys(), ...tally.entries("location").keys()]);
    learnedByTally.set(tally, learned);
  }
  return learned;
}

/** A word's place in the script. */
export interface Place {
  readonly from: number;
  readonly to: number;
}

/**
 * Draws the squiggles for `state`: under each word `flagged` gives for an
 * element that `known` does not accept, but the word the caret ends, which
 * is `held`. An element not checked yet keeps the squiggles it has, but for
 * a word `known` now accepts, as one just added to the dictionary. The
 * transaction is null when the squiggles would be those already drawn.
 */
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
      else squiggles.push(Decoration.inline(from, to, MISSPELLED, { word: word.text }));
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

/**
 * The misspelling F7 goes to: the word the caret ends, `held`, which has no
 * squiggle yet; else the squiggle the caret is in, or the first after the
 * selection; from the last, the first. Null when there is none.
 */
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

/** The writer's own words, in the library, which spell check accepts beside the dictionary's. */
export interface WritersDictionary {
  read(): Promise<readonly string[]>;
  add(word: string): Promise<void>;
}

/** Orders local additions and reads so a reload replaces, rather than mixes with, old words. */
export class DictionaryWords {
  private readonly dictionary: WritersDictionary;
  private readonly changed: () => void;
  private pending = Promise.resolve();
  private entries: readonly string[] = [];

  constructor(dictionary: WritersDictionary, changed: () => void) {
    this.dictionary = dictionary;
    this.changed = changed;
  }

  get words(): readonly string[] {
    return this.entries;
  }

  reload(): Promise<void> {
    return this.update(() => this.dictionary.read());
  }

  add(word: string): Promise<void> {
    return this.update(async () => {
      await this.dictionary.add(word);
      return this.entries.includes(word) ? this.entries : [...this.entries, word];
    });
  }

  private update(read: () => Promise<readonly string[]>): Promise<void> {
    const next = this.pending.then(async () => {
      const words = await read();
      if (words === this.entries) return;
      this.entries = words;
      this.changed();
    });
    this.pending = next.catch(() => {});
    return next;
  }
}

/** What the open editor's spell check does at another's asking: the menu's add, a redraw. */
interface Live {
  readonly view: EditorView;
  open(from: number, to: number): void;
  redraw(): void;
  /** Checks what is waiting for a pause now, and resolves once every check sent has answered. */
  checked(): Promise<unknown>;
}

/**
 * Checks the script after each pause in typing, draws the squiggles, and
 * opens the spelling menu on a right click or F7. `announce` speaks a
 * finding at the caret; `report` shows failures and `toast` other feedback.
 */
export function spellCheck(
  checker: Checker,
  dictionary: WritersDictionary,
  canNavigate: () => boolean,
  showScript: () => void,
  toast: (text: string) => void,
  report: (title: string, message: string) => void,
  announce: (text: string) => void,
): { plugin: Plugin; refreshDictionary: () => Promise<void> } {
  // Kept for every editor state the window shows: ProseMirror makes the
  // plugin's view again for each, and elements are nodes, never changed.
  const results = new WeakMap<Node, readonly Word[]>();
  const pending = new WeakSet<Node>();
  let off = false;
  let live: Live | null = null;
  const writers = new DictionaryWords(dictionary, () => live?.redraw());
  let known: { learned: ReadonlySet<string>; words: readonly string[]; all: Set<string> } | null =
    null;
  const knownIn = (state: EditorState) => {
    const learned = learnedWords(state);
    const words = writers.words;
    if (known?.learned !== learned || known.words !== words) {
      const all = new Set(learned);
      for (const word of words) all.add(fold(word));
      known = { learned, words, all };
    }
    return known.all;
  };
  const refreshDictionary = () => writers.reload();
  void refreshDictionary().catch((error) =>
    console.error("Tir could not read the writer's dictionary:", error),
  );
  const add = (word: string) => {
    const entry = wordToAdd(word);
    void writers
      .add(entry)
      .catch((error) =>
        report(
          "Not added to the dictionary",
          `Tir could not add “${entry}” to the dictionary: ${error instanceof Error ? error.message : String(error)}`,
        ),
      );
  };
  const onKey = (event: KeyboardEvent) => {
    if (
      event.key !== "F7" ||
      event.defaultPrevented ||
      event.isComposing ||
      event.ctrlKey ||
      event.altKey ||
      event.metaKey ||
      event.shiftKey ||
      !live?.view.editable ||
      !canNavigate()
    ) {
      return;
    }
    event.preventDefault();
    const check = live;
    const { view } = check;
    const { doc, selection } = view.state;
    const active = document.activeElement;
    // The word just typed may wait for its check. Don't jump after the
    // writer changes focus, the selection, or the draft.
    void check.checked().then(() => {
      if (
        live !== check ||
        document.activeElement !== active ||
        view.state.doc !== doc ||
        !view.state.selection.eq(selection) ||
        !view.editable ||
        !canNavigate()
      ) {
        return;
      }
      const { held } = drawSquiggles(view.state, (node) => results.get(node), knownIn(view.state));
      const next = nextMisspelling(view.state, held);
      if (!next) {
        toast(off ? "Spell check is off" : "No misspellings");
        return;
      }
      showScript();
      view.focus();
      check.open(next.from, next.to);
    });
  };
  window.addEventListener("keydown", onKey);

  const plugin = new Plugin({
    props: {
      handleDOMEvents: {
        contextmenu(view, event) {
          // Only on a squiggle itself: off a line's end the nearest place may be in one.
          const onSquiggle = (event.target as Element | null)?.closest?.(".misspelled");
          const at = onSquiggle && view.posAtCoords({ left: event.clientX, top: event.clientY });
          const hit =
            at && squigglesOf(view.state).find(({ from, to }) => from <= at.pos && at.pos <= to);
          if (!hit || live?.view !== view || !view.editable) return false;
          event.preventDefault();
          view.focus();
          live.open(hit.from, hit.to);
          return true;
        },
      },
    },
    view(view) {
      let waiting = 0;
      let held = false;
      let destroyed = false;
      let suggestion = 0;
      // Settles once every check sent so far has answered.
      let answered: Promise<unknown> = Promise.resolve();
      const menu = new MenuView(
        view,
        (index) => view.editable && applySpelling(index, add)(view.state, view.dispatch),
      );
      // Keep the finding in the accessibility tree. WebKitGTK does not
      // announce live-region changes, so the native window speaks it instead.
      const status = document.createElement("div");
      status.className = "spelling-status";
      status.setAttribute("role", "status");
      status.setAttribute("aria-live", "off");
      view.dom.parentElement?.parentElement?.append(status);
      let announced: Decoration | undefined;
      const clearAnnouncement = () => {
        if (!announced) return;
        announced = undefined;
        status.textContent = "";
      };
      const announceAtCaret = () => {
        const { selection } = view.state;
        const head = selection.head;
        const word =
          selection.empty && view.hasFocus()
            ? key.getState(view.state)?.squiggles.find(head, head)[0]
            : undefined;
        if (!word) {
          clearAnnouncement();
          return;
        }
        if (
          word.from === announced?.from &&
          word.to === announced.to &&
          word.spec.word === announced.spec.word
        ) {
          return;
        }
        announced = word;
        const message = `Misspelling: ${word.spec.word}. Press F7 for suggestions.`;
        status.textContent = message;
        announce(message);
      };
      const onFocus = () => {
        // A jump focuses the script before moving the caret. Announcing
        // synchronously here would speak the word the jump is leaving.
        queueMicrotask(() => {
          if (!destroyed) announceAtCaret();
        });
      };
      const onBlur = () => {
        suggestion++;
        clearAnnouncement();
      };
      view.dom.addEventListener("focus", onFocus);
      view.dom.addEventListener("blur", onBlur);
      announceAtCaret();
      const redraw = () => {
        if (destroyed) return;
        const drawn = drawSquiggles(view.state, (node) => results.get(node), knownIn(view.state));
        held = drawn.held !== null;
        if (drawn.tr) view.dispatch(drawn.tr);
      };
      const refresh = () => {
        clearTimeout(waiting);
        waiting = 0;
        const unchecked: Node[] = [];
        view.state.doc.forEach((node) => {
          if (results.has(node) || pending.has(node)) return;
          unchecked.push(node);
          pending.add(node);
        });
        if (unchecked.length && !off) {
          const elements = unchecked.map((node) => ({
            type: node.attrs.type as ElementType,
            text: node.textContent,
          }));
          const check = checker.check(elements).then(
            (words) => {
              unchecked.forEach((node, i) => {
                results.set(node, words[i] ?? []);
                pending.delete(node);
              });
              redraw();
            },
            (error) => {
              off = true;
              console.error("Tir's spell check failed:", error);
              toast("Spell check is off: it could not check the script");
            },
          );
          // Resolving to nothing, so each check holds no array of those before.
          answered = Promise.all([answered, check]).then(() => {});
        }
        redraw();
      };
      const schedule = (ms: number) => {
        clearTimeout(waiting);
        waiting = window.setTimeout(refresh, ms);
      };
      const open = (from: number, to: number) => {
        const request = ++suggestion;
        const { doc } = view.state;
        view.dispatch(
          view.state.tr.setSelection(TextSelection.create(doc, from, to)).scrollIntoView(),
        );
        const words = writers.words;
        checker.suggest(doc.textBetween(from, to), [...learnedWords(view.state)], words).then(
          (options) => {
            const { selection } = view.state;
            // Open only for the latest request, in the focused script
            // and on the word as it was asked about, still selected.
            if (
              destroyed ||
              request !== suggestion ||
              writers.words !== words ||
              !view.hasFocus() ||
              !view.editable ||
              !canNavigate() ||
              view.state.doc !== doc ||
              selection.from !== from ||
              selection.to !== to
            ) {
              return;
            }
            openSpellingMenu(from, to, options)(view.state, view.dispatch);
          },
          (error) => console.error("Tir found no spellings:", error),
        );
      };
      const checked = () => {
        if (waiting) refresh();
        return answered;
      };
      live = { view, open, redraw, checked };
      adders.set(view, add);
      // The script as it opens is checked at once.
      schedule(0);
      return {
        update(next, previous) {
          const moved = !next.state.selection.eq(previous.selection);
          if (next.state.doc !== previous.doc) schedule(SPELL_CHECK_DELAY_MS);
          else if (held && moved) schedule(0);
          menu.update(next);
          if (moved || key.getState(next.state)?.squiggles !== key.getState(previous)?.squiggles) {
            announceAtCaret();
          }
        },
        destroy() {
          destroyed = true;
          clearTimeout(waiting);
          menu.destroy(view);
          view.dom.removeEventListener("focus", onFocus);
          view.dom.removeEventListener("blur", onBlur);
          status.remove();
          adders.delete(view);
          if (live?.view === view) live = null;
        },
      };
    },
  });
  return { plugin, refreshDictionary };
}

/** Moves the open spelling menu to its word's place in the current layout, as after a zoom. */
export function placeSpellingMenu(view: EditorView): void {
  menus.get(view)?.place(view);
}

const menus = new WeakMap<EditorView, MenuView>();

/**
 * The menu, below the word's line, or above it when the window has no room
 * below, in the script's frame, which the zoom does not scale, as
 * autocomplete's popup is. The editable element names its highlighted row
 * as its active descendant, for a screen reader, as the popup does.
 */
class MenuView {
  private readonly list = document.createElement("div");
  private shown: SpellingMenu | null = null;
  /** Counts the menus drawn, so each draws its rows under new ids. */
  private drawn = 0;

  constructor(view: EditorView, choose: (index: number) => void) {
    this.list.className = "completion spelling-menu";
    this.list.id = "spelling-menu";
    this.list.setAttribute("role", "listbox");
    this.list.setAttribute("aria-label", "Spelling");
    this.list.hidden = true;
    // Pressing a row would take focus, and the selection, from the editor.
    this.list.addEventListener("mousedown", (event) => event.preventDefault());
    this.list.addEventListener("click", (event) => {
      const row = (event.target as HTMLElement).closest<HTMLElement>("[data-index]");
      if (row) choose(Number(row.dataset.index));
    });
    view.dom.parentElement?.parentElement?.append(this.list);
    menus.set(view, this);
  }

  update(view: EditorView): void {
    const menu = spellingMenu(view.state);
    if (menu === this.shown) return;
    // Only a menu for another word moves: choosing a row redraws it in place.
    const moved = menu?.from !== this.shown?.from || menu?.to !== this.shown?.to;
    this.shown = menu;
    if (!menu) {
      this.list.hidden = true;
      this.unname(view);
      return;
    }
    const type = view.state.doc.resolve(menu.from).parent.attrs.type as ElementType;
    const shown = ELEMENT_FORMATS[type].capitals ? capitals : (text: string) => text;
    const drawn = ++this.drawn;
    const row = (className: string, text: string, index?: number) => {
      const dom = document.createElement("div");
      dom.className = className;
      const span = document.createElement("span");
      span.textContent = text;
      dom.append(span);
      if (index !== undefined) {
        dom.id = `spelling-${drawn}-${index}`;
        dom.dataset.index = String(index);
        dom.setAttribute("role", "option");
        dom.setAttribute("aria-selected", String(index === menu.chosen));
      }
      return dom;
    };
    this.list.replaceChildren(
      row("completion-title", "Spelling"),
      ...menu.options.map((option, index) => row("completion-option", shown(option), index)),
      ...(menu.options.length ? [] : [row("spelling-none", "No suggestions")]),
      row(
        "completion-option spelling-add",
        `Add “${shown(wordToAdd(menu.word))}” to dictionary`,
        menu.options.length,
      ),
      row("completion-keys", "Enter chooses · ↑↓ · Esc"),
    );
    // Named once the row is in the page, so a screen reader finds it.
    view.dom.setAttribute("aria-controls", this.list.id);
    view.dom.setAttribute("aria-activedescendant", `spelling-${drawn}-${menu.chosen}`);
    this.list.hidden = false;
    if (moved) this.place(view);
  }

  /** Below the word's line from its first letter, or above it when only that fits in the window. */
  place(view: EditorView): void {
    const menu = this.shown;
    const frame = this.list.parentElement;
    const script = view.dom.parentElement;
    if (!menu || !frame || !script) return;
    const start = view.coordsAtPos(menu.from, 1);
    const box = frame.getBoundingClientRect();
    const zoom = script.getBoundingClientRect().width / script.offsetWidth || 1;
    const row = ROW_PX * zoom;
    const top = (start.top + start.bottom - row) / 2;
    const { offsetWidth: width, offsetHeight: height } = this.list;
    const below = top + row + 4;
    const above = top - 4 - height;
    const y = below + height > scriptFloor() && above >= 0 ? above : below;
    const x = Math.max(0, Math.min(start.left, document.documentElement.clientWidth - width - 4));
    this.list.style.top = `${y - box.top}px`;
    this.list.style.left = `${x - box.left}px`;
  }

  destroy(view: EditorView): void {
    this.unname(view);
    this.list.remove();
  }

  /** Takes the menu's row from the editable element, unless the popup's has replaced it. */
  private unname(view: EditorView): void {
    if (view.dom.getAttribute("aria-controls") !== this.list.id) return;
    view.dom.removeAttribute("aria-controls");
    view.dom.removeAttribute("aria-activedescendant");
  }
}
