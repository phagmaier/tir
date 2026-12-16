// @vitest-environment happy-dom
import { TextSelection } from "prosemirror-state";
import type { EditorView } from "prosemirror-view";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { action } from "../core/fixtures/scripts.ts";
import type { Element } from "../core/model.ts";
import { fromPointer } from "./drag-selection.ts";
import { type Editor, mountEditor } from "./editor.ts";
import { pressEscape } from "./fixtures/keys.ts";
import { focusableOnlyWithATabIndexAsInWebKit, readNoSelectionBack } from "./fixtures/selection.ts";
import {
  BARS,
  clearWindow,
  STATUS_BAR_HEIGHT,
  stubWindow,
  type WindowSize,
} from "./fixtures/window.ts";
import { readOnlyScript } from "./paper.ts";
import { ROW_PX } from "./projection.ts";

const SMALL_WINDOW: WindowSize = { width: 800, height: 600 };
const SCRIPT = { left: 100, top: 50, width: 600, height: 4000 };
const TEXT = "x".repeat(3000);
const LAST = TEXT.length + 1;
const SECOND_ELEMENT = LAST + 1;
const START = { x: 300, y: 100 };
const FLOOR = SMALL_WINDOW.height - STATUS_BAR_HEIGHT - 1;
const BELOW_THE_FLOOR = 590;
const STEP_AT_FULL_PRESSURE = 22;
const BOX = { left: 200, top: 40, width: 580, height: FLOOR + 1 - 40, scrollbar: 15 };
const SCRIPT_IN_THE_BOX = { left: 220, top: 64, width: 500, height: 4000 };

let views: EditorView[] = [];
let readSelectionBack = () => {};

beforeEach(() => {
  readSelectionBack = readNoSelectionBack();
});

afterEach(() => {
  readSelectionBack();
  for (const view of views) view.destroy();
  views = [];
  clearWindow();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  scrollTo(0, 0);
});

type Coords = { left: number; top: number };
type Hit = (coords: Coords) => number | { pos: number; inside: number } | null;

const alongTheLines: Hit = ({ left, top }) =>
  Math.min(LAST, Math.max(1, Math.round(top + scrollY + left + scrollX - START.x)));

const intoTheNextElement: Hit = ({ top }) =>
  top < START.y + 3
    ? { pos: START.y, inside: 0 }
    : { pos: SECOND_ELEMENT + 50, inside: SECOND_ELEMENT };

function animationFrames() {
  const frames = new Map<number, FrameRequestCallback>();
  let lastFrame = 0;
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
    frames.set(++lastFrame, callback);
    return lastFrame;
  });
  vi.stubGlobal("cancelAnimationFrame", (id: number) => frames.delete(id));
  return (now: number) => {
    const due = [...frames.values()];
    frames.clear();
    for (const callback of due) callback(now);
  };
}

function aWindowThatScrolls(statusBarTop: () => number = () => FLOOR + 1) {
  vi.stubGlobal("scrollBy", (x: number, y: number) =>
    scrollTo(Math.max(0, scrollX + x), Math.max(0, scrollY + y)),
  );
  stubWindow(() => SMALL_WINDOW, statusBarTop);
  scrollTo(0, 0);
}

function pointerOver(view: EditorView, hit: Hit) {
  const asked: Coords[] = [];
  Object.assign(view, {
    posAtCoords(coords: Coords) {
      asked.push(coords);
      const found = hit(coords);
      if (found === null) return null;
      return typeof found === "number" ? { pos: found, inside: -1 } : found;
    },
    coordsAtPos: () => ({ left: 400, right: 401, top: 300, bottom: 316 }),
  });
  const mouse = (type: string, x: number, y: number, init: MouseEventInit) => {
    const event = new MouseEvent(type, {
      clientX: x,
      clientY: y,
      bubbles: true,
      cancelable: true,
      ...init,
    });
    (view.dom.firstElementChild ?? view.dom).dispatchEvent(event);
    return event;
  };
  return {
    asked,
    press: (x = START.x, y = START.y, init: MouseEventInit = {}) =>
      mouse("mousedown", x, y, { button: 0, buttons: 1, detail: 1, ...init }),
    move: (x: number, y: number, init: MouseEventInit = {}) =>
      mouse("mousemove", x, y, { buttons: 1, ...init }),
    release: (x = START.x, y = START.y, init: MouseEventInit = {}) =>
      mouse("mouseup", x, y, { button: 0, buttons: 0, ...init }),
    wheel(init: WheelEventInit, target: EventTarget | null = view.dom.firstElementChild) {
      const event = new WheelEvent("wheel", { bubbles: true, cancelable: true, ...init });
      Object.defineProperty(event, "ctrlKey", { value: !!init.ctrlKey });
      target?.dispatchEvent(event);
      return event;
    },
    selected: () => [view.state.selection.anchor, view.state.selection.head],
    movesReachingTheScript() {
      let reached = 0;
      view.dom.addEventListener("mousemove", () => reached++);
      return () => reached;
    },
  };
}

function dragging({
  hit = alongTheLines,
  elements = [action(TEXT)],
  bars = BARS,
  topOverlay,
}: {
  hit?: Hit;
  elements?: Element[];
  bars?: typeof BARS;
  topOverlay?: () => number;
} = {}) {
  const frame = animationFrames();
  let statusBarTop = SMALL_WINDOW.height - STATUS_BAR_HEIGHT;
  aWindowThatScrolls(() => statusBarTop);
  const editor: Editor = mountEditor(document.body, elements, topOverlay ? { topOverlay } : {});
  views.push(editor.view);
  editor.setCovered(bars);
  const { view } = editor;
  const scriptAt = (rect?: DOMRect) => {
    view.dom.getBoundingClientRect = () =>
      rect ?? new DOMRect(SCRIPT.left, SCRIPT.top - scrollY, SCRIPT.width, SCRIPT.height);
  };
  scriptAt();
  return {
    ...pointerOver(view, hit),
    editor,
    view,
    frame,
    scriptAt,
    statusBarAt(top: number) {
      statusBarTop = top;
    },
    select: (anchor: number, head = anchor) =>
      view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, anchor, head))),
  };
}

function draggingInABox() {
  const frame = animationFrames();
  aWindowThatScrolls();
  const box = document.createElement("div");
  box.getBoundingClientRect = () =>
    new DOMRect(BOX.left, BOX.top, BOX.width + BOX.scrollbar, BOX.height + BOX.scrollbar);
  Object.defineProperties(box, {
    clientWidth: { value: BOX.width },
    clientHeight: { value: BOX.height },
  });
  Object.assign(box, {
    scrollBy(x: number, y: number) {
      box.scrollLeft = Math.max(0, box.scrollLeft + x);
      box.scrollTop = Math.max(0, box.scrollTop + y);
    },
  });
  document.body.append(box);
  const { frame: scriptFrame, view } = readOnlyScript([action(TEXT)], box);
  views.push(view);
  box.append(scriptFrame);
  Object.assign(view, { scrollToSelection: () => {} });
  focusableOnlyWithATabIndexAsInWebKit(view.dom);
  const scriptAt = (width = SCRIPT_IN_THE_BOX.width) => {
    view.dom.getBoundingClientRect = () =>
      new DOMRect(
        SCRIPT_IN_THE_BOX.left - box.scrollLeft,
        SCRIPT_IN_THE_BOX.top - box.scrollTop,
        width,
        SCRIPT_IN_THE_BOX.height,
      );
  };
  scriptAt();
  const alongTheLinesInTheBox: Hit = ({ left, top }) =>
    Math.min(LAST, Math.max(1, Math.round(top + box.scrollTop + left + box.scrollLeft - START.x)));
  return { ...pointerOver(view, alongTheLinesInTheBox), box, view, frame, scriptAt };
}

type Drag = ReturnType<typeof dragging>;

const scrolled = () => Math.round(scrollY);

function atTheFloor(drag: Drag) {
  drag.press();
  drag.move(START.x, 400);
  drag.move(START.x, BELOW_THE_FLOOR);
  drag.frame(16);
}

describe("a drag held past the script's visible edges (brief, cross-page selection)", () => {
  it("scrolls down a step a frame and runs the selection from the press to the line at the floor", () => {
    const drag = dragging();
    atTheFloor(drag);
    expect(scrolled()).toBe(STEP_AT_FULL_PRESSURE);
    expect(drag.selected()).toEqual([START.y, FLOOR + STEP_AT_FULL_PRESSURE]);
    drag.frame(32);
    expect(scrolled()).toBe(2 * STEP_AT_FULL_PRESSURE);
    expect(drag.selected()).toEqual([START.y, FLOOR + 2 * STEP_AT_FULL_PRESSURE]);
  });

  it("scrolls and selects the same way across pages in reading mode, where the script can't be edited", () => {
    const drag = dragging();
    drag.editor.startReading(() => {});
    drag.view.focus();
    expect(drag.view.editable).toBe(false);
    atTheFloor(drag);
    expect(scrolled()).toBe(STEP_AT_FULL_PRESSURE);
    expect(drag.selected()).toEqual([START.y, FLOOR + STEP_AT_FULL_PRESSURE]);
    drag.frame(32);
    expect(drag.selected()).toEqual([START.y, FLOOR + 2 * STEP_AT_FULL_PRESSURE]);
  });

  it("scrolls faster the deeper the pointer is in the edge's band and the longer the frame, up to 32 ms", () => {
    const drag = dragging();
    drag.press();
    drag.move(START.x, 400);
    drag.move(START.x, FLOOR - 16);
    drag.frame(16);
    expect(scrolled()).toBe(11);
    drag.frame(116);
    expect(scrolled()).toBe(11 + 22);
  });

  it("scrolls at least a pixel a frame however short the frame", () => {
    const drag = dragging();
    drag.press();
    drag.move(START.x, 400);
    drag.move(START.x, FLOOR - 31);
    drag.frame(16);
    expect(scrolled()).toBe(1);
    drag.frame(17);
    expect(scrolled()).toBe(2);
  });

  it("starts again at a frame's step after the pointer leaves the band and comes back", () => {
    const drag = dragging();
    atTheFloor(drag);
    drag.move(START.x, 300);
    drag.frame(32);
    expect(scrolled()).toBe(STEP_AT_FULL_PRESSURE);
    drag.move(START.x, BELOW_THE_FLOOR);
    drag.frame(100);
    expect(scrolled()).toBe(2 * STEP_AT_FULL_PRESSURE);
  });

  it("splits a short view of the script between the two bands", () => {
    const drag = dragging();
    drag.statusBarAt(81);
    drag.press(START.x, 60);
    drag.move(START.x, 70);
    const revealed = scrolled();
    drag.frame(16);
    expect(scrolled() - revealed).toBe(11);
  });

  it("leaves the page still when the bars leave no script in view", () => {
    const drag = dragging();
    drag.statusBarAt(BARS.top + 1);
    drag.press();
    drag.move(START.x, 300);
    const revealed = scrolled();
    drag.frame(16);
    expect(scrolled()).toBe(revealed);
  });

  it("scrolls back up a step a frame when held above the script, the selection turning round its start", () => {
    const drag = dragging();
    atTheFloor(drag);
    drag.frame(32);
    drag.frame(48);
    expect(scrolled()).toBe(3 * STEP_AT_FULL_PRESSURE);
    drag.move(START.x, 20);
    drag.frame(64);
    expect(scrolled()).toBe(2 * STEP_AT_FULL_PRESSURE);
    for (let now = 80; now < 400; now += 16) drag.frame(now);
    expect(scrolled()).toBe(0);
    expect(drag.selected()).toEqual([START.y, SCRIPT.top]);
  });

  it("at the top of the page, holding above the script keeps the end at its first line", () => {
    const drag = dragging();
    drag.press();
    drag.move(START.x, 20);
    drag.frame(16);
    expect(scrolled()).toBe(0);
    expect(drag.selected()).toEqual([START.y, SCRIPT.top]);
  });

  it("starts scrolling only once the pointer has moved more than 8 px from the press, then keeps on near it", () => {
    const drag = dragging();
    drag.press(START.x, 565);
    drag.move(START.x + 8, 568);
    drag.frame(16);
    expect(scrolled()).toBe(0);
    drag.move(START.x + 9, 568);
    drag.frame(32);
    const once = scrolled();
    expect(once).toBeGreaterThan(0);
    drag.move(START.x + 2, 568);
    drag.frame(48);
    expect(scrolled()).toBeGreaterThan(once);
  });

  it("scrolls down only once the pointer has gone 3 px below its highest point", () => {
    const drag = dragging();
    drag.press(START.x, 560);
    drag.move(START.x + 20, 560);
    drag.frame(16);
    drag.move(START.x + 30, 562);
    drag.frame(32);
    expect(scrolled()).toBe(0);
    drag.move(START.x + 30, 563);
    drag.frame(48);
    expect(scrolled()).toBeGreaterThan(0);
  });

  it("scrolls up only once the pointer has gone 3 px above its lowest point", () => {
    const drag = dragging();
    scrollTo(0, 200);
    drag.press(START.x, 60);
    drag.move(START.x + 20, 60);
    drag.frame(16);
    drag.move(START.x + 30, 58);
    drag.frame(32);
    expect(scrolled()).toBe(200);
    drag.move(START.x + 30, 57);
    drag.frame(48);
    expect(scrolled()).toBeLessThan(200);
  });

  it("looks for the moving end only where the script shows between the bars", () => {
    const drag = dragging();
    atTheFloor(drag);
    expect(drag.asked.at(-1)).toEqual({ left: START.x, top: FLOOR });
    drag.move(900, 700);
    drag.frame(32);
    expect(drag.asked.at(-1)).toEqual({ left: SCRIPT.left + SCRIPT.width - 1, top: FLOOR });
    drag.move(20, 700);
    drag.frame(48);
    expect(drag.asked.at(-1)).toEqual({ left: SCRIPT.left, top: FLOOR });
    drag.editor.setCovered({ ...BARS, left: 260 });
    drag.move(20, 700);
    drag.frame(64);
    expect(drag.asked.at(-1)).toEqual({ left: 260, top: FLOOR });
  });

  it("looks no lower than the script's end and no higher than its start", () => {
    const drag = dragging();
    drag.scriptAt(new DOMRect(SCRIPT.left, 60, SCRIPT.width, 400));
    drag.press(START.x, 100);
    drag.move(START.x, 400);
    drag.move(START.x, BELOW_THE_FLOOR);
    drag.frame(16);
    expect(drag.asked.at(-1)).toEqual({ left: START.x, top: 459 });
    drag.move(START.x, 20);
    drag.frame(32);
    expect(drag.asked.at(-1)).toEqual({ left: START.x, top: 60 });
  });

  it.each([
    ["a bar", {}],
    ["an overlay with no bar", { bars: { ...BARS, top: 0 }, topOverlay: () => BARS.top }],
  ])(
    "looks only within the window where the script runs past it and below %s at the top",
    (_, top) => {
      const drag = dragging(top);
      drag.scriptAt(new DOMRect(SCRIPT.left, 0, 1000, SCRIPT.height));
      drag.press();
      drag.move(START.x, 400);
      drag.move(900, 20);
      drag.frame(16);
      expect(drag.asked.at(-1)).toEqual({ left: SMALL_WINDOW.width - 1, top: BARS.top });
    },
  );

  it("leaves the selection when no part of the script shows, or nothing is under the pointer", () => {
    let nothingThere = false;
    const drag = dragging({
      hit: (coords) => (nothingThere ? null : alongTheLines(coords)),
    });
    atTheFloor(drag);
    const before = drag.selected();
    const asked = drag.asked.length;
    drag.editor.setCovered({ ...BARS, left: 750 });
    drag.frame(32);
    drag.editor.setCovered(BARS);
    drag.scriptAt(new DOMRect(SCRIPT.left, -500, SCRIPT.width, 520));
    drag.frame(48);
    expect(drag.asked.length).toBe(asked);
    drag.scriptAt();
    nothingThere = true;
    drag.frame(64);
    expect(scrolled()).toBe(4 * STEP_AT_FULL_PRESSURE);
    expect(drag.selected()).toEqual(before);
  });

  it("follows the pointer itself once it has moved the end, and ProseMirror no longer sees the moves", () => {
    const drag = dragging();
    atTheFloor(drag);
    drag.move(START.x, 300);
    drag.frame(32);
    expect(drag.selected()).toEqual([START.y, 300 + STEP_AT_FULL_PRESSURE]);
    const reached = drag.movesReachingTheScript();
    drag.move(START.x, 310);
    expect(reached()).toBe(0);
  });

  it("leaves the moves to ProseMirror until it has moved the end itself, even below the script's end", () => {
    const drag = dragging();
    drag.scriptAt(new DOMRect(SCRIPT.left, 60, SCRIPT.width, 400));
    drag.press();
    drag.move(START.x, 300);
    drag.frame(16);
    drag.move(START.x, 500);
    drag.frame(32);
    expect(drag.selected()).toEqual([START.y, 500]);
    const reached = drag.movesReachingTheScript();
    drag.move(START.x, 510);
    expect(reached()).toBe(1);
  });

  it("leaves the moves to ProseMirror when a scroll finds the end where it already is", () => {
    const drag = dragging({ hit: () => START.y });
    drag.press();
    drag.wheel({ deltaY: 50 });
    drag.frame(16);
    const reached = drag.movesReachingTheScript();
    drag.move(START.x, 110);
    expect(reached()).toBe(1);
  });

  it("follows the script under the pointer when the page scrolls by other means", () => {
    const drag = dragging();
    drag.press();
    drag.move(START.x, 300);
    drag.frame(16);
    scrollTo(0, 100);
    window.dispatchEvent(new Event("scroll"));
    drag.frame(32);
    expect(drag.selected()).toEqual([START.y, 400]);
  });

  it("leaves a selection made meanwhile when a frame comes with neither the pointer nor the page moved", () => {
    const drag = dragging();
    drag.press();
    drag.move(START.x, 300);
    drag.wheel({ deltaX: 30, deltaY: 50 });
    drag.frame(16);
    expect(drag.selected()).toEqual([START.y, 380]);
    drag.view.dispatch(
      drag.view.state.tr
        .setSelection(TextSelection.create(drag.view.state.doc, START.y, 200))
        .setMeta("pointer", true),
    );
    window.dispatchEvent(new Event("scroll"));
    drag.frame(32);
    expect(drag.selected()).toEqual([START.y, 200]);
  });
});

describe("the wheel during a drag", () => {
  it.each([
    ["pixels", WheelEvent.DOM_DELTA_PIXEL, { deltaY: 50 }, 50, 0],
    ["lines", WheelEvent.DOM_DELTA_LINE, { deltaY: 3 }, 3 * ROW_PX, 0],
    ["pages", WheelEvent.DOM_DELTA_PAGE, { deltaY: 1 }, SMALL_WINDOW.height, 0],
    ["pixels across", WheelEvent.DOM_DELTA_PIXEL, { deltaX: 30 }, 0, 30],
    ["lines across", WheelEvent.DOM_DELTA_LINE, { deltaX: 2 }, 0, 2 * ROW_PX],
    ["pages across", WheelEvent.DOM_DELTA_PAGE, { deltaX: 1 }, 0, SMALL_WINDOW.width],
  ])(
    "scrolls by %s, moving the end with the script under the pointer",
    (_, deltaMode, deltas, down, across) => {
      const drag = dragging();
      drag.press();
      const wheel = drag.wheel({ deltaMode, ...deltas });
      expect(wheel.defaultPrevented).toBe(true);
      expect([Math.round(scrollX), scrolled()]).toEqual([across, down]);
      drag.frame(16);
      expect(drag.selected()).toEqual([START.y, START.y + down + across]);
    },
  );

  it("is left alone with Ctrl, when already taken, outside the script, or when it can't be cancelled", () => {
    const drag = dragging();
    drag.press();
    expect(drag.wheel({ deltaY: 50, ctrlKey: true }).defaultPrevented).toBe(false);
    drag.view.dom.addEventListener("wheel", (event) => event.preventDefault(), { once: true });
    drag.wheel({ deltaY: 50 });
    expect(drag.wheel({ deltaY: 50 }, document.body).defaultPrevented).toBe(false);
    expect(drag.wheel({ deltaY: 50, cancelable: false }).defaultPrevented).toBe(false);
    expect(scrolled()).toBe(0);
  });

  it("is left alone once the script has become read-only, before the next frame", () => {
    const drag = dragging();
    drag.press();
    drag.view.setProps({ editable: () => false });
    expect(drag.wheel({ deltaY: 50 }).defaultPrevented).toBe(false);
    expect(scrolled()).toBe(0);
  });

  it("stops the edge's scrolling, even outside the script, until the pointer moves again", () => {
    const drag = dragging();
    atTheFloor(drag);
    drag.wheel({ deltaY: 50 }, document.body);
    const at = scrolled();
    drag.frame(32);
    expect(scrolled()).toBe(at);
    drag.move(START.x, BELOW_THE_FLOOR);
    drag.frame(48);
    expect(scrolled()).toBeGreaterThan(at);
  });

  it("keeps what it selected when the button comes up without the pointer moving", () => {
    const drag = dragging();
    drag.press();
    drag.wheel({ deltaY: 200 });
    drag.frame(16);
    drag.release();
    expect(drag.selected()).toEqual([START.y, START.y + 200]);
  });
});

describe("the end of a drag", () => {
  it("takes the selection to where the button came up, then stops", () => {
    const drag = dragging();
    atTheFloor(drag);
    drag.move(START.x, 300);
    drag.release(START.x, 300);
    expect(drag.selected()).toEqual([START.y, 300 + STEP_AT_FULL_PRESSURE]);
    drag.frame(32);
    expect(scrolled()).toBe(STEP_AT_FULL_PRESSURE);
    expect(drag.wheel({ deltaY: 50 }).defaultPrevented).toBe(false);
  });

  it("stops at a release that something keeps from reaching the window", () => {
    const drag = dragging();
    atTheFloor(drag);
    drag.release(START.x, BELOW_THE_FLOOR, { bubbles: false });
    drag.frame(32);
    expect(scrolled()).toBe(STEP_AT_FULL_PRESSURE);
    expect(drag.selected()).toEqual([START.y, FLOOR + STEP_AT_FULL_PRESSURE]);
  });

  it("ignores another button coming up", () => {
    const drag = dragging();
    atTheFloor(drag);
    drag.release(START.x, BELOW_THE_FLOOR, { button: 2, buttons: 1 });
    drag.frame(32);
    expect(scrolled()).toBe(2 * STEP_AT_FULL_PRESSURE);
  });

  it.each([
    ["Esc", () => pressEscape(window)],
    ["a cancelled pointer", () => window.dispatchEvent(new Event("pointercancel"))],
    ["the window losing focus", () => window.dispatchEvent(new Event("blur"))],
    ["the script losing focus", (drag: Drag) => drag.view.dom.dispatchEvent(new Event("blur"))],
    ["a zoom", (drag: Drag) => drag.editor.setZoom(1.1)],
    ["a command's selection", (drag: Drag) => drag.select(5)],
    [
      "a change to the script",
      (drag: Drag) => drag.view.dispatch(drag.view.state.tr.insertText("y", 1)),
    ],
    [
      "the script becoming read-only",
      (drag: Drag) => {
        drag.view.setProps({ editable: () => false });
        drag.frame(32);
      },
    ],
  ])(
    "freezes the selection at %s: no more scrolling or wheeling, the moves swallowed, the release keeping it",
    (_, interrupt) => {
      const drag = dragging();
      atTheFloor(drag);
      interrupt(drag);
      const frozen = drag.selected();
      const at = scrolled();
      expect(drag.move(START.x, 300).defaultPrevented).toBe(true);
      window.dispatchEvent(new Event("scroll"));
      drag.frame(48);
      expect(drag.wheel({ deltaY: 50 }).defaultPrevented).toBe(false);
      expect(scrolled()).toBe(at);
      drag.release(START.x, 300);
      expect(drag.selected()).toEqual(frozen);
    },
  );

  it("keeps a frozen selection when the page scrolls by other means", () => {
    const drag = dragging();
    drag.press();
    drag.move(START.x, 300);
    drag.wheel({ deltaY: 50 });
    drag.frame(16);
    pressEscape(window);
    scrollTo(0, 100);
    window.dispatchEvent(new Event("scroll"));
    drag.frame(32);
    expect(drag.selected()).toEqual([START.y, 350]);
  });

  it.each([
    ["a click", 1],
    ["a double-click", 2],
    ["a triple-click", 3],
  ])(
    "keeps, after Esc during %s, what the pointer had selected through the release",
    (_, clicks) => {
      vi.spyOn(Date, "now").mockReturnValue(1_000_000);
      const drag = dragging({ hit: intoTheNextElement, elements: [action(TEXT), action(TEXT)] });
      for (let detail = 1; detail < clicks; detail++) {
        drag.press(START.x, START.y, { detail });
        drag.release();
      }
      drag.press(START.x, START.y, { detail: clicks });
      const pressed = drag.selected();
      drag.move(START.x, START.y + 5);
      const pointed = drag.selected();
      pressEscape(window);
      drag.release(START.x, START.y + 5);
      expect(pointed).not.toEqual(pressed);
      expect(drag.selected()).toEqual(pointed);
    },
  );

  it("gives the next click back to ProseMirror, which puts the caret where it pressed despite a wobble", () => {
    const drag = dragging();
    atTheFloor(drag);
    drag.release(START.x, BELOW_THE_FLOOR);
    drag.select(50, 60);
    drag.press(START.x, 300);
    drag.move(START.x, 305);
    drag.release(START.x, 305);
    const caret = 300 + STEP_AT_FULL_PRESSURE;
    expect(drag.selected()).toEqual([caret, caret]);
  });

  it("leaves a read-only script's clicks and drags to ProseMirror after a drag", () => {
    const drag = dragging();
    atTheFloor(drag);
    drag.release(START.x, BELOW_THE_FLOOR);
    drag.select(50, 60);
    drag.view.setProps({ editable: () => false });
    drag.press(START.x, 300);
    drag.move(START.x, 305);
    drag.release(START.x, 305);
    const caret = 300 + STEP_AT_FULL_PRESSURE;
    expect(drag.selected()).toEqual([caret, caret]);
    drag.press(START.x, 400);
    drag.move(START.x, 450);
    expect(drag.selected()).toEqual([400 + STEP_AT_FULL_PRESSURE, 450 + STEP_AT_FULL_PRESSURE]);
  });

  it("keeps going through selections marked as the pointer's, as ProseMirror and the drag mark theirs", () => {
    const drag = dragging();
    atTheFloor(drag);
    const { doc } = drag.view.state;
    drag.view.dispatch(
      drag.view.state.tr
        .setSelection(TextSelection.create(doc, START.y, 200))
        .setMeta("pointer", true),
    );
    drag.view.dispatch(
      fromPointer(drag.view.state.tr.setSelection(TextSelection.create(doc, START.y, 210))),
    );
    drag.frame(32);
    expect(scrolled()).toBe(2 * STEP_AT_FULL_PRESSURE);
  });

  it.each([
    ["a move without the button", (drag: Drag) => drag.move(START.x, 300, { buttons: 0 })],
    [
      "a drag of the selection",
      (drag: Drag) => drag.view.dom.dispatchEvent(new Event("dragstart", { bubbles: true })),
    ],
  ])("ends at %s", (_, end) => {
    const drag = dragging();
    atTheFloor(drag);
    end(drag);
    drag.frame(32);
    expect(scrolled()).toBe(STEP_AT_FULL_PRESSURE);
    expect(drag.wheel({ deltaY: 50 }).defaultPrevented).toBe(false);
    drag.move(START.x, BELOW_THE_FLOOR - 1);
    drag.frame(48);
    expect(scrolled()).toBe(STEP_AT_FULL_PRESSURE);
  });
});

describe("a drag in a script that scrolls in a box of its own, as an earlier version's does", () => {
  it("scrolls the box, not the window, a step a frame, running the selection to the line at the box's floor", () => {
    const drag = draggingInABox();
    drag.press();
    drag.move(START.x, 400);
    drag.move(START.x, BELOW_THE_FLOOR);
    drag.frame(16);
    expect(drag.box.scrollTop).toBe(STEP_AT_FULL_PRESSURE);
    expect(drag.selected()).toEqual([START.y, FLOOR + STEP_AT_FULL_PRESSURE]);
    drag.frame(32);
    expect(drag.box.scrollTop).toBe(2 * STEP_AT_FULL_PRESSURE);
    expect(drag.selected()).toEqual([START.y, FLOOR + 2 * STEP_AT_FULL_PRESSURE]);
    expect(scrolled()).toBe(0);
  });

  it("scrolls the box back up when held above its top, the end at the box's first line", () => {
    const drag = draggingInABox();
    drag.box.scrollTop = 200;
    drag.press(START.x, 300);
    drag.move(START.x, 20);
    drag.frame(16);
    expect(drag.box.scrollTop).toBe(200 - STEP_AT_FULL_PRESSURE);
    expect(drag.selected()).toEqual([500, BOX.top + 200 - STEP_AT_FULL_PRESSURE]);
    expect(scrolled()).toBe(0);
  });

  it.each([
    ["pixels", WheelEvent.DOM_DELTA_PIXEL, { deltaY: 50 }, 50, 0],
    ["pages", WheelEvent.DOM_DELTA_PAGE, { deltaY: 1 }, BOX.height, 0],
    ["pages across", WheelEvent.DOM_DELTA_PAGE, { deltaX: 1 }, 0, BOX.width],
  ])(
    "scrolls the box by the wheel's %s, a page being the box's, moving the end with the script",
    (_, deltaMode, deltas, down, across) => {
      const drag = draggingInABox();
      drag.scriptAt(1000);
      drag.press();
      expect(drag.wheel({ deltaMode, ...deltas }).defaultPrevented).toBe(true);
      expect([drag.box.scrollLeft, drag.box.scrollTop]).toEqual([across, down]);
      expect([scrollX, scrolled()]).toEqual([0, 0]);
      drag.frame(16);
      expect(drag.selected()).toEqual([START.y, START.y + down + across]);
    },
  );

  it("follows the script under the pointer when the box scrolls by other means", () => {
    const drag = draggingInABox();
    drag.press();
    drag.move(START.x, 300);
    drag.frame(16);
    drag.box.scrollTop = 100;
    drag.box.dispatchEvent(new Event("scroll"));
    drag.frame(32);
    expect(drag.selected()).toEqual([START.y, 400]);
  });

  it("freezes the selection at one made by other means, such as Select All", () => {
    const drag = draggingInABox();
    drag.press();
    drag.move(START.x, 400);
    drag.move(START.x, BELOW_THE_FLOOR);
    drag.frame(16);
    drag.view.dispatch(
      drag.view.state.tr.setSelection(TextSelection.create(drag.view.state.doc, 1, LAST)),
    );
    const frozen = drag.selected();
    drag.frame(32);
    drag.move(START.x, BELOW_THE_FLOOR - 1);
    drag.frame(48);
    expect(drag.box.scrollTop).toBe(STEP_AT_FULL_PRESSURE);
    expect(drag.selected()).toEqual(frozen);
  });

  it("looks for the moving end only inside the box, short of its scrollbar, where the script runs past it", () => {
    const drag = draggingInABox();
    drag.scriptAt(1000);
    drag.box.scrollTop = 100;
    drag.press();
    drag.move(START.x, 400);
    drag.move(900, 20);
    drag.frame(16);
    expect(drag.asked.at(-1)).toEqual({ left: BOX.left + BOX.width - 1, top: BOX.top });
  });
});

describe("which presses can scroll the script", () => {
  it("a Shift press extending a selection", () => {
    const drag = dragging();
    drag.select(50, 60);
    drag.press(START.x, START.y, { shiftKey: true });
    drag.move(START.x, 400);
    drag.move(START.x, BELOW_THE_FLOOR);
    drag.frame(16);
    expect(scrolled()).toBe(STEP_AT_FULL_PRESSURE);
    expect(drag.selected()).toEqual([50, FLOOR + STEP_AT_FULL_PRESSURE]);
  });

  it.each<[string, MouseEventInit]>([
    ["a double-click", { detail: 2 }],
    ["the right button", { button: 2, buttons: 2 }],
  ])("not %s", (_, init) => {
    const drag = dragging();
    drag.press(START.x, START.y, init);
    expect(drag.wheel({ deltaY: 50 }).defaultPrevented).toBe(false);
    scrollTo(0, 0);
    drag.move(START.x, 400, { buttons: init.buttons ?? 1 });
    drag.move(START.x, BELOW_THE_FLOOR, { buttons: init.buttons ?? 1 });
    drag.frame(16);
    expect(scrolled()).toBe(0);
  });

  it("not a double-click, whose release leaves the selection to it even after the page scrolled", () => {
    const drag = dragging();
    drag.press(START.x, START.y, { detail: 2 });
    scrollTo(0, 200);
    drag.release();
    expect(drag.selected()).toEqual([START.y, START.y]);
  });

  it("not a right-click during a drag, which goes on", () => {
    const drag = dragging();
    atTheFloor(drag);
    drag.press(START.x, 300, { button: 2, buttons: 3 });
    drag.frame(32);
    expect(scrolled()).toBe(2 * STEP_AT_FULL_PRESSURE);
  });

  it("not a press ProseMirror leaves to the browser", () => {
    let pressing = true;
    const drag = dragging({ hit: (coords) => (pressing ? null : alongTheLines(coords)) });
    drag.view.focus();
    drag.press();
    pressing = false;
    drag.move(START.x, 400);
    drag.move(START.x, BELOW_THE_FLOOR);
    drag.frame(16);
    expect(scrolled()).toBe(0);
  });

  it("not in a read-only script, whose presses and moves stay ProseMirror's", () => {
    const drag = dragging();
    drag.view.setProps({ editable: () => false });
    const reached = drag.movesReachingTheScript();
    drag.press();
    expect(drag.wheel({ deltaY: 50 }).defaultPrevented).toBe(false);
    drag.move(START.x, 400);
    drag.frame(16);
    drag.move(START.x, 410);
    expect(reached()).toBe(2);
  });

  it("not when the script became read-only before the release, which leaves the selection", () => {
    const drag = dragging();
    drag.press();
    drag.wheel({ deltaY: 50 });
    drag.view.setProps({ editable: () => false });
    drag.release();
    expect(drag.selected()).toEqual([START.y, START.y]);
  });

  it("one drag at a time: a new press ends the last", () => {
    const drag = dragging();
    atTheFloor(drag);
    drag.press();
    drag.frame(32);
    expect(scrolled()).toBe(STEP_AT_FULL_PRESSURE);
  });

  it("none once the editor is destroyed, which ends the drag in progress", () => {
    const drag = dragging();
    drag.press();
    drag.move(START.x, 400);
    drag.view.destroy();
    const reached = drag.movesReachingTheScript();
    drag.frame(16);
    drag.move(START.x, 410);
    drag.press();
    pressEscape(window);
    drag.move(START.x, 420);
    expect(reached()).toBe(2);
  });

  it("one drag after the script is replaced, which ends the drag in progress", () => {
    const drag = dragging();
    drag.press();
    drag.move(START.x, 400);
    const reached = drag.movesReachingTheScript();
    drag.editor.open([action(TEXT)]);
    drag.frame(16);
    drag.move(START.x, 410);
    expect(reached()).toBe(1);
    drag.release();
    drag.press(START.x, 200);
    drag.move(START.x, 400);
    drag.move(START.x, BELOW_THE_FLOOR);
    drag.frame(32);
    expect(scrolled()).toBe(STEP_AT_FULL_PRESSURE);
  });
});
