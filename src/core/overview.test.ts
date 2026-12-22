import { describe, expect, it } from "vitest";
import {
  action,
  cue,
  dialogue,
  general,
  heading,
  paren,
  shot,
  transition,
} from "./fixtures/scripts.ts";
import type { Element } from "./model.ts";
import { type SceneLengths, sceneLengths, scriptTotals, wordCount } from "./overview.ts";
import { paginate } from "./paginate.ts";
import { ScriptMap } from "./script-map.ts";

const totalsOf = (elements: readonly Element[]) =>
  scriptTotals(new ScriptMap(elements, paginate(elements)));

describe("script totals", () => {
  it("counts headings and cues in the script's words but only Dialogue and Action in theirs", () => {
    expect(
      totalsOf([heading("INT. ROOM"), action("A door opens."), cue("ADA"), dialogue("Come in.")]),
    ).toEqual({ pages: 1, scenes: 1, words: 8, dialogue: 2, action: 3 });
  });

  it("counts every other element in the script's words alone, before the first scene too", () => {
    expect(
      totalsOf([
        transition("FADE IN:"),
        action("Rain."),
        heading("EXT. PIER"),
        shot("CLOSE ON THE LAMP"),
        cue("SIGNAL (V.O.)"),
        paren("(on signal)"),
        dialogue("That was the signal."),
        general("A sign."),
      ]),
    ).toEqual({ pages: 1, scenes: 1, words: 19, dialogue: 4, action: 1 });
  });

  it("finds a new draft's one empty scene, and nothing said or done after a cue alone", () => {
    expect(totalsOf([heading("")])).toEqual({
      pages: 1,
      scenes: 1,
      words: 0,
      dialogue: 0,
      action: 0,
    });
    expect(totalsOf([cue("ADA")])).toEqual({
      pages: 1,
      scenes: 0,
      words: 1,
      dialogue: 0,
      action: 0,
    });
  });

  it("counts a speech once across pages, without its printed (MORE) and (CONT’D)", () => {
    const elements = [
      ...Array.from({ length: 24 }, () => action("Rain.")),
      cue("ADA"),
      dialogue("We should go now. ".repeat(60).trim()),
    ];
    const pages = paginate(elements);
    const kinds = new Set(pages.flatMap(({ lines }) => lines.map(({ kind }) => kind)));
    expect(kinds).toEqual(new Set(["element", "more", "continued"]));
    expect(scriptTotals(new ScriptMap(elements, pages))).toEqual({
      pages: pages.length,
      scenes: 0,
      words: 265,
      dialogue: 240,
      action: 24,
    });
  });
});

const lengthsOf = (elements: readonly Element[]) =>
  sceneLengths(new ScriptMap(elements, paginate(elements)));
const linesIn = ({ scenes }: SceneLengths) => scenes.map(({ lines }) => lines);

describe("scene lengths", () => {
  it("counts the printed lines of scenes that start on one page, with their average and the longest", () => {
    const lengths = lengthsOf([
      heading("int. room"),
      action("A door opens."),
      cue("ADA"),
      dialogue("Come in."),
      heading("EXT. PIER - DUSK"),
      action("Rain."),
    ]);
    const room = { number: 1, heading: "INT. ROOM", page: 1, lines: 4 };
    const pier = { number: 2, heading: "EXT. PIER - DUSK", page: 1, lines: 2 };
    expect(lengths).toEqual({ scenes: [room, pier], average: 3, longest: [room] });
  });

  it("names every scene that ties for the longest, in script order", () => {
    const { average, longest } = lengthsOf([
      heading("INT. A"),
      action("One.\nTwo."),
      heading("INT. B"),
      heading("INT. C"),
      action("One.\nTwo."),
      heading("INT. D"),
    ]);
    expect(longest.map(({ number }) => number)).toEqual([1, 3]);
    expect(average).toBe(2);
  });

  it("counts each line of a wrapped heading, and one for a heading alone", () => {
    const wrapped =
      "INT. THE OLD HARBOUR MASTER’S OFFICE ABOVE THE FERRY TERMINAL - LATER THAT NIGHT";
    expect(linesIn(lengthsOf([heading(wrapped), heading("EXT. PIER")]))).toEqual([2, 1]);
  });

  it("counts a speech across pages without its printed (MORE) and (CONT’D)", () => {
    const elements = [
      heading("INT. ROOM"),
      ...Array.from({ length: 22 }, () => action("Rain.")),
      cue("ADA"),
      dialogue(Array(30).fill("We go.").join("\n")),
    ];
    const pages = paginate(elements);
    expect(pages[1]?.lines[0]?.kind).toBe("continued");
    expect(linesIn(sceneLengths(new ScriptMap(elements, pages)))).toEqual([1 + 22 + 1 + 30]);
  });

  it.each([
    ["left", "One.\nTwo.\nThree.", "One."],
    ["right", "One.", "One.\nTwo.\nThree."],
    ["right beside a blank line", "One.\n \nThree.", "One.\nTwo.\nThree."],
  ])("counts dual lines side by side once, with lines of its own on the %s", (_, left, right) => {
    const pair = [cue("ADA"), dialogue(left), cue("BEN", { dual: true }), dialogue(right)];
    expect(linesIn(lengthsOf([heading("INT. ROOM"), ...pair]))).toEqual([1 + 1 + 3]);
  });

  it("isn't changed by forced breaks between scenes or inside one", () => {
    const { scenes } = lengthsOf([
      heading("INT. ROOM"),
      action("Rain."),
      action("Wind.", { pageBreakBefore: true }),
      heading("EXT. PIER", { pageBreakBefore: true }),
      action("Fog."),
    ]);
    expect(scenes.map(({ page, lines }) => [page, lines])).toEqual([
      [1, 3],
      [3, 2],
    ]);
  });

  it("leaves blank lines out, typed ones and an empty heading's too", () => {
    const lengths = lengthsOf([
      heading("INT. ROOM"),
      action("High water\n \nLow water"),
      action(""),
      heading(""),
      action("Fog."),
    ]);
    expect(linesIn(lengths)).toEqual([3, 1]);
    const blank = { number: 1, heading: "", page: 1, lines: 0 };
    expect(lengthsOf([heading("")])).toEqual({ scenes: [blank], average: 0, longest: [] });
  });

  it("gives text before the first heading to no scene, and finds none without headings", () => {
    const preamble = [transition("FADE IN:"), action("Rain.\nWind.")];
    expect(linesIn(lengthsOf([...preamble, heading("INT. ROOM"), action("Fog.")]))).toEqual([2]);
    expect(lengthsOf(preamble)).toEqual({ scenes: [], average: 0, longest: [] });
  });
});

describe("a word count", () => {
  it.each([
    ["punctuation", "Wait... what?! — no.", 3],
    ["either apostrophe in a contraction", "Don't. Don’t.", 2],
    ["a hyphen between words", "A half-open door.", 4],
    ["words on separate lines", "TIDE\nTABLE", 2],
    ["numbers", "Route 66", 2],
    ["composed accents", "Café Zoë", 2],
    ["the same accents typed as marks", "Café Zoë".normalize("NFD"), 2],
    ["spaces alone", " \n ", 0],
  ])("takes %s as a reader would", (_, text, words) => {
    expect(wordCount(text)).toBe(words);
  });
});
