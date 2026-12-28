import {
  type Action,
  ago,
  type BackupStatus,
  type Checked,
  checkedNote,
  EXAMPLE_ADDRESS,
  type Note,
  panel,
  repository,
  type Words,
} from "./backup.ts";
import { Dialog } from "./dialog.ts";
import { button, el, icon } from "./dom.ts";
import { fieldHistory } from "./field-history.ts";
import { LibraryMoveDialog, type LibraryPlace } from "./library-move-dialog.ts";
import { errorMessage, SHOW_IN_FOLDER } from "./messages.ts";
import { Popover, placeWithinWindow } from "./popover.ts";
import type { SaveState, SaveStatus } from "./saving.ts";
import { scrollByKey } from "./scroll-by-key.ts";
import type { Toast } from "./toast.ts";

export interface BackupSide {
  status(): BackupStatus;
  saved(): SaveStatus;
  place(): Promise<string>;
  showLibrary(): void;
  backUpNow(): Promise<BackupStatus | null>;
  connect(address: string): Promise<Checked>;
  openBackup(address: string): Promise<boolean>;
  libraryMovePlace(): Promise<LibraryPlace>;
  chooseLibraryLocation(): Promise<string | null>;
  moveLibrary(name: string): Promise<boolean>;
  library(): Promise<{ readonly projects: number; readonly drafts: number }>;
  readonly toast: Toast;
  focusScript(): void;
}

function written(words: Words): Node[] {
  return words.map((part) =>
    typeof part === "string" ? document.createTextNode(part) : el("code", "", part.code),
  );
}

function note({ tone, icon: name, words }: Note): HTMLElement {
  const dom = el("div", `note${tone ? ` ${tone}` : ""}`);
  const mark = el("span", "note-icon");
  mark.innerHTML = icon(name, 15);
  const text = el("span");
  text.append(...written(words));
  dom.append(mark, text);
  return dom;
}

const LABELS: Readonly<Record<Action, string>> = {
  connect: "Connect a repository…",
  backUpNow: "Back up now",
  resume: "Resume backup",
  change: "Change repository…",
};

const ON_THIS_MACHINE: Readonly<Record<SaveState, string>> = {
  saved: "Saved",
  saving: "Saving…",
  failed: "Not saved",
};

export const MOVE_OR_RENAME = "Move or rename…";

const TAKES_FOCUS_WHILE_ITS_BUTTON_WAITS = -1;
const LIBRARY_PLACE = "backup-library";

export class BackupPanel {
  private readonly side: BackupSide;
  private readonly pop = el("div", "pop backup-panel");
  private readonly popover: Popover;
  private readonly dialog: Dialog;
  private readonly mover: LibraryMoveDialog;
  private readonly address = el("input");
  private readonly addressHistory = fieldHistory(this.address);
  private readonly result = el("div", "connect-result");
  private readonly go: HTMLButtonElement;
  private readonly cancel: HTMLButtonElement;
  private readonly statusBar: HTMLElement;
  private anchor: HTMLElement | null = null;
  private place = "";
  private backUpWaiting = false;
  private checking = false;
  private connected = false;
  private holds = false;
  private labelToRefocus: string | null = null;

  constructor(statusBar: HTMLElement, side: BackupSide) {
    this.side = side;
    this.statusBar = statusBar;
    this.pop.id = "backup";
    this.pop.setAttribute("role", "dialog");
    this.pop.setAttribute("aria-label", "Backup");
    this.pop.tabIndex = TAKES_FOCUS_WHILE_ITS_BUTTON_WAITS;
    this.popover = new Popover(this.pop, {
      closesOn: ["click", "focusin"],
      onResize: "place",
      place: placeWithinWindow,
      closedFromOutside: () => {
        if (document.activeElement === document.body) this.side.focusScript();
      },
    });
    this.pop.addEventListener("keydown", (event) => scrollByKey(this.pop, event));
    statusBar.append(this.pop);
    void side
      .place()
      .catch(() => "")
      .then((place) => {
        this.place = place;
        this.update();
      });

    this.dialog = new Dialog("dialog connect-dialog", "connect-title", {
      held: () => this.checking,
      closed: () => this.refocusAnchor(),
    });
    this.mover = new LibraryMoveDialog({
      place: () => side.libraryMovePlace(),
      choose: () => side.chooseLibraryLocation(),
      move: (name) => side.moveLibrary(name),
      closed: () => this.refocusAnchor(),
    });
    const intro = el(
      "p",
      "",
      "Tir records your library in git and pushes it to a private GitHub repository, using this machine's existing git login. It stores no passwords or tokens.",
    );
    const field = el("div", "field");
    this.address.id = "connect-address";
    this.address.type = "text";
    this.address.spellcheck = false;
    this.address.autocomplete = "off";
    this.address.setAttribute("aria-describedby", "connect-help");
    const label = el("label", "", "Repository address");
    label.htmlFor = this.address.id;
    const help = el("span", "help");
    help.append(
      ...written([
        "Paste the address of a new, empty private repository or an existing Tir backup, such as ",
        { code: EXAMPLE_ADDRESS },
        ".",
      ]),
    );
    help.id = "connect-help";
    field.append(label, this.address, help);
    this.result.setAttribute("role", "status");
    this.result.setAttribute("aria-live", "polite");
    const { form, dismiss, confirm } = this.dialog.form({
      title: "Back up to GitHub",
      content: [intro, field, this.result],
      confirm: "Check and connect",
      submitted: () => void this.check(),
    });
    this.go = confirm;
    this.cancel = dismiss;
    this.address.addEventListener("input", () => this.unconnect());
    this.dialog.element.append(form);
    document.body.append(this.dialog.element);
  }

  dismissForFocusMode(): void {
    if (!this.popover.isOpen) return;
    this.close(false);
    this.side.focusScript();
  }

  get dialogOpen(): boolean {
    return this.dialog.open || this.mover.open;
  }

  libraryMoveWaiting(): void {
    this.mover.waiting();
  }

  private refocusAnchor(): void {
    this.anchor?.focus({ preventScroll: true });
  }

  toggle(anchor: HTMLElement, host: HTMLElement = this.statusBar): void {
    if (this.popover.isOpen) {
      this.close(true);
      return;
    }
    this.anchor = anchor;
    if (this.pop.parentElement !== host) host.append(this.pop);
    this.render();
    this.popover.open(anchor);
    this.pop.querySelector<HTMLButtonElement>(".actions button:enabled")?.focus();
    this.pop.scrollTop = 0;
  }

  update(): void {
    if (this.popover.isOpen) this.render();
  }

  close(refocus: boolean): void {
    if (this.dialog.open) this.dialog.close();
    if (this.mover.open) this.mover.close();
    this.popover.close(refocus);
  }

  private render(): void {
    const status = this.side.status();
    const saved = this.side.saved();
    const now = Date.now();
    const view = panel(status, saved, now);
    const heading = el("h2", "", view.heading);
    const mark = el("span", `bp-ic${view.tone ? ` ${view.tone}` : ""}`);
    mark.innerHTML = icon(view.icon, 16);
    heading.prepend(mark);
    const parts: Node[] = [heading, el("p", "", view.text)];
    if (view.note) {
      const extra = el("p");
      extra.append(...written(view.note));
      parts.push(extra);
    }
    const rows = el("dl");
    const row = (name: string, value: string) => {
      const shown = el("dd", "", value);
      rows.append(el("dt", "", name), shown);
      return shown;
    };
    row("On this machine", ON_THIS_MACHINE[saved.state]);
    if (status.remote) {
      if (status.backedUp !== null) row("Last backup", ago(status.backedUp, now));
      row("Repository", `${repository(status.remote)}${status.private ? " ·\u00a0private" : ""}`);
    }
    if (this.place) {
      row("Library", this.place).id = LIBRARY_PLACE;
      rows.append(this.libraryActions());
    }
    row("Saving", "Automatic, a moment after you stop typing");
    const actions = el("div", "actions");
    for (const action of view.actions) {
      const quiet = action === "change";
      const dom = button(`btn ${quiet ? "quiet" : "primary"}`, LABELS[action]);
      if (action === "backUpNow" || action === "resume") {
        dom.disabled = this.backUpWaiting || (action === "backUpNow" && view.busy);
      }
      dom.addEventListener("click", () => this.act(action));
      actions.append(dom);
    }
    parts.push(rows, actions);
    const focusedLabel = this.focusedLabel();
    this.pop.replaceChildren(...parts);
    this.labelToRefocus = null;
    if (focusedLabel !== null) this.refocusAfterRedraw(actions, focusedLabel);
    this.popover.place();
  }

  private libraryActions(): HTMLElement {
    const actions = el("dd", "library-actions");
    const show = button("btn quiet", SHOW_IN_FOLDER);
    show.setAttribute("aria-describedby", LIBRARY_PLACE);
    show.addEventListener("click", () => this.side.showLibrary());
    const move = button("btn quiet", MOVE_OR_RENAME);
    move.setAttribute("aria-describedby", LIBRARY_PLACE);
    move.addEventListener("click", () => {
      this.close(false);
      void this.mover.show().catch((error: unknown) => {
        this.side.toast(errorMessage(error));
        this.refocusAnchor();
      });
    });
    actions.append(show, move);
    return actions;
  }

  private focusedLabel(): string | null {
    const active = document.activeElement;
    if (active === this.pop) return this.labelToRefocus;
    return this.pop.contains(active) ? (active as HTMLElement).textContent : null;
  }

  private refocusAfterRedraw(actions: HTMLElement, label: string): void {
    const again = [...this.pop.querySelectorAll("button")].find((dom) => dom.textContent === label);
    if (again && !again.disabled) again.focus();
    else if (again) {
      this.labelToRefocus = label;
      this.pop.focus();
    } else actions.querySelector<HTMLButtonElement>("button:enabled")?.focus();
  }

  private act(action: Action): void {
    if (action === "connect" || action === "change") {
      this.close(false);
      this.openConnect();
    } else void this.ask(action);
  }

  private async ask(action: "backUpNow" | "resume"): Promise<void> {
    this.backUpWaiting = true;
    this.render();
    const status = await this.side.backUpNow().catch(() => null);
    this.backUpWaiting = false;
    this.update();
    if (!status) return;
    if (status.problem) return;
    if (
      status.state === "backedUp" &&
      status.backedUp !== null &&
      !status.pending &&
      status.waiting === 0
    ) {
      this.side.toast(
        action === "resume" ? "Backup resumed. Up to date on GitHub." : "Up to date on GitHub.",
      );
    } else if (status.state === "offline") {
      this.side.toast("Still offline. Tir will back up as soon as GitHub is reachable.");
    } else if (status.state === "paused") {
      this.side.toast(
        action === "resume"
          ? (status.reason ?? "GitHub still has changes this machine doesn’t have.")
          : "Backup paused: GitHub has changes this machine doesn’t have.",
      );
    } else if (status.state === "failing") {
      this.side.toast("The backup did not finish. Tir keeps trying.");
    }
  }

  private openConnect(): void {
    this.addressHistory.reset("");
    this.unconnect();
    this.dialog.showModal(this.address);
  }

  private unconnect(): void {
    this.connected = false;
    this.holds = false;
    this.result.replaceChildren();
    this.go.textContent = "Check and connect";
    this.go.disabled = this.checking;
  }

  private async check(): Promise<void> {
    if (this.connected) {
      this.dialog.close();
      this.side.toast("Connected. Backups now go to GitHub.");
      return;
    }
    if (this.checking) return;
    const address = this.address.value.trim();
    if (!address) {
      this.result.replaceChildren(
        note({ tone: "warn", icon: "alert", words: ["Paste the repository’s address first."] }),
      );
      this.address.focus();
      return;
    }
    if (this.holds) {
      await this.openBackup(address);
      return;
    }
    this.setChecking(true);
    this.result.replaceChildren(
      note({
        tone: "",
        icon: "spin",
        words: ["Checking that this machine can reach the repository…"],
      }),
    );
    const checked = await this.side
      .connect(address)
      .catch((error: unknown): Checked => ({ result: "problem", reason: errorMessage(error) }));
    const library =
      checked.result === "connected"
        ? await this.side.library().catch(() => ({ projects: 0, drafts: 0 }))
        : { projects: 0, drafts: 0 };
    this.setChecking(false);
    const stillAskingAbout = this.dialog.open && this.address.value.trim() === address;
    if (!stillAskingAbout) {
      if (checked.result === "connected") this.side.toast("Connected. Backups now go to GitHub.");
      return;
    }
    this.result.replaceChildren(note(checkedNote(checked, library)));
    if (checked.result === "connected") {
      this.connected = true;
      this.go.textContent = "Done";
      this.go.focus();
    } else if (checked.result === "holds") {
      this.holds = true;
      this.go.textContent = "Review backup…";
      this.go.focus();
    } else this.address.focus();
  }

  private setChecking(on: boolean): void {
    this.checking = on;
    this.go.disabled = on;
    this.cancel.disabled = on;
    this.address.readOnly = on;
  }

  private async openBackup(address: string): Promise<void> {
    this.setChecking(true);
    this.result.replaceChildren(
      note({ tone: "", icon: "spin", words: ["Preparing the backup for review…"] }),
    );
    const opened = await this.side.openBackup(address).catch(errorMessage);
    if (opened === true) return;
    this.setChecking(false);
    if (!this.dialog.open) return;
    this.result.replaceChildren(
      note(
        checkedNote(
          opened === false ? { result: "holds" } : { result: "problem", reason: opened },
          { projects: 0, drafts: 0 },
        ),
      ),
    );
    this.go.focus();
  }
}
