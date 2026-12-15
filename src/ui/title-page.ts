import { FONT_SIZE_PT, LINES_PER_INCH, PAGE, TITLE_PAGE } from "../core/format.ts";
import { expandTitleTabs } from "../core/layout.ts";
import { newTitlePage, TITLE_FIELDS, type TitleField, type TitlePage } from "../core/model.ts";
import type { TitleRange } from "../core/pdf-preflight.ts";
import { releaseEscape, takeEscape } from "./escape.ts";

function required<T extends Element>(root: ParentNode, selector: string): T {
  const node = root.querySelector<T>(selector);
  if (!node) throw new Error(`Missing title page element: ${selector}`);
  return node;
}

function inOrBlankSpace(root: HTMLElement, target: EventTarget | null): boolean {
  return target === document.body || (target instanceof Node && root.contains(target));
}

function focusRevealingSelection(field: HTMLTextAreaElement): void {
  if (document.activeElement === field) field.blur();
  field.focus();
}

export class TitlePageView {
  private readonly root: HTMLElement;
  private readonly pages: HTMLElement;
  private readonly trigger: HTMLButtonElement;
  private readonly backButton: HTMLButtonElement;
  private readonly form: HTMLFormElement;
  private readonly title: HTMLTextAreaElement;
  private readonly fields: ReadonlyMap<TitleField, HTMLTextAreaElement>;
  private readonly render: () => void;
  private readonly stackWhenNarrow: () => void;
  private readonly focusScript: () => void;
  private readonly rememberPlace: () => () => void;
  private page = newTitlePage();
  private returnToPlace = () => {};

  constructor(
    root: HTMLElement,
    pages: HTMLElement,
    change: (page: TitlePage) => void,
    focusScript: () => void,
    rememberPlace: () => () => void,
  ) {
    this.root = root;
    this.pages = pages;
    this.focusScript = focusScript;
    this.rememberPlace = rememberPlace;
    this.trigger = required(document, "#title-page-row");
    this.form = required(root, "form");
    this.title = required(this.form, "#tp-title");
    const toggle = required<HTMLInputElement>(this.form, "#tp-show-draft-date");
    const dateField = required<HTMLElement>(root, "#tp-draft-field");
    const preview = required<HTMLElement>(root, ".title-preview");
    const layout = required<HTMLElement>(root, ".title-layout");
    this.stackWhenNarrow = () => {
      const besideTheForm = preview.offsetLeft >= this.form.offsetLeft + this.form.offsetWidth;
      layout.classList.toggle("stacked", !besideTheForm);
    };
    new ResizeObserver(() => requestAnimationFrame(this.stackWhenNarrow)).observe(layout);
    preview.style.cssText = [
      `--paper-width: ${PAGE.widthIn}in`,
      `--paper-height: ${PAGE.heightIn}in`,
      `--font-size: ${FONT_SIZE_PT}pt`,
      `--row-height: calc(1in / ${LINES_PER_INCH})`,
      `--title-top: ${TITLE_PAGE.centreTopIn}in`,
      `--margin-left: ${PAGE.leftMarginIn}in`,
      `--margin-right: ${PAGE.rightMarginIn}in`,
      `--margin-bottom: ${PAGE.bottomMarginIn}in`,
    ].join("; ");
    const print = TITLE_FIELDS.map(
      (key) => [key, required<HTMLElement>(preview, `[data-print="${key}"]`)] as const,
    );
    const draw = () => {
      dateField.hidden = !this.page.showDraftDate;
      for (const [key, node] of print) {
        const text = this.page[key];
        const empty = !text.trim();
        const printed = expandTitleTabs(
          key === "title" ? (empty ? "TITLE" : text.toUpperCase()) : text,
        );
        if (node.textContent !== printed) node.textContent = printed;
        node.hidden = key === "draftDate" ? !this.page.showDraftDate : key !== "title" && empty;
        if (key === "title") node.classList.toggle("title-placeholder", empty);
      }
    };

    const fields = TITLE_FIELDS.map(
      (key) => [key, required<HTMLTextAreaElement>(this.form, `[name="${key}"]`)] as const,
    );
    this.fields = new Map(fields);
    this.render = () => {
      for (const [key, field] of fields) field.value = this.page[key];
      toggle.checked = this.page.showDraftDate;
      draw();
    };
    const update = (page: TitlePage) => {
      this.page = page;
      draw();
      change(page);
    };
    for (const [key, field] of fields) {
      field.addEventListener("input", () => update({ ...this.page, [key]: field.value }));
    }
    toggle.addEventListener("input", () => update({ ...this.page, showDraftDate: toggle.checked }));
    this.form.addEventListener("submit", (event) => event.preventDefault());

    this.trigger.addEventListener("click", () => {
      if (root.hidden) this.open();
      else this.back();
    });
    this.backButton = required(document, "#back-to-script");
    this.backButton.addEventListener("click", () => this.back());
  }

  load(page: TitlePage): void {
    this.page = page;
  }

  nameDraft(name: string): void {
    for (const label of document.querySelectorAll("[data-title-draft]")) label.textContent = name;
  }

  open(): void {
    this.returnToPlace = this.rememberPlace();
    this.render();
    this.pages.inert = true;
    this.root.hidden = false;
    document.documentElement.classList.add("title-page-shown");
    this.stackWhenNarrow();
    this.trigger.setAttribute("aria-pressed", "true");
    this.root.scrollTo(0, 0);
    this.focus();
    takeEscape(this.escaped);
  }

  close(): boolean {
    if (this.root.hidden) return false;
    releaseEscape(this.escaped);
    this.pages.inert = false;
    this.root.hidden = true;
    document.documentElement.classList.remove("title-page-shown");
    this.trigger.setAttribute("aria-pressed", "false");
    this.returnToPlace();
    return true;
  }

  focus(): boolean {
    if (this.root.hidden) return false;
    this.title.focus({ preventScroll: true });
    return true;
  }

  select({ field, from, to }: TitleRange): boolean {
    const input = this.fields.get(field);
    if (!input || from < 0 || from > to || to > this.page[field].length) return false;
    if (this.root.hidden) this.open();
    input.setSelectionRange(from, to);
    focusRevealingSelection(input);
    return true;
  }

  private back(): void {
    this.close();
    this.focusScript();
    this.returnToPlace();
  }

  private readonly escaped = (event: KeyboardEvent): boolean => {
    if (this.form.closest("[inert]")) return false;
    if (event.target !== this.backButton && !inOrBlankSpace(this.root, event.target)) return false;
    this.back();
    return true;
  };

  setEditable(on: boolean): void {
    this.form.inert = !on;
    this.trigger.disabled = !on;
    if (on) this.focus();
  }
}
