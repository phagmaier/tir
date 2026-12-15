import { el } from "./dom.ts";

export function nameInput(): HTMLInputElement {
  const dom = el("input");
  dom.required = true;
  dom.autocomplete = "off";
  dom.spellcheck = false;
  dom.addEventListener("input", () => dom.setCustomValidity(""));
  return dom;
}

export function newDraftNameInput(describedBy: string): HTMLInputElement {
  const input = nameInput();
  input.placeholder = "New draft’s name";
  input.setAttribute("aria-label", "Name for the new draft");
  input.setAttribute("aria-describedby", describedBy);
  return input;
}

export function submittedName(input: HTMLInputElement): string {
  const name = input.value.trim();
  if (!name) {
    input.setCustomValidity("Enter a draft name.");
    input.reportValidity();
  }
  return name;
}
