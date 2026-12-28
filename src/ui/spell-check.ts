import type { Node } from "prosemirror-model";
import { type EditorState, Plugin, TextSelection } from "prosemirror-state";
import type { Decoration, EditorView } from "prosemirror-view";
import { type Word, wordToAdd } from "../core/spelling.ts";
import { el } from "./dom.ts";
import { isReading } from "./editor.ts";
import { elementTypeOf } from "./editor-model.ts";
import { keyLabel, NEXT_MISSPELLING, pressedUntaken } from "./key-records.ts";
import {
  DictionaryWords,
  KnownWords,
  learnedWords,
  type WritersDictionary,
} from "./known-words.ts";
import { landOnMisspelling } from "./landing.ts";
import { errorMessage } from "./messages.ts";
import type { Checker } from "./spell-checker.ts";
import {
  applySpelling,
  drawSquiggles,
  menuAddsWordsWith,
  nextMisspelling,
  openSpellingMenu,
  SQUIGGLE_CLASS,
  squigglesAt,
  squigglesOf,
  squigglesRedrawn,
} from "./spelling.ts";
import { SpellingMenuView } from "./spelling-menu.ts";
import type { Toast } from "./toast.ts";
import { scriptFrame } from "./viewport.ts";

export const SPELL_CHECK_DELAY_MS = 300;

export interface SpellCheckOptions {
  readonly checker: Checker;
  readonly dictionary: WritersDictionary;
  readonly canNavigate: () => boolean;
  readonly showScript: () => void;
  readonly toast: Toast;
  readonly report: (title: string, message: string) => void;
  readonly announce: (text: string) => void;
}

interface Live {
  readonly view: EditorView;
  open(from: number, to: number): void;
  redraw(): void;
  checked(): Promise<void>;
}

const afterBoth = (first: Promise<void>, second: Promise<void>): Promise<void> =>
  Promise.all([first, second]).then(() => {});

class SpellingStatus {
  private readonly element = el("div", "spelling-status");
  private readonly view: EditorView;
  private readonly announce: (text: string) => void;
  private announced: Decoration | undefined;

  constructor(view: EditorView, announce: (text: string) => void) {
    this.view = view;
    this.announce = announce;
    this.element.setAttribute("role", "status");
    this.element.setAttribute("aria-live", "off");
    scriptFrame(view).append(this.element);
  }

  showAtCaret(): void {
    const { state } = this.view;
    const { selection } = state;
    const atTheCaret = selection.empty && this.view.hasFocus() && !isReading(this.view);
    const word = atTheCaret ? squigglesAt(state, selection.head)[0] : undefined;
    if (!word) {
      this.clear();
      return;
    }
    const announced = this.announced;
    if (
      word.from === announced?.from &&
      word.to === announced.to &&
      word.spec.word === announced.spec.word
    ) {
      return;
    }
    this.announced = word;
    const message = `Misspelling: ${word.spec.word}. Press ${keyLabel(NEXT_MISSPELLING.key)} for suggestions.`;
    this.element.textContent = message;
    this.announce(message);
  }

  clear(): void {
    if (!this.announced) return;
    this.announced = undefined;
    this.element.textContent = "";
  }

  remove(): void {
    this.element.remove();
  }
}

export function spellCheck({
  checker,
  dictionary,
  canNavigate,
  showScript,
  toast,
  report,
  announce,
}: SpellCheckOptions): { plugin: Plugin; refreshDictionary: () => Promise<void> } {
  const results = new WeakMap<Node, readonly Word[]>();
  const pending = new WeakSet<Node>();
  let off = false;
  let live: Live | null = null;
  const writers = new DictionaryWords(dictionary, () => live?.redraw());
  const known = new KnownWords(writers);
  const squigglesFor = (state: EditorState) =>
    drawSquiggles(state, (node) => results.get(node), known.in(state));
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
          `Tir could not add “${entry}” to the dictionary: ${errorMessage(error)}`,
        ),
      );
  };
  const onKey = (event: KeyboardEvent) => {
    if (!pressedUntaken(event, NEXT_MISSPELLING) || !live?.view.editable || !canNavigate()) return;
    event.preventDefault();
    const check = live;
    const { view } = check;
    const { doc, selection } = view.state;
    const active = document.activeElement;
    const asPressed = () =>
      live === check &&
      document.activeElement === active &&
      view.state.doc === doc &&
      view.state.selection.eq(selection) &&
      view.editable &&
      canNavigate();
    void check.checked().then(() => {
      if (!asPressed()) return;
      const next = nextMisspelling(view.state, squigglesFor(view.state).held);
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
          const onSquiggle = (event.target as Element | null)?.closest?.(`.${SQUIGGLE_CLASS}`);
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
      let everyCheckAnswered: Promise<void> = Promise.resolve();
      const menu = new SpellingMenuView(
        view,
        (index) => view.editable && applySpelling(index, add)(view.state, view.dispatch),
      );
      const status = new SpellingStatus(view, announce);
      const onFocus = () => {
        queueMicrotask(() => {
          if (!destroyed) status.showAtCaret();
        });
      };
      const onBlur = () => {
        suggestion++;
        status.clear();
      };
      view.dom.addEventListener("focus", onFocus);
      view.dom.addEventListener("blur", onBlur);
      status.showAtCaret();
      const redraw = () => {
        if (destroyed) return;
        const drawn = squigglesFor(view.state);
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
            type: elementTypeOf(node),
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
          everyCheckAnswered = afterBoth(everyCheckAnswered, check);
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
        const selected = view.state.tr.setSelection(TextSelection.create(doc, from, to));
        view.dispatch(landOnMisspelling(selected, { from, to }).scrollIntoView());
        const words = writers.words;
        const stillAsked = () => {
          const { selection } = view.state;
          return (
            !destroyed &&
            request === suggestion &&
            writers.words === words &&
            view.hasFocus() &&
            view.editable &&
            canNavigate() &&
            view.state.doc === doc &&
            selection.from === from &&
            selection.to === to
          );
        };
        checker.suggest(doc.textBetween(from, to), [...learnedWords(view.state)], words).then(
          (options) => {
            if (stillAsked()) openSpellingMenu(from, to, options)(view.state, view.dispatch);
          },
          (error) => console.error("Tir found no spellings:", error),
        );
      };
      const checked = () => {
        if (waiting) refresh();
        return everyCheckAnswered;
      };
      live = { view, open, redraw, checked };
      const stopAddingWords = menuAddsWordsWith(view, add);
      schedule(0);
      return {
        update(next, previous) {
          const moved = !next.state.selection.eq(previous.selection);
          if (next.state.doc !== previous.doc) schedule(SPELL_CHECK_DELAY_MS);
          else if (held && moved) schedule(0);
          menu.update(next);
          if (moved || squigglesRedrawn(previous, next.state)) status.showAtCaret();
        },
        destroy() {
          destroyed = true;
          clearTimeout(waiting);
          menu.destroy();
          view.dom.removeEventListener("focus", onFocus);
          view.dom.removeEventListener("blur", onBlur);
          status.remove();
          stopAddingWords();
          if (live?.view === view) live = null;
        },
      };
    },
  });
  return { plugin, refreshDictionary };
}
