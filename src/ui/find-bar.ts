import { keydownHandler } from "prosemirror-keymap";
import { type Command, Plugin } from "prosemirror-state";
import type { EditorView } from "prosemirror-view";
import type { FindQuery } from "../core/find.ts";
import { undoKeys } from "./command-records.ts";
import { button, el, type IconName, icon } from "./dom.ts";
import { releaseEscape, takeEscape } from "./escape.ts";
import {
  type FindStatus,
  findAndSelect,
  findNext,
  findPrevious,
  findStatus,
  replaceAll,
  replaceMatch,
  selectedText,
  setFindQuery,
} from "./find.ts";
import {
  FIND_AND_REPLACE,
  type NamedKey,
  NEXT_MATCH,
  PREVIOUS_MATCH,
  pressed,
  REPLACE_MATCH,
  withKeys,
} from "./key-records.ts";
import { suggestionMenu } from "./suggestion-menu.ts";
import type { Toast } from "./toast.ts";
import {
  outOfSightBy,
  scriptCeiling,
  scriptFloor,
  scriptFrame,
  scriptLeftEdge,
} from "./viewport.ts";

function iconButton(name: IconName, title: string, label: string): HTMLButtonElement {
  const dom = button("find-icon-button");
  dom.title = title;
  dom.innerHTML = icon(name, 15);
  dom.setAttribute("aria-label", label);
  return dom;
}

const keyedIconButton = (name: IconName, record: NamedKey): HTMLButtonElement =>
  iconButton(name, withKeys(record.name, record.key), record.name);

function field(label: string): HTMLInputElement {
  const dom = el("input");
  dom.type = "text";
  dom.placeholder = label;
  dom.autocomplete = "off";
  dom.spellcheck = false;
  dom.setAttribute("aria-label", label);
  return dom;
}

const undoKey = keydownHandler(undoKeys);

const loadBanner = () => document.getElementById("sync-banner");

const SEARCH_ONCE_TYPING_PAUSES_MS = 150;
const GAP_BELOW_THE_MATCH_PX = 4;

function countText(status: FindStatus | null): string {
  if (!status) return "";
  if (status.current >= 0) return `${status.current + 1} of ${status.count}`;
  if (status.count === 0) return "No matches";
  return status.count === 1 ? "1 match" : `${status.count} matches`;
}

export function findBar(
  parent: HTMLElement,
  toast: Toast,
): { readonly plugin: Plugin; open(): void } {
  const bar = el("div", "pop find-bar");
  bar.hidden = true;
  bar.setAttribute("role", "search");
  bar.setAttribute("aria-label", "Find and replace");
  const expand = iconButton("right", "", "Replacement");
  expand.classList.add("find-expand");
  const query = field("Find");
  const count = el("span", "find-count");
  count.setAttribute("role", "status");
  const previous = keyedIconButton("up", PREVIOUS_MATCH);
  const next = keyedIconButton("down", NEXT_MATCH);
  const toggle = (text: string, label: string) => {
    const dom = button("", text);
    dom.title = label;
    dom.setAttribute("aria-label", label);
    dom.setAttribute("aria-pressed", "false");
    dom.addEventListener("click", () => {
      dom.setAttribute("aria-pressed", String(!toggledOn(dom)));
      search();
    });
    return dom;
  };
  const toggledOn = (dom: HTMLButtonElement) => dom.getAttribute("aria-pressed") === "true";
  const matchCase = toggle("Aa", "Match case");
  const wholeWord = toggle("Word", "Whole word");
  const close = iconButton("close", "Close · Esc", "Close find");
  const replacement = field("Replace with");
  const replace = button("", "Replace");
  replace.title = withKeys(REPLACE_MATCH.name, REPLACE_MATCH.key);
  const replaceEvery = button("", "Replace all");
  replaceEvery.title = "Replace every match";
  const row = (...children: HTMLElement[]) => {
    const dom = el("div", "find-row");
    dom.append(...children);
    return dom;
  };
  const replacementRow = row(replacement, replace, replaceEvery);
  replacementRow.id = "find-replacement";
  expand.setAttribute("aria-controls", replacementRow.id);
  bar.append(
    row(expand, query, count, previous, next, matchCase, wholeWord, close),
    replacementRow,
  );
  parent.append(bar);
  const showReplacement = (shown: boolean) => {
    replacementRow.hidden = !shown;
    expand.title = `${shown ? "Hide" : "Show"} replacement`;
    expand.setAttribute("aria-expanded", String(shown));
  };
  showReplacement(false);

  let editor: EditorView | undefined;
  let revealedMatchStart: number | null = null;

  const run = (command: Command) => !!editor && command(editor.state, editor.dispatch, editor);
  let pending = 0;
  const cancelPendingSearch = () => {
    clearTimeout(pending);
    pending = 0;
  };
  const searchWith = (command: (findQuery: FindQuery | null) => Command) => {
    cancelPendingSearch();
    run(
      command(
        query.value
          ? { text: query.value, matchCase: toggledOn(matchCase), wholeWord: toggledOn(wholeWord) }
          : null,
      ),
    );
  };
  const search = () => searchWith(findAndSelect);
  const searchSoon = () => {
    clearTimeout(pending);
    pending = window.setTimeout(search, SEARCH_ONCE_TYPING_PAUSES_MS);
  };
  const actRevealingTheMatch = (command: Command) => {
    if (pending) search();
    revealedMatchStart = null;
    return run(command);
  };
  const changeScriptIfEditable = (command: Command) =>
    !!editor?.editable && actRevealingTheMatch(command);
  const putTheBarInItsPlace = () => {
    bar.style.top = "";
  };
  const hide = () => {
    bar.hidden = true;
    putTheBarInItsPlace();
    revealedMatchStart = null;
    cancelPendingSearch();
    releaseEscape(escaped);
    removeEventListener("scroll", followTheMatchWhileMoved);
    const banner = loadBanner();
    if (banner) layoutMoved.unobserve(banner);
  };
  const shut = () => {
    if (bar.hidden) return;
    hide();
    run(setFindQuery(null));
    editor?.focus();
  };
  const inScriptWithoutItsOwnEscape = (target: Node) =>
    !!editor?.dom.contains(target) && !suggestionMenu(editor.state);
  const escaped = (event: KeyboardEvent) => {
    const target = event.target as Node;
    if (!bar.contains(target) && !inScriptWithoutItsOwnEscape(target)) return false;
    shut();
    return true;
  };
  const open = (view: EditorView) => {
    const selected = selectedText(view.state);
    if (selected !== null) query.value = selected;
    if (bar.hidden) {
      bar.hidden = false;
      takeEscape(escaped);
      addEventListener("scroll", followTheMatchWhileMoved, { passive: true });
      const banner = loadBanner();
      if (banner) layoutMoved.observe(banner);
    }
    query.focus();
    query.select();
    search();
  };
  const currentMatch = (view: EditorView) =>
    view.dom.querySelector(".find-current")?.getBoundingClientRect();
  const barAndBanner = () =>
    [bar, loadBanner()].flatMap((dom) => dom?.getBoundingClientRect() ?? []);
  const isUnderTheBar = ({ top, bottom, left, right }: DOMRect, across = 0) =>
    barAndBanner().some(
      (covered) =>
        top < covered.bottom &&
        bottom > covered.top &&
        left - across < covered.right &&
        right - across > covered.left,
    );
  const moveTheBarOffTheMatch = (view: EditorView) => {
    putTheBarInItsPlace();
    const match = currentMatch(view);
    if (match && isUnderTheBar(match)) {
      bar.style.top = `${match.bottom + GAP_BELOW_THE_MATCH_PX}px`;
    }
  };
  const followTheMatchWhileMoved = () => {
    if (editor && bar.style.top) moveTheBarOffTheMatch(editor);
  };
  const revealTheMatchIfHidden = (view: EditorView) => {
    putTheBarInItsPlace();
    const match = currentMatch(view);
    if (!match) return;
    const { top, bottom, left, right } = match;
    const floor = scriptFloor();
    const { clientWidth } = document.documentElement;
    const across = outOfSightBy(left, right, scriptLeftEdge(), clientWidth);
    const hidden = isUnderTheBar(match, across) || top < scriptCeiling() || bottom > floor;
    const lowest = Math.max(...barAndBanner().map((covered) => covered.bottom));
    const toTheMiddleBelowTheBar = (top + bottom - lowest - floor) / 2;
    const down = hidden ? toTheMiddleBelowTheBar : 0;
    if (across || down) scrollBy(across, down);
    moveTheBarOffTheMatch(view);
  };
  const layoutMoved = new ResizeObserver(() => {
    if (editor) moveTheBarOffTheMatch(editor);
  });
  const show = (view: EditorView) => {
    const status = findStatus(view.state);
    const text = countText(status);
    if (count.textContent !== text) count.textContent = text;
    const at = status && status.current >= 0 ? view.state.selection.from : null;
    if (at !== null && at !== revealedMatchStart && !bar.hidden) revealTheMatchIfHidden(view);
    revealedMatchStart = at;
  };

  const searchBeforeAClickInTheScriptMovesItsCaret = () => {
    if (pending) search();
  };
  expand.addEventListener("click", () => {
    const shown = !!replacementRow.hidden;
    showReplacement(shown);
    (shown ? replacement : query).focus();
    if (editor) (shown ? revealTheMatchIfHidden : moveTheBarOffTheMatch)(editor);
  });
  query.addEventListener("input", searchSoon);
  query.addEventListener("blur", searchBeforeAClickInTheScriptMovesItsCaret);
  previous.addEventListener("click", () => actRevealingTheMatch(findPrevious));
  next.addEventListener("click", () => actRevealingTheMatch(findNext));
  close.addEventListener("click", shut);
  replace.addEventListener("click", () => changeScriptIfEditable(replaceMatch(replacement.value)));
  replaceEvery.addEventListener("click", () => {
    if (!editor?.editable) return;
    if (pending) search();
    const replaced = findStatus(editor.state)?.count;
    if (run(replaceAll(replacement.value))) toast(`Replaced ${replaced} · one Undo reverses it`);
  });
  bar.addEventListener("keydown", (event) => {
    if (!editor || event.isComposing) return;
    const inQuery = event.target === query;
    if (inQuery && pressed(event, NEXT_MATCH)) {
      event.preventDefault();
      actRevealingTheMatch(findNext);
    } else if (inQuery && pressed(event, PREVIOUS_MATCH)) {
      event.preventDefault();
      actRevealingTheMatch(findPrevious);
    } else if (event.target === replacement && pressed(event, REPLACE_MATCH)) {
      event.preventDefault();
      changeScriptIfEditable(replaceMatch(replacement.value));
    } else if (pressed(event, FIND_AND_REPLACE)) {
      event.preventDefault();
      query.focus();
      query.select();
    } else if (
      event.target instanceof HTMLButtonElement &&
      editor.editable &&
      undoKey(editor, event)
    ) {
      event.preventDefault();
    }
  });

  const plugin = new Plugin({
    props: {
      handleKeyDown: keydownHandler({
        [FIND_AND_REPLACE.key]: (_state, _dispatch, view) => {
          if (view) open(view);
          return true;
        },
      }),
    },
    view(view) {
      editor = view;
      hide();
      show(view);
      const pages = scriptFrame(view).parentElement as HTMLElement;
      const canvas = pages.parentElement as HTMLElement;
      layoutMoved.observe(pages);
      layoutMoved.observe(canvas, { box: "border-box" });
      return {
        update: show,
        destroy() {
          layoutMoved.disconnect();
          editor = undefined;
        },
      };
    },
  });
  return {
    plugin,
    open() {
      if (editor) open(editor);
    },
  };
}
