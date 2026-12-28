import { FONT_SIZE_PT, LINES_PER_INCH, PAGE, TITLE_PAGE } from "../core/format.ts";
import { expandTitleTabs } from "../core/layout.ts";
import { newTitlePage, TITLE_FIELDS, type TitleField, type TitlePage } from "../core/model.ts";
import type { TitleRange } from "../core/pdf-preflight.ts";
import { aShownControlHasFocus, el } from "./dom.ts";
import { releaseEscape, takeEscape } from "./escape.ts";
import { fieldHistory } from "./field-history.ts";
import { outOfSightBy } from "./viewport.ts";

function required<T extends Element>(root: ParentNode, selector: string): T {
  const node = root.querySelector<T>(selector);
  if (!node) throw new Error(`Missing title page element: ${selector}`);
  return node;
}

export function inOrBlankSpace(root: HTMLElement, target: EventTarget | null): boolean {
  return target === document.body || (target instanceof Node && root.contains(target));
}

function focusRevealingSelection(field: HTMLTextAreaElement): void {
  if (document.activeElement === field) field.blur();
  field.focus();
}

type GiveFocusBack = () => void;

function focusToGiveBack(root: HTMLElement): GiveFocusBack | null {
  const focused = document.activeElement;
  if (!(focused instanceof HTMLElement) || !root.contains(focused)) return null;
  const field = focused instanceof HTMLTextAreaElement ? focused : null;
  const kept = field && {
    value: field.value,
    start: field.selectionStart,
    end: field.selectionEnd,
    direction: field.selectionDirection,
  };
  return () => {
    focused.focus({ preventScroll: true });
    if (document.activeElement === focused && field && kept?.value === field.value) {
      field.setSelectionRange(kept.start, kept.end, kept.direction);
    }
  };
}

export interface TitlePrint {
  readonly dom: HTMLElement;
  show(page: TitlePage): void;
}

const CENTRED_FIELDS: readonly TitleField[] = ["title", "credit", "authors", "source"];
const CORNER_FIELDS: readonly TitleField[] = ["contact", "draftDate"];

export function titlePrint(): TitlePrint {
  const dom = el("section", "title-preview");
  dom.setAttribute("aria-label", "Title page preview");
  dom.style.cssText = [
    `--paper-width: ${PAGE.widthIn}in`,
    `--paper-height: ${PAGE.heightIn}in`,
    `--font-size: ${FONT_SIZE_PT}pt`,
    `--row-height: calc(1in / ${LINES_PER_INCH})`,
    `--title-top: ${TITLE_PAGE.centreTopIn}in`,
    `--margin-left: ${PAGE.leftMarginIn}in`,
    `--margin-right: ${PAGE.rightMarginIn}in`,
    `--margin-bottom: ${PAGE.bottomMarginIn}in`,
  ].join("; ");
  const field = (key: TitleField) => {
    const node = el("div");
    node.dataset.print = key;
    return [key, node] as const;
  };
  const centred = CENTRED_FIELDS.map(field);
  const corners = CORNER_FIELDS.map(field);
  const centre = el("div", "title-preview-centre");
  centre.append(...centred.map(([, node]) => node));
  dom.append(centre, ...corners.map(([, node]) => node));
  const print = [...centred, ...corners];
  return {
    dom,
    show(page) {
      for (const [key, node] of print) {
        const text = page[key];
        const empty = !text.trim();
        const printed = expandTitleTabs(
          key === "title" ? (empty ? "TITLE" : text.toUpperCase()) : text,
        );
        if (node.textContent !== printed) node.textContent = printed;
        node.hidden = key === "draftDate" ? !page.showDraftDate : key !== "title" && empty;
        if (key === "title") node.classList.toggle("title-placeholder", empty);
      }
    },
  };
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
  private readonly offerProjectTitle: () => void;
  private readonly stackWhenNarrow: () => void;
  private readonly focusScript: () => void;
  private readonly rememberPlace: () => () => void;
  private readonly leaveOthers: () => void;
  private page = newTitlePage();
  private projectName = "";
  private returnToPlace = () => {};
  private giveFocusBack: GiveFocusBack | null = null;

  constructor(
    root: HTMLElement,
    pages: HTMLElement,
    change: (page: TitlePage) => void,
    focusScript: () => void,
    rememberPlace: () => () => void,
    leaveOthers: () => void,
  ) {
    this.root = root;
    this.pages = pages;
    this.focusScript = focusScript;
    this.rememberPlace = rememberPlace;
    this.leaveOthers = leaveOthers;
    this.trigger = required(document, "#title-page-row");
    this.form = required(root, "form");
    this.title = required(this.form, "#tp-title");
    const toggle = required<HTMLInputElement>(this.form, "#tp-show-draft-date");
    const useProjectTitle = required<HTMLButtonElement>(this.form, "#tp-use-project");
    const dateField = required<HTMLElement>(root, "#tp-draft-field");
    const preview = titlePrint();
    preview.dom.tabIndex = 0;
    const layout = required<HTMLElement>(root, ".title-layout");
    layout.append(preview.dom);
    this.stackWhenNarrow = () => {
      const besideTheForm = preview.dom.offsetLeft >= this.form.offsetLeft + this.form.offsetWidth;
      layout.classList.toggle("stacked", !besideTheForm);
      if (besideTheForm) {
        const inset = preview.dom.getBoundingClientRect().top - layout.getBoundingClientRect().top;
        const room = root.clientHeight - inset;
        layout.classList.toggle("pinned", this.form.getBoundingClientRect().height <= room);
      } else {
        layout.classList.remove("pinned");
      }
    };
    let fieldBottom = 0;
    const revealField = (resizing: boolean) => {
      const field = document.activeElement;
      if (!field || !this.form.contains(field)) return;
      const box = field.getBoundingClientRect();
      const top = root.getBoundingClientRect().top + root.clientTop;
      const height = root.clientHeight;
      const bottom = top + height;
      const scrolledPast = root.scrollTop >= fieldBottom;
      fieldBottom = root.scrollTop + box.bottom - top;
      if (resizing && scrolledPast && box.bottom <= top) return;
      const label = field.parentElement?.getBoundingClientRect().top ?? box.top;
      const start = box.bottom - label < height ? label : box.top;
      const down = outOfSightBy(start, box.bottom, top, bottom);
      if (down || root.scrollLeft) root.scrollTo(0, root.scrollTop + down);
    };
    this.form.addEventListener("focusin", () => revealField(false));
    const resize = new ResizeObserver(() =>
      requestAnimationFrame(() => {
        if (root.hidden) return;
        this.stackWhenNarrow();
        revealField(true);
      }),
    );
    resize.observe(layout);
    resize.observe(root);
    resize.observe(this.form);
    this.offerProjectTitle = () => {
      useProjectTitle.hidden = !this.projectName || this.page.title.trim() !== "";
      useProjectTitle.title = `Copy “${this.projectName}” into Title`;
    };
    const draw = () => {
      dateField.hidden = !this.page.showDraftDate;
      this.offerProjectTitle();
      preview.show(this.page);
    };

    const fields = TITLE_FIELDS.map(
      (key) => [key, required<HTMLTextAreaElement>(this.form, `[name="${key}"]`)] as const,
    );
    this.fields = new Map(fields);
    const update = (page: TitlePage) => {
      this.page = page;
      draw();
      change(page);
    };
    const loadFields = fields.map(([key, field]) => {
      const history = fieldHistory(field);
      field.addEventListener("input", () => update({ ...this.page, [key]: field.value }));
      if (field === this.title) {
        useProjectTitle.addEventListener("click", () => {
          field.focus({ preventScroll: true });
          history.replace(this.projectName);
        });
      }
      return () => history.reset(this.page[key]);
    });
    this.render = () => {
      for (const load of loadFields) load();
      toggle.checked = this.page.showDraftDate;
      draw();
    };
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

  nameProject(name: string): void {
    this.projectName = name;
    this.offerProjectTitle();
  }

  open(): void {
    this.leaveOthers();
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
    if (!this.close()) return;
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
    if (!on && !this.root.inert) this.giveFocusBack = focusToGiveBack(this.root);
    this.root.inert = !on;
    this.trigger.disabled = !on;
    if (!on) return;
    const giveBack = this.giveFocusBack;
    this.giveFocusBack = null;
    if (!aShownControlHasFocus()) giveBack?.();
  }
}
