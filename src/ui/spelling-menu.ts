import type { EditorState } from "prosemirror-state";
import type { EditorView } from "prosemirror-view";
import { displayedText } from "../core/format.ts";
import { wordToAdd } from "../core/spelling.ts";
import { elementTypeOf } from "./editor-model.ts";
import { type ListNote, type ListOption, ListPopup, lineAt } from "./list-popup.ts";
import { type SpellingMenu, spellingMenu } from "./spelling.ts";

export function placeSpellingMenu(view: EditorView): void {
  menus.get(view)?.place(view);
}

const menus = new WeakMap<EditorView, SpellingMenuView>();

const SPELLING = "Spelling";
const MENU_KEYS_HINT = "Enter chooses · ↑↓ · Esc";

function menuRows(state: EditorState, menu: SpellingMenu): (ListOption | ListNote)[] {
  const type = elementTypeOf(state.doc.resolve(menu.from).parent);
  const added = `Add “${displayedText(type, wordToAdd(menu.word))}” to dictionary`;
  return [
    ...menu.options.map((option) => ({ option: displayedText(type, option) })),
    ...(menu.options.length ? [] : [{ note: "No suggestions", className: "spelling-none" }]),
    { option: added, className: "spelling-add" },
  ];
}

export class SpellingMenuView {
  private readonly list: ListPopup;
  private shown: SpellingMenu | null = null;

  constructor(view: EditorView, choose: (index: number) => void) {
    this.list = new ListPopup(view, {
      id: "spelling-menu",
      className: "completion spelling-menu",
      optionIdPrefix: "spelling",
      label: SPELLING,
      choose,
    });
    menus.set(view, this);
  }

  update(view: EditorView): void {
    const menu = spellingMenu(view.state);
    if (menu === this.shown) return;
    const forAnotherWord = menu?.from !== this.shown?.from || menu?.to !== this.shown?.to;
    this.shown = menu;
    if (!menu) {
      this.list.hide();
      return;
    }
    this.list.show({
      title: SPELLING,
      rows: menuRows(view.state, menu),
      chosen: menu.chosen,
      keysHint: MENU_KEYS_HINT,
    });
    if (forAnotherWord) this.place(view);
  }

  place(view: EditorView): void {
    if (this.shown) this.list.place(lineAt(view, this.shown.from, 1));
  }

  destroy(): void {
    this.list.destroy();
  }
}
