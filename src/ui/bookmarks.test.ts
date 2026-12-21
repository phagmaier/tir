import { readFileSync } from "node:fs";
import { redo, undo } from "prosemirror-history";
import { type EditorState, TextSelection } from "prosemirror-state";
import { afterEach, describe, expect, it, vi } from "vitest";
import { clippingFromFountain, clippingToFountain, writeClipping } from "../core/clipping.ts";
import { readDraft, writeDraft } from "../core/draft-file.ts";
import { writeFdx } from "../core/fdx/write.ts";
import { action, cue, dialogue, heading } from "../core/fixtures/scripts.ts";
import { fountainExport } from "../core/fountain/losses.ts";
import { writeFountain } from "../core/fountain/write.ts";
import { type Anchor, type Element, newTitlePage, type Script } from "../core/model.ts";
import { paginate } from "../core/paginate.ts";
import { type FontFace, type PdfFonts, writePdf } from "../core/pdf.ts";
import {
  addBookmark,
  addNote,
  attachNote,
  bookmarksIn,
  editNote,
  markedText,
  noteAtCaret,
  notePassage,
  removeAnnotation,
  selectedPassage,
  wordAround,
} from "./bookmarks.ts";
import { paste } from "./clipping-edits.ts";
import { draftTexts } from "./draft-texts.ts";
import { scriptState } from "./editor.ts";
import {
  apply,
  elementStart,
  pause,
  press,
  run,
  show,
  stateOf,
  textStart,
  type,
  typeEach,
} from "./editor-harness.ts";
import { annotationsOf, fromDocument } from "./editor-model.ts";
import { findAndSelect, findStatus, replaceAll, replaceMatch, setFindQuery } from "./find.ts";
import { DiskSide, Heard, salt } from "./fixtures/saving.ts";
import { Saver } from "./saving.ts";
import { clippingOf } from "./selection-reach.ts";

const SCRIPT: readonly Element[] = [
  heading("INT. HARBOUR OFFICE - NIGHT"),
  action("Rain ham|mers the window."),
  cue("MARA"),
  dialogue("We should go."),
];

const placed = (state: EditorState) => bookmarksIn(state.doc).placed;
const detached = (state: EditorState) => bookmarksIn(state.doc).detached;

function selecting(state: EditorState, element: number, from: number, to = from): EditorState {
  const start = textStart(state.doc, element);
  return apply(
    state,
    state.tr.setSelection(TextSelection.create(state.doc, start + from, start + to)),
  );
}

function deleting(state: EditorState, element: number, from: number, to: number): EditorState {
  const start = textStart(state.doc, element);
  return apply(state, state.tr.delete(start + from, start + to));
}

function deletingElement(state: EditorState, element: number): EditorState {
  const start = elementStart(state.doc, element);
  return apply(state, state.tr.delete(start, start + state.doc.child(element).nodeSize));
}

const marked = (state: EditorState, id: string): string =>
  markedText(state.doc, new Set([id])).get(id) ?? "";

function bookmarked(at: readonly Element[] = SCRIPT, id = "b1"): EditorState {
  const state = run(stateOf(at), addBookmark(id));
  pause(1000);
  return state;
}

function reopened(state: EditorState): EditorState {
  const annotations = annotationsOf(state.doc);
  const elements = fromDocument(state.doc);
  const script: Script = annotations
    ? { titlePage: newTitlePage(), elements, annotations }
    : { titlePage: newTitlePage(), elements };
  const read = readDraft(writeDraft(script));
  if (!read.ok) throw new Error(read.error);
  return scriptState(read.script.elements, read.script.annotations);
}

describe("wordAround", () => {
  it.each([
    ["inside a word", "Rain hammers.", 7, [5, 12]],
    ["at a word's start", "Rain hammers.", 5, [5, 12]],
    ["just after a word", "Rain hammers.", 4, [0, 4]],
    ["at the end of the text", "Rain hammers.", 13, [5, 12]],
    ["between spaces, taking the next word", "Rain   hammers.", 5, [7, 14]],
    ["with no word in the text", "()", 1, [0, 2]],
    ["in an empty element", "", 0, null],
  ])("finds the word %s", (_, text, offset, expected) => {
    expect(wordAround(text, offset)).toEqual(expected);
  });
});

describe("adding a bookmark", () => {
  it("marks the word at a collapsed caret and lists it with its element and offsets", () => {
    const state = bookmarked();
    expect(marked(state, "b1")).toBe("hammers");
    expect(placed(state)).toEqual([{ id: "b1", element: 1, from: 5, to: 12 }]);
    expect(show(state)).toEqual(SCRIPT);
  });

  it("marks a selection across elements as one bookmark, listed once at its start", () => {
    const state = bookmarked([
      heading("INT. HARBOUR OFFICE - NIGHT"),
      action("Rain hammers {the window."),
      cue("MA}RA"),
    ]);
    expect(marked(state, "b1")).toBe("the window.\nMA");
    expect(placed(state)).toEqual([{ id: "b1", element: 1, from: 13, to: 24 }]);
  });

  it("refuses an empty element, adding nothing", () => {
    const state = stateOf([action("Rain."), action("|")]);
    expect(addBookmark("b1")(state)).toBe(false);
  });

  it("lists bookmarks in script order whatever order they were added in", () => {
    let state = bookmarked([action("Rain hammers."), dialogue("We should |go.")], "late");
    state = run(selecting(state, 0, 1), addBookmark("early"));
    expect(placed(state).map(({ id }) => id)).toEqual(["early", "late"]);
  });

  it("lets bookmarks overlap", () => {
    let state = bookmarked([action("Rain {hammers the} window.")], "b1");
    state = run(selecting(state, 0, 6), addBookmark("b2"));
    expect([marked(state, "b1"), marked(state, "b2")]).toEqual(["hammers the", "hammers"]);
  });

  it("is one undo step that Undo takes away entirely and Redo brings back", () => {
    const state = bookmarked();
    const undone = run(state, undo);
    expect(annotationsOf(undone.doc)).toBeUndefined();
    expect(marked(undone, "b1")).toBe("");
    const redone = run(undone, redo);
    expect(placed(redone)).toEqual(placed(state));
  });
});

describe("keeping a bookmark", () => {
  it("keeps its text through typing before, inside and after it", () => {
    let state = bookmarked();
    state = type(selecting(state, 1, 0), "The ");
    expect(marked(state, "b1")).toBe("hammers");
    state = type(selecting(state, 1, 12), "-");
    expect(marked(state, "b1")).toBe("ham-mers");
    state = type(selecting(state, 1, 17), "!");
    expect(marked(state, "b1")).toBe("ham-mers");
    expect(show(state)[1]?.text).toBe("The Rain ham-mers!| the window.");
  });

  it("follows its text through Enter inside it and Backspace joining the elements again", () => {
    let state = bookmarked();
    state = press(state, "Enter").state;
    expect(marked(state, "b1")).toBe("ham\nmers");
    expect(placed(state)).toEqual([{ id: "b1", element: 1, from: 5, to: 8 }]);
    state = press(state, "Backspace").state;
    expect(marked(state, "b1")).toBe("hammers");
    expect(show(state)).toEqual(SCRIPT);
  });

  it("keeps a bookmark in an element that Backspace joins to the one before", () => {
    let state = bookmarked([action("Rain."), action("|Gulls wheel.")]);
    state = press(state, "Backspace").state;
    expect(show(state)).toEqual([action("Rain.|Gulls wheel.")]);
    expect(marked(state, "b1")).toBe("Gulls");
  });

  it("is detached with its text when that text is deleted, and attached again by Undo", () => {
    let state = deleting(bookmarked(), 1, 5, 12);
    expect(placed(state)).toEqual([]);
    expect(detached(state)).toEqual([{ id: "b1", detached: "hammers" }]);
    state = run(state, undo);
    expect(placed(state)).toEqual([{ id: "b1", element: 1, from: 5, to: 12 }]);
    expect(detached(state)).toEqual([]);
    state = run(state, redo);
    expect(detached(state)).toEqual([{ id: "b1", detached: "hammers" }]);
  });

  it("is detached when all its text is typed over, with the text it last marked", () => {
    let state = bookmarked();
    state = typeEach(selecting(state, 1, 5, 12), "batters");
    expect(show(state)[1]?.text).toBe("Rain batters| the window.");
    expect(detached(state)).toEqual([{ id: "b1", detached: "hammers" }]);
    pause(1000);
    state = press(state, "Ctrl-z").state;
    expect(placed(state)).toEqual([{ id: "b1", element: 1, from: 5, to: 12 }]);
  });

  it("follows Replace as it follows typing over its text: detached when all of it goes", () => {
    const query = (text: string) => ({ text, matchCase: false, wholeWord: false });
    const whole = run(run(bookmarked(), findAndSelect(query("hammers"))), replaceMatch("batters"));
    expect(show(whole)[1]?.text).toBe("Rain {batters} the window.");
    expect(detached(whole)).toEqual([{ id: "b1", detached: "hammers" }]);
    const inside = run(run(bookmarked(), findAndSelect(query("amm"))), replaceAll("AMM"));
    expect(marked(inside, "b1")).toBe("hAMMers");
    const end = run(run(bookmarked(), findAndSelect(query("mers"))), replaceAll("MERS"));
    expect(marked(end, "b1")).toBe("ham");
  });

  it("is detached with its whole element and recoverable with Undo", () => {
    const state = deletingElement(bookmarked(), 1);
    expect(detached(state)).toEqual([{ id: "b1", detached: "hammers" }]);
    expect(placed(run(state, undo))).toEqual([{ id: "b1", element: 1, from: 5, to: 12 }]);
  });

  it("keeps its place and detached state when the draft is saved and reopened", () => {
    const again = reopened(typeEach(selecting(bookmarked(), 1, 0), "Cold "));
    expect(placed(again)).toEqual([{ id: "b1", element: 1, from: 10, to: 17 }]);
    const gone = deleting(again, 1, 10, 17);
    expect(detached(reopened(gone))).toEqual([{ id: "b1", detached: "hammers" }]);
  });
});

describe("removing a bookmark", () => {
  it("takes it out of the draft as one undo step, leaving the others", () => {
    let state = run(selecting(bookmarked(), 3, 10), addBookmark("b2"));
    pause(1000);
    state = run(state, removeAnnotation("b1"));
    expect(placed(state).map(({ id }) => id)).toEqual(["b2"]);
    expect(marked(state, "b1")).toBe("");
    state = run(state, undo);
    expect(placed(state).map(({ id }) => id)).toEqual(["b1", "b2"]);
  });

  it("removes a detached bookmark", () => {
    const state = run(deletingElement(bookmarked(), 1), removeAnnotation("b1"));
    expect(bookmarksIn(state.doc)).toEqual({ placed: [], detached: [] });
  });

  it("writes the same format 1 bytes as a draft never bookmarked once the last one goes", () => {
    const plain: Script = {
      titlePage: newTitlePage(),
      elements: fromDocument(stateOf(SCRIPT).doc),
    };
    const state = run(bookmarked(), removeAnnotation("b1"));
    expect(annotationsOf(state.doc)).toBeUndefined();
    const saved: Script = { titlePage: newTitlePage(), elements: fromDocument(state.doc) };
    expect(writeDraft(saved)).toBe(writeDraft(plain));
    expect(writeDraft(saved)).toContain('"version": 1,');
  });
});

const PRIVATE = "Quartz private";
const note = { id: "n1", kind: "note", text: PRIVATE } as const;
const noted = () => run(stateOf([action("Rain {hammers} the window.")]), addNote(note.id, PRIVATE));

describe("a private note", () => {
  const query = { text: "hammers", matchCase: false, wholeWord: false };

  it("marks a passage across pages once and opens from either element after reopening", () => {
    const state = run(
      stateOf([
        action("Rain {hammers."),
        { ...action("Morning} returns."), pageBreakBefore: true },
      ]),
      addNote(note.id, PRIVATE),
    );
    expect(paginate(fromDocument(state.doc)).map((page) => page.number)).toEqual([1, 2]);
    expect(annotationsOf(run(state, undo).doc)).toBeUndefined();
    const again = reopened(run(run(state, undo), redo));
    expect(marked(again, note.id)).toBe("hammers.\nMorning");
    expect(placed(again)).toEqual([{ id: note.id, text: PRIVATE, element: 0, from: 5, to: 13 }]);
    expect(noteAtCaret(selecting(again, 0, 5))).toEqual(note);
    expect(noteAtCaret(selecting(again, 1, 4))).toEqual(note);
    expect(noteAtCaret(selecting(again, 1, 9))).toBeUndefined();
    const edited = run(again, editNote(note.id, "Later\nsooner?"));
    expect(noteAtCaret(selecting(reopened(edited), 1, 4))?.text).toBe("Later\nsooner?");
    expect(annotationsOf(run(edited, undo).doc)?.list).toEqual([note]);
    const removed = run(edited, removeAnnotation(note.id));
    expect(annotationsOf(removed.doc)).toBeUndefined();
    expect(marked(run(removed, undo), note.id)).toBe("hammers.\nMorning");
  });

  it.each([
    ["typing", (s: EditorState) => typeEach(s, "beats")],
    ["paste", (s: EditorState) => run(s, paste(clippingFromFountain("beats")))],
    ["Replace", (s: EditorState) => run(run(s, findAndSelect(query)), replaceMatch("beats"))],
    ["Replace all", (s: EditorState) => run(run(s, findAndSelect(query)), replaceAll("beats"))],
    ["deletion", (s: EditorState) => deleting(s, 0, 5, 12)],
  ] as const)("detaches on %s, including across Undo, Redo and reopening", (_, change) => {
    const changed = change(noted());
    const lost = [{ id: note.id, text: PRIVATE, detached: "hammers" }];
    expect(detached(changed)).toEqual(lost);
    const undone = run(changed, undo);
    expect(marked(undone, note.id)).toBe("hammers");
    expect(annotationsOf(undone.doc)?.list).toEqual([note]);
    const redone = run(undone, redo);
    expect(detached(redone)).toEqual(lost);
    expect(detached(reopened(redone))).toEqual(lost);
  });

  it("keeps surviving text, remembers only that text and requires an explicit new selection", () => {
    const partial = deleting(noted(), 0, 5, 8);
    expect(marked(partial, note.id)).toBe("mers");
    const undone = run(partial, undo);
    expect(marked(undone, note.id)).toBe("hammers");
    const redone = run(undone, redo);
    expect(marked(redone, note.id)).toBe("mers");
    const lost = reopened(deleting(redone, 0, 5, 9));
    expect(detached(lost)[0]?.detached).toBe("mers");
    expect(attachNote(note.id)(selecting(lost, 0, 2))).toBe(false);
    const edited = run(lost, editNote(note.id, "Changed"));
    const attached = run(selecting(edited, 0, 0, 4), attachNote(note.id));
    expect(marked(attached, note.id)).toBe("Rain");
    expect(noteAtCaret(selecting(reopened(attached), 0, 2))).toEqual({ ...note, text: "Changed" });
    expect(attachNote(note.id)(selecting(attached, 0, 6, 9))).toBe(false);
    const back = run(attached, undo);
    expect(detached(back)).toEqual([{ id: note.id, text: "Changed", detached: "mers" }]);
    expect(marked(run(back, redo), note.id)).toBe("Rain");
    expect(annotationsOf(run(back, removeAnnotation(note.id)).doc)).toBeUndefined();
  });

  it("pastes a copy in the same draft without giving the note another passage", () => {
    const state = noted();
    const clipping = clippingOf(state);
    if (!clipping) throw new Error("Missing selection");
    const pasted = run(selecting(state, 0, 0), paste(clipping));
    expect(pasted.doc.textContent).toBe("hammersRain hammers the window.");
    expect(annotationsOf(pasted.doc)).toEqual({ list: [note], anchors: [[[12, 19, note.id]]] });
  });
});

describe("the passage a note dialog quotes", () => {
  it("quotes a selection across elements and a page break, a line per element as shown", () => {
    const state = stateOf([
      heading("int. {harbour office - night"),
      action("Rain hammers."),
      { ...cue("ma}ra"), pageBreakBefore: true },
    ]);
    expect(paginate(fromDocument(state.doc))).toHaveLength(2);
    expect(selectedPassage(state)).toBe("HARBOUR OFFICE - NIGHT\nRain hammers.\nMA");
  });

  it("quotes each overlapping note's own passage", () => {
    let state = run(stateOf([action("Rain {hammers the} window.")]), addNote("outer", "Outer"));
    state = run(selecting(state, 0, 13, 23), addNote("inner", "Inner"));
    expect(notePassage(state.doc, "outer")).toBe("hammers the");
    expect(notePassage(state.doc, "inner")).toBe("the window");
  });

  it("marks unmarked text between a note's parts, within an element or across elements", () => {
    const pasted = run(selecting(noted(), 0, 8), paste(clippingFromFountain("beats")));
    expect(pasted.doc.textContent).toBe("Rain hambeatsmers the window.");
    expect(notePassage(pasted.doc, note.id)).toBe("ham […] mers");
    const elements = [action("Rain hammers."), action("Morning returns.")];
    const across = (second: Anchor) =>
      notePassage(
        scriptState(elements, { list: [note], anchors: [[[5, 13, note.id]], [second]] }).doc,
        note.id,
      );
    expect(across([0, 7, note.id])).toBe("hammers.\nMorning");
    expect(across([8, 15, note.id])).toBe("hammers. […]\nreturns");
  });

  it("follows partial deletion, Undo and attaching a detached note again", () => {
    const partial = deleting(noted(), 0, 5, 8);
    expect(notePassage(partial.doc, note.id)).toBe("mers");
    expect(notePassage(run(partial, undo).doc, note.id)).toBe("hammers");
    const lost = deleting(partial, 0, 5, 9);
    expect(notePassage(lost.doc, note.id)).toBe("");
    const attached = run(selecting(lost, 0, 0, 4), attachNote(note.id));
    expect(notePassage(attached.doc, note.id)).toBe("Rain");
  });
});

describe("saving", () => {
  it("saves bookmarks with the draft through the saver's snapshot, which Duplicate draft copies", () => {
    const state = bookmarked();
    const saver = new Saver(new DiskSide(), new Heard());
    saver.show(salt, newTitlePage(), state.doc);
    const { draft } = draftTexts(saver.snapshot());
    const read = readDraft(draft);
    expect(read.ok && read.script.annotations).toEqual({
      list: [{ id: "b1", kind: "bookmark" }],
      anchors: [[], [[5, 12, "b1"]], [], []],
    });
  });
});

describe("saving a change to the list alone", () => {
  it("counts removing a detached bookmark as an unsaved change and saves the list without it", () => {
    const detachedOnly = deletingElement(bookmarked(), 1);
    const saver = new Saver(new DiskSide(), new Heard());
    saver.show(salt, newTitlePage(), detachedOnly.doc);
    expect(saver.snapshot().annotations?.list).toEqual([
      { id: "b1", kind: "bookmark", detached: "hammers" },
    ]);
    const removed = run(detachedOnly, removeAnnotation("b1"));
    expect(removed.doc).not.toBe(detachedOnly.doc);
    saver.changed(removed.doc);
    expect(saver.unsaved).toBe(true);
    expect(saver.snapshot().annotations).toBeUndefined();
  });
});

describe("leaving bookmarks and notes out of everything shared", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  const everything = (from: EditorState) =>
    apply(from, from.tr.setSelection(TextSelection.create(from.doc, 1, from.doc.content.size - 1)));
  const state = run(everything(bookmarked()), addNote(note.id, PRIVATE));
  const plain: Script = { titlePage: newTitlePage(), elements: SCRIPT.map(withoutMarkers) };
  const annotated: Script = {
    ...plain,
    annotations: annotationsOf(state.doc) as NonNullable<Script["annotations"]>,
  };

  function withoutMarkers(element: Element): Element {
    return { ...element, text: element.text.replace("|", "") };
  }

  it("saves the private text only in the draft", () => {
    expect(draftTexts(annotated).draft).toContain(PRIVATE);
    expect(annotated.annotations?.list).toEqual([{ id: "b1", kind: "bookmark" }, note]);
  });

  it("writes the same Fountain copy, explicit Fountain and Final Draft file", () => {
    expect(draftTexts(annotated).copy).toBe(draftTexts(plain).copy);
    expect(writeFountain(annotated)).toBe(writeFountain(plain));
    expect(fountainExport(annotated)).toEqual(fountainExport(plain));
    expect(writeFdx(annotated)).toBe(writeFdx(plain));
  });

  it("copies the same clipping to both clipboard formats", () => {
    const clipping = clippingOf(state);
    const unmarked = clippingOf(everything(stateOf(SCRIPT)));
    expect(clipping).toEqual(unmarked);
    if (!clipping) throw new Error("Missing selection");
    expect(writeClipping(clipping)).not.toContain("b1");
    expect(writeClipping(clipping)).not.toContain(PRIVATE);
    expect(clippingToFountain(clipping)).not.toContain(PRIVATE);
  });

  it("finds the same matches", () => {
    const query = { text: "e", matchCase: false, wholeWord: false };
    const found = findStatus(run(state, setFindQuery(query)));
    expect(found?.count).toBe(4);
    expect(found).toEqual(findStatus(run(stateOf(SCRIPT), setFindQuery(query))));
    expect(findStatus(run(state, setFindQuery({ ...query, text: PRIVATE })))?.count).toBe(0);
  });

  it("breaks lines and pages where an unmarked script does", () => {
    expect(paginate(fromDocument(state.doc))).toEqual(paginate(plain.elements));
  });

  it("writes the same PDF", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 11, 17));
    const fonts = pdfFonts();
    const options = { titlePage: "standard" } as const;
    expect(await writePdf(annotated, fonts, options)).toEqual(
      await writePdf(plain, fonts, options),
    );
  });
});

const FONT_FILES: Readonly<Record<FontFace, string>> = {
  regular: "Regular",
  bold: "Bold",
  italic: "Italic",
  boldItalic: "BoldItalic",
};

function pdfFonts(): PdfFonts {
  const family = (name: string) =>
    Object.fromEntries(
      Object.entries(FONT_FILES).map(([face, file]) => [
        face,
        readFileSync(new URL(`./fonts/${name}-${file}.ttf`, import.meta.url)),
      ]),
    ) as unknown as Record<FontFace, Uint8Array>;
  return { courierPrime: family("CourierPrime"), cyrillic: family("CourierPrimeCyrillic") };
}
