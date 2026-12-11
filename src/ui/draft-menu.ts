import { draftName } from "../core/project-file.ts";
import { type Coverage, deletionNote } from "./backup.ts";
import { Dialog } from "./dialog.ts";
import { button, el, type IconName, icon } from "./dom.ts";
import type { DraftChange, DraftExport } from "./drafts.ts";
import type { Library } from "./library.ts";
import { leftInWindow, moveFocusAmong, Popover, UP_AND_DOWN } from "./popover.ts";
import type { Place } from "./saving.ts";

interface DraftMenuSide {
  place(): Place | null;
  list(): Promise<Library>;
  changeDraft(action: DraftChange): void;
  exportDraft(action: DraftExport): void;
  backupOf(folder: string, file: string): Promise<Coverage>;
}

const draftIcon = (name: IconName) => icon(name, 14, "draft-icon");

const SHORT_DATE = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric" });
const OLD_DATE = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
});

const DISCLOSURE_TAKING_TAB_AND_TYPING = "group";

function nameInput(): HTMLInputElement {
  const dom = el("input");
  dom.required = true;
  dom.autocomplete = "off";
  dom.spellcheck = false;
  dom.addEventListener("input", () => dom.setCustomValidity(""));
  return dom;
}

function submittedName(input: HTMLInputElement): string {
  const name = input.value.trim();
  if (!name) {
    input.setCustomValidity("Enter a draft name.");
    input.reportValidity();
  }
  return name;
}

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
  private readonly menu = el("div", "pop draft-menu");
  private readonly popover = new Popover(this.menu, {
    closesOn: ["click", "focusin"],
    onResize: "place",
    place: placeUnder,
  });
  private readonly dialog = new Dialog("dialog draft-dialog", "draft-dialog-title");
  private readonly label = el("span", "draft-label");
  private readonly trigger: HTMLButtonElement;
  private readonly side: DraftMenuSide;
  private confirmation = 0;

  constructor(trigger: HTMLButtonElement, side: DraftMenuSide) {
    this.trigger = trigger;
    this.side = side;
    trigger.hidden = true;
    trigger.innerHTML = draftIcon("branch") + draftIcon("down");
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
    this.dismiss();
    if (this.dialog.open) this.dialog.close();
    const name = place ? draftName(place.project.info, place.file) : undefined;
    this.trigger.hidden = name === undefined;
    this.trigger.title = name ?? "";
    this.label.textContent = name ?? "";
  }

  dismiss(): void {
    this.confirmation++;
    this.popover.close(true);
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

    const fork = button("draft-action", "Fork this draft…");
    fork.append(el("small", "", "copies it as it is now"));
    fork.addEventListener("click", () => this.showFork(fork, active));
    const rename = button("draft-action", "Rename…");
    rename.addEventListener("click", () => this.askRename(active));
    const exportPdf = button("draft-action", "Export PDF…");
    exportPdf.addEventListener("click", () => this.askPdf(active));
    const exportFountain = button("draft-action", "Export Fountain…");
    exportFountain.addEventListener("click", () => {
      this.dismiss();
      this.side.exportDraft({ kind: "exportFountain" });
    });
    const exportFdx = button("draft-action", "Export Final Draft…");
    exportFdx.addEventListener("click", () => {
      this.dismiss();
      this.side.exportDraft({ kind: "exportFdx" });
    });
    const remove = button("draft-action danger", "Delete…");
    remove.disabled = rows.length === 1;
    if (remove.disabled) remove.append(el("small", "", "A project needs at least one draft"));
    remove.addEventListener("click", () => void this.askDelete(project.folder, file, active));

    this.menu.replaceChildren(
      heading,
      ...rows.map((row) => row.button),
      el("hr"),
      fork,
      rename,
      exportPdf,
      exportFountain,
      exportFdx,
      remove,
    );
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
      const format = date.getFullYear() === now.getFullYear() ? SHORT_DATE : OLD_DATE;
      row.time.textContent = age >= 0 && age < 60_000 ? "Now" : format.format(date);
    }
  }

  private showFork(fork: HTMLButtonElement, active: string): void {
    const form = el("form");
    const field = el("div", "draft-fork");
    const input = nameInput();
    input.placeholder = "New draft’s name";
    input.setAttribute("aria-label", "Name for the new draft");
    input.setAttribute("aria-describedby", "draft-fork-note");
    const note = el(
      "div",
      "draft-note",
      `Copies “${active}” as it is now. The original stays unchanged.`,
    );
    note.id = "draft-fork-note";
    field.append(input, button("draft-submit", "Fork", "submit"));
    form.append(field, note);
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      const name = submittedName(input);
      if (!name) return;
      this.dismiss();
      this.side.changeDraft({ kind: "fork", name });
    });
    fork.before(form);
    input.focus();
    fork.remove();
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

  private askPdf(active: string): void {
    this.dismiss();
    const note = el("p", "", `“${active}”, page for page as Tir shows it, on white paper.`);
    note.id = "draft-pdf-note";
    const titlePage = el("input");
    titlePage.type = "checkbox";
    titlePage.checked = true;
    const toggle = el("label", "draft-toggle");
    toggle.append(titlePage, "Include the title page");
    this.dialog.ask({
      title: "Export PDF",
      content: [note, toggle],
      confirm: "Export…",
      describedBy: note.id,
      focus: ({ confirm }) => confirm,
      submitted: () => {
        this.dialog.close();
        this.side.exportDraft({ kind: "exportPdf", titlePage: titlePage.checked });
      },
    });
  }
}
