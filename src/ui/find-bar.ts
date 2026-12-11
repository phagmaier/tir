/**
 * The find bar (brief, "Find and replace"; prototype piece 5), under the
 * top bar's right end. Ctrl+F in the script opens it with its query
 * selected, or with the script's selection as the query when that lies on
 * one line of one element. Typing finds as it goes, from the selection,
 * once the typing pauses; Enter and Shift+Enter in the query go to the
 * next and previous match, Enter in the replacement replaces, and Esc goes
 * back to the script with the current match selected. On the bar's
 * buttons, Ctrl+Z and the redo keys undo and redo the script, so one
 * Ctrl+Z after Replace all reverses it; in its fields they undo the
 * field's typing.
 *
 * The bar is in the top bar, so it shows and hides with it: in focus mode
 * while it holds focus or the pointer reveals the top bar, and not over the
 * Projects screen.
 */

import { keydownHandler } from "prosemirror-keymap";
import { type Command, Plugin } from "prosemirror-state";
import type { EditorView } from "prosemirror-view";
import { popupOf } from "./autocomplete.ts";
import { button, el, type IconName, icon } from "./dom.ts";
import {
  findNext,
  findPrevious,
  findStatus,
  replaceAll,
  replaceMatch,
  selectedText,
  setFindQuery,
} from "./find.ts";
import { spellingMenu } from "./spelling.ts";
import { scriptFloor } from "./status-bar.ts";
import type { Toast } from "./toast.ts";
import { undoKeys } from "./undo.ts";

function iconButton(name: IconName, title: string, label: string): HTMLButtonElement {
  const dom = button("find-icon-button");
  dom.title = title;
  dom.innerHTML = icon(name, 15);
  dom.setAttribute("aria-label", label);
  return dom;
}

function field(label: string): HTMLInputElement {
  const dom = el("input");
  dom.type = "text";
  dom.autocomplete = "off";
  dom.spellcheck = false;
  dom.setAttribute("aria-label", label);
  return dom;
}

const undoKey = keydownHandler(undoKeys);

/** The count beside the query: the current match's place, or how many there are. */
function countText(status: { count: number; current: number } | null): string {
  if (!status) return "";
  if (status.current >= 0) return `${status.current + 1} of ${status.count}`;
  if (status.count === 0) return "No matches";
  return status.count === 1 ? "1 match" : `${status.count} matches`;
}

/**
 * Adds the find bar to `parent`, the top bar: the plugin gives it the
 * editor and Ctrl+F, and `open` opens it as Ctrl+F does, for the top bar's
 * Find button. `toast` reports Replace all.
 */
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
  const previous = iconButton("up", "Previous match · Shift+Enter", "Previous match");
  const next = iconButton("down", "Next match · Enter", "Next match");
  const toggle = (text: string, label: string) => {
    const dom = button("find-toggle", text);
    dom.title = label;
    dom.setAttribute("aria-label", label);
    dom.setAttribute("aria-pressed", "false");
    dom.addEventListener("click", () => {
      dom.setAttribute("aria-pressed", String(!pressed(dom)));
      search();
    });
    return dom;
  };
  const pressed = (dom: HTMLButtonElement) => dom.getAttribute("aria-pressed") === "true";
  const matchCase = toggle("Aa", "Match case");
  const wholeWord = toggle("Word", "Whole word");
  const close = iconButton("close", "Close · Esc", "Close find");
  const replacement = field("Replace with");
  const replace = button("find-action", "Replace");
  replace.title = "Replace this match · Enter";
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
  // Where the current match started when last brought into view.
  let revealed: number | null = null;

  const run = (command: Command) => !!editor && command(editor.state, editor.dispatch, editor);
  // Typing in the query searches once the typing pauses: a short query's
  // thousands of highlights take a long script a noticeable time to draw
  // (findings, "Editor"), which each keystroke would wait for.
  let pending = 0;
  const search = (select = true) => {
    clearTimeout(pending);
    pending = 0;
    run(
      setFindQuery(
        query.value
          ? { text: query.value, matchCase: pressed(matchCase), wholeWord: pressed(wholeWord) }
          : null,
        select,
      ),
    );
  };
  const searchSoon = () => {
    clearTimeout(pending);
    pending = window.setTimeout(search, 150);
  };
  /**
   * Runs `command` for the query as it stands, finding it first if a search
   * is waiting, and brings the current match into view after it, even when
   * it was already current, as the only match is.
   */
  const act = (command: Command) => {
    if (pending) search();
    revealed = null;
    return run(command);
  };
  // Replacing, and undoing on the bar's buttons, change the script: never
  // while it is not editable, as while Tir closes.
  const change = (command: Command) => !!editor?.editable && act(command);
  const hide = () => {
    bar.hidden = true;
    revealed = null;
    clearTimeout(pending);
    pending = 0;
    window.removeEventListener("keydown", onEscape, true);
  };
  const shut = () => {
    if (bar.hidden) return;
    hide();
    run(setFindQuery(null));
    editor?.focus();
  };
  // Desk captures keys on the document. Close Find before leaving focus
  // mode, but let suggestions in the script handle their own Escape first.
  const onEscape = (event: KeyboardEvent) => {
    if (event.key !== "Escape" || event.isComposing || event.defaultPrevented) return;
    if (parent.querySelector('[aria-expanded="true"]')) return;
    const { target } = event;
    if (!(target instanceof Node)) return;
    if (
      !bar.contains(target) &&
      (!editor?.dom.contains(target) || popupOf(editor.state) || spellingMenu(editor.state))
    ) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    shut();
  };
  const open = (view: EditorView) => {
    const selected = selectedText(view.state);
    if (selected !== null) query.value = selected;
    if (bar.hidden) {
      bar.hidden = false;
      window.addEventListener("keydown", onEscape, true);
    }
    query.focus();
    query.select();
    search();
  };
  // Scrolls the current match into view, to the window's middle, when the
  // bars or the window's edges hide any of it.
  const reveal = (view: EditorView) => {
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
    if (at !== null && at !== revealed && !bar.hidden) reveal(view);
    revealed = at;
  };

  query.addEventListener("input", searchSoon);
  // A search still waiting runs from the selection before a click in the
  // script moves it, so the click's caret stays.
  query.addEventListener("blur", () => {
    if (pending) search();
  });
  previous.addEventListener("click", () => act(findPrevious));
  next.addEventListener("click", () => act(findNext));
  close.addEventListener("click", shut);
  replace.addEventListener("click", () => change(replaceMatch(replacement.value)));
  replaceEvery.addEventListener("click", () => {
    if (!editor?.editable) return;
    if (pending) search();
    const replaced = findStatus(editor.state)?.count;
    if (run(replaceAll(replacement.value))) toast(`Replaced ${replaced} · one Undo reverses it`);
  });
  bar.addEventListener("keydown", (event) => {
    if (!editor || event.isComposing) return;
    const plain = !event.ctrlKey && !event.altKey && !event.metaKey;
    if (plain && event.key === "Enter" && event.target === query) {
      event.preventDefault();
      act(event.shiftKey ? findPrevious : findNext);
    } else if (plain && !event.shiftKey && event.key === "Enter" && event.target === replacement) {
      event.preventDefault();
      change(replaceMatch(replacement.value));
    } else if (
      event.ctrlKey &&
      !event.shiftKey &&
      !event.altKey &&
      event.key.toLowerCase() === "f"
    ) {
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
        "Mod-f": (_state, _dispatch, view) => {
          if (view) open(view);
          return true;
        },
      }),
    },
    view(view) {
      // ProseMirror makes this view again for each new state, an opened
      // script, which finds nothing: the bar closes with the script it
      // searched. The DOM's listeners were added once, above.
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
      if (pending) search(false);
    },
  };
}
