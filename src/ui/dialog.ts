import { button, el } from "./dom.ts";
import { type EscapeTaker, releaseEscape, takeEscape } from "./escape.ts";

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
  readonly className?: string;
  readonly describedBy?: string;
  readonly focus?: (asked: Asked) => HTMLElement;
  submitted(): void;
}

interface Asked {
  readonly form: HTMLFormElement;
  readonly dismiss: HTMLButtonElement;
  readonly confirm: HTMLButtonElement;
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
      if (!this.element.open) releaseEscape(this.escaped);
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
    className = "",
    submitted,
  }: Asking): Asked {
    const form = el("form", className);
    const heading = el("h2", "", title);
    heading.id = this.titleId;
    const dismiss = button("btn quiet", dismissLabel);
    dismiss.addEventListener("click", () => this.close());
    const confirm = button(`btn ${tone}`, confirmLabel, "submit");
    const actions = el("div", "actions");
    actions.append(dismiss, confirm);
    form.append(heading, ...content, actions);
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      submitted();
    });
    return { form, dismiss, confirm };
  }

  ask(asking: Asking): Asked {
    const asked = this.form(asking);
    if (asking.describedBy) this.element.setAttribute("aria-describedby", asking.describedBy);
    else this.element.removeAttribute("aria-describedby");
    this.element.replaceChildren(asked.form);
    this.showModal(asking.focus?.(asked));
    return asked;
  }

  showModal(focus?: HTMLElement): void {
    this.element.showModal();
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
