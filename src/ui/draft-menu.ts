import type { DraftInfo } from "../core/model.ts";
import { draftName } from "../core/project-file.ts";
import { type Coverage, deletionNote } from "./backup.ts";
import { Dialog } from "./dialog.ts";
import { button, el, type IconName, icon } from "./dom.ts";
import type { DraftChange } from "./drafts.ts";
import type { Library } from "./library.ts";
import {
  COUNT,
  DATE_UNKNOWN,
  dayOf,
  errorMessage,
  knownDate,
  recordedAt,
  sentence,
} from "./messages.ts";
import { nameInput, newDraftNameInput, submittedName } from "./name-field.ts";
import { leftInWindow, moveFocusAmong, Popover, UP_AND_DOWN } from "./popover.ts";
import type { Place } from "./saving.ts";
import { SCREENPLAY_OVERVIEW } from "./screenplay-overview.ts";

export type HistoryLimit =
  | "uncertainStart"
  | "olderNotSearched"
  | "uncertain"
  | "unreadable"
  | "shallowBoundary"
  | "missingDraftBytes";

export interface RecordedVersion {
  readonly date: number;
}

export interface VersionList {
  readonly listing: number;
  readonly versions: readonly RecordedVersion[];
  readonly limits: readonly HistoryLimit[];
}

export interface ChosenVersion {
  readonly listing: number;
  readonly index: number;
  readonly label: string;
  readonly date: number;
}

interface DraftMenuSide {
  place(): Place | null;
  list(): Promise<Library>;
  versions(folder: string, file: string): Promise<VersionList>;
  preview(chosen: ChosenVersion): void;
  overview(): void;
  compare(file: string): void;
  changeDraft(action: DraftChange): void;
  backupOf(folder: string, file: string): Promise<Coverage>;
}

const draftIcon = (name: IconName) => icon(name, 14);

export const COMPARE_WITH = "Compare with";
export const NO_OTHER_DRAFT = "No other draft to compare with";
export const EARLIER_VERSIONS = "Earlier versions";
export const LOOKING_UP = "Looking up recorded versions…";
export const NONE_YET = "No versions of this draft are recorded yet.";
export const NONE_LISTED = "Tir found no versions to list.";
export const WHEN_TIR_RECORDS =
  "Tir records saved edits after a few quiet minutes, and when you close it.";
export const OLDER_NOT_SEARCHED =
  "Older history wasn’t searched. Tir searches the latest 10,000 recordings.";
export const NOT_READ = "Some history couldn’t be read.";
export const NOT_ATTRIBUTED = "Some history couldn’t be attributed to this draft.";

const LIMIT_LINES_IN_ORDER = [OLDER_NOT_SEARCHED, NOT_READ, NOT_ATTRIBUTED] as const;

export const LIMIT_LINE: Readonly<Record<HistoryLimit, (typeof LIMIT_LINES_IN_ORDER)[number]>> = {
  uncertainStart: NOT_ATTRIBUTED,
  olderNotSearched: OLDER_NOT_SEARCHED,
  uncertain: NOT_ATTRIBUTED,
  unreadable: NOT_READ,
  shallowBoundary: NOT_READ,
  missingDraftBytes: NOT_READ,
};

const VERSIONS_ID = "draft-versions";
const COUNTERPARTS_ID = "draft-counterparts";

function recordedVersions(count: number): string {
  return `${COUNT.format(count)} recorded ${count === 1 ? "version" : "versions"}`;
}

type Mark = "alert" | "spin";

function versionLine(text: string, mark?: Mark): HTMLParagraphElement {
  const line = el("p", `version-line${mark === "alert" ? " warned" : ""}`);
  const marked = el("span", "version-mark");
  if (mark) marked.innerHTML = draftIcon(mark);
  line.append(marked, el("span", "", text));
  return line;
}

function versionLabels(versions: readonly RecordedVersion[], now: Date): string[] {
  const minutes = versions.map(({ date }) => recordedAt(date, now));
  return versions.map(({ date }, at) => {
    const label = minutes[at] ?? DATE_UNKNOWN;
    if (label === DATE_UNKNOWN) return label;
    const readsAsANeighbour = label === minutes[at - 1] || label === minutes[at + 1];
    return readsAsANeighbour ? recordedAt(date, now, "second") : label;
  });
}

function rowsInView(list: HTMLElement, row: HTMLElement | undefined): number {
  const height = row?.offsetHeight ?? 0;
  return height > 0 ? Math.max(1, Math.floor(list.clientHeight / height)) : 1;
}

function versionList(
  { listing, versions }: VersionList,
  choose: (chosen: ChosenVersion) => void,
): HTMLOListElement {
  const list = el("ol", "version-list");
  list.setAttribute("aria-label", "Recorded versions, newest first");
  const items = document.createDocumentFragment();
  const labels = versionLabels(versions, new Date());
  const rows = versions.map(({ date }, index) => {
    const label = labels[index] ?? DATE_UNKNOWN;
    const row = button("version");
    row.tabIndex = index === 0 ? 0 : -1;
    const when = knownDate(date);
    if (when) {
      const time = el("time", "", label);
      time.dateTime = when.toISOString();
      row.append(time);
    } else {
      row.textContent = label;
    }
    row.addEventListener("click", () => choose({ listing, index, label, date }));
    const item = el("li");
    item.append(row);
    items.append(item);
    return row;
  });
  list.append(items);
  let tabStop = rows[0];
  list.addEventListener("focusin", ({ target }) => {
    if (!(target instanceof HTMLButtonElement) || target === tabStop) return;
    if (tabStop) tabStop.tabIndex = -1;
    target.tabIndex = 0;
    tabStop = target;
  });
  list.addEventListener("keydown", (event) => {
    const page = rowsInView(list, rows[0]);
    moveFocusAmong(rows, event, {
      Home: () => 0,
      End: (_, count) => count - 1,
      PageUp: (at) => Math.max(0, at - page),
      PageDown: (at, count) => Math.min(count - 1, at + page),
    });
  });
  return list;
}

function limitLines(limits: readonly HistoryLimit[]): HTMLParagraphElement[] {
  const noted = new Set(limits.map((limit) => LIMIT_LINE[limit]));
  return LIMIT_LINES_IN_ORDER.filter((line) => noted.has(line)).map((line) =>
    versionLine(line, "alert"),
  );
}

function listVersions(
  section: HTMLElement,
  status: HTMLElement,
  found: VersionList,
  choose: (chosen: ChosenVersion) => void,
): void {
  const { versions, limits } = found;
  const limited = limitLines(limits);
  if (versions.length > 0) {
    const list = versionList(found, choose);
    status.replaceChildren(versionLine(recordedVersions(versions.length)), ...limited);
    section.append(list, versionLine(WHEN_TIR_RECORDS));
  } else if (limited.length > 0) {
    status.replaceChildren(versionLine(NONE_LISTED), ...limited);
  } else {
    status.replaceChildren(versionLine(NONE_YET));
    section.append(versionLine(WHEN_TIR_RECORDS));
  }
}

interface Lookup {
  readonly folder: string;
  readonly file: string;
  readonly epoch: number;
  readonly listed: Promise<VersionList | null>;
}

interface Disclosed {
  readonly toggle: HTMLButtonElement;
  readonly section: HTMLElement;
}

function disclose(toggle: HTMLButtonElement, section: HTMLElement): Disclosed {
  toggle.after(section);
  toggle.setAttribute("aria-expanded", "true");
  toggle.setAttribute("aria-controls", section.id);
  return { toggle, section };
}

function collapse({ toggle, section }: Disclosed): void {
  section.remove();
  toggle.setAttribute("aria-expanded", "false");
  toggle.removeAttribute("aria-controls");
}

function disclosure(className: string, label: string): HTMLButtonElement {
  const toggle = button(`draft-action draft-disclosure ${className}`, label);
  toggle.insertAdjacentHTML("beforeend", draftIcon("down"));
  toggle.setAttribute("aria-expanded", "false");
  return toggle;
}

const DISCLOSURE_TAKING_TAB_AND_TYPING = "group";

function placeUnder(menu: HTMLElement, trigger: HTMLElement): void {
  const { left, bottom } = trigger.getBoundingClientRect();
  menu.style.left = `${leftInWindow(menu, left, 8)}px`;
  menu.style.setProperty("--draft-menu-top", `${bottom + 8}px`);
}

interface Row {
  readonly file: string;
  readonly button: HTMLButtonElement;
  readonly time: HTMLElement;
}

export class DraftMenu {
  backToComparison: (() => void) | null = null;
  private readonly menu = el("div", "pop draft-menu");
  private readonly popover = new Popover(this.menu, {
    closesOn: ["click", "focusin"],
    onResize: "place",
    place: placeUnder,
    closed: () => {
      this.hideVersions();
      this.hideCounterparts();
    },
  });
  private readonly dialog = new Dialog("dialog draft-dialog", "draft-dialog-title");
  private readonly label = el("span", "draft-label");
  private readonly trigger: HTMLButtonElement;
  private readonly side: DraftMenuSide;
  private confirmation = 0;
  private epoch = 0;
  private lookup: Lookup | null = null;
  private shownVersions: Disclosed | null = null;
  private shownCounterparts: Disclosed | null = null;

  constructor(trigger: HTMLButtonElement, side: DraftMenuSide) {
    this.trigger = trigger;
    this.side = side;
    trigger.hidden = true;
    trigger.innerHTML = icon("branch", 16, "draft-branch") + draftIcon("down");
    trigger.insertBefore(this.label, trigger.lastChild);
    trigger.setAttribute("aria-expanded", "false");
    trigger.setAttribute("aria-controls", "draft-menu");
    trigger.addEventListener("click", () => {
      if (this.popover.isOpen) this.dismiss();
      else this.open();
    });

    this.menu.id = "draft-menu";
    this.menu.setAttribute("role", DISCLOSURE_TAKING_TAB_AND_TYPING);
    this.menu.setAttribute("aria-labelledby", "draft-menu-title");
    this.menu.addEventListener("keydown", (event) => {
      if (!(event.target instanceof HTMLButtonElement)) return;
      moveFocusAmong(
        [...this.menu.querySelectorAll<HTMLButtonElement>("button:not(:disabled)")],
        event,
        UP_AND_DOWN,
      );
    });
    trigger.after(this.menu);
    document.body.append(this.dialog.element);
  }

  setPlace(place: Place | null): void {
    this.withdraw();
    const name = place ? draftName(place.project.info, place.file) : undefined;
    this.trigger.hidden = name === undefined;
    this.trigger.title = name ?? "";
    this.label.textContent = name ?? "";
  }

  dismiss(): void {
    this.confirmation++;
    this.popover.close(true);
  }

  withdraw(): void {
    this.epoch++;
    this.dismiss();
    if (this.dialog.open) this.dialog.close();
  }

  get dialogOpen(): boolean {
    return this.dialog.open;
  }

  private open(): void {
    this.confirmation++;
    const place = this.side.place();
    if (!place) return;
    const { project, file } = place;
    const active = draftName(project.info, file);
    if (active === undefined) return;

    const heading = el("h2", "draft-heading", `Drafts of ${project.info.name}`);
    heading.id = "draft-menu-title";
    const rows = project.info.drafts.map((draft): Row => {
      const selected = draft.file === file;
      const row = button("draft-row", "");
      const check = el("span", "draft-check");
      const time = el("small");
      if (selected) {
        row.setAttribute("aria-current", "true");
        check.innerHTML = draftIcon("check");
      }
      row.append(check, el("span", "draft-name", draft.name), time);
      row.addEventListener("click", () => {
        this.dismiss();
        if (!selected) this.side.changeDraft({ kind: "switch", file: draft.file });
      });
      return { file: draft.file, button: row, time };
    });

    const duplicate = button("draft-action", "Duplicate draft…");
    duplicate.append(el("small", "", "opens the copy"));
    duplicate.addEventListener("click", () => this.showDuplicate(duplicate, active));
    const rename = button("draft-action", "Rename…");
    rename.addEventListener("click", () => this.askRename(active));
    const overview = button("draft-action", SCREENPLAY_OVERVIEW);
    overview.addEventListener("click", () => {
      this.dismiss();
      this.side.overview();
    });
    const others = project.info.drafts.filter((draft) => draft.file !== file);
    const compare = disclosure("draft-compare-toggle", COMPARE_WITH);
    compare.disabled = others.length === 0;
    if (compare.disabled) compare.lastElementChild?.replaceWith(el("small", "", NO_OTHER_DRAFT));
    compare.addEventListener("click", () => {
      if (this.shownCounterparts) this.hideCounterparts();
      else this.showCounterparts(compare, others);
    });
    const earlier = disclosure("draft-versions-toggle", EARLIER_VERSIONS);
    earlier.addEventListener("click", () => {
      if (this.shownVersions) this.hideVersions();
      else this.showVersions(earlier, project.folder, file);
    });
    const remove = button("draft-action danger", "Delete draft…");
    remove.disabled = rows.length === 1;
    if (remove.disabled) remove.append(el("small", "", "A project needs at least one draft"));
    remove.addEventListener("click", () => void this.askDelete(project.folder, file, active));

    this.menu.replaceChildren(
      heading,
      ...rows.map((row) => row.button),
      el("hr"),
      duplicate,
      rename,
      overview,
      compare,
      earlier,
      el("hr"),
      remove,
    );
    if (this.backToComparison) {
      const back = button("draft-action", "Back to comparison");
      back.addEventListener("click", () => {
        this.dismiss();
        this.backToComparison?.();
      });
      compare.before(back);
    }
    this.popover.open(this.trigger);
    this.menu.scrollTop = 0;
    rows.find((row) => row.file === file)?.button.focus();
    void this.showTimes(project.folder, heading, rows);
  }

  private async showTimes(folder: string, heading: Element, rows: readonly Row[]): Promise<void> {
    const library = await this.side.list().catch(() => null);
    if (!this.popover.isOpen || this.menu.firstElementChild !== heading) return;
    const project = library?.projects.find((candidate) => candidate.folder === folder);
    if (!project) return;
    const now = new Date();
    for (const row of rows) {
      const edited = project.edited[row.file];
      if (edited === undefined) continue;
      const date = new Date(edited);
      if (!Number.isFinite(date.getTime())) continue;
      const age = now.getTime() - edited;
      row.time.textContent = age >= 0 && age < 60_000 ? "Now" : dayOf(date, now);
    }
  }

  private showCounterparts(toggle: HTMLButtonElement, others: readonly DraftInfo[]): void {
    const section = el("div", "draft-counterparts");
    section.id = COUNTERPARTS_ID;
    for (const { file, name } of others) {
      const row = button("draft-counterpart", name);
      row.addEventListener("click", () => {
        this.dismiss();
        this.side.compare(file);
      });
      section.append(row);
    }
    this.shownCounterparts = disclose(toggle, section);
  }

  private hideCounterparts(): void {
    const shown = this.shownCounterparts;
    if (!shown) return;
    this.shownCounterparts = null;
    collapse(shown);
  }

  private showVersions(toggle: HTMLButtonElement, folder: string, file: string): void {
    const section = el("div", "draft-versions");
    section.id = VERSIONS_ID;
    const status = el("div");
    status.setAttribute("role", "status");
    status.append(versionLine(LOOKING_UP, "spin"));
    section.append(status);
    this.shownVersions = disclose(toggle, section);
    void this.lookUp(folder, file)
      .then((found) => {
        if (found) listVersions(section, status, found, (chosen) => this.preview(chosen));
      })
      .catch((error: unknown) => {
        status.replaceChildren(versionLine(sentence(errorMessage(error)), "alert"));
      });
  }

  private preview(chosen: ChosenVersion): void {
    this.dismiss();
    this.side.preview(chosen);
  }

  private hideVersions(): void {
    const shown = this.shownVersions;
    if (!shown) return;
    this.shownVersions = null;
    collapse(shown);
  }

  private lookUp(folder: string, file: string): Promise<VersionList | null> {
    const pending = this.lookup;
    if (pending?.folder === folder && pending.file === file && pending.epoch === this.epoch) {
      return pending.listed;
    }
    const askUnlessReplaced = () =>
      this.lookup === lookup && lookup.epoch === this.epoch
        ? this.side.versions(folder, file)
        : null;
    const lookup: Lookup = {
      folder,
      file,
      epoch: this.epoch,
      listed: pending
        ? pending.listed.then(askUnlessReplaced, askUnlessReplaced)
        : this.side.versions(folder, file),
    };
    this.lookup = lookup;
    const finished = () => {
      if (this.lookup === lookup) this.lookup = null;
    };
    void lookup.listed.then(finished, finished);
    return lookup.listed;
  }

  private showDuplicate(duplicate: HTMLButtonElement, active: string): void {
    const form = el("form");
    const field = el("div", "draft-duplicate");
    const input = newDraftNameInput("draft-duplicate-note");
    const note = el(
      "div",
      "draft-note",
      `Tir opens a copy of “${active}” with its title page. Edits to one draft won’t affect the other.`,
    );
    note.id = "draft-duplicate-note";
    field.append(input, button("btn primary", "Duplicate", "submit"));
    form.append(field, note);
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      const name = submittedName(input);
      if (!name) return;
      this.dismiss();
      this.side.changeDraft({ kind: "duplicate", name });
    });
    duplicate.before(form);
    input.focus();
    duplicate.remove();
  }

  private async askDelete(folder: string, file: string, active: string): Promise<void> {
    this.dismiss();
    const confirmation = this.confirmation;
    const coverage = await this.side.backupOf(folder, file);
    if (confirmation !== this.confirmation || !this.stillOnScreen(folder, file)) return;
    const warning = el(
      "p",
      "",
      `This draft will be deleted from this machine. ${deletionNote(coverage)}`,
    );
    warning.id = "draft-delete-warning";
    this.dialog.ask({
      title: `Delete “${active}”?`,
      content: [warning],
      confirm: "Delete draft",
      tone: "danger",
      describedBy: warning.id,
      focus: ({ dismiss }) => dismiss,
      submitted: () => {
        this.dialog.close();
        this.side.changeDraft({ kind: "delete" });
      },
    });
  }

  private stillOnScreen(folder: string, file: string): boolean {
    const place = this.side.place();
    return place?.project.folder === folder && place.file === file;
  }

  private askRename(active: string): void {
    this.dismiss();
    const field = el("div", "field");
    const input = nameInput();
    input.id = "draft-rename-name";
    input.value = active;
    const name = el("label", "", "Name");
    name.htmlFor = input.id;
    field.append(name, input);
    this.dialog.ask({
      title: "Rename draft",
      content: [field],
      confirm: "Rename",
      focus: () => input,
      submitted: () => {
        const renamed = submittedName(input);
        if (!renamed) return;
        this.dialog.close();
        if (renamed !== active) this.side.changeDraft({ kind: "rename", name: renamed });
      },
    });
    input.select();
  }
}
