import type { EditorView } from "prosemirror-view";
import { type RenameRefusal, renaming, type SpeakerName } from "../core/dialogue.ts";
import { Dialog } from "./dialog.ts";
import { el, note } from "./dom.ts";
import { fromDocument } from "./editor-model.ts";
import { fieldHistory } from "./field-history.ts";
import { renameCues } from "./find.ts";
import type { Toast } from "./toast.ts";

export const CHARACTER_CUES_ONLY =
  "Character cues only. Extensions such as (V.O.) stay; dialogue, action, notes, the title page and other drafts are left as they are.";
export const SCRIPT_CHANGED =
  "The script changed while this was open. Check the count, then rename.";
export const NOT_NOW = "Tir can’t change the script right now. Try again in a moment.";

const NAME_ID = "rename-character-name";
const PROBLEM_ID = "rename-character-problem";
const SCOPE_ID = "rename-character-scope";

function refusalText(refusal: RenameRefusal, current: string): string {
  switch (refusal.kind) {
    case "gone":
      return `${current} no longer speaks in this draft.`;
    case "empty":
      return "Type the character’s new name.";
    case "multiline":
      return "A name has to fit on one line.";
    case "parenthesised":
      return "Leave out parentheses: each cue keeps its own extension, such as (V.O.).";
    case "unchanged":
      return `That’s already ${current}’s name. Cues print in capitals.`;
    case "taken":
      return `${refusal.speaker} already speaks in this draft. Renaming can’t merge two characters.`;
  }
}

const cues = (count: number): string => `${count} ${count === 1 ? "cue" : "cues"}`;

export function renameCharacterDialog(
  view: EditorView,
  character: SpeakerName,
  toast: Toast,
): Dialog {
  const dialog = new Dialog("dialog rename-character-dialog", "rename-character-title", {
    closed() {
      dialog.element.remove();
    },
  });
  document.body.append(dialog.element);
  const input = el("input");
  input.id = NAME_ID;
  input.type = "text";
  input.value = character.name;
  fieldHistory(input);
  input.spellcheck = false;
  input.autocomplete = "off";
  input.setAttribute("aria-describedby", PROBLEM_ID);
  const label = el("label", "", "New name");
  label.htmlFor = NAME_ID;
  const problem = el("div", "name-problem");
  problem.id = PROBLEM_ID;
  problem.setAttribute("aria-live", "polite");
  const field = el("div", "field");
  field.append(label, input, problem);
  const renamed = el("dd");
  const count = el("dd");
  const facts = el("dl", "rename-character-facts");
  facts.append(
    el("dt", "", "From"),
    el("dd", "", character.name),
    el("dt", "", "To"),
    renamed,
    el("dt", "", "Changes"),
    count,
  );
  const scope = el("p", "", CHARACTER_CUES_ONLY);
  scope.id = SCOPE_ID;
  let doc = view.state.doc;
  const check = (said = "") => {
    const plan = renaming(fromDocument(doc), character.key, input.value);
    const refusal = plan.ok ? null : plan.refusal;
    const shown =
      refusal?.kind === "unchanged" && input.value.trim() === character.name ? null : refusal;
    const text = shown ? refusalText(shown, character.name) : said;
    problem.replaceChildren(...(text ? [note("alert", text)] : []));
    input.setAttribute("aria-invalid", String(shown !== null));
    renamed.textContent = plan.ok ? plan.to.name : "—";
    count.textContent = cues(plan.cues.length);
    confirm.disabled = !plan.ok;
    return plan;
  };
  const { confirm } = dialog.ask({
    title: "Rename character",
    describedBy: SCOPE_ID,
    content: [field, facts, scope],
    confirm: "Rename",
    focus: () => input,
    submitted() {
      if (view.state.doc !== doc) {
        doc = view.state.doc;
        check(SCRIPT_CHANGED);
        return;
      }
      const plan = check();
      if (!plan.ok) return;
      renameCues(character.key, input.value)(view.state, view.dispatch);
      if (view.state.doc === doc) {
        check(NOT_NOW);
        return;
      }
      dialog.close();
      toast(`Renamed ${plan.from.name} to ${plan.to.name} in ${cues(plan.cues.length)}.`);
    },
  });
  input.addEventListener("input", () => check());
  check();
  input.select();
  return dialog;
}
