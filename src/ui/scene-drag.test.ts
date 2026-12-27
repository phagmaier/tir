// @vitest-environment happy-dom

import { redo, undo } from "prosemirror-history";
import { TextSelection } from "prosemirror-state";
import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { action, cue, dialogue, heading, transition } from "../core/fixtures/scripts.ts";
import type { Element } from "../core/model.ts";
import { Dialog } from "./dialog.ts";
import { textStart } from "./editor-harness.ts";
import { fromDocument } from "./editor-model.ts";
import { releaseEscape, takeEscape } from "./escape.ts";
import { pressEscape, pressKey } from "./fixtures/keys.ts";
import { inMountedEditors, laidOutEditor } from "./fixtures/mounted-editor.ts";
import { flush, painted } from "./fixtures/waits.ts";
import { HOVER_MS } from "./scene-preview.ts";
import { sceneSidebar } from "./sidebar.ts";

const PREAMBLE = action("Before any scene.");
const CABIN = [heading("INT. CABIN"), action("Once.")];
const PIER = [heading("EXT. PIER", { pageBreakBefore: true }), cue("ANA"), dialogue("Now.")];
const CABIN_AGAIN = [heading("INT. CABIN"), action("Again.")];
const BLANK = [heading(""), action("Nowhere.")];
const SHORE = [heading("EXT. SHORE"), action("Over."), transition("FADE OUT.")];
const SCRIPT = [PREAMBLE, ...CABIN, ...PIER, ...CABIN_AGAIN, ...BLANK, ...SHORE];
const SCENES = 5;
const END = SCENES + 1;

const ROW_PX = 40;
const LIST = { left: 0, right: 280, top: 100 };
const ROOM_FOR_EVERY_ROW = 240;
const X = 100;
const POINTER = 7;
const RIGHT_ONLY = 2;
const PRIMARY_AND_RIGHT = 3;

inMountedEditors();
afterEach(() => {
  for (const left of document.querySelectorAll<HTMLDialogElement>("dialog[open]")) left.close();
  document.body.replaceChildren();
  vi.useRealTimers();
});

function pane(elements: readonly Element[] = SCRIPT, listPx = ROOM_FOR_EVERY_ROW) {
  let resized = () => {};
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(callback: () => void) {
        resized = callback;
      }
      observe() {}
    },
  );
  const sidebar = document.createElement("nav");
  const m = laidOutEditor(elements, {
    plugins: ({ projection, jump, inView }) => [
      sceneSidebar(
        sidebar,
        projection,
        jump,
        () => {},
        () => {},
        inView,
      ).plugin,
    ],
  });
  document.body.append(sidebar);
  const { view } = m;
  const list = sidebar.querySelector("ol") as HTMLOListElement;
  const items = () => [...list.children] as HTMLElement[];
  const box = (top: number, height: number) => new DOMRect(LIST.left, top, LIST.right, height);
  list.getBoundingClientRect = () => box(LIST.top, listPx);
  const fixed = (value: number) => ({ value, configurable: true });
  Object.defineProperty(list, "clientHeight", fixed(listPx));
  Object.defineProperty(list, "clientWidth", fixed(LIST.right));
  list.scrollBy = ((_across: number, down: number) => {
    const furthest = items().length * ROW_PX - listPx;
    list.scrollTop = Math.max(0, Math.min(furthest, list.scrollTop + down));
  }) as typeof list.scrollBy;
  vi.spyOn(HTMLLIElement.prototype, "getBoundingClientRect").mockImplementation(function (
    this: HTMLLIElement,
  ) {
    return box(LIST.top - list.scrollTop + items().indexOf(this) * ROW_PX, ROW_PX);
  });
  vi.spyOn(HTMLElement.prototype, "offsetTop", "get").mockImplementation(function (
    this: HTMLElement,
  ) {
    return Math.max(0, items().indexOf(this)) * ROW_PX;
  });
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(ROW_PX);
  const row = (number: number) => items()[number - 1]?.firstElementChild as HTMLButtonElement;
  const middleOf = (number: number) => LIST.top - list.scrollTop + (number - 0.5) * ROW_PX;
  const edgeAbove = (number: number) => middleOf(number) - ROW_PX / 2 + 2;
  const fire = (type: string, x: number, y: number, more: PointerEventInit = {}) => {
    const at = items()[Math.floor((y - LIST.top + list.scrollTop) / ROW_PX)];
    const target = at?.firstElementChild ?? document.body;
    const init = { pointerId: POINTER, clientX: x, clientY: y, screenX: x, screenY: y };
    const event = new PointerEvent(type, { ...init, bubbles: true, cancelable: true, ...more });
    target.dispatchEvent(event);
    return target;
  };
  let y = 0;
  const pointer = {
    down(number: number) {
      y = middleOf(number);
      fire("pointerdown", X, y, { button: 0, buttons: 1 });
    },
    to(next: number, x = X, buttons = 1) {
      y = next;
      fire("pointermove", x, y, { button: -1, buttons });
    },
    up(x = X) {
      fire("pointerup", x, y, { button: 0, buttons: 0 }).dispatchEvent(
        new MouseEvent("click", { bubbles: true, cancelable: true }),
      );
    },
    fire: (type: string, more?: PointerEventInit) => fire(type, X, y, more),
    click: () => fire("click", X, y),
    rightPress(buttons: number) {
      const menu = new MouseEvent("contextmenu", { bubbles: true, cancelable: true, button: 2 });
      fire("pointermove", X, y, { button: 2, buttons }).dispatchEvent(menu);
      return menu;
    },
  };
  const line = () => {
    const at = items().findIndex((item) => item.matches(".lands-before, .lands-after"));
    if (at < 0) return null;
    return items()[at]?.classList.contains("lands-after") ? END : at + 1;
  };
  const caretInto = (element: number, offset: number) => {
    const { doc, tr } = view.state;
    view.dispatch(tr.setSelection(TextSelection.create(doc, textStart(doc, element) + offset)));
  };
  return {
    ...m,
    sidebar,
    list,
    pointer,
    line,
    edgeAbove,
    middleOf,
    caretInto,
    row,
    resized: () => resized(),
    dragging: () => list.classList.contains("dragging"),
    pickedUp: () => items().findIndex((item) => item.matches(".picked-up")) + 1,
    elements: () => fromDocument(view.state.doc),
    pickUp(source: number, before: number) {
      pointer.down(source);
      pointer.to(before === END ? middleOf(SCENES) + 10 : edgeAbove(before));
    },
    filter(text: string) {
      const field = sidebar.querySelector(".scenes-filter input") as HTMLInputElement;
      field.value = text;
      field.dispatchEvent(new InputEvent("input", { bubbles: true }));
    },
    moveByDialog(source: number, before: number) {
      row(source).dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
      const dialog = document.querySelector(".move-scene[open]") as HTMLDialogElement;
      const choices = [...dialog.querySelectorAll("input")];
      choices[before > source ? before - 2 : before - 1]?.click();
      (dialog.querySelector(".primary") as HTMLButtonElement).click();
    },
  };
}

function openDialog(): void {
  const dialog = new Dialog("dialog", "asked");
  document.body.append(dialog.element);
  dialog.inform({ title: "Asked", content: [] });
  onTestFinished(() => dialog.close());
}

type Pane = ReturnType<typeof pane>;

const shown = (p: Pane) => [p.dragging(), p.pickedUp(), p.line()];
const NOTHING_SHOWN = [false, 0, null];

describe("dragging a scene in the list (brief, Moving scenes)", () => {
  it.each([
    ["down", 1, 4, [PREAMBLE, ...PIER, ...CABIN_AGAIN, ...CABIN, ...BLANK, ...SHORE]],
    ["up", 4, 2, [PREAMBLE, ...CABIN, ...BLANK, ...PIER, ...CABIN_AGAIN, ...SHORE]],
    ["to the start", 3, 1, [PREAMBLE, ...CABIN_AGAIN, ...CABIN, ...PIER, ...BLANK, ...SHORE]],
    ["to the end", 2, END, [PREAMBLE, ...CABIN, ...CABIN_AGAIN, ...BLANK, ...SHORE, ...PIER]],
    ["with the closing transition", 5, 1, [PREAMBLE, ...SHORE, ...SCRIPT.slice(1, -3)]],
  ] as const)("moves a scene %s as Move does, in one undo step", async (_, source, before, to) => {
    const p = pane();
    const { view } = p;
    p.caretInto(2, 3);
    const start = view.state.toJSON();
    p.moveByDialog(source, before);
    const moved = view.state.toJSON();
    expect(p.elements()).toEqual(to);
    undo(view.state, view.dispatch);
    expect(view.state.toJSON()).toEqual(start);
    await painted();

    p.pickUp(source, before);
    expect(shown(p)).toEqual([true, source, before]);
    expect(view.state.toJSON()).toEqual(start);
    p.pointer.up();
    expect(view.state.toJSON()).toEqual(moved);
    expect(view.hasFocus()).toBe(true);
    expect(shown(p)).toEqual(NOTHING_SHOWN);

    undo(view.state, view.dispatch);
    expect(view.state.toJSON()).toEqual(start);
    expect(undo(view.state)).toBe(false);
    redo(view.state, view.dispatch);
    expect(p.elements()).toEqual(to);
  });

  it("takes a press that moves less than 5 px for a click, and one that moves 5 px for a drag", async () => {
    const p = pane();
    const caret = () => p.view.state.selection.from;
    p.pointer.down(3);
    p.pointer.to(p.middleOf(3) + 4, X + 2);
    expect(p.dragging()).toBe(false);
    p.pointer.up();
    const thirdScene = textStart(p.view.state.doc, 6);
    expect(caret()).toBe(thirdScene);
    p.pointer.down(1);
    p.pointer.to(p.middleOf(1) + 4, X + 3);
    expect(p.dragging()).toBe(true);
    p.pointer.up();
    expect(caret()).toBe(thirdScene);
    await flush();
    p.pointer.down(1);
    p.pointer.up();
    expect(caret()).toBe(textStart(p.view.state.doc, 1));
    expect(p.elements()).toEqual(SCRIPT);
  });

  it("shows no line and moves nothing in the scene's own place or outside the list", () => {
    const p = pane();
    const before = p.view.state;
    for (const [y, x] of [
      [p.middleOf(2) + 6, X],
      [p.edgeAbove(3), X],
      [p.middleOf(1) + 6, X],
      [LIST.top - 1, X],
      [LIST.top + ROOM_FOR_EVERY_ROW, X],
      [p.edgeAbove(1), LIST.right],
    ] as const) {
      p.pickUp(2, 1);
      expect(p.line()).toBe(1);
      p.pointer.to(y, x);
      expect(shown(p)).toEqual([true, 2, null]);
      p.pointer.up(x);
      expect(p.view.state).toBe(before);
    }
  });

  it.each<[string, (p: Pane) => void]>([
    ["Escape", () => pressEscape()],
    ["a cancelled pointer", (p) => p.pointer.fire("pointercancel")],
    ["lost pointer capture", (p) => p.pointer.fire("lostpointercapture")],
    ["a release that never arrived", (p) => p.pointer.to(p.edgeAbove(1), X, 0)],
    ["the window losing focus", () => dispatchEvent(new Event("blur"))],
    ["a resized or hidden list", (p) => p.resized()],
  ])("ends on %s with everything as it was, whatever the button does next", async (_, end) => {
    const p = pane(SCRIPT, 2 * ROW_PX);
    p.list.scrollTop = 10;
    const before = p.view.state;
    p.pickUp(2, 1);
    p.list.scrollTop = 30;
    end(p);
    expect(shown(p)).toEqual(NOTHING_SHOWN);
    expect(p.list.scrollTop).toBe(10);
    p.pointer.to(p.edgeAbove(1));
    expect(shown(p)).toEqual(NOTHING_SHOWN);
    p.pointer.up();
    expect(p.view.state.doc).toBe(before.doc);
  });

  it("does not jump when released on its own row after Escape, and takes Escape before anything else", () => {
    const p = pane();
    const before = p.view.state;
    const dismissed = vi.fn(() => true);
    takeEscape(dismissed);
    p.pickUp(2, 4);
    expect(pressEscape().defaultPrevented).toBe(true);
    expect(dismissed).not.toHaveBeenCalled();
    p.pointer.to(p.middleOf(2));
    p.pointer.up();
    expect(p.view.state).toBe(before);
    pressEscape();
    expect(dismissed).toHaveBeenCalledOnce();
    releaseEscape(dismissed);
  });

  it.each([
    ["with the primary button still held", PRIMARY_AND_RIGHT],
    ["reported as if it alone were held", RIGHT_ONLY],
  ])("ends on a right press %s, opening no menu and swallowing the release", (_, buttons) => {
    const p = pane();
    const before = p.view.state;
    p.pickUp(3, 1);
    expect(p.pointer.rightPress(buttons).defaultPrevented).toBe(true);
    expect(shown(p)).toEqual(NOTHING_SHOWN);
    expect(document.querySelector(".move-scene")).toBeNull();
    p.pointer.to(p.middleOf(3));
    p.pointer.up();
    expect(p.view.state).toBe(before);
  });

  it("swallows a primary release that comes while the right button is still held", () => {
    const p = pane();
    const before = p.view.state;
    p.pickUp(3, 1);
    p.pointer.to(p.middleOf(3));
    p.pointer.rightPress(PRIMARY_AND_RIGHT);
    p.pointer.fire("pointermove", { button: 0, buttons: RIGHT_ONLY });
    p.pointer.click();
    expect(p.view.state).toBe(before);
  });

  it("opens no menu from Shift+F10 on a focused row mid-drag", () => {
    const p = pane();
    p.row(2).focus();
    p.pickUp(3, 1);
    const key = pressKey({ key: "F10", shiftKey: true });
    expect([key.defaultPrevented, document.querySelector(".move-scene")]).toEqual([true, null]);
    expect(shown(p)).toEqual([true, 3, 1]);
    p.pointer.up();
  });

  it("lets the next click through when a drag's release brings none", async () => {
    const p = pane();
    p.pickUp(3, 1);
    expect(shown(p)).toEqual([true, 3, 1]);
    p.pointer.to(p.middleOf(3));
    p.pointer.fire("pointerup", { button: 0, buttons: 0 });
    await flush();
    p.pointer.down(2);
    p.pointer.up();
    expect(p.view.state.selection.from).toBe(textStart(p.view.state.doc, 3));
  });

  it("ignores another pointer's moves and release", () => {
    const p = pane();
    const other = { pointerId: POINTER + 1 };
    p.pickUp(1, 3);
    p.pointer.fire("pointermove", { ...other, clientY: p.edgeAbove(5), button: -1, buttons: 1 });
    expect(shown(p)).toEqual([true, 1, 3]);
    p.pointer.fire("pointermove", { ...other, button: -1, buttons: 0 });
    p.pointer.fire("pointerup", { ...other, button: 0, buttons: 0 });
    expect(shown(p)).toEqual([true, 1, 3]);
    expect(p.elements()).toEqual(SCRIPT);
    p.pointer.up();
    expect(p.elements()).toEqual([PREAMBLE, ...PIER, ...CABIN, ...SCRIPT.slice(6)]);
  });

  it("keeps a filter's first matches in view when it ends a drag", async () => {
    const p = pane(SCRIPT, 3 * ROW_PX);
    p.list.scrollTop = 2 * ROW_PX;
    p.pickUp(5, 4);
    expect(shown(p)).toEqual([true, 5, 4]);
    p.filter("cabin");
    expect(shown(p)).toEqual(NOTHING_SHOWN);
    await painted();
    expect(p.list.scrollTop).toBe(0);
  });

  it("ends when the caret goes to another scene, and leaves the list following it", async () => {
    const p = pane(SCRIPT, 3 * ROW_PX);
    p.list.scrollTop = 2 * ROW_PX;
    p.pickUp(5, 4);
    expect(shown(p)).toEqual([true, 5, 4]);
    p.caretInto(1, 2);
    expect(shown(p)).toEqual(NOTHING_SHOWN);
    await painted();
    expect(p.list.scrollTop).toBe(0);
  });

  const otherDraft = [heading("EXT. SEA"), heading("INT. SHIP"), heading("INT. HOLD")];
  const changes: [string, (p: Pane) => void][] = [
    ["an edit", (p) => p.view.dispatch(p.view.state.tr.insertText("Q", 1))],
    [
      "an edit undone",
      (p) => {
        p.view.dispatch(p.view.state.tr.insertText("Q", 1));
        undo(p.view.state, p.view.dispatch);
      },
    ],
    ["another draft", (p) => p.editor.open(otherDraft)],
    ["the same draft loaded again", (p) => p.editor.open(SCRIPT)],
    ["Reading mode", (p) => p.editor.startReading(() => {})],
    ["Tir holding the script", (p) => p.editor.setWritable(false)],
    ["a covered script", (p) => p.script.setAttribute("inert", "")],
    ["Projects hiding the pane", (p) => p.list.style.setProperty("visibility", "hidden")],
    ["Focus mode hiding the pane", (p) => p.list.style.setProperty("pointer-events", "none")],
    ["a filter", (p) => p.filter("cabin")],
    ["a dialog", () => openDialog()],
  ];

  it.each(changes)("moves nothing when dropped straight after %s", (_, change) => {
    const p = pane();
    p.pickUp(1, 3);
    expect(p.line()).toBe(3);
    change(p);
    const { doc } = p.view.state;
    p.pointer.up();
    expect(p.view.state.doc).toBe(doc);
    expect(shown(p)).toEqual(NOTHING_SHOWN);
  });

  it.each(changes)(
    "ends in the next frame after %s, though the pointer rests",
    async (_, change) => {
      const p = pane();
      p.pickUp(1, 3);
      change(p);
      await painted();
      expect(shown(p)).toEqual(NOTHING_SHOWN);
    },
  );

  it.each(changes)("starts no drag when %s comes between the press and 5 px", (_, change) => {
    const p = pane();
    p.pointer.down(1);
    change(p);
    const { doc } = p.view.state;
    p.pointer.to(p.edgeAbove(3));
    expect(shown(p)).toEqual(NOTHING_SHOWN);
    p.pointer.up();
    expect(p.view.state.doc).toBe(doc);
  });

  it.each(changes.slice(4))("starts no drag during %s", async (_, change) => {
    const p = pane();
    change(p);
    await painted();
    const { doc } = p.view.state;
    p.pickUp(1, 3);
    expect(shown(p)).toEqual(NOTHING_SHOWN);
    p.pointer.up();
    expect(p.view.state.doc).toBe(doc);
  });

  it("starts no drag for a lone scene, another button, a touch or a list an edit has overtaken", () => {
    const lone = pane([...CABIN]);
    lone.pickUp(1, 1);
    lone.pointer.to(lone.middleOf(1) + 60);
    expect(shown(lone)).toEqual(NOTHING_SHOWN);
    lone.pointer.up();
    lone.editor.open(SCRIPT);
    for (const other of [
      { button: 2, buttons: 2 },
      { button: 0, buttons: 1, pointerType: "touch" },
    ]) {
      lone.pointer.fire("pointerdown", other);
      lone.pointer.to(lone.edgeAbove(4));
      expect(shown(lone)).toEqual(NOTHING_SHOWN);
      lone.pointer.fire("pointerup");
      lone.pointer.to(lone.middleOf(1), X, 0);
    }
    lone.view.dispatch(lone.view.state.tr.insertText("Q", textStart(lone.view.state.doc, 1)));
    lone.pickUp(1, 3);
    expect(shown(lone)).toEqual(NOTHING_SHOWN);
  });

  it("scrolls near the list's end to a scene out of view, moving the line with it", async () => {
    const p = pane(SCRIPT, 3 * ROW_PX);
    p.pointer.down(1);
    p.pointer.to(LIST.top + 3 * ROW_PX - 2);
    await vi.waitFor(() => expect(p.list.scrollTop).toBe(2 * ROW_PX));
    await vi.waitFor(() => expect(p.line()).toBe(END));
    expect(p.elements()).toEqual(SCRIPT);
    p.pointer.up();
    expect(p.elements()).toEqual([PREAMBLE, ...SCRIPT.slice(3), ...CABIN]);
  });

  it("scrolls nothing while the pointer is beside the pane", async () => {
    const p = pane(SCRIPT, 3 * ROW_PX);
    p.pointer.down(1);
    p.pointer.to(LIST.top + 3 * ROW_PX - 2, LIST.right + 1);
    await painted();
    await painted();
    expect([p.dragging(), p.list.scrollTop]).toEqual([true, 0]);
    p.pointer.up(LIST.right + 1);
  });

  it("keeps the preview hidden through a drag and until the pointer moves after it", () => {
    vi.useFakeTimers();
    const p = pane();
    const preview = () => document.querySelector(".scene-preview");
    p.pickUp(1, 3);
    p.pointer.to(p.edgeAbove(4));
    vi.advanceTimersByTime(HOVER_MS * 2);
    expect([p.dragging(), preview()]).toEqual([true, null]);
    pressEscape();
    p.pointer.to(p.middleOf(4));
    p.pointer.up();
    vi.advanceTimersByTime(HOVER_MS * 2);
    expect(preview()).toBeNull();
    p.pointer.to(p.middleOf(4) + 1, X, 0);
    vi.advanceTimersByTime(HOVER_MS);
    expect(preview()?.textContent).toContain("Scene 4");
  });
});
