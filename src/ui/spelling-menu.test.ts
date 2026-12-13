// @vitest-environment happy-dom

import { describe, expect, it, vi } from "vitest";
import { action, cue, dialogue } from "../core/fixtures/scripts.ts";
import type { Element } from "../core/model.ts";
import { show, stateOf } from "./editor-harness.ts";
import {
  chosenOf,
  drawnRows,
  inLaidOutFrames,
  laidOutFrame,
  type PopupLayout,
  placeOf,
  press,
} from "./fixtures/popups.ts";
import { flush } from "./fixtures/waits.ts";
import { ROW_PX } from "./projection.ts";
import { spellCheck } from "./spell-check.ts";
import { openSpellingMenu, spellingMenu } from "./spelling.ts";
import { placeSpellingMenu } from "./spelling-menu.ts";

inLaidOutFrames();

function checking(
  elements: readonly Element[],
  layout: Partial<PopupLayout> = {},
  editable = true,
) {
  const added: string[] = [];
  const { plugin } = spellCheck({
    checker: { check: async (checked) => checked.map(() => []), suggest: async () => [] },
    dictionary: { read: async () => [], add: async (word) => void added.push(word) },
    canNavigate: () => true,
    showScript: () => {},
    toast: () => {},
    report: () => {},
    announce: () => {},
  });
  const initial = stateOf(elements);
  const laidOut = laidOutFrame(
    {
      state: initial.reconfigure({ plugins: [...initial.plugins, plugin] }),
      editable: () => editable,
    },
    "spelling-menu",
    layout,
  );
  const { view } = laidOut;
  const measured: { pos: number; side: number | undefined }[] = [];
  const measure = view.coordsAtPos;
  view.coordsAtPos = (pos, side) => {
    measured.push({ pos, side });
    return measure(pos, side);
  };
  const open = (from: number, to: number, options: readonly string[]) =>
    openSpellingMenu(from, to, options)(view.state, view.dispatch);
  return { ...laidOut, added, measured, open };
}

const rowsOf = (list: HTMLElement) =>
  drawnRows(list).map((row) => [
    row.className,
    row.textContent,
    row.getAttribute("role"),
    row.getAttribute("aria-selected"),
  ]);

const RECIEVES = [action("|Mara recieves it.")];
const RECIEVES_AT = { from: 6, to: 14 };

describe("the spelling menu", () => {
  it("lists the spellings as the element shows them, then Add to dictionary and its keys", () => {
    const { list, open } = checking([cue("|Okafr’s")]);
    expect(list.hidden).toBe(true);
    expect(list.getAttribute("role")).toBe("listbox");
    expect(list.getAttribute("aria-label")).toBe("Spelling");
    open(1, 8, ["Okafor’s", "Okafar’s"]);
    expect(list.hidden).toBe(false);
    expect(rowsOf(list)).toEqual([
      ["completion-title", "Spelling", null, null],
      ["completion-option", "OKAFOR’S", "option", "true"],
      ["completion-option", "OKAFAR’S", "option", "false"],
      ["completion-option spelling-add", "Add “OKAFR” to dictionary", "option", "false"],
      ["completion-keys", "Enter chooses · ↑↓ · Esc", null, null],
    ]);
  });

  it("says when it has no spellings, above Add to dictionary", () => {
    const { list, open } = checking([action("|Vrrkx.")]);
    open(1, 6, []);
    expect(rowsOf(list)).toEqual([
      ["completion-title", "Spelling", null, null],
      ["spelling-none", "No suggestions", null, null],
      ["completion-option spelling-add", "Add “Vrrkx” to dictionary", "option", "true"],
      ["completion-keys", "Enter chooses · ↑↓ · Esc", null, null],
    ]);
  });

  it("is a list of its own, styled as the autocomplete popup's", () => {
    const { list } = checking(RECIEVES);
    expect(list.className).toBe("completion spelling-menu");
  });

  it("leaves the menu as it is for an update that changes nothing it shows, so a screen reader hears nothing new", () => {
    const { view, list, open } = checking(RECIEVES);
    open(RECIEVES_AT.from, RECIEVES_AT.to, ["receives"]);
    const named = view.dom.getAttribute("aria-activedescendant");
    const drawn = chosenOf(list);
    view.dispatch(view.state.tr.setMeta("unrelated", true));
    expect(view.dom.getAttribute("aria-activedescendant")).toBe(named);
    expect(chosenOf(list)).toBe(drawn);
  });

  it("names its highlighted row as the script's active descendant, in the list the script controls", () => {
    const { view, list, open } = checking(RECIEVES);
    open(RECIEVES_AT.from, RECIEVES_AT.to, ["receives", "relieves"]);
    expect(view.dom.getAttribute("aria-controls")).toBe("spelling-menu");
    expect(list.id).toBe("spelling-menu");
    const named = () =>
      document.getElementById(view.dom.getAttribute("aria-activedescendant") ?? "");
    expect(named()?.textContent).toBe("receives");
    press(view, "ArrowUp");
    expect(named()).toBe(chosenOf(list));
    expect(named()?.textContent).toBe("Add “recieves” to dictionary");
    press(view, "ArrowDown");
    expect(named()?.textContent).toBe("receives");
  });

  it("names its rows apart from the autocomplete popup's, which stay in the page while it is hidden", () => {
    const { view, list, open } = checking([cue("MARA"), dialogue("Teh tide."), cue("|")]);
    view.dispatch(view.state.tr.insertText("ma"));
    open(7, 10, ["The"]);
    const named = document.getElementById(view.dom.getAttribute("aria-activedescendant") ?? "");
    expect(named).toBe(chosenOf(list));
  });

  it("names a row only once it is in the page, and each menu's rows anew", () => {
    const { view, open } = checking(RECIEVES);
    const named: string[] = [];
    const found: (string | null | undefined)[] = [];
    const setAttribute = view.dom.setAttribute.bind(view.dom);
    vi.spyOn(view.dom, "setAttribute").mockImplementation((name, value) => {
      if (name === "aria-activedescendant") {
        named.push(value);
        found.push(document.getElementById(value)?.textContent);
      }
      setAttribute(name, value);
    });
    open(RECIEVES_AT.from, RECIEVES_AT.to, ["receives", "relieves"]);
    press(view, "ArrowDown");
    press(view, "ArrowUp");
    expect(found).toEqual(["receives", "relieves", "receives"]);
    expect(new Set(named).size).toBe(3);
  });

  it("closes on Esc, taking its names from the script", () => {
    const { view, list, open } = checking(RECIEVES);
    open(RECIEVES_AT.from, RECIEVES_AT.to, ["receives"]);
    expect(press(view, "Escape").defaultPrevented).toBe(true);
    expect(list.hidden).toBe(true);
    expect(view.dom.hasAttribute("aria-controls")).toBe(false);
    expect(view.dom.hasAttribute("aria-activedescendant")).toBe(false);
  });

  it("closing takes only its own names from the script", () => {
    const { view, list, open } = checking(RECIEVES);
    open(RECIEVES_AT.from, RECIEVES_AT.to, ["receives"]);
    view.dom.setAttribute("aria-controls", "completion");
    view.dom.setAttribute("aria-activedescendant", "completion-1-0");
    press(view, "Escape");
    expect(list.hidden).toBe(true);
    expect(view.dom.getAttribute("aria-controls")).toBe("completion");
    expect(view.dom.getAttribute("aria-activedescendant")).toBe("completion-1-0");
  });

  it("writes a spelling clicked, and pressing a row leaves focus and the selection in the script", () => {
    const { view, list, open } = checking(RECIEVES);
    open(RECIEVES_AT.from, RECIEVES_AT.to, ["receives", "relieves"]);
    const relieves = list.querySelector('[data-index="1"]') as HTMLElement;
    const pressed = new MouseEvent("mousedown", { bubbles: true, cancelable: true });
    relieves.firstElementChild?.dispatchEvent(pressed);
    expect(pressed.defaultPrevented).toBe(true);
    relieves.firstElementChild?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect(show(view.state)).toEqual([action("Mara relieves| it.")]);
    expect(list.hidden).toBe(true);
  });

  it("hands the word to the writer's dictionary when Add is clicked", async () => {
    const { view, list, added, open } = checking(RECIEVES);
    open(RECIEVES_AT.from, RECIEVES_AT.to, ["receives"]);
    (list.querySelector(".spelling-add") as HTMLElement).dispatchEvent(
      new MouseEvent("click", { bubbles: true }),
    );
    await flush();
    expect(added).toEqual(["recieves"]);
    expect(spellingMenu(view.state)).toBeNull();
  });

  it("a click outside its rows changes nothing", () => {
    const { view, list, open } = checking(RECIEVES);
    open(RECIEVES_AT.from, RECIEVES_AT.to, ["receives"]);
    list.firstElementChild?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect(show(view.state)).toEqual([action("Mara {recieves} it.")]);
    expect(list.hidden).toBe(false);
  });

  it("a script that cannot be edited takes no row clicked", () => {
    const { view, list, open } = checking(RECIEVES, {}, false);
    open(RECIEVES_AT.from, RECIEVES_AT.to, ["receives"]);
    (list.querySelector('[data-index="0"]') as HTMLElement).dispatchEvent(
      new MouseEvent("click", { bubbles: true }),
    );
    expect(show(view.state)).toEqual([action("Mara {recieves} it.")]);
  });

  it("sits outside the editable element, in the script's frame", () => {
    const { view, frame, list, open } = checking(RECIEVES);
    open(RECIEVES_AT.from, RECIEVES_AT.to, ["receives"]);
    expect(view.dom.contains(list)).toBe(false);
    expect(list.parentElement).toBe(frame);
  });

  describe("goes", () => {
    it("below the word's line, from its first letter, in its frame", () => {
      const { list, open, measured } = checking(RECIEVES);
      open(RECIEVES_AT.from, RECIEVES_AT.to, ["receives"]);
      expect(measured).toEqual([{ pos: RECIEVES_AT.from, side: 1 }]);
      const lineTop = (205 + 221 - ROW_PX) / 2;
      expect(placeOf(list)).toEqual([`${300 - 10}px`, `${lineTop + ROW_PX + 4 - 20}px`]);
    });

    it("above the line when only that fits above the status bar", () => {
      const { list, open } = checking(RECIEVES, { statusBarTop: 340 });
      open(RECIEVES_AT.from, RECIEVES_AT.to, ["receives"]);
      const lineTop = (205 + 221 - ROW_PX) / 2;
      expect(list.style.top).toBe(`${lineTop - 4 - 120 - 20}px`);
    });

    it("on the side with more room when neither holds it, no taller than that", () => {
      const { list, open } = checking(RECIEVES, {
        coords: { left: 300, top: 100, bottom: 116 },
        statusBarTop: 225,
      });
      open(RECIEVES_AT.from, RECIEVES_AT.to, ["receives"]);
      expect(list.style.top).toBe(`${100 + ROW_PX + 4 - 20}px`);
      expect(list.style.maxHeight).toBe(`${225 - (100 + ROW_PX + 4)}px`);
    });

    it("above the line when it just fits, and below when it just does not", () => {
      const lineTop = (205 + 221 - ROW_PX) / 2;
      const fitsBelow = checking(RECIEVES, { statusBarTop: lineTop + ROW_PX + 4 + 120 });
      fitsBelow.open(RECIEVES_AT.from, RECIEVES_AT.to, ["receives"]);
      expect(fitsBelow.list.style.top).toBe(`${lineTop + ROW_PX + 4 - 20}px`);
      document.body.replaceChildren();
      const fitsAbove = checking(RECIEVES, {
        coords: { left: 300, top: 124, bottom: 140 },
        statusBarTop: 200,
      });
      fitsAbove.open(RECIEVES_AT.from, RECIEVES_AT.to, ["receives"]);
      expect(fitsAbove.list.style.top).toBe(`${-20}px`);
    });

    it("left of the word when the window ends first, but never past its left edge", () => {
      const { list, open, relayout, view } = checking(RECIEVES, { windowWidth: 400 });
      open(RECIEVES_AT.from, RECIEVES_AT.to, ["receives"]);
      expect(list.style.left).toBe(`${400 - 200 - 4 - 10}px`);
      relayout({ windowWidth: 150 });
      placeSpellingMenu(view);
      expect(list.style.left).toBe("-10px");
    });

    it("at the zoom's line height, keeping the interface's size", () => {
      const { list, open } = checking(RECIEVES, { script: { left: 100, top: 50, width: 1632 } });
      open(RECIEVES_AT.from, RECIEVES_AT.to, ["receives"]);
      const row = ROW_PX * 2;
      const lineTop = (205 + 221 - row) / 2;
      expect(placeOf(list)).toEqual([`${300 - 10}px`, `${lineTop + row + 4 - 20}px`]);
    });

    it("at 100% for a script not yet laid out", () => {
      const { list, open } = checking(RECIEVES, {
        script: { left: 100, top: 50, width: 0 },
        scriptAtFullSize: 0,
      });
      open(RECIEVES_AT.from, RECIEVES_AT.to, ["receives"]);
      const lineTop = (205 + 221 - ROW_PX) / 2;
      expect(list.style.top).toBe(`${lineTop + ROW_PX + 4 - 20}px`);
    });
  });

  it("redraws in place as a row is chosen, and moves for another word", () => {
    const { view, list, open, relayout } = checking([action("|Mara recieves teh log.")]);
    open(RECIEVES_AT.from, RECIEVES_AT.to, ["receives", "relieves"]);
    const first = placeOf(list);
    relayout({ coords: { left: 400, top: 305, bottom: 321 } });
    press(view, "ArrowDown");
    expect(placeOf(list)).toEqual(first);
    open(15, 18, ["the"]);
    const lineTop = (305 + 321 - ROW_PX) / 2;
    expect(placeOf(list)).toEqual([`${400 - 10}px`, `${lineTop + ROW_PX + 4 - 20}px`]);
  });

  it.each([
    ["the same first letter", 6, 10],
    ["the same last letter", 10, 14],
  ])("moves for another word that has %s", (_, from, to) => {
    const { list, open, relayout } = checking(RECIEVES);
    open(RECIEVES_AT.from, RECIEVES_AT.to, ["receives"]);
    relayout({ coords: { left: 400, top: 305, bottom: 321 } });
    open(from, to, ["reci"]);
    expect(list.style.left).toBe(`${400 - 10}px`);
  });

  it("moves with placeSpellingMenu to its word's place in the layout now, as after a zoom", () => {
    const { view, list, open, relayout, measured } = checking(RECIEVES);
    placeSpellingMenu(view);
    expect(measured).toEqual([]);
    open(RECIEVES_AT.from, RECIEVES_AT.to, ["receives"]);
    relayout({ coords: { left: 320, top: 405, bottom: 421 }, frame: { left: 0, top: 0 } });
    placeSpellingMenu(view);
    const lineTop = (405 + 421 - ROW_PX) / 2;
    expect(placeOf(list)).toEqual(["320px", `${lineTop + ROW_PX + 4}px`]);
    press(view, "Escape");
    const left = measured.length;
    placeSpellingMenu(view);
    expect(measured.length).toBe(left);
  });

  it("gives way to the menu of a new state, leaving the script no stale names", () => {
    const { view, frame, open } = checking(RECIEVES);
    open(RECIEVES_AT.from, RECIEVES_AT.to, ["receives"]);
    const next = stateOf(RECIEVES);
    view.updateState(
      next.reconfigure({
        plugins: [...next.plugins, ...view.state.plugins.slice(next.plugins.length)],
      }),
    );
    expect(frame.querySelectorAll("#spelling-menu")).toHaveLength(1);
    expect(view.dom.hasAttribute("aria-controls")).toBe(false);
  });
});
