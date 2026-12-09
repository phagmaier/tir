import { type EditorState, Plugin } from "prosemirror-state";
import type { EditorView } from "prosemirror-view";
import { ELEMENT_TYPES, type ElementType } from "../core/model.ts";
import {
  ELEMENT_KEYS,
  FORMATS,
  type Format,
  type FormatId,
  keyLabel,
  setElementType,
} from "./commands.ts";
import { HISTORY } from "./undo.ts";

/**
 * How Tir names each element: in full, and shorter where the top bar is
 * narrow (prototype piece 5).
 */
export const ELEMENT_NAMES: Readonly<Record<ElementType, readonly [full: string, short: string]>> =
  {
    sceneHeading: ["Scene Heading", "Scene"],
    action: ["Action", "Action"],
    character: ["Character", "Character"],
    parenthetical: ["Parenthetical", "Paren"],
    dialogue: ["Dialogue", "Dialogue"],
    transition: ["Transition", "Transition"],
    shot: ["Shot", "Shot"],
    general: ["General", "General"],
  };

// Icons on a 16-unit grid.
const ICONS = {
  chevron: '<path d="M4.5 6.5 8 10l3.5-3.5"/>',
  check: '<path d="m3.5 8.5 3 3 6-7"/>',
  keyboard:
    '<rect x="1.5" y="3.8" width="13" height="8.6" rx="1.6"/><path d="M4.3 6.6h.1M6.8 6.6h.1M9.2 6.6h.1M11.7 6.6h.1M4.3 9.4h.1M11.7 9.4h.1M6.4 9.4h3.2"/>',
  dual: '<path d="M3.2 3h2.6M1.8 5.8h5.4M1.8 8.4h5.4M1.8 11h3.6M10.2 3h2.6M8.8 5.8h5.4M8.8 8.4h5.4M8.8 11h3.6"/>',
  undo: '<path d="M5.8 3.5 2.8 6.5l3 3"/><path d="M2.8 6.5h6.7a3.5 3.5 0 0 1 0 7H7.5"/>',
  redo: '<path d="m10.2 3.5 3 3-3 3"/><path d="M13.2 6.5H6.5a3.5 3.5 0 0 0 0 7h2"/>',
};

const svg = (shape: string, size: number): string =>
  `<svg viewBox="0 0 16 16" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${shape}</svg>`;

/**
 * The formats the top bar shows (brief, "Elements and keys"). Centre and
 * Page break have their keys and the keyboard shortcuts' rows only: the
 * writer does not use them in a script.
 */
type BarFormatId = Exclude<FormatId, "centred" | "pageBreak">;
const BAR_FORMATS = FORMATS.filter(
  (format): format is Format & { id: BarFormatId } =>
    format.id !== "centred" && format.id !== "pageBreak",
);

/** Each format's face on its button and in the Format menu: a styled letter, or an icon. */
const FACES: Readonly<Record<BarFormatId, string>> = {
  bold: '<span class="format-letter" style="font-weight: 700">B</span>',
  italic: '<span class="format-letter" style="font-style: italic">I</span>',
  underline: '<span class="format-letter" style="text-decoration: underline">U</span>',
  dual: svg(ICONS.dual, 16),
};

/** What a format's tooltip adds to its name, and what it says where the format cannot apply. */
const HINTS: Readonly<
  Partial<Record<BarFormatId, { readonly can: string; readonly cannot: string }>>
> = {
  dual: {
    can: "this speech beside the next",
    cannot: "put the caret in a speech next to another",
  },
};

/** The `aria-keyshortcuts` form of a key in ProseMirror's notation. */
const ariaKeys = (key: string) => keyLabel(key).replace("Ctrl", "Control");

/** A top bar button that leaves focus, and the caret, in the script when clicked. */
function toolButton(title: string, ...keys: readonly string[]): HTMLButtonElement {
  const button = document.createElement("button");
  button.type = "button";
  button.title = title;
  button.setAttribute("aria-keyshortcuts", keys.map(ariaKeys).join(" "));
  button.addEventListener("mousedown", (event) => event.preventDefault());
  return button;
}

function span(className: string, text = ""): HTMLSpanElement {
  const dom = document.createElement("span");
  dom.className = className;
  dom.textContent = text;
  return dom;
}

interface MenuItem {
  readonly label: string;
  readonly key: string;
  readonly face: string;
  readonly checked: boolean;
  /** Why the item cannot apply where the caret is; none when it can. */
  readonly unavailable?: string | undefined;
  run(): void;
}

/**
 * A group's fold button and its menu: where the top bar is too narrow for
 * the group's buttons, CSS shows this one button
 * instead, and its menu lists them with their keys, ending with the
 * keyboard shortcuts. Opened by the mouse, the menu leaves focus in the
 * script; opened by a key, it takes focus, the arrows move round it, and
 * Esc gives focus back to its button. Choosing an item gives focus back to
 * the script.
 */
class FoldMenu {
  readonly trigger = document.createElement("button");
  private readonly menu = document.createElement("div");
  private readonly role: "menuitemradio" | "menuitemcheckbox";
  private readonly items: () => readonly MenuItem[];
  private readonly shortcuts: () => void;
  private readonly toScript: () => void;

  constructor(
    group: HTMLElement,
    id: string,
    label: string,
    role: "menuitemradio" | "menuitemcheckbox",
    items: () => readonly MenuItem[],
    shortcuts: () => void,
    toScript: () => void,
  ) {
    this.role = role;
    this.items = items;
    this.shortcuts = shortcuts;
    this.toScript = toScript;
    this.trigger.type = "button";
    this.trigger.className = "fold";
    this.trigger.setAttribute("aria-haspopup", "menu");
    this.trigger.setAttribute("aria-expanded", "false");
    this.trigger.setAttribute("aria-controls", id);
    this.trigger.addEventListener("mousedown", (event) => event.preventDefault());
    this.trigger.addEventListener("click", (event) => {
      if (this.isOpen) this.close(false);
      // A click by key has no pointer detail.
      else this.open(event.detail === 0);
    });
    this.menu.id = id;
    this.menu.className = "pop fold-menu";
    this.menu.hidden = true;
    this.menu.setAttribute("role", "menu");
    this.menu.setAttribute("aria-label", label);
    this.menu.addEventListener("mousedown", (event) => event.preventDefault());
    this.menu.addEventListener("keydown", this.navigate);
    group.after(this.menu);
  }

  get isOpen(): boolean {
    return !this.menu.hidden;
  }

  private open(byKey: boolean): void {
    const rows = this.items().map((item) => this.row(item));
    const shortcuts = this.row({
      label: "Keyboard shortcuts",
      key: "Mod-/",
      face: svg(ICONS.keyboard, 15),
      checked: false,
      run: this.shortcuts,
    });
    shortcuts.setAttribute("role", "menuitem");
    shortcuts.removeAttribute("aria-checked");
    const rule = document.createElement("hr");
    rule.setAttribute("role", "separator");
    this.menu.replaceChildren(...rows, rule, shortcuts);
    this.menu.hidden = false;
    this.trigger.setAttribute("aria-expanded", "true");
    this.place();
    if (byKey)
      (rows.find((row) => row.getAttribute("aria-checked") === "true") ?? rows[0])?.focus();
    document.addEventListener("pointerdown", this.away, true);
    document.addEventListener("focusin", this.away, true);
    window.addEventListener("keydown", this.escape, true);
    window.addEventListener("resize", this.dismiss);
  }

  /** Closes the menu; with `refocus`, focus goes back to its button. */
  close(refocus: boolean): void {
    if (!this.isOpen) return;
    this.menu.hidden = true;
    this.trigger.setAttribute("aria-expanded", "false");
    document.removeEventListener("pointerdown", this.away, true);
    document.removeEventListener("focusin", this.away, true);
    window.removeEventListener("keydown", this.escape, true);
    window.removeEventListener("resize", this.dismiss);
    if (refocus) this.trigger.focus({ preventScroll: true });
  }

  private row(item: MenuItem): HTMLButtonElement {
    const row = document.createElement("button");
    row.type = "button";
    row.className = "fold-item";
    row.setAttribute("role", this.role);
    row.setAttribute("aria-checked", String(item.checked));
    row.setAttribute("aria-keyshortcuts", ariaKeys(item.key));
    const check = span("fold-check");
    if (item.checked) check.innerHTML = svg(ICONS.check, 14);
    const face = span("fold-face");
    face.innerHTML = item.face;
    const label = span("fold-label", item.label);
    if (item.unavailable) {
      row.setAttribute("aria-disabled", "true");
      label.append(span("fold-note", item.unavailable));
    }
    const key = document.createElement("kbd");
    key.textContent = keyLabel(item.key);
    row.append(check, face, label, key);
    row.addEventListener("click", () => {
      if (item.unavailable) return;
      this.close(false);
      item.run();
    });
    return row;
  }

  /** Under its button, inside the window. */
  private place(): void {
    const { left, bottom } = this.trigger.getBoundingClientRect();
    const rightmost = document.documentElement.clientWidth - this.menu.offsetWidth - 8;
    this.menu.style.left = `${Math.max(8, Math.min(left, rightmost))}px`;
    this.menu.style.top = `${bottom + 6}px`;
  }

  private readonly dismiss = () => this.close(false);

  private readonly away = (event: Event) => {
    if (!(event.target instanceof Node)) return;
    if (this.menu.contains(event.target) || this.trigger.contains(event.target)) return;
    this.close(false);
  };

  // Desk listens on the document in capture; the open menu takes Esc first.
  private readonly escape = (event: KeyboardEvent) => {
    if (event.isComposing || event.key !== "Escape") return;
    event.preventDefault();
    event.stopPropagation();
    const inMenu = this.menu.contains(document.activeElement);
    this.close(inMenu);
    if (!inMenu) this.toScript();
  };

  private readonly navigate = (event: KeyboardEvent) => {
    if (event.isComposing || !(event.target instanceof HTMLButtonElement)) return;
    const rows = [...this.menu.querySelectorAll<HTMLButtonElement>("button")];
    const at = rows.indexOf(event.target);
    let next: number | undefined;
    if (event.key === "ArrowDown") next = at + 1;
    else if (event.key === "ArrowUp") next = at - 1;
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = rows.length - 1;
    else if (event.code === "Tab") this.close(false);
    if (next === undefined) return;
    event.preventDefault();
    rows[(next + rows.length) % rows.length]?.focus();
  };
}

/** The type of the element the selection starts in; none when it starts outside one (select all). */
function currentType(state: EditorState): ElementType | undefined {
  return state.selection.$from.parent.attrs.type;
}

export function historyToolbar(dom: HTMLElement): Plugin {
  let editor: EditorView | undefined;
  const row = span("tool-buttons");
  const buttons = HISTORY.map((step) => {
    const button = toolButton("", ...step.keys);
    button.classList.add("history-step");
    button.innerHTML = svg(ICONS[step.id], 16);
    button.setAttribute("aria-label", step.name);
    button.addEventListener("click", () => {
      if (!editor?.editable || !step.command(editor.state)) return;
      editor.focus();
      step.command(editor.state, editor.dispatch, editor);
    });
    row.append(button);
    return { step, button, can: undefined as boolean | undefined };
  });
  dom.append(row);
  const show = (state: EditorState) => {
    for (const shown of buttons) {
      const can = shown.step.command(state);
      if (can === shown.can) continue;
      const { name, keys } = shown.step;
      if (can) shown.button.removeAttribute("aria-disabled");
      else shown.button.setAttribute("aria-disabled", "true");
      shown.button.title = `${can ? name : `Nothing to ${name.toLowerCase()}`} · ${keys.map(keyLabel).join(", ")}`;
      shown.can = can;
    }
  };
  return new Plugin({
    view(view) {
      editor = view;
      show(view.state);
      return { update: (view) => show(view.state) };
    },
  });
}

/**
 * The top bar's element buttons in `dom`, one for each element type, with the
 * current element's pressed; a click changes the elements the selection
 * touches to its type. Where the bar is narrow, one button names the
 * current element and opens a menu of them. A view plugin, so it follows
 * every selection. ProseMirror makes the plugin's view again for each new
 * state (an opened script), so the buttons get their listeners once, here.
 * `shortcuts` opens the keyboard shortcuts.
 */
export function elementToolbar(dom: HTMLElement, shortcuts: () => void): Plugin {
  const buttons = new Map<ElementType, HTMLButtonElement>();
  let editor: EditorView | undefined;
  const change = (type: ElementType) => {
    // Not while Tir closes, when the script is not editable.
    if (!editor?.editable) return;
    setElementType(type)(editor.state, editor.dispatch);
    editor.focus();
  };
  const row = span("tool-buttons");
  for (const type of ELEMENT_TYPES) {
    const [full, short] = ELEMENT_NAMES[type];
    const key = ELEMENT_KEYS[type];
    const button = toolButton(`${full} · ${keyLabel(key)}`, key);
    button.setAttribute("aria-pressed", "false");
    button.append(span("full", full), span("short", short));
    button.addEventListener("click", () => change(type));
    buttons.set(type, button);
    row.append(button);
  }
  let shown: ElementType | undefined;
  const menu = new FoldMenu(
    dom,
    "element-menu",
    "Element",
    "menuitemradio",
    () =>
      ELEMENT_TYPES.map((type) => ({
        label: ELEMENT_NAMES[type][0],
        key: ELEMENT_KEYS[type],
        face: "",
        checked: type === shown,
        run: () => change(type),
      })),
    shortcuts,
    () => editor?.focus(),
  );
  const named = span("fold-name", "Element");
  menu.trigger.title = "Element · Ctrl+1 to Ctrl+7, Ctrl+0";
  menu.trigger.innerHTML = svg(ICONS.chevron, 14);
  menu.trigger.prepend(named);
  dom.append(row, menu.trigger);

  const show = (state: EditorState) => {
    const type = currentType(state);
    if (type === shown) return;
    if (shown) buttons.get(shown)?.setAttribute("aria-pressed", "false");
    if (type) buttons.get(type)?.setAttribute("aria-pressed", "true");
    named.textContent = type ? ELEMENT_NAMES[type][0] : "Element";
    menu.trigger.setAttribute(
      "aria-label",
      type ? `Element: ${ELEMENT_NAMES[type][0]}` : "Element",
    );
    shown = type;
  };
  return new Plugin({
    view(view) {
      editor = view;
      menu.close(false);
      show(view.state);
      return {
        update(view, previous) {
          show(view.state);
          if (view.state.doc !== previous.doc || !view.state.selection.eq(previous.selection)) {
            menu.close(false);
          }
        },
      };
    },
  });
}

/** A format's tooltip: its name, what it does where that needs saying, and its key. */
function formatTitle(format: (typeof BAR_FORMATS)[number], can: boolean): string {
  const hint = HINTS[format.id];
  const said = hint ? `${format.name}: ${can ? hint.can : hint.cannot}` : format.name;
  return `${said} · ${keyLabel(format.key)}`;
}

/**
 * The top bar's format buttons in `dom` (prototype piece 10): bold, italic
 * and underline, then dual dialogue, each pressed where the selection has
 * it and marked unavailable where its command cannot apply, as Dual
 * dialogue outside a speech. A click applies
 * the format as its key does. Where the bar is narrow, one Format button
 * opens a menu of them. A view plugin, as `elementToolbar` is.
 */
export function formatToolbar(dom: HTMLElement, shortcuts: () => void): Plugin {
  const buttons = new Map<BarFormatId, HTMLButtonElement>();
  let editor: EditorView | undefined;
  const apply = (format: Format) => {
    if (!editor?.editable) return;
    format.command(editor.state, editor.dispatch, editor);
    editor.focus();
  };
  const row = span("tool-buttons");
  for (const format of BAR_FORMATS) {
    // The speech's format after the three styles.
    if (format.id === "dual") row.append(span("tool-rule"));
    const button = toolButton(formatTitle(format, true), format.key);
    button.classList.add("format");
    button.innerHTML = FACES[format.id];
    button.setAttribute("aria-label", format.name);
    button.setAttribute("aria-pressed", "false");
    button.addEventListener("click", () => {
      if (button.getAttribute("aria-disabled") !== "true") apply(format);
    });
    buttons.set(format.id, button);
    row.append(button);
  }
  let state: EditorState | undefined;
  const menu = new FoldMenu(
    dom,
    "format-menu",
    "Format",
    "menuitemcheckbox",
    () =>
      BAR_FORMATS.map((format) => {
        const can = !!state && format.command(state);
        return {
          label: format.name,
          key: format.key,
          face: FACES[format.id],
          checked: !!state && format.active(state),
          unavailable: can ? undefined : (HINTS[format.id]?.cannot ?? "not here"),
          run: () => apply(format),
        };
      }),
    shortcuts,
    () => editor?.focus(),
  );
  menu.trigger.title = "Bold, italic, underline, dual dialogue";
  menu.trigger.innerHTML = svg(ICONS.chevron, 14);
  menu.trigger.prepend(span("fold-name", "Format"));
  dom.append(row, menu.trigger);

  // Each button's last state, so a keystroke writes to the bar only when one changes.
  const shown = new Map<BarFormatId, { active: boolean; can: boolean }>();
  const show = (next: EditorState) => {
    state = next;
    for (const format of BAR_FORMATS) {
      const active = format.active(next);
      const can = format.command(next);
      const was = shown.get(format.id);
      if (was?.active === active && was.can === can) continue;
      const button = buttons.get(format.id) as HTMLButtonElement;
      if (was?.active !== active) button.setAttribute("aria-pressed", String(active));
      if (was?.can !== can) {
        if (can) button.removeAttribute("aria-disabled");
        else button.setAttribute("aria-disabled", "true");
        button.title = formatTitle(format, can);
      }
      shown.set(format.id, { active, can });
    }
  };
  return new Plugin({
    view(view) {
      editor = view;
      menu.close(false);
      show(view.state);
      return {
        update(view, previous) {
          if (view.state.doc !== previous.doc || !view.state.selection.eq(previous.selection)) {
            menu.close(false);
          }
          // Stored marks change with neither: Ctrl+B at the caret.
          if (
            view.state.doc !== previous.doc ||
            view.state.selection !== previous.selection ||
            view.state.storedMarks !== previous.storedMarks
          ) {
            show(view.state);
          }
        },
      };
    },
  });
}
