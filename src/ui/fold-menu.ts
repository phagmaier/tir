import type { EditorState } from "prosemirror-state";
import { button, el, icon, keepFocusInTheScript } from "./dom.ts";
import {
  ariaKeyShortcuts,
  isAHeldEnter,
  keyLabel,
  type ProseMirrorKey,
  SHORTCUTS_SHEET,
} from "./key-records.ts";
import { moveFocusAmong, Popover, placeWithinWindow, UP_DOWN_HOME_AND_END } from "./popover.ts";

export interface FoldItem {
  readonly label: string;
  readonly key?: ProseMirrorKey;
  readonly face?: string;
  readonly checked: boolean;
  readonly whyUnavailable?: string | undefined;
  run(): void;
}

export interface FoldGroup {
  readonly name: string;
  readonly items: () => readonly FoldItem[];
}

export interface FoldMenuOptions {
  readonly id: string;
  readonly name: string;
  readonly title: string;
  readonly role: "menuitemradio" | "menuitemcheckbox";
  readonly items: () => readonly FoldItem[];
  readonly group?: FoldGroup;
  readonly shortcuts?: () => void;
  readonly toScript: () => void;
}

const clickedByKey = (event: MouseEvent) => event.detail === 0;

export class FoldMenu {
  readonly trigger = button("fold");
  private readonly shownName: HTMLElement;
  private readonly menu = el("div", "pop fold-menu");
  private readonly popover = new Popover(this.menu, {
    closesOn: ["pointerdown", "focusin"],
    onResize: "close",
    place: placeWithinWindow,
    escape: () => {
      if (!this.closeGivingBackFocus()) this.options.toScript();
    },
    refocus: (trigger) => {
      if (this.openedFromTheScript) this.options.toScript();
      else trigger.focus({ preventScroll: true });
    },
    closedFromOutside: () => {
      const focusIsLeftInTheMenu = this.menu.contains(document.activeElement);
      if (this.openedFromTheScript && focusIsLeftInTheMenu) this.options.toScript();
    },
  });
  private openedFromTheScript = false;
  private readonly options: FoldMenuOptions;

  constructor(group: HTMLElement, options: FoldMenuOptions) {
    this.options = options;
    this.shownName = el("span", "fold-name", options.name);
    this.trigger.title = options.title;
    this.trigger.innerHTML = icon("down", 14);
    this.trigger.prepend(this.shownName);
    this.trigger.setAttribute("aria-haspopup", "menu");
    this.trigger.setAttribute("aria-expanded", "false");
    this.trigger.setAttribute("aria-controls", options.id);
    keepFocusInTheScript(this.trigger);
    this.trigger.addEventListener("click", (event) => {
      if (this.popover.isOpen) {
        this.closeGivingBackFocus();
        return;
      }
      this.openedFromTheScript = false;
      const rows = this.open();
      if (clickedByKey(event)) focusTheCheckedRow(rows);
    });
    this.menu.id = options.id;
    this.menu.setAttribute("role", "menu");
    this.menu.setAttribute("aria-label", options.name);
    keepFocusInTheScript(this.menu);
    this.menu.addEventListener("keydown", (event) => {
      if (event.isComposing) return;
      if (event.code === "Tab") this.leaveByTab(event);
      else if (isAHeldEnter(event)) event.preventDefault();
      else moveFocusAmong([...this.menu.querySelectorAll("button")], event, UP_DOWN_HOME_AND_END);
    });
    group.after(this.menu);
  }

  showChoice(choice: string | undefined, label?: string): void {
    const { name } = this.options;
    this.shownName.textContent = choice ?? name;
    this.trigger.setAttribute("aria-label", label ?? (choice ? `${name}: ${choice}` : name));
  }

  openFromTheScript(): void {
    this.openedFromTheScript = true;
    focusTheCheckedRow(this.open());
  }

  close(): void {
    this.popover.close(false);
  }

  closeAsTheScriptMoves(next: EditorState, previous: EditorState): void {
    if (next.doc !== previous.doc || !next.selection.eq(previous.selection)) this.close();
  }

  closeGivingBackFocus(): boolean {
    const hadFocus = this.menu.contains(document.activeElement);
    this.popover.close(hadFocus);
    return hadFocus;
  }

  private leaveByTab(event: KeyboardEvent): void {
    if (!this.openedFromTheScript) {
      this.close();
      return;
    }
    event.preventDefault();
    this.closeGivingBackFocus();
  }

  private open(): HTMLButtonElement[] {
    const { items, group, shortcuts } = this.options;
    const rows = items().map((item) => this.itemRow(item));
    this.menu.replaceChildren(...rows);
    if (group) this.menu.append(separator(), this.groupOf(group));
    if (shortcuts) this.menu.append(separator(), this.shortcutsRow(shortcuts));
    this.popover.open(this.trigger);
    scrollToShow(this.menu, rows.find(isChecked));
    return rows;
  }

  private groupOf({ name, items }: FoldGroup): HTMLElement {
    const group = el("div", "fold-group");
    group.setAttribute("role", "group");
    group.setAttribute("aria-label", name);
    const heading = el("div", "fold-heading", name);
    heading.setAttribute("aria-hidden", "true");
    group.append(heading, ...items().map((item) => this.itemRow(item)));
    return group;
  }

  private itemRow(item: FoldItem): HTMLButtonElement {
    const row = this.row(item);
    row.setAttribute("role", this.options.role);
    row.setAttribute("aria-checked", String(item.checked));
    return row;
  }

  private shortcutsRow(run: () => void): HTMLButtonElement {
    const row = this.row({
      label: SHORTCUTS_SHEET.name,
      key: SHORTCUTS_SHEET.key,
      face: icon("keyboard", 15),
      checked: false,
      run,
    });
    row.setAttribute("role", "menuitem");
    return row;
  }

  private row(item: FoldItem): HTMLButtonElement {
    const row = button("fold-item");
    const check = el("span", "fold-check");
    if (item.checked) check.innerHTML = icon("check", 14);
    row.append(check);
    if (item.face !== undefined) {
      const face = el("span", "fold-face");
      face.innerHTML = item.face;
      row.append(face);
    }
    const label = el("span", "fold-label", item.label);
    if (item.whyUnavailable) {
      row.setAttribute("aria-disabled", "true");
      label.append(el("span", "fold-note", item.whyUnavailable));
    }
    row.append(label);
    if (item.key) {
      row.setAttribute("aria-keyshortcuts", ariaKeyShortcuts(item.key));
      row.append(el("kbd", "", keyLabel(item.key)));
    }
    row.addEventListener("click", () => {
      if (item.whyUnavailable) return;
      this.closeGivingBackFocus();
      item.run();
    });
    return row;
  }
}

function separator(): HTMLElement {
  const rule = el("hr");
  rule.setAttribute("role", "separator");
  return rule;
}

const isChecked = (row: HTMLElement) => row.getAttribute("aria-checked") === "true";

function scrollToShow(menu: HTMLElement, row: HTMLElement | undefined): void {
  if (row) menu.scrollTop = row.offsetTop + row.offsetHeight - menu.clientHeight;
}

function focusTheCheckedRow(rows: readonly HTMLButtonElement[]): void {
  (rows.find(isChecked) ?? rows[0])?.focus();
}
