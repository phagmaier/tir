// Worked examples for each pagination rule, using short pages so each rule
// shows in a few lines. Rows count down from the top margin; dialogue wraps
// at 35 characters and action at 60 (findings, the table).
import { describe, expect, it } from "vitest";
import { featureScript } from "./fixtures/scripts.ts";
import { LayoutCache } from "./layout.ts";
import type { Element, ElementType } from "./model.ts";
import { automaticContinueds, type Page, pageLabel, paginate } from "./paginate.ts";

const el = (type: ElementType, text: string, more: Partial<Element> = {}): Element => ({
  type,
  text,
  ...more,
});
const rows = (pages: Page[]) =>
  pages.map((page) =>
    page.lines.map(
      (line) => `${line.row} ${line.text}${line.kind === "element" ? "" : ` <${line.kind}>`}`,
    ),
  );

describe("filling pages", () => {
  it("drops an element's space before at the top of a page", () => {
    const script = ["One.", "Two.", "Three.", "Four."].map((text) => el("action", text));
    // Rows 0, 2, 4; "Four." would need rows 5 and 6 of a 6-row page.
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
});

describe("scene headings and shots stay with what follows", () => {
  const before = [el("action", "One."), el("action", "Two.")];

  it.each<ElementType>(["sceneHeading", "shot"])("a %s at a page's foot moves on", (type) => {
    // The heading fits at row 5 of 6, but its action would not.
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
    // On a 7-row page the heading fits at row 3 and the start of what
    // follows at row 5, but "CUT TO:" would need row 7 or 8. What follows
    // moves on to keep it, so the heading moves on with it.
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
    // On an 8-row page the heading (row 3) and what follows it (row 6)
    // fit, but that element's action would need row 8.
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
    // The shot (row 3) keeps room for the heading's row 6 alone, so it stays
    // when the heading moves on with its action (findings, "Pagination").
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
    // Four rows: heading, gap, then either two action lines (12 words each)
    // or a cue and one line of dialogue (seven words). Neither has punctuation.
    const actionLine = Array(12).fill("abcd").join(" ");
    const dialogueLine = Array(7).fill("abcd").join(" ");
    const after =
      kind === "action"
        ? [el("action", `${`${actionLine} `.repeat(4)}abcd`)]
        : [el("character", "MAYA"), el("dialogue", Array(4).fill(dialogueLine).join(" "))];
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
    // Thirty headings, three rows apart, then "Two.". From heading 13 the
    // rest takes rows 0 to 53, a page, so it moves on whole; the twelve
    // before it, whose runs no page holds, stay at rows 3 to 36.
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
});

describe("action splits only at a sentence end, leaving two lines a side", () => {
  // At 61 characters a line this wraps as "The keeper climbs the spiral stair.
  // At the top the lamp room" (60), "is dark and cold. The glass is cracked
  // across and the wind" (58), "comes through it like a voice." (30).
  const long =
    "The keeper climbs the spiral stair. At the top the lamp room is dark and cold. The glass is cracked across and the wind comes through it like a voice.";

  it("puts what fits on this page and wraps the rest afresh on the next", () => {
    // After "Rain." two rows remain: "stair." would leave one line (too few),
    // "cold." leaves two on each page.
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
    // "the glass is cracked across and the lamp room is dark and" (57), then "cold all night".
    const text = "the glass is cracked across and the lamp room is dark and cold all night";
    expect(
      rows(paginate([el("action", "Rain."), el("action", text)], { linesPerPage: 3 })),
    ).toEqual([
      ["0 Rain."],
      ["0 the glass is cracked across and the lamp room is dark and", "1 cold all night"],
    ]);
  });

  it("splits an action longer than a page at a line, even leaving one", () => {
    // 25 four-letter words: 12, 12 and 1 to a line. It has to split somewhere.
    const text = Array(25).fill("abcd").join(" ");
    const twelve = Array(12).fill("abcd").join(" ");
    expect(rows(paginate([el("action", text)], { linesPerPage: 2 }))).toEqual([
      [`0 ${twelve}`, `1 ${twelve}`],
      ["0 abcd"],
    ]);
  });
});

describe("a transition stays with what comes before it", () => {
  it("takes the element before it onto the next page rather than start a page", () => {
    // "The shutters bang against the stone wall of the lighthouse" (58) and
    // "all night long": it fits rows 2 and 3, but "CUT TO:" would then start
    // the next page.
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
    // The two speeches fit rows 2 and 3, but "CUT TO:" would need row 5.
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
    // 21 four-letter words wrap seven to a line. The cue and three lines
    // fill a 4-row page, so "CUT TO:" must start the next.
    const seven = Array(7).fill("abcd").join(" ");
    const script = [
      el("character", "MAYA"),
      el("dialogue", Array(21).fill("abcd").join(" ")),
      el("transition", "CUT TO:"),
    ];
    expect(rows(paginate(script, { linesPerPage: 4 }))).toEqual([
      ["0 MAYA", `1 ${seven}`, `2 ${seven}`, `3 ${seven}`],
      ["0 CUT TO:"],
    ]);
  });

  it("keeps room for a run of transitions", () => {
    // "Wind." fits row 2 and "CUT TO:" row 4, but "FADE OUT." would need row 6.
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
    // Six transitions take twelve rows of a 6-row page. While the rest of
    // the run with what is before it would fill more than a page, that
    // keeps room for the next transition alone; from the fourth, the rest
    // fits a page and moves on whole.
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
    // Eight sentences of 60 characters, a line each. Four fill page 1; the
    // other four would fill page 2 and leave "CUT TO:" to start page 3, so
    // that action splits again and its last two lines go on with it.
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
  // Wrapped at 35: "Go home. I waited all night by the" (34),
  // "harbour wall. You never came, and" (33), "the lamp went out at dawn." (26).
  const dialogue =
    "Go home. I waited all night by the harbour wall. You never came, and the lamp went out at dawn.";

  it("ends with (MORE) below its last line and repeats the cue above the next page", () => {
    const script = [el("action", "Rain."), el("character", "MAYA"), el("dialogue", dialogue)];
    // After "Rain." 4 rows remain: the space before, the cue and two lines,
    // so the speech breaks after "wall."; (MORE) takes the row below and the
    // repeated cue the row above the next page, neither counting. The rest
    // wraps afresh: "You never came, and the lamp went" (33), "out at dawn.".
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
    // "Go home now, you hear me? The lamp" (34), "will hold.": splitting after
    // "me?" would leave one line each side, so the speech moves on.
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
    // A page holds the cue and two lines with (MORE) below; the next holds
    // three, its cue above. "six." would leave one line; "seven." leaves two.
    const text =
      "The tide turns at six. The boat leaves at seven. The lamp goes out at eight. Then nobody will see us. Not even the old keeper. So we go tonight.";
    const script = [el("character", "MAYA"), el("dialogue", text)];
    expect(rows(paginate(script, { linesPerPage: 3 }))).toEqual([
      // "The tide turns at six. The boat" (31) and "leaves at seven.".
      ["0 MAYA", "1 The tide turns at six. The boat", "2 leaves at seven.", "3 (MORE) <more>"],
      [
        "-1 MAYA (CONT’D) <continued>",
        // "The lamp goes out at eight. Then" (32), "nobody will see us. Not even the"
        // (32), "old keeper. So we go tonight." (29).
        "0 The lamp goes out at eight. Then",
        "1 nobody will see us. Not even the",
        "2 old keeper. So we go tonight.",
      ],
    ]);
  });

  it("splits at a line when longer than a page with no sentence end", () => {
    // 33 four-letter words, seven to a 35-character line: 7, 7, 7, 7 and 5.
    // The first page holds the cue and two lines; the rest, wrapped afresh to
    // 7, 7 and 5, fits the next page under the cue repeated above it.
    const seven = Array(7).fill("abcd").join(" ");
    const five = Array(5).fill("abcd").join(" ");
    const script = [el("character", "MAYA"), el("dialogue", Array(33).fill("abcd").join(" "))];
    expect(rows(paginate(script, { linesPerPage: 3 }))).toEqual([
      ["0 MAYA", `1 ${seven}`, `2 ${seven}`, "3 (MORE) <more>"],
      ["-1 MAYA (CONT’D) <continued>", `0 ${seven}`, `1 ${seven}`, `2 ${five}`],
    ]);
  });

  it("keeps a three-line repeated cue below the page number and counts its body row", () => {
    const first = "THE HARBOUR MASTER OF THE OLD TOWN";
    const second = "AND CAPTAIN OF THE COASTAL WATCH";
    const third = "WHO LIVES ABOVE THE WHARF";
    const words = Array(7).fill("abcd").join(" ");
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
    // "I waited all night by the harbour" (33), "wall and you never came and the"
    // (31), "lamp went out at dawn" (21): no room for all three after "Rain.".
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
    // "I have waited by this window every" (34), "night since the boat went out."
    // (one sentence), then "(beat)": the page fills there, so (MORE) follows it.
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
});

describe("automatic (CONT'D)", () => {
  it("marks a speaker who returns after action", () => {
    const script = [
      el("character", "MAYA (V.O.)"),
      el("dialogue", "Hello?"),
      el("action", "She turns."),
      el("character", "Maya"),
      el("dialogue", "Again."),
    ];
    expect(automaticContinueds(script)).toEqual(new Set([3]));
    expect(rows(paginate(script))[0]?.[3]).toBe("5 MAYA (CONT’D)");
  });

  it.each([
    ["another speaker came between", ["MAYA", "Hi.", "TOMÁS", "Yo.", "action", "MAYA", "Again."]],
    ["a scene heading came between", ["MAYA", "Hi.", "heading", "MAYA", "Again."]],
    ["nothing came between", ["MAYA", "Hi.", "MAYA", "Again."]],
    ["the cue already says so", ["MAYA", "Hi.", "action", "MAYA (CONT'D)", "Again."]],
  ])("is not added when %s", (_why, items) => {
    const script = items.map((text) =>
      text === "action"
        ? el("action", "She turns.")
        : text === "heading"
          ? el("sceneHeading", "INT. LAMP ROOM - NIGHT")
          : /^[A-ZÁ (').]+$/.test(text)
            ? el("character", text)
            : el("dialogue", text),
    );
    expect(automaticContinueds(script)).toEqual(new Set());
  });
});

describe("a centred cue", () => {
  it("is centred between the cue's indents, its automatic (CONT'D) included", () => {
    // "MAYA" is 0.4 in wide: (3.5 + 7.25 - 0.4) / 2 = 5.175 in. With
    // " (CONT’D)" it is 13 characters, 1.3 in: (3.5 + 7.25 - 1.3) / 2 = 4.725 in.
    const script = [
      el("character", "Maya", { centred: true }),
      el("dialogue", "Hello?"),
      el("action", "She turns."),
      el("character", "Maya", { centred: true }),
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
    // Each cue centred in its column; dialogue at 1.5 and 4.625 in.
    expect(lines).toEqual([
      [0, 2.7375, "MAYA", "left"],
      [0, 5.8125, "TOMÁS", "right"],
      [1, 1.5, "Left.", "left"],
      [1, 4.625, "Right.", "right"],
    ]);
  });

  it("centres a cue on its name, adding an automatic (CONT'D) after it", () => {
    // MAYA returns after action beside TEO. "MAYA" is 0.4 in wide in the
    // left column's 2.875 in: 1.5 + (2.875 - 0.4) / 2 = 2.7375 in, whatever
    // follows it (findings, "Dual dialogue").
    const script = [
      el("character", "MAYA"),
      el("dialogue", "Hello?"),
      el("action", "She turns."),
      el("character", "MAYA"),
      el("dialogue", "Left."),
      el("character", "TEO", { dual: true }),
      el("dialogue", "Right."),
    ];
    expect(paginate(script)[0]?.lines.find((line) => line.element === 3)).toMatchObject({
      text: "MAYA (CONT’D)",
      x: 2.7375,
      column: "left",
    });
  });

  it("wraps an automatic (CONT'D) before it enters the other column", () => {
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
    // The 18-cell name starts at 2.0375 in. Adding nine cells would end
    // at 4.7375, inside the right column (which starts at 4.625 in).
    const lines = paginate(script)[0]?.lines.filter((line) => line.column);
    expect(lines?.map(({ row, x, text, start, end }) => [row, x, text, start, end])).toEqual([
      [5, 2.0375, left, 0, 18],
      [5, 4.7625, right, 0, 26],
      [6, 2.5375, "(CONT’D)", 18, 18],
      [6, 4.625, "Right.", 0, 6],
      [7, 1.5, "Left.", 0, 5],
    ]);
  });
});

describe("a layout cache kept between runs", () => {
  it("paginates an edited script as a fresh run does", () => {
    let script = featureScript(30);
    const layouts = new LayoutCache();
    paginate(script, { layouts });
    // Lengthen, shorten and retype elements so lines and page breaks move.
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
