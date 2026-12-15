import { describe, expect, it } from "vitest";
import {
  type DraftAt,
  type KeptPlace,
  keptPlace,
  MOST_PLACES,
  placeFor,
  readPlaces,
  restoredPlace,
  type View,
  withPlace,
} from "./places.ts";

const SALT: DraftAt = {
  project: "salt",
  draft: "salt-first",
  folder: "Salt Line",
  file: "First Draft.tir",
};
const SECOND: DraftAt = { ...SALT, draft: "salt-second", file: "Second Draft.tir" };
const texts = [
  "INT. HARBOUR OFFICE - NIGHT",
  "The bell rings.",
  "MARA",
  "The tide is wrong tonight.",
  "MARA",
  "Again.",
];

const kept = (caret = { element: 3, offset: 9 }, at = SALT, library: string | null = null) =>
  keptPlace(library, at, { texts, caret });
const restoredCaret = (texts: readonly string[], place: KeptPlace) =>
  restoredPlace(texts, place)?.caret ?? null;
const VIEW: View = { line: { element: 1, offset: 4 }, below: 12, pan: 0.25 };
const keptWithView = (view = VIEW, caret = { element: 3, offset: 9 }) =>
  keptPlace(null, SALT, { texts, caret, view });

describe("a kept place", () => {
  it("holds the caret and identities but none of the script's text", () => {
    const place = kept();
    expect(place).toMatchObject({ ...SALT, library: null, element: 3, offset: 9 });
    const stored = JSON.stringify(place);
    for (const text of texts) expect(stored).not.toContain(text);
    for (const word of ["tide", "MARA", "bell"]) expect(stored).not.toContain(word);
  });

  it("gives the exact caret back when the text is unchanged", () => {
    expect(restoredCaret(texts, kept())).toEqual({ element: 3, offset: 9 });
    expect(restoredCaret(texts, kept({ element: 5, offset: 6 }))).toEqual({
      element: 5,
      offset: 6,
    });
  });

  it("follows the caret's element past text added or removed before it", () => {
    const inserted = ["FADE IN:", ...texts.slice(0, 2), "She waits.", ...texts.slice(2)];
    expect(restoredCaret(inserted, kept())).toEqual({ element: 5, offset: 9 });
    expect(restoredCaret(texts.slice(1), kept())).toEqual({ element: 2, offset: 9 });
  });

  it("tells repeated elements apart by their neighbours", () => {
    const place = kept({ element: 4, offset: 2 });
    const inserted = ["FADE IN:", ...texts];
    expect(restoredCaret(inserted, place)).toEqual({ element: 5, offset: 2 });
  });

  it("starts at the beginning when the caret's element changed", () => {
    const edited = texts.with(3, "The tide is right tonight.");
    expect(restoredCaret(edited, kept())).toBeNull();
  });

  it("starts at the beginning when the text no longer says which element it was", () => {
    const place = kept({ element: 2, offset: 4 });
    const repeated = ["FADE IN:", ...texts.with(1, "The bell stops."), "MARA", "Again."];
    expect(restoredCaret(repeated, place)).toBeNull();
  });

  it("starts at the beginning when two elements and their neighbours still match", () => {
    const twice = ["MARA", "Again.", "CUT TO:"];
    const place = keptPlace(null, SALT, {
      texts: [...twice, ...twice],
      caret: { element: 1, offset: 3 },
    });
    expect(restoredCaret(["FADE IN:", ...twice, ...twice], place)).toBeNull();
  });

  it("gives no caret for a script with fewer elements than the place names", () => {
    expect(restoredCaret([], kept())).toBeNull();
  });
});

describe("a kept view", () => {
  it("holds the first line seen, how far below the top, and the pan but none of the script's text", () => {
    const place = keptWithView();
    expect(place.view).toMatchObject({ element: 1, offset: 4, below: 12, pan: 0.25 });
    const stored = JSON.stringify(place);
    for (const word of ["tide", "MARA", "bell"]) expect(stored).not.toContain(word);
  });

  it("comes back with the caret, following its line's element past text added before it", () => {
    expect(restoredPlace(texts, keptWithView())).toEqual({
      caret: { element: 3, offset: 9 },
      view: VIEW,
    });
    const inserted = ["FADE IN:", ...texts];
    expect(restoredPlace(inserted, keptWithView())).toEqual({
      caret: { element: 4, offset: 9 },
      view: { line: { element: 2, offset: 4 }, below: 12, pan: 0.25 },
    });
  });

  it("is left out where its line's element changed, or none was kept, and the caret still returns", () => {
    const edited = texts.with(1, "The bell stops.");
    expect(restoredPlace(edited, keptWithView())).toEqual({ caret: { element: 3, offset: 9 } });
    expect(restoredPlace(texts, kept())).toEqual({ caret: { element: 3, offset: 9 } });
  });

  it("goes with the caret: where the caret's element changed the draft opens at its start", () => {
    const edited = texts.with(3, "The tide is right tonight.");
    expect(restoredPlace(edited, keptWithView())).toBeNull();
  });
});

describe("finding a draft's place", () => {
  const places = [kept({ element: 1, offset: 3 }, SECOND), kept()];

  it("matches the library setting, both identities and the location", () => {
    expect(placeFor(places, null, SALT, true)).toBe(places[1]);
    expect(placeFor(places, null, SECOND, true)).toBe(places[0]);
    expect(placeFor(places, "~/Elsewhere", SALT, false)).toBeUndefined();
    expect(placeFor(places, null, { ...SALT, project: "tide" }, false)).toBeUndefined();
    expect(placeFor(places, null, { ...SALT, draft: "salt-third" }, false)).toBeUndefined();
  });

  it("follows a draft that moved only when no other location holds its identity", () => {
    const renamed = { ...SALT, folder: "Salt Coast" };
    expect(placeFor(places, null, renamed, false)).toBe(places[1]);
    expect(placeFor(places, null, renamed, true)).toBeUndefined();
  });

  it("takes the latest place of a draft renamed and renamed back", () => {
    const polish = { ...SALT, file: "Polish.tir" };
    const later = kept({ element: 5, offset: 2 }, polish);
    expect(placeFor(withPlace(places, later), null, SALT, false)).toBe(later);
  });

  it("keeps to the location where the place was kept while another location holds the draft", () => {
    const copy = kept({ element: 5, offset: 0 }, { ...SALT, folder: "Salt Line copy" });
    const both = [copy, ...places];
    expect(placeFor(both, null, SALT, true)).toBe(places[1]);
    expect(placeFor(both, null, { ...SALT, folder: "Salt Line copy" }, true)).toBe(copy);
  });
});

describe("keeping places", () => {
  it("puts the latest first, replacing the same draft at the same location", () => {
    const first = kept();
    const second = kept({ element: 1, offset: 0 }, SECOND);
    const moved = kept({ element: 0, offset: 4 });
    expect(withPlace(withPlace(withPlace([], first), second), moved)).toEqual([moved, second]);
  });

  it("returns the same list when the latest place is unchanged", () => {
    const places = withPlace([], kept());
    expect(withPlace(places, kept())).toBe(places);
    const viewed = withPlace([], keptWithView());
    expect(withPlace(viewed, keptWithView())).toBe(viewed);
  });

  it("keeps a place again when only its view moved", () => {
    const places = withPlace([], keptWithView());
    const panned = keptWithView({ ...VIEW, pan: 0.5 });
    const scrolled = keptWithView({ ...VIEW, line: { element: 2, offset: 0 } });
    const nudged = keptWithView({ ...VIEW, below: 3 });
    expect(withPlace(places, panned)).toEqual([panned]);
    expect(withPlace(places, scrolled)).toEqual([scrolled]);
    expect(withPlace(places, nudged)).toEqual([nudged]);
    expect(withPlace(places, kept())).toEqual([kept()]);
  });

  it(`keeps at most ${MOST_PLACES}`, () => {
    let places: readonly KeptPlace[] = [];
    for (let n = 0; n <= MOST_PLACES; n++) {
      places = withPlace(places, kept(undefined, { ...SALT, draft: `draft ${n}` }));
    }
    expect(places).toHaveLength(MOST_PLACES);
    expect(places[0]?.draft).toBe(`draft ${MOST_PLACES}`);
  });
});

describe("reading places", () => {
  const place = kept(undefined, SALT, "~/Scripts");

  it("reads back what was kept", () => {
    const viewed = keptWithView();
    const read = readPlaces(JSON.parse(JSON.stringify([place, kept(), viewed])));
    expect(read).toEqual([place, kept(), viewed]);
  });

  it("drops a view it cannot read, keeping its place's caret", () => {
    const viewed = keptWithView();
    const view = viewed.view as object;
    const damaged = [
      { ...view, pan: 1.5 },
      { ...view, pan: -0.1 },
      { ...view, pan: "0.5" },
      { ...view, below: -1 },
      { ...view, below: null },
      { ...view, element: -1 },
      { ...view, digest: "" },
      7,
    ];
    const { view: _, ...caretOnly } = viewed;
    for (const each of damaged) {
      expect(readPlaces([{ ...viewed, view: each }])).toEqual([caretOnly]);
    }
  });

  it("drops a place it cannot read and keeps the rest", () => {
    const damaged = [
      { ...place, element: -1 },
      { ...place, offset: 1.5 },
      { ...place, draft: "" },
      { ...place, folder: 7 },
      { ...place, library: 7 },
      { ...place, digest: undefined },
      "salt",
      null,
      place,
    ];
    expect(readPlaces(damaged)).toEqual([place]);
  });

  it("gives none for a list that is not one", () => {
    for (const value of [undefined, null, "places", 3, { 0: place }]) {
      expect(readPlaces(value)).toEqual([]);
    }
  });

  it(`keeps the first ${MOST_PLACES} of a longer list`, () => {
    const many = Array.from({ length: MOST_PLACES + 5 }, (_, n) => ({ ...place, draft: `${n}` }));
    const read = readPlaces(many);
    expect(read).toHaveLength(MOST_PLACES);
    expect(read.at(-1)?.draft).toBe(`${MOST_PLACES - 1}`);
  });
});
