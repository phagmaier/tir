import type { Scene } from "../core/script-map.ts";
import {
  boxScroller,
  edgePressure,
  follow,
  type Pointer,
  pointerAt,
  type Scroller,
  scrollUnderPressure,
} from "./drag-selection.ts";
import { releaseEscape, takeEscape } from "./escape.ts";

const LEAST_DRAG_PX = 5;
const NO_BUTTON_CHANGED = -1;
const PRIMARY_BUTTON = 0;
const PRIMARY_BUTTON_HELD = 1;

const DRAGGING = "dragging";
const PICKED_UP = "picked-up";
const LANDS_BEFORE = "lands-before";
const LANDS_AFTER = "lands-after";

export interface SceneDragSide {
  listed(): readonly Scene[];
  movable(): readonly Scene[] | null;
  move(source: number, before: number): void;
  finished(): void;
}

interface Press {
  readonly pointerId: number;
  readonly row: HTMLElement;
  readonly source: number;
  readonly scenes: readonly Scene[];
  readonly startX: number;
  readonly startY: number;
  readonly pointer: Pointer;
  readonly scrollTop: number;
  readonly listeners: AbortController;
  stage: "pressed" | "dragging" | "cancelled";
}

function swallowTheClickOfThisRelease(): void {
  const swallow = (click: Event) => {
    click.preventDefault();
    click.stopPropagation();
  };
  addEventListener("click", swallow, { capture: true, once: true });
  setTimeout(() => removeEventListener("click", swallow, true));
}

export class SceneDrag {
  private readonly list: HTMLElement;
  private readonly side: SceneDragSide;
  private readonly scroller: Scroller;
  private press: Press | null = null;
  private landing: number | null = null;
  private frame = 0;
  private lastFrame = 0;

  constructor(list: HTMLElement, side: SceneDragSide) {
    this.list = list;
    this.side = side;
    this.scroller = boxScroller(list);
    list.addEventListener("pointerdown", (event) => this.pressed(event));
  }

  get underWay(): boolean {
    return this.press !== null && this.press.stage !== "pressed";
  }

  cancel(): void {
    const { press } = this;
    if (press?.stage === "pressed") this.forget();
    if (press?.stage !== "dragging") return;
    press.stage = "cancelled";
    this.putDown(press);
    if (this.side.listed() === press.scenes) this.list.scrollTop = press.scrollTop;
  }

  private pressed(event: PointerEvent): void {
    this.cancel();
    this.forget();
    const touchScrollsTheList = event.pointerType === "touch";
    if (event.button !== PRIMARY_BUTTON || touchScrollsTheList) return;
    const row = event.target instanceof Element ? event.target.closest("li") : null;
    const scenes = this.side.movable();
    if (!row || !scenes) return;
    const listeners = new AbortController();
    this.press = {
      pointerId: event.pointerId,
      row,
      source: this.rows().indexOf(row),
      scenes,
      startX: event.clientX,
      startY: event.clientY,
      pointer: pointerAt(event),
      scrollTop: this.list.scrollTop,
      listeners,
      stage: "pressed",
    };
    const { signal } = listeners;
    const capturing = { capture: true, signal };
    addEventListener("pointermove", this.moved, capturing);
    addEventListener("pointerup", this.released, capturing);
    addEventListener("pointercancel", this.lost, capturing);
    addEventListener("lostpointercapture", this.captureLost, capturing);
    addEventListener("contextmenu", this.menuAsked, capturing);
    addEventListener("blur", () => this.cancel(), { signal });
  }

  private forget(): void {
    const { underWay } = this;
    this.press?.listeners.abort();
    this.press = null;
    if (underWay) this.side.finished();
  }

  private readonly moved = (event: PointerEvent): void => {
    const { press } = this;
    if (press?.pointerId !== event.pointerId) return;
    if (!(event.buttons & PRIMARY_BUTTON_HELD)) {
      if (event.button === PRIMARY_BUTTON) this.released(event);
      else if (event.button === NO_BUTTON_CHANGED) this.lost(event);
      else this.cancel();
      return;
    }
    follow(press.pointer, event);
    const { x, y } = press.pointer;
    const far = Math.hypot(x - press.startX, y - press.startY) >= LEAST_DRAG_PX;
    if (press.stage === "pressed" && far) this.pickUp(press);
    this.aim();
  };

  private readonly released = (event: PointerEvent): void => {
    const { press } = this;
    if (press?.pointerId !== event.pointerId || event.button !== PRIMARY_BUTTON) return;
    if (press.stage !== "pressed") swallowTheClickOfThisRelease();
    follow(press.pointer, event);
    this.aim();
    const { landing } = this;
    if (landing === null) {
      this.cancel();
      this.forget();
      return;
    }
    this.putDown(press);
    this.forget();
    this.side.move(press.source, landing);
  };

  private readonly lost = (event: PointerEvent): void => {
    if (this.press?.pointerId !== event.pointerId) return;
    this.cancel();
    this.forget();
  };

  private readonly captureLost = (event: PointerEvent): void => {
    if (this.press?.pointerId === event.pointerId && this.underWay) this.cancel();
  };

  private readonly menuAsked = (event: Event): void => {
    if (!this.underWay) return;
    event.preventDefault();
    event.stopPropagation();
    this.cancel();
  };

  private readonly escaped = (): boolean => {
    this.cancel();
    return true;
  };

  private stillMovable({ scenes }: Press): boolean {
    return this.side.movable() === scenes;
  }

  private pickUp(press: Press): void {
    if (!this.stillMovable(press)) {
      this.forget();
      return;
    }
    press.stage = "dragging";
    this.list.setPointerCapture(press.pointerId);
    this.list.classList.add(DRAGGING);
    press.row.classList.add(PICKED_UP);
    takeEscape(this.escaped);
    this.lastFrame = 0;
    this.frame = requestAnimationFrame(this.advance);
  }

  private putDown({ pointerId, row }: Press): void {
    cancelAnimationFrame(this.frame);
    releaseEscape(this.escaped);
    this.showLanding(null);
    row.classList.remove(PICKED_UP);
    this.list.classList.remove(DRAGGING);
    if (this.list.hasPointerCapture(pointerId)) this.list.releasePointerCapture(pointerId);
  }

  private readonly advance = (now: number): void => {
    const { press } = this;
    if (press?.stage !== "dragging") return;
    if (!this.stillMovable(press)) {
      this.cancel();
      return;
    }
    const { left, right } = this.list.getBoundingClientRect();
    const { pointer } = press;
    const level = pointer.x >= left && pointer.x < right;
    const pressure = level ? edgePressure(pointer, this.scroller.shown()) : 0;
    this.lastFrame = scrollUnderPressure(this.scroller, pressure, this.lastFrame, now);
    this.showLanding(this.landingOf(press));
    this.frame = requestAnimationFrame(this.advance);
  };

  private aim(): void {
    const { press } = this;
    if (press?.stage !== "dragging") return;
    if (this.stillMovable(press)) this.showLanding(this.landingOf(press));
    else this.cancel();
  }

  private landingOf({ pointer: { x, y }, source }: Press): number | null {
    const { left, right, top, bottom } = this.list.getBoundingClientRect();
    if (x < left || x >= right || y < top || y >= bottom) return null;
    const rows = this.rows();
    const next = rows.findIndex((row) => {
      const box = row.getBoundingClientRect();
      return y < (box.top + box.bottom) / 2;
    });
    const before = next < 0 ? rows.length : next;
    return before === source || before === source + 1 ? null : before;
  }

  private showLanding(before: number | null): void {
    if (before === this.landing) return;
    const rows = this.rows();
    for (const row of rows) row.classList.remove(LANDS_BEFORE, LANDS_AFTER);
    if (before === rows.length) rows.at(-1)?.classList.add(LANDS_AFTER);
    else if (before !== null) rows[before]?.classList.add(LANDS_BEFORE);
    this.landing = before;
  }

  private rows(): HTMLElement[] {
    return [...this.list.children] as HTMLElement[];
  }
}
