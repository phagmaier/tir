// @vitest-environment happy-dom

import { EditorState, TextSelection } from "prosemirror-state";
import { EditorView } from "prosemirror-view";
import { afterEach, describe, expect, it, vi } from "vitest";
import { action, heading } from "../core/fixtures/scripts.ts";
import type { Element } from "../core/model.ts";
import type { Scene, Spot } from "../core/script-map.ts";
import { stateOf, textStart } from "./editor-harness.ts";
import { pressKey } from "./fixtures/keys.ts";
import { painted } from "./fixtures/waits.ts";
import { clearWindow } from "./fixtures/window.ts";
import { jumpTo } from "./jump.ts";
import { pagePosition } from "./page-position.ts";
import { Projection, rowTop, spotTop } from "./projection.ts";
import { sceneSidebar } from "./sidebar.ts";

const THREE_PAGES: readonly Element[] = [
  heading("|INT. LAMP ROOM - NIGHT"),
  action("The lamp turns."),
  heading("EXT. CLIFF - DAY", { pageBreakBefore: true }),
  action("Wind."),
  heading("INT. HOLD - NIGHT", { pageBreakBefore: true }),
  action("Dark."),
];

const SCENES: readonly Element[] = [
  action("|Before the first heading."),
  heading("INT. LAMP ROOM - NIGHT"),
  action("The lamp turns."),
  heading("", { pageBreakBefore: true }),
  action("Wind."),
  heading("INT. HOLD - NIGHT", { pageBreakBefore: true }),
  action("Dark."),
];

const VIEWPORT_HEIGHT = 800;
const EDITOR_TOP_UNSCROLLED = 50;

let views: EditorView[] = [];

afterEach(() => {
  for (const view of views) view.destroy();
  views = [];
  clearWindow();
  Reflect.deleteProperty(document.documentElement, "scrollHeight");
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function positioned(
  elements: readonly Element[],
  {
    zoom = 1,
    documentHeight = 4000,
    scenesFilteredBy,
  }: { zoom?: number; documentHeight?: number; scenesFilteredBy?: string } = {},
) {
  vi.stubGlobal("scrollY", 0);
  Object.defineProperty(document.documentElement, "clientHeight", {
    configurable: true,
    get: () => VIEWPORT_HEIGHT,
  });
  Object.defineProperty(document.documentElement, "scrollHeight", {
    configurable: true,
    get: () => documentHeight,
  });
  const status = document.createElement("div");
  const mount = document.createElement("div");
  document.body.append(mount, status);
  const initial = stateOf(elements);
  const projection = new Projection(initial.doc);
  const heard: string[] = [];
  const toasts: string[] = [];
  const jump = (spot: Spot) => jumpTo(view, projection, spot, zoom);
  const { plugin, open, openScene, followView } = pagePosition(
    status,
    projection,
    () => zoom,
    jump,
    () => heard.push("script"),
    (text) => toasts.push(text),
  );
  const sidebar = document.createElement("nav");
  document.body.append(sidebar);
  const scenesList =
    scenesFilteredBy === undefined
      ? []
      : [
          sceneSidebar(
            sidebar,
            projection,
            jump,
            () => {},
            () => {},
            () => undefined,
          ).plugin,
        ];
  const view: EditorView = new EditorView(mount, {
    state: initial.reconfigure({ plugins: [...initial.plugins, ...scenesList, plugin] }),
    dispatchTransaction(tr) {
      const { state: after, transactions } = view.state.applyTransaction(tr);
      for (const each of transactions) if (each.docChanged) projection.apply(each);
      view.updateState(after);
    },
  });
  views.push(view);
  if (scenesFilteredBy !== undefined) {
    const filter = sidebar.querySelector(".scenes-filter input") as HTMLInputElement;
    filter.value = scenesFilteredBy;
    filter.dispatchEvent(new Event("input"));
  }
  const scrolled = vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  const button = status.querySelector("button.pg") as HTMLButtonElement;
  const form = status.querySelector(".pg.editing") as HTMLElement;
  const field = status.querySelector("input.pg-field") as HTMLInputElement;
  const step = (name: string) =>
    status.querySelector(`button[aria-label="${name}"]`) as HTMLButtonElement;
  const previous = step("Previous page");
  const next = step("Next page");
  const caretIn = (index: number, offset = 0) =>
    view.dispatch(
      view.state.tr.setSelection(
        TextSelection.create(view.state.doc, textStart(view.state.doc, index) + offset),
      ),
    );
  return {
    view,
    projection,
    heard,
    toasts,
    scrolled,
    status,
    button,
    form,
    field,
    previous,
    next,
    open,
    openScene,
    followView,
    caretIn,
    scenesListed: () =>
      [...sidebar.querySelectorAll("li:not([hidden]) .no")].map((number) => number.textContent),
    unavailable: () => [previous, next].map((dom) => dom.getAttribute("aria-disabled") === "true"),
    shown: () => [
      button.querySelector(".pg-long")?.textContent,
      button.querySelector(".pg-compact")?.textContent,
    ],
    widest: () =>
      [".pg-long", ".pg-compact"].map(
        (part) => (button.querySelector(part) as HTMLElement).dataset.widest,
      ),
    pressCtrlG: () => pressKey({ key: "g", ctrlKey: true }, view.dom),
    pressCtrlShiftG: () =>
      pressKey({ key: "G", code: "KeyG", keyCode: 71, ctrlKey: true, shiftKey: true }, view.dom),
    press: (key: string) => pressKey({ key }, field),
    go(page: string) {
      button.click();
      field.value = page;
      return pressKey({ key: "Enter" }, field);
    },
    goToScene(typed: string) {
      openScene();
      field.value = typed;
      return pressKey({ key: "Enter" }, field);
    },
    scroll(y: number) {
      vi.stubGlobal("scrollY", y);
      vi.spyOn(view.dom, "getBoundingClientRect").mockReturnValue({
        top: EDITOR_TOP_UNSCROLLED - y,
      } as DOMRect);
      window.dispatchEvent(new Event("scroll"));
    },
  };
}

describe("the page position", () => {
  it("shows the caret's page as “Page N of M”, and “N / M” where the bar is narrow", () => {
    const position = positioned(THREE_PAGES);
    expect(position.shown()).toEqual(["Page 1 of 3", "1 / 3"]);
    position.caretIn(4);
    expect(position.shown()).toEqual(["Page 3 of 3", "3 / 3"]);
  });

  it("names its widest text, the last page's, for the bar to keep that room as the page changes", () => {
    const position = positioned(THREE_PAGES.slice(0, 2));
    expect(position.widest()).toEqual(["Page 1 of 1", "1 / 1"]);
    const { tr, doc } = position.view.state;
    const headingOnItsOwnPage = stateOf(THREE_PAGES).doc.child(2);
    position.view.dispatch(tr.insert(doc.content.size, headingOnItsOwnPage));
    expect(position.shown()).toEqual(["Page 1 of 2", "1 / 2"]);
    expect(position.widest()).toEqual(["Page 2 of 2", "2 / 2"]);
  });
});

describe("Go to page", () => {
  it("is offered by the page position, a button naming its key, and a numeric field", () => {
    const position = positioned(THREE_PAGES);
    expect(position.button.type).toBe("button");
    expect(position.button.title).toBe("Go to page · Ctrl+G");
    expect(position.button.getAttribute("aria-keyshortcuts")).toBe("Control+G");
    expect(position.form.hidden).toBe(true);
    expect(position.field.getAttribute("aria-label")).toBe("Go to page");
    expect(position.field.inputMode).toBe("numeric");
    expect(position.field.autocomplete).toBe("off");
    expect(position.field.spellcheck).toBe(false);
  });

  it.each([
    ["Ctrl+G", (position: ReturnType<typeof positioned>) => position.pressCtrlG()],
    ["a click", (position: ReturnType<typeof positioned>) => position.button.click()],
    [
      "the desk, for Ctrl+G on a bar's button,",
      (position: ReturnType<typeof positioned>) => position.open(),
    ],
  ])("%s turns the page number into a field holding it, selected", (_name, open) => {
    const position = positioned(THREE_PAGES);
    position.caretIn(2);
    open(position);
    expect(position.button.hidden).toBe(true);
    expect(position.form.hidden).toBe(false);
    expect(position.form.textContent).toBe("Page  of 3");
    expect(document.activeElement).toBe(position.field);
    expect(position.field.value).toBe("2");
    expect([position.field.selectionStart, position.field.selectionEnd]).toEqual([0, 1]);
    expect(position.heard).toEqual(["script"]);
  });

  it("Ctrl+G is the editor's key: it takes the key from the script", () => {
    const position = positioned(THREE_PAGES);
    expect(position.pressCtrlG().defaultPrevented).toBe(true);
  });

  it("Enter puts the caret at the start of the page typed, with focus in the script, and scrolls there", () => {
    const position = positioned(THREE_PAGES, { zoom: 2 });
    expect(position.go("2").defaultPrevented).toBe(true);
    expect(position.form.hidden).toBe(true);
    expect(position.button.hidden).toBe(false);
    expect(document.activeElement).toBe(position.view.dom);
    expect(position.view.state.selection.head).toBe(textStart(position.view.state.doc, 2));
    expect(position.scrolled).toHaveBeenCalledWith(0, 2 * 1086);
    expect(position.shown()).toEqual(["Page 2 of 3", "2 / 3"]);
  });

  it.each([
    ["past the last page goes to the last", "99", 4, 2 * 1086],
    ["before the first page goes to the first", "0", 0, 0],
    ["around spaces is read as the number", " 3 ", 4, 2 * 1086],
  ])("a number %s", (_name, typed, element, scroll) => {
    const position = positioned(THREE_PAGES);
    position.caretIn(3);
    position.go(typed);
    expect(position.view.state.selection.head).toBe(textStart(position.view.state.doc, element));
    expect(position.scrolled).toHaveBeenCalledWith(0, scroll);
  });

  it("keeps the field open, its text selected, while it holds no page number", () => {
    const position = positioned(THREE_PAGES);
    const head = position.view.state.selection.head;
    position.go("two");
    expect(position.form.hidden).toBe(false);
    expect(document.activeElement).toBe(position.field);
    expect([position.field.selectionStart, position.field.selectionEnd]).toEqual([0, 3]);
    expect(position.view.state.selection.head).toBe(head);
    expect(position.scrolled).not.toHaveBeenCalled();
  });

  it("Esc closes the field and goes back to the script where the caret was", () => {
    const position = positioned(THREE_PAGES);
    position.caretIn(3, 2);
    const head = position.view.state.selection.head;
    position.button.click();
    expect(position.press("Escape").defaultPrevented).toBe(true);
    expect(position.form.hidden).toBe(true);
    expect(position.button.hidden).toBe(false);
    expect(document.activeElement).toBe(position.view.dom);
    expect(position.view.state.selection.head).toBe(head);
    expect(position.scrolled).not.toHaveBeenCalled();
  });

  it("closes the field, leaving the page where it is, when focus goes elsewhere in the window", () => {
    const position = positioned(THREE_PAGES);
    position.button.click();
    position.field.blur();
    expect(position.form.hidden).toBe(true);
    expect(position.button.hidden).toBe(false);
    expect(position.scrolled).not.toHaveBeenCalled();
  });

  it("keeps the field when another window takes focus, as to look a page number up", () => {
    const position = positioned(THREE_PAGES);
    position.button.click();
    vi.spyOn(document, "hasFocus").mockReturnValue(false);
    position.field.blur();
    expect(position.form.hidden).toBe(false);
  });

  it("goes to a page once per Enter after a new script makes the plugin's view again", () => {
    const position = positioned(THREE_PAGES);
    const { doc, plugins } = position.view.state;
    position.view.updateState(EditorState.create({ doc, plugins }));
    position.go("2");
    expect(position.scrolled).toHaveBeenCalledTimes(1);
  });
});

describe("Go to scene", () => {
  it.each([
    ["Ctrl+Shift+G", (position: ReturnType<typeof positioned>) => position.pressCtrlShiftG()],
    [
      "the desk, for Ctrl+Shift+G on a bar's button,",
      (position: ReturnType<typeof positioned>) => position.openScene(),
    ],
  ])("%s turns the page number into a field holding the caret's scene, selected", (_name, open) => {
    const position = positioned(SCENES);
    position.caretIn(4);
    open(position);
    expect(position.button.hidden).toBe(true);
    expect(position.form.hidden).toBe(false);
    expect(position.form.textContent).toBe("Scene  of 3");
    expect(position.field.getAttribute("aria-label")).toBe("Go to scene");
    expect(document.activeElement).toBe(position.field);
    expect(position.field.value).toBe("2");
    expect([position.field.selectionStart, position.field.selectionEnd]).toEqual([0, 1]);
    expect(position.heard).toEqual(["script"]);
  });

  it("Ctrl+Shift+G is the editor's key: it takes the key from the script, with Caps Lock on too", () => {
    const position = positioned(SCENES);
    expect(position.pressCtrlShiftG().defaultPrevented).toBe(true);
    position.press("Escape");
    const withCapsLock = { key: "g", code: "KeyG", keyCode: 71, ctrlKey: true, shiftKey: true };
    expect(pressKey(withCapsLock, position.view.dom).defaultPrevented).toBe(true);
    expect(position.field.getAttribute("aria-label")).toBe("Go to scene");
  });

  it("leaves the field empty with the caret before the first heading", () => {
    const position = positioned(SCENES);
    position.openScene();
    expect(position.field.value).toBe("");
  });

  it.each([
    ["the first", "1", 1],
    ["a blank", "2", 3],
    ["the last", "3", 5],
    ["the last, around spaces,", " 3 ", 5],
  ])("Enter goes to the start of %s heading, as its Scenes row does", (_name, typed, element) => {
    const position = positioned(SCENES, { zoom: 2 });
    const scene = position.projection.map.scenes[Number(typed) - 1] as Scene;
    expect(position.goToScene(typed).defaultPrevented).toBe(true);
    expect(position.form.hidden).toBe(true);
    expect(position.button.hidden).toBe(false);
    expect(document.activeElement).toBe(position.view.dom);
    expect(position.view.state.selection.head).toBe(textStart(position.view.state.doc, element));
    expect(position.scrolled).toHaveBeenCalledWith(0, 2 * (spotTop(scene) - rowTop(0)));
    expect(position.shown()[0]).toBe(`Page ${scene.page} of 3`);
    expect(position.toasts).toEqual([]);
  });

  it.each([
    ["the first", "1", 1],
    ["a blank", "2", 3],
    ["the last", "3", 5],
  ])(
    "numbers %s heading as the full script does while the Scenes list is filtered",
    (_name, typed, element) => {
      const position = positioned(SCENES, { scenesFilteredBy: "hold" });
      expect(position.scenesListed()).toEqual(["3"]);
      position.goToScene(typed);
      expect(position.view.state.selection.head).toBe(textStart(position.view.state.doc, element));
    },
  );

  it.each([
    ["zero", "0"],
    ["a number past the last scene", "4"],
    ["a word", "two"],
    ["nothing", ""],
  ])(
    "keeps the field open on %s, its text selected, and says how many scenes there are",
    (_name, typed) => {
      const position = positioned(SCENES);
      position.caretIn(2, 3);
      const head = position.view.state.selection.head;
      position.goToScene(typed);
      expect(position.form.hidden).toBe(false);
      expect(document.activeElement).toBe(position.field);
      expect([position.field.selectionStart, position.field.selectionEnd]).toEqual([
        0,
        typed.length,
      ]);
      expect(position.toasts).toEqual(["This draft has 3 scenes"]);
      expect(position.view.state.selection.head).toBe(head);
      expect(position.scrolled).not.toHaveBeenCalled();
    },
  );

  it("counts a single scene as one", () => {
    const position = positioned(SCENES.slice(0, 3));
    position.goToScene("2");
    expect(position.toasts).toEqual(["This draft has 1 scene"]);
  });

  it.each([
    ["Ctrl+Shift+G", (position: ReturnType<typeof positioned>) => position.pressCtrlShiftG()],
    ["the desk", (position: ReturnType<typeof positioned>) => position.openScene()],
  ])("in a script without headings, %s says so and opens nothing", (_name, open) => {
    const position = positioned([action("Before the |first heading."), action("Still none.")]);
    const head = position.view.state.selection.head;
    open(position);
    expect(position.toasts).toEqual(["No scenes in this draft"]);
    expect(position.form.hidden).toBe(true);
    expect(position.button.hidden).toBe(false);
    expect(position.heard).toEqual([]);
    expect(position.view.state.selection.head).toBe(head);
    expect(position.scrolled).not.toHaveBeenCalled();
  });

  it("goes to a scene typed after one the draft lacks", () => {
    const position = positioned(SCENES);
    position.goToScene("9");
    position.field.value = "3";
    pressKey({ key: "Enter" }, position.field);
    expect(position.form.hidden).toBe(true);
    expect(position.view.state.selection.head).toBe(textStart(position.view.state.doc, 5));
  });

  it("closes the field, leaving the caret, when focus goes elsewhere in the window", () => {
    const position = positioned(SCENES);
    const head = position.view.state.selection.head;
    position.openScene();
    position.field.blur();
    expect(position.form.hidden).toBe(true);
    expect(position.button.hidden).toBe(false);
    expect(position.view.state.selection.head).toBe(head);
    expect(position.scrolled).not.toHaveBeenCalled();
  });

  it("counts a scene added while the field is open", () => {
    const position = positioned(SCENES);
    position.openScene();
    const { tr, doc } = position.view.state;
    position.view.dispatch(tr.insert(doc.content.size, stateOf(SCENES).doc.child(1)));
    expect(position.form.textContent).toBe("Scene  of 4");
  });

  it("undoes a typed number without jumping or carrying redo into the next question", () => {
    const position = positioned(SCENES);
    position.caretIn(4, 2);
    const before = position.view.state.selection;
    position.openScene();
    const { field } = position;
    const selected = field.value;
    field.dispatchEvent(new InputEvent("beforeinput", { inputType: "insertText" }));
    field.value = "99";
    field.dispatchEvent(new InputEvent("input", { inputType: "insertText" }));
    vi.spyOn(field, "scrollWidth", "get").mockReturnValue(field.clientWidth + 1);
    pressKey({ key: "z", ctrlKey: true });
    expect([field.value, field.selectionStart, field.selectionEnd]).toEqual([selected, 0, 1]);
    expect(position.form.hidden).toBe(false);
    position.press("Escape");
    position.open();
    pressKey({ key: "y", ctrlKey: true });
    expect(field.value).toBe("2");
    expect(position.view.state.selection.eq(before)).toBe(true);
  });

  it("Esc leaves the caret, and Go to page then asks for a page again", () => {
    const position = positioned(SCENES);
    position.caretIn(4, 2);
    const head = position.view.state.selection.head;
    position.openScene();
    expect(position.press("Escape").defaultPrevented).toBe(true);
    expect(position.form.hidden).toBe(true);
    expect(document.activeElement).toBe(position.view.dom);
    expect(position.view.state.selection.head).toBe(head);
    position.pressCtrlG();
    expect(position.form.textContent).toBe("Page  of 3");
    expect(position.field.getAttribute("aria-label")).toBe("Go to page");
    expect(position.field.value).toBe("2");
  });
});

describe("the previous and next page arrows", () => {
  it("stand either side of the page position, named in tooltips and to assistive technology", () => {
    const position = positioned(THREE_PAGES);
    const shown = [...position.status.children].filter((dom) => !(dom as HTMLElement).hidden);
    expect(shown).toEqual([position.previous, position.button, position.next]);
    expect([position.previous, position.next].map((dom) => dom.title)).toEqual([
      "Previous page",
      "Next page",
    ]);
  });

  it("go to the start of the page before and after the one shown, as Go to page does", () => {
    const position = positioned(THREE_PAGES, { zoom: 2 });
    const head = () => position.view.state.selection.head;
    const { doc } = position.view.state;
    position.next.click();
    expect(head()).toBe(textStart(doc, 2));
    expect(position.scrolled).toHaveBeenLastCalledWith(0, 2 * 1086);
    expect(position.shown()[0]).toBe("Page 2 of 3");
    expect(document.activeElement).toBe(position.view.dom);
    position.next.click();
    expect(head()).toBe(textStart(doc, 4));
    position.previous.click();
    expect(head()).toBe(textStart(doc, 2));
    expect(position.shown()[0]).toBe("Page 2 of 3");
    expect(position.heard).toEqual(["script", "script", "script"]);
  });

  it("start from the page scrolled to, not the caret's", () => {
    const position = positioned(THREE_PAGES);
    position.scroll(1500);
    expect(position.shown()[0]).toBe("Page 2 of 3");
    position.next.click();
    expect(position.shown()[0]).toBe("Page 3 of 3");
  });

  it("are unavailable at the first and last page, where they do nothing", () => {
    const position = positioned(THREE_PAGES);
    expect(position.unavailable()).toEqual([true, false]);
    position.previous.click();
    expect(position.scrolled).not.toHaveBeenCalled();
    expect(position.heard).toEqual([]);
    position.caretIn(2);
    expect(position.unavailable()).toEqual([false, false]);
    position.caretIn(5, 1);
    expect(position.unavailable()).toEqual([false, true]);
    const { head } = position.view.state.selection;
    position.next.click();
    expect(position.scrolled).not.toHaveBeenCalled();
    expect(position.view.state.selection.head).toBe(head);
  });

  it("are both unavailable on a single page, and Next comes back as the script grows past it", () => {
    const position = positioned(THREE_PAGES.slice(0, 2));
    expect(position.unavailable()).toEqual([true, true]);
    const { tr, doc } = position.view.state;
    const headingOnItsOwnPage = stateOf(THREE_PAGES).doc.child(2);
    position.view.dispatch(tr.insert(doc.content.size, headingOnItsOwnPage));
    expect(position.shown()[0]).toBe("Page 1 of 2");
    expect(position.unavailable()).toEqual([true, false]);
  });

  it("keep typing focus in the script when pressed with the pointer", () => {
    const position = positioned(THREE_PAGES);
    for (const arrow of [position.previous, position.next]) {
      const press = new MouseEvent("mousedown", { bubbles: true, cancelable: true });
      arrow.dispatchEvent(press);
      expect(press.defaultPrevented).toBe(true);
    }
  });

  it("close the page field", () => {
    const position = positioned(THREE_PAGES);
    position.button.click();
    position.next.click();
    expect(position.form.hidden).toBe(true);
    expect(position.button.hidden).toBe(false);
    expect(document.activeElement).toBe(position.view.dom);
  });

  it("show the page gone to where the caret was already there and the window can't scroll further", async () => {
    const position = positioned(THREE_PAGES);
    position.caretIn(2);
    await painted();
    position.scroll(4000 - VIEWPORT_HEIGHT);
    expect(position.shown()[0]).toBe("Page 3 of 3");
    position.previous.click();
    position.scroll(4000 - VIEWPORT_HEIGHT - 1);
    expect(position.shown()[0]).toBe("Page 2 of 3");
    position.previous.click();
    expect(position.shown()[0]).toBe("Page 1 of 3");
  });
});

describe("the page position while scrolling", () => {
  it("shows the page at a line 40% of the way down the window, or half a sheet down when that is nearer", () => {
    const position = positioned(THREE_PAGES, { zoom: 2, documentHeight: 10_000 });
    const sheetAt40Percent = (y: number) => {
      position.scroll(y);
      return position.shown()[0];
    };
    expect(sheetAt40Percent(1901)).toBe("Page 1 of 3");
    expect(sheetAt40Percent(1902)).toBe("Page 2 of 3");
    Object.defineProperty(document.documentElement, "clientHeight", {
      configurable: true,
      get: () => 4 * VIEWPORT_HEIGHT,
    });
    expect(sheetAt40Percent(1135)).toBe("Page 1 of 3");
    expect(sheetAt40Percent(1136)).toBe("Page 2 of 3");
  });

  it("shows the first page at the top and the last at the bottom", () => {
    const position = positioned(THREE_PAGES);
    position.scroll(4000 - VIEWPORT_HEIGHT);
    expect(position.shown()[0]).toBe("Page 3 of 3");
    position.scroll(0);
    expect(position.shown()[0]).toBe("Page 1 of 3");
  });

  it("counts a scroll within a pixel of the bottom, as a fractional scroll leaves it, as the bottom", () => {
    const position = positioned(THREE_PAGES);
    Object.defineProperty(document.documentElement, "clientHeight", {
      configurable: true,
      get: () => 4 * VIEWPORT_HEIGHT,
    });
    position.scroll(4000 - 4 * VIEWPORT_HEIGHT - 0.5);
    expect(position.shown()[0]).toBe("Page 3 of 3");
  });

  it("shows no page past the last where the window shows space below the last sheet", () => {
    const position = positioned(THREE_PAGES, { documentHeight: 10_000 });
    position.scroll(5000);
    expect(position.shown()[0]).toBe("Page 3 of 3");
  });

  it("keeps the page when the window scrolls only across", async () => {
    const position = positioned(THREE_PAGES);
    position.caretIn(4);
    await painted();
    position.scroll(0);
    expect(position.shown()[0]).toBe("Page 3 of 3");
  });

  it("keeps the page scrolling showed through an update that moves neither the script nor the caret", () => {
    const position = positioned(THREE_PAGES);
    position.scroll(1500);
    expect(position.shown()[0]).toBe("Page 2 of 3");
    position.view.dispatch(position.view.state.tr.setMeta("decorations only", true));
    expect(position.shown()[0]).toBe("Page 2 of 3");
  });

  it("follows a view put back after the caret moved in its frame, until the caret moves again", () => {
    const position = positioned(THREE_PAGES);
    position.caretIn(4);
    position.scroll(1500);
    expect(position.shown()[0]).toBe("Page 3 of 3");
    position.followView();
    expect(position.shown()[0]).toBe("Page 2 of 3");
    window.dispatchEvent(new Event("scroll"));
    expect(position.shown()[0]).toBe("Page 2 of 3");
    position.caretIn(5);
    expect(position.shown()[0]).toBe("Page 3 of 3");
  });

  it("lets an edit or a jump win over the scroll it makes in its own frame", async () => {
    const position = positioned(THREE_PAGES);
    position.caretIn(4);
    position.scroll(1500);
    expect(position.shown()[0]).toBe("Page 3 of 3");
    await painted();
    position.scroll(1600);
    expect(position.shown()[0]).toBe("Page 2 of 3");
  });
});
