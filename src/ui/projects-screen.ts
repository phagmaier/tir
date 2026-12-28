import type { BackupStatus, Coverage } from "./backup.ts";
import { largeCoverOf, thumbnailOf, unreadableCover } from "./cover.ts";
import { askForCover } from "./cover-dialog.ts";
import { deskKey } from "./desk.ts";
import { Dialog } from "./dialog.ts";
import { button, el, filterField, icon } from "./dom.ts";
import { releaseEscape, takeEscape } from "./escape.ts";
import { fieldHistory } from "./field-history.ts";
import { askWhereItGoes, reportImport } from "./import-dialogs.ts";
import type { Library, Project } from "./library.ts";
import { COULD_NOT_READ_LIBRARY, errorMessage } from "./messages.ts";
import { FIRST_DRAFT } from "./opening.ts";
import { moveFocusAmong, Popover, UP_AND_DOWN } from "./popover.ts";
import type { Projects, ScriptImport } from "./projects.ts";
import {
  activeDraftName,
  deletion,
  draftsText,
  folderNow,
  moreLabel,
  type PageCounter,
  pagesText,
  projectSearchKey,
  projectsText,
  type Row,
  rows,
  whenEdited,
} from "./projects-list.ts";
import type { SaveStatus } from "./saving.ts";
import { type StatusIndicator, statusIndicator } from "./status-indicator.ts";

export interface ScreenSide {
  readonly projects: Projects;
  readonly pages: PageCounter;
  list(): Promise<Library>;
  libraryPlace(): Promise<string>;
  settleReportingFailure(): Promise<unknown>;
  openFolder(): string | null;
  guardScript(): void;
  visibilityChanged(): void;
  back(): void;
  rememberPlace(): () => void;
  backupOf(folder: string): Promise<Coverage>;
  readonly backupPanel: {
    toggle(anchor: HTMLElement, host: HTMLElement): void;
    close(refocus: boolean): void;
  };
  readonly themeSwitch: HTMLButtonElement;
}

const NEW_PROJECT_TITLE = "Untitled Screenplay";
const MOST_BESIDE_THE_OPEN_PROJECT = 3;
const BETWEEN_DETAILS = " · ";
const MENU_GAP_PX = 6;
const MENU_MARGIN_PX = 12;

type Listing =
  | { readonly kind: "listed"; readonly library: Library }
  | { readonly kind: "failed"; readonly error: string };

interface PagesToCount {
  readonly project: Project;
  readonly dom: HTMLElement;
}

interface Details {
  readonly dom: HTMLElement;
  readonly pages: PagesToCount;
}

interface Entry {
  readonly dom: HTMLElement;
  readonly pages: PagesToCount | null;
}

interface Field {
  readonly label: string;
  readonly value: string;
}

interface Question {
  readonly title: string;
  readonly text: string;
  readonly fields?: readonly Field[];
  readonly submit: string;
  readonly tone?: "primary" | "danger";
  readonly confirmed: (values: string[]) => void;
}

const placeUnknown = () => "";

function article(row: Row, className = "prow"): HTMLElement {
  const dom = el("article", className);
  dom.dataset.folder = row.folder;
  return dom;
}

function wordmark(): HTMLElement {
  const dom = el("span", "wordmark", "T");
  dom.append(el("span", "", "i"), "r");
  return dom;
}

function detailsOf(row: Row, project: Project, now: number): Details {
  const { info } = project;
  const pages = el("span");
  pages.hidden = true;
  const draft = el("div", "", activeDraftName(info));
  draft.append(pages);
  const drafts = [draftsText(info.drafts.length)];
  if (row.edited !== null) drafts.push(whenEdited(row.edited, now));
  const dom = el("div", "details");
  dom.append(draft, el("div", "", drafts.join(BETWEEN_DETAILS)));
  if (row.showFolder) dom.append(el("div", "", `Folder “${row.folder}”`));
  return { dom, pages: { project, dom: pages } };
}

function problemOf(row: Row): HTMLElement {
  const dom = el("div", "problem");
  dom.innerHTML = icon("alert", 16);
  dom.append(el("span", "", `Tir can’t open it. ${row.problem ?? ""}`));
  return dom;
}

function notice(heading: string, text: string): HTMLElement {
  const dom = el("div", "notice");
  dom.append(el("h2", "", heading), el("p", "", text));
  return dom;
}

function unreadableLibrary(reason: string): HTMLElement {
  const dom = notice(COULD_NOT_READ_LIBRARY, reason);
  dom.classList.add("failed");
  dom.firstElementChild?.insertAdjacentHTML("afterbegin", icon("alert", 22));
  return dom;
}

function emptyLibrary(place: string | null): HTMLElement {
  const dom = notice(
    "No projects yet",
    "Start a new script, or bring one in from a Fountain or Final Draft file.",
  );
  if (place) {
    const where = el("p", "", "Your library lives in ");
    where.append(el("code", "", place), ".");
    dom.append(where);
  }
  return dom;
}

function describeBy(control: HTMLElement, ...described: readonly HTMLElement[]): void {
  control.setAttribute("aria-describedby", described.map(({ id }) => id).join(" "));
}

function placeBesideMore(menu: HTMLElement, more: HTMLElement): void {
  const { top, right, bottom } = more.getBoundingClientRect();
  const { offsetWidth: width, offsetHeight: height } = menu;
  const below = bottom + MENU_GAP_PX;
  const fitsBelow = below + height + MENU_MARGIN_PX <= innerHeight;
  const above = Math.max(MENU_MARGIN_PX, top - height - MENU_GAP_PX);
  menu.style.top = `${fitsBelow ? below : above}px`;
  menu.style.left = `${Math.min(innerWidth - width - MENU_MARGIN_PX, right - width)}px`;
}

export class ProjectsScreen {
  private readonly side: ScreenSide;
  private readonly root: HTMLElement;
  private readonly scroller: HTMLElement;
  private readonly count: HTMLElement;
  private readonly filter = filterField("projects-filter", "Filter projects");
  private readonly filterHistory = fieldHistory(this.filter.field);
  private applyFilter: (() => void) | null = null;
  private readonly body: HTMLElement;
  private readonly menu: HTMLElement;
  private readonly rowMenu: Popover;
  private readonly dialog: Dialog;
  private readonly indicator: StatusIndicator;
  private shownNow = false;
  private actionUnderWay = false;
  private relistPending = false;
  private generation = 0;
  private listed: readonly Row[] = [];
  private questionsAsked = 0;
  private returnToPlace = () => {};
  private knownLibraryPlace: string | null = null;

  constructor(side: ScreenSide) {
    this.side = side;
    this.root = el("section");
    this.root.id = "projects";
    this.root.hidden = true;
    this.root.tabIndex = -1;
    this.root.setAttribute("aria-label", "Projects");

    const bar = el("header", "projects-bar");
    const right = el("div", "bar-right");
    bar.append(wordmark(), right);
    this.indicator = statusIndicator(right, (anchor) => side.backupPanel.toggle(anchor, this.root));
    right.append(side.themeSwitch);

    const head = el("div", "projects-head");
    this.count = el("span", "count");
    this.count.setAttribute("role", "status");
    this.filter.field.addEventListener("input", () => {
      this.rowMenu.close(false);
      this.applyFilter?.();
    });
    this.filter.clear.addEventListener("click", () => {
      this.clearFilter();
      this.filter.field.focus();
    });
    const acts = el("div", "acts");
    acts.append(...this.actions());
    head.append(el("h1", "", "Projects"), this.count, acts, this.filter.box);
    this.body = el("div");
    const wrap = el("div", "projects-wrap");
    wrap.append(head, this.body);
    this.scroller = el("div", "projects-scroll");
    this.scroller.append(wrap);
    this.scroller.addEventListener("scroll", () => this.rowMenu.close(false), { passive: true });

    this.menu = el("div", "pop action-menu");
    this.menu.setAttribute("role", "menu");
    this.rowMenu = new Popover(this.menu, {
      closesOn: ["click"],
      onResize: "stay",
      place: placeBesideMore,
      refocus: (more) => more.focus(),
    });
    this.dialog = new Dialog("dialog", "dialog-title", {
      closed: () => {
        if (this.relistPending) this.relist();
      },
    });

    this.root.append(bar, this.scroller, this.menu, this.dialog.element);
    document.body.append(this.root);
  }

  get shown(): boolean {
    return this.shownNow;
  }

  get dialogOpen(): boolean {
    return this.dialog.open;
  }

  async show(saved: SaveStatus): Promise<void> {
    if (this.shownNow) return;
    this.shownNow = true;
    this.returnToPlace = this.side.rememberPlace();
    this.side.guardScript();
    this.indicator.saved(saved);
    this.forgetLastListing();
    this.root.hidden = false;
    document.documentElement.classList.add("projects-shown");
    this.focus();
    addEventListener("keydown", this.onKey, true);
    takeEscape(this.escaped);
    this.side.visibilityChanged();
    await this.refresh({ preventScroll: false });
  }

  hide(focusScript?: () => void): void {
    if (!this.shownNow) return;
    this.shownNow = false;
    this.relistPending = false;
    this.generation++;
    this.rowMenu.close(false);
    this.side.backupPanel.close(false);
    if (this.dialog.open) this.dialog.close();
    removeEventListener("keydown", this.onKey, true);
    releaseEscape(this.escaped);
    this.root.hidden = true;
    document.documentElement.classList.remove("projects-shown");
    this.side.guardScript();
    focusScript?.();
    this.returnToPlace();
    this.side.visibilityChanged();
  }

  focus(): void {
    this.root.focus({ preventScroll: true });
  }

  keepFocus(): void {
    if (!this.root.contains(document.activeElement)) this.focus();
  }

  saved(status: SaveStatus): void {
    this.indicator.saved(status);
  }

  backup(status: BackupStatus): void {
    this.indicator.backup(status);
  }

  relist(): void {
    if (!this.shownNow) return;
    this.relistPending = this.actionUnderWay || this.dialog.open;
    if (!this.relistPending) void this.refresh();
  }

  setEditable(on: boolean): void {
    this.root.inert = !on;
    if (on && this.shownNow) this.focus();
  }

  private forgetLastListing(): void {
    this.count.textContent = "";
    this.filter.box.hidden = true;
    this.filterHistory.reset("");
    this.applyFilter = null;
    this.body.replaceChildren();
    this.listed = [];
  }

  private readonly onKey = (event: KeyboardEvent) => {
    if (event.isComposing) return;
    if (this.rowMenu.isOpen && event.code === "Tab") {
      if (event.shiftKey) event.preventDefault();
      this.rowMenu.close(true);
      return;
    }
    if (this.rowMenu.isOpen) {
      moveFocusAmong([...this.menu.querySelectorAll<HTMLElement>("button")], event, UP_AND_DOWN);
      if (event.defaultPrevented) return;
    }
    const action = this.windowKey(event);
    if (!action || action === "leaveFocus") return;
    event.stopPropagation();
    event.preventDefault();
  };

  private readonly escaped = (event: KeyboardEvent): boolean => {
    if (this.windowKey(event) !== "leaveFocus") return false;
    if (this.filter.field.value) {
      this.clearFilter();
      const focused = document.activeElement;
      if (focused?.closest(".prow")) focused.scrollIntoView({ block: "nearest" });
    } else if (!this.actionUnderWay) this.side.back();
    return true;
  };

  private clearFilter(): void {
    this.filterHistory.replace("");
  }

  private windowKey(event: KeyboardEvent) {
    return deskKey(event, {
      focus: true,
      reading: false,
      inScript: false,
      onTheDesk: false,
      onBackToWriting: false,
      escTaken: false,
      inBar: false,
      inField: false,
      inPopup: false,
      inPreview: false,
    });
  }

  private actions(): HTMLButtonElement[] {
    const imports = button("btn");
    imports.innerHTML = icon("import", 16);
    imports.append("Import…");
    imports.title = "Import a Fountain or Final Draft file";
    imports.addEventListener("click", () => void this.importScript());
    const create = button("btn");
    create.innerHTML = icon("plus", 16);
    create.append("New project");
    create.dataset.create = "";
    create.addEventListener("click", () => this.newProject());
    return [imports, create];
  }

  private async whileBusy<T>(action: () => Promise<T>): Promise<T | undefined> {
    if (this.actionUnderWay) return;
    this.actionUnderWay = true;
    this.root.setAttribute("aria-busy", "true");
    try {
      return await action();
    } finally {
      this.actionUnderWay = false;
      this.root.removeAttribute("aria-busy");
      if (this.relistPending) this.relist();
    }
  }

  private act<T>(action: () => Promise<T>): Promise<T | undefined> {
    return this.whileBusy(async () => {
      const result = await action();
      if (this.shownNow) {
        this.relistPending = false;
        await this.refresh();
      }
      return result;
    });
  }

  private async refresh(scrolling: FocusOptions = { preventScroll: true }): Promise<void> {
    const generation = ++this.generation;
    await this.side.settleReportingFailure();
    const listing = await this.listing();
    if (generation !== this.generation) return;
    const list = listing.kind === "listed" ? rows(listing.library, this.side.openFolder()) : [];
    this.rowMenu.close(true);
    const focused = document.activeElement;
    const toCount = this.render(listing, list);
    const keptFocus =
      focused !== this.root && this.root.contains(focused) && !focused?.closest("[hidden]");
    if (!keptFocus) this.controlInPlaceOf(focused, list)?.focus(scrolling);
    this.listed = list;
    void this.countPages(generation, toCount);
  }

  private controlInPlaceOf(focused: Element | null, list: readonly Row[]): HTMLElement | null {
    const listedFolder = focused?.closest<HTMLElement>(".prow")?.dataset.folder ?? "";
    const folder = folderNow(listedFolder, this.listed, list);
    const control = focused?.matches(".more") ? ".more" : ":is(.open, .more)";
    return (
      this.body.querySelector<HTMLElement>(
        `.prow:not([hidden])[data-folder="${CSS.escape(folder)}"] ${control}`,
      ) ??
      this.body.querySelector<HTMLElement>(".prow:not([hidden]) .open") ??
      (this.filter.box.hidden
        ? this.root.querySelector<HTMLElement>("[data-create]")
        : this.filter.field)
    );
  }

  private async listing(): Promise<Listing> {
    let library: Library;
    try {
      library = await this.side.list();
    } catch (failed) {
      return { kind: "failed", error: errorMessage(failed) };
    }
    if (!library.projects.length && !library.unreadable.length && this.knownLibraryPlace === null) {
      this.knownLibraryPlace = await this.side.libraryPlace().catch(placeUnknown);
    }
    return { kind: "listed", library };
  }

  private render(listing: Listing, list: readonly Row[]): PagesToCount[] {
    const count = listing.kind === "listed" ? listing.library.projects.length : 0;
    this.filter.box.hidden = count === 0;
    if (!count) {
      this.count.textContent = "";
      this.filterHistory.reset("");
      this.applyFilter = null;
    }
    if (listing.kind === "failed") {
      this.body.replaceChildren(unreadableLibrary(listing.error));
      return [];
    }
    if (list.length === 0) {
      this.body.replaceChildren(emptyLibrary(this.knownLibraryPlace));
      return [];
    }
    return this.renderProjects(list, count);
  }

  private renderProjects(list: readonly Row[], count: number): PagesToCount[] {
    const now = Date.now();
    const books = el("div", "books");
    const others = el("section", "others");
    const heading = el("h2", "", "Other projects");
    const toCount: PagesToCount[] = [];
    const searchable: { dom: HTMLElement; key: string }[] = [];
    let feature: HTMLElement | null = null;
    for (const [index, row] of list.entries()) {
      const { dom, pages } = this.entryFor(row, index, now);
      if (pages) {
        toCount.push(pages);
        searchable.push({ dom, key: projectSearchKey(row.name) });
      }
      if (row.open) feature = dom;
      else others.append(dom);
    }
    if (feature) {
      books.append(feature);
      others.prepend(heading);
    }
    if (list.length > (feature ? 1 : 0)) books.append(others);
    this.body.replaceChildren(books);
    const total = count ? projectsText(count) : "";
    const unreadable = list.length - count;
    const none = notice("No matching projects", "Try another name or clear the filter.");
    this.applyFilter = () => {
      const query = this.filter.field.value;
      this.filter.clear.hidden = !query;
      const words = projectSearchKey(query).split(/\s+/u).filter(Boolean);
      let matches = 0;
      for (const { dom, key } of searchable) {
        const show = words.every((word) => key.includes(word));
        if (dom.hidden === show) dom.hidden = !show;
        if (show) matches++;
      }
      const featured = feature !== null && !feature.hidden;
      const remaining = unreadable + matches - (featured ? 1 : 0);
      books.classList.toggle("plain", !featured);
      books.classList.toggle("below", featured && remaining > MOST_BESIDE_THE_OPEN_PROJECT);
      others.hidden = !remaining;
      heading.hidden = !featured;
      this.count.textContent = words.length ? `${matches} of ${total}` : total;
      if (words.length && !matches) {
        if (!none.isConnected) this.body.prepend(none);
      } else none.remove();
    };
    this.applyFilter();
    return toCount;
  }

  private entryFor(row: Row, index: number, now: number): Entry {
    const { project } = row;
    if (!project) return { dom: this.unreadableRowFor(row), pages: null };
    const details = detailsOf(row, project, now);
    details.dom.id = `project-details-${index}`;
    const dom = row.open
      ? this.featureFor(row, project, details.dom)
      : this.rowFor(row, project, details.dom);
    return { dom, pages: details.pages };
  }

  private featureFor(row: Row, project: Project, details: HTMLElement): HTMLElement {
    const dom = article(row, "prow featured");
    const name = el("h2", "", row.name);
    name.id = "open-project-name";
    const resume = button("open", "Resume writing");
    const arrow = el("span", "", "→");
    arrow.setAttribute("aria-hidden", "true");
    resume.append(arrow);
    describeBy(resume, name, details);
    resume.addEventListener("click", () => {
      if (!this.actionUnderWay) this.side.back();
    });
    const description = el("div", "description");
    description.append(el("span", "", "Open now"), name, details, resume);
    dom.append(largeCoverOf(project), description, this.moreButton(row));
    return dom;
  }

  private rowFor(row: Row, project: Project, details: HTMLElement): HTMLElement {
    const dom = article(row);
    const open = button("open", row.name);
    describeBy(open, details);
    open.addEventListener("click", () => void this.act(() => this.side.projects.open(project)));
    const name = el("h3");
    name.append(open);
    const text = el("div");
    text.append(name, details);
    dom.append(thumbnailOf(project), text, this.moreButton(row));
    return dom;
  }

  private unreadableRowFor(row: Row): HTMLElement {
    const dom = article(row);
    const text = el("div");
    text.append(el("h3", "", row.name), problemOf(row));
    dom.append(unreadableCover(), text, this.moreButton(row));
    return dom;
  }

  private moreButton(row: Row): HTMLButtonElement {
    const more = button("more");
    more.innerHTML = icon("dots", 16);
    more.title = moreLabel(row);
    more.setAttribute("aria-label", more.title);
    more.setAttribute("aria-haspopup", "menu");
    more.setAttribute("aria-expanded", "false");
    more.addEventListener("click", () => this.openMenu(row, more));
    return more;
  }

  private async countPages(generation: number, toCount: readonly PagesToCount[]): Promise<void> {
    for (const { project, dom } of toCount) {
      const pages = await this.side.pages.count(project);
      if (generation !== this.generation) return;
      if (pages === null) continue;
      dom.textContent = `${BETWEEN_DETAILS}${pagesText(pages)}`;
      dom.hidden = false;
    }
  }

  private openMenu(row: Row, more: HTMLElement): void {
    const again = this.rowMenu.anchor === more;
    this.rowMenu.close(false);
    if (again || this.actionUnderWay) return;
    const item = (label: string, chosen: () => void, className = "item") => {
      const dom = button(className, label);
      dom.setAttribute("role", "menuitem");
      dom.addEventListener("click", () => {
        this.rowMenu.close(true);
        chosen();
      });
      return dom;
    };
    const { project } = row;
    const items = project
      ? [
          item("Rename…", () => this.renameProject(project)),
          item("Change cover…", () => this.changeCover(project)),
        ]
      : [];
    items.push(item("Delete…", () => void this.deleteProject(row), "item danger"));
    this.menu.replaceChildren(...items);
    this.rowMenu.open(more);
    items[0]?.focus();
  }

  private newProject(): void {
    if (this.actionUnderWay) return;
    this.ask({
      title: "New project",
      text: "A feature screenplay with one draft. You can fill in its title page later.",
      fields: [
        { label: "Title", value: NEW_PROJECT_TITLE },
        { label: "First draft's name", value: FIRST_DRAFT },
      ],
      submit: "Create",
      confirmed: ([title = "", draft = ""]) => {
        const name = title.trim() || NEW_PROJECT_TITLE;
        void this.act(() => this.side.projects.create(name, draft.trim() || FIRST_DRAFT));
      },
    });
  }

  private async importScript(): Promise<void> {
    await this.whileBusy(async () => {
      const source = await this.side.projects.pickScript();
      if (!source || !this.shownNow) return;
      askWhereItGoes(this.dialog, source, this.side.openFolder(), (folder) => {
        void this.finishImport(source, folder);
      });
    });
  }

  private async finishImport(source: ScriptImport, folder: string | null): Promise<void> {
    const place = await this.act(() => this.side.projects.importFile(source, folder));
    if (!place || !this.shownNow) return;
    reportImport(this.dialog, source, place, folder, () => {
      void this.act(() => this.side.projects.open(place.project, place.file));
    });
  }

  private renameProject(project: Project): void {
    this.ask({
      title: "Rename project",
      text: "This renames the project in your library. Each draft's title page keeps its own title; change that from the title page.",
      fields: [{ label: "Name", value: project.info.name }],
      submit: "Rename",
      confirmed: ([value = ""]) => {
        const name = value.trim();
        if (!name || name === project.info.name) return;
        void this.act(() => this.side.projects.rename(project, name));
      },
    });
  }

  private changeCover(project: Project): void {
    this.questionsAsked++;
    askForCover(this.dialog, project, (cover) => {
      void this.act(() => this.side.projects.changeCover(project, cover));
    });
  }

  private async deleteProject(row: Row): Promise<void> {
    const asked = ++this.questionsAsked;
    const generation = this.generation;
    const coverage = await this.side.backupOf(row.folder);
    if (
      asked !== this.questionsAsked ||
      generation !== this.generation ||
      this.root.inert ||
      this.dialog.open
    ) {
      return;
    }
    this.ask({
      title: `Delete “${row.name}”?`,
      text: deletion(row, coverage),
      submit: "Delete project",
      tone: "danger",
      confirmed: () => void this.act(() => this.side.projects.remove(row, row.name)),
    });
  }

  private ask({ title, text, fields = [], submit, tone = "primary", confirmed }: Question): void {
    this.questionsAsked++;
    const inputs = fields.map(({ value }, index) => {
      const input = el("input");
      input.type = "text";
      input.id = `dialog-field-${index}`;
      input.value = value;
      input.spellcheck = false;
      input.autocomplete = "off";
      fieldHistory(input);
      return input;
    });
    const labelled = fields.map(({ label }, index) => {
      const field = el("div", "field");
      const input = inputs[index] as HTMLInputElement;
      const name = el("label", "", label);
      name.htmlFor = input.id;
      field.append(name, input);
      return field;
    });
    const first = inputs[0];
    this.dialog.ask({
      title,
      content: [el("p", "", text), ...labelled],
      confirm: submit,
      tone,
      focus: ({ dismiss }) => first ?? dismiss,
      submitted: () => {
        this.dialog.close();
        confirmed(inputs.map((input) => input.value));
      },
    });
    first?.select();
  }
}
