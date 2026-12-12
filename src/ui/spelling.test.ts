import type { Node } from "prosemirror-model";
import { type EditorState, TextSelection, type Transaction } from "prosemirror-state";
import { describe, expect, it, vi } from "vitest";
import { action, cue, dialogue, heading } from "../core/fixtures/scripts.ts";
import { misspelled } from "../core/spelling.ts";
import { popupOf } from "./autocomplete.ts";
import { apply, elementStart, press, run, show, stateOf } from "./editor-harness.ts";
import { elementTypeOf } from "./editor-model.ts";
import { bundledDictionary } from "./fixtures/dictionary.ts";
import { DictionaryWords, learnedWords } from "./known-words.ts";
import { toggleSceneFocus } from "./scene-focus.ts";
import {
  applySpelling,
  drawSquiggles,
  nextMisspelling,
  openSpellingMenu,
  spellingMenu,
  squigglesOf,
} from "./spelling.ts";

const dictionary = bundledDictionary();

const flagged = (node: Node) => misspelled(dictionary, elementTypeOf(node), node.textContent);

function checked(state: EditorState, writers: readonly string[] = []) {
  const known = new Set([...learnedWords(state), ...writers]);
  const { tr, held } = drawSquiggles(state, flagged, known);
  return { state: tr ? apply(state, tr) : state, held };
}

const squiggled = (state: EditorState) =>
  [...squigglesOf(state)]
    .sort((a, b) => a.from - b.from)
    .map(({ from, to }) => state.doc.textBetween(from, to));

describe("spell check's squiggles", () => {
  const script = [
    heading("EXT./ INT. HARBOUR OFFICE - NIGHT"),
    action("Okafor recieves the Halcyon’s log at the harbour.|"),
    cue("OKAFOR"),
    dialogue("Teh tide is wrong."),
  ];

  it("learns the script's character names and locations, and marks the rest", () => {
    expect(squiggled(checked(stateOf(script)).state)).toEqual(["recieves", "Halcyon’s", "Teh"]);
  });

  it("accepts the writer's words in any capitals, and their possessives", () => {
    expect(squiggled(checked(stateOf(script), ["halcyon"]).state)).toEqual(["recieves", "Teh"]);
  });

  it("learns a name as each cue writes its accents", () => {
    const script = [cue("IN\u0303AKI"), dialogue("In\u0303aki waits.|"), cue("IÑAKI")];
    expect(squiggled(checked(stateOf(script)).state)).toEqual([]);
  });

  it("holds the word the caret ends until the caret leaves it", () => {
    const typing = checked(stateOf([action("The tide is wrnog|")]));
    expect(squiggled(typing.state)).toEqual([]);
    const { state } = typing;
    const moved = apply(state, state.tr.setSelection(TextSelection.create(state.doc, 1)));
    const left = checked(moved);
    expect(left.held).toBeNull();
    expect(squiggled(left.state)).toEqual(["wrnog"]);
  });

  it("goes with F7 to the word the caret ends, which has no squiggle yet", () => {
    const typing = checked(stateOf([action("The tide is wrnog|")]));
    const held = nextMisspelling(typing.state, typing.held);
    expect(held && typing.state.doc.textBetween(held.from, held.to)).toBe("wrnog");
  });

  it("keeps a squiggle with its word as typing goes before or just after it, until the next check, and drops it for typing inside it", () => {
    const { state } = checked(stateOf([action("|The tide is wrnog")]));
    expect(squiggled(state)).toEqual(["wrnog"]);
    const before = apply(state, state.tr.insertText("Now ", 1));
    expect(squiggled(before)).toEqual(["wrnog"]);
    const end = before.doc.content.size - 1;
    expect(squiggled(apply(before, before.tr.insertText("s", end)))).toEqual(["wrnog"]);
    expect(squiggled(apply(before, before.tr.insertText("o", end - 3)))).toEqual([]);
  });

  it("drops a squiggle when Enter splits its word", () => {
    const { state } = checked(stateOf([action("Mara rec|ieves it.")]));
    expect(squiggled(state)).toEqual(["recieves"]);
    const split = press(state, "Enter").state;
    expect(split.doc.childCount).toBe(2);
    expect(squiggled(split)).toEqual([]);
  });

  it("goes with F7 to the misspelling the caret is in, else the next, round the script", () => {
    const { state } = checked(stateOf([action("|Teh tide is wrnog."), dialogue("Halcyn waits.")]));
    const visit = (from: number, to = from) => {
      const at = apply(state, state.tr.setSelection(TextSelection.create(state.doc, from, to)));
      const next = nextMisspelling(at, null);
      return next && at.doc.textBetween(next.from, next.to);
    };
    const [teh, wrnog, halcyn] = [...squigglesOf(state)].sort((a, b) => a.from - b.from);
    if (!teh || !wrnog || !halcyn) throw new Error("Three squiggles expected");
    expect(visit(1)).toBe("Teh");
    expect(visit(teh.from, teh.to)).toBe("wrnog");
    expect(visit(wrnog.to + 1)).toBe("Halcyn");
    expect(visit(halcyn.from, halcyn.to)).toBe("Teh");
  });

  it("draws its squiggles over the script, leaving its text and formats as they were", () => {
    const script = [action("|Mara recieves it.", { bold: [[5, 13]] })];
    const { state } = checked(stateOf(script));
    expect(squiggled(state)).toEqual(["recieves"]);
    expect(show(state)).toEqual(script);
  });

  it("goes with F7 only to the misspellings of the focused scene, the word the caret ends included", () => {
    const { state } = checked(
      stateOf([
        heading("INT. HARBOUR - NIGHT"),
        action("Teh tide."),
        heading("|EXT. PIER - DAY"),
        action("It is wrnog, and teh rest."),
        heading("INT. HOLD - LATER"),
        action("Halcyn waits."),
      ]),
    );
    const focused = run(state, toggleSceneFocus);
    const at = (from: number, to = from) =>
      apply(focused, focused.tr.setSelection(TextSelection.create(focused.doc, from, to)));
    const word = (place: { from: number; to: number } | null) =>
      place && focused.doc.textBetween(place.from, place.to);
    const squiggles = [...squigglesOf(focused)].sort((a, b) => a.from - b.from);
    const [teh, wrnog, tehAgain, halcyn] = squiggles;
    if (!teh || !wrnog || !tehAgain || !halcyn) throw new Error("Four squiggles expected");
    expect(word(nextMisspelling(at(1), null))).toBe("wrnog");
    expect(word(nextMisspelling(at(tehAgain.from, tehAgain.to), null))).toBe("wrnog");
    expect(word(nextMisspelling(at(1), { from: teh.from, to: teh.to }))).toBe("wrnog");
    expect(word(nextMisspelling(at(1), { from: halcyn.from, to: halcyn.to }))).toBe("wrnog");
    expect(word(nextMisspelling(at(1), { from: tehAgain.from, to: tehAgain.to }))).toBe("teh");
  });

  it("counts a caret at a squiggle's end as in it, and goes on from a selection that ends where one starts", () => {
    const { state } = checked(stateOf([action("|Teh tide is wrnog.")]));
    const [teh, wrnog] = [...squigglesOf(state)].sort((a, b) => a.from - b.from);
    if (!teh || !wrnog) throw new Error("Two squiggles expected");
    const visit = (from: number, to = from) => {
      const at = apply(state, state.tr.setSelection(TextSelection.create(state.doc, from, to)));
      const next = nextMisspelling(at, null);
      return next && at.doc.textBetween(next.from, next.to);
    };
    expect(visit(teh.to)).toBe("Teh");
    expect(visit(teh.to + 1, wrnog.from)).toBe("wrnog");
  });

  it("keeps the squiggles of an element typed in until its check answers", () => {
    const { state } = checked(stateOf([action("Halcyn waits.|"), dialogue("Teh Halcyn.")]));
    const edited = apply(state, state.tr.insertText("!", elementStart(state.doc, 1) - 1));
    const typedIn = edited.doc.child(0);
    const checkedBeforeTyping = (node: Node) => (node === typedIn ? undefined : flagged(node));
    const { tr } = drawSquiggles(edited, checkedBeforeTyping, new Set());
    expect(squiggled(tr ? apply(edited, tr) : edited)).toEqual(["Halcyn", "Teh", "Halcyn"]);
  });

  it.each([
    ["grew at its end", "Teh", "x", 4, "Tehx"],
    ["grew at its start", "Teh", "x", 1, "xTeh"],
  ])("redraws a squiggle whose word %s once checked", (_, word, typed, at, grown) => {
    const { state } = checked(stateOf([action(`|${word} tide.`)]));
    const edited = apply(state, state.tr.insertText(typed, at));
    const caretAway = apply(
      edited,
      edited.tr.setSelection(TextSelection.create(edited.doc, edited.doc.content.size - 1)),
    );
    const grownAt = (node: Node) => {
      const start = node.textContent.indexOf(grown);
      return [{ start, end: start + grown.length, text: grown }];
    };
    const { tr } = drawSquiggles(caretAway, grownAt, new Set());
    expect(squiggled(tr ? apply(caretAway, tr) : caretAway)).toEqual([grown]);
  });

  it("draws nothing again when nothing changed", () => {
    const { state } = checked(stateOf(script));
    expect(drawSquiggles(state, flagged, learnedWords(state)).tr).toBeNull();
  });

  it("drops the squiggles of a word just added, even in an element no check has answered for", () => {
    const { state } = checked(stateOf([action("Halcyn waits.|"), dialogue("Teh Halcyn.")]));
    expect(squiggled(state)).toEqual(["Halcyn", "Teh", "Halcyn"]);
    const edited = apply(state, state.tr.insertText("!", elementStart(state.doc, 1) - 1));
    const typedIn = edited.doc.child(0);
    const checkedBeforeTyping = (node: Node) => (node === typedIn ? undefined : flagged(node));
    const { tr } = drawSquiggles(edited, checkedBeforeTyping, new Set(["halcyn"]));
    expect(squiggled(tr ? apply(edited, tr) : edited)).toEqual(["Teh"]);
  });
});

describe("a dictionary changed on the other computer", () => {
  it("redraws the open script for words replaced, even by as many, and deleted, not just added", async () => {
    let disk: readonly string[] = ["recieves"];
    let state = stateOf([action("Teh tide |recieves the signal.")]);
    const words = new DictionaryWords({ read: async () => disk, add: async () => {} }, () => {
      state = checked(state, words.words).state;
    });
    await words.reload();
    expect(squiggled(state)).toEqual(["Teh"]);

    disk = ["teh"];
    await words.reload();
    expect(squiggled(state)).toEqual(["recieves"]);

    disk = [];
    await words.reload();
    expect(squiggled(state)).toEqual(["Teh", "recieves"]);
  });

  it("holds a word added twice once", async () => {
    const words = new DictionaryWords({ read: async () => ["teh"], add: async () => {} }, () => {});
    await words.reload();
    await words.add("teh");
    expect(words.words).toEqual(["teh"]);
  });

  it("keeps a local word added while a remote dictionary read is in flight", async () => {
    const reading = Promise.withResolvers<void>();
    const reply = Promise.withResolvers<readonly string[]>();
    const added: string[] = [];
    const words = new DictionaryWords(
      {
        read: () => {
          reading.resolve();
          return reply.promise;
        },
        add: async (word) => {
          added.push(word);
        },
      },
      () => {},
    );
    const reloaded = words.reload();
    await reading.promise;
    const adding = words.add("recieves");
    await Promise.resolve();
    expect(added).toEqual([]);
    reply.resolve(["teh"]);
    await Promise.all([reloaded, adding]);

    expect(added).toEqual(["recieves"]);
    expect(words.words).toEqual(["teh", "recieves"]);
  });
});

describe("the spelling menu", () => {
  function menuOnBoldMisspelling(): EditorState {
    const { state } = checked(stateOf([action("|Mara recieves it.", { bold: [[5, 13]] })]));
    const [squiggle] = squigglesOf(state);
    if (!squiggle) throw new Error("No squiggle");
    const word = state.doc.textBetween(squiggle.from, squiggle.to);
    return run(state, openSpellingMenu(squiggle.from, squiggle.to, dictionary.suggest(word)));
  }

  it("replaces the word and its squiggle with the chosen spelling, keeping its formats, as one undo step", () => {
    const state = menuOnBoldMisspelling();
    expect(spellingMenu(state)?.options[0]).toBe("receives");
    expect(show(state)).toEqual([action("Mara {recieves} it.", { bold: [[5, 13]] })]);
    const replaced = press(state, "Enter");
    expect(replaced.handled).toBe(true);
    expect(show(replaced.state)).toEqual([action("Mara receives| it.", { bold: [[5, 13]] })]);
    expect(spellingMenu(replaced.state)).toBeNull();
    expect(squiggled(replaced.state)).toEqual([]);
    const undone = press(replaced.state, "Ctrl-z").state;
    expect(fromText(undone)).toBe("Mara recieves it.");
  });

  it("chooses with the arrows, round the list, and closes on Esc, giving the keys back to the screenplay", () => {
    const state = menuOnBoldMisspelling();
    const options = spellingMenu(state)?.options ?? [];
    const second = press(press(state, "ArrowDown").state, "Enter").state;
    expect(fromText(second)).toBe(`Mara ${options[1]} it.`);
    const addToDictionaryRow = options.length;
    expect(spellingMenu(press(state, "ArrowUp").state)?.chosen).toBe(addToDictionaryRow);
    const closed = press(state, "Escape");
    expect(closed.handled).toBe(true);
    expect(spellingMenu(closed.state)).toBeNull();
    expect(fromText(closed.state)).toBe("Mara recieves it.");
    expect(press(closed.state, "ArrowDown").handled).toBe(false);
  });

  it.each(["Shift-Enter", "Shift-Tab"])(
    "takes the highlighted spelling on %s too, as Shift may still be down",
    (key) => {
      const replaced = press(menuOnBoldMisspelling(), key);
      expect(replaced.handled).toBe(true);
      expect(show(replaced.state)).toEqual([action("Mara receives| it.", { bold: [[5, 13]] })]);
      expect(spellingMenu(replaced.state)).toBeNull();
    },
  );

  it("leaves Shift+Down and Shift+Up to the selection", () => {
    const state = menuOnBoldMisspelling();
    expect(press(state, "Shift-ArrowDown").handled).toBe(false);
    expect(press(state, "Shift-ArrowUp").handled).toBe(false);
  });

  it("gives the spelling the formats of the word's first letter", () => {
    const { state } = checked(stateOf([action("|Mara recieves it.", { italic: [[5, 6]] })]));
    const [squiggle] = squigglesOf(state);
    if (!squiggle) throw new Error("No squiggle");
    const opened = run(state, openSpellingMenu(squiggle.from, squiggle.to, ["receives"]));
    expect(show(press(opened, "Enter").state)).toEqual([
      action("Mara receives| it.", { italic: [[5, 13]] }),
    ]);
  });

  it("opens no autocomplete popup at the caret with the spelling it takes", () => {
    const state = run(
      stateOf([cue("MARA"), dialogue("Hi."), cue("|MRA")]),
      openSpellingMenu(12, 15, ["MAR"]),
    );
    const taken = press(state, "Enter").state;
    expect(show(taken).at(-1)).toEqual(cue("MAR|"));
    expect(popupOf(taken)).toBeNull();
  });

  it("takes the highlighted spelling on Tab", () => {
    const replaced = press(menuOnBoldMisspelling(), "Tab");
    expect(replaced.handled).toBe(true);
    expect(show(replaced.state)).toEqual([action("Mara receives| it.", { bold: [[5, 13]] })]);
  });

  it("leaves Esc to the screenplay with no menu open", () => {
    expect(press(stateOf([action("Mara |recieves it.")]), "Escape").handled).toBe(false);
  });

  it("scrolls its word into view as it opens, and the caret as a spelling is taken", () => {
    const { state } = checked(stateOf([action("|Mara recieves it.")]));
    const [squiggle] = squigglesOf(state);
    if (!squiggle) throw new Error("No squiggle");
    const dispatched: Transaction[] = [];
    const dispatch = (tr: Transaction) => dispatched.push(tr);
    openSpellingMenu(squiggle.from, squiggle.to, ["receives"])(state, dispatch);
    const opened = run(state, openSpellingMenu(squiggle.from, squiggle.to, ["receives"]));
    applySpelling(0)(opened, dispatch);
    expect(dispatched.map((tr) => tr.scrolledIntoView)).toEqual([true, true]);
  });

  it("takes a spelling as an undo step of its own, apart from typing just after it", () => {
    const replaced = press(menuOnBoldMisspelling(), "Enter").state;
    const typed = apply(replaced, replaced.tr.insertText("!"));
    expect(fromText(typed)).toBe("Mara receives! it.");
    const undone = press(typed, "Ctrl-z").state;
    expect(fromText(undone)).toBe("Mara receives it.");
  });

  it("closes for an edit elsewhere in the script, which leaves its word selected", () => {
    const state = menuOnBoldMisspelling();
    const end = state.doc.content.size - 1;
    const edited = apply(state, state.tr.insertText("!", end));
    expect(edited.selection.eq(state.selection)).toBe(true);
    expect(spellingMenu(edited)).toBeNull();
  });

  it("closes when the selection grows or shrinks at either end", () => {
    const state = menuOnBoldMisspelling();
    const menu = spellingMenu(state);
    if (!menu) throw new Error("No menu");
    const selecting = (from: number, to: number) =>
      apply(state, state.tr.setSelection(TextSelection.create(state.doc, from, to)));
    expect(spellingMenu(selecting(menu.from, menu.to + 1))).toBeNull();
    expect(spellingMenu(selecting(menu.from - 1, menu.to))).toBeNull();
  });

  it("hands the word to the writer's dictionary from its last row", () => {
    const state = menuOnBoldMisspelling();
    const add = vi.fn();
    const added = run(state, applySpelling(spellingMenu(state)?.options.length ?? -1, add));
    expect(add).toHaveBeenCalledWith("recieves");
    expect(spellingMenu(added)).toBeNull();
    expect(fromText(added)).toBe("Mara recieves it.");
  });

  it("closes when the selection leaves the word or the script changes", () => {
    const state = menuOnBoldMisspelling();
    const moved = apply(state, state.tr.setSelection(TextSelection.create(state.doc, 1)));
    expect(spellingMenu(moved)).toBeNull();
    expect(spellingMenu(apply(state, state.tr.insertText("Now ", 1)))).toBeNull();
  });
});

const fromText = (state: EditorState) => state.doc.textContent;
