// @vitest-environment happy-dom

import { EditorState, TextSelection } from "prosemirror-state";
import { EditorView } from "prosemirror-view";
import { afterEach, describe, expect, it, vi } from "vitest";
import { action, heading } from "../core/fixtures/scripts.ts";
import type { Element } from "../core/model.ts";
import { stateOf } from "./editor-harness.ts";
import { painted } from "./fixtures/waits.ts";
import { pagePosition } from "./page-position.ts";
import { Projection } from "./projection.ts";
import { sceneRange, toggleSceneFocus } from "./scene-focus.ts";

const THREE_PAGES: readonly Element[] = [
  heading("|INT. LAMP ROOM - NIGHT"),
  action("The lamp turns."),
  heading("EXT. CLIFF - DAY", { pageBreakBefore: true }),
  action("Wind."),
  heading("INT. HOLD - NIGHT", { pageBreakBefore: true }),
  action("Dark."),
];

const SCENE_ACROSS_PAGES_TWO_AND_THREE: readonly Element[] = [
  heading("|INT. LAMP ROOM - NIGHT"),
  action("The lamp turns."),
  heading("EXT. CLIFF - DAY", { pageBreakBefore: true }),
  action("Wind."),
  action("Rain.", { pageBreakBefore: true }),
  heading("INT. HOLD - NIGHT"),
  action("Dark."),
];

const SCENE_PART_WAY_DOWN_PAGE_ONE: readonly Element[] = [
  heading("|INT. LAMP ROOM - NIGHT"),
  action("The lamp turns."),
  heading("EXT. CLIFF - DAY"),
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
  document.body.replaceChildren();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function startOf(state: EditorState, index: number): number {
  let pos = 0;
  for (let i = 0; i < index; i++) pos += state.doc.child(i).nodeSize;
  return pos;
}

function positioned(elements: readonly Element[], { zoom = 1, documentHeight = 4000 } = {}) {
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
  const plugin = pagePosition(
    status,
    projection,
    () => zoom,
    () => heard.push("script"),
  );
  const view: EditorView = new EditorView(mount, {
    state: initial.reconfigure({ plugins: [...initial.plugins, plugin] }),
    dispatchTransaction(tr) {
      const before = view.state;
      const { state: after, transactions } = before.applyTransaction(tr);
      for (const each of transactions) if (each.docChanged) projection.apply(each);
      const scope = sceneRange(after);
      if (scope !== sceneRange(before)) {
        projection.setScene(scope ? projection.indexAt(scope.from) : undefined);
      }
      view.updateState(after);
    },
  });
  views.push(view);
  const scrolled = vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  const button = status.querySelector("button.pg") as HTMLButtonElement;
  const form = status.querySelector(".pg.editing") as HTMLElement;
  const field = status.querySelector("input.pg-field") as HTMLInputElement;
  const caretIn = (index: number, offset = 0) =>
    view.dispatch(
      view.state.tr.setSelection(
        TextSelection.create(view.state.doc, startOf(view.state, index) + 1 + offset),
      ),
    );
  return {
    view,
    projection,
    heard,
    scrolled,
    button,
    form,
    field,
    caretIn,
    shown: () => [
      button.querySelector(".pg-long")?.textContent,
      button.querySelector(".pg-compact")?.textContent,
    ],
    pressCtrlG() {
      const event = new KeyboardEvent("keydown", {
        key: "g",
        ctrlKey: true,
        bubbles: true,
        cancelable: true,
      });
      view.dom.dispatchEvent(event);
      return event;
    },
    press(key: string) {
      const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true });
      field.dispatchEvent(event);
      return event;
    },
    go(page: string) {
      button.click();
      field.value = page;
      const event = new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true });
      field.dispatchEvent(event);
      return event;
    },
    focusScene() {
      toggleSceneFocus(view.state, view.dispatch);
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

  it("follows the caret's page within a focused scene", () => {
    const position = positioned(SCENE_ACROSS_PAGES_TWO_AND_THREE);
    position.caretIn(3);
    position.focusScene();
    expect(position.shown()).toEqual(["Page 2 of 3", "2 / 3"]);
    position.caretIn(4);
    expect(position.shown()).toEqual(["Page 3 of 3", "3 / 3"]);
  });

  it("goes back to the caret's page from the one scrolling showed when a scene is focused", async () => {
    const position = positioned(SCENE_ACROSS_PAGES_TWO_AND_THREE);
    position.caretIn(4);
    await painted();
    position.scroll(1);
    expect(position.shown()[0]).toBe("Page 1 of 3");
    position.focusScene();
    expect(position.shown()[0]).toBe("Page 3 of 3");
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
    expect(position.view.state.selection.head).toBe(startOf(position.view.state, 2) + 1);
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
    expect(position.view.state.selection.head).toBe(startOf(position.view.state, element) + 1);
    expect(position.scrolled).toHaveBeenCalledWith(0, scroll);
  });

  it("in a focused scene, goes no further than the scene's own pages, scrolled from its first", () => {
    const position = positioned(SCENE_ACROSS_PAGES_TWO_AND_THREE);
    position.caretIn(3);
    position.focusScene();
    position.go("9");
    expect(position.view.state.selection.head).toBe(startOf(position.view.state, 4) + 1);
    expect(position.scrolled).toHaveBeenLastCalledWith(0, 1086);
    position.go("1");
    expect(position.view.state.selection.head).toBe(startOf(position.view.state, 2) + 1);
    expect(position.scrolled).toHaveBeenLastCalledWith(0, 0);
  });

  it("in a focused scene that starts part way down a page, that page goes to the scene's heading", () => {
    const position = positioned(SCENE_PART_WAY_DOWN_PAGE_ONE);
    position.caretIn(3);
    position.focusScene();
    position.go("1");
    expect(position.view.state.selection.head).toBe(startOf(position.view.state, 2) + 1);
    expect(position.scrolled).toHaveBeenCalledWith(0, 5 * 16);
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
