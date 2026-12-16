import { editsTheScriptFromAButton } from "./command-records.ts";
import { button, el } from "./dom.ts";
import { type EscapeTaker, releaseEscape, takeEscape } from "./escape.ts";
import { movesACaretOrScrolls } from "./key-records.ts";
import { scrollByKey } from "./scroll-by-key.ts";

interface DialogWays {
  held?(): boolean;
  closed?(): void;
}

interface Asking {
  readonly title: string;
  readonly content: readonly Node[];
  readonly confirm: string;
  readonly tone?: "primary" | "danger";
  readonly dismiss?: string;
  readonly describedBy?: string;
  readonly focus?: (asked: Asked) => HTMLElement;
  submitted(): void;
}

interface Informing {
  readonly title: string;
  readonly content: readonly Node[];
  readonly describedBy?: string;
  readonly focus?: (close: HTMLButtonElement) => HTMLElement;
}

interface Asked {
  readonly form: HTMLFormElement;
  readonly dismiss: HTMLButtonElement;
  readonly confirm: HTMLButtonElement;
}

const modals: HTMLDialogElement[] = [];

export const aModalIsOpen = (): boolean => modals.some((modal) => modal.open);

function keepKeysInDialog(event: KeyboardEvent): void {
  if (event.defaultPrevented || event.isComposing) return;
  const dialog = modals.findLast((modal) => modal.open);
  if (!dialog) return;
  const { target, key } = event;
  if (target instanceof Element && target.matches("select, textarea, input[type=radio]")) return;
  if (target instanceof HTMLInputElement && target.type !== "checkbox") {
    const page = key === "PageUp" || key === "PageDown";
    const line = event.ctrlKey && (key === "ArrowUp" || key === "ArrowDown");
    if (!event.shiftKey && (page || line)) event.preventDefault();
    return;
  }
  if (movesACaretOrScrolls(event)) {
    event.preventDefault();
    scrollByKey(dialog, event);
  } else if (editsTheScriptFromAButton(event)) event.preventDefault();
}

export class Dialog {
  readonly element: HTMLDialogElement;
  private readonly titleId: string;
  private readonly ways: DialogWays;

  constructor(className: string, titleId: string, ways: DialogWays = {}) {
    this.element = el("dialog", className);
    this.titleId = titleId;
    this.ways = ways;
    this.element.setAttribute("aria-labelledby", titleId);
    this.element.addEventListener("click", this.closeFromBackdrop);
    this.element.addEventListener("close", () => {
      modals.splice(modals.indexOf(this.element), 1);
      if (modals.length === 0) removeEventListener("keydown", keepKeysInDialog);
      if (!this.open) releaseEscape(this.escaped);
      ways.closed?.();
    });
  }

  get open(): boolean {
    return this.element.open;
  }

  form({
    title,
    content,
    confirm: confirmLabel,
    tone = "primary",
    dismiss: dismissLabel = "Cancel",
    submitted,
  }: Asking): Asked {
    const dismiss = this.closeButton(dismissLabel);
    const confirm = button(`btn ${tone}`, confirmLabel, "submit");
    const form = this.titledForm(title, content, [dismiss, confirm]);
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      submitted();
    });
    return { form, dismiss, confirm };
  }

  ask(asking: Asking): Asked {
    const asked = this.form(asking);
    this.present(asked.form, asking.describedBy, asking.focus?.(asked));
    return asked;
  }

  inform({ title, content, describedBy, focus }: Informing): void {
    const close = this.closeButton("Close");
    const form = this.titledForm(title, content, [close]);
    form.addEventListener("submit", (event) => event.preventDefault());
    this.present(form, describedBy, focus?.(close) ?? close);
  }

  private closeButton(label: string): HTMLButtonElement {
    const dismiss = button("btn quiet", label);
    dismiss.addEventListener("click", () => this.close());
    return dismiss;
  }

  private titledForm(
    title: string,
    content: readonly Node[],
    buttons: readonly HTMLButtonElement[],
  ): HTMLFormElement {
    const form = el("form");
    const heading = el("h2", "", title);
    heading.id = this.titleId;
    const actions = el("div", "actions");
    actions.append(...buttons);
    form.append(heading, ...content, actions);
    return form;
  }

  private present(form: HTMLFormElement, describedBy?: string, focus?: HTMLElement): void {
    if (describedBy) this.element.setAttribute("aria-describedby", describedBy);
    else this.element.removeAttribute("aria-describedby");
    this.element.replaceChildren(form);
    this.showModal(focus);
  }

  showModal(focus?: HTMLElement): void {
    if (!this.open) {
      this.element.showModal();
      modals.push(this.element);
      if (modals.length === 1) addEventListener("keydown", keepKeysInDialog);
    }
    focus?.focus();
    takeEscape(this.escaped);
  }

  close(): void {
    this.element.close();
  }

  private readonly escaped: EscapeTaker = () => {
    if (!this.ways.held?.()) this.element.close();
    return true;
  };

  private readonly closeFromBackdrop = (event: MouseEvent) => {
    if (event.target !== this.element || this.ways.held?.()) return;
    const { left, right, top, bottom } = this.element.getBoundingClientRect();
    const { clientX: x, clientY: y } = event;
    if (x < left || x > right || y < top || y > bottom) this.element.close();
  };
}
