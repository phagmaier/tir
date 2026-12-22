import type { DraftInfo } from "../core/model.ts";
import type { LengthChange, SceneLength } from "../core/overview.ts";
import { button, el } from "./dom.ts";
import { NO_OTHER_DRAFT } from "./draft-menu.ts";
import { COUNT } from "./messages.ts";
import { headingOf, section } from "./screenplay-overview.ts";

export const WHAT_LENGTH_CHANGES_ARE =
  "Choose a draft to see how many lines longer or shorter each scene is on screen. Scenes are matched as in Compare with.";

const LENGTH_CHANGES_ID = "overview-length-changes";
const CHANGE = new Intl.NumberFormat("en-US", { signDisplay: "exceptZero" });

function whatTheColumnsShow(baseline: string): string {
  return `Was is the scene’s length in “${baseline}” and Now its length on screen, in lines counted as in Scenes. New and removed scenes have no change to measure. Nor do ambiguous ones, where Tir can’t tell which scene became which.`;
}

function signed(lines: number): string {
  return CHANGE.format(lines).replace("-", "−");
}

function summary(changes: readonly LengthChange[], baseline: string): string {
  if (!changes.length) return `No scenes in this draft or in “${baseline}”.`;
  const tally = { longer: 0, shorter: 0, same: 0, added: 0, removed: 0, ambiguous: 0 };
  for (const change of changes) {
    if (change.kind === "kept" || change.kind === "moved") {
      const lines = change.to.lines - change.from.lines;
      tally[lines > 0 ? "longer" : lines < 0 ? "shorter" : "same"]++;
    } else {
      tally[change.kind]++;
    }
  }
  const parts: readonly (readonly [number, string])[] = [
    [tally.longer, "longer"],
    [tally.shorter, "shorter"],
    [tally.same, "the same length"],
    [tally.added, "new"],
    [tally.removed, "removed"],
    [tally.ambiguous, tally.ambiguous === 1 ? "ambiguous match" : "ambiguous matches"],
  ];
  const counts = parts.flatMap(([count, what]) =>
    count ? [`${COUNT.format(count)} ${what}`] : [],
  );
  return `Scenes compared with “${baseline}”: ${counts.join(", ")}.`;
}

interface Row {
  readonly number: string;
  readonly scene: SceneLength;
  readonly where?: string;
  readonly was: string;
  readonly now: string;
}

function rowOf({ number, scene, where, was, now }: Row, change?: HTMLElement): HTMLElement {
  const row = el("tr", change ? "" : "overview-candidate");
  const name = el("th", "overview-scene");
  name.scope = "row";
  name.append(headingOf(scene));
  if (where) name.append(" ", el("span", "overview-where", where));
  row.append(el("td", "overview-number", number), name, el("td", "", was), el("td", "", now));
  if (change) row.append(change);
  return row;
}

function rowsOf(change: LengthChange, baseline: string): HTMLElement[] {
  const removed = (scene: SceneLength): Row => ({
    number: "",
    scene,
    where: `Scene ${scene.number} in “${baseline}”`,
    was: COUNT.format(scene.lines),
    now: "",
  });
  const added = (scene: SceneLength): Row => ({
    number: String(scene.number),
    scene,
    was: "",
    now: COUNT.format(scene.lines),
  });
  const unmeasured = (what: string) => el("td", "overview-change unmeasured", what);
  switch (change.kind) {
    case "added":
      return [rowOf(added(change.to), unmeasured("New"))];
    case "removed":
      return [rowOf(removed(change.from), unmeasured("Removed"))];
    case "ambiguous": {
      const candidates = [...change.from.map(removed), ...change.to.map(added)];
      const shared = unmeasured("Ambiguous");
      shared.rowSpan = candidates.length;
      return candidates.map((candidate, at) => rowOf(candidate, at ? undefined : shared));
    }
    default: {
      const { kind, from, to } = change;
      const lines = to.lines - from.lines;
      const row: Row = {
        ...added(to),
        was: COUNT.format(from.lines),
        ...(kind === "moved" ? { where: `Moved from scene ${from.number}` } : {}),
      };
      return [rowOf(row, el("td", `overview-change${lines ? "" : " same"}`, signed(lines)))];
    }
  }
}

function changesTable(changes: readonly LengthChange[], baseline: string): HTMLElement {
  const table = el("table", "overview-changes");
  table.setAttribute("aria-label", "Scene lengths in lines, in script order");
  const headers = el("tr");
  for (const name of ["Scene", "Was", "Now", "Change"]) {
    const header = el("th", "", name);
    header.scope = "col";
    if (name === "Scene") header.colSpan = 2;
    headers.append(header);
  }
  const head = el("thead");
  head.append(headers);
  const body = el("tbody");
  body.append(...changes.flatMap((change) => rowsOf(change, baseline)));
  table.append(head, body);
  return table;
}

export class LengthChanges {
  readonly section: HTMLElement;
  private readonly content = el("div");
  private readonly status = el("p", "overview-compared");
  private readonly result = el("div");
  private readonly choose: (file: string) => void;
  private choices = new Map<string, HTMLButtonElement>();
  private shown: string | null = null;

  constructor(drafts: readonly DraftInfo[], choose: (file: string) => void) {
    this.choose = choose;
    this.section = section(LENGTH_CHANGES_ID, "Length changes", this.content);
    this.status.setAttribute("role", "status");
    this.offer(drafts);
  }

  get baseline(): string | null {
    return this.shown;
  }

  offer(drafts: readonly DraftInfo[]): void {
    this.clear();
    this.choices = new Map(drafts.map(({ file, name }) => [file, this.choice(file, name)]));
    if (!drafts.length) {
      this.content.replaceChildren(el("p", "overview-none", NO_OTHER_DRAFT));
      return;
    }
    const group = el("div", "overview-baselines");
    group.setAttribute("role", "group");
    group.setAttribute("aria-label", "Draft to compare lengths with");
    group.append(...this.choices.values());
    this.content.replaceChildren(
      el("p", "overview-about", WHAT_LENGTH_CHANGES_ARE),
      group,
      this.status,
      this.result,
    );
  }

  show(file: string, changes: readonly LengthChange[]): void {
    const choice = this.choices.get(file);
    if (!choice) return;
    this.clear();
    this.shown = file;
    choice.setAttribute("aria-pressed", "true");
    const baseline = choice.textContent;
    this.status.textContent = summary(changes, baseline);
    if (!changes.length) return;
    this.result.append(
      el("p", "overview-about", whatTheColumnsShow(baseline)),
      changesTable(changes, baseline),
    );
  }

  clear(): void {
    if (this.shown) this.choices.get(this.shown)?.setAttribute("aria-pressed", "false");
    this.shown = null;
    this.status.textContent = "";
    this.result.replaceChildren();
  }

  focus(file: string): boolean {
    const choice = this.choices.get(file);
    if (!choice?.isConnected) return false;
    choice.focus({ preventScroll: true });
    return true;
  }

  private choice(file: string, name: string): HTMLButtonElement {
    const choice = button("btn", name);
    choice.title = name;
    choice.setAttribute("aria-pressed", "false");
    choice.addEventListener("click", () => {
      if (file !== this.shown) this.choose(file);
    });
    return choice;
  }
}
