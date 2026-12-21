import type { Change, ComparedLine, ComparedPassage } from "../core/comparison.ts";
import { button, el } from "./dom.ts";

export const COULD_NOT_COMPARE = "Tir could not compare these drafts";
export const NO_CHANGES = "No changes: both scripts have the same words and elements.";
export const BEFORE_THE_FIRST_SCENE = "Before the first scene";
export const NOT_IN_THIS_DRAFT = "Not in this draft";

export interface ShownComparison {
  readonly other: string;
  readonly onScreen: string;
  readonly changes: readonly Change[];
  goTo(element: number, place: ComparisonPlace): void;
}

const KIND: Readonly<Record<Change["kind"], string>> = {
  moved: "Moved",
  movedAndChanged: "Moved and changed",
  ambiguous: "Ambiguous match",
  changed: "Changed",
  added: "Added",
  removed: "Removed",
};

const FILTERS = ["all", "changed", "added", "removed", "moved", "ambiguous"] as const;

export interface ComparisonPlace {
  readonly filter: (typeof FILTERS)[number];
  readonly top: number;
}

export interface ReturningToChange extends ComparisonPlace {
  readonly element: number | undefined;
}

const CHANGE_GONE = "That change is no longer in these results.";

const COUNT = new Intl.NumberFormat("en-US");

function summary(visible: number, total: number): string {
  const count = `${COUNT.format(visible)} of ${COUNT.format(total)} ${total === 1 ? "change" : "changes"}`;
  return visible ? count : `${count}. No changes match this filter.`;
}

export function comparedWith(other: string): string {
  return `Compared with “${other}”`;
}

export function comparisonList(
  { other, onScreen, changes, goTo }: ShownComparison,
  returning?: ReturningToChange,
) {
  const shown = el("div", "comparison");
  const total = changes.length;
  const count = el("p", "comparison-count");
  count.setAttribute("role", "status");
  shown.append(count);
  let target: HTMLButtonElement | undefined;
  if (!total) {
    count.textContent = returning ? `${CHANGE_GONE} ${NO_CHANGES}` : NO_CHANGES;
    return { content: [shown], selectable: shown, target };
  }
  let selected = returning?.filter ?? "all";
  const list = el("ol", "comparison-changes");
  list.setAttribute("aria-label", "Changes in script order");
  for (const { kind, from, to } of changes) {
    const item = el("li", "comparison-change");
    item.dataset.kind = kind;
    item.append(el("h3", "comparison-kind", KIND[kind]));
    if (kind === "ambiguous") {
      for (const candidate of from) item.append(passage(candidate, other, false));
      for (const candidate of to) item.append(destination(candidate));
    } else {
      item.append(passage(from, other, false), destination(to));
    }
    list.append(item);
  }
  shown.append(list);

  function destination(candidate: ComparedPassage): HTMLElement {
    const side = passage(candidate, onScreen, true);
    const { start, scene, lines } = candidate;
    if (start === null) return side;
    const jump = button("btn comparison-jump");
    jump.dataset.label = "Go to change";
    const where = scene ? `Scene ${scene}` : BEFORE_THE_FIRST_SCENE;
    jump.setAttribute("aria-label", `${jump.dataset.label}: ${where}, element ${start + 1}`);
    jump.addEventListener("click", () => {
      if (jump.isConnected)
        goTo(start, { filter: selected, top: jump.getBoundingClientRect().top });
    });
    const element = returning?.element;
    if (element !== undefined && element >= start && element < start + lines.length) target = jump;
    side.prepend(jump);
    return side;
  }

  const filters = el("div", "comparison-filters");
  filters.setAttribute("role", "group");
  filters.setAttribute("aria-label", "Filter changes");
  for (const filter of FILTERS) {
    const label = filter === "all" ? "All" : filter === "ambiguous" ? "Ambiguous" : KIND[filter];
    const control = button("", label);
    control.setAttribute("aria-pressed", String(filter === selected));
    control.addEventListener("click", () => {
      control.focus({ preventScroll: true });
      if (filter === selected) return;
      filters.querySelector('[aria-pressed="true"]')?.setAttribute("aria-pressed", "false");
      selected = filter;
      control.setAttribute("aria-pressed", "true");
      applyFilter();
    });
    filters.append(control);
  }
  if (selected === "all") count.textContent = summary(total, total);
  else applyFilter();
  if (target?.closest("[hidden]")) target = undefined;
  if (returning && !target) count.prepend(`${CHANGE_GONE} `);
  return { content: [filters, shown], selectable: shown, target };

  function applyFilter() {
    let visible = 0;
    for (const row of list.children) {
      const kind = row.getAttribute("data-kind");
      const show =
        selected === "all" ||
        kind === selected ||
        (kind === "movedAndChanged" && (selected === "changed" || selected === "moved"));
      row.toggleAttribute("hidden", !show);
      if (show) visible++;
    }
    count.textContent = summary(visible, total);
  }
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
