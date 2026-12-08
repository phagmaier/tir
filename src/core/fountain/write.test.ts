import { describe, expect, it } from "vitest";
import { everyFormat } from "../fixtures/scripts.ts";
import { ELEMENT_FORMATS } from "../format.ts";
import { capitals } from "../layout.ts";
import {
  type Element,
  type ElementType,
  normaliseSpans,
  type Script,
  type Span,
  STYLES,
  type TitlePage,
} from "../model.ts";
import { fountainExport } from "./losses.ts";
import { readFountain } from "./read.ts";
import { writeFountain, writeFountainKept } from "./write.ts";

const noTitle: TitlePage = {
  title: "",
  credit: "",
  authors: "",
  source: "",
  contact: "",
  draftDate: "",
  showDraftDate: false,
};
const body = (...elements: Element[]) => writeFountain({ titlePage: noTitle, elements });
const roundTrip = (script: Script) => readFountain(writeFountain(script)).script;

describe("writeFountain forces a type wherever inference would misread", () => {
  it.each<[string, Element[], string]>([
    // Action
    ["plain action", [{ type: "action", text: "Rain." }], "Rain."],
    [
      "an all-caps action line over more action, which would read as a cue",
      [{ type: "action", text: "BANG\nThe door shakes." }],
      "!BANG\nThe door shakes.",
    ],
    [
      "multiline Action starting with uncased letters",
      [{ type: "action", text: "מאיה\nGo." }],
      "!מאיה\nGo.",
    ],
    [
      "multiline Action whose parenthesized first line is not a cue",
      [{ type: "action", text: "  (מאיה)\nGo." }],
      "  (מאיה)\nGo.",
    ],
    ["single-line Action with uncased letters", [{ type: "action", text: "מאיה" }], "מאיה"],
    ["multiline Action starting with digits", [{ type: "action", text: "2026\nGo." }], "2026\nGo."],
    [
      "a lone all-caps action line, which reads as action",
      [{ type: "action", text: "THE END" }],
      "THE END",
    ],
    ["action like a heading", [{ type: "action", text: "INT. NOTHING" }], "!INT. NOTHING"],
    ["action like a transition", [{ type: "action", text: "CUT TO:" }], "!CUT TO:"],
    ["action like a forced heading", [{ type: "action", text: ".45 calibre" }], "!.45 calibre"],
    ["action starting with !", [{ type: "action", text: "!wow" }], "!!wow"],
    ["action starting with @", [{ type: "action", text: "@home" }], "!@home"],
    ["action like centred text", [{ type: "action", text: ">arrows<" }], "!>arrows<"],
    ["action like a lyric", [{ type: "action", text: "~tilde" }], "\\~tilde"],
    ["action like a section", [{ type: "action", text: "# not a section" }], "\\# not a section"],
    [
      "action like a synopsis",
      [{ type: "action", text: "= not a synopsis" }],
      "\\= not a synopsis",
    ],
    ["action like a page break", [{ type: "action", text: "===" }], "\\==="],
    ["an empty action", [{ type: "action", text: "" }], "!"],
    ["an empty line inside action", [{ type: "action", text: "One.\n\nTwo." }], "One.\n  \nTwo."],
    ["an empty first line in action", [{ type: "action", text: "\nRain." }], "!\nRain."],
    [
      "empty lines in a run and at the end of action",
      [{ type: "action", text: "One.\n\n\nTwo.\n" }],
      "One.\n  \n  \nTwo.\n  ",
    ],
    ["centred action", [{ type: "action", text: "THE END", centred: true }], ">THE END<"],
    // Scene headings and shots
    ["a heading", [{ type: "sceneHeading", text: "INT. HOUSE - DAY" }], "INT. HOUSE - DAY"],
    ["a heading without a prefix", [{ type: "sceneHeading", text: "FLASHBACK" }], ".FLASHBACK"],
    [
      "a heading ending like a scene number",
      [{ type: "sceneHeading", text: "INT. ROOM #4#" }],
      "INT. ROOM \\#4#",
    ],
    [
      "a shot, which Fountain lacks",
      [{ type: "shot", text: "CLOSE ON THE LAMP" }],
      ".CLOSE ON THE LAMP [[tir:shot]]",
    ],
    [
      "general, which Fountain lacks",
      [{ type: "general", text: "A sign." }],
      "!A sign. [[tir:general]]",
    ],
    // Transitions
    ["a transition", [{ type: "transition", text: "CUT TO:" }], "CUT TO:"],
    ["a transition not ending in TO:", [{ type: "transition", text: "FADE OUT." }], ">FADE OUT."],
    // Speeches
    [
      "a speech",
      [
        { type: "character", text: "MAYA" },
        { type: "parenthetical", text: "(quietly)" },
        { type: "dialogue", text: "Go." },
      ],
      "MAYA\n(quietly)\nGo.",
    ],
    [
      "a cue whose closing emphasis already distinguishes it from a transition",
      [
        { type: "character", text: "CUT TO:", bold: [[0, 7]] },
        { type: "dialogue", text: "Go." },
      ],
      "**CUT TO:**\nGo.",
    ],
    [
      "an opening cue with an unrecognized title key",
      [
        { type: "character", text: "CAPTAIN: RAY" },
        { type: "dialogue", text: "Go." },
      ],
      "CAPTAIN: RAY\nGo.",
    ],
    [
      "an opening cue with a title key but no value",
      [
        { type: "character", text: "TITLE:" },
        { type: "dialogue", text: "Go." },
      ],
      "TITLE:\nGo.",
    ],
    [
      "a title-field-like cue later in the script",
      [
        { type: "action", text: "Rain." },
        { type: "character", text: "TITLE: RAY" },
        { type: "dialogue", text: "Go." },
      ],
      "Rain.\n\nTITLE: RAY\nGo.",
    ],
    [
      "an authored continuation",
      [
        { type: "character", text: "MAYA (CONT’D)" },
        { type: "dialogue", text: "Go." },
      ],
      "MAYA (CONT’D)\nGo.",
    ],
    [
      "a speech whose name has no capitals",
      [
        { type: "character", text: "מאיה" },
        { type: "dialogue", text: "Go." },
      ],
      "@מאיה\nGo.",
    ],
    ["a cue with nothing under it", [{ type: "character", text: "MAYA" }], "@MAYA"],
    [
      "dual dialogue",
      [
        { type: "character", text: "TOMÁS", dual: true },
        { type: "dialogue", text: "Six." },
      ],
      "TOMÁS ^\nSix.",
    ],
    [
      "dialogue like a parenthetical",
      [
        { type: "character", text: "MAYA" },
        { type: "dialogue", text: "(laughs) No." },
      ],
      "MAYA\n\\(laughs) No.",
    ],
    [
      "two dialogues in a row",
      [
        { type: "character", text: "MAYA" },
        { type: "dialogue", text: "One." },
        { type: "dialogue", text: "Two." },
      ],
      "MAYA\nOne.\nTwo. [[tir:dialogue]]",
    ],
    [
      "a parenthetical without parentheses",
      [
        { type: "character", text: "MAYA" },
        { type: "parenthetical", text: "quietly" },
        { type: "dialogue", text: "Go." },
      ],
      "MAYA\nquietly [[tir:parenthetical]]\nGo.",
    ],
    [
      "an empty last line in dialogue",
      [
        { type: "character", text: "MAYA" },
        { type: "dialogue", text: "Go.\n" },
      ],
      "MAYA\nGo.\n  ",
    ],
    [
      "a parenthetical whose line ends in a parenthesis before another",
      [
        { type: "character", text: "MAYA" },
        { type: "parenthetical", text: "(to Jo)\n(then Ana)" },
        { type: "dialogue", text: "Go." },
      ],
      "MAYA\n(to Jo\\)\n(then Ana)\nGo.",
    ],
    [
      "dialogue with no cue",
      [
        { type: "action", text: "Rain." },
        { type: "dialogue", text: "Hello?" },
      ],
      "Rain.\n\n!Hello? [[tir:dialogue]]",
    ],
    [
      "a forced page break",
      [
        { type: "action", text: "Rain." },
        { type: "sceneHeading", text: "INT. HOUSE - DAY", pageBreakBefore: true },
      ],
      "Rain.\n\n===\n\nINT. HOUSE - DAY",
    ],
    [
      "a first line that would read as a title page",
      [{ type: "action", text: "Title: the sign says nothing" }],
      "!Title: the sign says nothing",
    ],
    [
      "the same line after the first paragraph, where no title page can start",
      [
        { type: "action", text: "Rain." },
        { type: "action", text: "Title: the sign says nothing" },
      ],
      "Rain.\n\nTitle: the sign says nothing",
    ],
  ])("%s", (_name, elements, expected) => {
    expect(body(...elements)).toBe(`${expected}\n`);
    expect(readFountain(`${expected}\n`).script.elements).toEqual(elements);
  });
});

describe("Fountain writes the capitals Tir prints", () => {
  const go: Element = { type: "dialogue", text: "Go." };

  it.each<[Element[], string]>([
    [[{ type: "character", text: "maya" }, go], "MAYA\nGo."],
    [[{ type: "character", text: "Maya (V.O.)" }, go], "MAYA (V.O.)\nGo."],
    [[{ type: "character", text: "R2D2" }, go], "R2D2\nGo."],
    [[{ type: "character", text: "TOMÁS" }, go], "TOMÁS\nGo."],
    [[{ type: "character", text: "HANS (on the radio)" }, go], "HANS (ON THE RADIO)\nGo."],
    [[{ type: "character", text: "cut to:" }, go], "@CUT TO:\nGo."],
    [[{ type: "character", text: "cut to: (v.o.)" }, go], "@CUT TO: (V.O.)\nGo."],
    [[{ type: "character", text: "fade out." }, go], "@FADE OUT.\nGo."],
    [[{ type: "character", text: "Title: Ray" }, go], "@TITLE: RAY\nGo."],
    [[{ type: "character", text: "Notes: Ray" }, go], "@NOTES: RAY\nGo."],
    [[{ type: "sceneHeading", text: "int. house - day" }], "INT. HOUSE - DAY"],
    [[{ type: "transition", text: "cut to:" }], "CUT TO:"],
    [[{ type: "shot", text: "close on lamp" }], ".CLOSE ON LAMP [[tir:shot]]"],
    [
      [
        { type: "character", text: "weiß" },
        { type: "dialogue", text: "Ja." },
      ],
      "@WEIß\nJa.",
    ],
    [[{ type: "character", text: "maya" }], "@MAYA"],
    [[{ type: "character", text: "23" }, go], "@23\nGo."],
  ])("writes %j without loss", (elements, expected) => {
    expect(fountainExport({ titlePage: noTitle, elements })).toEqual({
      fountain: `${expected}\n`,
      losses: null,
    });
  });

  it("leaves a title-field-like cue plain after a real title page", () => {
    const script: Script = {
      titlePage: { ...noTitle, title: "Low Tide" },
      elements: [{ type: "character", text: "TITLE: RAY" }, go],
    };
    expect(writeFountain(script)).toBe("Title: Low Tide\n\nTITLE: RAY\nGo.\n");
    expect(roundTrip(script)).toEqual(script);
  });

  it("does not force a cue just because some emphasis cannot be written", () => {
    const cue: Element = { type: "character", text: "MAYA", bold: [[0, 2]], italic: [[1, 3]] };
    const { fountain, losses } = fountainExport({ titlePage: noTitle, elements: [cue, go] });
    expect(fountain).toBe("**MA**YA\nGo.\n");
    expect(losses).toContain("bold, italic or underline Fountain cannot mark");
  });
});

it("keeps a supplementary character and its first unit's emphasis through UTF-8", () => {
  const text = "A🐟B";
  const fountain = body({ type: "action", text, bold: [[0, 2]], italic: [[3, 4]] });
  const bytes = Buffer.from(fountain, "utf8");
  expect(readFountain(bytes.toString("utf8")).script.elements).toEqual([
    { type: "action", text, bold: [[0, 3]], italic: [[3, 4]] },
  ]);
});

it("ignores trailing spaces when choosing how to write an action", () => {
  expect(body({ type: "action", text: "Testing 1 2 3 testing.  " })).toBe(
    "Testing 1 2 3 testing.\n",
  );
  expect(body({ type: "action", text: "INT. LIGHTHOUSE   " })).toBe("!INT. LIGHTHOUSE\n");
});

it("writes a tab as the one space Tir gives it, since a Fountain tab is four spaces", () => {
  const tabbed: Element = { type: "action", text: "Name:\tMaya\n\tAge:\t41" };
  expect(body(tabbed)).toBe("Name: Maya\n Age: 41\n");
});

it("writes a cue's lines on one line, keeping every word", () => {
  const cue: Element = { type: "character", text: "MAYA\n(V.O.)" };
  expect(body(cue, { type: "dialogue", text: "Go." })).toBe("MAYA (V.O.)\nGo.\n");
});

it("keeps an underline that stops between words", () => {
  const apart: Element = {
    type: "action",
    text: "Rain falls.",
    underline: [
      [0, 4],
      [5, 11],
    ],
  };
  expect(body(apart)).toBe("_Rain_ _falls._\n");
  expect(roundTrip({ titlePage: noTitle, elements: [apart] }).elements).toEqual([apart]);
});

describe("writeFountain: the title page", () => {
  it("writes each field Fountain's way", () => {
    expect(writeFountain({ titlePage: everyFormat.titlePage, elements: [] })).toBe(
      [
        "Title: Salt Line",
        "Credit: Written by",
        "Author: Mara Ellison",
        "Source: Based on the short story by Tomás Ruiz",
        "Draft date:",
        "    Second draft",
        "    26 November 2026",
        "Contact:",
        "    Mara Ellison",
        "    12 Harbour Row",
        "    Portsmouth",
        "    mara@example.com",
        "",
      ].join("\n"),
    );
  });

  it("keeps a draft date that is not shown under a key other apps ignore", () => {
    const titlePage = { ...noTitle, title: "Salt Line", draftDate: "First draft" };
    expect(writeFountain({ titlePage, elements: [] })).toBe(
      "Title: Salt Line\nHidden draft date: First draft\n",
    );
    expect(roundTrip({ titlePage, elements: [] }).titlePage).toEqual(titlePage);
  });

  it("writes nothing for an empty title page and an empty script", () => {
    expect(writeFountain({ titlePage: noTitle, elements: [] })).toBe("");
  });
});

describe("model → Fountain → model", () => {
  it("keeps the every-format fixture unchanged", () => {
    expect(roundTrip(everyFormat)).toEqual(everyFormat);
  });

  it("round-trips private-use characters, emphasis and literal note delimiters", () => {
    const script: Script = {
      titlePage: { ...noTitle, title: "\uE000\uE001" },
      elements: [{ type: "shot", text: "\uE000 \uE001 [[LITERAL]]", bold: [[2, 3]] }],
    };
    expect(readFountain(writeFountain(script))).toEqual({ script, leftOut: [] });
  });

  it("keeps a new title page's default credit", () => {
    const titlePage = { ...noTitle, credit: "Written by" };
    expect(roundTrip({ titlePage, elements: [] }).titlePage).toEqual(titlePage);
  });

  it("keeps each case Fountain can hold in an ordinary scene", () => {
    const scene: Script = {
      titlePage: { ...noTitle, title: "Salt Line", contact: "Mara Ellison\n12 Harbour Row" },
      elements: [
        { type: "sceneHeading", text: "EXT. HARBOUR WALL - NIGHT" },
        // Empty lines first, in a run, and last.
        { type: "action", text: "\nWaves break.\n\n\nA lamp swings.\n" },
        { type: "action", text: "    Scott --\n    Palace Hotel" },
        { type: "character", text: "MAYA" },
        { type: "parenthetical", text: "(to Jo)\n(then, louder)\n" },
        {
          type: "dialogue",
          text: "Six.\n\nNot seven.\n",
          bold: [[0, 4]],
          underline: [[6, 9]],
        },
        { type: "character", text: "TOMÁS", dual: true },
        { type: "dialogue", text: "Six. Six." },
        { type: "transition", text: "CUT TO:\n" },
        { type: "sceneHeading", text: "INT. OFFICE - DAY\n", pageBreakBefore: true },
        { type: "shot", text: "\nCLOSE ON THE LAMP" },
        {
          type: "action",
          text: "She reads the very last line.",
          italic: [[4, 9]],
          underline: [
            [10, 13],
            [14, 18],
            [19, 23],
          ],
        },
        { type: "action", text: "THE\n\nEND", centred: true },
      ],
    };
    expect(roundTrip(scene)).toEqual(scene);
  });
});

// A seeded generator keeps failures reproducible.
function random(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const printed = (element: Element) =>
  ELEMENT_FORMATS[element.type].capitals ? capitals(element.text) : element.text;

/**
 * An element as the page shows it: tabs as the spaces they print as, and
 * the styles of visible characters. Styles on spaces may change, as a
 * marker cannot sit beside one (inline.ts).
 */
function visible(element: Element) {
  const { bold: _b, italic: _i, underline: _u, ...rest } = element;
  const styles = [...element.text].map((char, i) =>
    /\s/.test(char)
      ? ""
      : STYLES.filter((style) => element[style]?.some(([s, e]) => s <= i && i < e)).join(),
  );
  return { ...rest, text: printed(element).replaceAll("\t", " "), styles };
}

describe("random scripts", () => {
  // Words chosen to trip inference: prefixes, cues, transitions, Fountain's
  // special characters, and non-ASCII text.
  const words = [
    "INT.",
    "EXT.",
    "int",
    "I/E",
    "MAYA",
    "Maya",
    "CUT",
    "TO:",
    "(V.O.)",
    "(beat)",
    "the",
    "lamp",
    "Tomás",
    "ÉTÉ",
    "!",
    "@",
    "#",
    "=",
    "===",
    "~",
    ">",
    "<",
    ".",
    "..",
    "^",
    "*",
    "**",
    "_",
    "\\",
    "[[",
    "]]",
    "/*",
    "*/",
    "#1#",
    "Title:",
    "R2D2",
    "23",
    "—",
    "“quoted”",
  ];
  const types: ElementType[] = [
    "sceneHeading",
    "action",
    "character",
    "parenthetical",
    "dialogue",
    "transition",
    "shot",
    "general",
  ];
  const speech: ElementType[] = ["character", "parenthetical", "dialogue"];

  it("come back with the same elements and visible styles wherever Fountain can hold them", () => {
    const next = random(7);
    const pick = <T>(items: readonly T[]) => items[Math.floor(next() * items.length)] as T;
    const phrase = () =>
      Array.from({ length: 1 + Math.floor(next() * 5) }, () => pick(words)).join(" ");

    for (let round = 0; round < 300; round++) {
      const elements: Element[] = Array.from({ length: 1 + Math.floor(next() * 10) }, () => {
        const type = pick(types);
        let text = "";
        if (type === "parenthetical") {
          // Each line opens with "(", so it can run on; a lone line need not.
          const lines = Array.from({ length: 1 + Math.floor(next() * 2) }, () => `(${phrase()})`);
          if (next() < 0.2) lines.push("");
          text = next() < 0.3 ? phrase() : lines.join("\n");
        } else if (type !== "character") {
          // Lines, empty ones included anywhere: first, in a run, last.
          const count = next() < 0.3 ? 2 + Math.floor(next() * 3) : 1;
          text = Array.from({ length: count }, () => (next() < 0.2 ? "" : phrase())).join("\n");
        } else if (next() > 0.08) {
          text = phrase();
        }
        // A tab prints as one space.
        if (next() < 0.1) text = text.replace(" ", "\t");
        const element: { -readonly [K in keyof Element]: Element[K] } = { type, text };
        // Styles over whole words, as an editor applies them, a style
        // sometimes on two runs with a space between.
        const bounds = [...text.matchAll(/\S+/g)].map((m) => [m.index, m.index + m[0].length]);
        for (const style of STYLES) {
          const spans: Span[] = [];
          const runs = bounds.length > 0 && next() < 0.25 ? 1 + Math.floor(next() * 2) : 0;
          for (let k = runs; k > 0; k--) {
            const a = pick(bounds) as number[];
            const b = pick(bounds) as number[];
            const span: [number, number] = [
              Math.min(a[0] as number, b[0] as number),
              Math.max(a[1] as number, b[1] as number),
            ];
            if (!text.slice(span[0], span[1]).includes("\n")) spans.push(span);
          }
          const normal = normaliseSpans(spans);
          if (normal.length > 0) element[style] = normal;
        }
        if (!speech.includes(type) && next() < 0.1) element.centred = true;
        if (type === "character" && next() < 0.2) element.dual = true;
        if (next() < 0.05) element.pageBreakBefore = true;
        return element;
      });
      const titlePage: TitlePage =
        next() < 0.5
          ? noTitle
          : {
              ...noTitle,
              title: phrase(),
              credit: "Written by",
              contact: `${phrase()}\n${phrase()}`,
              draftDate: phrase(),
              showDraftDate: next() < 0.5,
            };
      const script: Script = { titlePage, elements };
      const fountain = writeFountain(script);
      const back = roundTrip(script);
      // The Fountain text heads any failure message.
      expect(back.titlePage, fountain).toEqual(titlePage);
      expect(back.elements.map(visible), fountain).toEqual(elements.map(visible));
      expect(fountainExport(script).losses, fountain).toBeNull();
    }
  });

  it("hold what the writer says they keep, and never lose a word or an element", () => {
    const next = random(11);
    const pick = <T>(items: readonly T[]) => items[Math.floor(next() * items.length)] as T;
    const phrase = () =>
      Array.from({ length: 1 + Math.floor(next() * 4) }, () => pick(words)).join(" ");
    // Lines Fountain cannot always hold: indented, empty, with tabs or trailing spaces.
    const line = () =>
      pick([
        phrase,
        () => "",
        () => `  ${phrase()}`,
        () => `\t${phrase()}`,
        () => `${phrase()} `,
      ])();
    const ink = (text: string) => text.replace(/\s/g, "");
    const shape = ({ type, dual, pageBreakBefore }: Element) => [type, !!dual, !!pageBreakBefore];

    for (let round = 0; round < 300; round++) {
      const elements: Element[] = Array.from({ length: 1 + Math.floor(next() * 8) }, () => {
        const type = pick(types);
        const text = Array.from({ length: 1 + Math.floor(next() * 3) }, line).join("\n");
        const element: { -readonly [K in keyof Element]: Element[K] } = { type, text };
        // Styles anywhere, even within words and across lines.
        for (const style of STYLES) {
          if (text && next() < 0.3) {
            const a = Math.floor(next() * text.length);
            const b = Math.floor(next() * text.length);
            if (a !== b) element[style] = [[Math.min(a, b), Math.max(a, b)]];
          }
        }
        if (next() < 0.15) element.centred = true;
        if (type === "character" && next() < 0.2) element.dual = true;
        if (next() < 0.05) element.pageBreakBefore = true;
        return element;
      });
      const titlePage: TitlePage = {
        ...noTitle,
        title: `${line()}\n${line()}`,
        contact: `${line()}\n\n${line()}`,
      };
      const script: Script = { titlePage, elements };
      const { fountain, kept } = writeFountainKept(script);
      expect(readFountain(fountain).script, fountain).toEqual(kept);
      expect(kept.elements.map(shape), fountain).toEqual(elements.map(shape));
      expect(
        kept.elements.map((e) => ink(e.text)),
        fountain,
      ).toEqual(elements.map((e) => ink(printed(e))));
      expect([ink(kept.titlePage.title), ink(kept.titlePage.contact)], fountain).toEqual([
        ink(titlePage.title),
        ink(titlePage.contact),
      ]);
    }
  });
});
