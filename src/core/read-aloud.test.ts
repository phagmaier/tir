import { describe, expect, it } from "vitest";
import { readDraft, writeDraft } from "./draft-file.ts";
import { action, cue, dialogue, heading, paren, transition } from "./fixtures/scripts.ts";
import { CONTINUED, MORE } from "./format.ts";
import { type Element, newTitlePage } from "./model.ts";
import { paginate } from "./paginate.ts";
import { nextUtterance } from "./read-aloud.ts";

function spoken(elements: readonly Element[], from = 0): string[] {
  const said: string[] = [];
  let next = nextUtterance(elements, from);
  while (next) {
    said.push(next.text);
    next = nextUtterance(elements, next.element + 1);
  }
  return said;
}

const printed = (elements: readonly Element[], linesPerPage: number): string[][] =>
  paginate(elements, { linesPerPage }).map((page) => page.lines.map((line) => line.text));

describe("reading a script aloud", () => {
  it("reads the preamble, then each element in order as typed, not in printed capitals", () => {
    const script = [
      action("Rain on the glass."),
      heading("int. harbour office - night"),
      action("The bell rings."),
      cue("Mara"),
      dialogue("The tide is wrong tonight."),
      transition("cut to:"),
    ];
    expect(spoken(script)).toEqual([
      "Rain on the glass.",
      "int. harbour office - night",
      "The bell rings.",
      "Mara",
      "The tide is wrong tonight.",
      "cut to:",
    ]);
  });

  it("reads a dual pair's first speech, then its second", () => {
    const script = [
      cue("MARA"),
      dialogue("Left first."),
      cue("TEO", { dual: true }),
      paren("(quietly)"),
      dialogue("Then right."),
      action("They stop."),
    ];
    const rows = paginate(script)[0]?.lines.map((line) => line.text);
    expect(rows?.slice(0, 2)).toEqual(["MARA", "TEO"]);
    expect(spoken(script)).toEqual([
      "MARA",
      "Left first.",
      "TEO",
      "(quietly)",
      "Then right.",
      "They stop.",
    ]);
  });

  it("reads a speech split across pages once, without (MORE) or the repeated cue", () => {
    const words =
      "Go home. I waited all night by the harbour wall. You never came, and the lamp went out at dawn.";
    const script = [action("Rain."), cue("MAYA"), dialogue(words)];
    expect(printed(script, 5).flat()).toEqual(expect.arrayContaining([MORE, `MAYA ${CONTINUED}`]));
    expect(spoken(script)).toEqual(["Rain.", "MAYA", words]);
  });

  it("reads a (CONT’D) the writer typed", () => {
    const script = [cue("MAYA"), dialogue("Wait."), action("She turns."), cue("MAYA (CONT’D)")];
    expect(spoken(script).at(-1)).toBe("MAYA (CONT’D)");
  });

  it("reads straight on across a forced break, saying nothing for it", () => {
    const script = [
      action("One."),
      heading("INT. LAMP ROOM - NIGHT", { pageBreakBefore: true }),
      action("Two."),
    ];
    expect(printed(script, 54)).toHaveLength(2);
    expect(spoken(script)).toEqual(["One.", "INT. LAMP ROOM - NIGHT", "Two."]);
  });

  it("reads an annotated passage without its note", () => {
    const read = readDraft(
      writeDraft({
        titlePage: newTitlePage(),
        elements: [action("Rain hammers the window."), cue("MARA"), dialogue("Louder.")],
        annotations: {
          list: [
            { id: "n1", kind: "note", text: "Quartz private" },
            { id: "b1", kind: "bookmark" },
          ],
          anchors: [[[5, 24, "n1"]], [[0, 4, "b1"]], []],
        },
      }),
    );
    if (!read.ok) throw new Error(read.error);
    expect(read.script.annotations?.list).toHaveLength(2);
    expect(spoken(read.script.elements)).toEqual(["Rain hammers the window.", "MARA", "Louder."]);
  });

  it("starts from a given element mid-script and skips elements with nothing to say", () => {
    const script = [
      heading("INT. PIER - DAY"),
      action("Gulls."),
      action(""),
      paren("("),
      action("  —  "),
      cue("TEO"),
      dialogue("Here."),
    ];
    expect(spoken(script, 1)).toEqual(["Gulls.", "TEO", "Here."]);
    expect(nextUtterance(script, 2)).toEqual({ element: 5, text: "TEO" });
    expect(nextUtterance(script, script.length)).toBeUndefined();
  });

  it("goes on from within an element, past a part with nothing to say", () => {
    const script = [action("Gulls.Waves."), action("Gulls. —"), cue("TEO")];
    expect(nextUtterance(script, 0, 6)).toEqual({ element: 0, text: "Waves." });
    expect(nextUtterance(script, 1, 6)).toEqual({ element: 2, text: "TEO" });
  });
});
