import type { EditorState } from "prosemirror-state";
import { autocompleteOpen } from "./autocomplete.ts";
import { spellingMenu } from "./spelling.ts";

export function suggestionMenu(state: EditorState): "autocomplete" | "spelling" | null {
  if (autocompleteOpen(state)) return "autocomplete";
  return spellingMenu(state) ? "spelling" : null;
}
