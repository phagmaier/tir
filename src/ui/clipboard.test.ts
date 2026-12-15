import { AllSelection, type EditorState, TextSelection } from "prosemirror-state";
import type { EditorView } from "prosemirror-view";
import { describe, expect, test, vi } from "vitest";
import { type Clipping, clippingFromFountain } from "../core/clipping.ts";
import {
  action,
  cue,
  dialogue,
  heading,
  paren,
  shot,
  textPiece,
  transition,
  wholeElements,
} from "../core/fixtures/scripts.ts";
import type { Element } from "../core/model.ts";
import { popupOf } from "./autocomplete.ts";
import { clipboard } from "./clipboard.ts";
import { cut, deleteAcross, paste } from "./clipping-edits.ts";
import {
  apply,
  belowTheLastElement,
  betweenElementsBefore,
  press,
  run,
  show,
  stateOf,
  type,
  typeEach,
} from "./editor-harness.ts";
import { fromDocument } from "./editor-model.ts";
import { clippingOf } from "./selection-reach.ts";

const selectAll = (state: EditorState) =>
  apply(state, state.tr.setSelection(new AllSelection(state.doc)));

describe("copying takes", () => {
  test.each<[string, EditorState, Clipping | null]>([
    [
      "text, from within an element",
      stateOf([action("The {old} door.")]),
      textPiece(action("old")),
    ],
    [
      "text, from all of an element's text, without its formats",
      stateOf([cue("{MARA}", { dual: true })]),
      textPiece(cue("MARA")),
    ],
    [
      "whole elements, with their formats",
      stateOf([
        heading("{INT. HOUSE - DAY", { pageBreakBefore: true }),
        action("Dark.}", { centred: true }),
      ]),
      wholeElements(
        heading("INT. HOUSE - DAY", { pageBreakBefore: true }),
        action("Dark.", { centred: true }),
      ),
    ],
    [
      "parts of elements, the end part without its start's break",
      stateOf([
        action("Rain f{alls.", { centred: true, pageBreakBefore: true }),
        cue("MA}RA", { dual: true }),
      ]),
      {
        elements: [action("alls.", { centred: true }), cue("MA", { dual: true })],
        openStart: true,
        openEnd: true,
      },
    ],
    [
      "nothing of an element the selection only leaves from its end",
      stateOf([action("Rain.{"), cue("MA}RA")]),
      { elements: [cue("MA")], openStart: false, openEnd: true },
    ],
    [
      "nothing of an element the selection only reaches the start of",
      stateOf([cue("{MARA"), dialogue("Hi."), action("}Rain.")]),
      wholeElements(cue("MARA"), dialogue("Hi.")),
    ],
    [
      "a parenthetical whole from just after its (",
      stateOf([paren("({quietly)"), dialogue("Hi.}")]),
      wholeElements(paren("(quietly)"), dialogue("Hi.")),
    ],
    [
      "a parenthetical whole up to just before its )",
      stateOf([cue("{MARA"), paren("(quietly})")]),
      wholeElements(cue("MARA"), paren("(quietly)")),
    ],
    [
      "every element, with select all",
      selectAll(stateOf([heading("INT. HOUSE - DAY|"), action("Dark.")])),
      wholeElements(heading("INT. HOUSE - DAY"), action("Dark.")),
    ],
    [
      "a trailing blank with Select All",
      selectAll(stateOf([action("Rain.|"), dialogue("")])),
      wholeElements(action("Rain."), dialogue("")),
    ],
    [
      "a blank at the start but not the end",
      stateOf([action("{"), cue("}")]),
      wholeElements(action("")),
    ],
    [
      "only the whole element between two untouched ends",
      stateOf([action("Rain.{"), cue("MARA"), dialogue("}Wait.")]),
      wholeElements(cue("MARA")),
    ],
    [
      "nothing, from only the break between two elements",
      stateOf([action("Rain.{"), action("}Wind.")]),
      null,
    ],
  ])("%s", (_name, state, expected) => {
    expect(clippingOf(state)).toEqual(expected);
  });
});

const pasted = (before: readonly Element[], clipping: Clipping) =>
  show(run(stateOf(before), paste(clipping)));

test.each<[string, Clipping, Element[]]>([
  ["text continues", textPiece(action("Wind")), [action("Rain.Wind|"), cue("MARA")]],
  ["elements follow", wholeElements(cue("TEO")), [action("Rain."), cue("TEO|"), cue("MARA")]],
])(
  "pasted at a caret a double-click leaves between elements, %s the element above",
  (_name, clipping, after) => {
    const state = stateOf([action("Ra|in."), cue("MARA")]);
    const between = apply(state, state.tr.setSelection(betweenElementsBefore(state.doc, 1)));
    expect(show(run(between, paste(clipping)))).toEqual(after);
  },
);

test("pasted below the last paragraph, where a double-click leaves the caret, text continues it", () => {
  const state = stateOf([action("Ra|in.")]);
  const below = apply(state, state.tr.setSelection(belowTheLastElement(state.doc)));
  expect(show(run(below, paste(textPiece(action("Wind")))))).toEqual([action("Rain.Wind|")]);
});

describe("typing at a caret between elements, where a double-click in the margin leaves it", () => {
  const bell = (text: string) => action(text, { italic: [[9, 15]] });
  const script = [bell("The bell rings."), cue("MARA")];
  const typedBefore = (index: number) => {
    const state = stateOf([bell("|The bell rings."), cue("MARA")]);
    const caret = apply(state, state.tr.setSelection(betweenElementsBefore(state.doc, index)));
    return typeEach(caret, "Gust");
  };

  test("continues the element above, as typing at its end does", () => {
    const atItsEnd = typeEach(stateOf([bell("The bell rings.|"), cue("MARA")]), "Gust");
    const between = typedBefore(1);
    expect(show(between)).toEqual([
      action("The bell rings.Gust|", { italic: [[9, 19]] }),
      cue("MARA"),
    ]);
    expect(between.doc.eq(atItsEnd.doc)).toBe(true);
    expect(fromDocument(press(between, "Ctrl-z").state.doc)).toEqual(script);
  });

  test("continues the last element when the caret is below every element", () => {
    expect(show(typedBefore(2))).toEqual([script[0], cue("MARAGust|")]);
  });

  test("starts the first element when the caret is above every element", () => {
    expect(show(typedBefore(0))).toEqual([
      action("Gust|The bell rings.", { italic: [[13, 19]] }),
      cue("MARA"),
    ]);
  });
});

describe("pasting text puts it in at the caret, as typing does", () => {
  test.each<[string, Element[], Clipping, Element[]]>([
    [
      "in the element there, which keeps its type",
      [cue("MA|")],
      textPiece(action("RA")),
      [cue("MARA|")],
    ],
    [
      "with its own styles",
      [action("The | door.")],
      textPiece(action("old", { italic: [[0, 3]] })),
      [action("The old| door.", { italic: [[4, 7]] })],
    ],
    [
      "in place of a selection",
      [action("The {red} door.")],
      textPiece(action("old")),
      [action("The old| door.")],
    ],
    [
      "in place of a selection across elements, joining them as typing does",
      [action("Ra{in."), cue("MA}RA")],
      textPiece(action("x")),
      [action("Rax|RA")],
    ],
  ])("%s", (_name, before, clipping, after) => {
    expect(pasted(before, clipping)).toEqual(after);
  });
});

describe("pasting elements puts them in whole, with their types", () => {
  const speech = wholeElements(cue("MARA"), dialogue("Hi."));
  test.each<[string, Element[], Clipping, Element[]]>([
    [
      "in place of an empty element",
      [action("Rain."), action("|")],
      speech,
      [action("Rain."), cue("MARA"), dialogue("Hi.|")],
    ],
    [
      "in place of an empty parenthetical",
      [cue("TEO"), paren("(|)")],
      speech,
      [cue("TEO"), cue("MARA"), dialogue("Hi.|")],
    ],
    [
      "before an element, from its start",
      [action("|Rain.")],
      wholeElements(heading("INT. HOUSE - DAY")),
      [heading("INT. HOUSE - DAY|"), action("Rain.")],
    ],
    [
      "after an element, from its end",
      [action("Rain.|")],
      speech,
      [action("Rain."), cue("MARA"), dialogue("Hi.|")],
    ],
    [
      "after a parenthetical, from before its )",
      [paren("(quietly|)")],
      wholeElements(dialogue("Hi.")),
      [paren("(quietly)"), dialogue("Hi.|")],
    ],
    [
      "inside an element's text, splitting it as Enter does",
      [action("Rain| falls.", { centred: true, pageBreakBefore: true })],
      wholeElements(shot("CLOSE ON MARA")),
      [
        action("Rain", { centred: true, pageBreakBefore: true }),
        shot("CLOSE ON MARA|"),
        action(" falls.", { centred: true }),
      ],
    ],
    [
      "in place of a selection within an element",
      [action("Rain {and wind} falls.")],
      wholeElements(shot("CLOSE ON MARA")),
      [action("Rain "), shot("CLOSE ON MARA|"), action(" falls.")],
    ],
    [
      "in place of whole elements",
      [action("Rain."), cue("{MARA"), dialogue("Hi.}"), action("Wind.")],
      wholeElements(cue("TEO"), dialogue("No.")),
      [action("Rain."), cue("TEO"), dialogue("No.|"), action("Wind.")],
    ],
    [
      "between what a selection leaves of two elements, each keeping its type",
      [action("Rain {falls."), cue("MA}RA")],
      wholeElements(shot("CLOSE ON MARA")),
      [action("Rain "), shot("CLOSE ON MARA|"), cue("RA")],
    ],
  ])("%s", (_name, before, clipping, after) => {
    expect(pasted(before, clipping)).toEqual(after);
  });

  test("in place of everything, with select all", () => {
    const all = selectAll(stateOf([heading("INT.|"), action("Dark.")]));
    expect(show(run(all, paste(speech)))).toEqual([cue("MARA"), dialogue("Hi.|")]);
  });

  test.each<[string, Element[], Clipping, Element[]]>([
    [
      "an open start takes the receiving type even before the first letter",
      [cue("|TEO")],
      { elements: [action("alls."), dialogue("Go.")], openStart: true, openEnd: false },
      [cue("alls."), dialogue("Go.|"), cue("TEO")],
    ],
    [
      "a part element's text joins the text before the caret, in the element there",
      [cue("TEO|")],
      { elements: [action("alls."), cue("MARA")], openStart: true, openEnd: false },
      [cue("TEOalls."), cue("MARA|")],
    ],
    [
      "a start part takes in the text after the caret, keeping its own type",
      [action("Rain| falls.")],
      { elements: [cue("MARA"), dialogue("Hi")], openStart: false, openEnd: true },
      [action("Rain"), cue("MARA"), dialogue("Hi| falls.")],
    ],
  ])("%s", (_name, before, clipping, after) => {
    expect(pasted(before, clipping)).toEqual(after);
  });
});

describe("cutting removes what copying takes", () => {
  test.each<[string, EditorState, Element[]]>([
    [
      "text within an element",
      stateOf([action("Rain {and wind} falls.")]),
      [action("Rain | falls.")],
    ],
    [
      "whole elements entirely, leaving the next one its type",
      stateOf([cue("{MARA"), dialogue("Hi."), action("}Rain.")]),
      [action("|Rain.")],
    ],
    [
      "an element covered from its start, the rest of the last keeping its type but not dual",
      stateOf([action("{Rain."), cue("MA}RA", { dual: true })]),
      [cue("|RA")],
    ],
    [
      "parts of two elements, joining what is left as Backspace does",
      stateOf([action("Rain f{alls."), cue("MA}RA")]),
      [action("Rain f|RA")],
    ],
    [
      "everything, leaving one empty element of the first's type",
      selectAll(stateOf([heading("INT. HOUSE - DAY|"), action("Dark.")])),
      [heading("|")],
    ],
  ])("%s", (_name, state, after) => {
    expect(show(run(state, cut))).toEqual(after);
  });

  test("nothing from only the break between two elements", () => {
    const state = stateOf([action("Rain.{"), action("}Wind.")]);
    expect(cut(state)).toBe(false);
  });

  test("and pasting it back where it was restores the script", () => {
    const script = [action("Rain f{alls."), cue("MARA"), dialogue("Hi} there.")];
    const state = stateOf(script);
    const clipping = clippingOf(state) as Clipping;
    const removed = run(state, cut);
    expect(show(removed)).toEqual([action("Rain f| there.")]);
    expect(show(run(removed, paste(clipping)))).toEqual([
      action("Rain falls."),
      cue("MARA"),
      dialogue("Hi| there."),
    ]);
  });

  test("and pasting it back restores the script when the cut starts at an element's end", () => {
    const script = [action("Rain.{"), cue("MA}RA", { centred: true, pageBreakBefore: true })];
    const state = stateOf(script);
    const clipping = clippingOf(state) as Clipping;
    const removed = run(state, cut);
    expect(show(removed)).toEqual([action("Rain."), cue("|RA", { centred: true })]);
    expect(show(run(removed, paste(clipping)))).toEqual([
      action("Rain."),
      cue("MA|RA", { centred: true, pageBreakBefore: true }),
    ]);
  });
});

describe("a selection with an end at the break between two elements copies what cutting removes", () => {
  const script = [action("The bell rings."), cue("MARA")];
  const unselected = () => stateOf([action("|The bell rings."), cue("MARA")]);
  const { doc } = unselected();
  const gap = betweenElementsBefore(doc, 1).head;
  const inAction = (offset: number) => 1 + offset;
  const inCue = (offset: number) => gap + 1 + offset;

  test.each<[string, number, number, Clipping | null, Element[]]>([
    [
      "the start of the element after the break",
      gap,
      inCue(2),
      { elements: [cue("MA")], openStart: false, openEnd: true },
      [action("The bell rings."), cue("RA")],
    ],
    [
      "the end of the element before the break",
      inAction(4),
      gap,
      { elements: [action("bell rings.")], openStart: true, openEnd: false },
      [action("The "), cue("MARA")],
    ],
    [
      "a whole element between two breaks",
      gap,
      doc.content.size,
      wholeElements(cue("MARA")),
      [action("The bell rings.")],
    ],
    ["nothing, from the end of the text before the break", inAction(15), gap, null, script],
    ["nothing, to the start of the text after the break", gap, inCue(0), null, script],
  ])("%s", (_name, anchor, head, copied, afterCut) => {
    const state = unselected();
    const selected = apply(
      state,
      state.tr.setSelection(TextSelection.create(state.doc, anchor, head)),
    );
    expect(clippingOf(selected)).toEqual(copied);
    expect(fromDocument(run(selected, cut).doc)).toEqual(afterCut);
  });
});

describe("Backspace, Delete and typing over a selection across elements remove what cutting does", () => {
  test.each<[string, Element[], Element[], Element[]]>([
    [
      "from an element's start, the rest of the last keeping its type but not dual",
      [action("{Rain."), cue("MA}RA", { dual: true })],
      [cue("|RA")],
      [cue("x|RA")],
    ],
    [
      "parts of two elements, joining what is left as Backspace does",
      [action("Rain f{alls."), cue("MA}RA")],
      [action("Rain f|RA")],
      [action("Rain fx|RA")],
    ],
    [
      "from an element's end, the first untouched and the last keeping its type",
      [action("Rain.{"), cue("MA}RA", { centred: true, pageBreakBefore: true })],
      [action("Rain."), cue("|RA", { centred: true })],
      [action("Rain."), cue("x|RA", { centred: true })],
    ],
    [
      "part of one element and the whole of those after it",
      [action("Rain f{alls."), cue("MARA"), dialogue("Hi.}"), action("After.")],
      [action("Rain f|"), action("After.")],
      [action("Rain fx|"), action("After.")],
    ],
    [
      "only the middle element, leaving the caret on the left after deletion",
      [action("Rain.{"), cue("MARA"), dialogue("}Go.")],
      [action("Rain.|"), dialogue("Go.")],
      [action("Rain."), cue("x|"), dialogue("Go.")],
    ],
    [
      "a prefix up to the next element's start, without joining it",
      [action("Ra{in."), cue("}MARA")],
      [action("Ra|"), cue("MARA")],
      [action("Rax|"), cue("MARA")],
    ],
    [
      "the last element alone, keeping the preceding paragraph",
      [action("Rain.{"), cue("MARA}")],
      [action("Rain.|")],
      [action("Rain."), cue("x|")],
    ],
    [
      "whole elements, typing taking the first one's place and type",
      [action("Before."), cue("{MARA", { dual: true }), dialogue("Hi.}"), action("Rain.")],
      [action("Before."), action("|Rain.")],
      [action("Before."), cue("x|"), action("Rain.")],
    ],
    [
      "a whole parenthetical from just after its (, typing between new parentheses",
      [paren("({quietly)"), dialogue("Hi.}"), action("Go.")],
      [action("|Go.")],
      [paren("(x|)"), action("Go.")],
    ],
  ])("%s", (_name, script, removed, typed) => {
    const state = stateOf(script);
    expect(show(run(state, cut))).toEqual(removed);
    for (const key of ["Backspace", "Shift-Backspace", "Delete", "Ctrl-Backspace", "Ctrl-Delete"]) {
      expect(show(press(state, key).state), key).toEqual(removed);
    }
    expect(show(type(state, "x"))).toEqual(typed);
  });

  test("everything, with select all, leaving the first element's type", () => {
    const state = selectAll(stateOf([heading("INT. HOUSE - DAY|"), action("Dark.")]));
    expect(show(press(state, "Backspace").state)).toEqual([heading("|")]);
    expect(show(type(state, "x"))).toEqual([heading("x|")]);
  });

  test("everything, with select all, a parenthetical first keeping its parentheses", () => {
    const state = selectAll(
      stateOf([paren("(quietly)|"), dialogue("Hi."), cue("MARA"), action("Rain.")]),
    );
    expect(show(run(state, cut))).toEqual([paren("(|)")]);
    for (const key of ["Backspace", "Delete"]) {
      const removed = press(state, key).state;
      expect(show(removed), key).toEqual([paren("(|)")]);
      expect(show(type(removed, "x")), key).toEqual([paren("(x|)")]);
    }
    expect(show(type(state, "x"))).toEqual([paren("(x|)")]);
  });

  test("but within an element, over only the break between two, or at a caret, as ever", () => {
    const usualDeletionLeaves: [Element[], Element[] | "the browser's to delete"][] = [
      [[cue("MA{RA}")], [cue("MA|")]],
      [[action("Rain.{"), cue("}MARA")], [action("Rain.|MARA")]],
      [[action("Ra|in.")], "the browser's to delete"],
    ];
    for (const [script, left] of usualDeletionLeaves) {
      const state = stateOf(script);
      expect(deleteAcross(state)).toBe(false);
      for (const key of ["Backspace", "Delete"]) {
        const pressed = press(state, key);
        if (left === "the browser's to delete") expect(pressed.handled, key).toBe(false);
        else expect(show(pressed.state), key).toEqual(left);
      }
    }
    expect(show(type(stateOf([cue("MA{RA}")]), "Y"))).toEqual([cue("MAY|")]);
    expect(show(type(stateOf([action("Rain.{"), cue("}MARA")]), "x"))).toEqual([
      action("Rain.x|MARA"),
    ]);
  });

  test("and Ctrl+Z takes either back in one step, with the selection", () => {
    const undo = (state: EditorState) => press(state, "Ctrl-z").state;
    const script = [action("{Rain."), cue("MA}RA", { dual: true }), dialogue("Hi.")];
    const deleted = press(stateOf(script), "Backspace").state;
    expect(show(deleted)).toEqual([cue("|RA"), dialogue("Hi.")]);
    expect(show(undo(deleted))).toEqual(script);
    const typed = typeEach(stateOf(script), "JO");
    expect(show(typed)).toEqual([cue("JO|RA"), dialogue("Hi.")]);
    expect(show(undo(typed))).toEqual(script);
  });

  test("cutting all the text within a cue keeps its paragraph and format", () => {
    const state = stateOf([cue("{MARA}", { dual: true }), dialogue("Go.")]);
    expect(show(run(state, cut))).toEqual([cue("|", { dual: true }), dialogue("Go.")]);
  });

  test("cutting the final speech does not leave a blank when an earlier element remains", () => {
    const state = stateOf([action("Rain."), cue("{MARA"), dialogue("Go.}")]);
    expect(show(run(state, cut))).toEqual([action("Rain.|")]);
  });

  test("Select All and Delete on an already empty script add no undo step", () => {
    const emptied = run(stateOf([action("{Rain.}")]), cut);
    const deleted = press(selectAll(emptied), "Delete").state;
    expect(show(press(deleted, "Ctrl-z").state)).toEqual([action("{Rain.}")]);
  });

  const keyDown = (state: EditorState, keyCode: number, { composing = false } = {}) => {
    let next = state;
    const view = {
      state,
      composing,
      dispatch: (tr: Parameters<typeof apply>[1]) => {
        next = apply(state, tr);
      },
    } as EditorView;
    clipboard.props.handleKeyDown?.call(clipboard, view, { keyCode } as KeyboardEvent);
    return show(next);
  };

  test("a composition starter clears across elements once, before native text arrives", () => {
    const state = stateOf([cue("{MARA"), dialogue("Go.}"), action("Rain.")]);
    expect(keyDown(state, 229)).toEqual([cue("|"), action("Rain.")]);
    expect(keyDown(state, 229, { composing: true })).toEqual(show(state));
    expect(keyDown(state, 65)).toEqual(show(state));
  });

  test.each([
    [cue("{MARA"), dialogue("Go.}"), action("Rain.")],
    [cue("{MARA"), dialogue("Go."), action("}Rain.")],
    [action("Rain."), cue("{MARA"), dialogue("Go.}")],
    [action("Before.{"), cue("MARA"), action("}After.")],
  ])("groups a whole-element deletion with immediate typing", (...script) => {
    const deleted = press(stateOf(script), "Backspace").state;
    const edited = type(deleted, "x");
    expect(show(press(edited, "Ctrl-z").state)).toEqual(script);
  });
});

describe("a key whose text is a control character types nothing", () => {
  test.each<[string, string, Element[]]>([
    [
      "Shift+Delete at a caret, typed by WebKitGTK as U+007F",
      "\u007f",
      [action("Rain| falls."), cue("MARA")],
    ],
    [
      "Clear over a selection across elements, typed from its keypress as U+000B",
      "\u000b",
      [action("Rain f{alls."), cue("MA}RA")],
    ],
  ])("%s", (_name, text, script) => {
    const state = stateOf(script);
    expect(type(state, text)).toBe(state);
  });
});

function transfer() {
  const data = new Map<string, string>();
  return {
    data,
    clearData: () => data.clear(),
    getData: (type: string) => data.get(type) ?? "",
    setData: (type: string, value: string) => data.set(type, value),
  };
}

describe("the three paths", () => {
  function clipboardTrial(script: Element[], editable = true) {
    let state = stateOf(script);
    const clipboardData = transfer();
    const view = {
      editable,
      get state() {
        return state;
      },
      dispatch: (tr: Parameters<typeof apply>[1]) => {
        state = apply(state, tr);
      },
    } as EditorView;
    const event = (type: string) =>
      Object.assign(new Event(type, { cancelable: true }), {
        clipboardData,
      }) as unknown as ClipboardEvent;
    const handlers = clipboard.props.handleDOMEvents;
    return {
      data: clipboardData.data,
      cut() {
        const cutting = event("cut");
        handlers?.cut?.call(clipboard, view, cutting);
        return { script: show(state), prevented: cutting.defaultPrevented };
      },
      copy() {
        handlers?.copy?.call(clipboard, view, event("copy"));
      },
      pasteInto(receiving: Element[]) {
        state = stateOf(receiving);
        handlers?.paste?.call(clipboard, view, event("paste"));
        return show(state);
      },
    };
  }

  test("cut publishes both forms and removes exactly the copied text", () => {
    const trial = clipboardTrial([cue("{mar}a")]);
    trial.data.set("text/html", "old");
    expect(trial.cut()).toEqual({ script: [cue("|a")], prevented: true });
    expect(Object.fromEntries(trial.data)).toEqual({
      "text/plain": "MAR",
      "application/x-tir-clipping":
        '{"format":"tir-clipping","version":1,"openStart":true,"openEnd":true,"elements":[{"type":"character","text":"mar"}]}',
    });
  });

  test("while Tir holds the script, cut and paste change nothing and leave the clipboard alone", () => {
    const script = [cue("{mar}a")];
    const held = clipboardTrial(script, false);
    held.data.set("text/plain", "Previous");
    expect(held.cut()).toEqual({ script, prevented: true });
    expect(Object.fromEntries(held.data)).toEqual({ "text/plain": "Previous" });
    held.copy();
    expect(held.data.get("text/plain")).toBe("MAR");
    expect(held.pasteInto([action("Rain.|")])).toEqual([action("Rain.|")]);
  });

  test("a caret leaves cut to WebKit; a bare break suppresses native deletion", () => {
    for (const script of [[action("Rain.|")], [action("Rain.{"), cue("}MARA")]]) {
      const trial = clipboardTrial(script);
      trial.data.set("text/plain", "Previous");
      expect(trial.cut()).toEqual({ script, prevented: script.length === 2 });
      expect(trial.data.get("text/plain")).toBe("Previous");
    }
  });

  test("copy gives other apps printed Fountain and pastes the typed draft within Tir", () => {
    const trial = clipboardTrial([
      cue("{maya"),
      dialogue("Six.", { centred: true }),
      cue("TOMÁS", { dual: true }),
      dialogue("Seven.", { bold: [[0, 5]] }),
      action("THE END}", { centred: true, pageBreakBefore: true }),
    ]);
    trial.copy();
    expect(trial.data.get("text/plain")).toBe(
      "MAYA\nSix.\n\nTOMÁS ^\n**Seven**.\n\n===\n\n>THE END<",
    );
    expect(trial.pasteInto([action("Rain.|")])).toEqual([
      action("Rain."),
      cue("maya"),
      dialogue("Six.", { centred: true }),
      cue("TOMÁS", { dual: true }),
      dialogue("Seven.", { bold: [[0, 5]] }),
      action("THE END|", { centred: true, pageBreakBefore: true }),
    ]);
  });

  test("text from inside a Transition pastes as text within Tir and as a Transition from plain text", () => {
    const trial = clipboardTrial([transition("{cut to:}")]);
    trial.copy();
    const plain = trial.data.get("text/plain") as string;
    expect(plain).toBe("CUT TO:");
    const receiving = [action("The barrier drops.| A horn sounds.")];
    expect(trial.pasteInto(receiving)).toEqual([
      action("The barrier drops.cut to:| A horn sounds."),
    ]);

    trial.data.clear();
    trial.data.set("text/plain", plain);
    expect(trial.pasteInto(receiving)).toEqual([
      action("The barrier drops."),
      transition("CUT TO:|"),
      action(" A horn sounds."),
    ]);
  });

  test.each<[string, Element[], string, Element[]]>([
    [
      "a Fountain scene from elsewhere arrives as elements",
      [action("Rain."), action("|")],
      "INT. HARBOUR OFFICE - NIGHT\n\nMARA\n(quietly)\nWe sail at dawn.\n",
      [
        action("Rain."),
        heading("INT. HARBOUR OFFICE - NIGHT"),
        cue("MARA"),
        paren("(quietly)"),
        dialogue("We sail at dawn.|"),
      ],
    ],
    [
      "paragraphs of prose from elsewhere arrive as action",
      [cue("MARA"), dialogue("Hi.|")],
      "It was late. The tide was turning.\n\nNobody came.",
      [
        cue("MARA"),
        dialogue("Hi."),
        action("It was late. The tide was turning."),
        action("Nobody came.|"),
      ],
    ],
    [
      "a line of prose from elsewhere goes in as text, in the element at the caret",
      [cue("MARA"), dialogue("|")],
      "We sail at dawn.",
      [cue("MARA"), dialogue("We sail at dawn.|")],
    ],
  ])("%s", (_name, before, fountain, after) => {
    expect(pasted(before, clippingFromFountain(fountain))).toEqual(after);
  });
});

test("a middle release pastes PRIMARY without stealing a later keyboard paste", () => {
  const script = [action("Be{fore} after.")];
  let state = stateOf(script);
  const view = {
    editable: true,
    get state() {
      return state;
    },
    posAtDOM: (_node: unknown, offset: number) => offset + 1,
    dispatch(tr: Parameters<typeof apply>[1]) {
      state = apply(state, tr);
    },
  } as unknown as EditorView;
  const handlers = clipboard.props.handleDOMEvents;
  const mouseup = () => handlers?.mouseup?.call(clipboard, view, { button: 1 } as MouseEvent);
  const pasteEvent = () =>
    Object.assign(new Event("paste", { cancelable: true }), {
      clipboardData: { getData: (type: string) => (type === "text/plain" ? "Regular." : "") },
    }) as unknown as ClipboardEvent;

  vi.useFakeTimers();
  try {
    mouseup();
    const reported = pasteEvent();
    expect(handlers?.paste?.call(clipboard, view, reported)).toBe(true);
    expect(reported.defaultPrevented).toBe(false);
    const native = Object.assign(new Event("beforeinput", { cancelable: true }), {
      inputType: "insertFromPaste",
      dataTransfer: { getData: (type: string) => (type === "text/plain" ? "Primary." : "") },
      getTargetRanges: () => [{ startOffset: 4, endOffset: 4 }],
    }) as unknown as InputEvent;
    handlers?.beforeinput?.call(clipboard, view, native);
    expect(native.defaultPrevented).toBe(true);
    expect(show(state)).toEqual([action("BefoPrimary.|re after.")]);
    state = press(state, "Ctrl-z").state;
    expect(show(state)).toEqual(script);

    vi.runOnlyPendingTimers();
    mouseup();
    vi.runOnlyPendingTimers();
    handlers?.paste?.call(clipboard, view, pasteEvent());
    expect(show(state)).toEqual([action("BeRegular.| after.")]);
  } finally {
    vi.useRealTimers();
  }
});

describe("dropping on a draft", () => {
  function dragTrial(initial: EditorState) {
    let state = initial;
    let target: number | null = null;
    const dataTransfer = transfer();
    const dom = new EventTarget();
    const view = {
      dom,
      get state() {
        return state;
      },
      editable: true,
      focus() {},
      posAtCoords: () => (target === null ? null : { pos: target, inside: -1 }),
      dispatch: (tr: Parameters<typeof apply>[1]) => {
        state = apply(state, tr);
      },
    } as unknown as EditorView;
    function event(type: string, ctrlKey = false): DragEvent {
      return Object.assign(new Event(type, { cancelable: true }), {
        dataTransfer,
        ctrlKey,
      }) as unknown as DragEvent;
    }
    let pluginView = clipboard.spec.view?.(view);
    const handlers = clipboard.props.handleDOMEvents;
    return {
      data: dataTransfer.data,
      start(copy = false) {
        const drag = event("dragstart", copy);
        dom.dispatchEvent(drag);
        return drag;
      },
      cancel: () => dom.dispatchEvent(event("dragend")),
      collapseToStart: () => {
        state = apply(state, state.tr.setSelection(TextSelection.create(state.doc, 1)));
      },
      open: (next: EditorState) => {
        pluginView?.destroy?.();
        state = next;
        pluginView = clipboard.spec.view?.(view);
      },
      drop(pos: number | null) {
        target = pos;
        handlers?.drop?.call(clipboard, view, event("drop", true));
        return state;
      },
    };
  }

  test("a native drag offers only a copy, and nothing at a caret", () => {
    const trial = dragTrial(stateOf([cue("{maya}")]));
    expect(trial.start().dataTransfer?.effectAllowed).toBe("copy");
    expect(trial.data.get("text/plain")).toBe("MAYA");
    expect(dragTrial(stateOf([cue("maya|")])).start().defaultPrevented).toBe(true);
  });

  test("moving text before its source keeps the offset and the original selection on undo", () => {
    const script = [action("The {bell }rings.")];
    const trial = dragTrial(stateOf(script));
    trial.start();
    const moved = trial.drop(1);
    expect(show(moved)).toEqual([action("bell |The rings.")]);
    expect(show(press(moved, "Ctrl-z").state)).toEqual(script);
  });

  test("moving between identical letters or dropping empty text leaves the selection alone", () => {
    const script = [action("A{b}b")];
    const trial = dragTrial(stateOf(script));
    trial.start();
    expect(show(trial.drop(4))).toEqual(script);
    expect(show(dragTrial(stateOf(script)).drop(1))).toEqual(script);
    const emptyAction = dragTrial(stateOf(script));
    emptyAction.data.set("text/plain", "!");
    expect(show(emptyAction.drop(1))).toEqual(script);
  });

  test("a drag covers both parentheses even when it starts and ends inside them", () => {
    const script = [paren("({quietly)"), dialogue("Go."), paren("(louder})"), action("")];
    const state = stateOf(script);
    for (const pos of [state.selection.from - 1, state.selection.to + 1]) {
      const trial = dragTrial(state);
      trial.start();
      expect(show(trial.drop(pos))).toEqual(script);
    }
  });

  test.each([
    [action("Rain.{"), cue("MA}RA")],
    [action("Ra{in."), cue("}MARA")],
  ])("a move onto either boundary of a partial selection leaves it selected", (...script) => {
    const state = stateOf(script);
    for (const pos of [state.selection.from, state.selection.to]) {
      const trial = dragTrial(state);
      trial.start();
      expect(show(trial.drop(pos))).toEqual(script);
    }
  });

  test("undo separates a drop from typing immediately before and after it", () => {
    const trial = dragTrial(type(stateOf([action("Rain|")]), "."));
    trial.data.set("text/plain", "Wind");
    const dropped = trial.drop(6);
    const typed = type(dropped, "!");
    expect(show(typed)).toEqual([action("Rain.Wind!|")]);
    const undoTyping = press(typed, "Ctrl-z").state;
    expect(show(undoTyping)).toEqual([action("Rain.Wind|")]);
    const undoDrop = press(undoTyping, "Ctrl-z").state;
    expect(show(undoDrop)).toEqual([action("Rain.|")]);
    expect(show(press(undoDrop, "Ctrl-z").state)).toEqual([action("Rain|")]);
  });

  test("moves whole elements with their types and styles, and undoes the move with its selection", () => {
    const script = [
      cue("{MARA"),
      dialogue("Go.}", { italic: [[0, 2]] }),
      action("The door shuts."),
    ];
    const state = stateOf(script);
    const trial = dragTrial(state);
    trial.start();
    trial.collapseToStart();
    const dropped = trial.drop(state.doc.content.size - 1);
    expect(show(dropped)).toEqual([
      action("The door shuts."),
      cue("MARA"),
      dialogue("Go.|", { italic: [[0, 2]] }),
    ]);
    expect(show(press(dropped, "Ctrl-z").state)).toEqual(script);
  });

  test("keeps the drop position in retained text when the cut joins two elements", () => {
    const state = stateOf([action("Rain f{alls."), cue("MARA"), dialogue("Hi} there.")]);
    const trial = dragTrial(state);
    trial.start();
    expect(show(trial.drop(state.selection.to + 4))).toEqual([
      action("Rain f thealls."),
      cue("MARA"),
      dialogue("Hi|re."),
    ]);
  });

  test("holding Ctrl when starting the drag copies without removing the source", () => {
    const state = stateOf([action("A {red} door."), cue("MA")]);
    const trial = dragTrial(state);
    trial.start(true);
    expect(show(trial.drop(state.doc.content.size - 1))).toEqual([
      action("A red door."),
      cue("MAred|"),
    ]);
  });

  test("keeps the source if the target is the selection itself or there is no target", () => {
    const script = [action("A {red} door.")];
    const state = stateOf(script);
    for (const pos of [state.selection.from + 1, null]) {
      const trial = dragTrial(state);
      trial.start();
      expect(show(trial.drop(pos))).toEqual(script);
    }
  });

  test("a drag from a draft that was closed cannot edit the newly opened draft", () => {
    const trial = dragTrial(stateOf([action("A {red} door.")]));
    trial.start();
    const opened = stateOf([action("|The other door.")]);
    trial.open(opened);
    expect(show(trial.drop(1))).toEqual([action("|The other door.")]);
  });

  test("inserts external Fountain at the pointer instead of replacing the selection or using HTML", () => {
    const state = stateOf([action("A {red} door."), action("")]);
    const trial = dragTrial(state);
    trial.start();
    trial.cancel();
    trial.data.set("text/html", "<p>Wrong text</p>");
    trial.data.set("text/plain", "INT. HALL - NIGHT\n\nMARA\n(quietly)\nGo.");
    expect(show(trial.drop(state.doc.content.size - 1))).toEqual([
      action("A red door."),
      heading("INT. HALL - NIGHT"),
      cue("MARA"),
      paren("(quietly)"),
      dialogue("Go.|"),
    ]);
  });
});

describe("with the autocomplete popup open", () => {
  const speeches = [cue("MARA"), dialogue("Go."), cue("MAYA"), dialogue("No.")];

  test("a paste closes it, so Enter then starts the dialogue", () => {
    const open = type(stateOf([...speeches, cue("|")]), "ma");
    expect(popupOf(open)).not.toBeNull();
    const after = run(open, paste(textPiece(cue("RA"))));
    expect(popupOf(after)).toBeNull();
    expect(show(press(after, "Enter").state).slice(-2)).toEqual([cue("maRA"), dialogue("|")]);
  });
});

describe("undo", () => {
  const undo = (state: EditorState) => press(state, "Ctrl-z").state;

  test("a paste is one step of its own, which Ctrl+Z takes back with the caret", () => {
    let state = typeEach(stateOf([action("Rain|")]), ".");
    state = run(state, paste(wholeElements(cue("MARA"), dialogue("Hi."))));
    state = typeEach(state, "!");
    expect(show(state)).toEqual([action("Rain."), cue("MARA"), dialogue("Hi.!|")]);
    state = undo(state);
    expect(show(state)).toEqual([action("Rain."), cue("MARA"), dialogue("Hi.|")]);
    state = undo(state);
    expect(show(state)).toEqual([action("Rain.|")]);
    state = undo(state);
    expect(show(state)).toEqual([action("Rain|")]);
    state = press(press(state, "Ctrl-y").state, "Ctrl-y").state;
    expect(show(state)).toEqual([action("Rain."), cue("MARA"), dialogue("Hi.|")]);
  });

  test("a cut is one step of its own, which Ctrl+Z takes back with the selection", () => {
    const script = [action("{Rain."), cue("MARA"), dialogue("Hi.}")];
    let state = typeEach(run(stateOf(script), cut), "x");
    expect(show(state)).toEqual([action("x|")]);
    state = undo(state);
    expect(show(state)).toEqual([action("|")]);
    expect(show(undo(state))).toEqual(script);
  });
});
