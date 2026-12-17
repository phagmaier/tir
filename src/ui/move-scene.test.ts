import { redo, undo } from "prosemirror-history";
import type { Transaction } from "prosemirror-state";
import { describe, expect, it } from "vitest";
import { readDraft, writeDraft } from "../core/draft-file.ts";
import { action, cue, dialogue, heading, paren } from "../core/fixtures/scripts.ts";
import { type Annotations, newTitlePage } from "../core/model.ts";
import { scriptState } from "./editor.ts";
import { run, show, stateOf, type } from "./editor-harness.ts";
import { annotationsOf, fromDocument } from "./editor-model.ts";
import { moveScene } from "./move-scene.ts";
import { Projection } from "./projection.ts";

const preamble = action("Rain.");
const first = [heading("INT. CABIN"), action("Once.")];
const blank = heading("");
const last = [heading("INT. CABIN"), action("Again.")];
const original = [preamble, ...first, blank, ...last];

describe("moving a whole scene", () => {
  it.each([
    ["first to end", 0, 3, [blank, ...last, ...first]],
    ["last to first with the same heading", 2, 0, [...last, ...first, blank]],
    ["empty heading alone up one", 1, 0, [blank, ...first, ...last]],
    ["first down one", 0, 2, [blank, ...first, ...last]],
  ] as const)("moves %s without taking the preamble", (_, source, before, scenes) => {
    const state = scriptState(original);
    const move = moveScene(new Projection(state.doc), source, before);
    expect(move(state)).toBe(true);
    const moved = run(state, move);
    expect(fromDocument(moved.doc)).toEqual([preamble, ...scenes]);
    const back = run(moved, undo);
    expect(fromDocument(back.doc)).toEqual(original);
    expect(undo(back)).toBe(false);
    expect(fromDocument(run(back, redo).doc)).toEqual([preamble, ...scenes]);
  });

  it.each([
    [1, 1],
    [1, 2],
    [2, 3],
  ])("leaves %i before %i without an undo step", (source, before) => {
    const state = scriptState(original);
    const move = moveScene(new Projection(state.doc), source, before);
    expect(move(state)).toBe(false);
    expect(undo(run(state, move))).toBe(false);
  });

  it("separates the move from typing on either side and returns to the old selection on Undo", () => {
    const start = stateOf([heading("|A"), heading("B")]);
    const typed = type(start, "x");
    const moved = run(typed, moveScene(new Projection(typed.doc), 0, 2));
    expect(show(moved)).toEqual([heading("B"), heading("|xA")]);
    const back = run(type(moved, "y"), undo);
    expect(show(back)).toEqual(show(moved));
    expect(show(run(back, undo))).toEqual([heading("x|A"), heading("B")]);
  });

  it("repaginates both halves of a marked pair and reopens the original text and anchors in their new order", () => {
    const pair = [
      heading("int. cabin", { pageBreakBefore: true }),
      action("Once.", { centred: true, bold: [[0, 4]], italic: [[1, 5]], underline: [[1, 4]] }),
      cue("ANA"),
      paren("(low)"),
      dialogue("Now."),
      cue("JO", { dual: true }),
      dialogue("Wait."),
    ];
    const annotations: Annotations = {
      list: [
        { id: "a", kind: "note", text: "Timing" },
        { id: "b", kind: "bookmark" },
      ],
      anchors: [[], [], [[1, 4, "b"]], [], [], [[0, 4, "a"]], [], [[0, 4, "a"]], [[0, 3, "a"]], []],
    };
    let state = scriptState([preamble, ...pair, ...last], annotations);
    const projection = new Projection(state.doc);
    const check = (atEnd: boolean) => {
      const elements = atEnd ? [preamble, ...last, ...pair] : [preamble, ...pair, ...last];
      const anchors = annotations.anchors;
      const expected = atEnd ? [[], ...anchors.slice(-2), ...anchors.slice(1, -2)] : anchors;
      expect(fromDocument(state.doc)).toEqual(elements);
      expect(annotationsOf(state.doc)).toEqual({ list: annotations.list, anchors: expected });
      const left = atEnd ? 5 : 3;
      expect(projection.block(left)?.column).toBe("left");
      expect(projection.block(left + 3)?.column).toBe("right");
      expect(projection.map.scenes.map((s) => s.page)).toEqual(atEnd ? [1, 2] : [2, 2]);
    };
    const apply = (tr: Transaction) => {
      state = state.apply(tr);
      projection.apply(tr);
    };
    moveScene(projection, 0, 2)(state, apply);
    check(true);
    undo(state, apply);
    check(false);
    redo(state, apply);
    check(true);
    const saved = readDraft(
      writeDraft({
        titlePage: newTitlePage(),
        elements: fromDocument(state.doc),
        annotations: annotationsOf(state.doc) as Annotations,
      }),
    );
    if (!saved.ok) throw new Error(saved.error);
    state = scriptState(saved.script.elements, saved.script.annotations);
    projection.rebuild(state.doc);
    check(true);
  });
});
