import { undo } from "prosemirror-history";
import type { Node } from "prosemirror-model";
import { type Command, EditorState, TextSelection, type Transaction } from "prosemirror-state";
import { describe, expect, it } from "vitest";
import {
  action,
  cue,
  dialogue,
  featureScript,
  heading,
  paren,
  wholeElements,
} from "../core/fixtures/scripts.ts";
import { layoutElement } from "../core/layout.ts";
import type { Element } from "../core/model.ts";
import { paginate } from "../core/paginate.ts";
import { paste } from "./clipping-edits.ts";
import { screenplayKeys } from "./command-records.ts";
import { elementStart, stateOf, textStart } from "./editor-harness.ts";
import { fromDocument, schema, toDocument } from "./editor-model.ts";
import {
  type Block,
  changedElements,
  GUTTER_PX,
  MANY_STEPS,
  PITCH_PX,
  Projection,
  positionsOf,
} from "./projection.ts";
import { ownStep, undoHistory } from "./undo.ts";

const TOP_PX = 96;
const ROW = 16;
const SHEET_AND_GUTTER = 1086;
const GAP_BELOW_ROW_53 = SHEET_AND_GUTTER - 54 * ROW;

const drawn = (projection: Projection) =>
  projection.decorations
    .find()
    .map((d) => [d.from, d.to, d.spec])
    .sort((a, b) => (a[0] as number) - (b[0] as number));

const blocks = (projection: Projection) =>
  Array.from({ length: projection.doc.childCount }, (_, i) => projection.block(i));

describe("line breaks", () => {
  it("ends each line on its last character, whatever styles split it", () => {
    const text = "The lights on the empty platform start to flicker. A small bird picks at a gap.";
    const spaceAfterSmallTheLastWordThatFits = 58;
    const projection = new Projection(toDocument([{ type: "action", text, bold: [[4, 30]] }]));
    expect(drawn(projection)).toEqual([
      [
        1 + spaceAfterSmallTheLastWordThatFits,
        2 + spaceAfterSmallTheLastWordThatFits,
        { class: "line-end" },
      ],
    ]);
    expect(projection.block(0)).toEqual({ gapPx: TOP_PX, xIn: 1.5 });
  });

  it("leaves a typed line break to end its own line", () => {
    const projection = new Projection(
      toDocument([{ type: "action", text: "TIDE TABLE\nHigh water 05:52" }]),
    );
    expect(drawn(projection)).toEqual([]);
  });

  it.each([
    ["BMP", "\u0301", 121, 122],
    ["supplementary", "\u{1e944}", 181, 183],
  ])(
    "anchors the break on the %s accent of a line's 61st letter, where bold ends between letter and accent",
    (_name, accent, accentStart, accentEnd) => {
      const text = `e${accent}`.repeat(70);
      const projection = new Projection(
        toDocument([{ type: "action", text, bold: [[accentStart - 1, accentStart]] }]),
      );
      expect(drawn(projection)).toEqual([[1 + accentStart, 1 + accentEnd, { class: "line-end" }]]);
    },
  );

  it("indents a centred line that starts elsewhere than the first", () => {
    const element: Element = {
      type: "action",
      text: "The lamp went out before the boat came in, and the harbour was dark.",
      centred: true,
    };
    const [first, second] = layoutElement(element).lines;
    const projection = new Projection(toDocument([element]));
    const shift = Math.round(((second?.x as number) - (first?.x as number)) * 1e6) / 1e6;
    expect(drawn(projection)).toEqual([
      [1 + (second?.start as number) - 1, 1 + (second?.start as number), { class: "line-end" }],
      [
        1 + (second?.start as number),
        2 + (second?.start as number),
        { style: `margin-left: ${shift}in` },
      ],
    ]);
    expect(projection.block(0)?.xIn).toBe(first?.x);
  });

  it("indents a later line on its first code point, whatever styles split its first character", () => {
    const text = "(to the harbour master, as e\u0301tienne waits.)";
    const accentedEStartsTheSecondLine = 27;
    const boldEndsInsideIt = accentedEStartsTheSecondLine + 1;
    const projection = new Projection(
      toDocument([
        {
          type: "parenthetical",
          text,
          bold: [[accentedEStartsTheSecondLine, boldEndsInsideIt]],
        },
      ]),
    );
    const laterLinesStartATenthFurtherIn = "margin-left: 0.1in";
    expect(drawn(projection)).toEqual([
      [
        1 + accentedEStartsTheSecondLine - 1,
        1 + accentedEStartsTheSecondLine,
        { class: "line-end" },
      ],
      [
        1 + accentedEStartsTheSecondLine,
        1 + accentedEStartsTheSecondLine + 1,
        { style: laterLinesStartATenthFurtherIn },
      ],
    ]);
  });

  it("fits a long returning cue on one row until the writer types an extension", () => {
    const name = "THE HARBOUR MASTER'S YOUNGER SON";
    const script: Element[] = [
      { type: "character", text: name },
      { type: "dialogue", text: "Evening." },
      { type: "action", text: "He waits." },
      { type: "character", text: name },
      { type: "dialogue", text: "Still here." },
    ];
    const state = EditorState.create({ doc: toDocument(script) });
    const projection = new Projection(state.doc);
    expect(drawn(projection)).toEqual([]);
    expect(projection.sheets[0]?.printed).toEqual([]);

    const at = textStart(state.doc, 3) + name.length;
    projection.apply(state.tr.insertText(" (cont’d)", at));
    expect(fromDocument(projection.doc)[3]?.text).toBe(`${name} (cont’d)`);
    expect(drawn(projection)).toEqual([[at, at + 1, { class: "line-end" }]]);
    expect(projection.sheets[0]?.printed).toEqual([]);
  });

  it("opens a page's gap where an element splits across pages", () => {
    const twoLineActionsToRow50 = Array.from({ length: 17 }, () => ({
      type: "action" as const,
      text: "Rain on the glass. ".repeat(4).trim(),
    }));
    const split: Element = {
      type: "action",
      text: "The lamp goes out. The keeper climbs the stair in the dark, one hand on the rail. He counts the steps under his breath, all the way to the top. Below him the sea keeps on at the rocks, slow and patient, as it has all night.",
    };
    const script = [...twoLineActionsToRow50, split];
    const rows = paginate(script).flatMap((page, p) =>
      page.lines
        .filter((line) => line.element === twoLineActionsToRow50.length)
        .map((line) => [p, line.row]),
    );
    expect(rows).toEqual([
      [0, 51],
      [0, 52],
      [0, 53],
      [1, 0],
      [1, 1],
    ]);
    const projection = new Projection(toDocument(script));
    const pos = elementStart(projection.doc, twoLineActionsToRow50.length);
    const belowTheTop = split.text.indexOf("Below");
    expect(drawn(projection).filter(([from]) => (from as number) > pos)).toEqual([
      [pos + 1 + 59, pos + 1 + 60, { class: "line-end" }],
      [pos + 1 + 119, pos + 1 + 120, { class: "line-end" }],
      [
        pos + belowTheTop,
        pos + 1 + belowTheTop,
        { class: "page-gap", style: `--gap: ${GAP_BELOW_ROW_53}px` },
      ],
      [pos + 1 + 205, pos + 1 + 206, { class: "line-end" }],
    ]);
  });

  it("shows only the last of the typed line breaks the engine drops where a speech splits", () => {
    const actionsPuttingTheCueOnRow48 = Array.from(
      { length: 24 },
      (): Element => ({ type: "action", text: "Rain." }),
    );
    const oneToFiveOnRows49To53 = "One.\nTwo.\nThree.\nFour.\nFive.";
    const script: Element[] = [
      ...actionsPuttingTheCueOnRow48,
      { type: "character", text: "MAYA" },
      { type: "dialogue", text: `${oneToFiveOnRows49To53}\n\nSix.\nSeven.` },
    ];
    const projection = new Projection(toDocument(script));
    const pos = textStart(projection.doc, 25);
    const five = { start: 23, end: 28 };
    const six = { start: 30, end: 34 };
    expect(drawn(projection).filter(([from]) => (from as number) >= pos)).toEqual([
      [pos + five.end, pos + five.end + 1, { class: "skipped" }],
      [
        pos + five.end + 1,
        pos + six.start,
        { class: "page-gap", style: `--gap: ${GAP_BELOW_ROW_53}px` },
      ],
    ]);
    expect(projection.lineAcrossGap(25, 26, "down")).toEqual({
      caretLineStart: five.start,
      start: six.start,
      end: six.end,
    });
    expect(projection.lineAcrossGap(25, 31, "up")).toEqual({
      caretLineStart: six.start,
      start: five.start,
      end: five.end,
    });
    expect(projection.lineAcrossGap(25, 18, "down")).toBeNull();
    expect(projection.lineAcrossGap(25, 36, "up")).toBeNull();
  });
});

describe("capitals", () => {
  it("keeps a character whose capital is longer as typed, where capitals apply", () => {
    const sharpSInTheCue = "großmann".indexOf("ß");
    const projection = new Projection(
      toDocument([
        { type: "character", text: "großmann" },
        { type: "action", text: "Großmann waits." },
      ]),
    );
    expect(drawn(projection)).toEqual([
      [1 + sharpSInTheCue, 2 + sharpSInTheCue, { class: "keep-case" }],
    ]);
  });
});

describe("tabs", () => {
  it("gives each tab a span of its own, which the editor sets one cell wide", () => {
    const projection = new Projection(
      toDocument([{ type: "action", text: "Name:\tMara\tAge:\t34" }]),
    );
    expect(drawn(projection)).toEqual([
      [1 + 5, 1 + 6, { class: "tab" }],
      [1 + 10, 1 + 11, { class: "tab" }],
      [1 + 15, 1 + 16, { class: "tab" }],
    ]);
  });
});

describe("sheets", () => {
  it("numbers pages from 2 and prints continuation marks only for the split speech", () => {
    const script: Element[] = [
      ...Array.from({ length: 24 }, (): Element => ({ type: "action", text: "Rain." })),
      { type: "character", text: "MAYA" },
      { type: "dialogue", text: "One.\nTwo.\nThree.\nFour.\nFive.\nSix.\nSeven." },
      { type: "action", text: "She turns." },
      { type: "action", text: "The lamp goes out." },
      { type: "character", text: "Maya" },
      { type: "dialogue", text: "Again." },
    ];
    expect(new Projection(toDocument(script)).sheets).toEqual([
      { label: null, printed: [{ text: "(MORE)", topPx: 96 + 54 * 16, xIn: 3.5 }] },
      { label: "2.", printed: [{ text: "MAYA (CONT’D)", topPx: 96 - 16, xIn: 3.5 }] },
    ]);
  });
});

describe("scene focus", () => {
  it("keeps the scene on its original sheet and at its original rows on a shared page", () => {
    const projection = new Projection(
      toDocument([
        heading("EXT. DOCK - NIGHT"),
        heading("INT. GARAGE - NIGHT", { pageBreakBefore: true }),
        action("The engine stops."),
        heading("INT. LIFT - NIGHT"),
        action("The doors close."),
        heading("EXT. ROOF - NIGHT"),
        action("Rain gathers."),
      ]),
    );
    projection.setScene(3);
    const { firstPage, lastPage, displayHeightPx } = projection;
    expect([firstPage, lastPage, displayHeightPx]).toEqual([2, 2, 1056]);
    expect(projection.displaySheets).toEqual([{ label: "2.", printed: [] }]);
    expect(projection.visibleBlock(2)).toBeUndefined();
    expect(projection.visibleBlock(3)).toEqual({ gapPx: 96 + 5 * 16, xIn: 1.5 });
    expect(projection.visibleBlock(4)).toEqual({ gapPx: 16, xIn: 1.5 });
    expect(projection.visibleBlock(5)).toBeUndefined();

    projection.setScene();
    expect(projection.visibleBlock(3)).toEqual({ gapPx: 32, xIn: 1.5 });
    expect(projection.displaySheets.map((sheet) => sheet.label)).toEqual([null, "2."]);
  });

  it("keeps both of the scene's continuation marks but not those of its neighbours", () => {
    const projection = new Projection(toDocument(scenesOfSplitSpeeches()));
    projection.setScene(3);
    expect([projection.firstPage, projection.lastPage]).toEqual([2, 3]);
    expect(projection.displaySheets).toEqual([
      { label: "2.", printed: [{ text: "(MORE)", topPx: 96 + 54 * 16, xIn: 3.5 }] },
      { label: "3.", printed: [{ text: "MAYA (CONT’D)", topPx: 96 - 16, xIn: 3.5 }] },
    ]);
    expect(projection.lineAcrossGap(5, 45 * 6, "down")).toEqual({
      caretLineStart: 45 * 6,
      start: 46 * 6,
      end: 46 * 6 + 5,
    });
  });

  it("keeps each scene's own continuation marks once an edit renumbers the elements", () => {
    const state = EditorState.create({ schema, doc: toDocument(scenesOfSplitSpeeches()) });
    const projection = new Projection(state.doc);
    const fog = () => schema.node("element", { type: "action" }, schema.text("Fog."));
    projection.apply(state.tr.insert(0, [fog(), fog(), fog()]));
    projection.setScene(6);
    expect(projection.displaySheets).toEqual([
      { label: "2.", printed: [{ text: "(MORE)", topPx: 96 + 54 * 16, xIn: 3.5 }] },
      { label: "3.", printed: [{ text: "MAYA (CONT’D)", topPx: 96 - 16, xIn: 3.5 }] },
    ]);
  });

  it("keeps a centred heading's indent", () => {
    const projection = new Projection(
      toDocument([
        heading("INT. LAMP ROOM - NIGHT"),
        action("The lamp turns."),
        heading("INT. PIER - DUSK", { centred: true }),
        action("Wind."),
      ]),
    );
    const centred = projection.block(2)?.xIn;
    expect(centred).not.toBe(projection.block(0)?.xIn);
    projection.setScene(2);
    expect(projection.visibleBlock(2)?.xIn).toBe(centred);
  });

  it("shows the last scene through to its last element", () => {
    const projection = new Projection(
      toDocument([
        heading("INT. LAMP ROOM - NIGHT"),
        action("The lamp turns."),
        heading("EXT. CLIFF - DAY", { pageBreakBefore: true }),
        action("Wind."),
        action("Rain.", { pageBreakBefore: true }),
      ]),
    );
    projection.setScene(2);
    expect([projection.firstPage, projection.lastPage]).toEqual([2, 3]);
    expect(projection.visibleBlock(4)).toEqual(projection.block(4));
  });
});

function scenesOfSplitSpeeches(): Element[] {
  const speech = (name: string) => [
    cue(name),
    dialogue(Array.from({ length: 54 }, () => "Wait.").join("\n")),
  ];
  return [
    heading("EXT. DOCK - NIGHT"),
    ...speech("NELL"),
    heading("INT. LIFT - NIGHT"),
    ...speech("MAYA"),
    heading("EXT. ROOF - NIGHT"),
    ...speech("ADA"),
  ];
}

describe("indents", () => {
  it("indents only the later lines that hold text", () => {
    const projection = new Projection(toDocument([paren("(one\n\ntwo)\n")]));
    const two = "(one\n\n".length;
    expect(drawn(projection)).toEqual([[1 + two, 2 + two, { style: "margin-left: 0.1in" }]]);
  });

  it("indents the whole of a later line's first character when it takes two code units", () => {
    const text = "(to the harbour master, as \u{1d4ae}tienne waits.)";
    const secondLine = text.indexOf("\u{1d4ae}");
    const projection = new Projection(toDocument([paren(text)]));
    expect(drawn(projection)).toEqual([
      [secondLine, 1 + secondLine, { class: "line-end" }],
      [1 + secondLine, 3 + secondLine, { style: "margin-left: 0.1in" }],
    ]);
  });
});

describe("a speech split after a typed line break and spaces", () => {
  it("gives the gap to the line break and hides the spaces after it", () => {
    const script: Element[] = [
      ...Array.from({ length: 24 }, () => action("Rain.")),
      cue("MAYA"),
      dialogue("One.\nTwo.\nThree.\nFour.\nFive.\n  Six.\nSeven."),
    ];
    const projection = new Projection(toDocument(script));
    const pos = textStart(projection.doc, 25);
    const lineBreakAfterFive = 28;
    const six = 31;
    expect(drawn(projection).filter(([from]) => (from as number) >= pos)).toEqual([
      [
        pos + lineBreakAfterFive,
        pos + lineBreakAfterFive + 1,
        { class: "page-gap", style: `--gap: ${GAP_BELOW_ROW_53}px` },
      ],
      [pos + lineBreakAfterFive + 1, pos + six, { class: "skipped" }],
    ]);
  });
});

describe("an element longer than a page", () => {
  const rain = Array.from({ length: 660 }, () => "rain").join(" ");
  const lineStart = (line: number) => line * "rain ".repeat(12).length;

  it("goes Down across the gap to its last line, alone on the next page, through to its end", () => {
    const projection = new Projection(toDocument([action(rain)]));
    expect(projection.lineAcrossGap(0, lineStart(53) + 1, "down")).toEqual({
      caretLineStart: lineStart(53),
      start: lineStart(54),
      end: rain.length,
    });
  });

  it("puts the end of the line before the gap on the first page and the line after it on the next", () => {
    const projection = new Projection(toDocument([action(rain)]));
    const textStart = 1;
    expect(projection.pageAt(textStart + lineStart(54) - 1)).toBe(1);
    expect(projection.pageAt(textStart + lineStart(54))).toBe(2);
  });
});

describe("capitals after a character that takes two code units", () => {
  it("keeps the ß as typed", () => {
    const projection = new Projection(toDocument([cue("🌊ß")]));
    expect(drawn(projection)).toEqual([[1 + 2, 1 + 3, { class: "keep-case" }]]);
  });
});

describe("height", () => {
  it("takes a sheet and its gutter for each page, but no gutter after the last", () => {
    const projection = new Projection(
      toDocument([action("Rain."), action("Wind.", { pageBreakBefore: true })]),
    );
    expect(projection.heightPx).toBe(2 * PITCH_PX - GUTTER_PX);
  });
});

describe("restyling after an edit", () => {
  it("restyles only the blocks that moved, naming where each unchanged element's paragraph was", () => {
    const state = EditorState.create({
      schema,
      doc: toDocument([
        cue("MAYA"),
        dialogue("Left."),
        cue("TOMÁS", { dual: true }),
        dialogue("Right."),
        action("Rain."),
      ]),
    });
    const projection = new Projection(state.doc);
    const rightSpeechEnd = textStart(state.doc, 3) + "Right.".length;
    const longer = state.tr.insertText(" And a good deal longer than that.", rightSpeechEnd);
    expect(projection.apply(longer)).toEqual([
      { index: 1, before: elementStart(state.doc, 1) },
      { index: 2, before: elementStart(state.doc, 2) },
      { index: 3 },
    ]);
    expect(projection.block(1)).toEqual({ gapPx: 0, xIn: 1.5, column: "left", belowPx: 16 });
  });

  it("projects afresh, restyling every element, after a transaction on a document it did not follow", () => {
    const script = [heading("EXT. DOCK - NIGHT"), action("Rain."), action("Wind.")];
    const projection = new Projection(toDocument(script));
    const other = EditorState.create({ schema, doc: toDocument(script) });
    const tr = other.tr.insertText("Fog. ", textStart(other.doc, 1));
    expect(projection.apply(tr)).toEqual([{ index: 0 }, { index: 1 }, { index: 2 }]);
    expect(projection.doc).toBe(tr.doc);
    expect(drawn(projection)).toEqual(drawn(new Projection(tr.doc)));
  });
});

describe("the elements a transaction changed", () => {
  it("puts the first past the last when the transaction changes none", () => {
    const state = EditorState.create({
      schema,
      doc: toDocument([heading("EXT. DOCK - NIGHT"), action("Rain."), action("Wind.")]),
    });
    const tr = state.tr.setSelection(
      TextSelection.create(state.doc, elementStart(state.doc, 1) + 2),
    );
    const { first, last } = changedElements(tr, positionsOf(tr.doc));
    expect(first).toBeGreaterThan(last);
  });
});

describe("dual dialogue", () => {
  const twoLinesInAColumn = "Wait, and a good deal longer than that.";
  const dual = (left: string, right: string) =>
    blocks(
      new Projection(
        toDocument([
          { type: "character", text: "MAYA" },
          { type: "dialogue", text: left },
          { type: "character", text: "TOMÁS", dual: true },
          { type: "dialogue", text: right },
          { type: "action", text: "Rain." },
        ]),
      ),
    );

  it("puts each speech in its column, the right one pulled up beside the left", () => {
    const upTheLeftSpeechsTwoRows = -2 * ROW;
    const aRowBelowTheBlock = ROW;
    expect(dual("Left.", "Right.")).toEqual([
      { gapPx: TOP_PX, xIn: 2.7375, column: "left" },
      { gapPx: 0, xIn: 1.5, column: "left" },
      { gapPx: upTheLeftSpeechsTwoRows, xIn: 5.8125, column: "right" },
      { gapPx: 0, xIn: 4.625, column: "right" },
      { gapPx: aRowBelowTheBlock, xIn: 1.5 },
    ]);
  });

  it("reaches the shorter column's last paragraph down to the longer one's end", () => {
    const upTheLeftSpeechsThreeRows = -3 * ROW;
    const theLongerColumnsExtraRow = ROW;
    const aRowBelowTheBlock = ROW;
    expect(dual(twoLinesInAColumn, "Right.")).toEqual([
      { gapPx: TOP_PX, xIn: 2.7375, column: "left" },
      { gapPx: 0, xIn: 1.5, column: "left" },
      { gapPx: upTheLeftSpeechsThreeRows, xIn: 5.8125, column: "right" },
      { gapPx: 0, xIn: 4.625, column: "right", belowPx: theLongerColumnsExtraRow },
      { gapPx: aRowBelowTheBlock, xIn: 1.5 },
    ]);
    expect(dual("Left.", twoLinesInAColumn)).toEqual([
      { gapPx: TOP_PX, xIn: 2.7375, column: "left" },
      { gapPx: 0, xIn: 1.5, column: "left", belowPx: theLongerColumnsExtraRow },
      { gapPx: upTheLeftSpeechsThreeRows, xIn: 5.8125, column: "right" },
      { gapPx: 0, xIn: 4.625, column: "right" },
      { gapPx: aRowBelowTheBlock, xIn: 1.5 },
    ]);
  });

  it("redraws the line ends of a parenthetical the new column rewraps, outside the edit", () => {
    const state = EditorState.create({
      schema,
      doc: toDocument([
        cue("MAYA"),
        paren("(quietly, to nobody in particular, as the lights go out)"),
        dialogue("Not tonight."),
        cue("TOMÁS"),
        dialogue("Not tomorrow."),
      ]),
    });
    const projection = new Projection(state.doc);
    const wrappedAcrossThePage = drawn(projection);
    const tomas = state.doc.child(3);
    const markDual = state.tr.setNodeMarkup(elementStart(state.doc, 3), undefined, {
      ...tomas.attrs,
      dual: true,
    });
    projection.apply(markDual);
    expect(drawn(projection)).toEqual(drawn(new Projection(markDual.doc)));
    expect(drawn(projection)).not.toEqual(wrappedAcrossThePage);
  });
});

function firstCue(doc: Node): number {
  let index = 0;
  while (doc.child(index).attrs.type !== "character") index++;
  return index;
}

function firstCueStraightAfterDialogue(doc: Node): number {
  let index = 1;
  while (
    doc.child(index).attrs.type !== "character" ||
    doc.child(index - 1).attrs.type !== "dialogue"
  ) {
    index++;
  }
  return index;
}

const editsMovingLinesAndPageBreaks: [string, (state: EditorState) => Transaction][] = [
  ["type a letter", (s) => s.tr.insertText("x", elementStart(s.doc, 5) + 3)],
  [
    "add a line, moving later page breaks",
    (s) => s.tr.insertText(" The tide comes in over the wall.", elementStart(s.doc, 7) + 2),
  ],
  ["remove a line", (s) => s.tr.delete(elementStart(s.doc, 7) + 2, elementStart(s.doc, 7) + 40)],
  ["split an element", (s) => s.tr.split(elementStart(s.doc, 12) + 6)],
  ["join two elements", (s) => s.tr.join(elementStart(s.doc, 20))],
  [
    "change an element's type",
    (s) =>
      s.tr.setNodeMarkup(elementStart(s.doc, 30), undefined, {
        ...s.doc.child(30).attrs,
        type: "action",
      }),
  ],
  [
    "bold across a line break",
    (s) =>
      s.tr.addMark(
        elementStart(s.doc, 40) + 50,
        elementStart(s.doc, 40) + 70,
        schema.marks.bold.create(),
      ),
  ],
  [
    "delete several elements",
    (s) => s.tr.delete(elementStart(s.doc, 50) + 3, elementStart(s.doc, 58) + 3),
  ],
  [
    "insert an element at the start",
    (s) => s.tr.insert(0, schema.node("element", { type: "action" }, schema.text("Fog."))),
  ],
  [
    "change two distant places at once",
    (s) =>
      s.tr.insertText("y", elementStart(s.doc, 80) + 2).insertText("z", elementStart(s.doc, 3) + 2),
  ],
  ["empty an element", (s) => s.tr.delete(textStart(s.doc, 9), elementStart(s.doc, 10) - 1)],
  [
    "make a speech dual",
    (s) => {
      const index = firstCueStraightAfterDialogue(s.doc);
      const attrs = { ...s.doc.child(index).attrs, dual: true };
      return s.tr.setNodeMarkup(elementStart(s.doc, index), undefined, attrs);
    },
  ],
  ["type an ß into a cue", (s) => s.tr.insertText("ß", elementStart(s.doc, firstCue(s.doc)) + 2)],
  [
    "make that cue an action",
    (s) => {
      const index = firstCue(s.doc);
      const attrs = { ...s.doc.child(index).attrs, type: "action" };
      return s.tr.setNodeMarkup(elementStart(s.doc, index), undefined, attrs);
    },
  ],
  [
    "paste thirty elements inside one, splitting it",
    (s) => {
      const at = s.apply(
        s.tr.setSelection(TextSelection.create(s.doc, elementStart(s.doc, 60) + 4)),
      );
      const elements = fromDocument(s.doc).slice(10, 40);
      return transactionOf(at, paste(wholeElements(...elements)));
    },
  ],
  ["undo that paste", (s) => transactionOf(s, undo)],
  [
    "replace every “the” between the first and last ten elements, a step each, as Replace all does",
    (s) => {
      const found: number[] = [];
      const [from, to] = [elementStart(s.doc, 10), elementStart(s.doc, s.doc.childCount - 10)];
      s.doc.nodesBetween(from, to, (node, pos) => {
        for (const match of (node.text ?? "").matchAll(/the/gi)) found.push(pos + match.index);
      });
      const tr = s.tr;
      for (const at of found.reverse()) tr.insertText("a longer word", at, at + 3);
      expect(tr.steps.length).toBeGreaterThan(MANY_STEPS);
      return ownStep(tr);
    },
  ],
  ["undo that Replace all", (s) => transactionOf(s, undo)],
];

function transactionOf(state: EditorState, command: Command): Transaction {
  let tr: Transaction | undefined;
  command(state, (dispatched) => {
    tr = dispatched;
  });
  return tr as Transaction;
}

function stylesProseMirrorKeeps(
  styles: readonly (Block | undefined)[],
  before: Node,
  doc: Node,
): (Block | undefined)[] {
  const shift = doc.childCount - before.childCount;
  const most = Math.min(doc.childCount, before.childCount);
  let prefix = 0;
  while (prefix < most && doc.child(prefix) === before.child(prefix)) prefix++;
  let suffix = 0;
  while (
    suffix < most - prefix &&
    doc.child(doc.childCount - 1 - suffix) === before.child(before.childCount - 1 - suffix)
  ) {
    suffix++;
  }
  return Array.from({ length: doc.childCount }, (_, i) => {
    if (i < prefix) return styles[i];
    if (i >= doc.childCount - suffix) return styles[i - shift];
    return undefined;
  });
}

describe("following edits", () => {
  it("matches a projection made afresh, and restyles every block that moved", () => {
    let state = EditorState.create({
      schema,
      doc: toDocument(featureScript(25)),
      plugins: [...undoHistory],
    });
    const projection = new Projection(state.doc);
    let paragraphStyles: (Block | undefined)[] = blocks(projection);
    for (const [name, edit] of editsMovingLinesAndPageBreaks) {
      const tr = edit(state);
      const before = state.doc;
      state = state.apply(tr);
      const restyle = projection.apply(tr);
      const fresh = new Projection(state.doc);
      expect(drawn(projection), name).toEqual(drawn(fresh));
      expect(projection.heightPx, name).toBe(fresh.heightPx);
      expect(projection.sheets, name).toEqual(fresh.sheets);
      const doc = state.doc;
      paragraphStyles = stylesProseMirrorKeeps(paragraphStyles, before, doc);
      for (const { index, before: was } of restyle) {
        if (was !== undefined) {
          expect(before.nodeAt(was), `${name}: an unchanged node, restyled where it was`).toBe(
            doc.child(index),
          );
        }
        paragraphStyles[index] = projection.block(index);
      }
      expect(paragraphStyles, name).toEqual(blocks(fresh));
    }
  });
});

describe("the scene list and page position following edits", () => {
  it("follows headings typed, retyped, moved, deleted and pasted, and the caret", () => {
    let state = stateOf([
      heading("int. lamp room - night"),
      action("The lamp turns."),
      action("|"),
      heading("EXT. CLIFF - DAY", { pageBreakBefore: true }),
      action("Wind."),
    ]);
    const projection = new Projection(state.doc);
    const step = (tr: Transaction) => {
      state = state.apply(tr);
      if (tr.docChanged) projection.apply(tr);
    };
    const key = (combo: string) => step(transactionOf(state, screenplayKeys[combo] as Command));
    const caretAt = (pos: number) =>
      step(state.tr.setSelection(TextSelection.create(state.doc, pos)));
    const list = () => projection.map.scenes.map((scene) => `${scene.heading} p${scene.page}`);
    const caret = () => [
      projection.sceneAt(state.selection.head),
      projection.pageAt(state.selection.head),
      projection.map.pageCount,
    ];
    expect(list()).toEqual(["INT. LAMP ROOM - NIGHT p1", "EXT. CLIFF - DAY p2"]);
    expect(caret()).toEqual([0, 1, 2]);

    key("Mod-1");
    const madeAHeading = "the empty action made a heading with Ctrl+1";
    expect(list(), madeAHeading).toEqual([
      "INT. LAMP ROOM - NIGHT p1",
      " p1",
      "EXT. CLIFF - DAY p2",
    ]);
    for (const char of "ext. pier - dusk") step(state.tr.insertText(char));
    const typed = "the new heading typed";
    expect(list(), typed).toEqual([
      "INT. LAMP ROOM - NIGHT p1",
      "EXT. PIER - DUSK p1",
      "EXT. CLIFF - DAY p2",
    ]);
    expect(caret(), typed).toEqual([1, 1, 2]);

    key("Mod-Enter");
    const brokeBefore = "a forced break before it, moving it and the scene after a page on";
    expect(list(), brokeBefore).toEqual([
      "INT. LAMP ROOM - NIGHT p1",
      "EXT. PIER - DUSK p2",
      "EXT. CLIFF - DAY p3",
    ]);
    expect(caret(), brokeBefore).toEqual([1, 2, 3]);

    caretAt(textStart(state.doc, 3));
    key("Mod-2");
    const madeAnAction = "the cliff's heading made action with Ctrl+2, its forced break kept";
    expect(list(), madeAnAction).toEqual(["INT. LAMP ROOM - NIGHT p1", "EXT. PIER - DUSK p2"]);
    expect(caret(), madeAnAction).toEqual([1, 3, 3]);

    step(state.tr.delete(elementStart(state.doc, 2), elementStart(state.doc, 3)));
    const deleted = "the pier's heading deleted whole, its forced break with it";
    expect(list(), deleted).toEqual(["INT. LAMP ROOM - NIGHT p1"]);
    expect(projection.map.pageCount, deleted).toBe(2);

    caretAt(elementStart(state.doc, 2) - 1);
    const elements: Element[] = [
      heading("INT. HOLD - NIGHT"),
      action("Dark."),
      heading("EXT. DECK - NIGHT"),
    ];
    step(transactionOf(state, paste(wholeElements(...elements))));
    const pasted = "two scenes pasted after “The lamp turns.”";
    expect(list(), pasted).toEqual([
      "INT. LAMP ROOM - NIGHT p1",
      "INT. HOLD - NIGHT p1",
      "EXT. DECK - NIGHT p1",
    ]);
    expect(caret(), pasted).toEqual([2, 1, 2]);
    step(transactionOf(state, undo));
    const undone = "the paste undone";
    expect(list(), undone).toEqual(["INT. LAMP ROOM - NIGHT p1"]);
    expect(caret(), undone).toEqual([0, 1, 2]);
  });
});
