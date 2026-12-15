import { checkFormatting } from "../core/formatting-check.ts";
import {
  type Element,
  exportedTitlePage,
  type Script,
  type TitlePageChoice,
} from "../core/model.ts";
import { moreNotes } from "../core/note-list.ts";
import {
  REFUSAL_REASON,
  type Refusal,
  type RefusedPlace,
  titlePageWarnings,
} from "../core/pdf-preflight.ts";
import { draftName } from "../core/project-file.ts";
import { choice, choiceGroup } from "./choices.ts";
import { Dialog } from "./dialog.ts";
import { button, el, icon } from "./dom.ts";
import type { DraftExport } from "./drafts.ts";
import { counted } from "./messages.ts";
import { moveFocusAmong, Popover, placeWithinWindow, UP_DOWN_HOME_AND_END } from "./popover.ts";
import type { Place } from "./saving.ts";

const TITLE_PAGES: readonly (readonly [TitlePageChoice, string, string])[] = [
  ["standard", "Standard", "The full title page, as its preview shows it."],
  ["titleOnly", "Title only", "The title in its usual place, and nothing else."],
  ["none", "No title page", "Opens on page 1 of the script."],
];
const STAYS_IDENTIFIABLE =
  "Title only and No title page leave the writers’ details out of the title page and the PDF’s " +
  "properties, but not out of the script, its scene bookmarks or the file name.";

interface ExportMenuSide {
  place(): Place | null;
  snapshot(): Script;
  exportDraft(action: DraftExport): void;
  dismissDraftMenu(): void;
}

function formattingWarnings(elements: readonly Element[]): string[] {
  const findings = checkFormatting(elements).length;
  if (findings === 0) return [];
  const total = counted(findings, "formatting finding");
  return [`The script has ${total}, including any hidden where you are writing.`];
}

function warningLine(text: string): HTMLElement {
  return warned(el("div"), text);
}

function warned<Line extends HTMLElement>(line: Line, text: string): Line {
  line.innerHTML = icon("alert", 15);
  line.append(el("span", "", text));
  return line;
}

export class ExportMenu {
  private readonly menu = el("div", "pop action-menu");
  private readonly popover = new Popover(this.menu, {
    closesOn: ["click", "focusin"],
    onResize: "place",
    place: placeWithinWindow,
  });
  private readonly dialog = new Dialog("dialog export-dialog", "export-dialog-title", {
    closed: () => this.refusalClosed?.(),
  });
  private refusalClosed: (() => void) | null = null;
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

  showRefusal(name: string, refusal: Refusal): Promise<RefusedPlace | null> {
    return new Promise((resolve) => {
      let chosen: RefusedPlace | null = null;
      this.refusalClosed = () => {
        this.refusalClosed = null;
        resolve(chosen);
      };
      const reason = el("p", "", `${REFUSAL_REASON}:`);
      reason.id = "export-refusal-reason";
      const notes = el("div", "export-refusal");
      for (const { text, place } of refusal.listed) {
        if (!place) {
          notes.append(warningLine(text));
          continue;
        }
        const note = warned(button("export-refusal-place"), text);
        note.insertAdjacentHTML("beforeend", icon("right", 15));
        note.addEventListener("click", () => {
          chosen = place;
          this.dialog.close();
        });
        notes.append(note);
      }
      if (refusal.unlisted) notes.append(el("p", "", moreNotes(refusal.unlisted)));
      this.dialog.inform({
        title: `Tir could not export “${name}”`,
        content: [reason, notes],
        describedBy: reason.id,
        focus: (close) => notes.querySelector("button") ?? close,
      });
    });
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
    const script = this.side.snapshot();
    const name = draftName(place.project.info, place.file) ?? place.file;
    const note = el("p", "", `“${name}”, page for page as Tir shows it, on white paper.`);
    note.id = "export-pdf-note";
    let titlePage: TitlePageChoice = "standard";
    const warnings = el("div", "export-warnings");
    warnings.id = "export-pdf-warnings";
    warnings.setAttribute("role", "status");
    const formatting = formattingWarnings(script.elements);
    const warn = () => {
      const texts = titlePageWarnings(exportedTitlePage(script.titlePage, titlePage));
      warnings.replaceChildren(...[...texts, ...formatting].map(warningLine));
    };
    warn();
    const choices = choiceGroup("Title page");
    for (const [value, title, detail] of TITLE_PAGES) {
      const { label, radio } = choice("export-title-page", title, detail);
      radio.checked = value === titlePage;
      radio.addEventListener("change", () => {
        titlePage = value;
        warn();
      });
      choices.append(label);
    }
    const identifiable = el("p", "", STAYS_IDENTIFIABLE);
    identifiable.id = "export-pdf-identifiable";
    choices.setAttribute("aria-describedby", identifiable.id);
    this.dialog.ask({
      title: "Export PDF",
      content: [note, choices, warnings, identifiable],
      confirm: "Export",
      describedBy: `${note.id} ${warnings.id}`,
      focus: ({ confirm }) => confirm,
      submitted: () => {
        this.dialog.close();
        this.side.exportDraft({ kind: "exportPdf", script, titlePage });
      },
    });
  }
}
