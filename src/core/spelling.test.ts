import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import {
  accepts,
  Dictionary,
  misspelled,
  SCREENPLAY_WORDS,
  wordSet,
  wordToAdd,
} from "./spelling.ts";

const read = (name: string) =>
  readFileSync(new URL(`../ui/dictionary/${name}`, import.meta.url), "utf8");

const AFF = `SET UTF-8
TRY esiantrolhd'
ICONV 1
ICONV ’ '
NOSUGGEST !
ONLYINCOMPOUND c
REP 1
REP f ph

PFX U Y 1
PFX U   0     un         .

SFX S Y 2
SFX S   y     ies        [^aeiou]y
SFX S   0     s          [^y]

SFX D N 1
SFX D   0     ed         .
`;

const DIC = `10
fly/S
lock/USD
Paris
McDonald
graph/S
damn/!
Damn/!
1th/c
the
lot
`;

describe("the words of an element", () => {
  const unknown = (text: string) => misspelled(Dictionary.parse(AFF, "0\n"), "action", text);

  it("keeps apostrophes inside words and parts words at anything else", () => {
    const text = "Mara’s dog—can't stop. Re-enter café, ‘quoted’ I/E. it'";
    expect(unknown(text).map((word) => word.text)).toEqual([
      "Mara’s",
      "dog",
      "can't",
      "stop",
      "Re",
      "enter",
      "café",
      "quoted",
      "I",
      "E",
      "it",
    ]);
    const cafe = unknown(text)[6];
    expect(cafe && text.slice(cafe.start, cafe.end)).toBe("café");
  });

  it("keeps combining accents and other scripts' letters in the word", () => {
    expect(unknown("Cafe\u0301 Москва").map((word) => word.text)).toEqual(["Cafe\u0301", "Москва"]);
  });
});

describe("a Hunspell dictionary", () => {
  const dictionary = Dictionary.parse(AFF, DIC);

  it("holds each word its affix rules make", () => {
    for (const word of ["fly", "flies", "lock", "locks", "locked", "unlock", "unlocks", "graphs"]) {
      expect(dictionary.has(word), word).toBe(true);
    }
  });

  it("applies a suffix only where its condition holds, stripping what it names", () => {
    for (const word of ["flys", "flyies"]) expect(dictionary.has(word), word).toBe(false);
  });

  it("adds a prefix to a suffixed word only when both allow it", () => {
    expect(dictionary.has("unlocked")).toBe(false);
  });

  it("applies only the affixes a word's flags name, never to an affixed word", () => {
    for (const word of ["unfly", "lockeds"]) expect(dictionary.has(word), word).toBe(false);
  });

  it("leaves out words only compounds may use", () => {
    expect(dictionary.has("1th")).toBe(false);
  });

  it("follows Hunspell's rules for capitals", () => {
    for (const word of ["Fly", "FLIES", "Paris", "PARIS", "McDonald", "MCDONALD", "UNLOCKS"]) {
      expect(dictionary.has(word), word).toBe(true);
    }
    for (const word of ["paris", "Mcdonald", "mcdonald", "fLY", "FLy"]) {
      expect(dictionary.has(word), word).toBe(false);
    }
  });

  it("converts the curly apostrophe before checking", () => {
    dictionary.add("cont'd");
    expect(dictionary.has("CONT’D")).toBe(true);
    expect(dictionary.has("cont’d")).toBe(true);
  });

  it("accepts a taboo word but never suggests it", () => {
    expect(dictionary.has("damn")).toBe(true);
    expect(dictionary.suggest("dam")).not.toContain("damn");
    expect(dictionary.suggest("dafn")).not.toContain("damn");
    expect(dictionary.suggest("dAMN")).not.toContain("damn");
    expect(dictionary.suggest("dAMN")).not.toContain("Damn");
  });

  it("suggests from the replacement table, the dictionary's capitals and missing spaces", () => {
    expect(dictionary.suggest("grafs")[0]).toBe("graphs");
    expect(dictionary.suggest("paris")).toEqual(["Paris"]);
    expect(dictionary.suggest("thelot")).toContain("the lot");
  });

  it("refuses an affix file with directives it does not read", () => {
    expect(() => Dictionary.parse("SET ISO8859-1\n", "0\n")).toThrow(/UTF-8/);
    expect(() => Dictionary.parse("FLAG long\n", "0\n")).toThrow(/flags/);
    expect(() => Dictionary.parse("KEEPCASE K\n", "0\n")).toThrow(/KEEPCASE/);
  });
});

describe("SCOWL's US English dictionary", () => {
  let dictionary: Dictionary;
  beforeAll(() => {
    dictionary = Dictionary.parse(read("en_US.aff"), read("en_US.dic"));
    for (const word of SCREENPLAY_WORDS) dictionary.add(word);
  });

  it("reads US spelling and flags British", () => {
    for (const word of ["receive", "color", "harbor", "can't", "can’t", "Mara's", "unlocked"]) {
      expect(dictionary.has(word), word).toBe(true);
    }
    for (const word of ["recieve", "colour", "harbour", "teh", "definately"]) {
      expect(dictionary.has(word), word).toBe(false);
    }
  });

  it("finds the misspelled words of an element", () => {
    expect(misspelled(dictionary, "action", "Mara recieves the parcel in paris.")).toEqual([
      { start: 5, end: 13, text: "recieves" },
      { start: 28, end: 33, text: "paris" },
    ]);
  });

  it("checks a heading's words in the capitals it shows, its prefix among them", () => {
    expect(misspelled(dictionary, "sceneHeading", "int. paris offise - night")).toEqual([
      { start: 11, end: 17, text: "offise" },
    ]);
  });

  it("knows the screenplay's own words", () => {
    expect(misspelled(dictionary, "character", "Mara (CONT’D)")).toEqual([]);
    expect(misspelled(dictionary, "transition", "PRE-LAP:")).toEqual([]);
    expect(misspelled(dictionary, "action", "SFX: a walkie-talkie squawks offscreen.")).toEqual([]);
  });

  it("leaves words holding a digit unchecked", () => {
    expect(misspelled(dictionary, "action", "The 21st and 3th floors")).toEqual([]);
  });

  it("suggests the likeliest spelling first, in the word's capitals", () => {
    expect(dictionary.suggest("recieve")[0]).toBe("receive");
    expect(dictionary.suggest("Recieve")[0]).toBe("Receive");
    expect(dictionary.suggest("RECIEVE")[0]).toBe("RECEIVE");
    expect(dictionary.suggest("teh")[0]).toBe("the");
    expect(dictionary.suggest("definately")).toContain("definitely");
    expect(dictionary.suggest("alot")).toContain("a lot");
    expect(dictionary.suggest("harbour")).toContain("harbor");
    expect(dictionary.suggest("recieve").length).toBeLessThanOrEqual(6);
  });

  it("offers a word typed in mixed capitals as the dictionary spells it, small letters first", () => {
    expect(dictionary.suggest("wATER")[0]).toBe("water");
    expect(dictionary.suggest("hOUSE").slice(0, 2)).toEqual(["house", "House"]);
  });

  it("offers every capitalisation the dictionary holds for the typed word", () => {
    expect(dictionary.suggest("sam").slice(0, 2)).toEqual(["SAM", "Sam"]);
  });

  it("ranks a missing space after every word one edit away", () => {
    expect(dictionary.suggest("occured")[0]).toBe("occurred");
  });

  it("offers a word two edits away when few are one edit away", () => {
    expect(dictionary.suggest("definatly")).toContain("definitely");
  });

  it("ranks a contraction missing its apostrophe as one edit away", () => {
    expect(dictionary.suggest("dont")[0]).toBe("don't");
    expect(dictionary.suggest("youre")[0]).toBe("you're");
  });

  it("takes an accented word for the one the dictionary holds without accents", () => {
    for (const word of ["café", "Café", "CAFÉ", "naïve", "résumé"]) {
      expect(dictionary.has(word), word).toBe(true);
    }
    expect(dictionary.has("cafëe")).toBe(false);
    expect(dictionary.suggest("cafëe")[0]).toBe("cafe");
  });

  it("keeps the writer's curly apostrophe", () => {
    expect(dictionary.suggest("does’nt")).toContain("doesn’t");
    expect(dictionary.suggest("does'nt")).toContain("doesn't");
  });

  it("offers the script's names before other words one edit away, and no name further", () => {
    expect(dictionary.suggest("Okafro", ["okafor"])[0]).toBe("Okafor");
    expect(dictionary.suggest("Tep", ["teo"])[0]).toBe("Teo");
    expect(dictionary.suggest("Halcyn", ["mara"])).not.toContain("Mara");
  });

  it("ranks two swapped letters before the script's names", () => {
    const teh = dictionary.suggest("teh", ["teo"]);
    expect(teh[0]).toBe("the");
    expect(teh).toContain("Teo");
  });

  it("counts no edit for an accent the writer left out of a name", () => {
    expect(dictionary.suggest("TOMAZ", ["tomás"]).slice(0, 2)).toEqual(["TOMÁS", "TOMAS"]);
  });

  it("offers a name's possessive for a misspelled possessive", () => {
    expect(dictionary.suggest("Okafro’s", ["okafor"])[0]).toBe("Okafor’s");
  });

  it("writes a name in the dictionary's capitals, else with a capital to start and the typed word's others", () => {
    expect(dictionary.suggest("McDonnel", ["mcdonnell"])[0]).toBe("McDonnell");
    expect(dictionary.suggest("McOkafro", ["mcokafor"])[0]).toBe("McOkafor");
    expect(dictionary.suggest("okafro", ["okafor"])[0]).toBe("Okafor");
    expect(dictionary.suggest("glimerjack", ["glimmerjack"])[0]).toBe("Glimmerjack");
  });

  it("offers the writer's own words as written, in the typed word's capitals", () => {
    expect(dictionary.suggest("glimerjack", [], ["glimmerjack"])[0]).toBe("glimmerjack");
    expect(dictionary.suggest("Glimerjack", [], ["glimmerjack"])[0]).toBe("Glimmerjack");
  });
});

describe("words the script and the writer teach", () => {
  const known = wordSet(["Mara Okafor", "TOMÁS", "Harbour Office", "Kowalski", "TEO'S BOAT"]);

  it("accepts each word of a name or location in any capitals, and its possessive", () => {
    for (const word of ["Okafor", "OKAFOR", "okafor", "Okafor's", "OKAFOR’S", "Tomás", "harbour"]) {
      expect(accepts(known, word), word).toBe(true);
    }
    for (const word of ["Okafors", "Tomas", "harbours", "Office's's"]) {
      expect(accepts(known, word), word).toBe(false);
    }
  });

  it("learns a word from its possessive in a location", () => {
    expect(accepts(known, "Teo")).toBe(true);
  });

  it("adds a possessive to the dictionary as the word it belongs to", () => {
    expect(wordToAdd("Okafor's")).toBe("Okafor");
    expect(wordToAdd("Okafor’s")).toBe("Okafor");
    expect(wordToAdd("Okafor")).toBe("Okafor");
    expect(wordToAdd("Ms")).toBe("Ms");
  });
});
