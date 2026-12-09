/**
 * The keyboard shortcuts sheet: every key Tir has, grouped and opened by
 * the top bar's keyboard button, the Element and Format
 * menus, and Ctrl+/. The element, format, undo and redo keys come from the
 * records the keymap is built from, so the sheet names the keys that work. A modal
 * dialog: Esc, a click outside it or its close button closes it, and focus
 * goes back where it was.
 */
import { ELEMENT_TYPES } from "../core/model.ts";
import { ELEMENT_KEYS, FORMATS, keyLabel } from "./commands.ts";
import { ELEMENT_NAMES } from "./toolbar.ts";
import { HISTORY } from "./undo.ts";

/** What a key does, and its keys: either of several, as Redo's. */
type Row = readonly [what: string, keys: readonly string[]];
type Group = readonly [heading: string, rows: readonly Row[]];

/** The sheet's groups, column by column, each key recorded in brief, "Elements and keys". */
export const SHORTCUTS: readonly (readonly Group[])[] = [
  [
    [
      "Elements",
      [
        ...ELEMENT_TYPES.map(
          (type): Row => [ELEMENT_NAMES[type][0], [keyLabel(ELEMENT_KEYS[type])]],
        ),
        ["New element after this one", ["Enter"]],
        ["Change an empty element", ["Tab"]],
      ],
    ],
  ],
  [
    ["Format", FORMATS.map((format): Row => [format.name, [keyLabel(format.key)]])],
    [
      "Editing",
      [
        ...HISTORY.map((step): Row => [step.name, step.keys.map(keyLabel)]),
        ["Cut, copy, paste", ["Ctrl+X", "Ctrl+C", "Ctrl+V"]],
        ["Select the whole script", ["Ctrl+A"]],
        ["Accept a suggestion", ["Enter", "Tab"]],
        ["Accept with Shift", ["Shift+Enter", "Shift+Tab"]],
        ["Close suggestions", ["Esc"]],
      ],
    ],
  ],
  [
    [
      "Finding",
      [
        ["Find and replace", ["Ctrl+F"]],
        ["Next, previous match", ["Enter", "Shift+Enter"]],
        ["Go to page", ["Ctrl+G"]],
        ["Next misspelling and its spellings", ["F7"]],
        ["Next formatting finding", ["F8"]],
      ],
    ],
    [
      "Window",
      [
        ["Projects", ["Ctrl+O"]],
        ["Save now", ["Ctrl+S"]],
        ["Zoom in, zoom out", ["Ctrl+=", "Ctrl+−"]],
        ["Focus mode", ["Ctrl+Shift+F"]],
        ["Round the bars and the script", ["F6", "Shift+F6"]],
        ["Back to the script", ["Esc"]],
        ["Keyboard shortcuts", ["Ctrl+/"]],
      ],
    ],
  ],
];

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className = "",
  text = "",
): HTMLElementTagNameMap[K] {
  const dom = document.createElement(tag);
  if (className) dom.className = className;
  if (text) dom.textContent = text;
  return dom;
}

export class ShortcutsSheet {
  private readonly dialog = el("dialog", "dialog shortcuts");
  private readonly toScript: () => void;
  private returnTo: Element | null = null;

  /** `toScript` gives focus back to the script, for a sheet opened from it. */
  constructor(toScript: () => void) {
    this.toScript = toScript;
    const title = el("h2", "", "Keyboard shortcuts");
    title.id = "shortcuts-title";
    const close = el("button", "shortcuts-close", "Close");
    close.type = "button";
    close.addEventListener("click", () => this.dialog.close());
    const head = el("div", "shortcuts-head");
    head.append(title, close);
    const columns = el("div", "shortcuts-columns");
    for (const groups of SHORTCUTS) {
      const column = el("div");
      for (const [heading, rows] of groups) {
        const list = el("dl");
        for (const [what, keys] of rows) {
          const row = el("div", "shortcut");
          const named = el("dd");
          keys.forEach((key, i) => {
            if (i > 0) named.append(" ");
            named.append(el("kbd", "", key));
          });
          row.append(el("dt", "", what), named);
          list.append(row);
        }
        column.append(el("h3", "", heading), list);
      }
      columns.append(column);
    }
    this.dialog.setAttribute("aria-labelledby", title.id);
    this.dialog.append(head, columns);
    // A click on the dimmed window around the sheet closes it.
    this.dialog.addEventListener("click", (event) => {
      if (event.target !== this.dialog) return;
      const { left, right, top, bottom } = this.dialog.getBoundingClientRect();
      const { clientX: x, clientY: y } = event;
      if (x < left || x > right || y < top || y > bottom) this.dialog.close();
    });
    this.dialog.addEventListener("close", () => {
      window.removeEventListener("keydown", this.escape, true);
      const back = this.returnTo;
      this.returnTo = null;
      if (back instanceof HTMLElement && back.isConnected && !back.closest(".script-editor")) {
        back.focus({ preventScroll: true });
      } else {
        this.toScript();
      }
    });
    document.body.append(this.dialog);
  }

  get open(): boolean {
    return this.dialog.open;
  }

  /** Opens the sheet, or closes it when open, as Ctrl+/ does. */
  toggle(): void {
    if (this.dialog.open) {
      this.dialog.close();
      return;
    }
    this.returnTo = document.activeElement;
    this.dialog.showModal();
    window.addEventListener("keydown", this.escape, true);
  }

  // Desk listens on the document in capture, where Esc would leave focus
  // mode; the open sheet takes Esc first.
  private readonly escape = (event: KeyboardEvent) => {
    if (event.isComposing || event.key !== "Escape") return;
    event.preventDefault();
    event.stopPropagation();
    this.dialog.close();
  };
}
