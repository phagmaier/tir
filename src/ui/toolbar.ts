import { keydownHandler } from "prosemirror-keymap";
import { type EditorState, Plugin } from "prosemirror-state";
import type { EditorView } from "prosemirror-view";
import { ELEMENT_TYPES, type ElementType } from "../core/model.ts";
import { autocompleteOpen } from "./autocomplete.ts";
import { ELEMENTS, FORMATS, type Format, type FormatId, HISTORY } from "./command-records.ts";
import { caretInEmptyElement, setElementType } from "./commands.ts";
import { button, el, icon, keepFocusInTheScript, markAvailable } from "./dom.ts";
import { isReading } from "./editor.ts";
import { elementTypeOf } from "./editor-model.ts";
import { FoldMenu } from "./fold-menu.ts";
import {
  ariaKeyShortcuts,
  isAHeldEnter,
  keyLabel,
  type ProseMirrorKey,
  withKeys,
} from "./key-records.ts";

const FACES = {
  bold: '<span class="format-letter" style="font-weight: 700">B</span>',
  italic:
    '<span class="format-letter" style="font: italic 600 round(18px * var(--ui-scale), 1px)/1 Newsreader, serif">I</span>',
  underline: '<span class="format-letter" style="text-decoration: underline">U</span>',
  dual: icon("dual", 16),
} satisfies Partial<Record<FormatId, string>>;

const FORMAT_MENU_NAME = "Format";

type BarFormatId = keyof typeof FACES;
const BAR_FORMATS = FORMATS.filter(
  (format): format is Format & { id: BarFormatId } => format.id in FACES,
);

const HINTS: Readonly<
  Partial<Record<BarFormatId, { readonly can: string; readonly cannot: string }>>
> = {
  dual: {
    can: "this speech beside another",
    cannot: "put the caret in a speech next to another",
  },
};

function toolButton(title: string, ...keys: readonly ProseMirrorKey[]): HTMLButtonElement {
  const dom = button();
  dom.title = title;
  dom.setAttribute("aria-keyshortcuts", ariaKeyShortcuts(...keys));
  keepFocusInTheScript(dom);
  return dom;
}

function typeWhereTheSelectionStarts(state: EditorState): ElementType | undefined {
  const { $from } = state.selection;
  return $from.depth === 0 ? undefined : elementTypeOf($from.parent);
}

export function historyToolbar(dom: HTMLElement): Plugin {
  let editor: EditorView | undefined;
  const row = el("span", "tool-buttons");
  const buttons = HISTORY.map((step) => {
    const button = toolButton("", ...step.keys);
    button.classList.add("history-step");
    button.innerHTML = icon(step.id, 16);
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
      markAvailable(shown.button, can);
      shown.button.title = withKeys(can ? name : `Nothing to ${name.toLowerCase()}`, ...keys);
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

export function elementPicker(dom: HTMLElement, shortcuts: () => void): Plugin {
  let editor: EditorView | undefined;
  const change = (type: ElementType) => {
    if (!editor?.editable) return;
    editor.focus();
    setElementType(type)(editor.state, editor.dispatch);
  };
  const keyLabels = ELEMENT_TYPES.map((type) => keyLabel(ELEMENTS[type].key));
  const [firstWritingKey] = keyLabels;
  const [lastWritingKey, generalKey] = keyLabels.slice(-2);
  let shown: ElementType | undefined;
  const menu = new FoldMenu(dom, {
    id: "element-menu",
    name: "Element",
    title: `Element · ${firstWritingKey} to ${lastWritingKey}, ${generalKey}`,
    role: "menuitemradio",
    items: () =>
      ELEMENT_TYPES.map((type) => ({
        label: ELEMENTS[type].name,
        key: ELEMENTS[type].key,
        face: "",
        checked: type === shown,
        run: () => change(type),
      })),
    shortcuts,
    toScript: () => editor?.focus(),
  });
  dom.append(menu.trigger);

  const show = (state: EditorState) => {
    const type = typeWhereTheSelectionStarts(state);
    if (type === shown) return;
    menu.showChoice(type && ELEMENTS[type].name);
    shown = type;
  };
  const openInAnEmptyElement = keydownHandler({
    Enter: (state) => {
      if (autocompleteOpen(state) || !caretInEmptyElement(state)) return false;
      menu.openFromTheScript();
      return true;
    },
  });
  return new Plugin({
    props: {
      handleKeyDown: (view, event) => !isAHeldEnter(event) && openInAnEmptyElement(view, event),
    },
    view(view) {
      editor = view;
      menu.close();
      show(view.state);
      return {
        update(view, previous) {
          show(view.state);
          if (isReading(view)) menu.close();
          else menu.closeAsTheScriptMoves(view.state, previous);
        },
      };
    },
  });
}

function formatTitle(format: (typeof BAR_FORMATS)[number], can: boolean): string {
  const hint = HINTS[format.id];
  const said = hint ? `${format.name}: ${can ? hint.can : hint.cannot}` : format.name;
  return withKeys(said, format.key);
}

export function formatToolbar(dom: HTMLElement, shortcuts: () => void): Plugin {
  const buttons = new Map<BarFormatId, HTMLButtonElement>();
  let editor: EditorView | undefined;
  const apply = (format: Format) => {
    if (!editor?.editable) return;
    editor.focus();
    format.command(editor.state, editor.dispatch, editor);
  };
  const row = el("span", "tool-buttons");
  for (const format of BAR_FORMATS) {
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
  const menu = new FoldMenu(dom, {
    id: "format-menu",
    name: FORMAT_MENU_NAME,
    title: BAR_FORMATS.map(({ name }, i) => (i === 0 ? name : name.toLowerCase())).join(", "),
    role: "menuitemcheckbox",
    items: () =>
      BAR_FORMATS.map((format) => {
        const can = !!state && format.command(state);
        return {
          label: format.name,
          key: format.key,
          face: FACES[format.id],
          checked: !!state && format.active(state),
          whyUnavailable: can ? undefined : HINTS[format.id]?.cannot,
          run: () => apply(format),
        };
      }),
    shortcuts,
    toScript: () => editor?.focus(),
  });
  const letter = el("span", "fold-letter");
  letter.innerHTML = FACES.bold;
  menu.trigger.prepend(letter);
  menu.trigger.setAttribute("aria-label", FORMAT_MENU_NAME);
  dom.append(row, menu.trigger);

  const lastWritten = new Map<BarFormatId, { active: boolean; can: boolean }>();
  const show = (next: EditorState) => {
    state = next;
    for (const format of BAR_FORMATS) {
      const active = format.active(next);
      const can = format.command(next);
      const was = lastWritten.get(format.id);
      if (was?.active === active && was.can === can) continue;
      const button = buttons.get(format.id) as HTMLButtonElement;
      if (was?.active !== active) button.setAttribute("aria-pressed", String(active));
      if (was?.can !== can) {
        markAvailable(button, can);
        button.title = formatTitle(format, can);
      }
      lastWritten.set(format.id, { active, can });
    }
  };
  return new Plugin({
    view(view) {
      editor = view;
      menu.close();
      show(view.state);
      return {
        update(view, previous) {
          const storedMarksChanged = view.state.storedMarks !== previous.storedMarks;
          if (storedMarksChanged || isReading(view)) menu.close();
          else menu.closeAsTheScriptMoves(view.state, previous);
          if (
            view.state.doc !== previous.doc ||
            view.state.selection !== previous.selection ||
            storedMarksChanged
          ) {
            show(view.state);
          }
        },
      };
    },
  });
}
