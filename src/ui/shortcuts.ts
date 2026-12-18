import { ELEMENT_TYPES } from "../core/model.ts";
import { ELEMENT_FLOW, ELEMENTS, FORMATS, HISTORY } from "./command-records.ts";
import { Dialog } from "./dialog.ts";
import { button, el } from "./dom.ts";
import {
  BACK_TO_THE_SCRIPT,
  BOOKMARK,
  CUT_COPY_PASTE,
  FIND_AND_REPLACE,
  FOCUS_MODE,
  GO_BACK,
  GO_TO_PAGE,
  GO_TO_SCENE,
  type KeyGroup,
  type KeyRecord,
  keyLabel,
  MOVE_SCENE,
  type NamedKey,
  NEXT_FORMATTING_FINDING,
  NEXT_MATCH,
  NEXT_MISSPELLING,
  NEXT_REGION,
  NEXT_SCENE,
  PASSAGE_NOTE,
  PREVIOUS_MATCH,
  PREVIOUS_REGION,
  PREVIOUS_SCENE,
  PROJECTS,
  READ_ALOUD,
  READING_MODE,
  REPLACE_MATCH,
  SAVE_NOW,
  SELECT_ALL,
  SHORTCUTS_SHEET,
  STOP_READING_ALOUD,
  SUGGESTION_KEYS,
  TYPEWRITER_SCROLLING,
  ZOOM_IN,
  ZOOM_OUT,
} from "./key-records.ts";

interface Group {
  readonly heading: string;
  readonly shortcuts: readonly KeyGroup[];
}

const named = ({ name, key }: NamedKey): KeyGroup => ({ name, keys: [key] });

const together = (name: string, ...records: readonly KeyRecord[]): KeyGroup => ({
  name,
  keys: records.map(({ key }) => key),
});

const COLUMNS: readonly (readonly Group[])[] = [
  [
    {
      heading: "Elements",
      shortcuts: [
        ...ELEMENT_TYPES.map((type) => named(ELEMENTS[type])),
        ...ELEMENT_FLOW.map(named),
      ],
    },
  ],
  [
    { heading: "Format", shortcuts: FORMATS.map(named) },
    {
      heading: "Editing",
      shortcuts: [...HISTORY, CUT_COPY_PASTE, named(SELECT_ALL), ...SUGGESTION_KEYS],
    },
    { heading: "Reading aloud", shortcuts: [named(READ_ALOUD), named(STOP_READING_ALOUD)] },
  ],
  [
    {
      heading: "Finding",
      shortcuts: [
        named(FIND_AND_REPLACE),
        together("Next, previous match", NEXT_MATCH, PREVIOUS_MATCH),
        named(REPLACE_MATCH),
        named(GO_TO_PAGE),
        named(GO_TO_SCENE),
        together("Previous, next scene", PREVIOUS_SCENE, NEXT_SCENE),
        named(MOVE_SCENE),
        named(GO_BACK),
        named(BOOKMARK),
        named(PASSAGE_NOTE),
        named(NEXT_MISSPELLING),
        named(NEXT_FORMATTING_FINDING),
      ],
    },
    {
      heading: "Window",
      shortcuts: [
        named(PROJECTS),
        named(SAVE_NOW),
        together("Zoom in, zoom out", ZOOM_IN, ZOOM_OUT),
        named(FOCUS_MODE),
        named(READING_MODE),
        named(TYPEWRITER_SCROLLING),
        together("Round the bars and the script", NEXT_REGION, PREVIOUS_REGION),
        named(BACK_TO_THE_SCRIPT),
        named(SHORTCUTS_SHEET),
      ],
    },
  ],
];

function shortcutRow({ name, keys }: KeyGroup): HTMLElement {
  const row = el("div", "shortcut");
  const labels = el("dd");
  keys.forEach((key, i) => {
    if (i > 0) labels.append(" ");
    labels.append(el("kbd", "", keyLabel(key)));
  });
  row.append(el("dt", "", name), labels);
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
        if (
          back instanceof HTMLElement &&
          back.isConnected &&
          !back.closest("#pages .script-editor")
        ) {
          back.focus({ preventScroll: true });
          if (document.activeElement === back) return;
        }
        toScript();
      },
    });
    const title = el("h2", "", SHORTCUTS_SHEET.name);
    title.id = "shortcuts-title";
    const close = button("shortcuts-close", "Close");
    close.addEventListener("click", () => this.dialog.close());
    const columns = el("div", "shortcuts-columns");
    columns.append(...COLUMNS.map(groupColumn));
    this.dialog.element.append(title, close, columns);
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
