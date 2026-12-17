import type { Change, ComparedLine, ComparedPassage } from "../core/comparison.ts";
import { el } from "./dom.ts";

export const COULD_NOT_COMPARE = "Tir could not compare these drafts";
export const NO_CHANGES = "No changes: both scripts have the same words and elements.";
export const BEFORE_THE_FIRST_SCENE = "Before the first scene";
export const NOT_IN_THIS_DRAFT = "Not in this draft";

export interface ShownComparison {
  readonly other: string;
  readonly onScreen: string;
  readonly changes: readonly Change[];
}

const KIND: Readonly<Record<Change["kind"], string>> = {
  moved: "Moved",
  ambiguous: "Ambiguous match",
  changed: "Changed",
  added: "Added",
  removed: "Removed",
};

const COUNT = new Intl.NumberFormat("en-US");

export function comparedWith(other: string): string {
  return `Compared with “${other}”`;
}

export function comparisonList({ other, onScreen, changes }: ShownComparison): HTMLElement {
  const shown = el("div", "comparison");
  const count = changes.length;
  const summary =
    count === 0 ? NO_CHANGES : `${COUNT.format(count)} ${count === 1 ? "change" : "changes"}`;
  shown.append(el("p", "comparison-count", summary));
  if (count === 0) return shown;
  const list = el("ol", "comparison-changes");
  list.setAttribute("aria-label", "Changes in script order");
  for (const { kind, from, to } of changes) {
    const item = el("li", "comparison-change");
    const marked = (line: ComparedLine) => line.marked.length > 0;
    const edited = kind === "moved" && (from.lines.some(marked) || to.lines.some(marked));
    item.append(el("h3", "comparison-kind", edited ? "Moved and changed" : KIND[kind]));
    if (kind === "ambiguous") {
      for (const candidate of from) item.append(passage(candidate, other, false));
      for (const candidate of to) item.append(passage(candidate, onScreen, true));
    } else {
      item.append(passage(from, other, false), passage(to, onScreen, true));
    }
    list.append(item);
  }
  shown.append(list);
  return shown;
}

function passage(
  { lines, scene, heading, page }: ComparedPassage,
  name: string,
  onScreen: boolean,
): HTMLElement {
  const side = el("div", "comparison-side");
  const where = el("p", "comparison-where");
  const draft = el("span", "", name);
  if (onScreen) draft.dataset.titleDraft = "";
  const place =
    scene === 0
      ? BEFORE_THE_FIRST_SCENE
      : heading
        ? `Scene ${scene} · ${heading}`
        : `Scene ${scene}`;
  const label = el("span");
  label.append("“", draft, `” · ${place}`);
  where.append(label, el("span", "comparison-page", `p. ${page}`));
  side.append(where);
  if (lines.length === 0) side.append(el("p", "comparison-absent", NOT_IN_THIS_DRAFT));
  else for (const line of lines) side.append(lineOf(line, onScreen ? "ins" : "del"));
  return side;
}

function lineOf({ type, text, marked }: ComparedLine, mark: "del" | "ins"): HTMLElement {
  const line = el("p", "comparison-line");
  line.dataset.type = type;
  let at = 0;
  for (const [start, end] of marked) {
    line.append(text.slice(at, start), el(mark, "", text.slice(start, end)));
    at = end;
  }
  line.append(text.slice(at));
  return line;
}
