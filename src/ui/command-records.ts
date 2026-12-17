import { chainCommands, toggleMark } from "prosemirror-commands";
import { redo, undo } from "prosemirror-history";
import type { Command, EditorState } from "prosemirror-state";
import type { ElementType } from "../core/model.ts";
import { deleteAcross } from "./clipping-edits.ts";
import {
  addNoSecondOpeningParenthesis,
  allCentred,
  asFormatEdit,
  enter,
  hasMark,
  hasPageBreak,
  removeEmptyParenthetical,
  setElementType,
  stepOverClosingParenthesis,
  tab,
  tabWhileSuggesting,
  toggleCentred,
  togglePageBreak,
} from "./commands.ts";
import { inDual, toggleDual } from "./dual-dialogue.ts";
import { schema } from "./editor-model.ts";
import {
  BOOKMARK,
  CUT,
  deletesText,
  PASSAGE_NOTE,
  PASTE,
  PASTE_KEYS_GTK_ADDS,
  type PressedKeys,
  type ProseMirrorKey,
  pressed,
  SELECT_ALL,
  typesText,
} from "./key-records.ts";
import { asOwnStep } from "./undo.ts";

type KeyBindings = Readonly<Record<ProseMirrorKey, Command>>;

interface ElementRecord {
  readonly name: string;
  readonly key: ProseMirrorKey;
}

export const ELEMENTS: Readonly<Record<ElementType, ElementRecord>> = {
  sceneHeading: { name: "Scene Heading", key: "Mod-1" },
  action: { name: "Action", key: "Mod-2" },
  character: { name: "Character", key: "Mod-3" },
  parenthetical: { name: "Parenthetical", key: "Mod-4" },
  dialogue: { name: "Dialogue", key: "Mod-5" },
  transition: { name: "Transition", key: "Mod-6" },
  shot: { name: "Shot", key: "Mod-7" },
  general: { name: "General", key: "Mod-0" },
};

interface KeyedCommand {
  readonly name: string;
  readonly key: ProseMirrorKey;
  readonly command: Command;
}

export const ELEMENT_FLOW: readonly KeyedCommand[] = [
  { name: "New element after this one", key: "Enter", command: enter },
  { name: "Change an empty element", key: "Tab", command: tab },
];

export type FormatId = "bold" | "italic" | "underline" | "centred" | "dual" | "pageBreak";

export interface Format extends KeyedCommand {
  readonly id: FormatId;
  readonly active: (state: EditorState) => boolean;
}

export const PAGE_BREAK: Format = {
  id: "pageBreak",
  name: "Page break",
  key: "Mod-Enter",
  command: asFormatEdit(togglePageBreak),
  active: hasPageBreak,
};

export const FORMATS: readonly Format[] = [
  {
    id: "bold",
    name: "Bold",
    key: "Mod-b",
    command: asFormatEdit(asOwnStep(toggleMark(schema.marks.bold))),
    active: hasMark(schema.marks.bold),
  },
  {
    id: "italic",
    name: "Italic",
    key: "Mod-i",
    command: asFormatEdit(asOwnStep(toggleMark(schema.marks.italic))),
    active: hasMark(schema.marks.italic),
  },
  {
    id: "underline",
    name: "Underline",
    key: "Mod-u",
    command: asFormatEdit(asOwnStep(toggleMark(schema.marks.underline))),
    active: hasMark(schema.marks.underline),
  },
  {
    id: "centred",
    name: "Centre",
    key: "Mod-e",
    command: asFormatEdit(toggleCentred),
    active: allCentred,
  },
  {
    id: "dual",
    name: "Dual dialogue",
    key: "Mod-Alt-d",
    command: asFormatEdit(toggleDual),
    active: inDual,
  },
  PAGE_BREAK,
];

interface HistoryStep {
  readonly id: "undo" | "redo";
  readonly name: string;
  readonly keys: readonly ProseMirrorKey[];
  readonly command: Command;
}

export const HISTORY: readonly HistoryStep[] = [
  { id: "undo", name: "Undo", keys: ["Mod-z"], command: undo },
  { id: "redo", name: "Redo", keys: ["Mod-Shift-z", "Mod-y"], command: redo },
];

const bound = (commands: readonly KeyedCommand[]): KeyBindings =>
  Object.fromEntries(commands.map(({ key, command }) => [key, command]));

export const screenplayKeys: KeyBindings = {
  ...bound(ELEMENT_FLOW),
  "Shift-Tab": tabWhileSuggesting,
  Backspace: chainCommands(deleteAcross, removeEmptyParenthetical),
  "Shift-Backspace": deleteAcross,
  "Mod-Backspace": deleteAcross,
  Delete: deleteAcross,
  "Mod-Delete": deleteAcross,
  "(": addNoSecondOpeningParenthesis,
  ")": stepOverClosingParenthesis,
  ...bound(FORMATS),
  ...Object.fromEntries(
    Object.entries(ELEMENTS).map(([type, { key }]) => [key, setElementType(type as ElementType)]),
  ),
};

export const undoKeys: KeyBindings = Object.fromEntries(
  HISTORY.flatMap(({ keys, command }) => keys.map((key) => [key, command])),
);

const SHORTCUTS_CHANGING_THE_SCRIPT: readonly ProseMirrorKey[] = [
  SELECT_ALL.key,
  CUT,
  PASTE,
  ...PASTE_KEYS_GTK_ADDS,
  ...FORMATS.map(({ key }) => key),
  ...Object.values(ELEMENTS).map(({ key }) => key),
  ...HISTORY.flatMap(({ keys }) => keys),
  BOOKMARK.key,
  PASSAGE_NOTE.key,
];

const PRESSES_A_BUTTON = " ";

export const editsTheScriptFromAButton = (event: PressedKeys): boolean =>
  event.key !== PRESSES_A_BUTTON &&
  (typesText(event) ||
    deletesText(event) ||
    SHORTCUTS_CHANGING_THE_SCRIPT.some((key) => pressed(event, { key })));
