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

export const ZOOM_IN: NamedKey = { name: "Zoom in", key: "Mod-=", shifted: "+" };
export const ZOOM_OUT: NamedKey = { name: "Zoom out", key: "Mod--" };
export const FOCUS_MODE: NamedKey = { name: "Focus mode", key: "Mod-Shift-f" };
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
export const NEXT_MISSPELLING: NamedKey = { name: "Next misspelling and its spellings", key: "F7" };
export const NEXT_FORMATTING_FINDING: NamedKey = { name: "Next formatting finding", key: "F8" };

export const SELECT_ALL: NamedKey = { name: "Select the whole script", key: "Mod-a" };
export const CUT_COPY_PASTE: KeyGroup = {
  name: "Cut, copy, paste",
  keys: ["Mod-x", "Mod-c", "Mod-v"],
};
export const SUGGESTION_KEYS: readonly KeyGroup[] = [
  { name: "Accept a suggestion", keys: ["Enter", "Tab"] },
  { name: "Accept with Shift", keys: ["Shift-Enter", "Shift-Tab"] },
  { name: "Close suggestions", keys: ["Escape"] },
];
