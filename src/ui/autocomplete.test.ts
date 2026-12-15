// @vitest-environment happy-dom

import type { EditorView } from "prosemirror-view";
import { describe, expect, it, vi } from "vitest";
import { cue, dialogue, heading } from "../core/fixtures/scripts.ts";
import type { Element } from "../core/model.ts";
import { placePopup, popupOf } from "./autocomplete.ts";
import { apply, elementStart, show, stateOf, type } from "./editor-harness.ts";
import { schema } from "./editor-model.ts";
import {
  chosenOf,
  drawnRows,
  inLaidOutFrames,
  laidOutFrame,
  type PopupLayout,
  placeOf,
  press,
} from "./fixtures/popups.ts";
import { ROW_PX } from "./projection.ts";

const SPEECHES: readonly Element[] = [
  cue("MARA"),
  dialogue("Go."),
  cue("MAYA"),
  dialogue("No."),
  cue("MARA"),
  dialogue("Now."),
];

inLaidOutFrames();

function writing(elements: readonly Element[], layout: Partial<PopupLayout> = {}) {
  const laidOut = laidOutFrame({ state: stateOf(elements) }, "completion", layout);
  const { view, script, list } = laidOut;
  const ghost = script.querySelector(".completion-ghost") as HTMLElement;
  const measured: { pos: number; side: number | undefined; options: number }[] = [];
  const measure = view.coordsAtPos;
  view.coordsAtPos = (pos, side) => {
    measured.push({ pos, side, options: list.querySelectorAll('[role="option"]').length });
    return measure(pos, side);
  };
  return { ...laidOut, ghost, measured };
}

const typeIn = (view: EditorView, text: string) => view.dispatch(view.state.tr.insertText(text));

const rowsOf = (list: HTMLElement) =>
  drawnRows(list).map((row) => [
    row.className,
    [...row.childNodes].map((part) => part.textContent),
    row.getAttribute("role"),
    row.getAttribute("aria-selected"),
  ]);

describe("the autocomplete popup", () => {
  it("lists the suggestions under their kind, the highlighted one with its uses, then its keys", () => {
    const { view, list } = writing([...SPEECHES, cue("|")]);
    expect(list.hidden).toBe(true);
    typeIn(view, "ma");
    expect(list.hidden).toBe(false);
    expect(list.getAttribute("role")).toBe("listbox");
    expect(list.getAttribute("aria-label")).toBe("Character");
    expect(rowsOf(list)).toEqual([
      ["completion-title", ["Character"], null, null],
      ["completion-option", ["MARA", "used 2×"], "option", "true"],
      ["completion-option", ["MAYA"], "option", "false"],
      ["completion-keys", ["Enter accepts · ↑↓ choose · Esc"], null, null],
    ]);
    press(view, "ArrowDown");
    expect(rowsOf(list).slice(1, 3)).toEqual([
      ["completion-option", ["MARA"], "option", "false"],
      ["completion-option", ["MAYA", "used 1×"], "option", "true"],
    ]);
  });

  it("notes no uses for a suggestion the script has not used yet", () => {
    const { view, list } = writing([heading("|")]);
    typeIn(view, "i");
    expect(chosenOf(list).textContent).toBe("INT.");
    expect(chosenOf(list).querySelector("i")).toBeNull();
  });

  it("leaves the list as it is for an update that changes nothing it shows, so a screen reader hears nothing new", () => {
    const { view, list } = writing([...SPEECHES, cue("|")]);
    typeIn(view, "ma");
    const named = view.dom.getAttribute("aria-activedescendant");
    const drawn = chosenOf(list);
    view.dispatch(view.state.tr.setMeta("unrelated", true));
    expect(view.dom.getAttribute("aria-activedescendant")).toBe(named);
    expect(chosenOf(list)).toBe(drawn);
  });

  it("names its highlighted option as the script's active descendant, in the list the script controls", () => {
    const { view, list } = writing([...SPEECHES, cue("|")]);
    typeIn(view, "ma");
    expect(view.dom.getAttribute("aria-controls")).toBe("completion");
    expect(list.id).toBe("completion");
    const named = () =>
      document.getElementById(view.dom.getAttribute("aria-activedescendant") ?? "");
    expect(named()).toBe(chosenOf(list));
    expect(named()?.textContent).toBe("MARAused 2×");
    press(view, "ArrowDown");
    expect(named()).toBe(chosenOf(list));
    expect(named()?.textContent).toBe("MAYAused 1×");
  });

  it("names an option only once it is in the page, so a screen reader finds it", () => {
    const { view } = writing([...SPEECHES, cue("|")]);
    const found: (HTMLElement | null)[] = [];
    const setAttribute = view.dom.setAttribute.bind(view.dom);
    vi.spyOn(view.dom, "setAttribute").mockImplementation((name, value) => {
      if (name === "aria-activedescendant") found.push(document.getElementById(value));
      setAttribute(name, value);
    });
    typeIn(view, "ma");
    press(view, "ArrowDown");
    expect(found.map((option) => option?.textContent)).toEqual(["MARAused 2×", "MAYAused 1×"]);
  });

  it("names each list's options anew, so a screen reader hears a narrowed list's first option", () => {
    const { view } = writing([...SPEECHES, cue("MAX"), dialogue("Yes."), cue("|")]);
    typeIn(view, "m");
    const first = view.dom.getAttribute("aria-activedescendant");
    typeIn(view, "a");
    const narrowed = view.dom.getAttribute("aria-activedescendant");
    typeIn(view, "y");
    const again = view.dom.getAttribute("aria-activedescendant");
    expect(new Set([first, narrowed, again]).size).toBe(3);
  });

  it("closes on Esc, taking its names from the script and hiding the ghost", () => {
    const { view, list, ghost } = writing([...SPEECHES, cue("|")]);
    typeIn(view, "ma");
    expect(ghost.hidden).toBe(false);
    expect(press(view, "Escape").defaultPrevented).toBe(true);
    expect(list.hidden).toBe(true);
    expect(ghost.hidden).toBe(true);
    expect(view.dom.hasAttribute("aria-controls")).toBe(false);
    expect(view.dom.hasAttribute("aria-activedescendant")).toBe(false);
  });

  it("closing takes only its own names from the script", () => {
    const { view } = writing([...SPEECHES, cue("|")]);
    typeIn(view, "ma");
    view.dom.setAttribute("aria-controls", "spelling-menu");
    view.dom.setAttribute("aria-activedescendant", "spelling-1-0");
    press(view, "Escape");
    expect(view.dom.getAttribute("aria-controls")).toBe("spelling-menu");
    expect(view.dom.getAttribute("aria-activedescendant")).toBe("spelling-1-0");
  });

  it("closes when the script loses focus", () => {
    const { view, list } = writing([...SPEECHES, cue("|")]);
    typeIn(view, "ma");
    view.dom.dispatchEvent(new FocusEvent("blur"));
    expect(list.hidden).toBe(true);
    expect(popupOf(view.state)).toBeNull();
  });

  it("writes an option clicked, and pressing one leaves focus and the caret in the script", () => {
    const { view, list } = writing([...SPEECHES, cue("|")]);
    typeIn(view, "ma");
    const maya = list.querySelector('[data-index="1"]') as HTMLElement;
    const pressed = new MouseEvent("mousedown", { bubbles: true, cancelable: true });
    maya.firstElementChild?.dispatchEvent(pressed);
    expect(pressed.defaultPrevented).toBe(true);
    maya.firstElementChild?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect(show(view.state).at(-1)).toEqual(cue("MAYA|"));
    expect(list.hidden).toBe(true);
  });

  it("writes nothing for an option clicked while Tir holds the script", () => {
    const { view, list } = writing([...SPEECHES, cue("|")]);
    typeIn(view, "ma");
    view.setProps({ editable: () => false });
    const maya = list.querySelector('[data-index="1"]') as HTMLElement;
    maya.firstElementChild?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect(show(view.state).at(-1)).toEqual(cue("ma|"));
  });

  it("a click outside the options writes nothing", () => {
    const { view, list } = writing([...SPEECHES, cue("|")]);
    typeIn(view, "ma");
    list.firstElementChild?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect(show(view.state).at(-1)).toEqual(cue("ma|"));
    expect(list.hidden).toBe(false);
  });

  it("shows the rest of the highlighted suggestion after the caret, hidden from screen readers", () => {
    const { view, ghost } = writing([...SPEECHES, cue("|")]);
    expect(ghost.hidden).toBe(true);
    typeIn(view, "ma");
    expect(ghost.textContent).toBe("RA");
    expect(ghost.getAttribute("aria-hidden")).toBe("true");
    press(view, "ArrowDown");
    expect(ghost.textContent).toBe("YA");
  });

  it("dresses the ghost in the bold, italics and underline of the text it continues", () => {
    const formatted = { bold: [[0, 1]], italic: [[0, 1]], underline: [[0, 1]] } as const;
    const { view, ghost } = writing([...SPEECHES, cue("M|", formatted)]);
    typeIn(view, "a");
    expect([ghost.style.fontWeight, ghost.style.fontStyle, ghost.style.textDecoration]).toEqual([
      "700",
      "italic",
      "underline",
    ]);
    press(view, "Escape");
    view.dispatch(view.state.tr.delete(view.state.selection.from - 2, view.state.selection.from));
    typeIn(view, "ma");
    expect([ghost.style.fontWeight, ghost.style.fontStyle, ghost.style.textDecoration]).toEqual([
      "",
      "",
      "",
    ]);
  });

  it("dresses the ghost in the formats waiting at the caret", () => {
    const { view, ghost } = writing([...SPEECHES, cue("|")]);
    const bold = schema.marks.bold as NonNullable<typeof schema.marks.bold>;
    const tr = view.state.tr.insertText("ma");
    tr.setStoredMarks([bold.create()]);
    view.dispatch(tr);
    expect(ghost.style.fontWeight).toBe("700");
  });

  it("dresses the ghost as the text at the caret, not as the text before the part being typed", () => {
    const { view, ghost } = writing([
      heading("INT. HOUSE - DAY"),
      heading("INT. |", { bold: [[0, 5]] }),
    ]);
    view.dispatch(view.state.tr.insert(view.state.selection.from, schema.text("H")));
    expect(ghost.textContent).toBe("OUSE");
    expect(ghost.style.fontWeight).toBe("");
  });

  it("sits outside the editable element: the ghost in the script, the list in its frame", () => {
    const { view, frame, script, list, ghost } = writing([...SPEECHES, cue("|")]);
    typeIn(view, "ma");
    expect(view.dom.contains(ghost)).toBe(false);
    expect(view.dom.contains(list)).toBe(false);
    expect(ghost.parentElement).toBe(script);
    expect(list.parentElement).toBe(frame);
  });

  it("measures the caret before drawing, so the page is laid out once for it", () => {
    const { view, measured } = writing([...SPEECHES, cue("|")]);
    typeIn(view, "ma");
    expect(measured).toEqual([{ pos: view.state.selection.from, side: -1, options: 0 }]);
  });

  describe("goes", () => {
    it("below the caret's line, from its column, in its frame", () => {
      const { view, list } = writing([...SPEECHES, cue("|")]);
      typeIn(view, "ma");
      const lineTop = (205 + 221 - ROW_PX) / 2;
      expect(placeOf(list)).toEqual([`${300 - 10}px`, `${lineTop + ROW_PX + 4 - 20}px`]);
    });

    it("above the line when only that fits above the status bar", () => {
      const { view, list } = writing([...SPEECHES, cue("|")], { statusBarTop: 340 });
      typeIn(view, "ma");
      const lineTop = (205 + 221 - ROW_PX) / 2;
      expect(list.style.top).toBe(`${lineTop - 4 - 120 - 20}px`);
    });

    it("on the side with more room when neither holds it, no taller than that", () => {
      const { view, list, relayout } = writing([...SPEECHES, cue("|")], {
        coords: { left: 300, top: 100, bottom: 116 },
        statusBarTop: 225,
      });
      typeIn(view, "ma");
      expect(list.style.top).toBe(`${100 + ROW_PX + 4 - 20}px`);
      expect(list.style.maxHeight).toBe(`${225 - (100 + ROW_PX + 4)}px`);
      relayout({ statusBarTop: 200 });
      placePopup(view);
      expect(list.style.top).toBe("-20px");
      expect(list.style.maxHeight).toBe("96px");
      relayout({ statusBarTop: 800 });
      placePopup(view);
      expect(list.style.top).toBe(`${100 + ROW_PX + 4 - 20}px`);
      expect(list.style.maxHeight).toBe("");
    });

    it("without its title and key hint with less than 130 px of room, and with them again given more", () => {
      const below = 100 + ROW_PX + 4;
      const { view, list, relayout } = writing([...SPEECHES, cue("|")], {
        coords: { left: 300, top: 100, bottom: 116 },
        list: { width: 200, height: 200 },
        statusBarTop: below + 130,
      });
      typeIn(view, "ma");
      expect([list.style.maxHeight, list.classList.contains("short")]).toEqual(["130px", false]);
      relayout({ statusBarTop: below + 129 });
      placePopup(view);
      expect([list.style.maxHeight, list.classList.contains("short")]).toEqual(["129px", true]);
      relayout({ statusBarTop: 800 });
      placePopup(view);
      expect([list.style.maxHeight, list.classList.contains("short")]).toEqual(["", false]);
    });

    it("no higher than the top bar's foot", () => {
      const { view, list } = writing([...SPEECHES, cue("|")], {
        coords: { left: 300, top: 160, bottom: 176 },
        statusBarTop: 240,
        topBarHeight: 52,
      });
      typeIn(view, "ma");
      expect(list.style.top).toBe(`${52 - 20}px`);
      expect(list.style.maxHeight).toBe(`${160 - 4 - 52}px`);
    });

    it("above the line when it just fits, and below when it just does not", () => {
      const lineTop = (205 + 221 - ROW_PX) / 2;
      const fitsBelow = writing([...SPEECHES, cue("|")], {
        statusBarTop: lineTop + ROW_PX + 4 + 120,
      });
      typeIn(fitsBelow.view, "ma");
      expect(fitsBelow.list.style.top).toBe(`${lineTop + ROW_PX + 4 - 20}px`);
      document.body.replaceChildren();
      const fitsAbove = writing([...SPEECHES, cue("|")], {
        coords: { left: 300, top: 124, bottom: 140 },
        statusBarTop: 200,
      });
      typeIn(fitsAbove.view, "ma");
      expect(fitsAbove.list.style.top).toBe(`${-20}px`);
    });

    it("below the line down to the window's bottom in focus mode, which hides the status bar", () => {
      document.body.classList.add("focus");
      const lineTop = (205 + 221 - ROW_PX) / 2;
      const fitsBelow = writing([...SPEECHES, cue("|")], {
        statusBarTop: 340,
        windowHeight: lineTop + ROW_PX + 4 + 120,
      });
      typeIn(fitsBelow.view, "ma");
      expect(fitsBelow.list.style.top).toBe(`${lineTop + ROW_PX + 4 - 20}px`);
      document.body.replaceChildren();
      const fitsAbove = writing([...SPEECHES, cue("|")], {
        statusBarTop: 340,
        windowHeight: lineTop + ROW_PX + 4 + 119,
      });
      typeIn(fitsAbove.view, "ma");
      expect(fitsAbove.list.style.top).toBe(`${lineTop - 4 - 120 - 20}px`);
    });

    it("left of the caret's column when the window ends first, but never past its left edge", () => {
      const { view, list, relayout } = writing([...SPEECHES, cue("|")], { windowWidth: 400 });
      typeIn(view, "ma");
      expect(list.style.left).toBe(`${400 - 200 - 4 - 10}px`);
      relayout({ windowWidth: 504 });
      placePopup(view);
      expect(list.style.left).toBe(`${300 - 10}px`);
      relayout({ windowWidth: 150 });
      placePopup(view);
      expect(list.style.left).toBe("-10px");
    });
  });

  it("keeps the highlighted row in view as the arrows pass the rows shown, scrolling no further than that", () => {
    const { view, list } = writing([heading("INT. HOUSE -|")]);
    const scroller = list.querySelector(".completion-options") as HTMLElement;
    const ROW = 32;
    Object.defineProperty(scroller, "clientHeight", { get: () => 5 * ROW });
    vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(ROW);
    vi.spyOn(HTMLElement.prototype, "offsetTop", "get").mockImplementation(function (
      this: HTMLElement,
    ) {
      return [...scroller.children].indexOf(this) * ROW;
    });
    typeIn(view, " ");
    const rows = list.querySelectorAll('[role="option"]').length;
    expect(rows).toBe(9);
    const scrolledAfter = (key: string, times: number) => {
      for (let i = 0; i < times; i++) press(view, key);
      return scroller.scrollTop / ROW;
    };
    expect(scroller.scrollTop).toBe(0);
    expect(scrolledAfter("ArrowDown", 4)).toBe(0);
    expect(scrolledAfter("ArrowDown", 1)).toBe(1);
    expect(scrolledAfter("ArrowDown", 3)).toBe(4);
    expect(scrolledAfter("ArrowUp", 4)).toBe(4);
    expect(scrolledAfter("ArrowUp", 1)).toBe(3);
    expect(scrolledAfter("ArrowDown", 6)).toBe(0);
    expect(scrolledAfter("ArrowUp", 1)).toBe(4);
  });

  it("puts the ghost at the caret in the script's own coordinates, which the zoom scales", () => {
    const { view, ghost, list } = writing([...SPEECHES, cue("|")], {
      script: { left: 100, top: 50, width: 1632 },
    });
    typeIn(view, "ma");
    const row = ROW_PX * 2;
    const lineTop = (205 + 221 - row) / 2;
    expect(placeOf(ghost)).toEqual([`${(300 - 100) / 2}px`, `${(lineTop - 50) / 2}px`]);
    expect(placeOf(list)).toEqual([`${300 - 10}px`, `${lineTop + row + 4 - 20}px`]);
  });

  it("counts a script not yet laid out as at 100%", () => {
    const { view, ghost, list } = writing([...SPEECHES, cue("|")], {
      script: { left: 100, top: 50, width: 0 },
      scriptAtFullSize: 0,
    });
    typeIn(view, "ma");
    const lineTop = (205 + 221 - ROW_PX) / 2;
    expect(placeOf(ghost)).toEqual([`${300 - 100}px`, `${lineTop - 50}px`]);
    expect(list.style.top).toBe(`${lineTop + ROW_PX + 4 - 20}px`);
  });

  it("moves with placePopup to the caret's place in the layout now, as after a zoom", () => {
    const { view, list, ghost, relayout, measured } = writing([...SPEECHES, cue("|")]);
    placePopup(view);
    expect(measured).toEqual([]);
    typeIn(view, "ma");
    relayout({ coords: { left: 320, top: 405, bottom: 421 }, frame: { left: 0, top: 0 } });
    placePopup(view);
    const lineTop = (405 + 421 - ROW_PX) / 2;
    expect(placeOf(list)).toEqual(["320px", `${lineTop + ROW_PX + 4}px`]);
    expect(placeOf(ghost)).toEqual([`${320 - 100}px`, `${lineTop - 50}px`]);
    press(view, "Escape");
    const left = measured.length;
    placePopup(view);
    expect(measured.length).toBe(left);
  });

  it("gives way to the popup of a new state, leaving the script no stale names", () => {
    const { view, frame } = writing([...SPEECHES, cue("|")]);
    typeIn(view, "ma");
    view.updateState(stateOf([...SPEECHES, cue("|")]));
    expect(frame.querySelectorAll("#completion")).toHaveLength(1);
    expect(frame.querySelectorAll(".completion-ghost")).toHaveLength(1);
    expect(view.dom.hasAttribute("aria-controls")).toBe(false);
    expect(view.dom.hasAttribute("aria-activedescendant")).toBe(false);
  });
});

describe("the autocomplete popup's state", () => {
  it("lists at most ten suggestions", () => {
    const names = Array.from({ length: 12 }, (_, i) => `MA${String.fromCharCode(65 + i)}`);
    const state = type(
      stateOf([...names.flatMap((name) => [cue(name), dialogue("Hi.")]), cue("|")]),
      "ma",
    );
    expect(popupOf(state)?.options.map((option) => option.text)).toEqual(names.slice(0, 10));
  });

  it("closes for composed input, so nothing near the caret changes while a composition is under way", () => {
    const open = type(stateOf([...SPEECHES, cue("|")]), "ma");
    expect(popupOf(open)).not.toBeNull();
    const composed = apply(open, open.tr.insertText("r").setMeta("composition", 1));
    expect(popupOf(composed)).toBeNull();
  });

  it("forgets a cue deleted from the script", () => {
    const state = stateOf([...SPEECHES, cue("|")]);
    const deleted = apply(state, state.tr.delete(0, elementStart(state.doc, 2)));
    expect(popupOf(type(deleted, "ma"))?.options).toEqual([
      { text: "MARA", uses: 1 },
      { text: "MAYA", uses: 1 },
    ]);
  });
});
