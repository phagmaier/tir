import { describe, expect, test } from "vitest";
import { action, cue, dialogue, heading, transition } from "./fixtures/scripts.ts";
import type { Element } from "./model.ts";
import { type Source, suggest, suggestNextSpeaker, Tally, usesOf } from "./suggestions.ts";

function typing(script: readonly Element[], typed: Element, sceneCues: readonly string[] = []) {
  const tally = Tally.of([...script, typed]);
  const own = usesOf(typed.type, typed.text);
  const found = suggest(tally, typed.type, typed.text, own, [...sceneCues].reverse());
  return found ? found.options.map(({ text, uses }) => [text, uses]) : null;
}

describe("character names, from cues, ranked by speeches", () => {
  const script = [
    cue("MARA"),
    dialogue("Go."),
    cue("TEO"),
    dialogue("No."),
    cue("MARA (V.O.)"),
    dialogue("Now."),
    action("Maya and Mara wait."),
    cue("MAYA"),
    dialogue("Hi."),
    cue("MARA"),
    dialogue("Bye."),
  ];

  test.each([
    [
      "ma",
      [
        ["MARA", 3],
        ["MAYA", 1],
      ],
    ],
    ["t", [["TEO", 1]]],
    ["may", [["MAYA", 1]]],
    ["x", null],
    ["mara", null],
    ["", null],
  ])("typing %j in a cue", (typed, expected) => {
    expect(typing(script, cue(typed))).toEqual(expected);
  });

  test("the cue being typed is not a name yet", () => {
    expect(typing([], cue("ma"))).toBeNull();
  });
});

describe("the next speaker, from the scene's cues before an empty one", () => {
  const nextAfter = (...cues: readonly string[]) => {
    const tally = Tally.of(cues.map((text) => cue(text)));
    const found = suggestNextSpeaker(tally, "", [...cues].reverse());
    return found?.options.map(({ text }) => text);
  };

  test.each<[string, string[], string[] | undefined]>([
    ["in an exchange, the other speaker first", ["MARA", "ROWE", "MARA"], ["ROWE", "MARA"]],
    [
      "among three, the most recent but the last, who comes last",
      ["MARA", "ROWE", "TEO"],
      ["ROWE", "MARA", "TEO"],
    ],
    ["the only speaker", ["MARA", "MARA"], ["MARA"]],
    ["with nobody yet, nothing", [], undefined],
    ["passing over cues without a name", ["", "MARA", "(V.O.)", " "], ["MARA"]],
    [
      "without extensions, however each cue has them",
      ["MARA (V.O.)", "ROWE", "MARA (CONT’D)"],
      ["ROWE", "MARA"],
    ],
    [
      "one name for its capitals, accents and apostrophes",
      ["O’Brien", "Tome\u0301", "ROWE", "TOM\u00c9", "O'BRIEN"],
      ["TOM\u00c9", "ROWE", "O'BRIEN"],
    ],
  ])("%s", (_name, cues, expected) => {
    expect(nextAfter(...cues)).toEqual(expected);
  });

  test("each reads as the script most often writes it, with its uses there", () => {
    const tally = Tally.of([cue("Mara"), cue("Mara"), cue("MARA"), cue("ROWE")]);
    expect(suggestNextSpeaker(tally, "", ["ROWE", "MARA"])).toEqual({
      source: "character",
      start: 0,
      suffix: "",
      options: [
        { text: "Mara", uses: 3, rest: "Mara" },
        { text: "ROWE", uses: 1, rest: "ROWE" },
      ],
    });
  });
});

describe("cue extensions, from an open parenthesis: Final Draft's, then any used", () => {
  const script = [cue("MARA (O.S.)"), cue("TEO (O.S.)"), cue("MARA (V.O.)"), cue("TEO (ON PHONE)")];

  test.each([
    [
      "MAYA (",
      [
        ["(O.S.)", 2],
        ["(V.O.)", 1],
        ["(ON PHONE)", 1],
        ["(O.C.)", 0],
        ["(SUBTITLE)", 0],
        ["(CONT’D)", 0],
      ],
    ],
    ["MAYA (v", [["(V.O.)", 1]]],
    [
      "MAYA (o",
      [
        ["(O.S.)", 2],
        ["(ON PHONE)", 1],
        ["(O.C.)", 0],
      ],
    ],
    ["MAYA (V.O.)", null],
    ["MAYA (V.O.) ", null],
  ])("typing %j in a cue", (typed, expected) => {
    expect(typing(script, cue(typed))).toEqual(expected);
  });
});

describe("(CONT’D), for a speaker who also spoke last in the scene", () => {
  const offered = (typed: string, sceneCues: readonly string[], script: readonly Element[] = []) =>
    typing([...script, ...sceneCues.map((text) => cue(text))], cue(typed), sceneCues)?.map(
      ([text]) => text,
    );
  const others = ["(V.O.)", "(O.S.)", "(O.C.)", "(SUBTITLE)"];
  const first = ["(CONT’D)", ...others];
  const last = [...others, "(CONT’D)"];

  test.each<[string, string, string[], string[]]>([
    ["first after the same speaker", "MARA (", ["ROWE", "MARA"], first],
    ["last after another speaker", "MARA (", ["MARA", "ROWE"], last],
    ["last with nobody yet in the scene", "MARA (", [], last],
    ["first past a cue without a name", "MARA (", ["MARA", " "], first],
    ["last in a cue without a name", "(", ["MARA", ""], last],
    ["first however the name is written", "o'brien (", ["O’BRIEN"], first],
    ["last in a cue that has it", "MARA (CONT’D) (", ["MARA"], last],
  ])("%s", (_name, typed, sceneCues, expected) => {
    expect(offered(typed, sceneCues)).toEqual(expected);
  });

  test("the scene decides its place, however often the script uses it", () => {
    const script = [cue("TEO (V.O.)"), cue("TEO (CONT’D)"), cue("TEO (CONT’D)")];
    expect(offered("MARA (", ["MARA"], script)).toEqual(first);
    expect(offered("MARA (", ["MARA", "ROWE"], script)).toEqual(last);
  });

  test("goes ahead of an extension used more", () => {
    expect(offered("MARA (", ["MARA (O.S.)"])).toEqual([
      "(CONT’D)",
      "(O.S.)",
      "(V.O.)",
      "(O.C.)",
      "(SUBTITLE)",
    ]);
  });

  test("a straight apostrophe and a curly one are one entry, written as the script does", () => {
    const straight = [cue("TEO (CONT'D)"), cue("TEO (cont'd)"), cue("TEO (CONT'D)")];
    const both = [...straight, cue("TEO (CONT’D)")];
    for (const typed of ["MARA (c", "MARA (cont'", "MARA (cont’"]) {
      expect(typing(straight, cue(typed))).toEqual([["(CONT'D)", 3]]);
      expect(typing(both, cue(typed))).toEqual([["(CONT'D)", 4]]);
    }
  });

  test("the scene's cues are read only for an extension", () => {
    const unread: Iterable<string> = {
      [Symbol.iterator]: () => {
        throw new Error("read");
      },
    };
    const tally = Tally.of([cue("MARA")]);
    expect(suggest(tally, "character", "m", [], unread)?.options).toHaveLength(1);
    expect(() => suggest(tally, "character", "m (", [], unread)).toThrow("read");
  });
});

describe("scene heading prefixes: the brief's five, ranked by use", () => {
  const script = [
    heading("INT. HOUSE - DAY"),
    heading("I/E. CAR - NIGHT"),
    heading("i/e car - night"),
  ];

  test.each([
    [
      "i",
      [
        ["I/E.", 2],
        ["INT.", 1],
        ["INT./EXT.", 0],
      ],
    ],
    [
      "e",
      [
        ["EXT.", 0],
        ["EST.", 0],
      ],
    ],
    ["int./", [["INT./EXT.", 0]]],
    ["INT.", null],
    ["x", null],
    ["", null],
  ])("typing %j in a heading", (typed, expected) => {
    expect(typing(script, heading(typed))).toEqual(expected);
  });
});

describe("locations already used, after the prefix", () => {
  const script = [
    heading("INT. HALCYON - WHEELHOUSE - NIGHT"),
    heading("EXT. HALCYON - DECK - CONTINUOUS"),
    heading("INT. HALCYON - WHEELHOUSE - NIGHT"),
    heading("EXT. HARBOR - NIGHT"),
    heading("EXT. HARBOR"),
    action("They reach the HARBOR - and stop."),
  ];

  test.each([
    [
      "INT. ",
      [
        ["HALCYON - WHEELHOUSE", 2],
        ["HARBOR", 2],
        ["HALCYON - DECK", 1],
      ],
    ],
    [
      "ext. hal",
      [
        ["HALCYON - WHEELHOUSE", 2],
        ["HALCYON - DECK", 1],
      ],
    ],
    ["INT HAR", [["HARBOR", 2]]],
    ["INT. HARBOR", null],
    ["CAR ", null],
  ])("typing %j in a heading", (typed, expected) => {
    expect(typing(script, heading(typed))).toEqual(expected);
  });

  test.each(["EXT./INT.", "EXT./ INT.", "INT./ EXT."])(
    "learns a location and continues typing after %s",
    (prefix) => {
      expect(typing([heading(`${prefix} BOATHOUSE - NIGHT`)], heading("INT. BOA"))).toEqual([
        ["BOATHOUSE", 1],
      ]);
      expect(typing([heading("INT. BOATHOUSE - NIGHT")], heading(`${prefix} BOA`))).toEqual([
        ["BOATHOUSE", 1],
      ]);
    },
  );
});

describe("times of day, after ' - ': Final Draft's, then any used", () => {
  const script = [
    heading("INT. HOUSE - NIGHT"),
    heading("EXT. YARD - NIGHT"),
    heading("INT. HOUSE - KITCHEN - NIGHT"),
    heading("INT. HOUSE - CONTINUOUS"),
    heading("EXT. YARD - DUSK"),
  ];

  test.each([
    [
      "INT. HOUSE - ",
      [
        ["NIGHT", 3],
        ["DUSK", 1],
        ["CONTINUOUS", 1],
        ["DAY", 0],
        ["MORNING", 0],
        ["AFTERNOON", 0],
        ["EVENING", 0],
        ["DAWN", 0],
        ["LATER", 0],
        ["MOMENTS LATER", 0],
        ["SAME", 0],
        ["THE NEXT DAY", 0],
      ],
    ],
    [
      "INT. HOUSE - m",
      [
        ["MORNING", 0],
        ["MOMENTS LATER", 0],
      ],
    ],
    [
      "INT. HOUSE - KITCHEN - d",
      [
        ["DUSK", 1],
        ["DAY", 0],
        ["DAWN", 0],
      ],
    ],
    ["INT. HOUSE - DAY", null],
  ])("typing %j in a heading", (typed, expected) => {
    expect(typing(script, heading(typed))).toEqual(expected);
  });

  test("a script that has used none lists the built-in ones in order", () => {
    expect(typing([], heading("INT. HOUSE - "))?.map(([text]) => text)).toEqual([
      "DAY",
      "NIGHT",
      "MORNING",
      "AFTERNOON",
      "EVENING",
      "DAWN",
      "DUSK",
      "LATER",
      "MOMENTS LATER",
      "CONTINUOUS",
      "SAME",
      "THE NEXT DAY",
    ]);
  });
});

describe("transitions: Final Draft's and SMASH CUT TO:, then any used", () => {
  const script = [transition("CUT TO:"), transition("WIPE TO:"), transition("cut to:")];
  const all = [
    ["CUT TO:", 2],
    ["WIPE TO:", 1],
    ["FADE IN:", 0],
    ["FADE OUT", 0],
    ["FADE TO:", 0],
    ["DISSOLVE TO:", 0],
    ["BACK TO:", 0],
    ["MATCH CUT TO:", 0],
    ["JUMP CUT TO:", 0],
    ["FADE TO BLACK", 0],
    ["SMASH CUT TO:", 0],
  ];

  test.each([
    ["c", [["CUT TO:", 2]]],
    ["s", [["SMASH CUT TO:", 0]]],
    ["w", [["WIPE TO:", 1]]],
    [
      "f",
      [
        ["FADE IN:", 0],
        ["FADE OUT", 0],
        ["FADE TO:", 0],
        ["FADE TO BLACK", 0],
      ],
    ],
    ["", all],
    ["  ", all],
  ])("typing %j in a transition", (typed, expected) => {
    expect(typing(script, transition(typed))).toEqual(expected);
  });

  test("an empty transition in a script with none lists the built-in ones in order", () => {
    expect(typing([], transition(""))?.map(([text]) => text)).toEqual([
      "CUT TO:",
      "FADE IN:",
      "FADE OUT",
      "FADE TO:",
      "DISSOLVE TO:",
      "BACK TO:",
      "MATCH CUT TO:",
      "JUMP CUT TO:",
      "FADE TO BLACK",
      "SMASH CUT TO:",
    ]);
  });
});

test("a suggestion reads as the script writes it most often", () => {
  expect(typing([cue("Mara"), cue("Mara"), cue("MARA")], cue("m"))).toEqual([["Mara", 3]]);
});

test("a suggestion written equally often both ways reads in capitals", () => {
  expect(typing([cue("Mara"), cue("MARA")], cue("m"))).toEqual([["MARA", 2]]);
});

test("a letter whose small form is longer is matched only as typed, so the rest of the name follows what is typed", () => {
  expect(typing([cue("İPEK")], cue("i"))).toBeNull();
  expect(typing([cue("İPEK")], cue("İ"))).toEqual([["İPEK", 1]]);
});

test("a name stored with its accent composed in one cue and decomposed in another is one suggestion", () => {
  const script = [cue("JOSÉ"), dialogue("Hi."), cue("JOSE\u0301"), dialogue("No."), cue("JOSÉ")];
  expect(typing(script, cue("jo"))).toEqual([["JOSÉ", 3]]);
  expect(typing(script, cue("jose\u0301"))).toBeNull();
});

describe("the rest of a suggestion follows what is typed, however its accents are stored", () => {
  const rests = (name: string, typed: string) => {
    const found = suggest(Tally.of([cue(name), cue(typed)]), "character", typed, [
      { source: "character", text: typed },
    ]);
    return found ? found.options.map(({ rest }) => rest) : null;
  };

  test.each([
    ["a composed name typed decomposed", "JOSÉ LUIS", "jose\u0301", [" LUIS"]],
    ["a decomposed name typed composed", "JOSE\u0301 LUIS", "josé", [" LUIS"]],
    [
      "a decomposed name typed up to its accented letter",
      "JOSE\u0301 LUIS",
      "jos",
      ["E\u0301 LUIS"],
    ],
    ["a decomposed name typed without its accent", "JOSE\u0301 LUIS", "jose", null],
    ["a Greek name typed up to a sigma inside it", "ΚΩΣΤΑΣ", "κωσ", ["ΤΑΣ"]],
    [
      "a letter NFC decomposes, typed whole",
      "\u0958\u0932\u092E",
      "\u0915\u093C",
      ["\u0932\u092E"],
    ],
    ["a letter NFC decomposes, typed in part", "\u0958\u0932\u092E", "\u0915", null],
  ])("%s", (_case, name, typed, expected) => {
    expect(rests(name, typed)).toEqual(expected);
  });
});

describe("accepting replaces the part being typed and adds what follows it", () => {
  const script = [cue("MARA"), heading("INT. HALCYON - NIGHT")];

  test.each([
    [cue("  ma"), { source: "character", start: 2, suffix: "" }],
    [cue("MAYA (v"), { source: "extension", start: 5, suffix: "" }],
    [heading("i"), { source: "prefix", start: 0, suffix: " " }],
    [heading("INT.  hal"), { source: "location", start: 6, suffix: " - " }],
    [heading("INT. HOUSE - m"), { source: "time", start: 13, suffix: "" }],
    [transition("  c"), { source: "transition", start: 2, suffix: "" }],
  ])("typing %j", (typed, expected) => {
    const found = suggest(
      Tally.of([...script, typed]),
      typed.type,
      typed.text,
      usesOf(typed.type, typed.text),
    );
    expect(found && { source: found.source, start: found.start, suffix: found.suffix }).toEqual(
      expected,
    );
  });
});

test("other elements offer nothing", () => {
  const script = [cue("MARA"), heading("INT. HOUSE - DAY")];
  expect(typing(script, action("M"))).toBeNull();
  expect(typing(script, dialogue("M"))).toBeNull();
});

describe("the tally follows edits element by element", () => {
  const SOURCES: readonly Source[] = [
    "character",
    "extension",
    "prefix",
    "location",
    "time",
    "transition",
  ];
  const countsInAnyOrder = (tally: Tally) =>
    SOURCES.map((source) =>
      [...tally.entries(source)]
        .map(([key, { uses, forms }]) => [key, uses, [...forms].sort()] as const)
        .sort(([a], [b]) => (a < b ? -1 : 1)),
    );
  const uses = (elements: readonly Element[]) => elements.flatMap((e) => usesOf(e.type, e.text));

  test("changing, removing and adding elements counts as recounting the script", () => {
    const before = [
      cue("MARA"),
      heading("INT. HOUSE - DAY"),
      transition("CUT TO:"),
      heading("INT. HOUSE - DAY"),
    ];
    const after = [cue("MARA (V.O.)"), heading("EXT. BARN - NIGHT"), heading("INT. HOUSE - DAY")];
    const followed = Tally.of(before).with(uses(before.slice(0, 3)), uses(after.slice(0, 2)));
    expect(countsInAnyOrder(followed)).toEqual(countsInAnyOrder(Tally.of(after)));
  });

  test("removing every use leaves nothing behind", () => {
    const script = [cue("MARA (V.O.)"), heading("INT. HOUSE - DAY"), transition("CUT TO:")];
    expect(countsInAnyOrder(Tally.of(script).with(uses(script), []))).toEqual(
      countsInAnyOrder(Tally.of([])),
    );
  });
});
