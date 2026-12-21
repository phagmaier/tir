import type { ScenePreview } from "../core/scene-preview.ts";
import { afterNextPaint, el } from "./dom.ts";
import { type EscapeTaker, releaseEscape, takeEscape } from "./escape.ts";
import { NEXT_REGION } from "./key-records.ts";
import { placeBesideOrWithinWindow } from "./popover.ts";

export const HOVER_MS = 500;

type Cause = "pointer" | "focus";

interface Asked {
  readonly row: HTMLButtonElement;
  readonly cause: Cause;
}

const MODIFIER_KEYS: ReadonlySet<string> = new Set(["Shift", "Control", "Alt", "AltGraph", "Meta"]);

function movesFocus({ key, code }: KeyboardEvent): boolean {
  return key === "Tab" || code === "Tab" || key === NEXT_REGION.key;
}

function rowOf(event: Event): HTMLButtonElement | null {
  return event.target instanceof Element ? event.target.closest("button") : null;
}

function speakersLine({ speakers, speakersNotNamed }: ScenePreview): string {
  const names = speakers.join(", ");
  return speakersNotNamed ? `${names} and ${speakersNotNamed} more` : names;
}

export class ScenePreviews {
  private readonly dom = el("div", "scene-preview");
  private readonly details = el("div");
  private readonly pane: HTMLElement;
  private readonly previewOf: (row: HTMLButtonElement) => ScenePreview | undefined;
  private pointed: HTMLButtonElement | null = null;
  private awaited: Asked | null = null;
  private shown: Asked | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private focusKeyPressedLast = false;
  private pointerX = Number.NaN;
  private pointerY = Number.NaN;
  private pointerMoved = false;
  private rowTopWhenPlaced = 0;

  constructor(
    list: HTMLElement,
    pane: HTMLElement,
    previewOf: (row: HTMLButtonElement) => ScenePreview | undefined,
  ) {
    this.pane = pane;
    this.previewOf = previewOf;
    this.dom.setAttribute("role", "tooltip");
    this.details.id = "scene-preview-details";
    list.addEventListener("pointermove", (event) => {
      const row = event.pointerType === "touch" ? null : rowOf(event);
      if (this.pointerMoved) this.pointAt(row);
      else if (row !== this.pointed) this.pointAt(null);
    });
    list.addEventListener("pointerleave", () => this.pointAt(null));
    list.addEventListener("pointerdown", (event) => {
      this.pointed = rowOf(event);
      this.dismiss();
    });
    list.addEventListener("focusin", (event) => {
      const row = rowOf(event);
      if (row && this.focusKeyPressedLast) this.showSoon({ row, cause: "focus" });
    });
    list.addEventListener("focusout", (event) => this.leave(rowOf(event), "focus"));
    list.addEventListener("scroll", () => {
      this.pointed = null;
      if (this.awaited?.cause === "pointer") this.stopWaiting();
      if (this.shown && this.shown.row.getBoundingClientRect().top !== this.rowTopWhenPlaced) {
        this.hide();
      }
    });
    document.addEventListener(
      "focusin",
      (event) => {
        if (this.shown && event.target !== this.shown.row) this.hide();
      },
      true,
    );
    addEventListener(
      "keydown",
      (event) => {
        this.focusKeyPressedLast = movesFocus(event);
      },
      true,
    );
    document.addEventListener(
      "keydown",
      (event) => {
        if (!MODIFIER_KEYS.has(event.key)) this.dismiss();
      },
      true,
    );
    addEventListener(
      "pointerdown",
      () => {
        this.focusKeyPressedLast = false;
      },
      true,
    );
    addEventListener(
      "pointermove",
      ({ screenX, screenY }) => {
        this.pointerMoved = screenX !== this.pointerX || screenY !== this.pointerY;
        this.pointerX = screenX;
        this.pointerY = screenY;
      },
      true,
    );
    addEventListener("resize", () => this.forget());
    addEventListener("blur", () => this.forget());
  }

  forget(): void {
    this.pointed = null;
    if (this.awaited?.cause === "pointer") this.stopWaiting();
    this.hide();
  }

  private dismiss(): void {
    this.stopWaiting();
    this.hide();
  }

  private pointAt(row: HTMLButtonElement | null): void {
    if (row === this.pointed) return;
    this.leave(this.pointed, "pointer");
    this.pointed = row;
    if (row) this.showSoon({ row, cause: "pointer" });
  }

  private leave(row: HTMLButtonElement | null, cause: Cause): void {
    if (this.awaited?.row === row && this.awaited.cause === cause) this.stopWaiting();
    if (this.shown?.row === row && this.shown.cause === cause) this.hide();
  }

  private showSoon(asked: Asked): void {
    this.stopWaiting();
    this.awaited = asked;
    const show = () => {
      if (this.awaited !== asked) return;
      this.awaited = null;
      this.show(asked);
    };
    if (asked.cause === "focus") afterNextPaint(show);
    else this.timer = setTimeout(show, HOVER_MS);
  }

  private stopWaiting(): void {
    clearTimeout(this.timer);
    this.awaited = null;
  }

  private show(asked: Asked): void {
    const { row, cause } = asked;
    if (cause === "focus" && document.activeElement !== row) return;
    const preview = this.previewOf(row);
    if (!preview) return;
    this.hide();
    const place = el("p", "scene-preview-place");
    place.append(el("span", "", `Scene ${preview.number}`), el("span", "pg", `p. ${preview.page}`));
    const heading = preview.heading
      ? el("p", "scene-preview-heading", preview.heading)
      : el("p", "scene-preview-heading blank", "Empty heading");
    this.details.replaceChildren();
    if (preview.action) this.details.append(el("p", "scene-preview-action", preview.action));
    if (preview.speakers.length > 0) {
      this.details.append(el("p", "scene-preview-speakers", speakersLine(preview)));
    }
    this.dom.replaceChildren(place, heading);
    if (this.details.childElementCount > 0) {
      this.dom.append(this.details);
      row.setAttribute("aria-describedby", this.details.id);
    }
    document.body.append(this.dom);
    placeBesideOrWithinWindow(this.dom, row, this.pane);
    this.rowTopWhenPlaced = row.getBoundingClientRect().top;
    this.shown = asked;
    takeEscape(this.escaped);
  }

  private hide(): void {
    if (!this.shown) return;
    this.shown.row.removeAttribute("aria-describedby");
    this.shown = null;
    this.dom.remove();
    releaseEscape(this.escaped);
  }

  private readonly escaped: EscapeTaker = () => {
    const showing = this.dom.isConnected;
    this.dismiss();
    return showing;
  };
}
