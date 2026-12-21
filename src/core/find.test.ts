import { describe, expect, it } from "vitest";
import { type FindQuery, finder } from "./find.ts";
import type { ElementType } from "./model.ts";

const query = (text: string, more: Partial<FindQuery> = {}): FindQuery => ({
  text,
  matchCase: false,
  wholeWord: false,
  ...more,
});
const whole = { wholeWord: true };

function spans(q: FindQuery, text: string, type: ElementType = "action") {
  const find = finder(q);
  if (!find) throw new Error(`No finder for “${q.text}”`);
  return find(type, text);
}

it("an empty query finds nothing", () => {
  expect(finder(query(""))).toBeNull();
});

describe("characters special in a regular expression match themselves", () => {
  it.each<[string, string, [number, number][]]>([
    ["(V.O.)", "ELLIS (V.O.)", [[6, 12]]],
    ["$5.00?", "It costs $5.00? No.", [[9, 15]]],
    ["a+b", "a+b aab", [[0, 3]]],
    ["[x]", "[x] x", [[0, 3]]],
    ["\\d", "\\d 5", [[0, 2]]],
    ["^|.", "a^|.", [[1, 4]]],
    ["{2}", "a{2}", [[1, 4]]],
    ["and/or", "this and/or that", [[5, 11]]],
    [".", "a.b", [[1, 2]]],
  ])("%s", (text, script, expected) => {
    expect(spans(query(text), script)).toEqual(expected);
  });

  it("a hyphen, which a Unicode expression may not escape, matches itself", () => {
    expect(spans(query("-"), "INT. HOUSE - DAY")).toEqual([[11, 12]]);
  });
});

describe("character names", () => {
  const name = { scope: "character", matchCase: true, wholeWord: true } as const;
  const cue = "  e\u0301lise o’neil  (ÉLISE)";

  it("returns the typed name inside its padding, not the same word in an extension", () => {
    expect(spans(query("ÉLISE", name), cue, "character")).toEqual([[2, 8]]);
    expect(spans(query("ÉLISE O'NEIL", name), cue, "character")).toEqual([[2, 15]]);
    expect(spans(query("élise", name), cue, "character")).toEqual([]);
    expect(spans(query("ÉLISE", name), "ÉLISEMENT", "character")).toEqual([]);
  });

  it("excludes padding, incomplete extensions and matches crossing either edge", () => {
    for (const text of [" ÉLISE", "NEIL ", "NEIL  (", "(ÉLISE)"]) {
      expect(spans(query(text, name), cue, "character")).toEqual([]);
    }
    expect(spans(query("VO", name), " (VO", "character")).toEqual([]);
    expect(spans(query("VO", name), "VO(VO)", "character")).toEqual([[0, 2]]);
  });
});

describe("match case", () => {
  it("off, finds any capitals", () => {
    expect(spans(query("ellis"), "ELLIS and Ellis")).toEqual([
      [0, 5],
      [10, 15],
    ]);
  });

  it("on, finds the capitals typed", () => {
    expect(spans(query("Ellis", { matchCase: true }), "ELLIS and Ellis")).toEqual([[10, 15]]);
  });

  it("on, compares the capitals the page shows, not the text as typed", () => {
    const caps = query("ELLIS", { matchCase: true });
    expect(spans(caps, "ellis (v.o.)", "character")).toEqual([[0, 5]]);
    expect(spans(caps, "ellis", "action")).toEqual([]);
    expect(spans(query("ellis", { matchCase: true }), "ellis", "character")).toEqual([]);
  });

  it("keeps “ß”, whose capital is longer, as the page does", () => {
    expect(spans(query("STRAßE", { matchCase: true }), "straße", "sceneHeading")).toEqual([[0, 6]]);
    expect(spans(query("STRASSE", { matchCase: true }), "straße", "sceneHeading")).toEqual([]);
  });
});

describe("canonical equivalents", () => {
  it.each(["café", "cafe\u0301"])("finds both spellings of %s but not unaccented text", (text) => {
    const script = "💡 café / cafe\u0301 / cafe";
    expect(spans(query(text), script)).toEqual([
      [3, 7],
      [10, 15],
    ]);
    expect(spans(query("cafe"), script)).toEqual([[18, 22]]);
  });

  it("checks case and whole words on the displayed spelling", () => {
    const script = "e\u0301lise élisette";
    const caps = query("ÉLISE", { matchCase: true, wholeWord: true });
    expect(spans(caps, script, "character")).toEqual([[0, 6]]);
    expect(spans(caps, script, "action")).toEqual([]);
  });

  it("maps Hangul jamo and a precomposed syllable to their stored ranges", () => {
    expect(spans(query("가"), "x 가 가")).toEqual([
      [2, 4],
      [5, 6],
    ]);
  });

  it("cannot replace part of one character that normalizes to two marks", () => {
    const script = "x \u0344.";
    expect(spans(query("\u0308\u0301"), script)).toEqual([[2, 3]]);
    expect(spans(query("\u0301."), script)).toEqual([]);
  });

  it("maps only the parts of a grapheme that stay contiguous", () => {
    expect(spans(query("é"), "e\u0301\u0305!")).toEqual([[0, 2]]);
    expect(spans(query("\u0305!"), "e\u0301\u0305!")).toEqual([[2, 4]]);
    expect(spans(query("à\u0315"), "a\u0315\u0300")).toEqual([[0, 3]]);
    expect(spans(query("à"), "a\u0315\u0300")).toEqual([]);
  });
});

describe("whole word next to apostrophes", () => {
  it("an apostrophe ends a word, straight or curly", () => {
    const text = "ELLIS'S boat. ELLIS’ oars. ELLISON.";
    expect(spans(query("ELLIS", whole), text)).toEqual([
      [0, 5],
      [14, 19],
    ]);
    expect(spans(query("don", whole), "I don't.")).toEqual([[2, 5]]);
  });

  it("a straight apostrophe in the query finds a curly one, and the other way round", () => {
    expect(spans(query("Ellis's", whole), "Ellis’s oar")).toEqual([[0, 7]]);
    expect(spans(query("Ellis’s", whole), "Ellis's oar")).toEqual([[0, 7]]);
  });
});

describe("whole word next to letters beyond ASCII", () => {
  it("an accented letter continues a word", () => {
    expect(spans(query("Tom"), "Tomás, TOMÁS and Tom.")).toEqual([
      [0, 3],
      [7, 10],
      [17, 20],
    ]);
    expect(spans(query("Tom", whole), "Tomás, TOMÁS and Tom.")).toEqual([[17, 20]]);
    expect(spans(query("Tomás", whole), "¿Tomás?")).toEqual([[1, 6]]);
  });

  it("a combining accent continues a word", () => {
    expect(spans(query("Toma", whole), "Toma\u0301s")).toEqual([]);
  });

  it("letters of other scripts, and digits, make words", () => {
    expect(spans(query("Иван", whole), "Иван, Иванов")).toEqual([[0, 4]]);
    expect(spans(query("R2", whole), "R2D2 R2")).toEqual([[5, 7]]);
  });

  it("a letter outside the Basic Multilingual Plane continues a word", () => {
    expect(spans(query("bc", whole), "𝒜bc bc")).toEqual([[5, 7]]);
  });

  it("a word refused at a letter outside the Basic Multilingual Plane does not hide the next", () => {
    expect(spans(query("𝒜", whole), "𝒜b 𝒜")).toEqual([[4, 6]]);
  });

  it("a word refused does not hide one starting inside it", () => {
    expect(spans(query("aa", whole), "aaa aa")).toEqual([[4, 6]]);
    expect(spans(query("a a", whole), "ba a a")).toEqual([[3, 6]]);
  });

  it("a query starting with punctuation needs no space before it", () => {
    expect(spans(query("(V.O.)", whole), "ELLIS (V.O.)", "character")).toEqual([[6, 12]]);
  });
});
