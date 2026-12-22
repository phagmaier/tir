import { describe, expect, it } from "vitest";
import { locationIn } from "./scene-headings.ts";
import { suggest, Tally } from "./suggestions.ts";

describe("the location in a scene heading", () => {
  it.each([
    "INT.",
    "EXT.",
    "EST.",
    "I/E.",
    "INT./EXT.",
    "EXT./INT.",
    "INT./ EXT.",
    "EXT./ INT.",
    "INT/EXT",
    "INT. / EXT.",
    "EXT / INT",
    "I / E.",
    "I/ E.",
    "I /E",
    "int",
  ])("follows the prefix %s", (prefix) => {
    expect(locationIn(`${prefix} FERRY TERMINAL - DAY`)).toBe("FERRY TERMINAL");
  });

  it.each([
    ["a place within a place", "INT. FERRY - WHEELHOUSE - DAY", "FERRY - WHEELHOUSE"],
    ["hyphens inside words", "EXT. STRATFORD-UPON-AVON - DAY", "STRATFORD-UPON-AVON"],
    ["a time inside a hyphenated word", "INT. ALL-NIGHT DINER", "ALL-NIGHT DINER"],
    ["no time", "INT. FERRY", "FERRY"],
    ["no time after a place within a place", "INT. FERRY - ENGINE ROOM", "FERRY - ENGINE ROOM"],
    ["a dash with no time after it", "INT. FERRY - ", "FERRY"],
    ["a place whose name starts with a time", "INT. WARD - DAY ROOM", "WARD - DAY ROOM"],
    ["a place whose name ends with a time", "INT. CLUB - THE NIGHT", "CLUB - THE NIGHT"],
    ["an unfamiliar time", "INT. FERRY - STARDATE 4", "FERRY - STARDATE 4"],
    ["more than a time", "INT. FERRY - DAY (FLASHBACK)", "FERRY - DAY (FLASHBACK)"],
    ["a time without its dash", "INT. FERRY, DAY", "FERRY, DAY"],
    ["a time before something else", "INT. FERRY - DAY - RAIN", "FERRY - DAY - RAIN"],
    ["two times", "INT. FERRY - NIGHT - CONTINUOUS", "FERRY"],
    ["a place named as a time", "INT. MIDNIGHT", "MIDNIGHT"],
    ["a place named as a time before one", "INT. MIDNIGHT - DAY", "MIDNIGHT"],
    ["repeated spaces of any kind", "  int.  ferry\u00a0 terminal  -  day ", "FERRY TERMINAL"],
    ["a dash before the place", "INT. - FERRY - DECK - DAY", "FERRY - DECK"],
    ["a slash between places", "INT. FERRY / EXT. DECK - DAY", "FERRY / EXT. DECK"],
    ["a slash before a place", "INT. / E DECK - DAY", "/ E DECK"],
    ["an accent typed as a mark", "INT. CAFE\u0301 - DAY", "CAFÉ"],
  ])("keeps all but a known time, with %s", (_, heading, location) => {
    expect(locationIn(heading)).toBe(location);
  });

  it.each(["-", "--", "–", "—"])("ends at a time after the dash %s", (dash) => {
    expect(locationIn(`INT. FERRY ${dash} DECK ${dash} NIGHT`)).toBe(`FERRY ${dash} DECK`);
  });

  it.each([
    "DAWN",
    "SUNRISE",
    "NOON",
    "MIDDAY",
    "DUSK",
    "SUNSET",
    "TWILIGHT",
    "MIDNIGHT",
    "EARLY MORNING",
    "LATE AFTERNOON",
    "NEXT DAY",
    "THE NEXT MORNING",
    "THAT EVENING",
    "LATER THAT NIGHT",
    "SAME",
    "SAME TIME",
    "SAME NIGHT",
    "THE SAME NIGHT",
    "EARLY THE NEXT MORNING",
    "LATE THAT NIGHT",
    "THAT SAME NIGHT",
    "LATER THAT SAME NIGHT",
    "THE NEXT EARLY MORNING",
  ])("ends at the time %s", (time) => {
    expect(locationIn(`INT. FERRY - ${time}`)).toBe("FERRY");
  });

  it("ends at every time Tir suggests", () => {
    const typed = "INT. FERRY - ";
    const suggested = suggest(Tally.of([]), "sceneHeading", typed, [])?.options ?? [];
    expect(suggested.map(({ text }) => text)).toContain("CONTINUOUS");
    const read = suggested.map(({ text }) => locationIn(typed + text));
    expect(new Set(read)).toEqual(new Set(["FERRY"]));
  });

  it.each(["", "  ", "INT.", "INT. ", "INT. - DAY", "FERRY - DAY", "INT.FERRY - DAY", "INTERIOR"])(
    "isn't guessed from %j",
    (heading) => {
      expect(locationIn(heading)).toBe("");
    },
  );
});
