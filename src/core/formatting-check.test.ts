import { describe, expect, it } from "vitest";
import { action, cue, dialogue, el, heading, paren } from "./fixtures/scripts.ts";
import {
  checkFormatting,
  type Finding,
  type Writing,
  whileEntering,
  whileWriting,
} from "./formatting-check.ts";
import type { Element } from "./model.ts";

const labels = (list: readonly Finding[]) => list.map(({ kind, index }) => `${kind}:${index}`);
const findings = (...elements: Element[]) => labels(checkFormatting(elements));
const shown = (writing: Writing, ...elements: Element[]) =>
  labels(whileWriting(checkFormatting(elements), writing));

describe("formatting check", () => {
  it("looks through parentheticals and empty dialogue for spoken text, but not past the next cue or action", () => {
    expect(
      findings(
        cue("AVA"),
        paren("(under her breath)"),
        dialogue(" "),
        cue("BEN"),
        paren("(louder)"),
        dialogue("I heard that."),
        paren("(to the room)"),
        dialogue("We should go."),
        cue("DEV"),
        action("Dev puts down the phone."),
        dialogue("Wait."),
        cue("KIT"),
      ),
    ).toEqual([
      "cueWithoutDialogue:0",
      "emptyElement:2",
      "cueWithoutDialogue:8",
      "speechWithoutCue:10",
      "cueWithoutDialogue:11",
    ]);
  });

  it("flags each orphaned speech element; a blank cue cannot make a speaker", () => {
    expect(
      findings(paren("(into the phone)"), dialogue("Hello?"), cue(""), dialogue("Are you there?")),
    ).toEqual(["speechWithoutCue:0", "speechWithoutCue:1", "emptyElement:2", "speechWithoutCue:3"]);
  });

  it("accepts a second dialogue beside the first and a speech with a forced page break", () => {
    expect(
      findings(
        cue("AVA"),
        dialogue("Now!"),
        el("character", "BEN", { dual: true }),
        dialogue("Not yet."),
        cue("DEV"),
        el("dialogue", "Quiet.", { pageBreakBefore: true }),
      ),
    ).toEqual([]);
  });

  it.each(["int.", "Ext.", "INT./EXT.", "EXT./INT.", "INT./ EXT.", "ext./ int.", "I/E.", "est."])(
    "accepts the heading prefix %s",
    (prefix) => {
      expect(findings(heading(`${prefix} HALL - DAY`), action("A door opens."))).toEqual([]);
    },
  );

  it.each([
    "HALL - DAY",
    "INT HALL - DAY",
    "INT/EXT. HALL - DAY",
    "INT./EXT HALL - DAY",
    "EXT./INT.HALL - DAY",
    "INTERNATIONAL - DAY",
  ])("flags a heading with the wrong prefix: %s", (text) => {
    expect(findings(heading(text), action("A door opens."))).toEqual(["headingPrefix:0"]);
  });

  it("flags blank elements including automatic parentheses, but not a new blank draft", () => {
    expect(findings(action(""))).toEqual([]);
    expect(
      findings(
        cue("AVA"),
        paren("(  )"),
        dialogue("Come in."),
        action(" \t\n"),
        action("(The door opens.)"),
      ),
    ).toEqual(["emptyElement:1", "emptyElement:3"]);
  });

  it("does not flag the empty element being written, but flags one elsewhere", () => {
    const draft = [cue("AVA"), dialogue("Come in."), action(""), action("She waits."), action("")];
    expect(shown({ element: 4, sceneHeading: -1 }, ...draft)).toEqual(["emptyElement:2"]);
  });

  it("does not flag automatic parentheses just typed, which are being written", () => {
    expect(
      shown({ element: 1, sceneHeading: -1 }, cue("AVA"), paren("()"), dialogue("Come in.")),
    ).toEqual([]);
  });

  it("does not flag the scene being written for having nothing under its heading", () => {
    const draft = [
      heading("INT. HALL - DAY"),
      heading("EXT. YARD - DAY"),
      action(""),
      heading("CELLAR"),
    ];
    expect(shown({ element: 2, sceneHeading: 1 }, ...draft)).toEqual([
      "emptyScene:0",
      "headingPrefix:3",
      "emptyScene:3",
    ]);
    expect(shown({ element: -1, sceneHeading: 3 }, ...draft)).toEqual([
      "emptyScene:0",
      "emptyScene:1",
      "emptyElement:2",
      "headingPrefix:3",
    ]);
  });

  it("flags scenes with no content before the next heading or the end", () => {
    expect(
      findings(
        heading("EXT. YARD - DAY"),
        action(""),
        heading("INT. HALL - DAY"),
        el("shot", "WIDE ON THE HALL"),
        heading("INT. CELLAR - DAY"),
      ),
    ).toEqual(["emptyScene:0", "emptyElement:1", "emptyScene:4"]);
  });

  it.each<[string, string]>([
    ["JHON", "JOHN"],
    ["JOHNN", "JOHN"],
    ["JOHN", "JOHNN"],
    ["JAHN", "JOHN"],
  ])("flags a one-off typo in a repeated name: %s beside %s", (typo, name) => {
    expect(
      checkFormatting([
        cue(`${name.toLowerCase()} (V.O.)`),
        dialogue("First."),
        cue(`${name} (CONT’D)`),
        dialogue("Second."),
        cue(`${typo} (O.S.)`),
        dialogue("Third."),
      ]),
    ).toEqual([{ kind: "nearDuplicateName", index: 4, name: typo, suggested: name }]);
  });

  it("gives a cue's findings in one order: no dialogue, then a likely typo", () => {
    expect(
      findings(cue("JOHN"), dialogue("First."), cue("JOHN"), dialogue("Second."), cue("JHON")),
    ).toEqual(["cueWithoutDialogue:4", "nearDuplicateName:4"]);
  });

  it("does not guess between established names, numbered roles, or equally plausible matches", () => {
    const names = [
      "MARA",
      "MARA",
      "MAYA",
      "MAYA",
      "MARIA",
      "MARIA",
      "GUARD 1",
      "GUARD 1",
      "GUARD 2",
      "MARA (O.S.)",
      "MALA",
    ];
    expect(findings(...names.flatMap((name) => [cue(name), dialogue("Here.")]))).toEqual([]);
  });

  it.each<[string, string]>([
    ["BOB", "ROB"],
    ["DANA", "DAN"],
    ["MARY JANE", "MARY-JANE"],
    ["ONEIL", "O'NEIL"],
  ])(
    "asks nothing of %s beside %s: a short name, or one apart only by punctuation",
    (once, name) => {
      expect(
        findings(
          cue(name),
          dialogue("One."),
          cue(name),
          dialogue("Two."),
          cue(once),
          dialogue("Three."),
        ),
      ).toEqual([]);
    },
  );

  it("counts a name as one however its accent is stored", () => {
    expect(
      checkFormatting([
        cue("JOS\u00c9"),
        dialogue("One."),
        cue("JOSE\u0301"),
        dialogue("Two."),
        cue("JOSE"),
        dialogue("Three."),
      ]),
    ).toEqual([{ kind: "nearDuplicateName", index: 4, name: "JOSE", suggested: "JOS\u00c9" }]);
  });
});

describe("while a cue or heading is entered", () => {
  const all = checkFormatting([
    heading("INT. LAMP ROOM - NIGHT"),
    cue("MARAS"),
    dialogue("Go."),
    cue("MARAS"),
    dialogue("Now."),
    cue("MARA"),
    cue(""),
    heading("CLIFF"),
  ]);

  it("holds back a cue's missing dialogue anywhere in its speech, and its near-duplicate name only while in the cue", () => {
    expect(labels(all)).toEqual([
      "cueWithoutDialogue:5",
      "nearDuplicateName:5",
      "emptyElement:6",
      "headingPrefix:7",
      "emptyScene:7",
    ]);
    expect(labels(whileEntering(all, { element: 5, caretInIt: true }))).toEqual([
      "emptyElement:6",
      "headingPrefix:7",
      "emptyScene:7",
    ]);
    expect(labels(whileEntering(all, { element: 5, caretInIt: false }))).toEqual([
      "nearDuplicateName:5",
      "emptyElement:6",
      "headingPrefix:7",
      "emptyScene:7",
    ]);
  });

  it("holds back a heading's prefix but not its empty scene, and nothing at a blank cue or with nothing entered", () => {
    expect(labels(whileEntering(all, { element: 7, caretInIt: true }))).toEqual([
      "cueWithoutDialogue:5",
      "nearDuplicateName:5",
      "emptyElement:6",
      "emptyScene:7",
    ]);
    expect(labels(whileEntering(all, { element: 6, caretInIt: true }))).toEqual(labels(all));
    expect(labels(whileEntering(all, null))).toEqual(labels(all));
  });
});
