import { type EscapeTaker, releaseEscape, takeEscape } from "./escape.ts";

type Outside = "click" | "pointerdown" | "focusin";

interface PopoverWays {
  readonly closesOn: readonly Outside[];
  readonly onResize: "place" | "close" | "stay";
  place(popover: HTMLElement, anchor: HTMLElement): void;
  escape?(): void;
  closed?(): void;
  closedFromOutside?(): void;
  refocus?(anchor: HTMLElement): void;
}

const keepScroll = (anchor: HTMLElement) => anchor.focus({ preventScroll: true });

const OPEN_POPUP_OR_ITS_BUTTON = ".pop, [aria-expanded='true']";

export const inAnOpenPopup = (target: Element): boolean =>
  target.closest(OPEN_POPUP_OR_ITS_BUTTON) !== null;

export class Popover {
  readonly element: HTMLElement;
  private readonly ways: PopoverWays;
  private openFrom: HTMLElement | null = null;

  constructor(element: HTMLElement, ways: PopoverWays) {
    this.element = element;
    this.ways = ways;
    element.hidden = true;
  }

  get anchor(): HTMLElement | null {
    return this.openFrom;
  }

  get isOpen(): boolean {
    return this.openFrom !== null;
  }

  open(anchor: HTMLElement): void {
    this.openFrom = anchor;
    this.element.hidden = false;
    anchor.setAttribute("aria-expanded", "true");
    this.place();
    for (const outside of this.ways.closesOn) {
      document.addEventListener(outside, this.closeFromOutside, true);
    }
    takeEscape(this.escaped);
    if (this.ways.onResize !== "stay") {
      addEventListener("resize", this.resized);
      anchor.addEventListener("refit", this.resized);
    }
  }

  close(refocus: boolean): void {
    const anchor = this.openFrom;
    if (!anchor) return;
    this.openFrom = null;
    this.element.hidden = true;
    anchor.setAttribute("aria-expanded", "false");
    for (const outside of this.ways.closesOn) {
      document.removeEventListener(outside, this.closeFromOutside, true);
    }
    releaseEscape(this.escaped);
    removeEventListener("resize", this.resized);
    anchor.removeEventListener("refit", this.resized);
    if (refocus) (this.ways.refocus ?? keepScroll)(anchor);
    this.ways.closed?.();
  }

  place(): void {
    if (this.openFrom) this.ways.place(this.element, this.openFrom);
  }

  private readonly closeFromOutside = (event: Event) => {
    const target = event.target as Node;
    if (this.element.contains(target) || this.openFrom?.contains(target)) return;
    this.close(false);
    this.ways.closedFromOutside?.();
  };

  private readonly escaped: EscapeTaker = () => {
    if (this.ways.escape) this.ways.escape();
    else this.close(true);
    return true;
  };

  private readonly resized = () => {
    if (this.ways.onResize === "close") this.close(this.element.contains(document.activeElement));
    else this.place();
  };
}

function placeAboveOrUnder(popover: HTMLElement, anchor: HTMLElement, gap: number): number {
  const { top, bottom } = anchor.getBoundingClientRect();
  const { clientHeight } = document.documentElement;
  const above = top > clientHeight / 2;
  popover.style.top = above ? "" : `${bottom + gap}px`;
  popover.style.bottom = above ? `${clientHeight - top + gap}px` : "";
  const roomOnThatSide = above ? top - gap : clientHeight - bottom - gap;
  return roomOnThatSide;
}

export function leftInWindow(popover: HTMLElement, wanted: number, margin: number): number {
  const rightmost = document.documentElement.clientWidth - popover.offsetWidth - margin;
  return Math.max(margin, Math.min(wanted, rightmost));
}

const GAP_PX = 6;
const WINDOW_MARGIN_PX = 8;

export function placeWithinWindow(popover: HTMLElement, anchor: HTMLElement): void {
  const room = placeAboveOrUnder(popover, anchor, GAP_PX);
  popover.style.maxHeight = `${Math.max(0, room - WINDOW_MARGIN_PX)}px`;
  const { left } = anchor.getBoundingClientRect();
  popover.style.left = `${leftInWindow(popover, left, WINDOW_MARGIN_PX)}px`;
}

type Step = (at: number, count: number) => number;

export const UP_AND_DOWN: Readonly<Record<string, Step>> = {
  ArrowDown: (at, count) => (at + 1) % count,
  ArrowUp: (at, count) => (at < 0 ? count - 1 : (at - 1 + count) % count),
};

export const UP_DOWN_HOME_AND_END: Readonly<Record<string, Step>> = {
  ...UP_AND_DOWN,
  Home: () => 0,
  End: (_, count) => count - 1,
};

export function moveFocusAmong(
  items: readonly HTMLElement[],
  event: KeyboardEvent,
  steps: Readonly<Record<string, Step>>,
): void {
  const step = steps[event.key];
  if (event.isComposing || !step || items.length === 0) return;
  event.preventDefault();
  const at = items.indexOf(document.activeElement as HTMLElement);
  items[step(at, items.length)]?.focus();
}

export function placeBesideOrWithinWindow(
  popover: HTMLElement,
  anchor: HTMLElement,
  pane: HTMLElement,
): void {
  const { clientWidth, clientHeight } = document.documentElement;
  const left = pane.getBoundingClientRect().right + GAP_PX;
  if (left + popover.offsetWidth + WINDOW_MARGIN_PX > clientWidth) {
    placeWithinWindow(popover, anchor);
    return;
  }
  popover.style.maxHeight = `${Math.max(0, clientHeight - 2 * WINDOW_MARGIN_PX)}px`;
  const lowest = clientHeight - WINDOW_MARGIN_PX - popover.getBoundingClientRect().height;
  const { top } = anchor.getBoundingClientRect();
  popover.style.top = `${Math.max(WINDOW_MARGIN_PX, Math.min(top, lowest))}px`;
  popover.style.bottom = "";
  popover.style.left = `${left}px`;
}
