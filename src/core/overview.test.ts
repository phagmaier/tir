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
import { scriptTotals, wordCount } from "./overview.ts";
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
