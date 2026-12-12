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
} from "../../src/core/fixtures/scripts.ts";
import { CHARS_PER_INCH, LINE_PT, PAGE, POINTS_PER_INCH } from "../../src/core/format.ts";
import { compareLocally } from "./compare.ts";
import type { PdfText, Run } from "./pdf-text.ts";
import { rebuild } from "./rebuild.ts";
import type { Rebuilt } from "./rebuilt.ts";

const CELL_PT = POINTS_PER_INCH / CHARS_PER_INCH;
const FIRST_BASELINE = 711;
const ACTION = 15;
const DIALOGUE = 25;
const UNHUNG_PAREN = 30;
const HUNG_PAREN = 29;
const CUE = 35;
const DIALOGUE_CELLS = 35;
const RIGHT_MARGIN = 77;
const LEFT_COLUMN_CENTRE_PT = 211.5;
const RIGHT_COLUMN_CENTRE_PT = 436.5;

const atPoint = (row: number, x: number, text: string): Run => ({
  text,
  x,
  y: FIRST_BASELINE - row * LINE_PT,
});
const at = (row: number, col: number, text: string): Run => atPoint(row, col * CELL_PT, text);
const touching = (row: number, col: number, ...parts: string[]): Run[] =>
  parts.map((text, i) => at(row, col + parts.slice(0, i).join("").length, text));
const aRunPerWord = (row: number, col: number, text: string): Run[] =>
  [...text.matchAll(/\S+/g)].map((word) => at(row, col + word.index, word[0]));
const centredOn = (centre: number, row: number, text: string, centred = text): Run =>
  atPoint(row, centre - (centred.length * CELL_PT) / 2, text);

const pdfOf = (...pages: Run[][]): PdfText => ({
  producer: "Final Draft",
  creator: null,
  pages: pages.map((runs) => ({ height: PAGE.heightIn * POINTS_PER_INCH, runs })),
});
const read = (...pages: Run[][]): Rebuilt => rebuild(pdfOf(...pages));

const LAMP_ROOM = at(0, ACTION, "INT. LAMP ROOM - NIGHT");
const lampRoom = heading("INT. LAMP ROOM - NIGHT");
const mayaSays = (...lines: string[]): Run[] => [
  LAMP_ROOM,
  at(2, CUE, "MAYA"),
  ...lines.map((text, i) => at(3 + i, DIALOGUE, text)),
];

describe("a row's runs", () => {
  it("joins a word split across runs", () => {
    expect(read([LAMP_ROOM, ...touching(2, CUE, "MA", "YA")]).elements).toEqual([
      lampRoom,
      cue("MAYA"),
    ]);
  });

  it("reads ligatures as their letters", () => {
    expect(read(mayaSays("Too ﬁne.")).elements[2]).toEqual(dialogue("Too fine."));
  });

  it("reads text printed twice over itself once", () => {
    const twice = [...touching(3, DIALOGUE, "Too ", "fine."), at(3, DIALOGUE, "Too ")];
    expect(read([LAMP_ROOM, at(2, CUE, "MAYA"), ...twice]).elements[2]).toEqual(
      dialogue("Too fine."),
    );
  });

  it("puts one space between styled runs set less than a cell apart, and none where they touch", () => {
    const [bean, fine] = ["Some drills with Bean?", "Fine"];
    const beanEnds = DIALOGUE * CELL_PT + bean.length * CELL_PT;
    const fineStarts = beanEnds + 2.6;
    const styled = [
      at(3, DIALOGUE, bean),
      atPoint(3, fineStarts, fine),
      atPoint(3, fineStarts + fine.length * CELL_PT, ". But we"),
    ];
    expect(read([LAMP_ROOM, at(2, CUE, "MAYA"), ...styled]).elements[2]).toEqual(
      dialogue("Some drills with Bean? Fine. But we"),
    );
  });

  it("reads runs whose baselines differ by under 2 pt as one row", () => {
    const raised = { ...at(2, ACTION + 5, "falls."), y: FIRST_BASELINE - 2 * LINE_PT + 1.5 };
    expect(read([LAMP_ROOM, at(2, ACTION, "Rain"), raised]).elements).toEqual([
      lampRoom,
      action("Rain falls."),
    ]);
  });
});

describe("what sits outside the script", () => {
  it("reads a page number beside header text, and the cue repeated above the first line", () => {
    const rebuilt = read(
      [LAMP_ROOM, at(2, CUE, "MAYA"), at(3, DIALOGUE, "One.")],
      [
        at(-3, 30, "Blue Revision"),
        at(-2, 70, "2."),
        at(-1, CUE, "MAYA (CONT’D)"),
        at(0, DIALOGUE, "Two."),
      ],
    );
    expect(rebuilt.labels).toEqual([null, "2."]);
    expect(rebuilt.pages[1]?.[0]).toMatchObject({ row: -1, read: "repeated cue" });
  });

  it("takes no page number from the left of the header", () => {
    expect(read([at(-3, ACTION, "12"), LAMP_ROOM])).toMatchObject({
      labels: [null],
      elements: [lampRoom],
    });
  });

  it("drops the scene number inside a heading's right margin, and counts it", () => {
    const rebuilt = read([LAMP_ROOM, at(0, 72, "12A"), at(2, ACTION, "Rain.")]);
    expect(rebuilt.elements).toEqual([lampRoom, action("Rain.")]);
    expect(rebuilt.found.marks).toBe(1);
  });

  it("drops the scene number of a heading indented a column or two, which together look centred", () => {
    for (const spaces of [1, 2]) {
      const indented = `${" ".repeat(spaces)}INT. LAMP ROOM - NIGHT`;
      const rebuilt = read([at(0, ACTION, indented), at(0, 72, "12A"), at(2, ACTION, "Rain.")]);
      expect(rebuilt.elements).toEqual([heading(indented), action("Rain.")]);
      expect(rebuilt.found.marks).toBe(1);
    }
  });

  it("takes the last word at the right as the page number, beside draft text in its row", () => {
    const header = [at(-3, 50, "Blue Draft"), at(-3, 70, "3A.")];
    expect(read([...header, LAMP_ROOM]).labels).toEqual(["3A."]);
  });

  it("sets numbered CONTINUEDs aside", () => {
    const rebuilt = read(
      [LAMP_ROOM, at(2, ACTION, "Rain.")],
      [at(-2, ACTION, "CONTINUED: (2)"), at(0, ACTION, "Wind.")],
    );
    expect(rebuilt.found.continueds).toBe(1);
    expect(rebuilt.elements.map((element) => element.text).join(" ")).toBe(
      "INT. LAMP ROOM - NIGHT Rain. Wind.",
    );
  });

  it("notes a row wholly in the margin rather than dropping it as a mark", () => {
    const rebuilt = read([LAMP_ROOM, at(2, ACTION, "Rain."), at(4, RIGHT_MARGIN, "*")]);
    expect(rebuilt.found.marks).toBe(0);
    expect(rebuilt.notes).toEqual([
      { page: 1, text: 'line at 7.7 in not recognised, read as action: "*"' },
    ]);
  });

  it("reads a PDF printed with every line a few points right as if it were not, and notes it", () => {
    const shifted = (points: number) =>
      mayaSays("One.", "Two.").map((run) => ({ ...run, x: run.x + points }));
    const rebuilt = read(shifted(5));
    expect(rebuilt.elements).toEqual([lampRoom, cue("MAYA"), dialogue("One.\nTwo.")]);
    expect(rebuilt.notes).toEqual([
      { page: 1, text: "text sits 5 pt right of Final Draft's margins; read as if it did not" },
    ]);
    expect(read(shifted(1)).notes).toEqual([]);
  });

  it("lists its notes in page order", () => {
    const shift = (run: Run) => ({ ...run, x: run.x + 5 });
    const rebuilt = read(
      [LAMP_ROOM, at(2, ACTION, "Rain.")].map(shift),
      [at(0, ACTION, "EXT. QUAY - DAY"), at(2, 42, "Odd")].map(shift),
    );
    expect(rebuilt.notes.map((note) => note.page)).toEqual([1, 2]);
  });
});

describe("the title page", () => {
  const centred = (row: number, text: string) => centredOn(4.25 * POINTS_PER_INCH, row, text);

  it("is a first page with two centred lines", () => {
    const rebuilt = read([centred(20, "SALT LINE"), centred(22, "Written by")], [LAMP_ROOM]);
    expect(rebuilt).toMatchObject({ titlePage: true, elements: [lampRoom] });
  });

  it("is not one centred line, a page mostly of other lines, or a page with a scene heading", () => {
    const title = [centred(20, "SALT LINE"), centred(22, "Written by")];
    const lines = [0, 2, 4].map((row) => at(row, ACTION, "Rain falls on the quay."));
    expect(read([centred(20, "SALT LINE")]).titlePage).toBe(false);
    expect(read([...lines, ...title]).titlePage).toBe(false);
    expect(read([LAMP_ROOM, ...title]).titlePage).toBe(false);
  });
});

describe("a line's indent", () => {
  it("reads a parenthetical whose bracket the template does not hang, only in a speech", () => {
    expect(
      read([
        LAMP_ROOM,
        at(2, CUE, "MAYA"),
        at(3, UNHUNG_PAREN, "(low)"),
        at(4, DIALOGUE, "Two boats."),
      ]).elements,
    ).toEqual([lampRoom, cue("MAYA"), paren("(low)"), dialogue("Two boats.")]);
    expect(read([LAMP_ROOM, at(2, UNHUNG_PAREN, "(low)")])).toMatchObject({
      elements: [lampRoom, action("(low)")],
      notes: [{ page: 1, text: 'line at 3.0 in not recognised, read as action: "(low)"' }],
    });
  });

  it("keeps up to two leading spaces the writer typed", () => {
    expect(
      read([
        LAMP_ROOM,
        at(2, ACTION + 2, "Rain."),
        at(4, CUE, "MAYA"),
        at(5, DIALOGUE + 1, "Two boats."),
      ]).elements,
    ).toEqual([lampRoom, action("  Rain."), cue("MAYA"), dialogue(" Two boats.")]);
  });

  it("notes a third leading space as an indent it does not know", () => {
    expect(read([LAMP_ROOM, at(2, ACTION + 3, "Rain.")]).notes).toEqual([
      { page: 1, text: 'line at 1.8 in not recognised, read as action: "Rain."' },
    ]);
  });

  it("recognises centred action without a note", () => {
    const rebuilt = read([LAMP_ROOM, at(2, 42, "THE END")]);
    expect(rebuilt.elements[1]).toEqual(action("THE END", { centred: true }));
    expect(rebuilt.notes).toEqual([]);
  });

  it("reads a line directly under a cue or speech at the action indent as General", () => {
    expect(
      read([LAMP_ROOM, at(2, CUE, "MAYA"), at(3, ACTION, "The lamp turns.")]).elements.at(-1),
    ).toEqual(general("The lamp turns."));
    expect(
      read([...mayaSays("Two boats."), at(4, ACTION, "The lamp turns.")]).elements.at(-1),
    ).toEqual(general("The lamp turns."));
  });

  it("reads capitals after two blank rows as a shot", () => {
    expect(read([LAMP_ROOM, at(3, ACTION, "CLOSE ON THE LAMP")]).elements[1]).toEqual(
      shot("CLOSE ON THE LAMP"),
    );
  });

  it("notes capitals at the top of a later page, which may be a shot", () => {
    const note = (page: number, text: string) => ({
      page,
      text: `"${text}" at the top is read as action; it may be a shot`,
    });
    const pageOne = [at(0, ACTION, "FADE IN:"), at(2, ACTION, "EXT. QUAY - DAY")];
    expect(read(pageOne, [at(0, ACTION, "THE LAMP")]).notes).toEqual([note(2, "THE LAMP")]);
    expect(read(pageOne, [at(0, ACTION, "The lamp.")]).notes).toEqual([]);
    expect(read(pageOne, [at(0, ACTION, "***")]).notes).toEqual([]);
  });

  it("reports an indent it does not know rather than guessing silently", () => {
    expect(read([LAMP_ROOM, at(2, ACTION, "Rain."), at(4, 42, "Odd")]).notes).toEqual([
      { page: 1, text: 'line at 4.2 in not recognised, read as action: "Odd"' },
    ]);
  });

  it("sets (MORE) aside up to a column off the cue's indent", () => {
    for (const column of [CUE - 1, CUE + 1]) {
      const rebuilt = read([...mayaSays("Two boats."), at(4, column, "(MORE)")]);
      expect(rebuilt.found.mores).toBe(1);
      expect(rebuilt.elements).toEqual([lampRoom, cue("MAYA"), dialogue("Two boats.")]);
    }
  });
});

describe("blank rows", () => {
  const gapOf = (blank: number) =>
    read([LAMP_ROOM, at(2, ACTION, "Rain."), at(3 + blank, ACTION, "Wind.")]);
  const empty = general("");

  it("become empty General elements beyond an element's space before, up to three", () => {
    expect(gapOf(1).elements).toEqual([lampRoom, action("Rain."), action("Wind.")]);
    expect(gapOf(4).elements).toEqual([
      lampRoom,
      action("Rain."),
      empty,
      empty,
      empty,
      action("Wind."),
    ]);
    expect(gapOf(4).found.emptyLines).toBe(3);
    expect(gapOf(5).found.emptyLines).toBe(0);
  });

  it("leave a page out of the comparison from four on, where an image may be", () => {
    expect(gapOf(3)).toMatchObject({ unreadable: new Set(), notes: [] });
    expect(gapOf(4)).toMatchObject({
      unreadable: new Set([1]),
      notes: [
        {
          page: 1,
          text: "4 blank rows inside the page, perhaps an image: left out of the page-by-page comparison",
        },
      ],
    });
  });
});

describe("wrapped and broken lines", () => {
  it("join as one line when the next word would not have fitted, and as a break when it would", () => {
    expect(read(mayaSays("The boats come in on the night tide", "again.")).elements[2]).toEqual(
      dialogue("The boats come in on the night tide again."),
    );
    expect(read(mayaSays("Two boats.", "Again.")).elements[2]).toEqual(
      dialogue("Two boats.\nAgain."),
    );
  });

  it("rejoin a word broken after its hyphen, unless it would have fitted whole", () => {
    const fullLine = "I always told you that about well-";
    expect(read(mayaSays(fullLine, "known boats.")).elements[2]).toEqual(
      dialogue(`${fullLine}known boats.`),
    );
    expect(read(mayaSays("I said it was a well-", "known thing.")).elements[2]).toEqual(
      dialogue("I said it was a well- known thing."),
    );
  });

  it("put a space after a hyphen before a capital, which starts a word of its own", () => {
    const fullLine = "I always told you that about well-";
    expect(read(mayaSays(fullLine, "Known boats.")).elements[2]).toEqual(
      dialogue(`${fullLine} Known boats.`),
    );
  });

  it("rejoin a hyphen with a space when the whole word would just have filled the line", () => {
    const brokenLine = "I always told you about a salt-";
    const filling = "x".repeat(DIALOGUE_CELLS - brokenLine.length);
    expect(read(mayaSays(brokenLine, filling)).elements[2]).toEqual(
      dialogue(`${brokenLine} ${filling}`),
    );
    expect(read(mayaSays(brokenLine, `${filling}x`)).elements[2]).toEqual(
      dialogue(`${brokenLine}${filling}x`),
    );
  });

  it("take a hyphen standing alone for a dash, not a broken word", () => {
    expect(read(mayaSays("Wait -", "what?")).elements[2]).toEqual(dialogue("Wait -\nwhat?"));
  });

  it("join a heading or shot that wraps", () => {
    const longHeading = "INT. LAMP ROOM AT THE TOP OF THE OLD HARBOUR LIGHTHOUSE -";
    const longShot = "CLOSE ON THE LAMP AS IT TURNS OVER THE OLD HARBOUR WALL AND";
    expect(
      read([
        at(0, ACTION, longHeading),
        at(1, ACTION, "LATER"),
        at(4, ACTION, longShot),
        at(5, ACTION, "THE BOATS"),
      ]).elements,
    ).toEqual([heading(`${longHeading} LATER`), shot(`${longShot} THE BOATS`)]);
  });

  it("leave a line that would have fitted on the heading above it as General", () => {
    expect(read([LAMP_ROOM, at(1, ACTION, "LATER")]).elements).toEqual([
      lampRoom,
      general("LATER"),
    ]);
  });

  it("read a transition that wraps as one, and two set together as two", () => {
    expect(
      read([LAMP_ROOM, at(2, 55, "SMASH CUT TO THE"), at(3, 66, "LAMP:")]).elements[1],
    ).toEqual(transition("SMASH CUT TO THE LAMP:"));
    expect(read([LAMP_ROOM, at(2, 64, "CUT TO:"), at(3, 64, "CUT TO:")]).elements.slice(1)).toEqual(
      [transition("CUT TO:"), transition("CUT TO:")],
    );
  });

  it("end a parenthetical at its closing bracket", () => {
    expect(
      read([
        LAMP_ROOM,
        at(2, CUE, "MAYA"),
        at(3, HUNG_PAREN, "(to the gulls, not at all"),
        at(4, UNHUNG_PAREN, "unkindly)"),
        at(5, HUNG_PAREN, "(then to Isla)"),
        at(6, DIALOGUE, "Go home."),
      ]).elements.slice(2),
    ).toEqual([
      paren("(to the gulls, not at all unkindly)"),
      paren("(then to Isla)"),
      dialogue("Go home."),
    ]);
  });
});

describe("dual dialogue", () => {
  const left = (row: number, text: string) => at(row, ACTION, text);
  const rightAt = 4.625 * CHARS_PER_INCH;
  const right = (row: number, text: string) => at(row, rightAt, text);
  const leftCue = (text: string, centred = text) =>
    centredOn(LEFT_COLUMN_CENTRE_PT, 2, text, centred);
  const rightCue = (text: string, centred = text) =>
    centredOn(RIGHT_COLUMN_CENTRE_PT, 2, text, centred);
  const secondSpeaker = cue("TOMÁS", { dual: true });

  it("reads two cues centred in their columns, and each column's lines under its own", () => {
    expect(
      read([
        LAMP_ROOM,
        leftCue("MAYA"),
        rightCue("TOMÁS"),
        left(3, "Left."),
        right(3, "(over her, and to nobody"),
        right(4, "else)"),
        right(5, "Right."),
        right(6, "Then home."),
        at(8, ACTION, "They part."),
      ]).elements,
    ).toEqual([
      lampRoom,
      cue("MAYA"),
      dialogue("Left."),
      secondSpeaker,
      paren("(over her, and to nobody else)"),
      dialogue("Right.\nThen home."),
      action("They part."),
    ]);
  });

  it("finds a cue by its name alone, as (CONT'D) is added after centring", () => {
    expect(
      read([
        LAMP_ROOM,
        leftCue("MAYA (CONT’D)", "MAYA"),
        rightCue("TOMÁS"),
        left(3, "Left."),
        right(3, "Right."),
      ]).elements,
    ).toEqual([
      lampRoom,
      cue("MAYA (CONT’D)"),
      dialogue("Left."),
      secondSpeaker,
      dialogue("Right."),
    ]);
  });

  it("fits one more cell on a parenthetical's first line than on those after it", () => {
    const parenthetical = (...lines: string[]) =>
      read([
        LAMP_ROOM,
        leftCue("MAYA"),
        rightCue("TOMÁS"),
        left(3, "Left."),
        ...lines.map((text, i) => right(3 + i, text)),
      ]).elements.at(-1);
    expect(parenthetical("(over her and to the", "x)")).toEqual(paren("(over her and to the\nx)"));
    expect(parenthetical("(over her and to all of", "them and to the boat", "x)")).toEqual(
      paren("(over her and to all of them and to the boat x)"),
    );
  });

  it("starts a page at its left cue", () => {
    const toTop = (run: Run) => ({ ...run, y: run.y + 2 * LINE_PT });
    const dual = [leftCue("MAYA"), rightCue("TOMÁS"), left(3, "Left."), right(3, "Right.")];
    expect(read([LAMP_ROOM], dual.map(toTop)).starts[1]).toEqual({
      element: 1,
      offset: 0,
      text: "MAYA",
    });
  });

  it("keeps a gap inside one column's row in that column", () => {
    const wideGaps = [
      ...aRunPerWord(3, ACTION, "One.    Two."),
      ...aRunPerWord(4, rightAt, "Three.    Four."),
    ];
    expect(read([LAMP_ROOM, leftCue("MAYA"), rightCue("TOMÁS"), ...wideGaps]).elements).toEqual([
      lampRoom,
      cue("MAYA"),
      dialogue("One.    Two."),
      secondSpeaker,
      dialogue("Three.    Four."),
    ]);
  });

  it("is not read from lower case or uncentred text set in two columns", () => {
    const dualIn = (...runs: Run[]) =>
      read([LAMP_ROOM, ...runs]).elements.some((element) => element.dual);
    expect(dualIn(leftCue("Maya"), rightCue("Tomás"))).toBe(false);
    expect(dualIn(left(2, "MAYA"), rightCue("TOMÁS"))).toBe(false);
    expect(dualIn(leftCue("MAYA"), right(2, "TOMÁS"))).toBe(false);
  });

  it("is not read from a full line of capitals set a run per word", () => {
    const halfEach = "THE KEEPER RINGS THE OLD BELL TWICE AND ALL THE BOATS TURN IN.";
    const rebuilt = read([LAMP_ROOM, ...aRunPerWord(2, ACTION, halfEach)]);
    expect(rebuilt.elements).toEqual([lampRoom, action(halfEach)]);
  });
});

describe("a speech split across pages", () => {
  const pageOne = [...mayaSays("Two boats."), at(4, CUE, "(MORE)")];
  const whole = [lampRoom, cue("MAYA"), dialogue("Two boats. Then one.")];

  it("goes on under the cue repeated after (MORE), however its apostrophe is set", () => {
    for (const contd of ["(CONT’D)", "(CONT'D)", "(cont'd)"]) {
      expect(
        read(pageOne, [at(0, CUE, `MAYA ${contd}`), at(1, DIALOGUE, "Then one.")]).elements,
      ).toEqual(whole);
    }
  });

  it("ends at a cue without (CONT'D)", () => {
    expect(read(pageOne, [at(0, CUE, "ISLA"), at(1, DIALOGUE, "Then one.")]).elements).toEqual([
      ...whole.slice(0, 2),
      dialogue("Two boats."),
      cue("ISLA"),
      dialogue("Then one."),
    ]);
  });

  it("starts an element where no cue is repeated above it", () => {
    expect(
      read(
        pageOne,
        [at(0, CUE, "MAYA (CONT’D)"), at(1, DIALOGUE, "Then one.")],
        [at(0, DIALOGUE, "Then none.")],
      ).elements,
    ).toEqual([...whole, dialogue("Then none.")]);
  });

  it("does not carry a (MORE) past the page it leads to", () => {
    expect(
      read(
        pageOne,
        [at(0, CUE, "MAYA (CONT’D)"), at(1, DIALOGUE, "Then one.")],
        [at(0, CUE, "MAYA (CONT’D)"), at(1, DIALOGUE, "Then none.")],
      ).elements,
    ).toEqual([...whole, cue("MAYA (CONT’D)"), dialogue("Then none.")]);
  });
});

describe("action across a page break", () => {
  const linesPerPage = 8;
  const FULL = "The keeper walks the wall and counts each boat as it comes in";
  const NEARLY_FULL = "with the lamp in one hand and the old salt bell in the other.";
  const actionAt = (row: number, ...lines: string[]) =>
    lines.map((text, i) => at(row + i, ACTION, text));
  const readShort = (...pages: Run[][]) => rebuild(pdfOf(...pages), linesPerPage);
  const undecided = {
    page: 2,
    text: "action at the top may continue the last page's paragraph or start its own: read as one",
  };

  it("is noted and read as one where a full page ends at a sentence", () => {
    const rebuilt = readShort(
      [LAMP_ROOM, ...actionAt(2, FULL, FULL, FULL, FULL, FULL, "by day.")],
      actionAt(0, FULL, "by night."),
    );
    expect(rebuilt.elements.slice(1)).toEqual([
      action(`${[FULL, FULL, FULL, FULL, FULL].join(" ")} by day. ${FULL} by night.`),
    ]);
    expect(rebuilt.notes).toEqual([undecided]);
  });

  it("is one paragraph where a second would have fitted whole on the page before", () => {
    const rebuilt = readShort(
      [LAMP_ROOM, ...actionAt(2, FULL, "by day.")],
      actionAt(0, FULL, "by night."),
    );
    expect(rebuilt.elements.slice(1)).toEqual([action(`${FULL} by day. ${FULL} by night.`)]);
    expect(rebuilt.notes).toEqual([]);
  });

  it("goes on at a line break when its first part does not end a sentence", () => {
    const rebuilt = readShort(
      [LAMP_ROOM, ...actionAt(2, FULL, FULL, FULL, FULL, FULL, "TIDE TABLE")],
      actionAt(0, FULL, "by night."),
    );
    expect(rebuilt.elements[1]?.text).toContain(`TIDE TABLE\n${FULL} by night.`);
  });

  it("goes on inside a word broken after its hyphen", () => {
    const brokenLine = "The keeper walks the wall, counting each boat like the self-";
    const rebuilt = readShort(
      [LAMP_ROOM, ...actionAt(2, FULL, brokenLine)],
      [...actionAt(0, "respecting man he is."), at(2, ACTION, "Rain.")],
    );
    expect(rebuilt.elements.slice(1)).toEqual([
      action(`${FULL} ${brokenLine}respecting man he is.`),
      action("Rain."),
    ]);
    expect(rebuilt.starts[1]).toEqual({
      element: 1,
      offset: `${FULL} ${brokenLine}`.length,
      text: "respecting man he is.",
    });
    expect(rebuilt.notes).toEqual([]);
  });

  it("takes a closing quote after the stop as part of the sentence's end", () => {
    const rebuilt = readShort(
      [LAMP_ROOM, ...actionAt(2, FULL, "“by day.”")],
      actionAt(0, FULL, "by night."),
    );
    expect(rebuilt.elements[1]).toEqual(action(`${FULL} “by day.” ${FULL} by night.`));
  });

  it("is two paragraphs where one would have left a single line behind", () => {
    const rebuilt = readShort(
      [LAMP_ROOM, ...actionAt(2, FULL, FULL, FULL, "by day."), at(7, ACTION, "Rain.")],
      actionAt(0, FULL, "by night."),
    );
    expect(rebuilt.elements.slice(2)).toEqual([action("Rain."), action(`${FULL} by night.`)]);
    expect(rebuilt.notes).toEqual([]);
  });

  it("is two paragraphs where one would have filled the page, and a second needs a blank row too", () => {
    const rebuilt = readShort(
      [LAMP_ROOM, ...actionAt(2, FULL, FULL, FULL, "by day.")],
      actionAt(0, FULL, "by dusk.", FULL, "by night."),
    );
    expect(rebuilt.elements.slice(1)).toEqual([
      action(`${FULL} ${FULL} ${FULL} by day.`),
      action(`${FULL} by dusk.\n${FULL} by night.`),
    ]);
    expect(rebuilt.notes).toEqual([]);
  });

  it("starts an element with one line of capitals, but not with a paragraph of them", () => {
    const roomBelow = [LAMP_ROOM, ...actionAt(2, FULL, "by day.")];
    expect(readShort(roomBelow, actionAt(0, "THE LAMP DIES.")).elements.slice(1)).toEqual([
      action(`${FULL} by day.`),
      action("THE LAMP DIES."),
    ]);
    const loud = `${FULL.toUpperCase()} BY NIGHT.`;
    expect(
      readShort(roomBelow, actionAt(0, FULL.toUpperCase(), "BY NIGHT.")).elements.slice(1),
    ).toEqual([action(`${FULL} by day. ${loud}`)]);
  });

  it("is noted and read as one where either reading would have broken elsewhere", () => {
    const rebuilt = readShort(
      [LAMP_ROOM, ...actionAt(2, FULL, "by day.")],
      actionAt(0, FULL, "by dusk.", FULL, "by night."),
    );
    expect(rebuilt.elements).toHaveLength(2);
    expect(rebuilt.notes).toEqual([undecided]);
  });

  it("is judged by the last page with script on it, past a blank one", () => {
    const rebuilt = readShort(
      [LAMP_ROOM, ...actionAt(2, FULL, FULL, FULL, FULL, FULL, "by day.")],
      [],
      actionAt(0, FULL, "by night."),
    );
    expect(rebuilt.notes).toEqual([{ ...undecided, page: 3 }]);
  });

  it("judges a paragraph over three pages by its part on the page before", () => {
    const rebuilt = readShort(
      [LAMP_ROOM, ...actionAt(2, FULL, FULL, FULL, FULL, FULL, NEARLY_FULL)],
      actionAt(0, "Rain falls."),
      actionAt(0, FULL, "by night."),
    );
    expect(rebuilt.elements).toHaveLength(2);
    expect(rebuilt.notes).toEqual([undecided, { ...undecided, page: 3 }]);
  });

  it("never joins centred action to its neighbour", () => {
    const centred = at(0, 42, "THE END");
    expect(readShort([LAMP_ROOM, ...actionAt(2, "Rain.")], [centred]).elements.slice(1)).toEqual([
      action("Rain."),
      action("THE END", { centred: true }),
    ]);
    expect(
      readShort([LAMP_ROOM, at(2, 42, "THE END")], actionAt(0, "Rain.")).elements.slice(1),
    ).toEqual([action("THE END", { centred: true }), action("Rain.")]);
  });

  it("leaves the page it ends out of the page-by-page comparison, as its break is read by Tir's own rules", () => {
    const rebuilt = readShort(
      [LAMP_ROOM, ...actionAt(2, "Rain.")],
      [...actionAt(0, "Wind."), at(3, ACTION, "EXT. QUAY - DAY")],
      [at(0, ACTION, "EXT. SEA - DAY")],
    );
    expect(rebuilt.actionBreaks).toEqual(new Set([1]));
    expect(compareLocally(rebuilt, linesPerPage).map((result) => result.page)).toEqual([2]);
  });
});
