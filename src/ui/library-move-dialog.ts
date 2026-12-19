import { type FolderNameProblem, folderNameProblem } from "../core/file-names.ts";
import { Dialog } from "./dialog.ts";
import { button, el, type IconName, icon } from "./dom.ts";
import { errorMessage } from "./messages.ts";

export interface LibraryPlace {
  readonly location: string;
  readonly name: string;
}

export interface LibraryMoveSide {
  place(): Promise<LibraryPlace>;
  choose(): Promise<string | null>;
  move(name: string): Promise<boolean>;
  closed(): void;
}

const PROBLEMS: Readonly<Record<FolderNameProblem, string>> = {
  empty: "Type a name for the library folder.",
  hidden: "A name starting with “.” would hide the folder.",
  slash: "A folder name can't contain “/” or “\\”.",
  control: "A folder name can't contain control characters or direction marks.",
  long: "That name is too long for a folder.",
};

export const HOW_IT_MOVES =
  "Tir saves your work, lets a backup in progress finish, then moves the folder and restarts. Projects, earlier versions and backup come with it.";

export const RENAME = "Rename and restart";
export const MOVE = "Move and restart";
export const CHOOSE = "Choose…";
export const MOVING = "Saving your work and moving the library…";
export const WAITING_FOR_BACKUP = "Waiting for the backup in progress to finish…";

const NAME_ID = "library-move-name";
const PROBLEM_ID = "library-move-problem";
const LOCATION_ID = "library-move-location";

function inLocation(location: string, name: string): string {
  return location.endsWith("/") ? `${location}${name}` : `${location}/${name}`;
}

function note(iconName: IconName, text: string, tone = ""): HTMLElement {
  const dom = el("div", `note${tone ? ` ${tone}` : ""}`);
  const mark = el("span", "note-icon");
  mark.innerHTML = icon(iconName, 15);
  dom.append(mark, el("span", "", text));
  return dom;
}

export class LibraryMoveDialog {
  private readonly side: LibraryMoveSide;
  private readonly dialog: Dialog;
  private readonly name = el("input");
  private readonly problem = el("div", "name-problem");
  private readonly location = el("span", "library-move-location");
  private readonly choose = button("btn quiet", CHOOSE);
  private readonly path = el("dd");
  private readonly progress = el("div", "move-progress");
  private readonly confirm: HTMLButtonElement;
  private readonly cancel: HTMLButtonElement;
  private current: LibraryPlace = { location: "", name: "" };
  private chosen = "";
  private opening = false;
  private openings = 0;
  private moving = false;
  private choosing = false;

  constructor(side: LibraryMoveSide) {
    this.side = side;
    this.dialog = new Dialog("dialog library-move-dialog", "library-move-title", {
      held: () => this.busy,
      closed: () => side.closed(),
    });
    const field = el("div", "field");
    this.name.id = NAME_ID;
    this.name.type = "text";
    this.name.spellcheck = false;
    this.name.autocomplete = "off";
    this.name.setAttribute("aria-describedby", PROBLEM_ID);
    const label = el("label", "", "Name");
    label.htmlFor = NAME_ID;
    this.problem.id = PROBLEM_ID;
    this.problem.setAttribute("aria-live", "polite");
    field.append(label, this.name, this.problem);
    this.location.id = LOCATION_ID;
    this.choose.setAttribute("aria-describedby", LOCATION_ID);
    const where = el("dd", "library-move-where");
    where.append(this.location, this.choose);
    this.choose.addEventListener("click", () => void this.chooseLocation());
    const rows = el("dl", "library-move-place");
    rows.append(el("dt", "", "Location"), where, el("dt", "", "New path"), this.path);
    this.progress.setAttribute("role", "status");
    this.progress.setAttribute("aria-live", "polite");
    const { form, dismiss, confirm } = this.dialog.form({
      title: "Move or rename library",
      content: [field, rows, el("p", "", HOW_IT_MOVES), this.progress],
      confirm: RENAME,
      submitted: () => void this.submit(),
    });
    this.confirm = confirm;
    this.cancel = dismiss;
    this.name.addEventListener("input", () => {
      this.progress.replaceChildren();
      this.check();
    });
    this.dialog.element.append(form);
    document.body.append(this.dialog.element);
  }

  get open(): boolean {
    return this.dialog.open || this.opening;
  }

  async show(): Promise<void> {
    if (this.open) return;
    const opening = ++this.openings;
    const withdrawn = () => opening !== this.openings;
    this.opening = true;
    try {
      const place = await this.side.place();
      if (!withdrawn()) this.present(place);
    } catch (error) {
      if (!withdrawn()) throw error;
    } finally {
      if (!withdrawn()) this.opening = false;
    }
  }

  close(): void {
    if (this.busy) return;
    this.openings++;
    this.opening = false;
    this.dialog.close();
  }

  waiting(): void {
    if (this.moving) this.progress.replaceChildren(note("spin", WAITING_FOR_BACKUP));
  }

  private get busy(): boolean {
    return this.moving || this.choosing;
  }

  private get typed(): string {
    return this.name.value.trim();
  }

  private present(place: LibraryPlace): void {
    this.current = place;
    this.chosen = place.location;
    this.location.textContent = place.location;
    this.name.value = place.name;
    this.progress.replaceChildren();
    this.setMoving(false);
    this.dialog.showModal(this.name);
    this.name.select();
  }

  private check(): FolderNameProblem | "unchanged" | null {
    const name = this.typed;
    const problem = folderNameProblem(name);
    this.problem.replaceChildren(...(problem ? [note("alert", PROBLEMS[problem])] : []));
    this.name.setAttribute("aria-invalid", String(problem !== null));
    this.path.textContent = problem ? "—" : inLocation(this.chosen, name);
    const renaming = this.chosen === this.current.location;
    this.confirm.textContent = renaming ? RENAME : MOVE;
    const result = problem ?? (renaming && name === this.current.name ? "unchanged" : null);
    this.confirm.disabled = this.busy || result !== null;
    this.choose.disabled = this.busy;
    return result;
  }

  private async chooseLocation(): Promise<void> {
    if (this.busy) return;
    this.choosing = true;
    this.progress.replaceChildren();
    this.hold();
    try {
      const picked = await this.side.choose();
      if (picked !== null) {
        this.chosen = picked;
        this.location.textContent = picked;
      }
    } catch (error) {
      this.progress.replaceChildren(note("alert", errorMessage(error), "warn"));
    } finally {
      this.choosing = false;
      this.hold();
      this.choose.focus();
    }
  }

  private async submit(): Promise<void> {
    if (this.busy || this.check() !== null) return;
    this.setMoving(true);
    this.progress.replaceChildren(note("spin", MOVING));
    try {
      if (await this.side.move(this.typed)) return;
      this.setMoving(false);
      this.progress.replaceChildren();
    } catch (error) {
      this.setMoving(false);
      this.progress.replaceChildren(note("alert", errorMessage(error), "warn"));
      this.name.focus();
    }
  }

  private setMoving(on: boolean): void {
    this.moving = on;
    this.hold();
  }

  private hold(): void {
    this.name.readOnly = this.busy;
    this.cancel.disabled = this.busy;
    this.check();
  }
}
