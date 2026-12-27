import { composeSequenceTakesAnotherKey } from "./compose-sequences.ts";

export type ProseMirrorKey = string;

export type PressedKeys = Pick<
  KeyboardEvent,
  "key" | "ctrlKey" | "shiftKey" | "altKey" | "metaKey"
>;

export interface KeyRecord {
  readonly key: ProseMirrorKey;
  readonly shifted?: string;
}

export interface NamedKey extends KeyRecord {
  readonly name: string;
}

export interface KeyGroup {
  readonly name: string;
  readonly keys: readonly ProseMirrorKey[];
}

const LABELS: ReadonlyMap<string, string> = new Map([
  ["Mod", "Ctrl"],
  ["-", "−"],
  ["Escape", "Esc"],
  ["ArrowUp", "↑"],
  ["ArrowDown", "↓"],
  ["ArrowLeft", "←"],
]);

const ARIA_NAMES: ReadonlyMap<string, string> = new Map([["Mod", "Control"]]);

const keyParts = (key: ProseMirrorKey): string[] => key.split(/-(?!$)/);

const capitalised = (part: string): string => part.charAt(0).toUpperCase() + part.slice(1);

const spelled = (key: ProseMirrorKey, names: ReadonlyMap<string, string>): string =>
  keyParts(key)
    .map((part) => names.get(part) ?? capitalised(part))
    .join("+");

export const keyLabel = (key: ProseMirrorKey): string => spelled(key, LABELS);

export const ariaKeyShortcuts = (...keys: readonly ProseMirrorKey[]): string =>
  keys.map((key) => spelled(key, ARIA_NAMES)).join(" ");

export const withKeys = (text: string, ...keys: readonly ProseMirrorKey[]): string =>
  `${text} · ${keys.map(keyLabel).join(", ")}`;

export function pressed(event: PressedKeys, { key, shifted }: KeyRecord): boolean {
  const modifiers = keyParts(key);
  const name = modifiers.pop() as string;
  if (
    event.metaKey ||
    event.ctrlKey !== modifiers.includes("Mod") ||
    event.altKey !== modifiers.includes("Alt")
  ) {
    return false;
  }
  if (shifted !== undefined) return event.key === name || event.key === shifted;
  return (
    event.shiftKey === modifiers.includes("Shift") && event.key.toLowerCase() === name.toLowerCase()
  );
}

export const pressedUntaken = (event: KeyboardEvent, record: KeyRecord): boolean =>
  !event.defaultPrevented && !event.isComposing && pressed(event, record);

const CARET_AND_SCROLL_KEYS: ReadonlySet<string> = new Set([
  "ArrowUp",
  "ArrowDown",
  "ArrowLeft",
  "ArrowRight",
  "PageUp",
  "PageDown",
  "Home",
  "End",
]);

export const movesACaretOrScrolls = ({ key }: Pick<KeyboardEvent, "key">): boolean =>
  CARET_AND_SCROLL_KEYS.has(key);

const KEYS_AFTER_A_DEAD_KEY = 1;

const LOST_COMPOSITION_TAKES_ANOTHER_KEY: ReadonlyMap<
  string,
  (typed: readonly string[]) => boolean
> = new Map([
  ["Dead", (typed: readonly string[]) => typed.length < KEYS_AFTER_A_DEAD_KEY],
  ["Compose", composeSequenceTakesAnotherKey],
]);

export const beginsAComposition = ({ key }: Pick<KeyboardEvent, "key">): boolean =>
  LOST_COMPOSITION_TAKES_ANOTHER_KEY.has(key);

export const lostCompositionTakesAnotherKey = (
  begunBy: Pick<KeyboardEvent, "key">,
  typed: readonly string[],
): boolean => LOST_COMPOSITION_TAKES_ANOTHER_KEY.get(begunBy.key)?.(typed) ?? false;

const heldForAShortcut = ({ ctrlKey, altKey, metaKey }: PressedKeys): boolean =>
  ctrlKey || altKey || metaKey;

export const typesText = (event: PressedKeys): boolean =>
  !heldForAShortcut(event) && (beginsAComposition(event) || [...event.key].length === 1);

export const takesBackAComposedKey = (event: PressedKeys): boolean =>
  !heldForAShortcut(event) && event.key === "Backspace";

const KEYS_THAT_CANCEL_A_COMPOSITION: ReadonlySet<string> = new Set([
  "Escape",
  "Enter",
  "Tab",
  "Delete",
  ...CARET_AND_SCROLL_KEYS,
]);

export const cancelsAComposition = (event: PressedKeys & Pick<KeyboardEvent, "code">): boolean =>
  !heldForAShortcut(event) &&
  (KEYS_THAT_CANCEL_A_COMPOSITION.has(event.key) || event.code === "Tab");

const DELETING_KEYS: ReadonlySet<string> = new Set(["Backspace", "Delete"]);

export const deletesText = ({ key, altKey, metaKey }: PressedKeys): boolean =>
  !altKey && !metaKey && DELETING_KEYS.has(key);

const MODIFIER_KEYS: ReadonlySet<string> = new Set([
  "Shift",
  "Control",
  "Alt",
  "AltGraph",
  "Meta",
  "CapsLock",
]);

export const isAHeldEnter = ({ key, repeat }: Pick<KeyboardEvent, "key" | "repeat">): boolean =>
  repeat && key === "Enter";

export const holdsAModifier = ({ key }: Pick<KeyboardEvent, "key">): boolean =>
  MODIFIER_KEYS.has(key);

export const ZOOM_IN: NamedKey = { name: "Zoom in", key: "Mod-=", shifted: "+" };
export const ZOOM_OUT: NamedKey = { name: "Zoom out", key: "Mod--" };
export const FOCUS_MODE: NamedKey = { name: "Focus mode", key: "Mod-Shift-f" };
export const TYPEWRITER_SCROLLING: NamedKey = { name: "Typewriter scrolling", key: "Mod-Shift-t" };
export const READING_MODE: NamedKey = { name: "Reading mode", key: "Mod-Shift-r" };
export const SHORTCUTS_SHEET: NamedKey = { name: "Keyboard shortcuts", key: "Mod-/", shifted: "?" };
export const NEXT_REGION: KeyRecord = { key: "F6" };
export const PREVIOUS_REGION: KeyRecord = { key: "Shift-F6" };
export const BACK_TO_THE_SCRIPT: NamedKey = { name: "Back to the script", key: "Escape" };
export const PROJECTS: NamedKey = { name: "Projects", key: "Mod-o" };
export const SAVE_NOW: NamedKey = { name: "Save now", key: "Mod-s" };

export const FIND_AND_REPLACE: NamedKey = { name: "Find and replace", key: "Mod-f" };
export const NEXT_MATCH: NamedKey = { name: "Next match", key: "Enter" };
export const PREVIOUS_MATCH: NamedKey = { name: "Previous match", key: "Shift-Enter" };
export const REPLACE_MATCH: NamedKey = { name: "Replace this match", key: "Enter" };
export const GO_TO_PAGE: NamedKey = { name: "Go to page", key: "Mod-g" };
export const GO_TO_SCENE: NamedKey = { name: "Go to scene", key: "Mod-Shift-g" };
export const PREVIOUS_SCENE: NamedKey = { name: "Previous scene", key: "Alt-ArrowUp" };
export const NEXT_SCENE: NamedKey = { name: "Next scene", key: "Alt-ArrowDown" };
export const MOVE_SCENE: NamedKey = { name: "Move a scene in Scenes", key: "Shift-F10" };
export const GO_BACK: NamedKey = { name: "Go back", key: "Alt-ArrowLeft" };
export const BOOKMARK: NamedKey = { name: "Bookmark the word or selection", key: "Mod-Shift-b" };
export const PASSAGE_NOTE: NamedKey = { name: "Add or edit a note", key: "Mod-Shift-m" };
export const NEXT_MISSPELLING: NamedKey = { name: "Next misspelling and its spellings", key: "F7" };
export const NEXT_FORMATTING_FINDING: NamedKey = { name: "Next formatting finding", key: "F8" };

export const ELEMENT_FLOW_KEYS: readonly KeyGroup[] = [
  { name: "New element after this one", keys: ["Enter"] },
  { name: "Change an empty element", keys: ["Tab", "Enter"] },
];

export const SELECT_ALL: NamedKey = { name: "Select the whole script", key: "Mod-a" };
export const CUT: ProseMirrorKey = "Mod-x";
export const PASTE: ProseMirrorKey = "Mod-v";
export const PASTE_KEYS_GTK_ADDS: readonly ProseMirrorKey[] = ["Shift-Insert", "Mod-Shift-v"];
export const CUT_COPY_PASTE: KeyGroup = {
  name: "Cut, copy, paste",
  keys: [CUT, "Mod-c", PASTE],
};
export const SUGGESTION_KEYS: readonly KeyGroup[] = [
  { name: "Accept a suggestion", keys: ["Enter", "Tab"] },
  { name: "Accept with Shift", keys: ["Shift-Enter", "Shift-Tab"] },
  { name: "Close suggestions", keys: ["Escape"] },
];
