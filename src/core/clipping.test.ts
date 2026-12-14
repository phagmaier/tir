import { describe, expect, test } from "vitest";
import {
  type Clipping,
  clippingFromFountain,
  clippingToFountain,
  readClipping,
  writeClipping,
} from "./clipping.ts";
import {
  action,
  cue,
  dialogue,
  heading,
  paren,
  shot,
  textPiece,
  transition,
  wholeElements,
} from "./fixtures/scripts.ts";

describe("text from another application is read as Fountain", () => {
  test.each<[string, string, Clipping]>([
    [
      "a scene arrives as its elements",
      "INT. HARBOUR OFFICE - NIGHT\n\nRain hammers the glass.\n\nMARA\n(quietly)\nWe sail at dawn.\n\nCUT TO:\n",
      wholeElements(
        heading("INT. HARBOUR OFFICE - NIGHT"),
        action("Rain hammers the glass."),
        cue("MARA"),
        paren("(quietly)"),
        dialogue("We sail at dawn."),
        transition("CUT TO:"),
      ),
    ],
    [
      "a line of prose is text, for the element at the caret",
      "She waits by the door.",
      textPiece(action("She waits by the door.")),
    ],
    [
      "lines of prose with no blank line between are one paragraph, so text",
      "It was late.\nNobody came.",
      textPiece(action("It was late.\nNobody came.")),
    ],
    [
      "paragraphs of prose are action elements",
      "It was late.\n\nNobody came.\n",
      wholeElements(action("It was late."), action("Nobody came.")),
    ],
    [
      "a lone scene heading is an element",
      "EXT. PIER - DAWN",
      wholeElements(heading("EXT. PIER - DAWN")),
    ],
    [
      "a title page is script, so a paste never sets one",
      "Title: Salt Line\nAuthor: Mara Ellison\n\nINT. HOUSE - DAY",
      wholeElements(action("Title: Salt Line\nAuthor: Mara Ellison"), heading("INT. HOUSE - DAY")),
    ],
    [
      "notes, boneyard, sections and synopses are left out, as an import leaves them",
      "# Act One\n\n= The storm comes.\n\nINT. HOUSE - DAY\n\nMara waits. [[check this]]\n\n/* She runs. */\n",
      wholeElements(heading("INT. HOUSE - DAY"), action("Mara waits.")),
    ],
    [
      "centred text, a forced break, dual dialogue, emphasis and Tir's type notes",
      "===\n\n>THE END<\n\nMAYA\nSix.\n\nTOMÁS ^\n**Seven.**\n\n.CLOSE ON THE LAMP [[tir:shot]]",
      wholeElements(
        action("THE END", { centred: true, pageBreakBefore: true }),
        cue("MAYA"),
        dialogue("Six."),
        cue("TOMÁS", { dual: true }),
        dialogue("Seven.", { bold: [[0, 6]] }),
        shot("CLOSE ON THE LAMP"),
      ),
    ],
    ["nothing but blank lines holds nothing", "\n  \n\n", wholeElements()],
  ])("%s", (_name, fountain, expected) => {
    expect(clippingFromFountain(fountain)).toEqual(expected);
  });
});

describe("control characters never arrive with a paste", () => {
  test("text from another application loses them", () => {
    expect(clippingFromFountain("Rain\u007f falls.\u000c")).toEqual(
      textPiece(action("Rain falls.")),
    );
  });

  test("a clipping loses them, with styles on the same letters", () => {
    const copied = writeClipping(textPiece(action("Rain\u007f falls.", { bold: [[6, 11]] })));
    expect(readClipping(copied)).toEqual(textPiece(action("Rain falls.", { bold: [[5, 10]] })));
  });
});

describe("a copy gives other applications Fountain", () => {
  test.each<[string, Clipping, string]>([
    [
      "a scene, each element as Fountain infers it",
      wholeElements(
        heading("INT. HARBOUR OFFICE - NIGHT"),
        action("Rain hammers the glass."),
        cue("MARA"),
        paren("(quietly)"),
        dialogue("We sail at dawn."),
        transition("CUT TO:"),
      ),
      "INT. HARBOUR OFFICE - NIGHT\n\nRain hammers the glass.\n\nMARA\n(quietly)\nWe sail at dawn.\n\nCUT TO:",
    ],
    [
      "a printed cue and action Fountain would misread",
      wholeElements(cue("mara"), dialogue("Hi."), action("INT. is short for interior.")),
      "MARA\nHi.\n\n!INT. is short for interior.",
    ],
    [
      "the extra markers for Fountain files do not appear on the clipboard",
      wholeElements(
        cue("Title: Ray"),
        dialogue("Go."),
        action("מאיה\nGo."),
        cue("cut to:"),
        dialogue("Go."),
      ),
      "TITLE: RAY\nGo.\n\nמאיה\nGo.\n\nCUT TO:\nGo.",
    ],
    [
      "styles, centring, a forced break and dual dialogue",
      wholeElements(
        cue("MAYA"),
        dialogue("Six."),
        cue("TOMÁS", { dual: true }),
        dialogue("Seven.", { bold: [[0, 6]] }),
        action("THE END", { centred: true, pageBreakBefore: true }),
      ),
      "MAYA\nSix.\n\nTOMÁS ^\n**Seven.**\n\n===\n\n>THE END<",
    ],
    [
      "a shot, which Fountain lacks, with Tir's type note",
      wholeElements(shot("CLOSE ON THE LAMP")),
      ".CLOSE ON THE LAMP [[tir:shot]]",
    ],
    [
      "parts of elements, each as an element of its type",
      { elements: [action("alls."), cue("MA")], openStart: true, openEnd: true },
      "alls.\n\n@MA",
    ],
    [
      "text from within a cue prints without element syntax",
      textPiece(cue("ra (v.o.)", { bold: [[0, 2]] })),
      "**RA** (V.O.)",
    ],
    [
      "text with emphasis and characters Fountain would read as emphasis",
      textPiece(action("the gate, 5*3", { italic: [[4, 8]] })),
      "the *gate*, 5\\*3",
    ],
  ])("%s", (_name, clipping, fountain) => {
    expect(clippingToFountain(clipping)).toBe(fountain);
  });

  test("and reading that Fountain back gives the same elements", () => {
    const scene = wholeElements(
      heading("INT. HARBOUR OFFICE - NIGHT", { pageBreakBefore: true }),
      action("Rain hammers the glass.", { underline: [[0, 4]] }),
      cue("MAYA"),
      paren("(quietly)"),
      dialogue("Six."),
      cue("TOMÁS", { dual: true }),
      dialogue("Seven."),
      shot("CLOSE ON THE LAMP"),
      action("THE END", { centred: true }),
    );
    expect(clippingFromFountain(clippingToFountain(scene))).toEqual(scene);
  });
});

describe("within Tir the clipboard carries the clipping itself", () => {
  test("which reads back exactly, open ends, styles and formats included", () => {
    const clipping: Clipping = {
      elements: [
        dialogue("ight.", { centred: true }),
        cue("TOMÁS", { dual: true }),
        dialogue("Seven.", { bold: [[0, 5]], italic: [[2, 6]] }),
        action("THE", { pageBreakBefore: true, underline: [[0, 3]] }),
      ],
      openStart: true,
      openEnd: true,
    };
    expect(readClipping(writeClipping(clipping))).toEqual(clipping);
  });

  test.each([
    ["nothing, as when another application copied", ""],
    ["text that is not JSON", "MARA\nHi."],
    ["another format", '{"format":"tir-draft","version":1,"elements":[]}'],
    [
      "a newer version",
      '{"format":"tir-clipping","version":2,"openStart":false,"openEnd":false,"elements":[{"type":"action","text":"A"}]}',
    ],
    [
      "an unknown element type",
      '{"format":"tir-clipping","version":1,"openStart":false,"openEnd":false,"elements":[{"type":"lyric","text":"A"}]}',
    ],
    [
      "dual dialogue on an action",
      '{"format":"tir-clipping","version":1,"openStart":false,"openEnd":false,"elements":[{"type":"action","text":"A","dual":true}]}',
    ],
    [
      "no open ends",
      '{"format":"tir-clipping","version":1,"elements":[{"type":"action","text":"A"}]}',
    ],
    [
      "no elements",
      '{"format":"tir-clipping","version":1,"openStart":false,"openEnd":false,"elements":[]}',
    ],
  ])("and refuses %s, so a paste reads the text instead", (_name, data) => {
    expect(readClipping(data)).toBeNull();
  });
});
