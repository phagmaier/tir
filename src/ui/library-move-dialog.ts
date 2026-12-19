import { type FolderNameProblem, folderNameProblem } from "../core/file-names.ts";
import { Dialog } from "./dialog.ts";
import { el, type IconName, icon } from "./dom.ts";
import { errorMessage } from "./messages.ts";

export interface LibraryMoveSide {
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

export const MOVING = "Saving your work and moving the library…";
export const WAITING_FOR_BACKUP = "Waiting for the backup in progress to finish…";

const NAME_ID = "library-move-name";
const PROBLEM_ID = "library-move-problem";

interface Place {
  readonly location: string;
  readonly name: string;
}

const TRAILING_SLASHES = /(?<=.)\/+$/u;

function placeOf(shown: string): Place {
  const path = shown.replace(TRAILING_SLASHES, "");
  const cut = path.lastIndexOf("/");
  if (cut < 0) return { location: "", name: path };
  return { location: path.slice(0, cut) || "/", name: path.slice(cut + 1) };
}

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
  private readonly location = el("dd");
  private readonly path = el("dd");
  private readonly progress = el("div", "move-progress");
  private readonly confirm: HTMLButtonElement;
  private readonly cancel: HTMLButtonElement;
  private current: Place = { location: "", name: "" };
  private moving = false;

  constructor(side: LibraryMoveSide) {
    this.side = side;
    this.dialog = new Dialog("dialog library-move-dialog", "library-move-title", {
      held: () => this.moving,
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
    const rows = el("dl", "library-move-place");
    rows.append(el("dt", "", "Location"), this.location, el("dt", "", "New path"), this.path);
    this.progress.setAttribute("role", "status");
    this.progress.setAttribute("aria-live", "polite");
    const { form, dismiss, confirm } = this.dialog.form({
      title: "Move or rename library",
      content: [field, rows, el("p", "", HOW_IT_MOVES), this.progress],
      confirm: "Rename and restart",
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
    return this.dialog.open;
  }

  show(shown: string): void {
    this.current = placeOf(shown);
    this.location.textContent = this.current.location;
    this.name.value = this.current.name;
    this.progress.replaceChildren();
    this.setMoving(false);
    this.dialog.showModal(this.name);
    this.name.select();
  }

  close(): void {
    if (!this.moving) this.dialog.close();
  }

  waiting(): void {
    if (this.moving) this.progress.replaceChildren(note("spin", WAITING_FOR_BACKUP));
  }

  private get typed(): string {
    return this.name.value.trim();
  }

  private check(): FolderNameProblem | "unchanged" | null {
    const name = this.typed;
    const problem = folderNameProblem(name);
    this.problem.replaceChildren(...(problem ? [note("alert", PROBLEMS[problem])] : []));
    this.name.setAttribute("aria-invalid", String(problem !== null));
    this.path.textContent = problem ? "—" : inLocation(this.current.location, name);
    const result = problem ?? (name === this.current.name ? "unchanged" : null);
    this.confirm.disabled = this.moving || result !== null;
    return result;
  }

  private async submit(): Promise<void> {
    if (this.moving || this.check() !== null) return;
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
    this.name.readOnly = on;
    this.cancel.disabled = on;
    this.check();
  }
}
