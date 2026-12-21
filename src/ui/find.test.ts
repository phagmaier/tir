import { AllSelection, EditorState, TextSelection } from "prosemirror-state";
import type { DecorationSet } from "prosemirror-view";
import { describe, expect, it } from "vitest";
import { readDraft, writeDraft } from "../core/draft-file.ts";
import { readFdx } from "../core/fdx/read.ts";
import { writeFdx } from "../core/fdx/write.ts";
import type { FindQuery, FindScope } from "../core/find.ts";
import { action, cue, dialogue, heading, paren } from "../core/fixtures/scripts.ts";
import { checkFormatting } from "../core/formatting-check.ts";
import { type Element, newTitlePage } from "../core/model.ts";
import { annotationsIn } from "./annotation-list.ts";
import { popupOf } from "./autocomplete.ts";
import { addBookmark, addNote, bookmarksIn, markedText } from "./bookmarks.ts";
import {
  apply,
  elementStart,
  press,
  run,
  show,
  stateOf,
  textStart,
  type,
  typeEach,
} from "./editor-harness.ts";
import { annotationsOf, fromDocument, toDocument, toNode } from "./editor-model.ts";
import {
  find,
  findAndSelect,
  findNext,
  findPrevious,
  findStatus,
  renameCues,
  replaceAll,
  replaceMatch,
  sceneForFind,
  selectedText,
  setFindQuery,
} from "./find.ts";
import { moveScene } from "./move-scene.ts";
import { Projection } from "./projection.ts";

const query = (text: string, more: Partial<FindQuery> = {}): FindQuery => ({
  text,
  matchCase: false,
  wholeWord: false,
  ...more,
});
const rename = (text: string) => query(text, { matchCase: true, wholeWord: true });

function caretAt(state: EditorState, element: number, textOffset: number): EditorState {
  const pos = textStart(state.doc, element) + textOffset;
  return apply(state, state.tr.setSelection(TextSelection.create(state.doc, pos)));
}

function highlights(state: EditorState): string[] {
  const set = find.props.decorations?.call(find, state) as DecorationSet | null;
  const ranges = (set?.find() ?? []).map(({ from, to }) => `${from}–${to}`).sort();
  const currentMatchHighlightedTwice = (findStatus(state)?.current ?? -1) >= 0;
  if (currentMatchHighlightedTwice) {
    const { from, to } = state.selection;
    ranges.splice(ranges.indexOf(`${from}–${to}`), 1);
  }
  return ranges;
}

describe("restricting a rewrite to an element type", () => {
  const script = [
    action("|signal"),
    heading("INT. SIGNAL HOUSE - DUSK"),
    action("A signal flashes."),
    cue("SIGNAL (V.O.)"),
    paren("(on signal)"),
    dialogue("That was the signal."),
    cue("SIGNALMAN", { dual: true }),
    dialogue("Wait."),
    heading("EXT. SHORE - DAY"),
    cue("ELIN"),
    dialogue("Signal"),
  ];
  const before = stateOf(script);

  it.each<[FindScope, number[]]>([
    ["all", [0, 1, 2, 3, 4, 5, 6, 10]],
    ["dialogue", [5, 10]],
    ["character", [3, 6]],
    ["sceneHeading", [1]],
    ["action", [0, 2]],
  ])("%s uses the painted ranges for navigation and both replacements", (scope, elements) => {
    const found = run(before, findAndSelect(query("signal", { scope })));
    const starts = elements.map((i) => {
      const start = textStart(before.doc, i);
      return start + before.doc.child(i).textContent.toLowerCase().indexOf("signal");
    });
    expect(findStatus(found)).toEqual({ current: 0, count: elements.length });
    expect(highlights(found)).toEqual(starts.map((start) => `${start}–${start + 6}`).sort());
    const last = run(found, findPrevious);
    expect(last.selection.from).toBe(starts.at(-1));
    expect(run(last, findNext).selection.from).toBe(starts[0]);

    const expected = fromDocument(before.doc);
    const once = run(found, replaceMatch("warning"));
    for (const i of elements) {
      const element = expected[i] as Element;
      expected[i] = { ...element, text: element.text.replace(/signal/i, "warning") };
      if (i === elements[0]) expect(fromDocument(once.doc)).toEqual(expected);
    }
    const all = run(found, replaceAll("warning"));
    expect(fromDocument(all.doc)).toEqual(expected);
    expect(highlights(all)).toEqual([]);
    const undone = press(all, "Ctrl-z").state;
    expect(undone.doc.eq(before.doc)).toBe(true);
    expect(highlights(undone)).toEqual(highlights(found));
    expect(press(undone, "Ctrl-Shift-z").state.doc.eq(all.doc)).toBe(true);
  });

  it("replaces styled names on both sides of a dual pair without touching their extensions", () => {
    const found = run(
      stateOf([
        cue("|  e\u0301ve (ÉVE)", { bold: [[2, 6]] }),
        dialogue("Éve?"),
        cue("ÉVE (O.S.)", { dual: true, italic: [[0, 3]] }),
        dialogue("Here."),
      ]),
      findAndSelect(query("ÉVE", { scope: "character", wholeWord: true, matchCase: true })),
    );
    expect(fromDocument(run(found, replaceAll("JO")).doc)).toEqual([
      cue("  JO (ÉVE)", { bold: [[2, 4]] }),
      dialogue("Éve?"),
      cue("JO (O.S.)", { dual: true, italic: [[0, 2]] }),
      dialogue("Here."),
    ]);
  });
});

describe("pinning Find to the current scene", () => {
  const house = heading("INT. SIGNAL HOUSE");
  const before = stateOf([
    action("Signal"),
    house,
    action("Signal"),
    house,
    action("A signal flashes."),
    cue("SIGNAL (V.O.)"),
    paren("(on signal)"),
    dialogue("That was the |signal."),
    heading("EXT. SIGNAL TOWER"),
    action("Signal"),
  ]);
  const signal = query("signal");
  const pin = (state: EditorState, element: number) =>
    run(state, findAndSelect(signal, sceneForFind(new Projection(state.doc), element)));
  const found = pin(before, 7);

  it("wraps between the second identical heading and its last line, including every type", () => {
    expect(findStatus(found)).toEqual({ count: 5, current: 4 });
    const first = run(found, findNext);
    expect(first.selection.$from.index(0)).toBe(3);
    expect(run(first, findPrevious).selection.eq(found.selection)).toBe(true);
    expect(highlights(found)).toEqual(
      [5, 2, 0, 4, 13]
        .map((offset, i) => {
          const start = textStart(before.doc, i + 3) + offset;
          return `${start}–${start + 6}`;
        })
        .sort(),
    );
    const once = run(first, replaceMatch("BELL"));
    expect(once.selection.$from.index(0)).toBe(4);
    const all = run(found, replaceAll("bell"));
    expect(fromDocument(all.doc)).toEqual([
      action("Signal"),
      house,
      action("Signal"),
      heading("INT. bell HOUSE"),
      action("A bell flashes."),
      cue("bell (V.O.)"),
      paren("(on bell)"),
      dialogue("That was the bell."),
      heading("EXT. SIGNAL TOWER"),
      action("Signal"),
    ]);
    const undone = press(all, "Ctrl-z").state;
    expect(highlights(undone)).toEqual(highlights(found));
    const redone = press(undone, "Ctrl-Shift-z").state;
    expect(redone.doc.eq(all.doc)).toBe(true);
    expect(highlights(redone)).toEqual([]);
  });

  it("covers the preamble, the final scene and an unheaded script", () => {
    expect(highlights(pin(before, 0))).toEqual(["1–7"]);
    const last = pin(before, 8);
    expect(findStatus(last)?.count).toBe(2);
    expect(run(last, findNext).selection.$from.index(0)).toBe(9);
    const unheaded = pin(stateOf([action("Signal."), dialogue("|Signal.")]), 1);
    expect(fromDocument(run(unheaded, replaceAll("Bell")).doc)).toEqual([
      action("Bell."),
      dialogue("Bell."),
    ]);
  });

  it("tracks insertions before the heading, a move to the end and its undo and redo", () => {
    const at = elementStart(found.doc, 3);
    const inserted = apply(found, found.tr.insert(at, [toNode(house), toNode(action("Signal"))]));
    const first = run(inserted, findNext);
    expect(first.selection.$from.index(0)).toBe(5);
    const moved = run(first, moveScene(new Projection(first.doc), 2, 4));
    const check = (state: EditorState, index: number) => {
      expect(findStatus(state)?.count).toBe(5);
      const again = run(caretAt(state, 0, 0), findNext);
      expect(again.selection.$from.index(0)).toBe(index);
    };
    check(moved, 7);
    const back = press(moved, "Ctrl-z").state;
    check(back, 5);
    check(press(back, "Ctrl-Shift-z").state, 7);
  });

  it.each([
    [3, 4],
    [3, 8],
    [8, 9],
  ])("stops when deleting from heading %i up to element %i", (i, end) => {
    const from = elementStart(found.doc, i);
    const to = elementStart(found.doc, end);
    const lost = apply(found, found.tr.delete(from, to));
    expect(highlights(lost)).toEqual([]);
    expect(replaceAll("bell")(lost)).toBe(false);
    expect(replaceMatch("bell")(lost)).toBe(false);
    expect(findNext(lost)).toBe(false);
    const revised = run(lost, findAndSelect(query("house"), "keep"));
    expect(replaceAll("boat")(revised)).toBe(false);
  });

  it("stops at a new heading inside the scene", () => {
    const split = apply(found, found.tr.insert(elementStart(found.doc, 5), toNode(house)));
    expect(findStatus(split)?.count).toBe(2);
    expect(run(split, findPrevious).selection.$from.index(0)).toBe(4);
  });

  it("follows its heading's text when Enter opens a line above it, whatever that line becomes", () => {
    const opened = press(caretAt(found, 3, 0), "Enter").state;
    expect(fromDocument(opened.doc).slice(3, 5)).toEqual([heading(""), house]);
    expect(findStatus(opened)?.count).toBe(5);
    const typed = type(caretAt(opened, 3, 0), "EXT. SIGNAL BAY");
    expect(findStatus(typed)?.count).toBe(5);
    expect(fromDocument(run(typed, replaceAll("bell")).doc)).toEqual([
      action("Signal"),
      house,
      action("Signal"),
      heading("EXT. SIGNAL BAY"),
      heading("INT. bell HOUSE"),
      action("A bell flashes."),
      cue("bell (V.O.)"),
      paren("(on bell)"),
      dialogue("That was the bell."),
      heading("EXT. SIGNAL TOWER"),
      action("Signal"),
    ]);
    const retyped = press(caretAt(opened, 3, 0), "Tab").state;
    expect(fromDocument(retyped.doc)[3]?.type).not.toBe("sceneHeading");
    expect(findStatus(retyped)?.count).toBe(5);
  });

  it.each([
    ["Backspace", 2, 5],
    ["Delete", 7, 4],
  ])(
    "keeps the scene when %s removes line %i, just before a boundary heading",
    (key, line, count) => {
      const from = textStart(found.doc, line);
      const to = textStart(found.doc, line + 1);
      const selected = apply(
        found,
        found.tr.setSelection(TextSelection.create(found.doc, from, to)),
      );
      const removed = press(selected, key).state;
      expect(removed.doc.childCount).toBe(found.doc.childCount - 1);
      expect(findStatus(removed)?.count).toBe(count);
    },
  );

  it.each([3, 8])("stops when Backspace joins heading %i to the line above", (i) => {
    const joined = press(caretAt(found, i, 0), "Backspace").state;
    expect(joined.doc.childCount).toBe(found.doc.childCount - 1);
    expect(findStatus(joined)).toEqual({ count: 0, current: -1, sceneLost: true });
  });
});

describe("renaming a character", () => {
  const cueTypedInSmallLettersShownInCapitals = cue("ellis (cont'd)");
  const script = [
    heading("|INT. BOAT - NIGHT"),
    cue("ELLIS (V.O.)"),
    dialogue("Ellis? It's me. ELLIS'S coat."),
    action("ELLIS’S boat drifts past ELLISON."),
    cueTypedInSmallLettersShownInCapitals,
  ];

  it("changes cues and mentions in action alike, leaving extensions intact", () => {
    const found = run(stateOf(script), findAndSelect(rename("ELLIS")));
    expect(findStatus(found)?.count).toBe(4);
    expect(show(run(found, replaceAll("MARA")))).toEqual([
      heading("INT. BOAT - NIGHT"),
      cue("{MARA} (V.O.)"),
      dialogue("Ellis? It's me. MARA'S coat."),
      action("MARA’S boat drifts past ELLISON."),
      cue("MARA (cont'd)"),
    ]);
  });

  it("one Ctrl+Z undoes Replace all, apart from the typing before it", () => {
    let state = typeEach(stateOf([action("Ellis waits.|"), cue("ELLIS")]), " Ellis");
    state = run(state, findAndSelect(query("ellis", { wholeWord: true })));
    state = run(state, replaceAll("Mara"));
    expect(show(state).map((el) => el.text)).toEqual(["Mara waits. Mara", "{Mara}"]);
    const undone = press(state, "Ctrl-z").state;
    expect(show(undone).map((el) => el.text)).toEqual(["Ellis waits. Ellis", "{ELLIS}"]);
    const typingUndone = press(undone, "Ctrl-z").state;
    expect(show(typingUndone).map((el) => el.text)).toEqual(["Ellis waits.|", "ELLIS"]);
    const redone = press(undone, "Ctrl-Shift-z").state;
    expect(fromDocument(redone.doc).map((el) => el.text)).toEqual(["Mara waits. Mara", "Mara"]);
  });

  it("a replacement keeps the match's formats", () => {
    const state = run(
      stateOf([action("|ELLIS waits.", { bold: [[0, 5]], underline: [[0, 12]] })]),
      findAndSelect(query("ELLIS")),
    );
    expect(show(run(state, replaceAll("MARA")))).toEqual([
      action("{MARA} waits.", { bold: [[0, 4]], underline: [[0, 11]] }),
    ]);
  });

  it("replaces adjacent and mixed-format matches without moving the selection across them", () => {
    const script = [
      action("barbar X", { bold: [[0, 2]], italic: [[2, 5]] }),
      cue("HALT"),
      action("Y bar end"),
    ];
    const found = run(stateOf([action("|Start"), ...script]), findAndSelect(query("bar")));
    const { doc } = found;
    const first = textStart(doc, 1);
    const last = textStart(doc, 3);
    const insideTheLastMatch = last + 3;
    const betweenTheFirstTwoMatches = first + 3;
    const backwards = TextSelection.create(doc, insideTheLastMatch, betweenTheFirstTwoMatches);
    const selected = apply(found, found.tr.setSelection(backwards));
    const after = run(selected, replaceAll("bell"));
    expect(show(after)).toEqual([
      action("Start"),
      action("bell{bell X", { bold: [[0, 4]], italic: [[4, 8]] }),
      cue("HALT"),
      action("Y bell} end"),
    ]);
    expect(after.selection.anchor).toBe(after.selection.to);
    const undone = press(after, "Ctrl-z").state;
    expect(fromDocument(undone.doc)).toEqual([action("Start"), ...script]);
    expect(undone.selection.eq(selected.selection)).toBe(true);
  });

  it("an empty replacement deletes the matches", () => {
    const state = run(stateOf([action("|Very very good.")]), findAndSelect(query("very ")));
    expect(show(run(state, replaceAll(""))).map((el) => el.text)).toEqual(["|good."]);
  });

  it("a replacement opens no autocomplete popup at the caret", () => {
    let state = run(
      stateOf([cue("MARA"), dialogue("Hi."), cue("|ELLIS")]),
      findAndSelect(query("ELLIS")),
    );
    state = caretAt(state, 2, 5);
    state = run(state, replaceAll("MAR"));
    expect(show(state).at(-1)).toEqual(cue("MAR|"));
    expect(popupOf(state)).toBeNull();
  });

  it("Replace opens no autocomplete popup at the caret either", () => {
    const found = run(
      stateOf([cue("MARA"), dialogue("Hi."), cue("|MAELLIS")]),
      findAndSelect(query("ELLIS")),
    );
    const state = run(found, replaceMatch(""));
    expect(show(state).at(-1)).toEqual(cue("MA|"));
    expect(popupOf(state)).toBeNull();
  });
});

describe("renaming a speaker's cues (brief, Dialogue review)", () => {
  const SIGNAL = [
    action("signal"),
    heading("INT. SIGNAL HOUSE - DUSK"),
    action("A signal flashes."),
    cue("SIGNAL (V.O.)"),
    paren("(on signal)"),
    dialogue("That was the signal."),
    cue("SIGNALMAN"),
    dialogue("Signal received."),
    heading("EXT. TRACKS - NIGHT"),
    cue("  Signal  (cont’d)", { bold: [[2, 8]] }),
    dialogue("|Signal again."),
    cue("SIGNALMAN"),
    dialogue("Now."),
    cue("signal", { dual: true, italic: [[0, 6]] }),
    dialogue("Now?"),
    cue("SIGNAL", { pageBreakBefore: true }),
    dialogue("Last."),
  ];
  const RENAMED = SIGNAL.map((element, i) => {
    if (i === 3) return cue("Lamp (V.O.)");
    if (i === 9) return cue("  Lamp  (cont’d)", { bold: [[2, 6]] });
    if (i === 13) return cue("Lamp", { dual: true, italic: [[0, 4]] });
    if (i === 15) return cue("Lamp", { pageBreakBefore: true });
    return element;
  });
  const before = stateOf(SIGNAL);

  it("changes only the speaker's names, keeping extensions, spacing, formats, pairs and breaks", () => {
    expect(show(run(before, renameCues("signal", " Lamp ")))).toEqual(RENAMED);
  });

  it("refuses another speaker's name, the same name or a speaker with no cues, changing nothing", () => {
    for (const [key, name] of [
      ["signal", "signalman"],
      ["signal", "Signal"],
      ["signal", "BEACON (V.O.)"],
      ["beacon", "LAMP"],
    ] as const) {
      expect(renameCues(key, name)(before, () => expect.unreachable())).toBe(false);
    }
  });

  it("one Ctrl+Z undoes the rename, apart from the typing before it, and Ctrl+Shift+Z redoes it", () => {
    const typed = typeEach(before, "Hush. ");
    const renamed = run(typed, renameCues("signal", "Lamp"));
    const undone = press(renamed, "Ctrl-z").state;
    expect(undone.doc.eq(typed.doc)).toBe(true);
    expect(undone.selection.eq(typed.selection)).toBe(true);
    expect(press(undone, "Ctrl-z").state.doc.eq(before.doc)).toBe(true);
    expect(press(undone, "Ctrl-Shift-z").state.doc.eq(renamed.doc)).toBe(true);
  });

  it("refreshes suggestions and near-duplicate findings, and Undo brings both back", () => {
    const state = stateOf([
      cue("SIGNAL"),
      dialogue("One."),
      cue("SIGNEL"),
      dialogue("Two."),
      cue("SIGNAL"),
      dialogue("Three."),
      cue("|"),
    ]);
    const nearDuplicates = (at: EditorState) =>
      checkFormatting(fromDocument(at.doc)).filter(({ kind }) => kind === "nearDuplicateName");
    const suggested = (at: EditorState, typed: string) => popupOf(type(at, typed))?.options;
    expect(nearDuplicates(state)).toHaveLength(1);
    const renamed = run(state, renameCues("signal", "Lamp"));
    expect(nearDuplicates(renamed)).toEqual([]);
    expect(suggested(renamed, "l")).toEqual([{ text: "LAMP", uses: 2 }]);
    expect(suggested(renamed, "sig")).toEqual([{ text: "SIGNEL", uses: 1 }]);
    const undone = press(renamed, "Ctrl-z").state;
    expect(nearDuplicates(undone)).toHaveLength(1);
    expect(suggested(undone, "sig")?.map(({ text }) => text)).toEqual(["SIGNAL", "SIGNEL"]);
  });

  it("maps annotations as other edits do, leaving a note's words alone", () => {
    const select = (state: EditorState, element: number, from: number, to: number) => {
      const start = textStart(state.doc, element);
      return apply(
        state,
        state.tr.setSelection(TextSelection.create(state.doc, start + from, start + to)),
      );
    };
    let state = run(select(before, 3, 0, 13), addBookmark("whole"));
    state = run(select(state, 15, 0, 6), addBookmark("name"));
    state = run(select(state, 2, 2, 8), addNote("note", "SIGNAL should flash twice."));
    const renamed = run(state, renameCues("signal", "Lamp"));
    const marked = markedText(renamed.doc, new Set(["whole", "name", "note"]));
    expect(Object.fromEntries(marked)).toEqual({ whole: "Lamp (V.O.)", note: "signal" });
    expect(bookmarksIn(renamed.doc).detached).toEqual([{ id: "name", detached: "SIGNAL" }]);
    expect(annotationsIn(renamed.doc).find(({ id }) => id === "note")?.text).toBe(
      "SIGNAL should flash twice.",
    );
    const undone = press(renamed, "Ctrl-z").state;
    expect(bookmarksIn(undone.doc).detached).toEqual([]);
    expect(markedText(undone.doc, new Set(["name"])).get("name")).toBe("SIGNAL");
  });

  it("saves, reopens and exports to FDX with the new names", () => {
    const renamed = run(before, renameCues("signal", "Lamp"));
    const script = { titlePage: newTitlePage(), elements: fromDocument(renamed.doc) };
    const reopened = readDraft(writeDraft(script));
    if (!reopened.ok) throw new Error(reopened.error);
    expect(reopened.script.elements).toEqual(script.elements);
    const cues = readFdx(writeFdx(script))
      .script.elements.filter((element) => element.type === "character")
      .map(({ text }) => text);
    expect(cues).toEqual([
      "Lamp (V.O.)",
      "SIGNALMAN",
      "  Lamp  (cont’d)",
      "SIGNALMAN",
      "Lamp",
      "Lamp",
    ]);
  });
});

describe("a scoped Replace all followed by a rename (brief, Find and replace)", () => {
  const SIGNAL = [
    action("|signal"),
    heading("INT. SIGNAL HOUSE - DUSK"),
    action("A signal flashes."),
    cue("SIGNAL (V.O.)"),
    paren("(on signal)"),
    dialogue("That was the signal."),
    cue("SIGNALMAN"),
    dialogue("Signal received."),
    cue("signal", { dual: true }),
    dialogue("Signal, again."),
  ];
  const select = (state: EditorState, element: number, from: number, to: number) => {
    const start = textStart(state.doc, element);
    const range = TextSelection.create(state.doc, start + from, start + to);
    return apply(state, state.tr.setSelection(range));
  };
  const saved = (state: EditorState) => {
    const annotations = annotationsOf(state.doc);
    const elements = fromDocument(state.doc);
    const titlePage = newTitlePage();
    return writeDraft(annotations ? { titlePage, elements, annotations } : { titlePage, elements });
  };

  it("edits only spoken words then only cue names, and two undos restore the draft as saved", () => {
    let opened = run(select(stateOf(SIGNAL), 8, 0, 6), addBookmark("name"));
    opened = run(select(opened, 2, 2, 8), addNote("note", "SIGNAL flashes twice."));
    const found = run(opened, findAndSelect(query("signal", { scope: "dialogue" })));
    expect(findStatus(found)).toEqual({ count: 3, current: 0 });

    const replaced = run(found, replaceAll("warning"));
    const spokenOnly = SIGNAL.map((element, i) =>
      [5, 7, 9].includes(i)
        ? { ...element, text: element.text.replace(/signal/i, "warning") }
        : element,
    );
    expect(fromDocument(replaced.doc)).toEqual(fromDocument(stateOf(spokenOnly).doc));

    const renamed = run(replaced, renameCues("signal", "Beacon"));
    const cuesToo = spokenOnly.map((element, i) =>
      i === 3 || i === 8
        ? { ...element, text: element.text.replace(/signal/i, "Beacon") }
        : element,
    );
    expect(fromDocument(renamed.doc)).toEqual(fromDocument(stateOf(cuesToo).doc));
    expect(bookmarksIn(renamed.doc).detached).toEqual([{ id: "name", detached: "signal" }]);
    expect(Object.fromEntries(markedText(renamed.doc, new Set(["note"])))).toEqual({
      note: "signal",
    });
    expect(findStatus(renamed)).toEqual({ count: 0, current: -1 });

    const once = press(renamed, "Ctrl-z").state;
    expect(once.doc.eq(replaced.doc)).toBe(true);
    expect(bookmarksIn(once.doc).detached).toEqual([]);
    const twice = press(once, "Ctrl-z").state;
    expect(twice.doc.eq(opened.doc)).toBe(true);
    expect(highlights(twice)).toEqual(highlights(found));

    const reopened = readDraft(saved(twice));
    if (!reopened.ok) throw new Error(reopened.error);
    expect(saved(twice)).toBe(saved(opened));
    expect(toDocument(reopened.script.elements, reopened.script.annotations).eq(opened.doc)).toBe(
      true,
    );
    expect(reopened.script.annotations?.list).toEqual(annotationsIn(opened.doc));
    const redone = press(press(twice, "Ctrl-Shift-z").state, "Ctrl-Shift-z").state;
    expect(redone.doc.eq(renamed.doc)).toBe(true);
  });
});

describe("the selection as the query", () => {
  it.each<[string, Element[], string | null]>([
    ["as the page shows it, in a cue's capitals", [cue("{ellis} (v.o.)")], "ELLIS"],
    ["as typed, in action", [action("{Ellis} rows.")], "Ellis"],
    ["none for a caret", [action("Ellis| rows.")], null],
    ["none across elements", [action("El{lis"), action("ro}ws")], null],
    ["none across a line break", [action("{Ellis\nrows}")], null],
  ])("%s", (_name, elements, expected) => {
    expect(selectedText(stateOf(elements))).toBe(expected);
  });

  it("none for the whole script, as Ctrl+A selects it", () => {
    const state = stateOf([action("|Ellis rows."), cue("ELLIS")]);
    expect(selectedText(apply(state, state.tr.setSelection(new AllSelection(state.doc))))).toBe(
      null,
    );
  });

  it("with match case, finds the selection itself", () => {
    const state = stateOf([action("ELLIS waits."), cue("{ellis}")]);
    const found = run(state, findAndSelect(rename(selectedText(state) as string)));
    expect(findStatus(found)).toEqual({ count: 2, current: 1 });
  });
});

describe("next, previous and Replace", () => {
  const found = run(stateOf([action("Ellis. |Ellis. Ellis.")]), findAndSelect(query("ellis")));
  const text = (state: EditorState) => show(state)[0]?.text;

  it("finding selects the first match at or after the caret", () => {
    expect(text(found)).toBe("Ellis. {Ellis}. Ellis.");
    expect(findStatus(found)).toEqual({ count: 3, current: 1 });
  });

  it("next and previous go round from the current match", () => {
    const third = run(found, findNext);
    expect(text(third)).toBe("Ellis. Ellis. {Ellis}.");
    expect(text(run(third, findNext))).toBe("{Ellis}. Ellis. Ellis.");
    expect(text(run(run(third, findNext), findPrevious))).toBe("Ellis. Ellis. {Ellis}.");
  });

  it("with no current match, they go from the caret", () => {
    const inside = caretAt(found, 0, 10);
    expect(findStatus(inside)?.current).toBe(-1);
    expect(text(run(inside, findNext))).toBe("Ellis. Ellis. {Ellis}.");
    expect(text(run(inside, findPrevious))).toBe("Ellis. {Ellis}. Ellis.");
  });

  it("Replace replaces the current match and selects the next, each an undo step", () => {
    const once = run(found, replaceMatch("Mara"));
    expect(text(once)).toBe("Ellis. Mara. {Ellis}.");
    const twice = run(once, replaceMatch("Mara"));
    expect(text(twice)).toBe("{Ellis}. Mara. Mara.");
    expect(findStatus(twice)).toEqual({ count: 1, current: 0 });
    expect(text(press(twice, "Ctrl-z").state)).toBe("Ellis. Mara. {Ellis}.");
  });

  it("Replace with no current match selects the next instead", () => {
    const state = run(caretAt(found, 0, 0), replaceMatch("Mara"));
    expect(text(state)).toBe("{Ellis}. Ellis. Ellis.");
  });

  it("a replacement containing the query is not found again by Replace", () => {
    const state = run(found, replaceMatch("Ellison"));
    expect(text(state)).toBe("Ellis. Ellison. {Ellis}.");
  });

  it("Replace and Replace all leave a control character in the replacement out of the script", () => {
    const once = run(found, replaceMatch("Ma\u007fra"));
    expect(text(once)).toBe("Ellis. Mara. {Ellis}.");
    expect(text(run(found, replaceAll("\u000bMa\u007fra\u0000")))).toBe("Mara. {Mara}. Mara.");
    expect(text(run(found, replaceMatch("\u007f")))).toBe("Ellis. . {Ellis}.");
    expect(text(run(found, replaceMatch("Ma\tra")))).toBe("Ellis. Ma\tra. {Ellis}.");
  });

  it("with no matches, nothing moves", () => {
    const none = run(stateOf([action("Rain.|")]), findAndSelect(query("snow")));
    expect(findStatus(none)).toEqual({ count: 0, current: -1 });
    expect(findNext(none)).toBe(false);
    expect(replaceAll("hail")(none)).toBe(false);
  });

  it("an empty query stops finding", () => {
    const stopped = run(found, findAndSelect(null));
    expect(findStatus(stopped)).toBeNull();
    expect(highlights(stopped)).toEqual([]);
  });
});

it("highlights and replaces both stored spellings without normalizing other text", () => {
  const script = [action("|Cafe\u0301. Café! Cafe\u0301? cafe. nai\u0308ve.")];
  const found = run(stateOf(script), findAndSelect(query("café")));
  expect(highlights(found)).toEqual(["14–19", "1–6", "8–12"]);
  expect(show(found)).toEqual([action("{Cafe\u0301}. Café! Cafe\u0301? cafe. nai\u0308ve.")]);

  const once = run(found, replaceMatch("Bistro\u0301"));
  expect(show(once)).toEqual([action("Bistro\u0301. {Café}! Cafe\u0301? cafe. nai\u0308ve.")]);
  const all = run(once, replaceAll("Bar"));
  expect(fromDocument(all.doc)).toEqual([action("Bistro\u0301. Bar! Bar? cafe. nai\u0308ve.")]);
  expect(show(press(all, "Ctrl-z").state)).toEqual(show(once));
});

describe("highlights follow edits as a new search finds them", () => {
  function highlightsOfAFreshSearch(state: EditorState, q: FindQuery): string[] {
    const fresh = EditorState.create({ doc: state.doc, plugins: [find] });
    return highlights(run(fresh, findAndSelect(q)));
  }

  it.each<[string, (state: EditorState) => EditorState, number]>([
    ["typing a match", (s) => typeEach(s, " Ellis"), 5],
    ["Enter, then a match", (s) => typeEach(press(s, "Enter").state, "Ellis"), 5],
    [
      "an element changed to a cue, which shows capitals",
      (s) => press(caretAt(s, 2, 0), "Ctrl-3").state,
      3,
    ],
    [
      "an element put in again just before itself, the same node at two places that only the steps' range tells apart",
      (s) => apply(s, s.tr.insert(elementStart(s.doc, 3), s.doc.child(3))),
      6,
    ],
    [
      "an element deleted",
      (s) => apply(s, s.tr.delete(elementStart(s.doc, 2), elementStart(s.doc, 3))),
      3,
    ],
  ])("%s", (_name, edit, count) => {
    const q = rename("Ellis");
    const before = run(
      stateOf([
        action("Ellis rows.|"),
        cue("ELLIS"),
        action("Ellis"),
        dialogue("Ellis? Ellis!"),
        action("Ellison."),
      ]),
      setFindQuery(q),
    );
    expect(findStatus(before)?.count).toBe(4);
    const after = edit(before);
    expect(findStatus(after)?.count).toBe(count);
    expect(highlights(after)).toEqual(highlightsOfAFreshSearch(after, q));
    const undone = press(after, "Ctrl-z").state;
    expect(highlights(undone)).toEqual(highlightsOfAFreshSearch(undone, q));
  });

  it("a Replace all of more matches than are worth mapping one by one, and its undo", () => {
    const q = rename("Ellis");
    const script = Array.from({ length: 120 }, (_, i) => action(`Ellis ${i}.${i ? "" : "|"}`));
    const found = run(stateOf(script), findAndSelect(q));
    const after = run(found, replaceAll("Ellis and Ellis"));
    expect(findStatus(after)?.count).toBe(240);
    expect(highlights(after)).toEqual(highlightsOfAFreshSearch(after, q));
    const undone = press(after, "Ctrl-z").state;
    expect(findStatus(undone)?.count).toBe(120);
    expect(highlights(undone)).toEqual(highlightsOfAFreshSearch(undone, q));
  });
});
