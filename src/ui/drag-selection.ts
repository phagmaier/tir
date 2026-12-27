import type { Node } from "prosemirror-model";
import { Plugin, TextSelection, type Transaction } from "prosemirror-state";
import type { EditorView } from "prosemirror-view";
import { ROW_PX } from "./projection.ts";
import type { Edges } from "./viewport.ts";

const POINTER = "pointer";

export const fromPointer = (transaction: Transaction): Transaction =>
  transaction.setMeta(POINTER, true);

export const isFromPointer = (transaction: Transaction): boolean => !!transaction.getMeta(POINTER);

const DRAG_PX = 8;
const TURN_PX = 3;
const EDGE_BAND_PX = 32;
const SCROLL_PX_PER_MS = 1.4;
const FIRST_FRAME_MS = 16;
const LONGEST_FRAME_MS = 32;

export interface Pointer {
  x: number;
  y: number;
  furthestUp: number;
  furthestDown: number;
}

export const pointerAt = ({ clientX: x, clientY: y }: MouseEvent): Pointer => ({
  x,
  y,
  furthestUp: y,
  furthestDown: y,
});

export function follow(pointer: Pointer, { clientX, clientY }: MouseEvent): void {
  pointer.x = clientX;
  pointer.y = clientY;
  pointer.furthestUp = Math.min(pointer.furthestUp, clientY);
  pointer.furthestDown = Math.max(pointer.furthestDown, clientY);
}

export interface Shown extends Edges {
  readonly right: number;
}

interface Offset {
  readonly left: number;
  readonly top: number;
}

export interface Scroller {
  readonly scrolls: EventTarget;
  shown(): Shown;
  offset(): Offset;
  scrollBy(across: number, down: number): void;
  page(): readonly [number, number];
}

export const windowScroller = (edges: () => Edges): Scroller => ({
  scrolls: window,
  shown: () => ({ ...edges(), right: document.documentElement.clientWidth }),
  offset: () => ({ left: scrollX, top: scrollY }),
  scrollBy: (across, down) => scrollBy(across, down),
  page: () => [document.documentElement.clientWidth, document.documentElement.clientHeight],
});

export function boxScroller(box: HTMLElement): Scroller {
  return {
    scrolls: box,
    shown() {
      const bounds = box.getBoundingClientRect();
      const left = bounds.left + box.clientLeft;
      const top = bounds.top + box.clientTop;
      return { left, top, right: left + box.clientWidth, floor: top + box.clientHeight };
    },
    offset: () => ({ left: box.scrollLeft, top: box.scrollTop }),
    scrollBy: (across, down) => box.scrollBy(across, down),
    page: () => [box.clientWidth, box.clientHeight],
  };
}

interface Dragging {
  readonly scroller: Scroller;
  readonly selectable: () => boolean;
  keepsClickSelection: boolean;
  press: Press | undefined;
}

export interface DragSelection {
  readonly plugin: Plugin;
  cancel(): void;
}

export function dragSelection(scroller: Scroller, selectable: () => boolean): DragSelection {
  const dragging: Dragging = { scroller, selectable, keepsClickSelection: false, press: undefined };
  const keepsClickSelection = () => dragging.keepsClickSelection;
  const plugin = new Plugin({
    props: {
      handleClick: keepsClickSelection,
      handleDoubleClick: keepsClickSelection,
      handleTripleClick: keepsClickSelection,
    },
    view(view) {
      const start = (event: MouseEvent) => {
        if (event.button !== 0 || !selectable()) return;
        dragging.press?.stop();
        dragging.press = new Press(view, event, dragging);
      };
      view.dom.addEventListener("mousedown", start);
      return {
        destroy() {
          dragging.press?.stop();
          view.dom.removeEventListener("mousedown", start);
        },
      };
    },
  });
  return { plugin, cancel: () => dragging.press?.cancel() };
}

class Press {
  private readonly view: EditorView;
  private readonly event: MouseEvent;
  private readonly dragging: Dragging;
  private readonly doc: Node;
  private readonly anchor: number;
  private readonly canScroll: boolean;
  private readonly pointer: Pointer;
  private readonly listeners = new AbortController();
  private seen: Offset;
  private frame = 0;
  private lastFrame = 0;
  private edgeScroll = false;
  private moved = false;
  private dragged = false;
  private cancelled = false;

  constructor(view: EditorView, event: MouseEvent, dragging: Dragging) {
    this.view = view;
    this.event = event;
    this.dragging = dragging;
    const { doc, selection } = view.state;
    this.doc = doc;
    this.anchor = selection.anchor;
    this.seen = dragging.scroller.offset();
    this.canScroll =
      event.detail === 1 &&
      event.defaultPrevented &&
      selection instanceof TextSelection &&
      (selection.empty || event.shiftKey);
    this.pointer = pointerAt(event);
    this.listen();
  }

  readonly stop = (): void => {
    this.listeners.abort();
    cancelAnimationFrame(this.frame);
    this.dragging.keepsClickSelection = false;
    this.dragging.press = undefined;
  };

  readonly cancel = (): void => {
    this.dragging.keepsClickSelection = true;
    this.freeze();
  };

  private freeze(): void {
    this.cancelled = true;
    cancelAnimationFrame(this.frame);
  }

  private readonly schedule = (): void => {
    if (!this.cancelled && !this.frame) this.frame = requestAnimationFrame(this.advance);
  };

  private isCurrent(): boolean {
    const { view } = this;
    return this.doc === view.state.doc && view.hasFocus() && this.dragging.selectable();
  }

  private listen(): void {
    const { signal } = this.listeners;
    const capturing = { capture: true, signal };
    window.addEventListener("mousemove", this.onMove, capturing);
    if (this.canScroll) {
      window.addEventListener("wheel", this.onWheel, { passive: false, signal });
      this.dragging.scroller.scrolls.addEventListener("scroll", this.schedule, {
        passive: true,
        signal,
      });
    }
    window.addEventListener("mouseup", this.onRelease, capturing);
    window.addEventListener("mouseup", this.onReleased, { signal });
    window.addEventListener("pointercancel", this.cancel, { signal });
    window.addEventListener("blur", this.cancel, { signal });
    this.view.dom.addEventListener("blur", this.cancel, { signal });
    window.addEventListener("dragstart", this.stop, capturing);
    window.addEventListener("keydown", this.onKey, capturing);
  }

  private readonly onMove = (move: MouseEvent): void => {
    if (!(move.buttons & 1)) this.stop();
    else if (this.cancelled) {
      move.preventDefault();
      move.stopPropagation();
    } else if (this.canScroll) {
      const distance = Math.max(
        Math.abs(move.clientX - this.event.clientX),
        Math.abs(move.clientY - this.event.clientY),
      );
      this.dragged ||= distance > DRAG_PX;
      this.edgeScroll = this.dragged;
      this.moved = true;
      if (this.dragging.keepsClickSelection) move.stopPropagation();
      follow(this.pointer, move);
      this.schedule();
    }
  };

  private readonly onWheel = (wheel: WheelEvent): void => {
    if (this.cancelled || !this.isCurrent() || wheel.defaultPrevented || wheel.ctrlKey) return;
    this.edgeScroll = false;
    if (
      !wheel.cancelable ||
      !(wheel.target instanceof window.Node) ||
      !this.view.dom.contains(wheel.target)
    )
      return;
    wheel.preventDefault();
    const { scroller } = this.dragging;
    const [across, down] = wheelDistance(wheel, scroller.page());
    scroller.scrollBy(across, down);
    this.schedule();
  };

  private readonly onRelease = (up: MouseEvent): void => {
    if (up.button !== 0) return;
    if (this.canScroll && !this.cancelled && this.isCurrent()) {
      this.moveHead(this.moved && this.dragging.keepsClickSelection);
    }
    this.freeze();
  };

  private readonly onReleased = (up: MouseEvent): void => {
    if (up.button === 0) this.stop();
  };

  private readonly onKey = (key: KeyboardEvent): void => {
    if (key.key === "Escape") this.cancel();
  };

  private readonly advance = (now: number): void => {
    this.frame = 0;
    if (!this.isCurrent()) {
      this.cancel();
      return;
    }
    const { scroller } = this.dragging;
    const pressure = this.edgeScroll ? edgePressure(this.pointer, scroller.shown()) : 0;
    this.lastFrame = scrollUnderPressure(scroller, pressure, this.lastFrame, now);
    this.moveHead(pressure !== 0 || (this.moved && this.dragging.keepsClickSelection));
    this.moved = false;
    if (this.lastFrame) this.schedule();
  };

  private moveHead(atEdge: boolean): void {
    const { scroller } = this.dragging;
    const offset = scroller.offset();
    if (!atEdge && this.seen.left === offset.left && this.seen.top === offset.top) return;
    this.seen = offset;
    const { view, doc, pointer } = this;
    const area = visibleScript(view, scroller.shown());
    if (!area) return;
    const hit = view.posAtCoords({
      left: clamp(pointer.x, area.left, area.right),
      top: clamp(pointer.y, area.top, area.bottom),
    });
    if (!hit) return;
    const next = TextSelection.between(doc.resolve(this.anchor), doc.resolve(hit.pos));
    if (next.eq(view.state.selection)) return;
    this.dragging.keepsClickSelection = true;
    view.dispatch(fromPointer(view.state.tr.setSelection(next)));
  }
}

const clamp = (value: number, least: number, most: number): number =>
  Math.min(most, Math.max(least, value));

function visibleScript(view: EditorView, shown: Shown) {
  const script = view.dom.getBoundingClientRect();
  const left = Math.max(shown.left, script.left);
  const right = Math.min(shown.right, script.right) - 1;
  const top = Math.max(shown.top, script.top);
  const bottom = Math.min(shown.floor, script.bottom) - 1;
  return left > right || top > bottom ? undefined : { left, right, top, bottom };
}

export function edgePressure(pointer: Pointer, shown: Shown): number {
  const { top } = shown;
  const bottom = shown.floor - 1;
  const band = Math.min(EDGE_BAND_PX, (bottom - top) / 2);
  let pressure = 0;
  if (band > 0) {
    if (pointer.y - pointer.furthestUp >= TURN_PX) {
      pressure += clamp((pointer.y - bottom + band) / band, 0, 1);
    }
    if (pointer.furthestDown - pointer.y >= TURN_PX) {
      pressure -= clamp((top + band - pointer.y) / band, 0, 1);
    }
  }
  return pressure;
}

const scrollStep = (pressure: number, elapsed: number): number =>
  Math.sign(pressure) * Math.max(1, Math.round(Math.abs(pressure) * SCROLL_PX_PER_MS * elapsed));

export function scrollUnderPressure(
  scroller: Scroller,
  pressure: number,
  lastFrame: number,
  now: number,
): number {
  if (!pressure) return 0;
  const { top } = scroller.offset();
  const elapsed = lastFrame ? Math.min(now - lastFrame, LONGEST_FRAME_MS) : FIRST_FRAME_MS;
  scroller.scrollBy(0, scrollStep(pressure, elapsed));
  return scroller.offset().top === top ? 0 : now;
}

function wheelDistance(
  wheel: WheelEvent,
  [width, height]: readonly [number, number],
): [number, number] {
  if (wheel.deltaMode === WheelEvent.DOM_DELTA_PIXEL) return [wheel.deltaX, wheel.deltaY];
  if (wheel.deltaMode === WheelEvent.DOM_DELTA_PAGE) {
    return [wheel.deltaX * width, wheel.deltaY * height];
  }
  return [wheel.deltaX * ROW_PX, wheel.deltaY * ROW_PX];
}
