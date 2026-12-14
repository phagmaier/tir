import { el } from "./dom.ts";

export function choiceGroup(label: string): HTMLElement {
  const group = el("div", "choices");
  group.setAttribute("role", "radiogroup");
  group.setAttribute("aria-label", label);
  return group;
}

export function choice(group: string, title: string, detail: string) {
  const radio = el("input");
  radio.type = "radio";
  radio.name = group;
  const label = el("label");
  const text = el("span");
  text.append(el("b", "", title), el("small", "", detail));
  label.append(radio, text);
  return { label, radio };
}
