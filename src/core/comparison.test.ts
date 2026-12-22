import { describe, expect, it } from "vitest";
import { type Change, type ComparedPassage, compareScripts, wordChanges } from "./comparison.ts";
import {
  action,
  cue,
  dialogue,
  featureScript,
  heading,
  paren,
  pick,
  seededRandom,
} from "./fixtures/scripts.ts";
import { displayedText } from "./format.ts";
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

function definite(change: Change) {
  if (change.kind === "ambiguous") throw new Error("Unexpected ambiguous match");
  return change;
}

const kitchen = [heading(KITCHEN), action("Steam rises."), cue("Maya"), dialogue("Go now.")];
const yard = [heading(YARD, { pageBreakBefore: true }), action("Washing.")];
const loft = [heading("INT. LOFT - DAY"), action("Dust.")];
const stair = [heading("INT. STAIR - DAY"), action("She climbs.")];
const car = [heading("INT. CAR - NIGHT"), action("Headlights sweep the road.")];
const pier = [heading("EXT. PIER - DAY"), action("Gulls wheel overhead.")];
const MOTEL = "INT. MOTEL - NIGHT";
const motel = [heading(MOTEL), action("The sign buzzes over the lot.")];
const flickers = motel.with(1, action("The sign flickers over the lot."));
const room = [heading("INT. ROOM 6 - NIGHT"), action("She counts the cash.")];

describe("comparing two scripts", () => {
  it("locates the second of two now identical lines, not the first occurrence of its words", () => {
    const before = [action("Again."), action("Gone.")];
    const after = [action("Again."), action("Again.")];
    expect(compareScripts(before, after)).toMatchObject([{ kind: "changed", to: { start: 1 } }]);
  });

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
          start: 4,
          lines: [{ type: "dialogue", text: "We should go now.", marked: [[10, 12]] }],
          scene: 1,
          heading: KITCHEN,
          page: 1,
        },
        to: {
          start: 4,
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
        from: { start: null, lines: [], scene: 1, heading: KITCHEN, page: 1 },
        to: {
          start: 3,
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
          start: 3,
          lines: [unmarked("action", "A kettle shrieks.")],
          scene: 1,
          heading: KITCHEN,
          page: 1,
        },
        to: { start: null, lines: [], scene: 1, heading: KITCHEN, page: 1 },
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
        from: { start: null, lines: [], scene: 2, heading: YARD, page: 2 },
        to: {
          start: 7,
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
          start: 0,
          lines: [{ type: "action", text: "FADE IN:", marked: [] }],
          scene: 0,
          heading: "",
          page: 1,
        },
        to: {
          start: 0,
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
        from: { start: 0, lines: [unmarked("action", "FADE IN:")], scene: 0, heading: "", page: 1 },
        to: { start: null, lines: [], scene: 0, heading: "", page: 1 },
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
    const [change, ...more] = compareScripts(twice, twice.with(5, action("Supper again."))).map(
      definite,
    );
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
          start: 2,
          lines: [unmarked("sceneHeading", YARD), unmarked("action", "Washing.")],
          scene: 2,
          heading: YARD,
          page: 1,
        },
        to: { start: null, lines: [], scene: 1, heading: KITCHEN, page: 1 },
      },
    ]);
  });

  it("places a scene added after a removed one past it in the other script", () => {
    const [removed, added] = compareScripts(
      [...loft, ...yard, ...kitchen],
      [...loft, ...stair, ...kitchen],
    ).map(definite);
    expect([removed?.kind, removed?.from.scene, removed?.to.scene]).toEqual(["removed", 2, 1]);
    expect([added?.kind, added?.from.scene, added?.to.scene]).toEqual(["added", 2, 2]);
  });

  it("shows a moved scene once, in full at both places, without marking its words", () => {
    const before = [...loft, ...yard, ...stair, ...kitchen];
    const after = [...loft, ...stair, ...kitchen, ...yard];
    const lines = [unmarked("sceneHeading", YARD), unmarked("action", "Washing.")];
    expect(compareScripts(before, after)).toEqual([
      {
        kind: "moved",
        from: { start: 2, lines, heading: YARD, scene: 2, page: 2 },
        to: { start: 8, lines, heading: YARD, scene: 4, page: 2 },
      },
    ]);
  });

  it("calls a moved scene changed when only an empty element differs", () => {
    const before = [...loft, ...yard, ...stair, ...kitchen];
    const after = [...loft, ...stair, ...kitchen, ...yard, action("")];
    expect(compareScripts(before, after).map(({ kind }) => kind)).toEqual(["movedAndChanged"]);
  });

  it("anchors unchanged lines inside a moved rewrite, even beside an inserted line of the same type", () => {
    const revised = kitchen.with(3, dialogue("Stay now.")).toSpliced(1, 0, action("Rain."));
    const changes = compareScripts([...yard, ...kitchen], [...revised, ...yard]);
    expect(changes).toEqual([
      {
        kind: "movedAndChanged",
        from: {
          start: 2,
          scene: 2,
          page: 1,
          heading: KITCHEN,
          lines: [
            unmarked("sceneHeading", KITCHEN),
            unmarked("action", "Steam rises."),
            unmarked("character", "MAYA"),
            { type: "dialogue", text: "Go now.", marked: [[0, 2]] },
          ],
        },
        to: {
          start: 0,
          scene: 1,
          page: 1,
          heading: KITCHEN,
          lines: [
            unmarked("sceneHeading", KITCHEN),
            { type: "action", text: "Rain.", marked: [[0, 5]] },
            unmarked("action", "Steam rises."),
            unmarked("character", "MAYA"),
            { type: "dialogue", text: "Stay now.", marked: [[0, 4]] },
          ],
        },
      },
    ]);
  });

  it("lists two scenes moved past one another in their new order, not the scenes between them", () => {
    const before = [...kitchen, ...loft, ...stair, ...yard];
    const after = [...yard, ...loft, ...stair, ...kitchen];
    expect(
      compareScripts(before, after)
        .map(definite)
        .map(({ kind, from, to }) => [kind, from.scene, from.page, to.scene, to.page]),
    ).toEqual([
      ["moved", 4, 2, 1, 1],
      ["moved", 1, 1, 4, 1],
    ]);
  });

  it("shows every identical candidate instead of guessing which copy was added", () => {
    const repeated = [...yard, ...yard];
    expect(compareScripts(repeated, repeated)).toEqual([]);
    const lines = [unmarked("sceneHeading", YARD), unmarked("action", "Washing.")];
    const first = { start: 0, lines, scene: 1, page: 1, heading: YARD };
    const second = { start: 2, lines, scene: 2, page: 2, heading: YARD };
    expect(compareScripts(yard, repeated)).toEqual([
      { kind: "ambiguous", from: [first], to: [first, second] },
    ]);
  });

  it("pairs an edited copy of a repeated scene where it stands, with its words marked", () => {
    const was = { type: "action", text: "The sign buzzes over the lot.", marked: [[9, 15]] };
    const now = { type: "action", text: "The sign flickers over the lot.", marked: [[9, 17]] };
    const at = (scene: number) => ({ start: scene * 2 - 1, scene, heading: MOTEL, page: 1 });
    const before = [...motel, ...room, ...motel];
    expect(compareScripts(before, [...motel, ...room, ...flickers])).toEqual([
      { kind: "changed", from: { lines: [was], ...at(3) }, to: { lines: [now], ...at(3) } },
    ]);
    expect(compareScripts(before, [...flickers, ...room, ...motel])).toEqual([
      { kind: "changed", from: { lines: [was], ...at(1) }, to: { lines: [now], ...at(1) } },
    ]);
  });

  it("keeps both exact texts when either end copy could be the one rewritten", () => {
    const before = [...motel, ...flickers, ...motel];
    const after = [...flickers, ...motel, ...flickers];
    const all = [{ scene: 1 }, { scene: 2 }, { scene: 3 }];
    for (const [from, to] of [
      [before, after],
      [after, before],
    ] as const) {
      expect(compareScripts(from, to)).toMatchObject([{ kind: "ambiguous", from: all, to: all }]);
    }
  });

  it("uses the single rewrite in the right direction when a scene separates the copies", () => {
    const before = [...motel, ...room, ...flickers, ...motel];
    const after = [...flickers, ...room, ...motel, ...flickers];
    for (const [from, to] of [
      [before, after],
      [after, before],
    ] as const) {
      expect(compareScripts(from, to)).toMatchObject([
        { kind: "changed", from: { scene: 1 }, to: { scene: 1 } },
        { kind: "moved" },
      ]);
    }
  });

  it("doesn't reverse a rewrite just because it would save a move", () => {
    const before = [...motel, ...motel, ...room, ...car, ...flickers, ...pier, ...loft];
    const after = [...room, ...car, ...motel, ...pier, ...loft, ...flickers, ...flickers];
    const old = [{ scene: 1 }, { scene: 2 }, { scene: 5 }];
    const now = [{ scene: 3 }, { scene: 6 }, { scene: 7 }];
    expect(compareScripts(before, after)).toMatchObject([
      { kind: "ambiguous", from: old, to: now },
    ]);
    expect(compareScripts(after, before)).toMatchObject([
      { kind: "ambiguous", from: now, to: old },
    ]);
  });

  it("allows both spare copies to be rewritten when the other copies stay put", () => {
    const before = [...motel, ...motel, ...motel, ...flickers];
    const after = [...motel, ...flickers, ...flickers, ...flickers];
    for (const [from, to] of [
      [before, after],
      [after, before],
    ] as const) {
      expect(compareScripts(from, to)).toMatchObject([
        { kind: "changed", from: { scene: 2 }, to: { scene: 2 } },
        { kind: "changed", from: { scene: 3 }, to: { scene: 3 } },
      ]);
    }
  });

  it("doesn't guess which of two moved copies was rewritten", () => {
    const before = [...motel, ...motel, ...room, ...car, ...pier];
    const after = [...room, ...car, ...pier, ...flickers, ...motel];
    const early = [{ scene: 1 }, { scene: 2 }];
    const late = [{ scene: 4 }, { scene: 5 }];
    expect(compareScripts(before, after)).toMatchObject([
      { kind: "ambiguous", from: early, to: late },
    ]);
    expect(compareScripts(after, before)).toMatchObject([
      { kind: "ambiguous", from: late, to: early },
    ]);
  });

  it("spends a rewrite only once, leaving every possible copy open until order decides", () => {
    const a = [heading("INT. HALL - DAY"), action("Rain hits the window.")];
    const x = [heading("INT. STUDY - DAY"), action("Rain hits the window!")];
    const b = [heading("EXT. FIELD - DAY"), action("A blue sky.")];
    const y = [heading("EXT. LAKE - DAY"), action("Rain hits blue sky.")];
    const before = [...a, ...a, ...room, ...b];
    const after = [...y, ...y, ...room, ...x];
    const all = [{ scene: 1 }, { scene: 2 }, { scene: 4 }];
    for (const [from, to] of [
      [before, after],
      [after, before],
    ] as const) {
      expect(compareScripts(from, to)).toMatchObject([{ kind: "ambiguous", from: all, to: all }]);
    }

    const separated = [...a, ...room, ...a, ...b];
    const revised = [...y, ...room, ...y, ...x];
    for (const [from, to] of [
      [separated, revised],
      [revised, separated],
    ] as const) {
      expect(compareScripts(from, to)).toMatchObject([
        { kind: "changed", from: { scene: 1 }, to: { scene: 1 } },
        { from: { scene: 4 }, to: { scene: 3 } },
        { from: { scene: 3 }, to: { scene: 4 } },
      ]);
    }
  });

  it("pairs an edited copy where that saves a move, even beside an added copy", () => {
    const changes = compareScripts(
      [...motel, ...room, ...motel],
      [...motel, ...motel, ...room, ...flickers],
    );
    expect(changes).toMatchObject([
      { kind: "ambiguous", from: [{ scene: 1 }], to: [{ scene: 1 }, { scene: 2 }] },
      {
        kind: "changed",
        from: { scene: 3, lines: [{ marked: [[9, 15]] }] },
        to: { scene: 4, lines: [{ marked: [[9, 17]] }] },
      },
    ]);
  });

  it("shows a new scene like a repeated one as added when no best order pairs it", () => {
    const drive = [heading("INT. CAR - NIGHT"), action("They drive in silence.")];
    const hospital = drive.with(1, action("They drive to the hospital in silence."));
    const office = [heading("INT. OFFICE - DAY"), action("Maya files the report.")];
    const changes = compareScripts(
      [...drive, ...office, ...drive],
      [...office, ...drive, ...hospital, ...drive],
    ).map(definite);
    expect(changes.map(({ kind }) => kind).toSorted()).toEqual(["added", "moved"]);
    expect(changes.find(({ kind }) => kind === "added")?.to.scene).toBe(3);
  });

  it("settles which copy a change touched when one order keeps the rest in place", () => {
    const places = (from: Element[], to: Element[]) =>
      compareScripts(from, to)
        .map(definite)
        .map(({ kind, from, to }) => [kind, from.scene, to.scene]);
    expect(places([...car, ...pier, ...car], [...car, ...pier])).toEqual([["removed", 3, 2]]);
    const hums = motel.with(1, action("The sign hums over the lot."));
    expect(places([...motel, ...room, ...motel], [...flickers, ...room, ...hums])).toEqual([
      ["changed", 1, 1],
      ["changed", 3, 3],
    ]);
  });

  it("leaves a copy open rather than settle it by copies that are themselves open", () => {
    const changes = compareScripts(
      [...car, ...pier, ...loft],
      [...loft, ...pier, ...car, ...car, ...pier],
    );
    expect(changes).toMatchObject([
      { kind: "ambiguous", from: [{ scene: 2 }], to: [{ scene: 2 }, { scene: 5 }] },
      { kind: "ambiguous", from: [{ scene: 1 }], to: [{ scene: 3 }, { scene: 4 }] },
    ]);
  });

  it("drops a settled copy when copies opened later leave it a choice", () => {
    const changes = compareScripts(
      [...car, ...pier, ...car, ...loft],
      [...loft, ...car, ...car, ...pier, ...pier, ...car],
    );
    expect(changes.map(({ kind }) => kind)).not.toContain("moved");
  });

  it("leaves rewrites among repeated scenes open when they can't all pair with one another", () => {
    const scene = (place: string, text: string) => [heading(`INT. ${place} - DAY`), action(text)];
    const roof = scene("HALL", "Rain hits the roof.");
    const fog = scene("STUDY", "The frosted glass fogs.");
    const attic = scene("ATTIC", "Rain hits the window.");
    const glass = scene("PORCH", "Rain hits frosted glass.");
    const all = [{ scene: 1 }, { scene: 2 }, { scene: 3 }];
    expect(
      compareScripts([...roof, ...fog, ...roof], [...glass, ...attic, ...glass]),
    ).toMatchObject([{ kind: "ambiguous", from: all, to: all }]);
  });

  it("leaves open only which copy of a duplicated scene is new, pairing the repeats around it", () => {
    const SHED = "EXT. SHED - NIGHT";
    const shed = [heading(SHED), action("The door bangs.")];
    const lines = [unmarked("sceneHeading", SHED), unmarked("action", "The door bangs.")];
    const at = (scene: number) => ({
      start: (scene - 1) * 2,
      lines,
      scene,
      heading: SHED,
      page: 1,
    });
    expect(compareScripts([...car, ...shed, ...car], [...car, ...shed, ...shed, ...car])).toEqual([
      { kind: "ambiguous", from: [at(2)], to: [at(2), at(3)] },
    ]);
  });

  it("moves as few repeated scenes as the new order allows", () => {
    const moves = (from: Element[], to: Element[]) =>
      compareScripts(from, to)
        .map(definite)
        .map(({ kind, from, to }) => [kind, from.scene, to.scene]);
    expect(
      moves([...car, ...pier, ...car], [...pier, ...car, ...car]).map(([kind]) => kind),
    ).toEqual(["moved"]);
    expect(moves([...car, ...pier, ...car, ...loft], [...pier, ...car, ...loft, ...car])).toEqual([
      ["moved", 1, 4],
    ]);
  });

  it("keeps equally good rewrites together, even with different headings", () => {
    const old = [heading(YARD), action("The bell rings.")];
    const now = [
      heading("EXT. PIER"),
      action("The bell tolls."),
      heading("INT. CHURCH"),
      action("The bell sounds."),
    ];
    expect(compareScripts(old, now)).toMatchObject([
      { kind: "ambiguous", from: [{ scene: 1 }], to: [{ scene: 1 }, { scene: 2 }] },
    ]);
  });

  it("does not choose between repeated headings on the strength of their position", () => {
    const old = [
      heading(KITCHEN),
      action("Breakfast."),
      ...loft,
      heading(KITCHEN),
      action("Supper."),
    ];
    const now = [heading("EXT. MOOR"), action("Wind."), heading(KITCHEN), action("Tea.")];
    expect(compareScripts(old, now)).toMatchObject([
      { kind: "removed", from: { scene: 2 } },
      { kind: "added", to: { scene: 1 } },
      { kind: "ambiguous", from: [{ scene: 1 }, { scene: 3 }], to: [{ scene: 2 }] },
    ]);
  });

  it("does not join unrelated scenes at a shared cue or a shared heading", () => {
    const old = [
      ...yard,
      heading(KITCHEN),
      action("Pans clatter."),
      cue("MAYA"),
      dialogue("Dinner's ready."),
    ];
    const now = [...yard, ...stair, cue("MAYA"), dialogue("Anyone home?"), ...loft];
    expect(compareScripts(old, now)).toMatchObject([
      { kind: "removed", from: { heading: KITCHEN } },
      { kind: "added", to: { scene: 2 } },
      { kind: "added", to: { scene: 3 } },
    ]);
    expect(compareScripts(kitchen, [heading(KITCHEN), action("Breakfast.")])).toMatchObject([
      { kind: "removed", from: { heading: KITCHEN } },
      { kind: "added", to: { heading: KITCHEN } },
    ]);
  });

  it("marks a line that changes type, or has no counterpart, as wholly changed, pairing lines of the same type", () => {
    const from = [heading(KITCHEN), cue("JONAH"), dialogue("Go now."), action("He waits.")];
    const to = [heading(KITCHEN), cue("JONAH"), paren("(quietly)"), dialogue("Go."), cue("MAYA")];
    expect(compareScripts(from, to)).toEqual<Change[]>([
      {
        kind: "changed",
        from: {
          start: 2,
          lines: [
            { type: "dialogue", text: "Go now.", marked: [[3, 6]] },
            { type: "action", text: "He waits.", marked: [[0, 9]] },
          ],
          scene: 1,
          heading: KITCHEN,
          page: 1,
        },
        to: {
          start: 2,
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
    const nowhere = { start: null, lines: [], scene: 0, heading: "", page: 1 };
    expect(compareScripts(opening, [])).toEqual<Change[]>([
      {
        kind: "removed",
        from: { start: 0, lines: [unmarked("action", "FADE IN:")], scene: 0, heading: "", page: 1 },
        to: nowhere,
      },
      {
        kind: "removed",
        from: {
          start: 1,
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
          start: 5,
          lines: [unmarked("sceneHeading", YARD), unmarked("action", "Wind in the sheets.")],
          scene: 2,
          heading: YARD,
          page: 2,
        },
        to: nowhere,
      },
    ]);
    const added = compareScripts([], opening).map(definite);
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
    const added = compareScripts(opening, more).map(definite);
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
    const changes = compareScripts(opening.slice(0, 5), longer).map(definite);
    expect(changes.map(({ kind, from, to }) => [kind, from.lines.length, to.scene])).toEqual([
      ["changed", 1, 1],
      ["added", 0, 2],
      ["added", 0, 3],
    ]);
  });

  it("recognises a rewritten heading by the action, even when another scene follows", () => {
    const rewritten = [
      ...opening.slice(0, 5),
      heading("ext. field - day"),
      action("Wind in the barley."),
    ];
    const [rewrite, ...none] = compareScripts(opening, rewritten).map(definite);
    expect([rewrite?.kind, rewrite?.from.heading, rewrite?.to.heading, none]).toEqual([
      "changed",
      YARD,
      "EXT. FIELD - DAY",
      [],
    ]);
    const split = [...rewritten, heading("ext. lane - day"), action("Mud.")];
    const changes = compareScripts(opening, split).map(definite);
    expect(changes.map(({ kind, from, to }) => [kind, from.scene, to.scene])).toEqual([
      ["changed", 2, 2],
      ["added", 2, 3],
    ]);
  });

  it("accounts for every element of both scripts once, through random edits around repeated scenes", () => {
    const next = seededRandom(229);
    let fresh = 0;
    const words = "rain dust bell lamp rope tide salt glass wire smoke".split(" ");
    const headings = [KITCHEN, YARD, "INT. CAR - NIGHT", "EXT. PIER - DAY", "INT. MOTEL - NIGHT"];
    const line = () =>
      `${pick(next, words)} ${pick(next, words)} ${pick(next, words)} q${fresh++}.`;
    const beat = (): Element[] =>
      next() < 0.6 ? [action(line())] : [cue(`MAYA Q${fresh++}`), dialogue(line())];
    const scene = (): Element[] => [
      heading(pick(next, headings)),
      ...Array.from({ length: Math.floor(next() * 4) }, beat).flat(),
    ];
    const anywhere = (length: number) => Math.floor(next() * (length + 1));
    const revisions: ((scenes: Element[][]) => Element[][])[] = [
      (scenes) => scenes.toSpliced(anywhere(scenes.length), 0, pick(next, scenes) ?? scene()),
      (scenes) => scenes.toSpliced(anywhere(scenes.length - 1), 1),
      (scenes) => {
        const from = anywhere(scenes.length - 1);
        const moved = scenes.toSpliced(from, 1);
        return moved.toSpliced(anywhere(moved.length), 0, ...scenes.slice(from, from + 1));
      },
      (scenes) => scenes.toSpliced(anywhere(scenes.length), 0, scene()),
      (scenes) => {
        const at = anywhere(scenes.length - 1);
        const old = scenes[at];
        if (!old || old.length < 2) return scenes;
        const element = 1 + Math.floor(next() * (old.length - 1));
        const { type, text } = old[element] as Element;
        const tokens = text.split(" ");
        const word = Math.floor(next() * (tokens.length - 1));
        const edited = tokens.with(word, next() < 0.5 ? pick(next, words) : `w${fresh++}`);
        return scenes.with(at, old.with(element, { type, text: edited.join(" ") }));
      },
      (scenes) => {
        const at = anywhere(scenes.length - 1);
        const old = scenes[at];
        if (!old) return scenes;
        return scenes.with(at, old.toSpliced(1 + anywhere(old.length - 1), 0, ...beat()));
      },
      (scenes) => {
        const at = anywhere(scenes.length - 1);
        const old = scenes[at];
        if (!old || old.length < 2) return scenes;
        return scenes.with(at, old.toSpliced(1 + Math.floor(next() * (old.length - 1)), 1));
      },
      (scenes) => {
        const at = anywhere(scenes.length - 1);
        const old = scenes[at];
        if (!old) return scenes;
        return scenes.with(at, old.with(0, heading(pick(next, headings))));
      },
    ];
    for (let round = 0; round < 250; round++) {
      const preamble = next() < 0.3 ? [action(line())] : [];
      const originals = Array.from({ length: 1 + Math.floor(next() * 6) }, scene);
      let scenes = originals;
      for (let copies = Math.floor(next() * 4); copies > 0; copies--) {
        scenes = revisions[0]?.(scenes) ?? scenes;
      }
      let revised = scenes;
      for (let edits = 1 + Math.floor(next() * 4); edits > 0; edits--) {
        revised = pick(next, revisions)(revised);
      }
      const from = [...preamble, ...scenes.flat()];
      const to = [...(next() < 0.8 ? preamble : []), ...revised.flat()];
      expect(compareScripts(from, from), `round ${round}`).toEqual([]);
      expectEveryElementOnce(from, to, compareScripts(from, to), `round ${round}`);
      expectEveryElementOnce(to, from, compareScripts(to, from), `round ${round} reversed`);
    }
  });

  it("finds a few edits in a feature-length script without pairing unrelated scenes", () => {
    const script = featureScript(150);
    const lateScene = script.findLastIndex((element) => element.type === "sceneHeading");
    const edited = script
      .with(lateScene + 1, action("A new beat."))
      .toSpliced(3, 0, action("An early beat."));
    const changes = compareScripts(script, edited).map(definite);
    expect(changes.map(({ kind, to }) => [kind, to.scene, to.lines.length])).toEqual([
      ["added", 1, 1],
      ["changed", 150, 1],
    ]);
    expect(changes[1]?.to.page).toBeGreaterThan(100);
  });
});

function expectEveryElementOnce(
  from: readonly Element[],
  to: readonly Element[],
  changes: readonly Change[],
  round: string,
): void {
  const seen = [from.map(() => 0), to.map(() => 0)] as const;
  for (const change of changes) {
    const [was, now] =
      change.kind === "ambiguous" ? [change.from, change.to] : [[change.from], [change.to]];
    for (const [side, passages] of [was, now].entries()) {
      const counts = seen[side] as number[];
      for (const passage of passages) {
        for (const at of placeOf(side ? to : from, passage, round)) {
          counts[at] = (counts[at] ?? 0) + 1;
        }
      }
    }
  }
  expect(
    seen.flat().filter((count) => count > 1),
    round,
  ).toEqual([]);
  const untouched = (script: readonly Element[], counts: readonly number[]) =>
    script
      .filter((_, at) => !counts[at])
      .map(({ type, text }) => `${type}: ${displayedText(type, text)}`);
  expect(untouched(to, seen[1]), round).toEqual(untouched(from, seen[0]));
}

function placeOf(script: readonly Element[], passage: ComparedPassage, round: string): number[] {
  const { scene, lines } = passage;
  if (!lines.length) return [];
  const headings = script.flatMap(({ type }, at) => (type === "sceneHeading" ? [at] : []));
  const start = scene ? (headings[scene - 1] as number) : 0;
  const end = headings[scene] ?? script.length;
  const places: number[] = [];
  for (let at = start; at + lines.length <= end; at++) {
    const here = lines.every(({ type, text }, k) => {
      const element = script[at + k];
      return element?.type === type && displayedText(type, element.text) === text;
    });
    if (here) places.push(at);
  }
  expect(places, round).toEqual([passage.start]);
  return lines.map((_, k) => (places[0] as number) + k);
}
