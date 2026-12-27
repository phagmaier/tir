import { describe, expect, it } from "vitest";
import { el, featureScript } from "./fixtures/scripts.ts";
import { LayoutCache } from "./layout.ts";
import type { Element, ElementType } from "./model.ts";
import { forcedPageStarts, type Page, pageLabel, paginate } from "./paginate.ts";

const rows = (pages: Page[]) =>
  pages.map((page) =>
    page.lines.map(
      (line) => `${line.row} ${line.text}${line.kind === "element" ? "" : ` <${line.kind}>`}`,
    ),
  );

const abcd = (words: number) => Array(words).fill("abcd").join(" ");

describe("filling pages", () => {
  it("drops an element's space before at the top of a page", () => {
    const script = ["One.", "Two.", "Three.", "Four."].map((text) => el("action", text));
    expect(rows(paginate(script, { linesPerPage: 6 }))).toEqual([
      ["0 One.", "2 Two.", "4 Three."],
      ["0 Four."],
    ]);
  });

  it("gives an empty script one empty page", () => {
    expect(paginate([])).toEqual([{ number: 1, lines: [] }]);
  });

  it("numbers pages from 1 and shows numbers from page 2", () => {
    const pages = paginate([el("action", "One."), el("action", "Two.", { pageBreakBefore: true })]);
    expect(pages.map((page) => page.number)).toEqual([1, 2]);
    expect([pageLabel(1), pageLabel(2), pageLabel(120)]).toEqual([null, "2.", "120."]);
  });
});

describe("forced page breaks", () => {
  it("start the element on a new page", () => {
    const script = [
      el("action", "One."),
      el("sceneHeading", "INT. LAMP ROOM - NIGHT", { pageBreakBefore: true }),
    ];
    expect(rows(paginate(script))).toEqual([["0 One."], ["0 INT. LAMP ROOM - NIGHT"]]);
  });

  it("do not leave a blank first page", () => {
    expect(paginate([el("action", "One.", { pageBreakBefore: true })])).toHaveLength(1);
  });

  it("end a speech, so the dialogue after one starts the next page", () => {
    const script = [
      el("character", "MAYA"),
      el("dialogue", "Left."),
      el("dialogue", "Right.", { pageBreakBefore: true }),
    ];
    expect(rows(paginate(script))).toEqual([["0 MAYA", "1 Left."], ["0 Right."]]);
  });

  it("keep a dual cue from pairing, setting its speech alone on the next page", () => {
    const script = [
      el("character", "MAYA"),
      el("dialogue", "Left."),
      el("character", "TEO", { dual: true, pageBreakBefore: true }),
      el("dialogue", "Right."),
    ];
    expect(rows(paginate(script))).toEqual([
      ["0 MAYA", "1 Left."],
      ["0 TEO", "1 Right."],
    ]);
  });
});

describe("the pages forced breaks start", () => {
  const startsIn = (script: Element[], linesPerPage?: number) =>
    forcedPageStarts(script, paginate(script, linesPerPage ? { linesPerPage } : {}));
  const long =
    "The keeper climbs the spiral stair. At the top the lamp room is dark and cold. The glass is cracked across and the wind comes through it like a voice.";

  it("name each page a break starts and the element starting it", () => {
    const script = [
      el("action", "One."),
      el("sceneHeading", "INT. LAMP ROOM - NIGHT", { pageBreakBefore: true }),
      el("action", "Two."),
      el("action", "Three.", { pageBreakBefore: true }),
    ];
    expect(startsIn(script)).toEqual([
      { page: 2, element: 1 },
      { page: 3, element: 3 },
    ]);
  });

  it("include a break inside a speech, whose dialogue starts the page", () => {
    const script = [
      el("character", "MAYA"),
      el("dialogue", "Left."),
      el("dialogue", "Right.", { pageBreakBefore: true }),
    ];
    expect(startsIn(script)).toEqual([{ page: 2, element: 2 }]);
  });

  it("include a break before a dual pair, whose left cue starts the page", () => {
    const script = [
      el("action", "One."),
      el("character", "MAYA", { pageBreakBefore: true }),
      el("dialogue", "Left."),
      el("character", "TOMÁS", { dual: true }),
      el("dialogue", "Right."),
    ];
    expect(rows(paginate(script))[1]).toEqual(["0 MAYA", "0 TOMÁS", "1 Left.", "1 Right."]);
    expect(startsIn(script)).toEqual([{ page: 2, element: 1 }]);
  });

  it("include a break on an element a full page would turn to anyway, since removing the mark's break removes a saved one", () => {
    const turning = [el("action", "One."), el("action", "Two.")];
    const forced = [el("action", "One."), el("action", "Two.", { pageBreakBefore: true })];
    expect(rows(paginate(turning, { linesPerPage: 1 }))).toEqual([["0 One."], ["0 Two."]]);
    expect(rows(paginate(forced, { linesPerPage: 1 }))).toEqual([["0 One."], ["0 Two."]]);
    expect(startsIn(turning, 1)).toEqual([]);
    expect(startsIn(forced, 1)).toEqual([{ page: 2, element: 1 }]);
  });

  it("leave out a break on the first element, which page 1 starts anyway", () => {
    expect(
      startsIn([el("action", "One.", { pageBreakBefore: true }), el("action", "Two.")]),
    ).toEqual([]);
  });

  it("leave out a page that continues a speech a break started", () => {
    const script = [
      el("action", "Rain."),
      el("character", "MAYA", { pageBreakBefore: true }),
      el(
        "dialogue",
        "Go home. I waited all night by the harbour wall. You never came, and the lamp went out at dawn.",
      ),
    ];
    expect(paginate(script, { linesPerPage: 3 })[2]?.lines[0]).toMatchObject({
      kind: "continued",
      element: 1,
      start: 0,
    });
    expect(startsIn(script, 3)).toEqual([{ page: 2, element: 1 }]);
  });

  it("leave out a page that continues an element a break started, or follows it naturally", () => {
    const script = [
      el("action", "Rain."),
      el("action", long, { pageBreakBefore: true }),
      el("action", "Wind."),
    ];
    expect(rows(paginate(script, { linesPerPage: 2 })).slice(2)).toEqual([
      ["0 The glass is cracked across and the wind comes through it", "1 like a voice."],
      ["0 Wind."],
    ]);
    expect(startsIn(script, 2)).toEqual([{ page: 2, element: 1 }]);
  });
});

describe("scene headings and shots stay with what follows", () => {
  const before = [el("action", "One."), el("action", "Two.")];

  it.each<ElementType>(["sceneHeading", "shot"])("a %s at a page's foot moves on", (type) => {
    const script = [...before, el(type, "INT. LAMP ROOM"), el("action", "Three.")];
    expect(rows(paginate(script, { linesPerPage: 6 }))).toEqual([
      ["0 One.", "2 Two."],
      ["0 INT. LAMP ROOM", "2 Three."],
    ]);
  });

  it("a heading with nothing after it may end a page", () => {
    const script = [...before, el("sceneHeading", "INT. LAMP ROOM")];
    expect(rows(paginate(script, { linesPerPage: 6 }))).toEqual([
      ["0 One.", "2 Two.", "5 INT. LAMP ROOM"],
    ]);
  });

  it.each([
    ["an action", [el("action", "She waits.")], ["2 She waits.", "4 CUT TO:"]],
    [
      "a speech",
      [el("character", "MAYA"), el("dialogue", "Go.")],
      ["2 MAYA", "3 Go.", "5 CUT TO:"],
    ],
    [
      "dual dialogue",
      [
        el("character", "MAYA"),
        el("dialogue", "Left."),
        el("character", "TEO", { dual: true }),
        el("dialogue", "Right."),
      ],
      ["2 MAYA", "2 TEO", "3 Left.", "3 Right.", "5 CUT TO:"],
    ],
  ])("moves on with %s that keeps a transition", (_what, after, rest) => {
    const script = [
      ...before.slice(0, 1),
      el("sceneHeading", "INT. LAMP ROOM"),
      ...after,
      el("transition", "CUT TO:"),
    ];
    expect(rows(paginate(script, { linesPerPage: 7 }))).toEqual([
      ["0 One."],
      ["0 INT. LAMP ROOM", ...rest],
    ]);
  });

  it.each([
    ["shot", "ON THE LAMP"],
    ["sceneHeading", "INT. LAMP ROOM - LATER"],
  ] as const)("moves on with a %s that moves on with its action", (type, text) => {
    const script = [
      ...before.slice(0, 1),
      el("sceneHeading", "INT. LAMP ROOM"),
      el(type, text),
      el("action", "It flickers."),
    ];
    expect(rows(paginate(script, { linesPerPage: 8 }))).toEqual([
      ["0 One."],
      ["0 INT. LAMP ROOM", `3 ${text}`, "5 It flickers."],
    ]);
  });

  it("keeps a shot with only the start of what follows", () => {
    const script = [
      ...before.slice(0, 1),
      el("shot", "CUT TO BLACK"),
      el("sceneHeading", "INT. LAMP ROOM"),
      el("action", "It flickers."),
    ];
    expect(rows(paginate(script, { linesPerPage: 8 }))).toEqual([
      ["0 One.", "3 CUT TO BLACK"],
      ["0 INT. LAMP ROOM", "2 It flickers."],
    ]);
  });

  it.each(["action", "speech"] as const)("starts an overlong %s on the heading's page", (kind) => {
    const actionLine = abcd(12);
    const dialogueLine = abcd(7);
    const after =
      kind === "action"
        ? [el("action", abcd(49))]
        : [el("character", "MAYA"), el("dialogue", abcd(28))];
    const script = [el("action", "Rain."), el("sceneHeading", "INT. LAMP ROOM"), ...after];
    const pages = rows(paginate(script, { linesPerPage: 4 }));
    expect(pages[0]).toEqual(["0 Rain."]);
    expect(pages[1]).toEqual(
      kind === "action"
        ? ["0 INT. LAMP ROOM", `2 ${actionLine}`, `3 ${actionLine}`]
        : ["0 INT. LAMP ROOM", "2 MAYA", `3 ${dialogueLine}`, "4 (MORE) <more>"],
    );
  });

  it("does not give each heading of a run longer than a page a page of its own", () => {
    const script = [
      el("action", "One."),
      ...Array.from({ length: 30 }, (_, i) => el("sceneHeading", `INT. ROOM ${i + 1}`)),
      el("action", "Two."),
    ];
    const pages = paginate(script);
    expect(pages.map((page) => page.lines.length)).toEqual([13, 19]);
    expect(pages[0]?.lines.at(-1)).toMatchObject({ text: "INT. ROOM 12", row: 36 });
    expect(pages[1]?.lines.at(-1)).toMatchObject({ text: "Two.", row: 53 });
  });

  it("starts an overlong action on the shot's page", () => {
    const script = [el("action", "Rain."), el("shot", "ON THE LAMP"), el("action", abcd(49))];
    expect(rows(paginate(script, { linesPerPage: 4 }))[1]).toEqual([
      "0 ON THE LAMP",
      `2 ${abcd(12)}`,
      `3 ${abcd(12)}`,
    ]);
  });

  it("moves on with an element that cannot split", () => {
    const sentences = Array<string>(4).fill(`${abcd(12)}.`);
    const script = [
      el("action", "Rain."),
      el("sceneHeading", "INT. LAMP ROOM"),
      el("general", sentences.join(" ")),
    ];
    expect(rows(paginate(script, { linesPerPage: 6 }))).toEqual([
      ["0 Rain."],
      ["0 INT. LAMP ROOM", ...sentences.map((sentence, row) => `${row + 1} ${sentence}`)],
    ]);
  });

  it.each([
    [
      "one line of an overlong action",
      6,
      [el("action", `${abcd(14)}. ${abcd(80)}`)],
      [`5 ${abcd(12)}`],
    ],
    [
      "the first part of a speech",
      8,
      [
        el("character", "MAYA"),
        el(
          "dialogue",
          "Go home. I waited all night by the harbour wall. You never came, and the lamp went out at dawn.",
        ),
      ],
      ["5 MAYA", "6 Go home. I waited all night by the", "7 harbour wall.", "8 (MORE) <more>"],
    ],
  ])("keeps a heading at a page's foot with %s", (_what, linesPerPage, after, foot) => {
    const script = [el("action", "Rain."), el("sceneHeading", "INT. LAMP ROOM"), ...after];
    expect(rows(paginate(script, { linesPerPage }))[0]).toEqual([
      "0 Rain.",
      "3 INT. LAMP ROOM",
      ...foot,
    ]);
  });

  it("paginates an outline of ten thousand headings, seventeen to a page, without exhausting the stack", () => {
    const script = [
      el("action", "One."),
      ...Array.from({ length: 10_000 }, (_, i) => el("sceneHeading", `INT. ROOM ${i + 1}`)),
      el("action", "Two."),
    ];
    const pages = paginate(script);
    expect(new Set(pages.slice(1, -1).map((page) => page.lines.length))).toEqual(new Set([17]));
    expect(pages.at(-1)?.lines.at(-1)).toMatchObject({ text: "Two.", row: 53 });
  });
});

describe("action splits only at a sentence end, leaving two lines a side", () => {
  const long =
    "The keeper climbs the spiral stair. At the top the lamp room is dark and cold. The glass is cracked across and the wind comes through it like a voice.";

  it("puts what fits on this page and wraps the rest afresh on the next", () => {
    const pages = paginate([el("action", "Rain."), el("action", long)], { linesPerPage: 4 });
    expect(rows(pages)).toEqual([
      [
        "0 Rain.",
        "2 The keeper climbs the spiral stair. At the top the lamp room",
        "3 is dark and cold.",
      ],
      ["0 The glass is cracked across and the wind comes through it", "1 like a voice."],
    ]);
    expect(pages[1]?.lines[0]).toMatchObject({ element: 1, start: 79, end: 136 });
  });

  it("moves an action with no sentence end to fit whole", () => {
    const text = "the glass is cracked across and the lamp room is dark and cold all night";
    expect(
      rows(paginate([el("action", "Rain."), el("action", text)], { linesPerPage: 3 })),
    ).toEqual([
      ["0 Rain."],
      ["0 the glass is cracked across and the lamp room is dark and", "1 cold all night"],
    ]);
  });

  it("splits an action longer than a page at a line, even leaving one", () => {
    const text = abcd(25);
    const twelve = abcd(12);
    expect(rows(paginate([el("action", text)], { linesPerPage: 2 }))).toEqual([
      [`0 ${twelve}`, `1 ${twelve}`],
      ["0 abcd"],
    ]);
  });

  it("splits at a line break inside it as at a sentence end", () => {
    const script = [el("action", "Rain."), el("action", "The wind\nThe rain\nThe tide\nThe dark")];
    expect(rows(paginate(script, { linesPerPage: 4 }))).toEqual([
      ["0 Rain.", "2 The wind", "3 The rain"],
      ["0 The tide", "1 The dark"],
    ]);
  });

  it("splits an action longer than a page at a line only from a page's top", () => {
    const script = [el("action", "Rain."), el("action", abcd(37))];
    expect(rows(paginate(script, { linesPerPage: 3 }))).toEqual([
      ["0 Rain."],
      [`0 ${abcd(12)}`, `1 ${abcd(12)}`, `2 ${abcd(12)}`],
      ["0 abcd"],
    ]);
  });

  it("moves any other element on whole rather than split it", () => {
    const sentences = Array<string>(4).fill(`${abcd(12)}.`);
    const script = [el("action", "Rain."), el("general", sentences.join(" "))];
    expect(rows(paginate(script, { linesPerPage: 4 }))).toEqual([
      ["0 Rain."],
      sentences.map((sentence, row) => `${row} ${sentence}`),
    ]);
  });
});

describe("a transition stays with what comes before it", () => {
  it("takes the element before it onto the next page rather than start a page", () => {
    const script = [
      el("action", "Rain."),
      el("action", "The shutters bang against the stone wall of the lighthouse all night long"),
      el("transition", "CUT TO:"),
    ];
    expect(rows(paginate(script, { linesPerPage: 5 }))).toEqual([
      ["0 Rain."],
      [
        "0 The shutters bang against the stone wall of the lighthouse",
        "1 all night long",
        "3 CUT TO:",
      ],
    ]);
  });

  it("takes dual dialogue onto the next page rather than start a page", () => {
    const script = [
      el("action", "Rain."),
      el("character", "MAYA"),
      el("dialogue", "Left."),
      el("character", "TEO", { dual: true }),
      el("dialogue", "Right."),
      el("transition", "CUT TO:"),
    ];
    expect(rows(paginate(script, { linesPerPage: 5 }))).toEqual([
      ["0 Rain."],
      ["0 MAYA", "0 TEO", "1 Left.", "1 Right.", "3 CUT TO:"],
    ]);
  });

  it("does not split a speech that fits a page whole except at a sentence end", () => {
    const seven = abcd(7);
    const script = [el("character", "MAYA"), el("dialogue", abcd(21)), el("transition", "CUT TO:")];
    expect(rows(paginate(script, { linesPerPage: 4 }))).toEqual([
      ["0 MAYA", `1 ${seven}`, `2 ${seven}`, `3 ${seven}`],
      ["0 CUT TO:"],
    ]);
  });

  it("keeps room for a run of transitions", () => {
    const script = [
      el("action", "Rain."),
      el("action", "Wind."),
      el("transition", "CUT TO:"),
      el("transition", "FADE OUT."),
    ];
    expect(rows(paginate(script, { linesPerPage: 5 }))).toEqual([
      ["0 Rain."],
      ["0 Wind.", "2 CUT TO:", "4 FADE OUT."],
    ]);
  });

  it("keeps only the first of a run of transitions too long for a page", () => {
    const script = [
      el("action", "One."),
      ...Array.from({ length: 6 }, () => el("transition", "CUT TO:")),
    ];
    expect(rows(paginate(script, { linesPerPage: 6 }))).toEqual([
      ["0 One.", "2 CUT TO:"],
      ["0 CUT TO:", "2 CUT TO:"],
      ["0 CUT TO:", "2 CUT TO:", "4 CUT TO:"],
    ]);
  });

  it("keeps the rest of a split action with its transition", () => {
    const text = Array.from(
      { length: 8 },
      (_, i) => `Line ${i + 1} of the keeper's long log runs on to the harbour wall.`,
    ).join(" ");
    const pages = paginate([el("action", text), el("transition", "CUT TO:")], {
      linesPerPage: 4,
    });
    expect(
      rows(pages).map((page) => page.map((row) => row.split(" ").slice(0, 3).join(" "))),
    ).toEqual([
      ["0 Line 1", "1 Line 2", "2 Line 3", "3 Line 4"],
      ["0 Line 5", "1 Line 6"],
      ["0 Line 7", "1 Line 8", "3 CUT TO:"],
    ]);
  });
});

describe("a speech split across pages", () => {
  const dialogue =
    "Go home. I waited all night by the harbour wall. You never came, and the lamp went out at dawn.";

  it("ends with (MORE) below its last line and repeats the cue above the next page", () => {
    const script = [el("action", "Rain."), el("character", "MAYA"), el("dialogue", dialogue)];
    const pages = paginate(script, { linesPerPage: 5 });
    expect(rows(pages)).toEqual([
      [
        "0 Rain.",
        "2 MAYA",
        "3 Go home. I waited all night by the",
        "4 harbour wall.",
        "5 (MORE) <more>",
      ],
      ["-1 MAYA (CONT’D) <continued>", "0 You never came, and the lamp went", "1 out at dawn."],
    ]);
    expect(pages[0]?.lines[4]).toMatchObject({ x: 3.5, element: 2 });
    expect(pages[1]?.lines[0]).toMatchObject({ x: 3.5, element: 1, start: 0, end: 4 });
  });

  it("leaves at least two lines of a dialogue on each page", () => {
    const script = [
      el("action", "Rain."),
      el("character", "MAYA"),
      el("dialogue", "Go home now, you hear me? The lamp will hold."),
    ];
    expect(rows(paginate(script, { linesPerPage: 4 }))).toEqual([
      ["0 Rain."],
      ["0 MAYA", "1 Go home now, you hear me? The lamp", "2 will hold."],
    ]);
  });

  it("runs over pages at sentence ends", () => {
    const text =
      "The tide turns at six. The boat leaves at seven. The lamp goes out at eight. Then nobody will see us. Not even the old keeper. So we go tonight.";
    const script = [el("character", "MAYA"), el("dialogue", text)];
    expect(rows(paginate(script, { linesPerPage: 3 }))).toEqual([
      ["0 MAYA", "1 The tide turns at six. The boat", "2 leaves at seven.", "3 (MORE) <more>"],
      [
        "-1 MAYA (CONT’D) <continued>",
        "0 The lamp goes out at eight. Then",
        "1 nobody will see us. Not even the",
        "2 old keeper. So we go tonight.",
      ],
    ]);
  });

  it("splits at a line when longer than a page with no sentence end", () => {
    const seven = abcd(7);
    const five = abcd(5);
    const script = [el("character", "MAYA"), el("dialogue", abcd(33))];
    expect(rows(paginate(script, { linesPerPage: 3 }))).toEqual([
      ["0 MAYA", `1 ${seven}`, `2 ${seven}`, "3 (MORE) <more>"],
      ["-1 MAYA (CONT’D) <continued>", `0 ${seven}`, `1 ${seven}`, `2 ${five}`],
    ]);
  });

  it("keeps a three-line repeated cue below the page number and counts its body row", () => {
    const first = "THE HARBOUR MASTER OF THE OLD TOWN";
    const second = "AND CAPTAIN OF THE COASTAL WATCH";
    const third = "WHO LIVES ABOVE THE WHARF";
    const words = abcd(7);
    const script = [
      el("character", `${first}\n${second}\n${third}`),
      el("dialogue", Array(7).fill(words).join(" ")),
    ];
    const pages = rows(paginate(script, { linesPerPage: 5 }));
    expect(pages[1]).toEqual([
      `-2 ${first} <continued>`,
      `-1 ${second} <continued>`,
      `0 ${third} (CONT’D) <continued>`,
      `1 ${words}`,
      `2 ${words}`,
      `3 ${words}`,
      `4 ${words}`,
      "5 (MORE) <more>",
    ]);
    expect(pages[2]?.at(-1)).toBe(`1 ${words}`);
  });

  it("moves whole when its dialogue has no sentence end to split at", () => {
    const text =
      "I waited all night by the harbour wall and you never came and the lamp went out at dawn";
    const script = [el("action", "Rain."), el("character", "MAYA"), el("dialogue", text)];
    expect(rows(paginate(script, { linesPerPage: 5 }))).toEqual([
      ["0 Rain."],
      [
        "0 MAYA",
        "1 I waited all night by the harbour",
        "2 wall and you never came and the",
        "3 lamp went out at dawn",
      ],
    ]);
  });

  it("may end a page after a parenthetical, with two lines of dialogue above (MORE)", () => {
    const script = [
      el("action", "Rain."),
      el("character", "MAYA"),
      el("dialogue", "I have waited by this window every night since the boat went out."),
      el("parenthetical", "(beat)"),
      el("dialogue", "Go home now, you hear me? The lamp will hold."),
    ];
    expect(rows(paginate(script, { linesPerPage: 6 }))).toEqual([
      [
        "0 Rain.",
        "2 MAYA",
        "3 I have waited by this window every",
        "4 night since the boat went out.",
        "5 (beat)",
        "6 (MORE) <more>",
      ],
      ["-1 MAYA (CONT’D) <continued>", "0 Go home now, you hear me? The lamp", "1 will hold."],
    ]);
  });

  it("does not end a page with only one line of dialogue above (MORE)", () => {
    const script = [
      el("action", "Rain."),
      el("character", "MAYA"),
      el("dialogue", "Go."),
      el("parenthetical", "(beat)"),
      el("dialogue", "Then go."),
    ];
    expect(rows(paginate(script, { linesPerPage: 5 }))).toEqual([
      ["0 Rain."],
      ["0 MAYA", "1 Go.", "2 (beat)", "3 Then go."],
    ]);
  });

  it("never leaves a cue alone at a page's foot", () => {
    const script = [
      el("action", "Rain."),
      el("action", "Wind."),
      el("character", "MAYA"),
      el("dialogue", "Go."),
    ];
    expect(rows(paginate(script, { linesPerPage: 4 }))).toEqual([
      ["0 Rain.", "2 Wind."],
      ["0 MAYA", "1 Go."],
    ]);
  });

  it.each([
    ["Maya (cont'd)", "MAYA (CONT'D)"],
    ["MAYA (CONT’D)", "MAYA (CONT’D)"],
  ])("repeats %s, which already says it, as it is", (cue, printed) => {
    const script = [el("action", "Rain."), el("character", cue), el("dialogue", dialogue)];
    expect(rows(paginate(script, { linesPerPage: 5 }))[1]?.[0]).toBe(`-1 ${printed} <continued>`);
  });
});

describe("separate speeches", () => {
  it.each([1, 2])("fits a returning speaker unchanged after %i Action elements", (actions) => {
    const name = "THE HARBOUR MASTER'S YOUNGER SON";
    const script = [
      el("character", name),
      el("dialogue", "Hello?"),
      ...Array.from({ length: actions }, () => el("action", "He waits.")),
      el("character", name),
      el("dialogue", "Again."),
    ];
    const cueRow = 3 + 2 * actions;
    const pages = rows(paginate(script, { linesPerPage: cueRow + 2 }));
    expect(pages).toHaveLength(1);
    expect(pages[0]?.slice(-2)).toEqual([`${cueRow} ${name}`, `${cueRow + 1} Again.`]);
  });
});

describe("a centred cue", () => {
  it("centres the whole cue, including an authored extension", () => {
    const script = [
      el("character", "Maya", { centred: true }),
      el("dialogue", "Hello?"),
      el("action", "She turns."),
      el("character", "Maya (cont’d)", { centred: true }),
      el("dialogue", "Again."),
    ];
    const cues = paginate(script)[0]?.lines.filter((line) => line.element % 3 === 0);
    expect(cues?.map((line) => [line.element, line.x])).toEqual([
      [0, 5.175],
      [3, 4.725],
    ]);
  });
});

describe("dual dialogue", () => {
  it("sets the two speeches side by side from the same row", () => {
    const script = [
      el("character", "MAYA"),
      el("dialogue", "Left."),
      el("character", "TOMÁS", { dual: true }),
      el("dialogue", "Right."),
    ];
    const lines = paginate(script)[0]?.lines.map((line) => [
      line.row,
      line.x,
      line.text,
      line.column,
    ]);
    expect(lines).toEqual([
      [0, 2.7375, "MAYA", "left"],
      [0, 5.8125, "TOMÁS", "right"],
      [1, 1.5, "Left.", "left"],
      [1, 4.625, "Right.", "right"],
    ]);
  });

  it("stacks a speech that follows another without the dual mark", () => {
    const script = [
      el("character", "MAYA"),
      el("dialogue", "Left."),
      el("character", "TEO"),
      el("dialogue", "Right."),
    ];
    expect(rows(paginate(script))).toEqual([["0 MAYA", "1 Left.", "3 TEO", "4 Right."]]);
  });

  it("fits a returning cue and its dialogue in the same rows as the other column", () => {
    const left = "THE NIGHT WATCHMAN";
    const right = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
    const script = [
      el("character", left),
      el("dialogue", "Hello?"),
      el("action", "He waits."),
      el("character", left),
      el("dialogue", "Left."),
      el("character", right, { dual: true }),
      el("dialogue", "Right."),
    ];
    const lines = paginate(script)[0]?.lines.filter((line) => line.column);
    expect(lines?.map(({ row, x, text, start, end }) => [row, x, text, start, end])).toEqual([
      [5, 2.0375, left, 0, 18],
      [5, 4.7625, right, 0, 26],
      [6, 1.5, "Left.", 0, 5],
      [6, 4.625, "Right.", 0, 6],
    ]);
  });
});

describe("a layout cache kept between runs", () => {
  it("paginates an edited script as a fresh run does", () => {
    let script = featureScript(30);
    const layouts = new LayoutCache();
    paginate(script, { layouts });
    for (const [index, change] of [
      [3, (text: string) => `${text} And the tide comes in again over the wall.`],
      [10, (text: string) => text.slice(0, 5)],
      [11, (text: string) => text.toUpperCase()],
      [40, () => ""],
    ] as const) {
      script = script.map((element, i) =>
        i === index ? { ...element, text: change(element.text) } : element,
      );
      expect(paginate(script, { layouts })).toEqual(paginate(script));
    }
  });
});
