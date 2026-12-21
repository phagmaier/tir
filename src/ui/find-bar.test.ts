// @vitest-environment happy-dom

import { EditorState, TextSelection } from "prosemirror-state";
import { EditorView } from "prosemirror-view";
import { afterEach, describe, expect, it, vi } from "vitest";
import { action, cue, dialogue, heading } from "../core/fixtures/scripts.ts";
import { popupOf } from "./autocomplete.ts";
import { run, stateOf, type } from "./editor-harness.ts";
import { findStatus, setFindQuery } from "./find.ts";
import { findBar } from "./find-bar.ts";
import { pressEscape, pressKey, recordEscapesPassedOn } from "./fixtures/keys.ts";
import { clearWindow, STATUS_BAR_HEIGHT, stubWindow, WINDOW } from "./fixtures/window.ts";
import { Projection } from "./projection.ts";
import { openSpellingMenu, spellingMenu } from "./spelling.ts";
import { elementPicker } from "./toolbar.ts";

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
  const picker = document.createElement("div");
  const canvas = document.createElement("main");
  canvas.innerHTML =
    '<div id="pages"><div class="script-frame"><div class="script"></div></div></div>';
  const mount = canvas.querySelector(".script") as HTMLElement;
  const outside = document.createElement("button");
  document.body.append(topbar, canvas, outside, picker);
  const projection = new Projection(state.doc);
  const found = findBar(
    topbar,
    () => {},
    projection,
    () => undefined,
  );
  const elements = elementPicker(picker, () => {});
  const view = new EditorView(mount, {
    state: state.reconfigure({ plugins: [...state.plugins, elements, found.plugin] }),
    dispatchTransaction(this: EditorView, tr) {
      const next = this.state.applyTransaction(tr);
      for (const change of next.transactions) if (change.docChanged) projection.apply(change);
      this.updateState(next.state);
    },
  });
  views.push(view);
  const escapesPassedOn = recordEscapesPassedOn();
  found.open();
  const query = document.activeElement as HTMLInputElement;
  query.value = "rain";
  const asTyped = { text: query.value, matchCase: false, wholeWord: false };
  setFindQuery(asTyped)(view.state, view.dispatch);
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
  clearWindow();
  scrollTo(0, 0);
  vi.unstubAllGlobals();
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

  it("is the element menu's while it is open with focus in the script", () => {
    const { view, bar } = finding();
    view.focus();
    const fold = document.querySelector('[aria-controls="element-menu"]') as HTMLButtonElement;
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

  const enter = (target: Element, shiftKey = false) => pressKey({ key: "Enter", shiftKey }, target);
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

  it("applies scope immediately, keeps it while revising the query and resets on reopening", () => {
    const { view, bar, query, topbar } = finding();
    const scope = control(bar, "Find in: Entire script");
    const count = bar.querySelector(".find-count") as HTMLElement;
    const choose = (name: string) => {
      scope.click();
      control(topbar, name).click();
      expect(scope.getAttribute("aria-label")).toBe(`Find in: ${name}`);
      expect(document.activeElement).toBe(query);
    };
    choose("Dialogue");
    expect(count.textContent).toBe("1 of 1");
    expect(view.state.selection.$from.index(0)).toBe(2);
    control(bar, "Replacement").click();
    control(bar, "Replacement").click();
    query.value = "harbour";
    query.dispatchEvent(new Event("input"));
    enter(query);
    expect(count.textContent).toBe("No matches");
    control(bar, "Replace all").click();
    expect(view.state.doc.textContent).toContain("harbour");
    query.value = "rain";
    query.dispatchEvent(new Event("input"));
    choose("Action");
    expect(count.textContent).toBe("1 of 2");
    scope.focus();
    scope.click();
    expect(document.activeElement?.textContent).toBe("Action");
    pressEscape();
    expect(document.activeElement).toBe(scope);
    expect(bar.hidden).toBe(false);
    pressEscape();
    pressKey({ key: "f", ctrlKey: true }, view.dom);
    expect(scope.getAttribute("aria-label")).toBe("Find in: Entire script");
    expect(count.textContent).toBe("1 of 3");
  });

  it("pins even an empty query, explains a lost scene and waits for an explicit new choice", () => {
    const { bar, topbar, view, query } = finding(
      stateOf([heading("INT. RAIN"), action("Rain"), heading("|EXT. RAIN"), action("Rain")]),
    );
    const scope = control(bar, "Find in: Entire script");
    const count = bar.querySelector(".find-count") as HTMLElement;
    query.value = "";
    query.dispatchEvent(new Event("input"));
    scope.click();
    control(topbar, "Current scene").click();
    expect(document.activeElement).toBe(query);
    expect(count.textContent).toBe("");
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, 1)));
    query.value = "rain";
    query.dispatchEvent(new Event("input"));
    enter(query);
    expect(count.textContent).toBe("2 of 2");
    expect(view.state.selection.$from.index(0)).toBe(3);
    view.dispatch(
      view.state.tr.setNodeMarkup(view.state.doc.resolve(0).posAtIndex(2), undefined, {
        type: "action",
      }),
    );
    expect(count.textContent).toBe("Scene lost");
    const { doc } = view.state;
    query.value = "Rain";
    query.dispatchEvent(new Event("input"));
    control(bar, "Replace all").click();
    expect(view.state.doc).toBe(doc);
    expect(count.textContent).toBe("Scene lost");
    scope.click();
    control(topbar.querySelector("#find-scope-menu") as HTMLElement, "Current scene").click();
    expect(count.textContent).toBe("4 of 4");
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
    const press = (target: Element, init: KeyboardEventInit) =>
      pressKey(init, target).defaultPrevented;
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
    const event = pressKey({ key: "f", ctrlKey: true }, view.dom);
    expect(event.defaultPrevented).toBe(true);
    expect(bar.hidden).toBe(false);
    expect(document.activeElement).toBe(query);
  });

  it("takes Ctrl+F in the bar back to the query, selected, with Caps Lock on too, but not F alone, or with Shift, Alt or Super", () => {
    const { topbar, query } = finding();
    const replacement = control(topbar, "Replace with");
    const ctrlF = (init: KeyboardEventInit) => {
      replacement.focus();
      const event = pressKey({ ctrlKey: true, ...init }, replacement);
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
    const undo = pressKey({ key: "z", ctrlKey: true }, replace);
    expect(undo.defaultPrevented).toBe(true);
    expect(view.state.doc.textContent).toContain("Rain on the harbour");
    const inField = pressKey({ key: "z", ctrlKey: true }, replacement);
    expect(inField.defaultPrevented).toBe(false);
  });

  it("opens for Replace from its first button, typing next in the replacement, and closes back to the query", () => {
    const { bar, query } = finding();
    const expand = bar.querySelector("button") as HTMLButtonElement;
    const replacement = control(bar, "Replace with");
    const replacementRow = control(bar, "Replace all").parentElement as HTMLElement;
    expect(replacementRow.contains(replacement)).toBe(true);
    expect([replacementRow.hidden, expand.getAttribute("aria-expanded")]).toEqual([true, "false"]);
    expand.click();
    expect([replacementRow.hidden, expand.getAttribute("aria-expanded")]).toEqual([false, "true"]);
    expect(document.activeElement).toBe(replacement);
    expand.click();
    expect([replacementRow.hidden, expand.getAttribute("aria-expanded")]).toEqual([true, "false"]);
    expect(document.activeElement).toBe(query);
  });

  it("names that button the same open or closed, for the row it controls, and says in its tooltip what it does", () => {
    const { bar } = finding();
    const expand = bar.querySelector("button") as HTMLButtonElement;
    const replacementRow = control(bar, "Replace all").parentElement as HTMLElement;
    const named = () => [expand.getAttribute("aria-label"), expand.title];
    expect(expand.getAttribute("aria-controls")).toBe(replacementRow.id);
    expect(document.getElementById(replacementRow.id)).toBe(replacementRow);
    expect(named()).toEqual(["Replacement", "Show replacement"]);
    expand.click();
    expect(named()).toEqual(["Replacement", "Hide replacement"]);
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
  const STATUS_BAR_TOP = WINDOW.height - STATUS_BAR_HEIGHT;
  const TOP_BAR_HEIGHT = 52;
  const BAR = new DOMRect(500, 62, 480, 48);
  const BAR_EXPANDED = new DOMRect(500, 62, 480, 88);
  const IN_SIGHT = new DOMRect(100, 300, 40, 16);

  function revealing(pageAbove = Number.POSITIVE_INFINITY, height = WINDOW.height, scrolled = 0) {
    stubWindow(() => ({ ...WINDOW, height }));
    scrollTo(0, scrolled);
    let match = IN_SIGHT;
    const shownAt = () => {
      const pages = document.getElementById("pages");
      const extra = Number.parseFloat(pages?.style.getPropertyValue("--find-space") ?? "") || 0;
      return match.top + extra + scrolled - scrollY;
    };
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (
      this: Element,
    ) {
      if (this.classList.contains("find-current")) {
        return new DOMRect(match.left, shownAt(), match.width, match.height);
      }
      if (this.id === "sidebar") return new DOMRect(0, 52, 280, 600);
      if (this.id === "sync-banner") {
        const findBar = document.querySelector(".find-bar") as HTMLElement;
        return new DOMRect(200, findBar.getBoundingClientRect().bottom + 8, 500, 50);
      }
      if (!this.classList.contains("find-bar")) return new DOMRect();
      const { left, top, width, height } = this.querySelector('[aria-expanded="true"]')
        ? BAR_EXPANDED
        : BAR;
      const movedTo = Number.parseFloat((this as HTMLElement).style.top);
      return new DOMRect(left, Number.isNaN(movedTo) ? top : movedTo, width, height);
    });
    const scroll = (x: number, y: number) => {
      const down = Math.max(y, -pageAbove);
      if (scrolled) {
        scrollTo(scrollX + x, scrollY + down);
        return;
      }
      match = new DOMRect(match.left - x, match.top - down, match.width, match.height);
    };
    const scrollBy = vi
      .spyOn(window, "scrollBy")
      .mockImplementation(scroll as typeof window.scrollBy);
    const { topbar, bar, query } = finding();
    topbar.id = "topbar";
    Object.defineProperty(topbar, "offsetHeight", { value: TOP_BAR_HEIGHT });
    const scrolledBy = (act: () => void) => {
      scrollBy.mockClear();
      act();
      return scrollBy.mock.calls;
    };
    return {
      at(left: number, top: number, width = 40) {
        match = new DOMRect(left, top, width, 16);
        return scrolledBy(() => pressKey({ key: "Enter" }, query));
      },
      expanding: () => scrolledBy(() => bar.querySelector<HTMLElement>(".find-expand")?.click()),
      movedTo(left: number, top: number, scriptMoved: () => void) {
        match = new DOMRect(left, top, 40, 16);
        return scrolledBy(scriptMoved);
      },
      close: () => pressEscape(query),
      barTop: () => bar.getBoundingClientRect().top,
      shownAt,
    };
  }

  const toTheMiddleBelow = (bar: DOMRect, top: number, floor: number) => [
    0,
    (top + top + 16 - bar.bottom - floor) / 2,
  ];

  it("goes to the middle below the bar once it reaches below the status bar's top", () => {
    const matches = revealing();
    expect(matches.at(100, STATUS_BAR_TOP - 16)).toEqual([]);
    expect(matches.at(100, STATUS_BAR_TOP - 15)).toEqual([
      toTheMiddleBelow(BAR, STATUS_BAR_TOP - 15, STATUS_BAR_TOP),
    ]);
  });

  it("goes there in focus mode only past the window's bottom, the status bar hidden", () => {
    document.body.classList.add("focus");
    const matches = revealing();
    expect(matches.at(100, WINDOW.height - 16)).toEqual([]);
    expect(matches.at(100, WINDOW.height - 15)).toHaveLength(1);
  });

  it("goes there from under the bar, and stays put beside it", () => {
    const matches = revealing();
    expect(matches.at(BAR.left - 40, 80)).toEqual([]);
    expect(matches.at(BAR.left - 39, 80)).toEqual([toTheMiddleBelow(BAR, 80, STATUS_BAR_TOP)]);
    expect(matches.at(600, BAR.bottom)).toEqual([]);
    expect(matches.at(600, BAR.bottom - 1)).toHaveLength(1);
  });

  it("goes there from under the top bar, beside the find bar too", () => {
    const matches = revealing();
    expect(matches.at(100, TOP_BAR_HEIGHT)).toEqual([]);
    expect(matches.at(100, TOP_BAR_HEIGHT - 1)).toEqual([
      toTheMiddleBelow(BAR, TOP_BAR_HEIGHT - 1, STATUS_BAR_TOP),
    ]);
  });

  it("goes there when the bar opens over it for Replace", () => {
    const matches = revealing();
    expect(matches.at(600, BAR.bottom)).toEqual([]);
    expect(matches.expanding()).toEqual([
      toTheMiddleBelow(BAR_EXPANDED, BAR.bottom, STATUS_BAR_TOP),
    ]);
  });

  it("stays put when the bar opens for Replace beside it", () => {
    const matches = revealing();
    matches.at(100, BAR.bottom);
    expect(matches.expanding()).toEqual([]);
  });

  it("scrolls across to the window's edge or the sidebar's, the sidebar hidden in focus mode", () => {
    const sidebar = document.createElement("aside");
    sidebar.id = "sidebar";
    const matches = revealing();
    document.body.append(sidebar);
    expect(matches.at(WINDOW.width - 10, 300)).toEqual([[30 + 5, 0]]);
    expect(matches.at(270, 300)).toEqual([[-10 - 5, 0]]);
    document.body.classList.add("focus");
    expect(matches.at(269, 300)).toEqual([]);
    expect(matches.at(-10, 300)).toEqual([[-10 - 5, 0]]);
  });

  it("has the bar move to just below it while the page can't scroll it clear, and back for one that's clear", () => {
    const matches = revealing(0);
    matches.at(600, 80);
    expect([matches.shownAt(), matches.barTop()]).toEqual([80, 100]);
    matches.at(600, 90);
    expect([matches.shownAt(), matches.barTop()]).toEqual([90, 110]);
    matches.at(600, BAR.bottom);
    expect(matches.barTop()).toBe(BAR.top);
    matches.at(600, 80);
    matches.at(100, 80);
    expect(matches.barTop()).toBe(BAR.top);
  });

  it("leaves the bar in place where scrolling clears it, however little the page has above", () => {
    const matches = revealing(30);
    matches.at(600, 80);
    expect([matches.shownAt(), matches.barTop()]).toEqual([BAR.bottom, BAR.top]);
    matches.at(600, 79);
    expect([matches.shownAt(), matches.barTop()]).toEqual([109, 129]);
  });

  it("has the bar move as it opens for Replace over it, and back as it closes to one row or for good", () => {
    const matches = revealing(0);
    matches.at(600, BAR.bottom);
    matches.expanding();
    expect(matches.barTop()).toBe(BAR.bottom + 16 + 4);
    expect(matches.expanding()).toEqual([]);
    expect(matches.barTop()).toBe(BAR.top);
    matches.at(600, 80);
    expect(matches.barTop()).toBe(100);
    matches.close();
    expect(matches.barTop()).toBe(BAR.top);
  });

  it("scrolls up a match that Replace covers in a short scrolled window, making room above the paper for what the page lacks, and keeps it still as closing takes that back", () => {
    const resized = () => window.dispatchEvent(new Event("resize"));
    const matches = revealing(30, 240, 30);
    matches.at(100, 160);
    matches.expanding();
    matches.movedTo(600, BAR.bottom, resized);
    expect(matches.shownAt()).toBe(BAR_EXPANDED.bottom + 4);
    expect(scrollY).toBe(0);
    scrollTo(0, 20);
    const before = matches.shownAt();
    expect(before).toBe(BAR_EXPANDED.bottom + 4 - 20);
    matches.close();
    expect(matches.shownAt()).toBe(before);
  });

  it("has the moved bar follow the match as the window resizes", () => {
    const resized = () => window.dispatchEvent(new Event("resize"));
    const matches = revealing(0);
    matches.at(600, 80);
    expect(matches.barTop()).toBe(100);
    expect(matches.movedTo(600, 70, resized)).toEqual([]);
    expect(matches.barTop()).toBe(90);
  });

  function observing() {
    const observed = new Map<string, string | undefined>();
    vi.stubGlobal("requestAnimationFrame", (frame: FrameRequestCallback) => frame(0));
    const named = (element: Element) => element.id || element.localName;
    let moved = () => {};
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(changed: () => void) {
          moved = changed;
        }
        observe(element: Element, options?: ResizeObserverOptions) {
          observed.set(named(element), options?.box);
        }
        unobserve(element: Element) {
          observed.delete(named(element));
        }
        disconnect() {
          observed.clear();
        }
      },
    );
    return { observed, layoutMoved: () => moved() };
  }

  it("has the bar follow as zoom, Focus mode or the sidebar moves the script, without moving the page", () => {
    const { observed, layoutMoved } = observing();
    const matches = revealing(0);
    expect([...observed]).toEqual([
      ["pages", undefined],
      ["main", "border-box"],
    ]);
    matches.at(600, 80);
    expect(matches.movedTo(600, 110, layoutMoved)).toEqual([]);
    expect(matches.barTop()).toBe(BAR.top);
    expect(matches.movedTo(600, 70, layoutMoved)).toEqual([]);
    expect(matches.barTop()).toBe(90);
  });

  it("has the moved bar follow as the writer scrolls, and go back once the match is clear of its place", () => {
    const scrolled = () => window.dispatchEvent(new Event("scroll"));
    const matches = revealing(0);
    matches.at(600, 80);
    expect(matches.barTop()).toBe(100);
    expect(matches.movedTo(600, 70, scrolled)).toEqual([]);
    expect(matches.barTop()).toBe(90);
    matches.movedTo(600, 40, scrolled);
    expect(matches.barTop()).toBe(BAR.top);
  });

  it("leaves the bar in its place when the writer scrolls a match under it", () => {
    const scrolled = () => window.dispatchEvent(new Event("scroll"));
    const matches = revealing(0);
    matches.at(600, 300);
    matches.movedTo(600, 80, scrolled);
    expect(matches.barTop()).toBe(BAR.top);
  });

  describe("with the Load banner under the bar", () => {
    const BANNER_BOTTOM = BAR.bottom + 8 + 50;

    function offerToLoad() {
      const banner = document.createElement("div");
      banner.id = "sync-banner";
      document.body.append(banner);
    }

    it("goes to the middle below the banner from under it, and stays put beside and below it", () => {
      offerToLoad();
      const matches = revealing();
      expect(matches.at(300, BANNER_BOTTOM)).toEqual([]);
      expect(matches.at(150, BANNER_BOTTOM - 1)).toEqual([]);
      expect(matches.at(300, BANNER_BOTTOM - 1)).toEqual([
        toTheMiddleBelow(new DOMRect(0, 0, 0, BANNER_BOTTOM), BANNER_BOTTOM - 1, STATUS_BAR_TOP),
      ]);
    });

    it("has the bar move to just below it, with the banner, while the page can't scroll it clear", () => {
      offerToLoad();
      const matches = revealing(0);
      matches.at(300, 130);
      expect([matches.shownAt(), matches.barTop()]).toEqual([130, 150]);
    });

    it("makes room above the paper when moving Replace below the match would lose Load", () => {
      offerToLoad();
      document.body.classList.add("focus");
      const matches = revealing(0, 250);
      matches.at(600, 100);
      matches.expanding();
      const banner = document.getElementById("sync-banner") as HTMLElement;
      const { bottom } = banner.getBoundingClientRect();
      expect(bottom).toBeLessThanOrEqual(250);
      expect(matches.shownAt()).toBeGreaterThan(bottom);
      expect(matches.shownAt() + 16).toBeLessThan(250);
      matches.close();
      expect(matches.shownAt()).toBe(100);
    });

    it("uncovers a first line behind the revealed Focus header and returns after scrolling away", () => {
      offerToLoad();
      document.body.classList.add("focus");
      const { layoutMoved } = observing();
      const matches = revealing(0);
      matches.at(600, 38);
      expect(matches.shownAt()).toBeGreaterThanOrEqual(TOP_BAR_HEIGHT);
      expect(matches.barTop()).toBeGreaterThan(matches.shownAt() + 16);
      const scroll = () => window.dispatchEvent(new Event("scroll"));
      matches.movedTo(600, -500, scroll);
      layoutMoved();
      expect(matches.barTop()).toBe(BAR.top);
      matches.movedTo(600, 38, scroll);
      expect(matches.barTop()).toBeGreaterThan(matches.shownAt() + 16);
    });

    it("has the bar make way as the banner shows over it, and go back as it leaves", () => {
      const { layoutMoved } = observing();
      offerToLoad();
      const matches = revealing(0);
      matches.at(300, 300);
      expect(matches.barTop()).toBe(BAR.top);
      expect(matches.movedTo(300, 130, layoutMoved)).toEqual([]);
      expect(matches.barTop()).toBe(150);
      document.getElementById("sync-banner")?.remove();
      layoutMoved();
      expect(matches.barTop()).toBe(BAR.top);
    });

    it("watches the banner only while Find is open, and the script all along", () => {
      const { observed } = observing();
      offerToLoad();
      const matches = revealing();
      expect([...observed.keys()]).toEqual(["pages", "main", "sync-banner"]);
      matches.close();
      expect([...observed.keys()]).toEqual(["pages", "main"]);
    });
  });
});
