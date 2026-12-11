import { TextSelection } from "prosemirror-state";
import { describe, expect, it } from "vitest";
import type { Clipping } from "../core/clipping.ts";
import { action, cue, dialogue, heading } from "../core/fixtures/scripts.ts";
import { clippingOf, cut, paste } from "./clipboard.ts";
import {
  apply,
  clickWithoutMovingTheCaret,
  press,
  run,
  show,
  stateOf,
  type,
} from "./editor-harness.ts";
import { findNext, findStatus, replaceAll, setFindQuery } from "./find.ts";
import { sceneRange, toggleSceneFocus } from "./scene-focus.ts";

describe("scene focus", () => {
  it("limits Find and Replace All, restoring full-draft results when leaving", () => {
    let state = stateOf([
      heading("INT. HALL - DAY"),
      action("Lamp."),
      heading("INT. OFFICE - DAY"),
      action("|Lamp, lamp."),
      heading("EXT. STREET - DAY"),
      action("Lamp."),
    ]);
    state = run(state, setFindQuery({ text: "lamp", matchCase: false, wholeWord: true }));
    state = run(state, toggleSceneFocus);
    expect(findStatus(state)?.count).toBe(2);
    state = run(run(state, findNext), findNext);
    expect(state.selection.$head.index(0)).toBe(3);
    state = run(state, replaceAll("Light"));
    expect(show(state).filter((el) => el.type === "action")).toEqual([
      action("Lamp."),
      action("{Light}, Light."),
      action("Lamp."),
    ]);
    expect(findStatus(run(state, toggleSceneFocus))?.count).toBe(2);
  });

  it("keeps Select All and a backwards extension inside the scene", () => {
    let state = run(
      stateOf([heading("Before"), heading("Current"), action("Ke|ep it."), heading("After")]),
      toggleSceneFocus,
    );
    expect(clippingOf(press(state, "Ctrl-a").state)?.elements).toEqual([
      heading("Current"),
      action("Keep it."),
    ]);
    state = apply(
      state,
      state.tr.setSelection(TextSelection.create(state.doc, state.selection.head, 1)),
    );
    expect(show(state)).toEqual([
      heading("Before"),
      heading("{Current"),
      action("Ke}ep it."),
      heading("After"),
    ]);
  });

  it("retargets to a new heading and exits before undoing or redoing hidden changes", () => {
    let state = stateOf([
      heading("Before"),
      action("{Word}"),
      heading("Current"),
      action("Next"),
      action("Keep it."),
      heading("After"),
    ]);
    state = press(state, "Ctrl-b").state;
    const pos = [0, 1, 2].reduce((at, i) => at + state.doc.child(i).nodeSize, 1);
    const focusMiddle = () => {
      state = apply(state, state.tr.setSelection(TextSelection.create(state.doc, pos)));
      state = run(state, toggleSceneFocus);
    };
    focusMiddle();
    state = press(state, "Ctrl-z").state;
    expect(sceneRange(state)).toBeNull();
    expect(show(state)[1]).toEqual(action("{Word}"));
    focusMiddle();
    state = press(state, "Ctrl-Shift-z").state;
    expect(sceneRange(state)).toBeNull();
    expect(state.doc.child(1).firstChild?.marks[0]?.type.name).toBe("bold");
    focusMiddle();
    state = press(state, "Ctrl-1").state;
    expect(clippingOf(press(state, "Ctrl-a").state)?.elements).toEqual([
      heading("Next"),
      action("Keep it."),
    ]);
  });

  it("does not enter before the first heading or let a boundary edit join hidden text", () => {
    const before = stateOf([action("|Preface"), heading("Current")]);
    expect(toggleSceneFocus(before)).toBe(false);
    let state = run(
      stateOf([heading("Before"), action("Earlier"), heading("|Current"), heading("After")]),
      toggleSceneFocus,
    );
    const boundary = state.selection.head;
    state = apply(state, state.tr.delete(boundary - 2, boundary));
    expect(show(state)).toEqual([
      heading("Before"),
      action("Earlier"),
      heading("|Current"),
      heading("After"),
    ]);
  });

  it("undoes a cut that restores the following scene outside the focused one", () => {
    let state = run(
      stateOf([heading("Keep"), action("Stay."), heading("{Return"), action("Speak.}")]),
      cut,
    );
    state = apply(state, state.tr.setSelection(TextSelection.create(state.doc, 1)));
    state = run(state, toggleSceneFocus);
    state = press(state, "Ctrl-z").state;
    expect(sceneRange(state)).toBeNull();
    expect(show(state)).toEqual([
      heading("Keep"),
      action("Stay."),
      heading("{Return"),
      action("Speak.}"),
    ]);
  });

  it("does not paste a speech into the preceding scene from the focused heading", () => {
    const scene = [heading("Before"), action("Wait"), heading("|Current"), action("Stay")];
    const state = run(stateOf(scene), toggleSceneFocus);
    const pasted = run(
      state,
      paste({ elements: [cue("ELLIS"), dialogue("Go.")], openStart: false, openEnd: false }),
    );
    expect(show(pasted)).toEqual(scene);
    expect(sceneRange(pasted)).not.toBeNull();
  });

  it("leaves the caret with the text when Enter is at the start of another of the scene's elements", () => {
    const state = run(
      stateOf([heading("Before"), heading("Current"), action("|Stay")]),
      toggleSceneFocus,
    );
    expect(show(press(state, "Enter").state)).toEqual([
      heading("Before"),
      heading("Current"),
      action(""),
      action("|Stay"),
    ]);
  });

  it("starts writing in the new blank heading when Enter is at the focused heading's start", () => {
    let state = run(
      stateOf([heading("Before"), heading("|Current"), action("Stay")]),
      toggleSceneFocus,
    );
    state = press(state, "Enter").state;
    expect(show(state)).toEqual([
      heading("Before"),
      heading("|"),
      heading("Current"),
      action("Stay"),
    ]);
    expect(sceneRange(state)).toEqual({ from: 8, to: 10 });
  });

  it("copies a selected one-heading scene as a whole element", () => {
    const current = heading("INT. OFFICE - DAY", { pageBreakBefore: true });
    const state = run(
      stateOf([heading("Before"), { ...current, text: `|${current.text}` }, heading("After")]),
      toggleSceneFocus,
    );
    expect(clippingOf(press(state, "Ctrl-a").state)).toEqual({
      elements: [current],
      openStart: false,
      openEnd: false,
    });
  });

  it("copies, cuts and pastes over a scene of one empty heading only after Select All", () => {
    const script = [heading("Before"), heading("|", { pageBreakBefore: true }), heading("After")];
    const caret = run(stateOf(script), toggleSceneFocus);
    expect(clippingOf(caret)).toBeNull();
    expect(cut(caret)).toBe(false);
    const all = press(caret, "Ctrl-a").state;
    const clipping = clippingOf(all);
    expect(clipping).toEqual({
      elements: [heading("", { pageBreakBefore: true })],
      openStart: false,
      openEnd: false,
    });
    for (const count of [1, 2, 3] as const) {
      expect(
        clippingOf(clickWithoutMovingTheCaret(all, all.selection.head, count)),
        `click count ${count}`,
      ).toBeNull();
    }
    const replacement = { elements: [heading("Replacement")], openStart: false, openEnd: false };
    expect(show(run(all, paste(replacement)))).toEqual([
      heading("Before"),
      heading("Replacement|"),
      heading("After"),
    ]);
    const removed = run(all, cut);
    expect(show(removed)).toEqual([heading("Before"), heading("|After")]);
    const restored = press(removed, "Ctrl-z").state;
    expect(show(restored)).toEqual(script);
    expect(clippingOf(restored)).toEqual(clipping);
  });

  it("clears Select All when a click at the page boundary resolves to the same empty heading", () => {
    const focused = run(stateOf([heading("|", { pageBreakBefore: true })]), toggleSceneFocus);
    const all = press(focused, "Ctrl-a").state;
    expect(cut(clickWithoutMovingTheCaret(all, all.doc.content.size))).toBe(false);
  });

  it("does not transfer Select All to the next empty scene when the selected heading is deleted", () => {
    const focused = run(
      stateOf([heading("|"), heading("", { pageBreakBefore: true })]),
      toggleSceneFocus,
    );
    const all = run(press(focused, "Ctrl-a").state, toggleSceneFocus);
    const { head } = all.selection;
    const next = apply(all, all.tr.delete(head - 1, head + 1));
    expect(show(next)).toEqual([heading("|", { pageBreakBefore: true })]);
    expect(cut(next)).toBe(false);
  });

  it("keeps only Select All's whole heading and break after Replace All", () => {
    const on = run(
      stateOf([
        heading("Before"),
        heading("{INT. ROOM - DAY}", { pageBreakBefore: true }),
        heading("After"),
      ]),
      toggleSceneFocus,
    );
    const found = run(on, setFindQuery({ text: "ROOM", matchCase: true, wholeWord: true }, false));
    const replaceRoom = replaceAll("HALLWAY");
    const selected = heading("INT. HALLWAY - DAY");
    expect(clippingOf(run(press(found, "Ctrl-a").state, replaceRoom))).toEqual({
      elements: [{ ...selected, pageBreakBefore: true }],
      openStart: false,
      openEnd: false,
    });
    expect(clippingOf(run(found, replaceRoom))).toEqual({
      elements: [selected],
      openStart: true,
      openEnd: true,
    });
  });

  it("keeps a focused heading and its break when its whole text is cut, deleted or typed over", () => {
    const current = heading("{INT. OFFICE - DAY}", { pageBreakBefore: true });
    const state = run(stateOf([heading("Before"), current, heading("After")]), toggleSceneFocus);
    const left = heading("|", { pageBreakBefore: true });
    expect(show(run(state, cut))).toEqual([heading("Before"), left, heading("After")]);
    for (const key of ["Backspace", "Delete"]) {
      expect(show(press(state, key).state), key).toEqual([
        heading("Before"),
        left,
        heading("After"),
      ]);
    }
    expect(show(type(state, "I"))).toEqual([
      heading("Before"),
      heading("I|", { pageBreakBefore: true }),
      heading("After"),
    ]);
  });

  it("keeps Select All's whole scene through formatting and Undo, pasting it back without repeats", () => {
    const blank = action("", { pageBreakBefore: true });
    const all = press(
      run(
        stateOf([heading("Before"), heading("|Current"), action("Stay."), blank, heading("After")]),
        toggleSceneFocus,
      ),
      "Ctrl-a",
    ).state;
    const clipping = clippingOf(all) as Clipping;
    expect(clipping.elements).toEqual([heading("Current"), action("Stay."), blank]);
    expect(clippingOf(press(all, "Ctrl-b").state)?.elements.at(-1)).toEqual(blank);
    for (const state of [all, press(type(all, "x"), "Ctrl-z").state]) {
      expect(show(run(state, paste(clipping)))).toEqual([
        heading("Before"),
        heading("Current"),
        action("Stay."),
        { ...blank, text: "|" },
        heading("After"),
      ]);
    }
  });
});
