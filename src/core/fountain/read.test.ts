import { describe, expect, it } from "vitest";
import { type Element, emptyTitlePage } from "../model.ts";
import { readFountain, readFountainImport } from "./read.ts";

const elements = (source: string) => readFountain(source).script.elements;
const types = (source: string) => elements(source).map((element) => element.type);

describe("scene headings", () => {
  it.each([
    "INT. LIGHTHOUSE - NIGHT",
    "EXT. HARBOUR WALL - DAY",
    "EST. FISHING VILLAGE - DAWN",
    "INT./EXT. VAN - MOVING",
    "INT/EXT. VAN - MOVING",
    "I/E VAN - MOVING",
    "INT LIGHTHOUSE",
  ])("%s is a heading", (line) => {
    expect(elements(`${line}\n\nRain.`)[0]).toEqual({ type: "sceneHeading", text: line });
  });

  it("matches the prefix in any case and keeps the text as typed", () => {
    expect(elements("ext. harbour wall - day\n\nRain.")[0]).toEqual({
      type: "sceneHeading",
      text: "ext. harbour wall - day",
    });
  });

  it("needs a dot or a space after the prefix", () => {
    expect(types("INTERIOR DESIGN\n\nRain.")).toEqual(["action", "action"]);
  });

  it("needs a blank line after it", () => {
    expect(types("INT. LIGHTHOUSE - NIGHT\nThe lamp turns.")).not.toContain("sceneHeading");
  });

  it("is forced by a leading period, which is removed", () => {
    expect(elements(".TELESCOPE POV\n\nA ship.")[0]).toEqual({
      type: "sceneHeading",
      text: "TELESCOPE POV",
    });
  });

  it("is not forced by an ellipsis", () => {
    expect(elements("...where the ferry waits.")[0]).toEqual({
      type: "action",
      text: "...where the ferry waits.",
    });
  });

  it("is overridden by a leading !", () => {
    expect(types("!INT. LIGHTHOUSE - NIGHT")).toEqual(["action"]);
  });

  it.each([
    ["INT. LIGHTHOUSE - NIGHT #1#", "INT. LIGHTHOUSE - NIGHT", "1"],
    ["INT. LIGHTHOUSE - NIGHT #1A#", "INT. LIGHTHOUSE - NIGHT", "1A"],
    ["INT. LIGHTHOUSE - NIGHT #I-1-A#", "INT. LIGHTHOUSE - NIGHT", "I-1-A"],
    ["INT. LIGHTHOUSE - NIGHT #1.#", "INT. LIGHTHOUSE - NIGHT", "1."],
    ["INT. LIGHTHOUSE - FLASHBACK (1971) #110A#", "INT. LIGHTHOUSE - FLASHBACK (1971)", "110A"],
  ])("leaves out the scene number in %s", (line, text, number) => {
    const read = readFountain(`${line}\n\nRain.`);
    expect(read.script.elements[0]).toEqual({ type: "sceneHeading", text });
    expect(read.leftOut).toEqual([{ kind: "sceneNumber", text: number, at: 0 }]);
  });
});

describe("action", () => {
  it("is any paragraph that is nothing else", () => {
    expect(elements("The lamp turns. Somewhere, a bell.")).toEqual([
      { type: "action", text: "The lamp turns. Somewhere, a bell." },
    ]);
  });

  it("is forced by a leading !, so an upper-case line is not a cue", () => {
    const source = "!SCANNING THE HORIZON...\nNo ship tonight.";
    expect(elements(source)).toEqual([
      { type: "action", text: "SCANNING THE HORIZON...\nNo ship tonight." },
    ]);
    expect(types("SCANNING THE HORIZON...\nNo ship tonight.")).toEqual(["character", "dialogue"]);
  });

  it.each(["שלום עולם\nעוד שורה", "מאיה (V.O.)\nGo."])("keeps %j as action", (text) => {
    expect(elements(text)).toEqual([{ type: "action", text }]);
  });

  it("keeps every line break, and splits at blank lines", () => {
    expect(elements("She waits.\n\nAnd waits.\nLonger than is kind.\nThen longer.")).toEqual([
      { type: "action", text: "She waits." },
      { type: "action", text: "And waits.\nLonger than is kind.\nThen longer." },
    ]);
  });

  it("keeps leading spaces, and turns each tab into four spaces", () => {
    expect(elements("\t\tThe ship is small.\n  Very small.")).toEqual([
      { type: "action", text: "        The ship is small.\n  Very small." },
    ]);
  });

  it("collapses extra blank lines between paragraphs", () => {
    expect(types("One.\n\n\n\nTwo.")).toEqual(["action", "action"]);
  });
});

describe("characters", () => {
  it("is an upper-case line with a blank line before and none after", () => {
    expect(elements("The door opens.\n\nMAYA\nWho's there?")).toEqual([
      { type: "action", text: "The door opens." },
      { type: "character", text: "MAYA" },
      { type: "dialogue", text: "Who's there?" },
    ]);
  });

  it.each([
    ["MAYA (V.O.)", "MAYA (V.O.)"],
    ["MOTHER (O. S.)", "MOTHER (O. S.)"],
    ["TOMÁS (on the radio)", "TOMÁS (on the radio)"],
    ["HANS (on the radio)", "HANS (on the radio)"],
  ])("takes the extension in %s", (cue, text) => {
    expect(elements(`${cue}\nOver.`)[0]).toEqual({ type: "character", text });
  });

  it("requires an uppercase or titlecase letter in the name", () => {
    expect(types("R2D2\nBeep.")).toEqual(["character", "dialogue"]);
    expect(types("ǅ\nGo.")).toEqual(["character", "dialogue"]);
    expect(types("23\nSkidoo.")).toEqual(["action"]);
  });

  it("is forced by a leading @, keeping mixed case", () => {
    expect(elements("@McCORMACK\nAye.")).toEqual([
      { type: "character", text: "McCORMACK" },
      { type: "dialogue", text: "Aye." },
    ]);
  });

  it("is not a cue with a blank line after it", () => {
    expect(types("THE END")).toEqual(["action"]);
  });

  it("ignores indentation", () => {
    expect(elements("\t\tMAYA\n\t\tWho's there?")).toEqual([
      { type: "character", text: "MAYA" },
      { type: "dialogue", text: "Who's there?" },
    ]);
  });
});

describe("dialogue", () => {
  it("follows a cue, keeping its line breaks", () => {
    expect(elements("KEEPER\nOne flash.\nThen two.")[1]).toEqual({
      type: "dialogue",
      text: "One flash.\nThen two.",
    });
  });

  it("keeps an empty line typed as two spaces", () => {
    expect(elements("KEEPER\nOne flash.\n  \nThen two.")[1]).toEqual({
      type: "dialogue",
      text: "One flash.\n\nThen two.",
    });
  });

  it("keeps empty lines typed as two spaces in a run, and at its end", () => {
    expect(elements("KEEPER\nOne flash.\n  \n  \nThen two.\n  \n\nThe lamp turns.")).toEqual([
      { type: "character", text: "KEEPER" },
      { type: "dialogue", text: "One flash.\n\n\nThen two.\n" },
      { type: "action", text: "The lamp turns." },
    ]);
  });

  it("keeps a longer run of spaces between two lines as an empty line", () => {
    expect(elements("KEEPER\nOne flash.\n    \nThen two.")[1]).toEqual({
      type: "dialogue",
      text: "One flash.\n\nThen two.",
    });
  });

  it("is ended by a longer run of spaces with a blank line after it", () => {
    expect(elements("KEEPER\nOne flash.\n    \n\nThe lamp turns.")).toEqual([
      { type: "character", text: "KEEPER" },
      { type: "dialogue", text: "One flash." },
      { type: "action", text: "The lamp turns." },
    ]);
  });

  it("is ended by a longer run of spaces before a page break", () => {
    expect(elements("KEEPER\nOne flash.\n    \n===\nRain.")).toEqual([
      { type: "character", text: "KEEPER" },
      { type: "dialogue", text: "One flash." },
      { type: "action", text: "Rain.", pageBreakBefore: true },
    ]);
  });
});

describe("parentheticals", () => {
  it("follow a cue or dialogue, wrapped in parentheses", () => {
    expect(elements("KEEPER\n(lighting the lamp)\nOne flash.\n(beat)\nThen two.")).toEqual([
      { type: "character", text: "KEEPER" },
      { type: "parenthetical", text: "(lighting the lamp)" },
      { type: "dialogue", text: "One flash." },
      { type: "parenthetical", text: "(beat)" },
      { type: "dialogue", text: "Then two." },
    ]);
  });

  it("may run over several lines until the closing parenthesis", () => {
    expect(elements("KEEPER\n(to the gulls,\nnot unkindly)\nShoo.")[1]).toEqual({
      type: "parenthetical",
      text: "(to the gulls,\nnot unkindly)",
    });
  });

  it("go on past a line whose closing parenthesis is escaped", () => {
    expect(elements("KEEPER\n(to the gulls\\)\n(then to her)\nShoo.")).toEqual([
      { type: "character", text: "KEEPER" },
      { type: "parenthetical", text: "(to the gulls)\n(then to her)" },
      { type: "dialogue", text: "Shoo." },
    ]);
  });

  it("find their parentheses inside emphasis markers", () => {
    expect(elements("KEEPER\n*(to the gulls,*\n*not unkindly)*\nShoo.")).toEqual([
      { type: "character", text: "KEEPER" },
      {
        type: "parenthetical",
        text: "(to the gulls,\nnot unkindly)",
        italic: [
          [0, 14],
          [15, 28],
        ],
      },
      { type: "dialogue", text: "Shoo." },
    ]);
  });
});

describe("dual dialogue", () => {
  it("marks the second cue's speech with a caret", () => {
    expect(elements("MAYA\nLeft.\n\nTOMÁS ^\nRight.")).toEqual([
      { type: "character", text: "MAYA" },
      { type: "dialogue", text: "Left." },
      { type: "character", text: "TOMÁS", dual: true },
      { type: "dialogue", text: "Right." },
    ]);
  });

  it("allows any spaces before the caret, and a forced cue", () => {
    expect(elements("@Tomás    ^\nRight.")[0]).toEqual({
      type: "character",
      text: "Tomás",
      dual: true,
    });
  });
});

describe("lyrics", () => {
  it("are lines forced with ~ and set in italics", () => {
    expect(elements("~Row, row the boat\n~Over the bar")).toEqual([
      {
        type: "action",
        text: "Row, row the boat\nOver the bar",
        italic: [
          [0, 17],
          [18, 30],
        ],
      },
    ]);
  });

  it("are sung dialogue under a cue", () => {
    expect(elements("KEEPER\n~Row, row the boat")[1]).toEqual({
      type: "dialogue",
      text: "Row, row the boat",
      italic: [[0, 17]],
    });
  });

  it("are never transitions or cues", () => {
    expect(types("~SING TO:")).toEqual(["action"]);
    expect(types("~LA LA\n~La.")).toEqual(["action"]);
  });
});

describe("transitions", () => {
  it("is upper case, ends in TO:, with blank lines around it", () => {
    expect(elements("Rain.\n\nCUT TO:\n\nINT. LIGHTHOUSE - NIGHT")[1]).toEqual({
      type: "transition",
      text: "CUT TO:",
    });
  });

  it("is forced by a leading >", () => {
    expect(elements(">Fade to grey.")).toEqual([{ type: "transition", text: "Fade to grey." }]);
  });

  it.each([
    ["in lower case", "cut to:", "action"],
    ["with a space after the colon", "CUT TO: ", "action"],
    ["with a leading period", ".CUT TO:", "sceneHeading"],
  ])("is not a transition %s", (_how, line, type) => {
    expect(types(`${line}\n\nRain.`)[0]).toBe(type);
  });

  it("needs a blank line after it", () => {
    expect(types("CUT TO:\nRain.")).not.toContain("transition");
  });
});

describe("centred text", () => {
  it.each([">THE END<", "> THE END <"])("%s is centred action", (line) => {
    expect(elements(line)).toEqual([{ type: "action", text: "THE END", centred: true }]);
  });

  it("can run over several lines", () => {
    expect(elements(">THE END<\n>for now<")).toEqual([
      { type: "action", text: "THE END\nfor now", centred: true },
    ]);
  });
});

describe("emphasis", () => {
  it("is read inside elements", () => {
    expect(elements("KEEPER\nThe *light* is **out**. _Now._")[1]).toEqual({
      type: "dialogue",
      text: "The light is out. Now.",
      italic: [[4, 9]],
      bold: [[13, 16]],
      underline: [[18, 22]],
    });
  });

  it("does not carry across a line break", () => {
    expect(elements("A *strange\nlight* here.")).toEqual([
      { type: "action", text: "A *strange\nlight* here." },
    ]);
  });
});

describe("title page", () => {
  const titlePage = [
    "Title:",
    "    _**SALT LINE**_",
    "    _**A HARBOUR STORY**_",
    "Credit: Written by",
    "Author: Mara Ellison",
    "Source: Based on a story by Tomás Ruiz",
    "Draft date: 26 November 2026",
    "Contact:",
    "\tMara Ellison",
    "\t12 Harbour Row",
    "",
    "EXT. HARBOUR WALL - NIGHT",
  ].join("\n");

  it("reads every field, multi-line values and emphasis-free text, reporting the emphasis", () => {
    const read = readFountain(titlePage);
    expect(read.script.titlePage).toEqual({
      title: "SALT LINE\nA HARBOUR STORY",
      credit: "Written by",
      authors: "Mara Ellison",
      source: "Based on a story by Tomás Ruiz",
      contact: "Mara Ellison\n12 Harbour Row",
      draftDate: "26 November 2026",
      showDraftDate: true,
    });
    expect(read.script.elements).toEqual([
      { type: "sceneHeading", text: "EXT. HARBOUR WALL - NIGHT" },
    ]);
    expect(read.leftOut).toEqual([
      { kind: "formatting", text: "title page bold", at: null },
      { kind: "formatting", text: "title page underline", at: null },
    ]);
  });

  it("accepts any single field, keys in any case and Authors", () => {
    expect(readFountain("Draft date: 6/23/2012\n\nRain.").script.titlePage.draftDate).toBe(
      "6/23/2012",
    );
    expect(readFountain("TITLE: Salt Line\nAUTHORS: Two People").script.titlePage).toMatchObject({
      title: "Salt Line",
      authors: "Two People",
    });
  });

  it("does not mistake a key named after an object property for a field", () => {
    const read = readFountain("Title: Salt Line\nconstructor: x\n\nRain.");
    expect(read.script.titlePage.title).toBe("Salt Line");
    expect(read.leftOut).toEqual([{ kind: "titlePageField", text: "constructor", at: null }]);
  });

  it("lists unknown fields as left out", () => {
    const read = readFountain("Title: Salt Line\nCopyright: 2026\n\nRain.");
    expect(read.leftOut).toEqual([{ kind: "titlePageField", text: "Copyright", at: null }]);
  });

  it("is absent when the first block is not keys, or names no field Fountain knows", () => {
    expect(readFountain("FADE IN:\n\nRain.").script.titlePage.title).toBe("");
    expect(types("FADE IN:\n\nRain.")).toEqual(["action", "action"]);
    expect(types("LATER: the sun sets.")).toEqual(["action"]);
  });

  it("leaves every field empty and the date hidden without one", () => {
    expect(readFountain("Rain.").script.titlePage).toEqual({
      title: "",
      credit: "",
      authors: "",
      source: "",
      contact: "",
      draftDate: "",
      showDraftDate: false,
    });
  });

  it("lists notes before it, then its own, without a place", () => {
    expect(readFountain("[[draft]]\n\nTitle: Salt Line [[t]]\n\nRain.").leftOut).toEqual([
      { kind: "note", text: "draft", at: null },
      { kind: "note", text: "t", at: null },
    ]);
  });
});

describe("page breaks", () => {
  it.each(["===", "======"])("%s starts the next element on a new page", (line) => {
    expect(elements(`Rain.\n\n${line}\n\nINT. LIGHTHOUSE - NIGHT`)).toEqual([
      { type: "action", text: "Rain." },
      { type: "sceneHeading", text: "INT. LIGHTHOUSE - NIGHT", pageBreakBefore: true },
    ]);
  });
});

describe("punctuation", () => {
  it("is kept as typed", () => {
    expect(elements(`He said "go" -- then... nothing.`)[0]?.text).toBe(
      `He said "go" -- then... nothing.`,
    );
  });

  it("keeps a backslash ending a line without joining the next", () => {
    expect(elements("MAYA\\\nGo.")).toEqual([
      { type: "character", text: "MAYA\\" },
      { type: "dialogue", text: "Go." },
    ]);
  });
});

describe("left out: notes, boneyard, sections and synopses", () => {
  it("removes an inline note and reports it where it sat in its element", () => {
    const read = readFountain("Rain.\n\nThe lamp [[check the bulb]] turns.");
    expect(read.script.elements[1]).toEqual({ type: "action", text: "The lamp turns." });
    expect(read.leftOut).toEqual([{ kind: "note", text: "check the bulb", at: 1, offset: 8 }]);
  });

  it("finds a note's place past emphasis, escapes and forcing syntax", () => {
    const read = readFountain(
      "!THE \\**LAMP* turns, [[here]] slowly.\n\n@Kit\n_Now_, Ren. [[cue]]",
    );
    expect(read.script.elements.map(({ text }) => text)).toEqual([
      "THE *LAMP turns, slowly.",
      "Kit",
      "Now, Ren.",
    ]);
    expect(read.leftOut).toEqual([
      { kind: "note", text: "here", at: 0, offset: 16 },
      { kind: "note", text: "cue", at: 2, offset: 9 },
    ]);
  });

  it("locates notes after tabs, punctuation and supplementary Unicode in centred action", () => {
    const read = readFountain("   > **Wait…**\t🐟! [[first]] \\* [[second]] <");
    expect(read.script.elements).toEqual([
      { type: "action", text: "Wait…    🐟! *", centred: true, bold: [[0, 5]] },
    ]);
    expect(read.leftOut).toEqual([
      { kind: "note", text: "first", at: 0, offset: 12 },
      { kind: "note", text: "second", at: 0, offset: 14 },
    ]);
  });

  it("keeps private-use text beside actual notes, emphasis and Tir type notes", () => {
    const read = readFountain("\uE000 **\uE001turn** [[keep \uE000 and \uE001]] [[tir:shot]]");
    expect(read.script.elements).toEqual([
      { type: "shot", text: "\uE000 \uE001turn", bold: [[2, 7]] },
    ]);
    expect(read.leftOut).toEqual([
      { kind: "note", text: "keep \uE000 and \uE001", at: 0, offset: 7 },
    ]);
  });

  it("leaves notes without an associated body element unlocated", () => {
    expect(readFountain("[[no body]]").leftOut).toEqual([
      { kind: "note", text: "no body", at: null },
    ]);
    expect(readFountain("Title: Rain [[title note]]\n\nWind.").leftOut).toEqual([
      { kind: "note", text: "title note", at: null },
    ]);
  });

  it("removes a note on its own line without splitting a speech, placing it before the next", () => {
    const read = readFountain("KEEPER\nOne flash.\n[[louder?]]\nThen two.");
    expect(read.script.elements).toEqual([
      { type: "character", text: "KEEPER" },
      { type: "dialogue", text: "One flash.\nThen two." },
    ]);
    expect(read.leftOut).toEqual([{ kind: "note", text: "louder?", at: 1, offset: 11 }]);
  });

  it("places a note at its own column on the line after a note-only line", () => {
    const read = readFountain("KEEPER\nOne flash.\n  [[louder?]]\nThen [[softer]] two.");
    expect(read.script.elements[1]).toEqual({ type: "dialogue", text: "One flash.\nThen two." });
    expect(read.leftOut).toEqual([
      { kind: "note", text: "louder?", at: 1, offset: 11 },
      { kind: "note", text: "softer", at: 1, offset: 15 },
    ]);
  });

  it("removes the space after notes that open a line", () => {
    const read = readFountain("[[first]][[second]] Rain.");
    expect(read.script.elements).toEqual([{ type: "action", text: "Rain." }]);
    expect(read.leftOut).toEqual([
      { kind: "note", text: "first", at: 0 },
      { kind: "note", text: "second", at: 0 },
    ]);
  });

  it("keeps the space before a note glued to the word after it", () => {
    const read = readFountain('The lamp [[note]]turns.\n\n  [[n]]Rain.\n\nShe says [[m]]"Go."');
    expect(read.script.elements.map(({ text }) => text)).toEqual([
      "The lamp turns.",
      "  Rain.",
      'She says "Go."',
    ]);
    expect(read.leftOut).toEqual([
      { kind: "note", text: "note", at: 0, offset: 9 },
      { kind: "note", text: "n", at: 1, offset: 2 },
      { kind: "note", text: "m", at: 2, offset: 9 },
    ]);
  });

  it("takes the space before a note with it before punctuation or a closing marker", () => {
    expect(elements("The lamp [[note]].\n\n*Rain [[n]]* falls.")).toEqual([
      { type: "action", text: "The lamp." },
      { type: "action", text: "Rain falls.", italic: [[0, 4]] },
    ]);
  });

  it("spaces the words around adjacent notes as around one", () => {
    expect(elements("Rain [[a]][[b]] falls [[c]]/*d*/now.")[0]?.text).toBe("Rain falls now.");
  });

  it("removes a note across lines", () => {
    const read = readFountain("Rain.\n\n[[First line\nsecond line]]\n\nWind.");
    expect(types("Rain.\n\n[[First line\nsecond line]]\n\nWind.")).toEqual(["action", "action"]);
    expect(read.leftOut).toEqual([{ kind: "note", text: "First line\nsecond line", at: 1 }]);
  });

  it("removes boneyard across elements", () => {
    const read = readFountain("Rain.\n\n/*\nINT. CUT SCENE - DAY\n\nGone.\n*/\n\nWind.");
    expect(read.script.elements).toEqual([
      { type: "action", text: "Rain." },
      { type: "action", text: "Wind." },
    ]);
    expect(read.leftOut).toEqual([
      { kind: "boneyard", text: "INT. CUT SCENE - DAY\n\nGone.", at: 1 },
    ]);
  });

  it("removes sections and synopses, reporting each at the element after it", () => {
    const read = readFountain(
      "# Act One\n\n## The harbour\n\n= Maya arrives too late.\n\nEXT. HARBOUR - NIGHT\n\nRain.",
    );
    expect(read.script.elements).toEqual([
      { type: "sceneHeading", text: "EXT. HARBOUR - NIGHT" },
      { type: "action", text: "Rain." },
    ]);
    expect(read.leftOut).toEqual([
      { kind: "section", text: "Act One", at: 0 },
      { kind: "section", text: "The harbour", at: 0 },
      { kind: "synopsis", text: "Maya arrives too late.", at: 0 },
    ]);
  });

  it("locates a note on a discarded section before the next element, not inside it", () => {
    const read = readFountain("# Act Two [[for the cut]]\n\nThe light [[keep here]] goes out.");
    expect(read.leftOut).toEqual([
      { kind: "note", text: "for the cut", at: 0 },
      { kind: "section", text: "Act Two", at: 0 },
      { kind: "note", text: "keep here", at: 0, offset: 9 },
    ]);
  });

  it("locates a note on a discarded section right above an element before it", () => {
    const read = readFountain("# Act Two [[for the cut]]\nThe light [[keep here]] goes out.");
    expect(read.leftOut).toEqual([
      { kind: "note", text: "for the cut", at: 0 },
      { kind: "section", text: "Act Two", at: 0 },
      { kind: "note", text: "keep here", at: 0, offset: 9 },
    ]);
  });

  it("finds a note's place past the forcing syntax and indentation of each kind of line", () => {
    const read = readFountain(
      ">  Fade [[a]] out.\n\n@  Kit [[b]] (V.O.)\n  Go [[c]] now.\n~Row [[k]] row\n\n" +
        ">THE END<\n  for [[d]] now\n\n  INT. HOUSE [[e]] - DAY\n\n~Row [[f]] row\n\n" +
        ">  THE [[g]] END  <\n\n.TELESCOPE [[h]] POV\n\n  CUT [[i]] TO:\n\n  MAYA [[j]] (V.O.)\nGo.",
    );
    expect(read.leftOut).toEqual([
      { kind: "note", text: "a", at: 0, offset: 4 },
      { kind: "note", text: "b", at: 1, offset: 3 },
      { kind: "note", text: "c", at: 2, offset: 2 },
      { kind: "note", text: "k", at: 2, offset: 11 },
      { kind: "note", text: "d", at: 3, offset: 11 },
      { kind: "note", text: "e", at: 4, offset: 10 },
      { kind: "note", text: "f", at: 5, offset: 3 },
      { kind: "note", text: "g", at: 6, offset: 3 },
      { kind: "note", text: "h", at: 7, offset: 9 },
      { kind: "note", text: "i", at: 8, offset: 3 },
      { kind: "note", text: "j", at: 9, offset: 4 },
    ]);
  });

  it("keeps a note before the line's text or after its end within the line", () => {
    expect(readFountain("KEEPER\nOne.\n[[n]] ~La la.").leftOut).toEqual([
      { kind: "note", text: "n", at: 1, offset: 5 },
    ]);
    expect(readFountain("KEEPER\nGo.   [[n]]\nNow.").leftOut).toEqual([
      { kind: "note", text: "n", at: 1, offset: 3 },
    ]);
  });

  it("keeps a note before a tab or a forcing ! before the text after it", () => {
    expect(readFountain("Rain[[n]]\tfalls.")).toEqual({
      script: {
        titlePage: emptyTitlePage(),
        elements: [{ type: "action", text: "Rain    falls." }],
      },
      leftOut: [{ kind: "note", text: "n", at: 0, offset: 4 }],
    });
    expect(readFountain("\t[[here]]!Rain.")).toEqual({
      script: { titlePage: emptyTitlePage(), elements: [{ type: "action", text: "    Rain." }] },
      leftOut: [{ kind: "note", text: "here", at: 0, offset: 4 }],
    });
  });

  it("reports something after the last element at the end of the last element", () => {
    expect(readFountain("Rain.\n\nWind.\n\n[[end]]").leftOut).toEqual([
      { kind: "note", text: "end", at: 1, offset: 5 },
    ]);
  });

  it("reports a section after the last element at its end, before a final note", () => {
    expect(readFountain("Rain.\n\n# The end\n[[last]]").leftOut).toEqual([
      { kind: "section", text: "The end", at: 0, offset: 5 },
      { kind: "note", text: "last", at: 0, offset: 5 },
    ]);
  });
});

describe("spacing", () => {
  it("reports blank lines beyond one between paragraphs once, at the element after them", () => {
    const read = readFountain("Title: Rain\n\n\n\nRain.\n\n\nWind.\n\n\n\nSun.\n\n\n");
    expect(read.script.elements.map(({ text }) => text)).toEqual(["Rain.", "Wind.", "Sun."]);
    expect(read.leftOut).toEqual([{ kind: "layout", text: "extra blank lines", at: 1 }]);
  });

  it("does not count the blank lines around removed text or a page break", () => {
    const source = "Rain.\n\n[[note]]\n\nWind.\n\n# Act Two\n\n= Later.\n\nSun.\n\n===\n\nMoon.";
    expect(readFountain(source).leftOut.map(({ kind }) => kind)).toEqual([
      "note",
      "section",
      "synopsis",
    ]);
  });
});

describe("Tir's type notes", () => {
  it("set the element's type and are not reported", () => {
    const read = readFountain(".CLOSE ON THE LAMP [[tir:shot]]\n\n!A sign. [[tir:general]]");
    expect(read.script.elements).toEqual<Element[]>([
      { type: "shot", text: "CLOSE ON THE LAMP" },
      { type: "general", text: "A sign." },
    ]);
    expect(read.leftOut).toEqual([]);
  });

  it("start a new element inside a speech", () => {
    expect(elements("KEEPER\nOne.\nTwo. [[tir:dialogue]]")).toEqual([
      { type: "character", text: "KEEPER" },
      { type: "dialogue", text: "One." },
      { type: "dialogue", text: "Two." },
    ]);
  });

  it("give an empty element on a line of their own", () => {
    expect(elements("Rain.\n\n[[tir:sceneHeading]]")[1]).toEqual({
      type: "sceneHeading",
      text: "",
    });
  });

  it("are not read from boneyard", () => {
    const read = readFountain("Rain. /*tir:shot*/");
    expect(read.script.elements).toEqual([{ type: "action", text: "Rain." }]);
    expect(read.leftOut).toEqual([{ kind: "boneyard", text: "tir:shot", at: 0, offset: 5 }]);
  });

  it("set the type from the first of two on a line", () => {
    expect(types("A sign. [[tir:shot]] [[tir:general]]")).toEqual(["shot"]);
  });

  it("keep a line starting with # in the script", () => {
    expect(elements("# not a section [[tir:action]]")).toEqual([
      { type: "action", text: "# not a section" },
    ]);
  });
});

describe("files", () => {
  it("reads Windows line endings and a byte order mark", () => {
    expect(elements("\uFEFFKEEPER\r\nOne flash.\r\n")).toEqual([
      { type: "character", text: "KEEPER" },
      { type: "dialogue", text: "One flash." },
    ]);
  });

  it("reads a byte order mark before action and old Mac line endings", () => {
    expect(elements("\uFEFFRain.\rWind.")).toEqual([{ type: "action", text: "Rain.\nWind." }]);
  });

  it("drops control characters from the title page and the script", () => {
    const read = readFountain(
      "Title: Salt\u007f Line\n\n\u007fINT. LAMP ROOM - NIGHT\n\nRain\u0000 *fa\u007flls*.\u000c\n",
    );
    expect(read.script.titlePage.title).toBe("Salt Line");
    expect(read.script.elements).toEqual([
      { type: "sceneHeading", text: "INT. LAMP ROOM - NIGHT" },
      { type: "action", text: "Rain falls.", italic: [[5, 10]] },
    ]);
  });

  it("reads a file of unclosed note and boneyard openers in one pass", () => {
    const source = "[[ /* \n".repeat(75_000);
    const started = performance.now();
    readFountain(source);
    expect(performance.now() - started).toBeLessThan(2_000);
  });

  it("reads an empty file as an empty script", () => {
    expect(elements("")).toEqual([]);
  });
});

describe("Fountain file import limits", () => {
  it("accepts 50,000 compact consecutive elements without recursive classification", () => {
    const source = `${".A\n".repeat(49_999)}.B`;
    const { elements } = readFountainImport(source).script;
    expect(elements).toHaveLength(50_000);
    expect(elements.at(-1)).toEqual({ type: "sceneHeading", text: "B" });
    expect(() => readFountainImport(`${source}\n.C`)).toThrow(
      /limit of 50,000 lines and style ranges/,
    );
  });

  it("charges retained style ranges as well as lines", () => {
    const line = "*a* ".repeat(99).trimEnd();
    const source = Array(500).fill(line).join("\n");
    const [element] = readFountainImport(source).script.elements;
    expect(element?.italic).toHaveLength(49_500);
    expect(element?.italic?.at(-1)).toEqual([98_998, 98_999]);
    expect(() => readFountainImport(`${source}\nPlain`)).toThrow(
      /limit of 50,000 lines and style ranges/,
    );
  });

  it("charges a lyric's italics as a style range", () => {
    const source = Array(25_000).fill("~a").join("\n");
    expect(readFountainImport(source).script.elements).toHaveLength(1);
    expect(() => readFountainImport(`${source}\n~a`)).toThrow(
      /limit of 50,000 lines and style ranges/,
    );
  });

  it("bounds script text before layout, including expanded tabs", () => {
    const line = `${"\t".repeat(1_023)}Rain`;
    const source = Array(256).fill(line).join("\n");
    const [element] = readFountainImport(source).script.elements;
    expect(element?.text.length).toBe(1_048_831);
    expect(element?.text.slice(4_090, 4_101)).toBe("  Rain\n    ");
    expect(() => readFountainImport(`${line}!`)).toThrow(/line longer than 4,096/);
    expect(() => readFountainImport(`${source}\nA`)).toThrow(/limit of 1,048,576/);
  });

  it("counts both scanned and derived omissions in one budget without losing their locations", () => {
    const source =
      `Title: Rain\nTypist: K\n\n${"[[Cut]]\n".repeat(4_996)}` +
      "# Act One\nEXT. QUAY - DAWN #12#\n\n\nWater rises.";
    const { script, leftOut } = readFountainImport(source);
    expect(script.elements).toEqual([
      { type: "sceneHeading", text: "EXT. QUAY - DAWN" },
      { type: "action", text: "Water rises." },
    ]);
    expect(leftOut).toHaveLength(5_000);
    expect(leftOut[0]).toEqual({ kind: "titlePageField", text: "Typist", at: null });
    expect(leftOut[4_996]).toEqual({ kind: "note", text: "Cut", at: 0 });
    expect(leftOut.slice(-3)).toEqual([
      { kind: "section", text: "Act One", at: 0 },
      { kind: "sceneNumber", text: "12", at: 0 },
      { kind: "layout", text: "extra blank lines", at: 1 },
    ]);
    expect(() => readFountainImport(`${source} [[one more]]`)).toThrow(
      "The Fountain file exceeds the limit of 5,000 omissions in the import report.",
    );
  });

  it("bounds combined omission text even when the report has few rows", () => {
    const omitted = "x".repeat(4_096);
    const source = `[[${omitted}]]\n`.repeat(64);
    const { leftOut } = readFountainImport(source);
    expect(leftOut).toHaveLength(64);
    expect(leftOut.at(-1)).toEqual({ kind: "note", text: omitted, at: null });
    expect(() => readFountainImport(`${source}/*x*/`)).toThrow(
      "The Fountain file exceeds the limit of 262,144 UTF-16 code units of import report text.",
    );
  });
});
