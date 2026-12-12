import { keydownHandler } from "prosemirror-keymap";
import { type Command, Plugin } from "prosemirror-state";
import type { EditorView } from "prosemirror-view";
import type { FindQuery } from "../core/find.ts";
import { popupOf } from "./autocomplete.ts";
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
import { spellingMenu } from "./spelling.ts";
import type { Toast } from "./toast.ts";
import { scriptFloor } from "./viewport.ts";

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
  dom.autocomplete = "off";
  dom.spellcheck = false;
  dom.setAttribute("aria-label", label);
  return dom;
}

const undoKey = keydownHandler(undoKeys);

const SEARCH_ONCE_TYPING_PAUSES_MS = 150;

function countText(status: FindStatus | null): string {
  if (!status) return "";
  if (status.current >= 0) return `${status.current + 1} of ${status.count}`;
  if (status.count === 0) return "No matches";
  return status.count === 1 ? "1 match" : `${status.count} matches`;
}

export function findBar(
  parent: HTMLElement,
  toast: Toast,
): { readonly plugin: Plugin; open(): void; flushQuery(): void } {
  const bar = el("div", "pop find-bar");
  bar.hidden = true;
  bar.setAttribute("role", "search");
  bar.setAttribute("aria-label", "Find and replace");
  const query = field("Find");
  const count = el("span", "find-count");
  count.setAttribute("role", "status");
  const previous = keyedIconButton("up", PREVIOUS_MATCH);
  const next = keyedIconButton("down", NEXT_MATCH);
  const toggle = (text: string, label: string) => {
    const dom = button("find-toggle", text);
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
  const replace = button("find-action", "Replace");
  replace.title = withKeys(REPLACE_MATCH.name, REPLACE_MATCH.key);
  const replaceEvery = button("find-action", "Replace all");
  replaceEvery.title = "Replace every match";
  const rowIcon = (name: IconName) => {
    const dom = el("span", "find-icon");
    dom.innerHTML = icon(name, 15);
    return dom;
  };
  const row = (...children: HTMLElement[]) => {
    const dom = el("div", "find-row");
    dom.append(...children);
    return dom;
  };
  bar.append(
    row(rowIcon("query"), query, count, previous, next, matchCase, wholeWord, close),
    row(rowIcon("swap"), replacement, replace, replaceEvery),
  );
  parent.append(bar);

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
  const searchKeepingTheSelection = () => searchWith(setFindQuery);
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
  const hide = () => {
    bar.hidden = true;
    revealedMatchStart = null;
    cancelPendingSearch();
    releaseEscape(escaped);
  };
  const shut = () => {
    if (bar.hidden) return;
    hide();
    run(setFindQuery(null));
    editor?.focus();
  };
  const inScriptWithoutItsOwnEscape = (target: Node) =>
    !!editor?.dom.contains(target) && !popupOf(editor.state) && !spellingMenu(editor.state);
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
    }
    query.focus();
    query.select();
    search();
  };
  const centreTheMatchIfHidden = (view: EditorView) => {
    const hit = view.dom.querySelector(".find-current");
    if (!hit) return;
    const { top, bottom, left, right } = hit.getBoundingClientRect();
    if (
      top < bar.getBoundingClientRect().bottom ||
      bottom > scriptFloor() ||
      left < 0 ||
      right > document.documentElement.clientWidth
    ) {
      hit.scrollIntoView({ block: "center", inline: "nearest" });
    }
  };
  const show = (view: EditorView) => {
    const status = findStatus(view.state);
    const text = countText(status);
    if (count.textContent !== text) count.textContent = text;
    const at = status && status.current >= 0 ? view.state.selection.from : null;
    if (at !== null && at !== revealedMatchStart && !bar.hidden) centreTheMatchIfHidden(view);
    revealedMatchStart = at;
  };

  const searchBeforeAClickInTheScriptMovesItsCaret = () => {
    if (pending) search();
  };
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
      return {
        update: show,
        destroy() {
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
    flushQuery() {
      if (pending) searchKeepingTheSelection();
    },
  };
}
