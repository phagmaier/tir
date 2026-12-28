import type { EditorView } from "prosemirror-view";
import { type ReadResult, readDraft } from "../core/draft-file.ts";
import { PAGE } from "../core/format.ts";
import type { Script } from "../core/model.ts";
import type { Overview } from "../core/overview.ts";
import { draftName } from "../core/project-file.ts";
import { button, el } from "./dom.ts";
import {
  comparedWith,
  comparisonList,
  type ReturningToChange,
  type ShownComparison,
} from "./draft-comparison.ts";
import type { ChosenVersion } from "./draft-menu.ts";
import { releaseEscape, takeEscape } from "./escape.ts";
import { pressed, SELECT_ALL } from "./key-records.ts";
import { errorMessage, restoredName } from "./messages.ts";
import { newDraftNameInput, submittedName } from "./name-field.ts";
import { readOnlyScript } from "./paper.ts";
import { GUTTER_PX } from "./projection.ts";
import type { Place } from "./saving.ts";
import { overviewSections, SCREENPLAY_OVERVIEW } from "./screenplay-overview.ts";
import { inOrBlankSpace, titlePrint } from "./title-page.ts";

export const COULD_NOT_SHOW = "Tir could not show this version";

export interface PreviewedVersion {
  readonly label: string;
  readonly date: number;
  readonly script: Script;
}

export interface VersionPreviewSide {
  place(): Place | null;
  compare(version: PreviewedVersion): void;
  restore(name: string, script: Script): void;
}

interface RestoreStep {
  readonly form: HTMLFormElement;
  readonly field: HTMLInputElement;
}

const RESTORE_NOTE_ID = "version-restore-note";

type Shown = "version" | "comparison" | "overview";

export type ReadVersion = (listing: number, index: number) => Promise<string>;

export async function versionScript(
  read: ReadVersion,
  { listing, index }: ChosenVersion,
): Promise<ReadResult> {
  let text: string;
  try {
    text = await read(listing, index);
  } catch (error) {
    return { ok: false, error: errorMessage(error) };
  }
  return readDraft(text);
}

function required<T extends Element>(root: ParentNode, selector: string): T {
  const node = root.querySelector<T>(selector);
  if (!node) throw new Error(`Missing version preview element: ${selector}`);
  return node;
}

export class VersionPreview {
  private readonly root: HTMLElement;
  private readonly pages: HTMLElement;
  private readonly caption: HTMLElement;
  private readonly heading: HTMLElement;
  private readonly sheets: HTMLElement;
  private readonly backButton: HTMLButtonElement;
  private readonly compareButton: HTMLButtonElement;
  private readonly backToVersion: HTMLButtonElement;
  private readonly restoreButton: HTMLButtonElement;
  private readonly notes: Readonly<Record<Shown, HTMLElement>>;
  private readonly otherDraft: HTMLElement;
  private readonly focusScript: () => void;
  private readonly rememberPlace: () => () => void;
  private readonly side: VersionPreviewSide;
  private view: EditorView | null = null;
  private selectable: HTMLElement | null = null;
  private shownVersion: PreviewedVersion | null = null;
  private step: RestoreStep | null = null;
  private editable = true;
  private returnToPlace = () => {};

  constructor(
    root: HTMLElement,
    pages: HTMLElement,
    focusScript: () => void,
    rememberPlace: () => () => void,
    side: VersionPreviewSide,
  ) {
    this.root = root;
    this.pages = pages;
    this.focusScript = focusScript;
    this.rememberPlace = rememberPlace;
    this.side = side;
    this.caption = required(root, ".version-caption");
    this.heading = required(root, "#version-heading");
    this.sheets = required(root, ".version-pages");
    this.compareButton = required(root, "#version-compare");
    this.compareButton.addEventListener("click", () => {
      if (this.view && this.shownVersion && !this.step) this.side.compare(this.shownVersion);
    });
    this.backToVersion = required(root, "#back-to-version");
    this.backToVersion.addEventListener("click", () => {
      if (!this.shownVersion || !this.side.place()) return;
      this.open(this.shownVersion);
      this.focus();
    });
    this.restoreButton = required(root, "#version-restore");
    this.restoreButton.addEventListener("click", () => this.openStep());
    this.notes = {
      version: required(root, "#version-note"),
      comparison: required(root, "#comparison-note"),
      overview: required(root, "#overview-note"),
    };
    this.otherDraft = required(root, "#comparison-other");
    const layout = required<HTMLElement>(root, ".version-layout");
    layout.style.cssText = `--paper-width: ${PAGE.widthIn}in; --sheet-gap: ${GUTTER_PX}px`;
    this.backButton = required(document, "#back-to-script");
    this.backButton.addEventListener("click", () => this.back());
    root.addEventListener("keydown", (event) => {
      if (!this.selectable || event.target instanceof HTMLInputElement) return;
      if (!pressed(event, SELECT_ALL)) return;
      event.preventDefault();
      getSelection()?.selectAllChildren(this.selectable);
    });
  }

  open(version: PreviewedVersion): void {
    const { label, script } = version;
    const print = titlePrint();
    print.show(script.titlePage);
    const { frame, view } = readOnlyScript(script.elements, this.root);
    this.show("version", label, [print.dom, frame], version);
    this.view = view;
    this.selectable = view.dom;
  }

  compare(
    comparison: ShownComparison,
    returning?: ReturningToChange,
    version?: PreviewedVersion,
  ): void {
    const { content, selectable, target } = comparisonList(comparison, returning);
    this.otherDraft.textContent = comparison.other;
    required(this.root, "#comparison-read-only").textContent = version
      ? "your draft stays as you left it."
      : "both drafts stay as you left them.";
    this.show("comparison", comparedWith(comparison.other), content, version);
    this.selectable = selectable;
    if (!returning) return;
    if (!target) {
      this.focus();
      return;
    }
    const bounds = this.root.getBoundingClientRect();
    const rect = target.getBoundingClientRect();
    const top = Math.max(bounds.top, Math.min(returning.top, bounds.bottom - rect.height));
    this.root.scrollTop += rect.top - top;
    target.focus({ preventScroll: true });
  }

  overview(overview: Overview, lengthChanges: HTMLElement): void {
    const sections = overviewSections(overview);
    sections.append(lengthChanges);
    this.show("overview", SCREENPLAY_OVERVIEW, [sections]);
    this.selectable = sections;
  }

  private show(
    shown: Shown,
    heading: string,
    content: readonly Node[],
    version?: PreviewedVersion,
  ): void {
    if (this.root.hidden) {
      this.returnToPlace = this.rememberPlace();
      this.pages.inert = true;
      this.root.hidden = false;
      document.documentElement.classList.add("version-shown");
      takeEscape(this.escaped);
    }
    this.closeStep(null);
    this.view?.destroy();
    this.view = null;
    this.shownVersion = version ?? null;
    this.backToVersion.hidden = shown !== "comparison" || !version;
    this.root.dataset.shows = shown;
    for (const [each, note] of Object.entries(this.notes)) note.hidden = each !== shown;
    this.root.setAttribute("aria-describedby", this.notes[shown].id);
    this.heading.textContent = heading;
    this.sheets.replaceChildren(...content);
    this.root.scrollTo(0, 0);
    getSelection()?.removeAllRanges();
  }

  dismissComparison(): void {
    if (this.root.hidden || this.root.dataset.shows !== "comparison") return;
    if (this.root.contains(document.activeElement) || document.activeElement === this.backButton)
      this.back();
    else this.close();
  }

  close(): boolean {
    if (this.root.hidden) return false;
    releaseEscape(this.escaped);
    this.closeStep(null);
    this.view?.destroy();
    this.view = null;
    this.selectable = null;
    this.shownVersion = null;
    this.sheets.replaceChildren();
    this.pages.inert = false;
    this.root.hidden = true;
    document.documentElement.classList.remove("version-shown");
    this.returnToPlace();
    return true;
  }

  focus(): boolean {
    if (this.root.hidden) return false;
    if (this.step) this.step.field.focus();
    else this.root.focus({ preventScroll: true });
    return true;
  }

  withdraw(): void {
    this.closeStep(this.root);
  }

  setEditable(on: boolean): void {
    this.editable = on;
    this.compareButton.disabled = !on;
    this.backToVersion.disabled = !on;
    this.restoreButton.disabled = !on;
    if (this.step) this.step.form.inert = !on;
  }

  private openStep(): void {
    const version = this.shownVersion;
    const place = this.side.place();
    if (!this.view || !version || !place || this.step || !this.editable) return;
    const draft = draftName(place.project.info, place.file) ?? place.file;
    const form = el("form", "version-restore");
    const row = el("div", "version-restore-field");
    const taken = new Set(place.project.info.drafts.map((each) => each.name));
    const suggested = restoredName(draft, version.date, new Date(), taken);
    const field = newDraftNameInput(RESTORE_NOTE_ID, suggested);
    const cancel = button("btn quiet", "Cancel");
    cancel.addEventListener("click", () => {
      this.closeStep(null);
      this.restoreButton.focus({ preventScroll: true });
    });
    row.append(field, cancel, button("btn primary", "Restore", "submit"));
    const named = el("span", "", draft);
    named.dataset.titleDraft = "";
    const note = el("p", "version-restore-note");
    note.id = RESTORE_NOTE_ID;
    note.append(
      "Copies this version into a new draft and opens it. “",
      named,
      "” stays as you left it.",
    );
    form.append(row, note);
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      if (!this.editable || !this.side.place()) return;
      const name = submittedName(field);
      if (name) this.side.restore(name, version.script);
    });
    this.step = { form, field };
    this.compareButton.hidden = true;
    this.restoreButton.hidden = true;
    this.caption.append(form);
    field.focus();
    field.select();
  }

  private closeStep(refocus: HTMLElement | null): void {
    const step = this.step;
    if (!step) return;
    const hadFocus = step.form.contains(document.activeElement);
    this.step = null;
    step.form.remove();
    this.compareButton.hidden = false;
    this.restoreButton.hidden = false;
    if (hadFocus) refocus?.focus({ preventScroll: true });
  }

  private back(): void {
    if (!this.close()) return;
    this.focusScript();
    this.returnToPlace();
  }

  private readonly escaped = (event: KeyboardEvent): boolean => {
    if (event.target !== this.backButton && !inOrBlankSpace(this.root, event.target)) return false;
    if (!this.editable || this.root.closest("[inert]")) return true;
    if (this.step) this.closeStep(this.restoreButton);
    else this.back();
    return true;
  };
}
