// @vitest-environment happy-dom

import { EditorState } from "prosemirror-state";
import { EditorView } from "prosemirror-view";
import { afterEach, describe, expect, it, vi } from "vitest";
import { action, cue, dialogue } from "../core/fixtures/scripts.ts";
import { popupOf } from "./autocomplete.ts";
import { run, stateOf, type } from "./editor-harness.ts";
import { findStatus } from "./find.ts";
import { findBar } from "./find-bar.ts";
import { pressEscape, recordEscapesPassedOn } from "./fixtures/keys.ts";
import { openSpellingMenu, spellingMenu } from "./spelling.ts";
import { elementToolbar } from "./toolbar.ts";

const SCRIPT = [action("|Rain on the harbour. More rain."), cue("MARA"), dialogue("Rain.")];

interface Finding {
  readonly view: EditorView;
  readonly topbar: HTMLElement;
  readonly bar: HTMLElement;
  readonly query: HTMLInputElement;
  readonly outside: HTMLButtonElement;
  readonly escapesPassedOn: KeyboardEvent[];
}

let views: EditorView[] = [];

function finding(state: EditorState = stateOf(SCRIPT)): Finding {
  const topbar = document.createElement("header");
  const elements = document.createElement("div");
  topbar.append(elements);
  const mount = document.createElement("div");
  const outside = document.createElement("button");
  document.body.append(topbar, mount, outside);
  const found = findBar(topbar, () => {});
  const toolbar = elementToolbar(elements, () => {});
  const view = new EditorView(mount, {
    state: state.reconfigure({ plugins: [...state.plugins, toolbar, found.plugin] }),
  });
  views.push(view);
  const escapesPassedOn = recordEscapesPassedOn();
  found.open();
  const query = document.activeElement as HTMLInputElement;
  query.value = "rain";
  query.dispatchEvent(new Event("input"));
  found.flushQuery();
  return {
    view,
    topbar,
    bar: topbar.querySelector(".find-bar") as HTMLElement,
    query,
    outside,
    escapesPassedOn,
  };
}

afterEach(() => {
  for (const view of views) view.destroy();
  views = [];
  document.body.replaceChildren();
  document.body.removeAttribute("class");
  for (const side of ["clientWidth", "clientHeight"]) {
    Reflect.deleteProperty(document.documentElement, side);
  }
  vi.restoreAllMocks();
});

describe("the find bar's Esc", () => {
  it("in the query closes the bar, stops finding and gives focus to the script, which never sees it", () => {
    const { view, bar, query, escapesPassedOn } = finding();
    expect(bar.hidden).toBe(false);
    expect(findStatus(view.state)?.count).toBe(3);
    const pressed = pressEscape(query);
    expect(bar.hidden).toBe(true);
    expect(findStatus(view.state)).toBeNull();
    expect(document.activeElement).toBe(view.dom);
    expect(pressed.defaultPrevented).toBe(true);
    expect(escapesPassedOn).toEqual([]);
  });

  it("in the script closes the bar too", () => {
    const { view, bar } = finding();
    view.focus();
    pressEscape(view.dom);
    expect(bar.hidden).toBe(true);
    expect(findStatus(view.state)).toBeNull();
  });

  it("outside the bar and the script is the window's", () => {
    const { bar, outside, escapesPassedOn } = finding();
    const pressed = pressEscape(outside);
    expect(bar.hidden).toBe(false);
    expect(escapesPassedOn).toEqual([pressed]);
  });

  it("is the autocomplete popup's while one is open in the script", () => {
    const { view, bar } = finding(type(stateOf([cue("MARA"), dialogue("Go."), cue("|")]), "ma"));
    expect(popupOf(view.state)).not.toBeNull();
    pressEscape(view.dom);
    expect(bar.hidden).toBe(false);
  });

  it("is the spelling menu's while it is open in the script", () => {
    const { view, bar } = finding(run(stateOf(SCRIPT), openSpellingMenu(1, 5, ["Rains"])));
    expect(spellingMenu(view.state)).not.toBeNull();
    pressEscape(view.dom);
    expect(bar.hidden).toBe(false);
  });

  it("is a fold menu's opened over the bar with focus in the script", () => {
    const { view, bar } = finding();
    view.focus();
    const fold = document.querySelector(".fold") as HTMLButtonElement;
    fold.dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 1 }));
    const menu = document.getElementById("element-menu") as HTMLElement;
    expect(menu.hidden).toBe(false);
    pressEscape(view.dom);
    expect(menu.hidden).toBe(true);
    expect(bar.hidden).toBe(false);
    pressEscape(view.dom);
    expect(bar.hidden).toBe(true);
  });

  it("is taken once, after which the window's keys have Esc again", () => {
    const { query, escapesPassedOn } = finding();
    pressEscape(query);
    const after = pressEscape(document.activeElement as Element);
    expect(escapesPassedOn).toEqual([after]);
  });
});

describe("the find bar", () => {
  const control = (within: ParentNode, label: string) =>
    [...within.querySelectorAll<HTMLElement>("button, input")].find(
      (dom) => dom.getAttribute("aria-label") === label || dom.textContent === label,
    ) as HTMLInputElement & HTMLButtonElement;

  const enter = (target: Element, shiftKey = false) =>
    target.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", shiftKey, bubbles: true, cancelable: true }),
    );
  const selected = (view: EditorView) =>
    view.state.doc.textBetween(view.state.selection.from, view.state.selection.to);

  it("counts the matches, and Enter and Shift+Enter in the query go to the next and previous", () => {
    const { view, bar, query } = finding();
    const count = bar.querySelector(".find-count") as HTMLElement;
    expect(count.textContent).toBe("3 matches");
    enter(query);
    expect(count.textContent).toBe("1 of 3");
    expect(selected(view)).toBe("Rain");
    enter(query);
    expect(count.textContent).toBe("2 of 3");
    enter(query, true);
    expect(count.textContent).toBe("1 of 3");
  });

  it("names the keys of its next, previous and replace buttons in their tooltips", () => {
    const { topbar } = finding();
    expect(control(topbar, "Previous match").title).toBe("Previous match · Shift+Enter");
    expect(control(topbar, "Next match").title).toBe("Next match · Enter");
    expect(control(topbar, "Replace").title).toBe("Replace this match · Enter");
  });

  it("leaves typing, Enter with Ctrl, Alt or Super in the query, Shift+Enter in the replacement and Enter on a button alone", () => {
    const { view, topbar, bar, query } = finding();
    const count = bar.querySelector(".find-count") as HTMLElement;
    const press = (target: Element, init: KeyboardEventInit) => {
      const event = new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init });
      target.dispatchEvent(event);
      return event.defaultPrevented;
    };
    for (const modifier of ["ctrlKey", "altKey", "metaKey"]) {
      expect(press(query, { key: "Enter", [modifier]: true }), modifier).toBe(false);
    }
    expect(press(query, { key: "a" })).toBe(false);
    expect(count.textContent).toBe("3 matches");
    enter(query);
    const replacement = control(topbar, "Replace with");
    replacement.value = "Snow";
    enter(replacement, true);
    expect(press(replacement, { key: "a" })).toBe(false);
    expect(press(control(topbar, "Next match"), { key: "Enter" })).toBe(false);
    expect(view.state.doc.textContent).toContain("Rain on the harbour");
    enter(replacement);
    expect(view.state.doc.textContent).toContain("Snow on the harbour");
  });

  it("opens from the script with Ctrl+F", () => {
    const { view, topbar, bar, query } = finding();
    control(topbar, "Close find").click();
    expect(bar.hidden).toBe(true);
    const event = new KeyboardEvent("keydown", {
      key: "f",
      ctrlKey: true,
      bubbles: true,
      cancelable: true,
    });
    view.dom.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
    expect(bar.hidden).toBe(false);
    expect(document.activeElement).toBe(query);
  });

  it("takes Ctrl+F in the bar back to the query, selected, with Caps Lock on too, but not F alone, or with Shift, Alt or Super", () => {
    const { topbar, query } = finding();
    const replacement = control(topbar, "Replace with");
    const ctrlF = (init: KeyboardEventInit) => {
      replacement.focus();
      const event = new KeyboardEvent("keydown", {
        ctrlKey: true,
        bubbles: true,
        cancelable: true,
        ...init,
      });
      replacement.dispatchEvent(event);
      return event.defaultPrevented && document.activeElement === query;
    };
    expect(ctrlF({ key: "F", shiftKey: true })).toBe(false);
    expect(ctrlF({ key: "f", altKey: true })).toBe(false);
    expect(ctrlF({ key: "f", metaKey: true })).toBe(false);
    expect(ctrlF({ key: "f", ctrlKey: false })).toBe(false);
    expect(ctrlF({ key: "f" })).toBe(true);
    expect([query.selectionStart, query.selectionEnd]).toEqual([0, 4]);
    expect(ctrlF({ key: "F" })).toBe(true);
  });

  it("searches once typing in the query pauses, or at once when the query loses focus", () => {
    vi.useFakeTimers();
    try {
      const { view, query } = finding();
      query.value = "harbour";
      query.dispatchEvent(new Event("input"));
      expect(findStatus(view.state)?.count).toBe(3);
      vi.advanceTimersByTime(149);
      expect(findStatus(view.state)?.count).toBe(3);
      vi.advanceTimersByTime(1);
      expect(findStatus(view.state)?.count).toBe(1);
      expect(selected(view)).toBe("harbour");
      query.value = "more";
      query.dispatchEvent(new Event("input"));
      query.dispatchEvent(new Event("blur"));
      expect(findStatus(view.state)?.count).toBe(1);
      expect(selected(view)).toBe("More");
    } finally {
      vi.useRealTimers();
    }
  });

  it("replaces only while the script can be edited, and Ctrl+Z on its buttons undoes the script", () => {
    const { view, topbar, query } = finding();
    enter(query);
    const replacement = control(topbar, "Replace with");
    replacement.value = "Snow";
    view.setProps({ editable: () => false });
    control(topbar, "Replace").click();
    expect(view.state.doc.textContent).toContain("Rain on the harbour");
    view.setProps({ editable: () => true });
    const replace = control(topbar, "Replace");
    replace.click();
    expect(view.state.doc.textContent).toContain("Snow on the harbour");
    const undo = new KeyboardEvent("keydown", {
      key: "z",
      ctrlKey: true,
      bubbles: true,
      cancelable: true,
    });
    replace.dispatchEvent(undo);
    expect(undo.defaultPrevented).toBe(true);
    expect(view.state.doc.textContent).toContain("Rain on the harbour");
    const inField = new KeyboardEvent("keydown", {
      key: "z",
      ctrlKey: true,
      bubbles: true,
      cancelable: true,
    });
    replacement.dispatchEvent(inField);
    expect(inField.defaultPrevented).toBe(false);
  });

  it("closes with the script it searched when another opens", () => {
    const { view, bar, escapesPassedOn } = finding();
    view.updateState(EditorState.create({ doc: view.state.doc, plugins: view.state.plugins }));
    expect(bar.hidden).toBe(true);
    const pressed = pressEscape(view.dom);
    expect(escapesPassedOn).toEqual([pressed]);
  });
});

describe("the find bar's current match", () => {
  const WINDOW = { width: 1000, height: 700 };
  const STATUS_BAR_TOP = 670;
  const MATCH_HEIGHT = 16;

  function centringMatchesEndingAt(): { endAt(bottom: number): boolean } {
    const statusBar = document.createElement("footer");
    statusBar.id = "statusbar";
    document.body.append(statusBar);
    for (const [side, value] of [
      ["clientWidth", WINDOW.width],
      ["clientHeight", WINDOW.height],
    ] as const) {
      Object.defineProperty(document.documentElement, side, { configurable: true, value });
    }
    let matchBottom = 0;
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (
      this: Element,
    ) {
      if (this === statusBar) return new DOMRect(0, STATUS_BAR_TOP, WINDOW.width, 30);
      if (this.classList.contains("find-current")) {
        return new DOMRect(100, matchBottom - MATCH_HEIGHT, 40, MATCH_HEIGHT);
      }
      return new DOMRect(0, 0, WINDOW.width, 48);
    });
    const centred = vi.spyOn(Element.prototype, "scrollIntoView").mockImplementation(() => {});
    const { query } = finding();
    return {
      endAt(bottom) {
        matchBottom = bottom;
        centred.mockClear();
        query.dispatchEvent(
          new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }),
        );
        return centred.mock.calls.length > 0;
      },
    };
  }

  it("is centred once it reaches below the status bar's top", () => {
    const matches = centringMatchesEndingAt();
    expect(matches.endAt(STATUS_BAR_TOP)).toBe(false);
    expect(matches.endAt(STATUS_BAR_TOP + 1)).toBe(true);
  });

  it("is centred in focus mode only past the window's bottom, the status bar hidden", () => {
    document.body.classList.add("focus");
    const matches = centringMatchesEndingAt();
    expect(matches.endAt(WINDOW.height)).toBe(false);
    expect(matches.endAt(WINDOW.height + 1)).toBe(true);
  });
});
