import type { EditorState } from "prosemirror-state";
import type { EditorView } from "prosemirror-view";
import type { Annotation } from "../core/model.ts";
import { quotation } from "../core/quotation.ts";
import { withoutControlCharacters } from "../core/styled-text.ts";
import { addNote, editNote, notePassage, selectedPassage } from "./bookmarks.ts";
import { Dialog } from "./dialog.ts";
import { el } from "./dom.ts";
import { fieldHistory } from "./field-history.ts";
import { newId } from "./ids.ts";
import { pressedUntaken, withKeys } from "./key-records.ts";

export const ANNOTATIONS_TRAVEL =
  "Bookmarks and notes never print or export. Your backup and your other computers get them with the draft.";

export const DETACHED = "Detached: its text was deleted";

const SAVE_NOTE = { key: "Mod-Enter" };

function passageQuoted(state: EditorState, note: Annotation | undefined): HTMLElement {
  const passage = el("div", "note-passage");
  passage.id = "note-passage";
  const detached = note?.detached;
  if (detached !== undefined) passage.append(el("p", "note-detached", DETACHED));
  const text = detached ?? (note ? notePassage(state.doc, note.id) : selectedPassage(state));
  if (text) passage.append(el("blockquote", "", quotation(text)));
  return passage;
}

export function noteDialog(view: EditorView, note: Annotation | undefined): void {
  const { doc, selection } = view.state;
  const dialog = new Dialog("dialog note-dialog", "note-heading", {
    closed() {
      dialog.element.remove();
    },
  });
  document.body.append(dialog.element);
  const notice = el("p", "", ANNOTATIONS_TRAVEL);
  notice.id = "note-privacy";
  const field = el("div", "field");
  const input = el("textarea");
  input.rows = 5;
  input.value = note?.text ?? "";
  fieldHistory(input);
  input.setAttribute("aria-label", "Private note");
  const passage = passageQuoted(view.state, note);
  input.setAttribute("aria-describedby", passage.id);
  field.append(input);
  const problem = el("p");
  problem.setAttribute("role", "alert");
  problem.hidden = true;
  const { confirm } = dialog.ask({
    title: note ? "Edit note" : "Add note",
    describedBy: notice.id,
    content: [notice, passage, field, problem],
    confirm: "Save note",
    focus: () => input,
    submitted() {
      const text = withoutControlCharacters(input.value);
      if (!text.trim()) return;
      if (
        !view.editable ||
        view.state.doc !== doc ||
        (!note && !view.state.selection.eq(selection))
      ) {
        problem.textContent =
          "The draft or selection changed. Copy your note before closing and try again.";
        problem.hidden = false;
        return;
      }
      const save = note ? editNote(note.id, text) : addNote(newId(), text);
      if (save(view.state, view.dispatch)) dialog.close();
    },
  });
  input.scrollIntoView({ block: "nearest" });
  confirm.title = withKeys("Save note", SAVE_NOTE.key);
  const changed = () => {
    confirm.disabled = !input.value.trim();
  };
  changed();
  input.addEventListener("input", changed);
  input.addEventListener("keydown", (event) => {
    if (!pressedUntaken(event, SAVE_NOTE)) return;
    event.preventDefault();
    confirm.click();
  });
}
