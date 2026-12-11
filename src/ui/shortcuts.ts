import { ELEMENT_TYPES } from "../core/model.ts";
import {
  ELEMENT_FLOW,
  ELEMENTS,
  FORMATS,
  HISTORY,
  keyLabel,
  type ProseMirrorKey,
  SHORTCUTS_SHEET,
} from "./command-records.ts";
import { Dialog } from "./dialog.ts";
import { button, el } from "./dom.ts";

interface Shortcut {
  readonly name: string;
  readonly keyLabels: readonly string[];
}

interface Group {
  readonly heading: string;
  readonly shortcuts: readonly Shortcut[];
}

const recorded = ({ name, key }: { name: string; key: ProseMirrorKey }): Shortcut => ({
  name,
  keyLabels: [keyLabel(key)],
});

const COLUMNS: readonly (readonly Group[])[] = [
  [
    {
      heading: "Elements",
      shortcuts: [
        ...ELEMENT_TYPES.map((type) => recorded(ELEMENTS[type])),
        ...ELEMENT_FLOW.map(recorded),
      ],
    },
  ],
  [
    { heading: "Format", shortcuts: FORMATS.map(recorded) },
    {
      heading: "Editing",
      shortcuts: [
        ...HISTORY.map(({ name, keys }) => ({ name, keyLabels: keys.map(keyLabel) })),
        { name: "Cut, copy, paste", keyLabels: ["Ctrl+X", "Ctrl+C", "Ctrl+V"] },
        { name: "Select the whole script", keyLabels: ["Ctrl+A"] },
        { name: "Accept a suggestion", keyLabels: ["Enter", "Tab"] },
        { name: "Accept with Shift", keyLabels: ["Shift+Enter", "Shift+Tab"] },
        { name: "Close suggestions", keyLabels: ["Esc"] },
      ],
    },
  ],
  [
    {
      heading: "Finding",
      shortcuts: [
        { name: "Find and replace", keyLabels: ["Ctrl+F"] },
        { name: "Next, previous match", keyLabels: ["Enter", "Shift+Enter"] },
        { name: "Go to page", keyLabels: ["Ctrl+G"] },
        { name: "Next misspelling and its spellings", keyLabels: ["F7"] },
        { name: "Next formatting finding", keyLabels: ["F8"] },
      ],
    },
    {
      heading: "Window",
      shortcuts: [
        { name: "Projects", keyLabels: ["Ctrl+O"] },
        { name: "Save now", keyLabels: ["Ctrl+S"] },
        { name: "Zoom in, zoom out", keyLabels: ["Ctrl+=", "Ctrl+−"] },
        { name: "Focus mode", keyLabels: ["Ctrl+Shift+F"] },
        { name: "Round the bars and the script", keyLabels: ["F6", "Shift+F6"] },
        { name: "Back to the script", keyLabels: ["Esc"] },
        recorded(SHORTCUTS_SHEET),
      ],
    },
  ],
];

function shortcutRow({ name, keyLabels }: Shortcut): HTMLElement {
  const row = el("div", "shortcut");
  const keys = el("dd");
  keyLabels.forEach((label, i) => {
    if (i > 0) keys.append(" ");
    keys.append(el("kbd", "", label));
  });
  row.append(el("dt", "", name), keys);
  return row;
}

function groupColumn(groups: readonly Group[]): HTMLElement {
  const column = el("div");
  for (const { heading, shortcuts } of groups) {
    const list = el("dl");
    list.append(...shortcuts.map(shortcutRow));
    column.append(el("h3", "", heading), list);
  }
  return column;
}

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
    const title = el("h2", "", SHORTCUTS_SHEET.name);
    title.id = "shortcuts-title";
    const close = button("shortcuts-close", "Close");
    close.addEventListener("click", () => this.dialog.close());
    const head = el("div", "shortcuts-head");
    head.append(title, close);
    const columns = el("div", "shortcuts-columns");
    columns.append(...COLUMNS.map(groupColumn));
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
