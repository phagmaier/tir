import { draftName } from "../core/project-file.ts";
import { Dialog } from "./dialog.ts";
import { button, el, icon } from "./dom.ts";
import type { DraftExport } from "./drafts.ts";
import { moveFocusAmong, Popover, placeWithinWindow, UP_DOWN_HOME_AND_END } from "./popover.ts";
import type { Place } from "./saving.ts";

interface ExportMenuSide {
  place(): Place | null;
  exportDraft(action: DraftExport): void;
  dismissDraftMenu(): void;
}

export class ExportMenu {
  private readonly menu = el("div", "pop action-menu");
  private readonly popover = new Popover(this.menu, {
    closesOn: ["click", "focusin"],
    onResize: "place",
    place: placeWithinWindow,
  });
  private readonly dialog = new Dialog("dialog export-dialog", "export-dialog-title");
  private readonly items: readonly HTMLButtonElement[];
  private readonly trigger: HTMLButtonElement;
  private readonly side: ExportMenuSide;

  constructor(trigger: HTMLButtonElement, side: ExportMenuSide) {
    this.trigger = trigger;
    this.side = side;
    trigger.hidden = true;
    trigger.innerHTML = icon("export", 16);
    trigger.append(el("span", "bar-label", "Export"));
    trigger.title = "Export as PDF, Final Draft or Fountain";
    trigger.setAttribute("aria-label", "Export");
    trigger.setAttribute("aria-haspopup", "menu");
    trigger.setAttribute("aria-expanded", "false");
    trigger.setAttribute("aria-controls", "export-menu");
    trigger.addEventListener("click", () => {
      if (this.popover.isOpen) this.dismiss();
      else this.open();
    });

    this.items = [
      this.item("Export PDF…", () => this.askPdf()),
      this.item("Export Final Draft", () => side.exportDraft({ kind: "exportFdx" })),
      this.item("Export Fountain", () => side.exportDraft({ kind: "exportFountain" })),
    ];
    this.menu.id = "export-menu";
    this.menu.setAttribute("role", "menu");
    this.menu.setAttribute("aria-label", "Export");
    this.menu.append(...this.items);
    this.menu.addEventListener("keydown", (event) => {
      if (event.isComposing) return;
      if (event.code === "Tab") {
        if (event.shiftKey) event.preventDefault();
        this.dismiss();
      } else moveFocusAmong(this.items, event, UP_DOWN_HOME_AND_END);
    });
    trigger.after(this.menu);
    document.body.append(this.dialog.element);
  }

  setPlace(place: Place | null): void {
    this.dismiss();
    if (this.dialog.open) this.dialog.close();
    this.trigger.hidden = place === null;
  }

  dismiss(): void {
    this.popover.close(true);
  }

  get dialogOpen(): boolean {
    return this.dialog.open;
  }

  private open(): void {
    if (!this.side.place()) return;
    this.side.dismissDraftMenu();
    this.popover.open(this.trigger);
    this.items[0]?.focus();
  }

  private item(label: string, chosen: () => void): HTMLButtonElement {
    const dom = button("item", label);
    dom.setAttribute("role", "menuitem");
    dom.addEventListener("click", () => {
      this.dismiss();
      chosen();
    });
    return dom;
  }

  private askPdf(): void {
    const place = this.side.place();
    if (!place) return;
    const name = draftName(place.project.info, place.file) ?? place.file;
    const note = el("p", "", `“${name}”, page for page as Tir shows it, on white paper.`);
    note.id = "export-pdf-note";
    const titlePage = el("input");
    titlePage.type = "checkbox";
    titlePage.checked = true;
    const toggle = el("label", "export-toggle");
    toggle.append(titlePage, "Include the title page");
    this.dialog.ask({
      title: "Export PDF",
      content: [note, toggle],
      confirm: "Export",
      describedBy: note.id,
      focus: ({ confirm }) => confirm,
      submitted: () => {
        this.dialog.close();
        this.side.exportDraft({ kind: "exportPdf", titlePage: titlePage.checked });
      },
    });
  }
}
