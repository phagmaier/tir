import { chainCommands, toggleMark } from "prosemirror-commands";
import { redo, undo } from "prosemirror-history";
import type { Command, EditorState } from "prosemirror-state";
import type { ElementType } from "../core/model.ts";
import { deleteAcross } from "./clipping-edits.ts";
import {
  addNoSecondOpeningParenthesis,
  allCentred,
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
import { asOwnStep } from "./undo.ts";

export type ProseMirrorKey = string;

type KeyBindings = Readonly<Record<ProseMirrorKey, Command>>;

export function keyLabel(key: ProseMirrorKey): string {
  return key
    .split("-")
    .map((part) => (part === "Mod" ? "Ctrl" : part.charAt(0).toUpperCase() + part.slice(1)))
    .join("+");
}

export const ariaKeyShortcut = (key: ProseMirrorKey) => keyLabel(key).replace("Ctrl", "Control");

interface ElementRecord {
  readonly name: string;
  readonly shortName: string;
  readonly key: ProseMirrorKey;
}

export const ELEMENTS: Readonly<Record<ElementType, ElementRecord>> = {
  sceneHeading: { name: "Scene Heading", shortName: "Scene", key: "Mod-1" },
  action: { name: "Action", shortName: "Action", key: "Mod-2" },
  character: { name: "Character", shortName: "Character", key: "Mod-3" },
  parenthetical: { name: "Parenthetical", shortName: "Paren", key: "Mod-4" },
  dialogue: { name: "Dialogue", shortName: "Dialogue", key: "Mod-5" },
  transition: { name: "Transition", shortName: "Transition", key: "Mod-6" },
  shot: { name: "Shot", shortName: "Shot", key: "Mod-7" },
  general: { name: "General", shortName: "General", key: "Mod-0" },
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

export const FORMATS: readonly Format[] = [
  {
    id: "bold",
    name: "Bold",
    key: "Mod-b",
    command: asOwnStep(toggleMark(schema.marks.bold)),
    active: hasMark(schema.marks.bold),
  },
  {
    id: "italic",
    name: "Italic",
    key: "Mod-i",
    command: asOwnStep(toggleMark(schema.marks.italic)),
    active: hasMark(schema.marks.italic),
  },
  {
    id: "underline",
    name: "Underline",
    key: "Mod-u",
    command: asOwnStep(toggleMark(schema.marks.underline)),
    active: hasMark(schema.marks.underline),
  },
  { id: "centred", name: "Centre", key: "Mod-e", command: toggleCentred, active: allCentred },
  { id: "dual", name: "Dual dialogue", key: "Mod-Alt-d", command: toggleDual, active: inDual },
  {
    id: "pageBreak",
    name: "Page break",
    key: "Mod-Enter",
    command: togglePageBreak,
    active: hasPageBreak,
  },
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

export const SHORTCUTS_SHEET = { name: "Keyboard shortcuts", key: "Mod-/" } as const;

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
