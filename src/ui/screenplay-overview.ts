import type { ScriptTotals } from "../core/overview.ts";
import { el } from "./dom.ts";
import { COUNT } from "./messages.ts";

export const SCREENPLAY_OVERVIEW = "Screenplay overview";
export const WHAT_COUNTS =
  "Words include headings, character names and parentheticals, but not the title page, notes or printed continuations. Percentages compare the words of dialogue with those of action.";

const SCRIPT_ID = "overview-script";
const UNDER_ONE = "Under 1%";
const OVER_NINETY_NINE = "Over 99%";

function shares(dialogue: number, action: number): readonly string[] {
  const both = dialogue + action;
  if (both === 0) return [];
  const percent = (100 * dialogue) / both;
  if (percent > 0 && percent < 1) return [UNDER_ONE, OVER_NINETY_NINE];
  if (percent > 99 && percent < 100) return [OVER_NINETY_NINE, UNDER_ONE];
  const rounded = Math.round(percent);
  return [`${rounded}%`, `${100 - rounded}%`];
}

function figure(label: string, count: number, share?: string): HTMLElement {
  const row = el("div");
  row.append(el("dt", "", label), el("dd", "", COUNT.format(count)));
  if (share) row.append(el("dd", "overview-share", share));
  return row;
}

export function overviewFigures({
  pages,
  scenes,
  words,
  dialogue,
  action,
}: ScriptTotals): HTMLElement {
  const script = el("section", "overview");
  const heading = el("h3", "", "Script");
  heading.id = SCRIPT_ID;
  script.setAttribute("aria-labelledby", SCRIPT_ID);
  const [ofDialogue, ofAction] = shares(dialogue, action);
  const figures = el("dl", "overview-figures");
  figures.append(
    figure("Script pages", pages),
    figure("Scenes", scenes),
    figure("Words", words),
    figure("Dialogue words", dialogue, ofDialogue),
    figure("Action words", action, ofAction),
  );
  script.append(heading, figures, el("p", "overview-about", WHAT_COUNTS));
  return script;
}
