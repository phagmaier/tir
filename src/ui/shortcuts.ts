import { ELEMENT_TYPES } from "../core/model.ts";
import { ELEMENT_KEYS, FORMATS, keyLabel } from "./commands.ts";
import { Dialog } from "./dialog.ts";
import { button, el } from "./dom.ts";
import { ELEMENT_NAMES } from "./toolbar.ts";
import { HISTORY } from "./undo.ts";

type Row = readonly [what: string, keys: readonly string[]];
type Group = readonly [heading: string, rows: readonly Row[]];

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

export class ShortcutsSheet {
  private readonly dialog: Dialog;
  private returnTo: Element | null = null;

  constructor(toScript: () => void) {
    this.dialog = new Dialog("dialog shortcuts", "shortcuts-title", {
      closed: () => {
        const back = this.returnTo;
        this.returnTo = null;
        if (back instanceof HTMLElement && back.isConnected && !back.closest(".script-editor")) {
          back.focus({ preventScroll: true });
        } else {
          toScript();
        }
      },
    });
    const title = el("h2", "", "Keyboard shortcuts");
    title.id = "shortcuts-title";
    const close = button("shortcuts-close", "Close");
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
    this.dialog.element.append(head, columns);
    document.body.append(this.dialog.element);
  }

  get open(): boolean {
    return this.dialog.open;
  }

  toggle(): void {
    if (this.dialog.open) {
      this.dialog.close();
      return;
    }
    this.returnTo = document.activeElement;
    this.dialog.showModal();
  }
}
