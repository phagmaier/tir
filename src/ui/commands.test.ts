import { AllSelection, type EditorState, NodeSelection, TextSelection } from "prosemirror-state";
import { describe, expect, it, test } from "vitest";
import {
  action,
  cue,
  dialogue,
  el,
  general,
  heading,
  paren,
  shot,
  transition,
} from "../core/fixtures/scripts.ts";
import { layoutElement } from "../core/layout.ts";
import type { Element } from "../core/model.ts";
import { popupOf } from "./autocomplete.ts";
import { FORMATS } from "./command-records.ts";
import { setElementType } from "./commands.ts";
import { devScript } from "./development.ts";
import {
  apply,
  belowTheLastElement,
  betweenElementsBefore,
  pause,
  press,
  run,
  show,
  stateOf,
  type,
  typeEach,
} from "./editor-harness.ts";
import { fromDocument } from "./editor-model.ts";

function pressAll(elements: readonly Element[], keys: readonly string[]) {
  let state = stateOf(elements);
  let handled = true;
  for (const key of keys) {
    const result = press(state, key);
    state = result.state;
    handled &&= result.handled;
  }
  return { elements: show(state), handled };
}

type Row = readonly [name: string, before: Element[], key: string, after: Element[]];

function wholeScriptSelected(elements: readonly Element[]): EditorState {
  const state = stateOf(elements);
  return apply(state, state.tr.setSelection(new AllSelection(state.doc)));
}

const checkRows = (rows: readonly Row[]) =>
  test.each(rows)("%s", (_name, before, key, after) => {
    expect(pressAll(before, [key])).toEqual({ elements: after, handled: true });
  });

describe("Enter at the end of an element starts the next by Final Draft's Return column", () => {
  checkRows([
    [
      "Scene Heading → Action",
      [heading("INT. HOUSE - DAY|")],
      "Enter",
      [heading("INT. HOUSE - DAY"), action("|")],
    ],
    ["Action → Action", [action("She waits.|")], "Enter", [action("She waits."), action("|")]],
    ["Character → Dialogue", [cue("MARA|")], "Enter", [cue("MARA"), dialogue("|")]],
    [
      "Parenthetical → Dialogue, from before the closing parenthesis",
      [paren("(quietly|)")],
      "Enter",
      [paren("(quietly)"), dialogue("|")],
    ],
    [
      "Parenthetical → Dialogue, from after it",
      [paren("(quietly)|")],
      "Enter",
      [paren("(quietly)"), dialogue("|")],
    ],
    [
      "Dialogue → Action",
      [dialogue("Still here.|")],
      "Enter",
      [dialogue("Still here."), action("|")],
    ],
    [
      "Transition → Scene Heading",
      [transition("CUT TO:|")],
      "Enter",
      [transition("CUT TO:"), heading("|")],
    ],
    [
      "Shot → Action",
      [shot("CLOSE ON THE LAMP|")],
      "Enter",
      [shot("CLOSE ON THE LAMP"), action("|")],
    ],
    ["General → General", [general("A sign.|")], "Enter", [general("A sign."), general("|")]],
  ]);
});

describe("Enter in an element holding nothing typed", () => {
  test.each([
    ["Scene Heading", heading("|")],
    ["Action", action("|")],
    ["Character", cue("|")],
    ["Parenthetical", paren("|")],
    ["Parenthetical, between its parentheses", paren("(|)")],
    ["Parenthetical, before them", paren("|()")],
    ["Parenthetical, after them", paren("()|")],
    ["Dialogue", dialogue("|")],
    ["Transition", transition("|")],
    ["Shot", shot("|")],
    ["General", general("|")],
  ])("changes nothing, leaving the choice to the picker: %s", (_name, blank) => {
    const state = stateOf([action("Rain."), blank]);
    expect(press(state, "Enter")).toEqual({ state, handled: true });
  });

  checkRows([
    ["not with a lone parenthesis", [paren("(|")], "Enter", [paren("("), dialogue("|")]],
    ["not with only spaces", [action("  |")], "Enter", [action("  "), action("|")]],
  ]);
});

describe("Enter elsewhere", () => {
  checkRows([
    [
      "splits an element inside its text into two of its type",
      [dialogue("Wait.| Listen.")],
      "Enter",
      [dialogue("Wait."), dialogue("| Listen.")],
    ],
    [
      "opens an empty element of its type above, at its start",
      [cue("|MARA")],
      "Enter",
      [cue(""), cue("|MARA")],
    ],
    [
      "replaces a selection first",
      [action("The {old} door")],
      "Enter",
      [action("The "), action("| door")],
    ],
    [
      "at the start, leaves a forced break, dual and centring on the text",
      [cue("|MARA", { centred: true, dual: true, pageBreakBefore: true })],
      "Enter",
      [cue(""), cue("|MARA", { centred: true, dual: true, pageBreakBefore: true })],
    ],
    [
      "at a parenthetical's start, opens one with its parentheses",
      [paren("|(quietly)")],
      "Enter",
      [paren("()"), paren("|(quietly)")],
    ],
    [
      "at a scene heading's start, opens an empty one above as for any element",
      [heading("|INT. HOUSE - DAY")],
      "Enter",
      [heading(""), heading("|INT. HOUSE - DAY")],
    ],
    [
      "splits after an element's first letter as anywhere inside its text",
      [cue("T|OMÁS", { dual: true, pageBreakBefore: true })],
      "Enter",
      [cue("T", { dual: true, pageBreakBefore: true }), cue("|OMÁS")],
    ],
    [
      "leaves a forced break and dual on the first part, centring on both",
      [cue("TO|MÁS", { centred: true, dual: true, pageBreakBefore: true })],
      "Enter",
      [
        cue("TO", { centred: true, dual: true, pageBreakBefore: true }),
        cue("|MÁS", { centred: true }),
      ],
    ],
  ]);
});

describe("a caret a double-click in the margin leaves between elements goes into text", () => {
  const caretBefore = (index: number) => {
    const state = stateOf([action("The bell| rings."), cue("MARA")]);
    return apply(state, state.tr.setSelection(betweenElementsBefore(state.doc, index)));
  };
  test.each<[string, number, Element[]]>([
    ["between two, at the end of the one above", 1, [action("The bell rings.|"), cue("MARA")]],
    ["below every element, at the end of the last", 2, [action("The bell rings."), cue("MARA|")]],
    [
      "above every element, at the start of the first",
      0,
      [action("|The bell rings."), cue("MARA")],
    ],
  ])("%s", (_name, index, there) => {
    expect(show(caretBefore(index))).toEqual(there);
  });
  test.each<[string, number, Element[]]>([
    [
      "between two, starts the element after the one above",
      1,
      [action("The bell rings."), action("|"), cue("MARA")],
    ],
    [
      "below every element, starts the element after the last",
      2,
      [action("The bell rings."), cue("MARA"), dialogue("|")],
    ],
    [
      "above every element, opens an empty one above the first",
      0,
      [action(""), action("|The bell rings."), cue("MARA")],
    ],
  ])("Enter there %s", (_name, index, after) => {
    expect(show(press(caretBefore(index), "Enter").state)).toEqual(after);
  });

  test.each(["Tab", "Shift-Tab", "Backspace", "Delete", "Ctrl-3", "Ctrl-Alt-d"])(
    "%s there acts as at the end of the element above, on its speech",
    (key) => {
      const speeches = [cue("ANA"), dialogue("One."), cue("MAYA"), dialogue("Six.")];
      const atItsEnd = stateOf([cue("ANA"), dialogue("One.|"), ...speeches.slice(2)]);
      const between = apply(
        atItsEnd,
        atItsEnd.tr.setSelection(betweenElementsBefore(atItsEnd.doc, 2)),
      );
      expect(show(press(between, key).state)).toEqual(show(press(atItsEnd, key).state));
    },
  );
});

test("Enter over the whole script, selected, is not the screenplay's key", () => {
  const all = wholeScriptSelected([action("Rain.|"), action("Wind.")]);
  const pressed = press(all, "Enter");
  expect(pressed).toEqual({ state: all, handled: false });
});

describe("Tab on an empty element changes it by Final Draft's Tab column", () => {
  checkRows([
    ["Scene Heading → Action", [heading("|")], "Tab", [action("|")]],
    ["Action → Character", [action("|")], "Tab", [cue("|")]],
    ["Character → Transition", [cue("|")], "Tab", [transition("|")]],
    ["Parenthetical → Dialogue, losing its parentheses", [paren("(|)")], "Tab", [dialogue("|")]],
    ["Dialogue → Parenthetical, gaining them", [dialogue("|")], "Tab", [paren("(|)")]],
    ["Transition → Scene Heading", [transition("|")], "Tab", [heading("|")]],
    ["Shot: none", [shot("|")], "Tab", [shot("|")]],
    ["General: none", [general("|")], "Tab", [general("|")]],
  ]);
});

describe("Tab at the end of an element's text starts the next, as Final Draft's does", () => {
  checkRows([
    [
      "Scene Heading → Action",
      [heading("INT. HOUSE - DAY|")],
      "Tab",
      [heading("INT. HOUSE - DAY"), action("|")],
    ],
    ["Action → Character", [action("She waits.|")], "Tab", [action("She waits."), cue("|")]],
    ["Character with a name → Parenthetical", [cue("MARA|")], "Tab", [cue("MARA"), paren("(|)")]],
    ["Parenthetical → Dialogue", [paren("(quietly|)")], "Tab", [paren("(quietly)"), dialogue("|")]],
    [
      "Dialogue → Parenthetical",
      [dialogue("Still here.|")],
      "Tab",
      [dialogue("Still here."), paren("(|)")],
    ],
    [
      "Transition → Scene Heading",
      [transition("CUT TO:|")],
      "Tab",
      [transition("CUT TO:"), heading("|")],
    ],
    ["Shot: none", [shot("CLOSE ON THE LAMP|")], "Tab", [shot("CLOSE ON THE LAMP|")]],
    ["General: none", [general("A sign.|")], "Tab", [general("A sign.|")]],
  ]);
});

describe("Tab and Shift+Tab never leave the editor", () => {
  checkRows([
    ["Tab inside the text does nothing", [action("She| waits.")], "Tab", [action("She| waits.")]],
    [
      "Tab over a selection does nothing",
      [action("She {waits}.")],
      "Tab",
      [action("She {waits}.")],
    ],
    [
      "Tab over an empty parenthetical's selected parentheses does nothing",
      [paren("{()}")],
      "Tab",
      [paren("{()}")],
    ],
    ["Shift+Tab does nothing", [action("|")], "Shift-Tab", [action("|")]],
  ]);
});

test("Enter after dialogue, then Tab, gives a new cue", () => {
  expect(pressAll([cue("MARA"), dialogue("Still here.|")], ["Enter", "Tab"])).toEqual({
    elements: [cue("MARA"), dialogue("Still here."), cue("|")],
    handled: true,
  });
});

describe("Ctrl+1 to Ctrl+7 and Ctrl+0 change the element, as Final Draft's shortcuts", () => {
  checkRows([
    ["Ctrl+1: Scene Heading", [dialogue("it's late|")], "Ctrl-1", [heading("it's late|")]],
    ["Ctrl+2: Action", [dialogue("it's late|")], "Ctrl-2", [action("it's late|")]],
    ["Ctrl+3: Character", [dialogue("it's late|")], "Ctrl-3", [cue("it's late|")]],
    ["Ctrl+4: Parenthetical", [dialogue("it's late|")], "Ctrl-4", [paren("(it's late|)")]],
    ["Ctrl+5: Dialogue", [action("it's late|")], "Ctrl-5", [dialogue("it's late|")]],
    ["Ctrl+6: Transition", [dialogue("it's late|")], "Ctrl-6", [transition("it's late|")]],
    ["Ctrl+7: Shot", [dialogue("it's late|")], "Ctrl-7", [shot("it's late|")]],
    ["Ctrl+0: General", [dialogue("it's late|")], "Ctrl-0", [general("it's late|")]],
    [
      "every element a selection touches",
      [action("Mara{"), action("Teo}"), action("Rain.")],
      "Ctrl-3",
      [cue("Mara{"), cue("Teo}"), action("Rain.")],
    ],
    [
      "a cue that stops being one stops being dual",
      [cue("TOMÁS|", { dual: true })],
      "Ctrl-5",
      [dialogue("TOMÁS|")],
    ],
  ]);
});

test.each([
  ["Scene Heading", "sceneHeading", [action("it's late|")], [heading("it's late|")]],
  ["Action", "action", [dialogue("it's late|")], [action("it's late|")]],
  ["Character", "character", [action("it's late|")], [cue("it's late|")]],
  ["Parenthetical", "parenthetical", [action("it's late|")], [paren("(it's late|)")]],
  ["Dialogue", "dialogue", [action("it's late|")], [dialogue("it's late|")]],
  ["Transition", "transition", [action("it's late|")], [transition("it's late|")]],
  ["Shot", "shot", [action("it's late|")], [shot("it's late|")]],
  ["General", "general", [action("it's late|")], [general("it's late|")]],
] as const)("the top bar's %s button changes the element", (_name, to, before, after) => {
  let state = stateOf(before);
  setElementType(to)(state, (tr) => {
    state = state.apply(tr);
  });
  expect(show(state)).toEqual(after);
});

describe("automatic parentheses around a parenthetical", () => {
  checkRows([
    [
      "an empty element becoming one gets both, the caret between",
      [action("|")],
      "Ctrl-4",
      [paren("(|)")],
    ],
    [
      "a caret at the text's start moves past the added (",
      [action("|quietly")],
      "Ctrl-4",
      [paren("(|quietly)")],
    ],
    ["only the missing one is added", [action("(quietly|")], "Ctrl-4", [paren("(quietly|)")]],
    ["only a missing opening one too", [action("quietly)|")], "Ctrl-4", [paren("(quietly)|")]],
    [
      "every element a selection touches gains them, the selection's ends staying inside",
      [action("{Mara"), action("(Teo}")],
      "Ctrl-4",
      [paren("({Mara)"), paren("(Teo})")],
    ],
    [
      "a selection's end after one element's text stays before its added )",
      [action("Mara{"), action("Teo}"), action("Rain.")],
      "Ctrl-4",
      [paren("(Mara{)"), paren("(Teo})"), action("Rain.")],
    ],
    [
      "every element a selection touches loses them",
      [paren("{(Mara)"), paren("(Teo)}")],
      "Ctrl-5",
      [dialogue("{Mara"), dialogue("Teo}")],
    ],
    [
      "one that stops being a parenthetical loses them",
      [paren("(quietly)|")],
      "Ctrl-5",
      [dialogue("quietly|")],
    ],
    ["an empty one loses both", [paren("(|)")], "Ctrl-2", [action("|")]],
    [
      "one with only its opening one loses no letter",
      [paren("(quietly|")],
      "Ctrl-5",
      [dialogue("quietly|")],
    ],
    [
      "one with only its closing one loses no letter",
      [paren("quietly)|")],
      "Ctrl-5",
      [dialogue("quietly|")],
    ],
    [
      "an element that never was one keeps the parentheses the writer typed",
      [action("(aside)|")],
      "Ctrl-3",
      [cue("(aside)|")],
    ],
    [
      "typing ) before the closing one steps over it",
      [paren("(quietly|)")],
      ")",
      [paren("(quietly)|")],
    ],
    ["typing ( just after the opening one adds nothing", [paren("(|)")], "(", [paren("(|)")]],
    [
      "Backspace in an empty one removes it",
      [dialogue("Hi."), paren("(|)")],
      "Backspace",
      [dialogue("Hi.|")],
    ],
    [
      "Backspace in the first element removes it too",
      [paren("(|)"), dialogue("Hi.")],
      "Backspace",
      [dialogue("|Hi.")],
    ],
    [
      "Backspace in the script's only element leaves an empty Action",
      [paren("(|)")],
      "Backspace",
      [action("|")],
    ],
  ]);

  test("the whole script, selected, changes element and stays selected", () => {
    const all = wholeScriptSelected([action("Mara|"), paren("(low)"), action("Teo")]);
    const changed = run(all, setElementType("parenthetical"));
    expect(fromDocument(changed.doc)).toEqual([paren("(Mara)"), paren("(low)"), paren("(Teo)")]);
    expect(changed.selection).toBeInstanceOf(AllSelection);
  });

  test("an element selected whole, as Ctrl+click selects it, changes with the caret before its (", () => {
    const state = stateOf([action("Mara|"), action("Teo")]);
    const selected = apply(state, state.tr.setSelection(NodeSelection.create(state.doc, 0)));
    expect(show(run(selected, setElementType("parenthetical")))).toEqual([
      paren("|(Mara)"),
      action("Teo"),
    ]);
  });

  test("typing inside an empty one goes between the two", () => {
    expect(show(type(stateOf([paren("(|)")]), "beat"))).toEqual([paren("(beat|)")]);
  });

  test.each([
    ["typing ) inside the text", [paren("(qui|etly)")], ")"],
    ["Backspace in one with text", [paren("(qui|etly)")], "Backspace"],
    ["typing ( elsewhere", [paren("(quietly|)")], "("],
    ["typing ) over the selected closing one", [paren("(quietly{)}")], ")"],
    ["typing ( after the first letter of one without its opening one", [paren("q|uietly)")], "("],
  ])("leaves %s to ordinary typing", (_name, before, key) => {
    expect(press(stateOf(before), key).handled).toBe(false);
  });
});

describe("Backspace at an element's start and Delete at its end, as ProseMirror's own keys", () => {
  checkRows([
    [
      "Backspace joins the element to the one before, which keeps its type",
      [cue("MARA"), dialogue("|Hi.")],
      "Backspace",
      [cue("MARA|Hi.")],
    ],
    [
      "Backspace after an empty element removes that one instead",
      [cue("", { pageBreakBefore: true }), dialogue("|Hi.")],
      "Backspace",
      [dialogue("|Hi.")],
    ],
    [
      "Delete joins the next element to this one, which keeps its type",
      [cue("MARA|"), dialogue("Hi.")],
      "Delete",
      [cue("MARA|Hi.")],
    ],
  ]);

  test.each([
    ["Backspace at the script's start", [action("|Rain.")], "Backspace"],
    ["Delete at the script's end", [action("Rain.|")], "Delete"],
  ])("%s is left to the browser, which has nothing to delete", (_name, before, key) => {
    expect(pressAll(before, [key])).toEqual({ elements: before, handled: false });
  });
});

describe("automatic capitals", () => {
  it.each([
    ["sceneHeading", "int. straße - day", "INT. STRAßE - DAY"],
    ["character", "josé (v.o.)", "JOSÉ (V.O.)"],
    ["transition", "cut to:", "CUT TO:"],
    ["shot", "close on mara", "CLOSE ON MARA"],
    ["action", "Mara waits.", "Mara waits."],
  ] as const)(
    "keeps %s text as typed in the model, set in capitals by layout",
    (to, typed, shown) => {
      const state = type(stateOf([el(to, "|")]), typed);
      const [typedElement] = fromDocument(state.doc);
      expect(typedElement).toEqual({ type: to, text: typed });
      expect(layoutElement(typedElement as Element).lines.map((line) => line.text)).toEqual([
        shown,
      ]);
    },
  );

  test("an element shortcut keeps the text as typed", () => {
    expect(pressAll([action("mara|")], ["Ctrl-3"]).elements).toEqual([cue("mara|")]);
  });
});

describe("Ctrl+B, Ctrl+I and Ctrl+U style the selection", () => {
  checkRows([
    [
      "bold",
      [action("The {gate} is locked.")],
      "Ctrl-b",
      [action("The {gate} is locked.", { bold: [[4, 8]] })],
    ],
    [
      "italic",
      [action("The {gate} is locked.")],
      "Ctrl-i",
      [action("The {gate} is locked.", { italic: [[4, 8]] })],
    ],
    [
      "underline",
      [action("The {gate} is locked.")],
      "Ctrl-u",
      [action("The {gate} is locked.", { underline: [[4, 8]] })],
    ],
    [
      "bold again removes it",
      [action("The {gate} is locked.", { bold: [[4, 8]] })],
      "Ctrl-b",
      [action("The {gate} is locked.")],
    ],
  ]);

  test("with a caret, the style applies to what is typed next", () => {
    const state = press(stateOf([action("The |")]), "Ctrl-i").state;
    expect(show(type(state, "gate"))).toEqual([action("The gate|", { italic: [[4, 8]] })]);
  });
});

describe("Ctrl+Alt+D puts two speeches side by side, as Final Draft's Dual Dialogue", () => {
  const maya = [cue("MAYA"), dialogue("Six.")];
  const tomas = [cue("TOMÁS"), dialogue("Seven.")];
  checkRows([
    [
      "from the first speech, beside the next",
      [cue("MA|YA"), dialogue("Six."), ...tomas],
      "Ctrl-Alt-d",
      [cue("MA|YA"), dialogue("Six."), cue("TOMÁS", { dual: true }), dialogue("Seven.")],
    ],
    [
      "from the last speech, beside the one before",
      [...maya, cue("TOMÁS"), dialogue("Sev|en.")],
      "Ctrl-Alt-d",
      [...maya, cue("TOMÁS", { dual: true }), dialogue("Sev|en.")],
    ],
    [
      "from the right column, back to one column",
      [...maya, cue("TOMÁS", { dual: true }), dialogue("Sev|en.")],
      "Ctrl-Alt-d",
      [...maya, cue("TOMÁS"), dialogue("Sev|en.")],
    ],
    [
      "from the left column, back to one column",
      [cue("MAYA"), dialogue("|Six."), cue("TOMÁS", { dual: true }), dialogue("Seven.")],
      "Ctrl-Alt-d",
      [cue("MAYA"), dialogue("|Six."), ...tomas],
    ],
    [
      "from the right column with a forced break, back to one column",
      [...maya, cue("TOMÁS", { dual: true, pageBreakBefore: true }), dialogue("Sev|en.")],
      "Ctrl-Alt-d",
      [...maya, cue("TOMÁS", { pageBreakBefore: true }), dialogue("Sev|en.")],
    ],
  ]);

  test.each([
    ["outside a speech", [action("Rain|."), ...maya]],
    [
      "when the next speech already has one beside it",
      [cue("ELLIS|"), dialogue("No."), ...maya, cue("TOMÁS", { dual: true }), dialogue("Seven.")],
    ],
    ["for a lone speech", [action("Rain."), cue("MAYA|"), dialogue("Six.")]],
    [
      "when the cue it would mark starts a new page",
      [cue("MA|YA"), dialogue("Six."), cue("TOMÁS", { pageBreakBefore: true }), dialogue("Seven.")],
    ],
    [
      "when a forced break inside the speech before keeps the two apart",
      [cue("MAYA"), dialogue("Six.", { pageBreakBefore: true }), cue("TOMÁS"), dialogue("Sev|en.")],
    ],
  ])("does nothing %s", (_name, before) => {
    expect(pressAll(before, ["Ctrl-Alt-d"])).toEqual({ elements: before, handled: false });
  });
});

test.each(FORMATS.map(({ name, key }) => [name, key.replace("Mod", "Ctrl")]))(
  "%s below the last element, where a double-click there leaves the caret, acts as at its end",
  (_name, key) => {
    const atItsEnd = stateOf([cue("MAYA"), dialogue("Six."), cue("TOMÁS"), dialogue("Seven.|")]);
    const below = apply(atItsEnd, atItsEnd.tr.setSelection(belowTheLastElement(atItsEnd.doc)));
    expect(show(press(below, key).state)).toEqual(show(press(atItsEnd, key).state));
  },
);

describe("the top bar shows a format pressed where the selection has it", () => {
  const pressed = (state: EditorState) =>
    FORMATS.filter((format) => format.active(state)).map((format) => format.name);
  const maya = [cue("MAYA"), dialogue("Six.")];
  test.each([
    ["none at a plain caret", [action("Rain|.")], []],
    ["bold inside bold text", [action("The ga|te", { bold: [[4, 8]] })], ["Bold"]],
    [
      "the styles a selection touches, not those beside it",
      [action("The {gate} is", { italic: [[4, 8]], underline: [[0, 3]] })],
      ["Italic"],
    ],
    [
      "centre when every element the selection touches is centred",
      [action("{Rain.", { centred: true }), action("Wind.}", { centred: true })],
      ["Centre"],
    ],
    [
      "no centre when one of them is not, as Ctrl+E then centres both",
      [action("{Rain.", { centred: true }), action("Wind.}")],
      [],
    ],
    [
      "dual dialogue in the left column",
      [cue("MAYA"), dialogue("Si|x."), cue("TOMÁS", { dual: true }), dialogue("Seven.")],
      ["Dual dialogue"],
    ],
    [
      "dual dialogue in the right column",
      [...maya, cue("TOM|ÁS", { dual: true }), dialogue("Seven.")],
      ["Dual dialogue"],
    ],
    [
      "no dual dialogue in a speech beside none",
      [cue("MAYA"), dialogue("Si|x."), cue("TOMÁS"), dialogue("Seven.")],
      [],
    ],
    [
      "page break on an element after a forced break",
      [action("Rain."), action("Wi|nd.", { pageBreakBefore: true })],
      ["Page break"],
    ],
  ])("%s", (_name, elements, expected) => {
    expect(pressed(stateOf(elements))).toEqual(expected);
  });

  test("with the whole script selected: only what every element has", () => {
    const every: Partial<Element> = { centred: true, pageBreakBefore: true, bold: [[0, 5]] };
    expect(pressed(wholeScriptSelected([action("Rain.|", every), action("Wind.", every)]))).toEqual(
      ["Bold", "Centre"],
    );
  });

  test("a style chosen at the caret, before anything is typed", () => {
    expect(pressed(press(stateOf([action("The |")]), "Ctrl-b").state)).toEqual(["Bold"]);
  });
});

describe("Ctrl+E centres, and Ctrl+Enter forces a page break, as commands on whole elements", () => {
  checkRows([
    [
      "centres the element",
      [action("THE END|")],
      "Ctrl-e",
      [action("THE END|", { centred: true })],
    ],
    ["again, does not", [action("THE END|", { centred: true })], "Ctrl-e", [action("THE END|")]],
    [
      "centres every element the selection touches",
      [action("TH{E", { centred: true }), action("EN}D")],
      "Ctrl-e",
      [action("TH{E", { centred: true }), action("EN}D", { centred: true })],
    ],
    [
      "forces a break before the element, wherever the caret",
      [action("Before."), action("Lat|er.")],
      "Ctrl-Enter",
      [action("Before."), action("Lat|er.", { pageBreakBefore: true })],
    ],
    [
      "again, removes it",
      [action("Lat|er.", { pageBreakBefore: true })],
      "Ctrl-Enter",
      [action("Lat|er.")],
    ],
    [
      "again, removes it from a speech beside another",
      [cue("MAYA"), dialogue("Six."), cue("TO|MÁS", { dual: true, pageBreakBefore: true })],
      "Ctrl-Enter",
      [cue("MAYA"), dialogue("Six."), cue("TO|MÁS", { dual: true })],
    ],
  ]);

  test("Ctrl+Enter over the whole script, selected, does nothing", () => {
    const all = wholeScriptSelected([action("Rain.|"), action("Wind.")]);
    expect(press(all, "Ctrl-Enter")).toEqual({ state: all, handled: false });
  });

  test.each([
    ["on the right column's cue", [cue("MAYA"), dialogue("Six."), cue("TO|MÁS", { dual: true })]],
    ["inside the left column", [cue("MAYA"), dialogue("Si|x."), cue("TOMÁS", { dual: true })]],
  ])("Ctrl+Enter adds no break that would part two speeches side by side, %s", (_name, before) => {
    expect(pressAll(before, ["Ctrl-Enter"])).toEqual({ elements: before, handled: false });
  });
});

describe("autocomplete", () => {
  const speeches = [
    cue("MARA"),
    dialogue("Go."),
    cue("MAYA"),
    dialogue("No."),
    cue("MARA"),
    dialogue("Now."),
  ];

  function typeThenPress(elements: readonly Element[], typed: string, keys: readonly string[]) {
    let state = type(stateOf(elements), typed);
    let handled = true;
    for (const key of keys) {
      const result = press(state, key);
      state = result.state;
      handled &&= result.handled;
    }
    return { elements: show(state), handled, popup: popupOf(state) };
  }

  const backspaceAsTheEditorAppliesIt = (state: EditorState) =>
    state.apply(state.tr.delete(state.selection.from - 1, state.selection.from));

  test("typing in a cue opens the popup: names, most used first, and the first's rest after the caret", () => {
    expect(popupOf(type(stateOf([...speeches, cue("|")]), "ma"))).toEqual({
      title: "Character",
      options: [
        { text: "MARA", uses: 2 },
        { text: "MAYA", uses: 1 },
      ],
      chosen: 0,
      ghost: "RA",
    });
  });

  test("after ' - ' in a heading, times of day, the script's most used first", () => {
    const sample = devScript("sample").elements;
    const typing = [...sample.slice(0, -1), heading("INT. HALCYON - WHEELHOUSE -|")];
    expect(popupOf(type(stateOf(typing), " "))).toEqual({
      title: "Time of day",
      options: [
        { text: "NIGHT", uses: 6 },
        { text: "CONTINUOUS", uses: 3 },
        { text: "DAY", uses: 0 },
        { text: "MORNING", uses: 0 },
        { text: "AFTERNOON", uses: 0 },
        { text: "EVENING", uses: 0 },
        { text: "DAWN", uses: 0 },
        { text: "DUSK", uses: 0 },
        { text: "LATER", uses: 0 },
        { text: "MOMENTS LATER", uses: 0 },
        { text: "SAME", uses: 0 },
        { text: "THE NEXT DAY", uses: 0 },
      ],
      chosen: 0,
      ghost: "NIGHT",
    });
  });

  test.each<readonly [string, Element[], string, string[], Element[]]>([
    [
      "Enter accepts the highlighted name",
      [...speeches, cue("|")],
      "ma",
      ["Enter"],
      [...speeches, cue("MARA|")],
    ],
    ["Tab accepts it too", [...speeches, cue("|")], "ma", ["Tab"], [...speeches, cue("MARA|")]],
    [
      "Shift+Enter accepts it, as Shift is often still down from the capitals",
      [...speeches, cue("|")],
      "MA",
      ["Shift-Enter"],
      [...speeches, cue("MARA|")],
    ],
    [
      "Shift+Tab accepts it too",
      [...speeches, cue("|")],
      "MA",
      ["Shift-Tab"],
      [...speeches, cue("MARA|")],
    ],
    [
      "Down chooses the next",
      [...speeches, cue("|")],
      "ma",
      ["ArrowDown", "Enter"],
      [...speeches, cue("MAYA|")],
    ],
    [
      "Up from the first chooses the last",
      [...speeches, cue("|")],
      "ma",
      ["ArrowUp", "Enter"],
      [...speeches, cue("MAYA|")],
    ],
    [
      "Down from the last comes round to the first",
      [...speeches, cue("|")],
      "ma",
      ["ArrowDown", "ArrowDown", "Enter"],
      [...speeches, cue("MARA|")],
    ],
    [
      "Esc closes it, so Enter then starts the dialogue as without it",
      [...speeches, cue("|")],
      "ma",
      ["Escape", "Enter"],
      [...speeches, cue("ma"), dialogue("|")],
    ],
    [
      "Esc closes it, and Ctrl+E reopens nothing, so Enter starts the dialogue",
      [...speeches, cue("|")],
      "ma",
      ["Escape", "Ctrl-e", "Enter"],
      [...speeches, cue("ma", { centred: true }), dialogue("|")],
    ],
    [
      "Esc closes it, and Ctrl+Enter reopens nothing, so Enter starts the dialogue",
      [...speeches, cue("|")],
      "ma",
      ["Escape", "Ctrl-Enter", "Enter"],
      [...speeches, cue("ma", { pageBreakBefore: true }), dialogue("|")],
    ],
    [
      "a name typed in full opens nothing, so Enter starts the dialogue",
      [...speeches, cue("|")],
      "mara",
      ["Enter"],
      [...speeches, cue("mara"), dialogue("|")],
    ],
    [
      "a new name opens nothing, so Enter starts the dialogue",
      [...speeches, cue("|")],
      "Zoe",
      ["Enter"],
      [...speeches, cue("Zoe"), dialogue("|")],
    ],
    [
      "an accepted name reads as the script writes it",
      [cue("Mara"), dialogue("Go."), cue("|")],
      "MA",
      ["Enter"],
      [cue("Mara"), dialogue("Go."), cue("Mara|")],
    ],
    [
      "an extension, from '('",
      [...speeches, cue("MARA |")],
      "(",
      ["Enter"],
      [...speeches, cue("MARA (CONT’D)|")],
    ],
    ["a transition", [transition("|")], "cu", ["Tab"], [transition("CUT TO:|")]],
    [
      "a prefix, with the space after it, as Final Draft writes it",
      [heading("|")],
      "e",
      ["Enter"],
      [heading("EXT. |")],
    ],
  ])("%s", (_name, before, typed, keys, after) => {
    expect(typeThenPress(before, typed, keys)).toEqual({
      elements: after,
      handled: true,
      popup: null,
    });
  });

  test("a heading part by part: accepting the prefix offers locations, then times of day", () => {
    let state = type(stateOf([heading("INT. HOUSE - NIGHT"), action("Dark."), heading("|")]), "i");
    expect(popupOf(state)).toMatchObject({
      title: "Prefix",
      options: [
        { text: "INT.", uses: 1 },
        { text: "INT./EXT.", uses: 0 },
        { text: "I/E.", uses: 0 },
      ],
    });
    state = press(state, "Enter").state;
    expect(show(state).at(-1)).toEqual(heading("INT. |"));
    expect(popupOf(state)).toMatchObject({
      title: "Location",
      options: [{ text: "HOUSE", uses: 1 }],
      ghost: "HOUSE",
    });
    state = press(state, "Tab").state;
    expect(show(state).at(-1)).toEqual(heading("INT. HOUSE - |"));
    expect(popupOf(state)).toMatchObject({ title: "Time of day", ghost: "NIGHT" });
    state = press(type(state, "d"), "Enter").state;
    expect(show(state).at(-1)).toEqual(heading("INT. HOUSE - DAY|"));
    expect(popupOf(state)).toBeNull();
    expect(show(press(state, "Enter").state).slice(-2)).toEqual([
      heading("INT. HOUSE - DAY"),
      action("|"),
    ]);
  });

  test("deleting at the end narrows the popup again", () => {
    const closed = type(stateOf([...speeches, cue("|")]), "maz");
    expect(popupOf(closed)).toBeNull();
    expect(
      popupOf(backspaceAsTheEditorAppliesIt(closed))?.options.map((option) => option.text),
    ).toEqual(["MARA", "MAYA"]);
  });

  test("names written since the script opened are suggested", () => {
    let state = stateOf([action("Rain.|")]);
    state = press(state, "Tab").state;
    state = press(type(state, "Zoe"), "Enter").state;
    state = press(press(type(state, "Hi."), "Enter").state, "Tab").state;
    expect(show(state)).toEqual([action("Rain."), cue("Zoe"), dialogue("Hi."), cue("|")]);
    expect(popupOf(type(state, "z"))?.options).toEqual([{ text: "ZOE", uses: 1 }]);
  });

  test("moving the caret closes the popup, and moving it back does not reopen it", () => {
    const open = type(stateOf([...speeches, cue("|")]), "ma");
    const end = open.selection.from;
    const moved = open.apply(open.tr.setSelection(TextSelection.create(open.doc, end - 1)));
    expect(popupOf(moved)).toBeNull();
    const back = moved.apply(moved.tr.setSelection(TextSelection.create(moved.doc, end)));
    expect(popupOf(back)).toBeNull();
  });

  test("typing before an element's end, or in action, opens nothing", () => {
    expect(popupOf(type(stateOf([...speeches, cue("|A")]), "M"))).toBeNull();
    expect(popupOf(type(stateOf([...speeches, action("|")]), "Ma"))).toBeNull();
  });

  test.each(["ArrowDown", "ArrowUp", "Escape"])(
    "with no popup open, %s is left to the caret and the window",
    (key) => {
      expect(press(stateOf([...speeches, cue("ma|")]), key).handled).toBe(false);
    },
  );

  test("with the popup open, Shift+Down and Shift+Up are left to the selection", () => {
    const open = type(stateOf([...speeches, cue("|")]), "ma");
    expect(press(open, "Shift-ArrowDown").handled).toBe(false);
    expect(press(open, "Shift-ArrowUp").handled).toBe(false);
  });

  describe("an empty cue lists the scene's speakers before typing", () => {
    const names = (state: EditorState) => popupOf(state)?.options.map((option) => option.text);
    const pressEach = (state: EditorState, ...keys: string[]) =>
      keys.reduce((next, key) => press(next, key).state, state);
    const before = [heading("INT. CAR - DAY"), cue("TEO"), dialogue("Hi.")];
    const exchange = [
      heading("EXT. QUAY - NIGHT"),
      cue("MARA"),
      dialogue("Go."),
      cue("ROWE"),
      dialogue("No."),
      cue("MARA"),
    ];
    const speaking = [...before, ...exchange, dialogue("Now.|")];
    const spoken = [...before, ...exchange, dialogue("Now.")];

    test("in an exchange, Enter, Tab, Enter reaches the other speaker's dialogue", () => {
      const open = pressEach(stateOf(speaking), "Enter", "Tab");
      expect(show(open)).toEqual([...spoken, cue("|")]);
      expect(popupOf(open)).toEqual({
        title: "Character",
        options: [
          { text: "ROWE", uses: 1 },
          { text: "MARA", uses: 2 },
        ],
        chosen: 0,
        ghost: "ROWE",
      });
      const accepted = press(open, "Enter").state;
      expect(show(accepted)).toEqual([...spoken, cue("ROWE"), dialogue("|")]);
      expect(popupOf(accepted)).toBeNull();
    });

    test("Shift+Enter accepts too, and Down first chooses the next", () => {
      const open = pressEach(stateOf(speaking), "Enter", "Tab");
      expect(show(pressEach(open, "ArrowDown", "Shift-Enter"))).toEqual([
        ...spoken,
        cue("MARA"),
        dialogue("|"),
      ]);
    });

    test("above a speech already there, accepting writes only the name", () => {
      const following = [paren("(low)"), dialogue("Wait.")];
      const cleared = backspaceAsTheEditorAppliesIt(stateOf([...spoken, cue("X|"), ...following]));
      expect(names(cleared)).toEqual(["ROWE", "MARA"]);
      expect(show(press(cleared, "Enter").state)).toEqual([...spoken, cue("ROWE|"), ...following]);
    });

    test.each<[string, Element[], string[] | undefined]>([
      [
        "after Action breaks the exchange",
        [...spoken, action("Rain."), action("|")],
        ["ROWE", "MARA"],
      ],
      [
        "beside a dual cue, whose right side spoke last",
        [cue("MARA"), dialogue("Go."), cue("ROWE", { dual: true }), dialogue("No."), action("|")],
        ["MARA", "ROWE"],
      ],
      [
        "before the first heading",
        [cue("MARA"), dialogue("Go."), action("|"), ...before],
        ["MARA"],
      ],
      [
        "in a scene where nobody has spoken",
        [...spoken, heading("INT. HUT - DAY"), action("|")],
        undefined,
      ],
      [
        "with only later speakers",
        [heading("INT. HUT - DAY"), action("|"), cue("MARA")],
        undefined,
      ],
    ])("%s", (_name, elements, expected) => {
      expect(names(press(stateOf(elements), "Ctrl-3").state)).toEqual(expected);
      expect(names(run(stateOf(elements), setElementType("character")))).toEqual(expected);
    });

    test("on a dual pair's right side, starts with who speaks before the left", () => {
      const right = { dual: true } as const;
      const following = dialogue("Yes.");
      const cleared = backspaceAsTheEditorAppliesIt(
        stateOf([...spoken, cue("X|", right), following]),
      );
      expect(names(cleared)).toEqual(["ROWE", "MARA"]);
      expect(show(press(cleared, "Enter").state)).toEqual([
        ...spoken,
        cue("ROWE|", right),
        following,
      ]);
    });

    test("Tab after Action text starts a cue with the list", () => {
      const state = press(stateOf([...spoken, action("Rain.|")]), "Tab").state;
      expect(show(state).slice(-2)).toEqual([action("Rain."), cue("|")]);
      expect(names(state)).toEqual(["ROWE", "MARA"]);
    });

    test("lists everyone in the scene, the last speaker included, however many", () => {
      const crowd = Array.from({ length: 12 }, (_, i) => `EXTRA ${String.fromCharCode(65 + i)}`);
      const elements = [...crowd.flatMap((name) => [cue(name), dialogue("Hi.")]), action("|")];
      const [last, ...others] = [...crowd].reverse();
      expect(names(press(stateOf(elements), "Tab").state)).toEqual([...others, last]);
    });

    test.each(["Tab", "Shift-Tab"])("%s there still makes it a Transition", (key) => {
      const state = pressEach(stateOf(speaking), "Enter", "Tab", key);
      expect(show(state)).toEqual([...spoken, transition("|")]);
      expect(popupOf(state)?.title).toBe("Transition");
    });

    test("Escape leaves the cue empty", () => {
      const state = pressEach(stateOf(speaking), "Enter", "Tab", "Escape");
      expect(show(state)).toEqual([...spoken, cue("|")]);
      expect(popupOf(state)).toBeNull();
    });

    test("typing a letter returns to the draft's names, and deleting it to the scene's", () => {
      const open = pressEach(stateOf(speaking), "Enter", "Tab");
      const typed = type(open, "t");
      expect(names(typed)).toEqual(["TEO"]);
      expect(names(backspaceAsTheEditorAppliesIt(typed))).toEqual(["ROWE", "MARA"]);
    });

    test("moving the caret there opens nothing", () => {
      const state = stateOf([...spoken.slice(0, -1), dialogue("Now.|"), cue("")]);
      const end = state.doc.content.size - 1;
      const moved = state.apply(state.tr.setSelection(TextSelection.create(state.doc, end)));
      expect(show(moved)).toEqual([...spoken, cue("|")]);
      expect(popupOf(moved)).toBeNull();
    });
  });

  describe("an opened parenthesis offers (CONT’D)", () => {
    const quay = heading("EXT. QUAY - NIGHT");
    const mara = [cue("MARA"), dialogue("Go.")];
    const rowe = [cue("ROWE"), dialogue("No.")];
    const first = (elements: readonly Element[]) =>
      popupOf(type(stateOf([...elements, cue("MARA |")]), "("))?.options[0]?.text;

    test.each<[string, Element[], string]>([
      ["after her speech and Action", [quay, ...mara, action("Rain.")], "(CONT’D)"],
      ["after ROWE answers", [quay, ...mara, action("Rain."), ...rowe], "(V.O.)"],
      ["in a new scene", [quay, ...mara, heading("INT. HUT - DAY"), action("Rain.")], "(V.O.)"],
    ])("%s", (_name, elements, expected) => {
      expect(first(elements)).toBe(expected);
    });
  });

  describe("an empty transition lists the transitions before typing", () => {
    const finalDraftsNine = [
      "CUT TO:",
      "FADE IN:",
      "FADE OUT",
      "FADE TO:",
      "DISSOLVE TO:",
      "BACK TO:",
      "MATCH CUT TO:",
      "JUMP CUT TO:",
      "FADE TO BLACK",
    ];
    const theWritersOwn = "SMASH CUT TO:";
    const transitions = [...finalDraftsNine, theWritersOwn];
    const texts = (state: EditorState) => popupOf(state)?.options.map((option) => option.text);

    test("Tab from an empty cue opens the popup with all ten, CUT TO: highlighted in full", () => {
      const state = press(stateOf([cue("|")]), "Tab").state;
      expect(show(state)).toEqual([transition("|")]);
      expect(popupOf(state)).toEqual({
        title: "Transition",
        options: transitions.map((text) => ({ text, uses: 0 })),
        chosen: 0,
        ghost: "CUT TO:",
      });
    });

    test("the script's own transition comes first", () => {
      const state = press(stateOf([transition("SMASH CUT TO:"), cue("|")]), "Tab").state;
      expect(texts(state)).toEqual([theWritersOwn, ...finalDraftsNine]);
    });

    test("Enter there writes CUT TO:", () => {
      const state = press(press(stateOf([cue("|")]), "Tab").state, "Enter").state;
      expect(show(state)).toEqual([transition("CUT TO:|")]);
      expect(popupOf(state)).toBeNull();
    });

    test("Down then Enter writes the next", () => {
      const open = press(stateOf([cue("|")]), "Tab").state;
      const state = press(press(open, "ArrowDown").state, "Enter").state;
      expect(show(state)).toEqual([transition("FADE IN:|")]);
    });

    test.each(["Tab", "Shift-Tab"])(
      "%s there changes the element as on any empty one: an empty Scene Heading, no popup",
      (key) => {
        const open = press(stateOf([cue("|")]), "Tab").state;
        const result = press(open, key);
        expect(result.handled).toBe(true);
        expect(show(result.state)).toEqual([heading("|")]);
        expect(popupOf(result.state)).toBeNull();
      },
    );

    test("typing a letter narrows it, and Tab then accepts", () => {
      const typed = type(press(stateOf([cue("|")]), "Tab").state, "s");
      expect(texts(typed)).toEqual(["SMASH CUT TO:"]);
      expect(popupOf(typed)?.ghost).toBe("MASH CUT TO:");
      expect(show(press(typed, "Tab").state)).toEqual([transition("SMASH CUT TO:|")]);
    });

    test("Ctrl+6 on an empty dialogue opens it, as the top bar's Transition does", () => {
      expect(texts(press(stateOf([dialogue("|")]), "Ctrl-6").state)).toEqual(transitions);
      expect(texts(run(stateOf([action("|")]), setElementType("transition")))).toEqual(transitions);
    });

    test("Ctrl+6 on a dialogue with text opens nothing", () => {
      const state = press(stateOf([dialogue("cut|")]), "Ctrl-6").state;
      expect(show(state)).toEqual([transition("cut|")]);
      expect(popupOf(state)).toBeNull();
    });

    test("moving the caret into an existing empty transition opens nothing", () => {
      const state = stateOf([action("Rain.|"), transition("")]);
      const end = state.doc.content.size - 1;
      const moved = state.apply(state.tr.setSelection(TextSelection.create(state.doc, end)));
      expect(show(moved)).toEqual([action("Rain."), transition("|")]);
      expect(popupOf(moved)).toBeNull();
    });

    test("deleting a transition's text back to empty opens it", () => {
      expect(texts(backspaceAsTheEditorAppliesIt(type(stateOf([transition("|")]), "x")))).toEqual(
        transitions,
      );
    });
  });
});

describe("undo and redo", () => {
  function undoSteps(state: EditorState): Element[][] {
    const shown: Element[][] = [];
    let result = press(state, "Ctrl-z");
    while (result.handled) {
      shown.push(show(result.state));
      result = press(result.state, "Ctrl-z");
    }
    return shown;
  }

  test("a burst of typing is one step, and Ctrl+Z puts the caret back where it was", () => {
    const state = typeEach(stateOf([action("Rain.|")]), " It stops.");
    expect(undoSteps(state)).toEqual([[action("Rain.|")]]);
  });

  test("a pause of more than half a second ends the burst; a shorter one does not", () => {
    let state = typeEach(stateOf([action("Rain.|")]), " It");
    pause(400);
    state = typeEach(state, " stops");
    pause(600);
    state = typeEach(state, " now.");
    expect(undoSteps(state)).toEqual([[action("Rain. It stops|")], [action("Rain.|")]]);
  });

  test("typing somewhere else starts a new step", () => {
    let state = typeEach(stateOf([action("Rain.|"), action("Wind.")]), "!");
    state = apply(state, state.tr.setSelection(TextSelection.create(state.doc, 14)));
    state = typeEach(state, "?");
    expect(show(state)).toEqual([action("Rain.!"), action("Wind.?|")]);
    expect(undoSteps(state)).toEqual([
      [action("Rain.!"), action("Wind.|")],
      [action("Rain.|"), action("Wind.")],
    ]);
  });

  test.each(["Ctrl-Shift-z", "Ctrl-y"])("%s redoes, the caret after what it redid", (key) => {
    const undone = press(typeEach(stateOf([action("Rain.|")]), " It stops."), "Ctrl-z").state;
    expect(show(press(undone, key).state)).toEqual([action("Rain. It stops.|")]);
  });

  test("an element change is a step of its own, apart from the typing around it", () => {
    let state = typeEach(stateOf([action("|")]), "mara");
    state = press(state, "Ctrl-3").state;
    state = typeEach(state, " jones");
    expect(undoSteps(state)).toEqual([[cue("mara|")], [action("mara|")], [action("|")]]);
  });

  test("the top bar's element change too", () => {
    const state = run(typeEach(stateOf([action("|")]), "mara"), setElementType("character"));
    expect(undoSteps(state)).toEqual([[action("mara|")], [action("|")]]);
  });

  test("an element's own shortcut is no step, and the typing around it stays one burst", () => {
    const typed = typeEach(stateOf([action("|")]), "Rain");
    const pressed = press(typed, "Ctrl-2");
    expect(pressed.handled).toBe(true);
    expect(undoSteps(typeEach(pressed.state, "."))).toEqual([[action("|")]]);
  });

  test("Enter inside the text is a step apart from the typing just before it", () => {
    const state = press(typeEach(stateOf([action("|.")]), "Rain"), "Enter").state;
    expect(show(state)).toEqual([action("Rain"), action("|.")]);
    expect(undoSteps(state)).toEqual([[action("Rain|.")], [action("|.")]]);
  });

  test("Enter starts a step, and typing straight after joins it", () => {
    let state = typeEach(stateOf([action("|")]), "Rain.");
    state = typeEach(press(state, "Enter").state, "Wind.");
    expect(show(state)).toEqual([action("Rain."), action("Wind.|")]);
    expect(undoSteps(state)).toEqual([[action("Rain.|")], [action("|")]]);
  });

  test("Enter at an element's start is a step that typing straight after joins", () => {
    const state = typeEach(press(stateOf([cue("|MARA")]), "Enter").state, "x");
    expect(show(state)).toEqual([cue(""), cue("x|MARA")]);
    expect(undoSteps(state)).toEqual([[cue("|MARA")]]);
  });

  test("Tab starting an element is a step that typing joins, as Enter is", () => {
    const state = typeEach(press(stateOf([cue("MARA|")]), "Tab").state, "quietly");
    expect(show(state)).toEqual([cue("MARA"), paren("(quietly|)")]);
    expect(undoSteps(state)).toEqual([[cue("MARA|")]]);
  });

  test("Enter after dialogue, Tab, and a name: each Ctrl+Z takes back one", () => {
    let state = press(stateOf([cue("MARA"), dialogue("Hi.|")]), "Enter").state;
    state = typeEach(press(state, "Tab").state, "TEO");
    expect(undoSteps(state)).toEqual([
      [cue("MARA"), dialogue("Hi."), cue("|")],
      [cue("MARA"), dialogue("Hi."), action("|")],
      [cue("MARA"), dialogue("Hi.|")],
    ]);
  });

  test.each<[string, Element[], string]>([
    ["Ctrl+B", [action("The {gate} is locked.")], "Ctrl-b"],
    ["Ctrl+I", [action("The {gate} is locked.")], "Ctrl-i"],
    ["Ctrl+U", [action("The {gate} is locked.")], "Ctrl-u"],
    ["Ctrl+E", [action("THE END|")], "Ctrl-e"],
    ["Ctrl+Enter", [action("Before."), action("Lat|er.")], "Ctrl-Enter"],
    [
      "Ctrl+Alt+D",
      [cue("MA|YA"), dialogue("Six."), cue("TOMÁS"), dialogue("Seven.")],
      "Ctrl-Alt-d",
    ],
  ])(
    "%s is a step of its own, which Ctrl+Z takes back with the selection",
    (_name, before, key) => {
      const changed = press(stateOf(before), key);
      expect(changed.handled).toBe(true);
      expect(show(changed.state)).not.toEqual(before);
      expect(undoSteps(changed.state)).toEqual([before]);
    },
  );

  test("typing just before and after a format key stays apart from it", () => {
    let state = typeEach(stateOf([action("THE END|")]), "!");
    state = typeEach(press(state, "Ctrl-e").state, "!");
    expect(undoSteps(state)).toEqual([
      [action("THE END!|", { centred: true })],
      [action("THE END!|")],
      [action("THE END|")],
    ]);
  });

  test.each<[string, Element[], string]>([
    ["Ctrl+Enter", [action("Before."), action("Later|")], "Ctrl-Enter"],
    ["Ctrl+Alt+D", [cue("MAYA"), dialogue("Six."), cue("TOMÁS|")], "Ctrl-Alt-d"],
  ])(
    "typing just before and after %s, at the changed element's end, stays apart from it",
    (_name, before, key) => {
      const typedBefore = typeEach(stateOf(before), "!");
      const changed = press(typedBefore, key).state;
      expect(show(changed)).not.toEqual(show(typedBefore));
      expect(undoSteps(typeEach(changed, "!"))).toEqual([show(changed), show(typedBefore), before]);
    },
  );

  describe("with autocomplete", () => {
    const speeches = [cue("MARA"), dialogue("Go."), cue("MAYA"), dialogue("No.")];

    test("an accepted suggestion is a step of its own: Ctrl+Z gives back what was typed", () => {
      const typed = typeEach(stateOf([...speeches, cue("|")]), "ma");
      const accepted = press(typed, "Enter").state;
      expect(show(accepted).at(-1)).toEqual(cue("MARA|"));
      expect(undoSteps(accepted).map((shown) => shown.at(-1))).toEqual([cue("ma|"), cue("|")]);
    });

    test("undo and redo open no popup; typing does", () => {
      let state = typeEach(stateOf([...speeches, cue("|")]), "ma");
      pause(600);
      state = typeEach(state, "z");
      expect(popupOf(state)).toBeNull();
      const undone = press(state, "Ctrl-z").state;
      expect(show(undone).at(-1)).toEqual(cue("ma|"));
      expect(popupOf(undone)).toBeNull();
      expect(popupOf(press(press(undone, "Ctrl-z").state, "Ctrl-y").state)).toBeNull();
      expect(popupOf(type(undone, "r"))?.options).toEqual([{ text: "MARA", uses: 1 }]);
    });

    test("a next speaker accepted is one step with the dialogue it starts, apart from the words after, and undo and redo open no list", () => {
      let state = press(
        press(stateOf([...speeches.slice(0, -1), dialogue("No.|")]), "Enter").state,
        "Tab",
      ).state;
      state = typeEach(press(state, "Enter").state, "Yes.");
      expect(show(state).slice(-2)).toEqual([cue("MARA"), dialogue("Yes.|")]);
      const wordsUndone = press(state, "Ctrl-z").state;
      expect(show(wordsUndone).slice(-2)).toEqual([cue("MARA"), dialogue("|")]);
      const nameUndone = press(wordsUndone, "Ctrl-z").state;
      expect(show(nameUndone).slice(-2)).toEqual([dialogue("No."), cue("|")]);
      expect(popupOf(nameUndone)).toBeNull();
      const cueUndone = press(nameUndone, "Ctrl-z").state;
      expect(show(cueUndone).slice(-2)).toEqual([dialogue("No."), action("|")]);
      const redone = press(cueUndone, "Ctrl-y").state;
      expect(show(redone).slice(-2)).toEqual([dialogue("No."), cue("|")]);
      expect(popupOf(redone)).toBeNull();
    });

    test("a transition accepted in an empty one is a step of its own after the element change", () => {
      const accepted = press(press(stateOf([cue("|")]), "Tab").state, "Enter").state;
      expect(undoSteps(accepted)).toEqual([[transition("|")], [cue("|")]]);
    });
  });
});
