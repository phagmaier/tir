import { describe, expect, it } from "vitest";
import { type Change, compareScripts, wordChanges } from "./comparison.ts";
import { action, cue, dialogue, featureScript, heading, paren } from "./fixtures/scripts.ts";
import type { Element } from "./model.ts";

const KITCHEN = "INT. KITCHEN - DAY";
const YARD = "EXT. YARD - DAY";

const opening: Element[] = [
  action("FADE IN:"),
  heading("int. kitchen - day"),
  action("Steam rises."),
  cue("Jonah"),
  dialogue("We should go now."),
  heading("ext. yard - day", { pageBreakBefore: true }),
  action("Wind in the sheets."),
];

const unmarked = (type: Element["type"], text: string) => ({ type, text, marked: [] });

describe("comparing two scripts", () => {
  it("finds nothing to show between the same words and elements, whatever their case, spacing, emphasis, breaks or composition", () => {
    const retyped: Element[] = [
      action("FADE IN:", { bold: [[0, 4]] }),
      heading("INT. KITCHEN - DAY"),
      action(" Steam\n rises.  ", { centred: true }),
      cue("JONAH"),
      dialogue("We should go now."),
      heading("EXT. YARD - DAY"),
      action("Wind in the sheets."),
    ];
    expect(compareScripts(opening, retyped)).toEqual([]);
    expect(compareScripts([action("Caf\u00e9.")], [action("Cafe\u0301.")])).toEqual([]);
    expect(compareScripts([], [])).toEqual([]);
  });

  it("shows an edited speech once, with the changed words marked on each side and its scene and page in both", () => {
    const edited = opening.with(4, dialogue("We should leave now."));
    expect(compareScripts(opening, edited)).toEqual<Change[]>([
      {
        kind: "changed",
        from: {
          lines: [{ type: "dialogue", text: "We should go now.", marked: [[10, 12]] }],
          scene: 1,
          heading: KITCHEN,
          page: 1,
        },
        to: {
          lines: [{ type: "dialogue", text: "We should leave now.", marked: [[10, 15]] }],
          scene: 1,
          heading: KITCHEN,
          page: 1,
        },
      },
    ]);
  });

  it("joins neighbouring changed words across the space between them, but not across an unchanged word", () => {
    expect(wordChanges("We go home today.", "We run away today.")).toEqual({
      from: [[3, 10]],
      to: [[3, 11]],
    });
    expect(wordChanges("One two three four.", "Uno two tres four.")).toEqual({
      from: [
        [0, 3],
        [8, 13],
      ],
      to: [
        [0, 3],
        [8, 12],
      ],
    });
    expect(wordChanges("Stop.", "Stop!")).toEqual({ from: [[4, 5]], to: [[4, 5]] });
  });

  it("shows an added element with where it goes in the other script, and a removed one likewise", () => {
    const added = opening.toSpliced(3, 0, action("A kettle shrieks."));
    expect(compareScripts(opening, added)).toEqual<Change[]>([
      {
        kind: "added",
        from: { lines: [], scene: 1, heading: KITCHEN, page: 1 },
        to: {
          lines: [unmarked("action", "A kettle shrieks.")],
          scene: 1,
          heading: KITCHEN,
          page: 1,
        },
      },
    ]);
    expect(compareScripts(added, opening)).toEqual<Change[]>([
      {
        kind: "removed",
        from: {
          lines: [unmarked("action", "A kettle shrieks.")],
          scene: 1,
          heading: KITCHEN,
          page: 1,
        },
        to: { lines: [], scene: 1, heading: KITCHEN, page: 1 },
      },
    ]);
  });

  it("shows an added scene from its heading, numbered and paged where it now stands", () => {
    const withAStair = [
      ...opening,
      heading("int. stair - night", { pageBreakBefore: true }),
      action("Steps."),
    ];
    expect(compareScripts(opening, withAStair)).toEqual<Change[]>([
      {
        kind: "added",
        from: { lines: [], scene: 2, heading: YARD, page: 2 },
        to: {
          lines: [unmarked("sceneHeading", "INT. STAIR - NIGHT"), unmarked("action", "Steps.")],
          scene: 3,
          heading: "INT. STAIR - NIGHT",
          page: 3,
        },
      },
    ]);
  });

  it("compares text before the first heading as its own passage", () => {
    const changed = opening.with(0, action("FADE IN ON:"));
    expect(compareScripts(opening, changed)).toEqual<Change[]>([
      {
        kind: "changed",
        from: {
          lines: [{ type: "action", text: "FADE IN:", marked: [] }],
          scene: 0,
          heading: "",
          page: 1,
        },
        to: {
          lines: [{ type: "action", text: "FADE IN ON:", marked: [[8, 10]] }],
          scene: 0,
          heading: "",
          page: 1,
        },
      },
    ]);
    const without = opening.slice(1);
    expect(compareScripts(opening, without)).toEqual<Change[]>([
      {
        kind: "removed",
        from: { lines: [unmarked("action", "FADE IN:")], scene: 0, heading: "", page: 1 },
        to: { lines: [], scene: 0, heading: "", page: 1 },
      },
    ]);
  });

  it("puts an edit in the second of two scenes with the same heading in that scene", () => {
    const twice = [
      heading(KITCHEN),
      action("Breakfast."),
      heading(YARD),
      action("Washing."),
      heading(KITCHEN),
      action("Supper."),
    ];
    const [change, ...more] = compareScripts(twice, twice.with(5, action("Supper again.")));
    expect(more).toEqual([]);
    expect([change?.from.scene, change?.to.scene, change?.to.lines]).toEqual([
      3,
      3,
      [{ type: "action", text: "Supper again.", marked: [[7, 12]] }],
    ]);
  });

  it("shows a scene removed between scenes with the same heading from its heading, not from its end", () => {
    const three = [
      heading(KITCHEN),
      action("Breakfast."),
      heading(YARD),
      action("Washing."),
      heading(YARD),
      action("Drying."),
    ];
    expect(compareScripts(three, three.toSpliced(2, 2))).toEqual<Change[]>([
      {
        kind: "removed",
        from: {
          lines: [unmarked("sceneHeading", YARD), unmarked("action", "Washing.")],
          scene: 2,
          heading: YARD,
          page: 1,
        },
        to: { lines: [], scene: 1, heading: KITCHEN, page: 1 },
      },
    ]);
    const repeated = [heading(YARD), action("Washing."), heading(YARD), action("Washing.")];
    const [added] = compareScripts(repeated.slice(0, 2), repeated);
    expect(added?.to.lines.map(({ type }) => type)).toEqual(["sceneHeading", "action"]);
  });

  it("marks a line that changes type, or has no counterpart, as wholly changed, pairing lines of the same type", () => {
    const from = [heading(KITCHEN), cue("JONAH"), dialogue("Go now."), action("He waits.")];
    const to = [heading(KITCHEN), cue("JONAH"), paren("(quietly)"), dialogue("Go."), cue("MAYA")];
    expect(compareScripts(from, to)).toEqual<Change[]>([
      {
        kind: "changed",
        from: {
          lines: [
            { type: "dialogue", text: "Go now.", marked: [[3, 6]] },
            { type: "action", text: "He waits.", marked: [[0, 9]] },
          ],
          scene: 1,
          heading: KITCHEN,
          page: 1,
        },
        to: {
          lines: [
            { type: "parenthetical", text: "(quietly)", marked: [[0, 9]] },
            { type: "dialogue", text: "Go.", marked: [] },
            { type: "character", text: "MAYA", marked: [[0, 4]] },
          ],
          scene: 1,
          heading: KITCHEN,
          page: 1,
        },
      },
    ]);
  });

  it("shows an emptied draft as one removal for the text before the first scene and one for each scene, and the reverse likewise", () => {
    const nowhere = { lines: [], scene: 0, heading: "", page: 1 };
    expect(compareScripts(opening, [])).toEqual<Change[]>([
      {
        kind: "removed",
        from: { lines: [unmarked("action", "FADE IN:")], scene: 0, heading: "", page: 1 },
        to: nowhere,
      },
      {
        kind: "removed",
        from: {
          lines: [
            unmarked("sceneHeading", KITCHEN),
            unmarked("action", "Steam rises."),
            unmarked("character", "JONAH"),
            unmarked("dialogue", "We should go now."),
          ],
          scene: 1,
          heading: KITCHEN,
          page: 1,
        },
        to: nowhere,
      },
      {
        kind: "removed",
        from: {
          lines: [unmarked("sceneHeading", YARD), unmarked("action", "Wind in the sheets.")],
          scene: 2,
          heading: YARD,
          page: 2,
        },
        to: nowhere,
      },
    ]);
    const added = compareScripts([], opening);
    expect(added.map(({ kind, from, to }) => [kind, from, to.scene, to.lines.length])).toEqual([
      ["added", nowhere, 0, 1],
      ["added", nowhere, 1, 4],
      ["added", nowhere, 2, 2],
    ]);
  });

  it("splits a run of added text at each heading, so each scene added shows on its own", () => {
    const more = [
      ...opening.slice(0, 5),
      action("Rain."),
      heading("int. stair - night"),
      action("Steps."),
      heading("int. loft - night"),
      ...opening.slice(5),
    ];
    const added = compareScripts(opening, more);
    expect(added.map(({ kind, to }) => [kind, to.scene, to.lines.map(({ text }) => text)])).toEqual(
      [
        ["added", 1, ["Rain."]],
        ["added", 2, ["INT. STAIR - NIGHT", "Steps."]],
        ["added", 3, ["INT. LOFT - NIGHT"]],
      ],
    );
  });

  it("keeps an edit at the end of a scene apart from the scenes added after it", () => {
    const longer = [
      ...opening.slice(0, 4),
      dialogue("We should leave now."),
      heading("int. stair - night"),
      action("Steps."),
      ...opening.slice(5),
    ];
    const changes = compareScripts(opening.slice(0, 5), longer);
    expect(changes.map(({ kind, from, to }) => [kind, from.lines.length, to.scene])).toEqual([
      ["changed", 1, 1],
      ["added", 0, 2],
      ["added", 0, 3],
    ]);
  });

  it("pairs rewritten scenes in order only when as many replace as were there, else shows each as removed and added", () => {
    const rewritten = [
      ...opening.slice(0, 5),
      heading("ext. field - day"),
      action("Wind in the barley."),
    ];
    const [rewrite, ...none] = compareScripts(opening, rewritten);
    expect([rewrite?.kind, rewrite?.from.heading, rewrite?.to.heading, none]).toEqual([
      "changed",
      YARD,
      "EXT. FIELD - DAY",
      [],
    ]);
    const split = [...rewritten, heading("ext. lane - day"), action("Mud.")];
    const changes = compareScripts(opening, split);
    expect(changes.map(({ kind, from, to }) => [kind, from.scene, to.scene])).toEqual([
      ["removed", 2, 1],
      ["added", 2, 2],
      ["added", 2, 3],
    ]);
  });

  it("finds a few edits in a feature-length script without pairing unrelated scenes", () => {
    const script = featureScript(150);
    const lateScene = script.findLastIndex((element) => element.type === "sceneHeading");
    const edited = script
      .with(lateScene + 1, action("A new beat."))
      .toSpliced(3, 0, action("An early beat."));
    const changes = compareScripts(script, edited);
    expect(changes.map(({ kind, to }) => [kind, to.scene, to.lines.length])).toEqual([
      ["added", 1, 1],
      ["changed", 150, 1],
    ]);
    expect(changes[1]?.to.page).toBeGreaterThan(100);
  });
});
