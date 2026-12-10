import { describe, expect, it } from "vitest";
import { type Element, newTitlePage, type Script } from "../model.ts";
import { fountainExport } from "./losses.ts";
import { readFountain } from "./read.ts";

const FOOT = "The draft in Tir keeps all of it, and so does a file from Export Final Draft…";

describe("fountainExport", () => {
  it("lists nothing for changes that print the same", () => {
    const script: Script = {
      titlePage: { ...newTitlePage(), title: "Salt Line " },
      elements: [
        { type: "action", text: "Name:\tMaya   \nAge:\t41", bold: [[0, 6]] },
        { type: "character", text: "weiß (v.o.)", bold: [[6, 9]] },
        { type: "dialogue", text: "Rain falls.", underline: [[0, 5]] },
      ],
    };
    const { fountain, losses } = fountainExport(script);
    expect(losses).toBeNull();
    expect(readFountain(fountain).script.elements).toEqual([
      { type: "action", text: "Name: Maya\nAge: 41", bold: [[0, 5]] },
      { type: "character", text: "WEIß (V.O.)", bold: [[6, 9]] },
      { type: "dialogue", text: "Rain falls.", underline: [[0, 4]] },
    ]);
  });

  it("lists each kind of loss once, where it is first, with how many more", () => {
    const script: Script = {
      titlePage: {
        ...newTitlePage(),
        title: "Salt Line",
        authors: "  Mara Ellison",
        contact: "Mara Ellison\n\n12 Harbour Row",
      },
      elements: [
        { type: "sceneHeading", text: "  EXT. HARBOUR WALL - NIGHT" },
        { type: "character", text: "MAYA\n(V.O.)" },
        { type: "dialogue", text: "Six, not seven.", centred: true },
        { type: "character", text: "TOMÁS" },
        { type: "parenthetical", text: "\n(quietly)" },
        { type: "dialogue", text: "Six." },
        { type: "character", text: "JO\n(O.S.)" },
        { type: "dialogue", text: "Seven." },
        { type: "action", text: "Unbelievable.", bold: [[0, 6]], italic: [[2, 10]] },
      ],
    };
    expect(fountainExport(script).losses).toBe(
      [
        "A Fountain file of this draft would leave out some of what Tir shows:",
        "",
        "• Title page, Author(s): spaces at the start of a line, which Fountain's title page drops.",
        "• Title page, Contact: an empty line, which would end Fountain's title page.",
        "• Page 1, “EXT. HARBOUR WALL - NIGHT”: spaces at the start of a line, which Fountain keeps only in action.",
        "• Page 1, “MAYA”: a line break in a character cue, which Fountain puts on one line. It is in 1 more place.",
        "• Page 1, “Six, not seven.”: centring, which Fountain cannot give a cue, parenthetical or dialogue.",
        "• Page 1, “(quietly)”: an empty line or line break Fountain cannot place here.",
        "…and 1 more.",
        "",
        FOOT,
      ].join("\n"),
    );
  });

  it("lists nothing for a title field ending in a line break", () => {
    const { losses } = fountainExport({
      titlePage: { ...newTitlePage(), title: "Salt Line\n" },
      elements: [],
    });
    expect(losses).toBeNull();
  });

  it("reports both dropped indentation and an empty line in the same title field", () => {
    const { losses } = fountainExport({
      titlePage: { ...newTitlePage(), contact: "  Jo Vale\n\n555-0123" },
      elements: [],
    });
    expect(losses).toContain("Title page, Contact: an empty line");
    expect(losses).toContain("Title page, Contact: spaces at the start of a line");
  });

  it("gives the page an element starts on and its first words", () => {
    const crossing: Element = {
      type: "action",
      text: "The lighthouse keeper unbelievably keeps the lamp lit.",
      bold: [[22, 28]],
      italic: [[24, 34]],
      pageBreakBefore: true,
    };
    const script: Script = {
      titlePage: newTitlePage(),
      elements: [{ type: "action", text: "Rain." }, crossing],
    };
    const { fountain, losses } = fountainExport(script);
    expect(losses).toBe(
      [
        "A Fountain file of this draft would leave out some of what Tir shows:",
        "",
        "• Page 2, “The lighthouse keeper unbeliev…”: bold, italic or underline Fountain cannot mark, as where bold and italic cross inside a word.",
        "",
        FOOT,
      ].join("\n"),
    );
    expect(readFountain(fountain).script.elements[1]).toEqual({
      type: "action",
      text: crossing.text,
      bold: [[22, 28]],
      pageBreakBefore: true,
    });
  });

  it("gives the first page of an element that runs onto the next", () => {
    const long: Element = {
      type: "action",
      text: `The lighthouse keeper unbelievably keeps the lamp lit.${" The rain falls.".repeat(300)}`,
      bold: [[22, 28]],
      italic: [[24, 34]],
    };
    const { losses } = fountainExport({ titlePage: newTitlePage(), elements: [long] });
    expect(losses).toContain("• Page 1, “The lighthouse keeper unbeliev…”: bold, italic");
  });

  it("quotes a line of 30 characters or fewer whole, however many code units it takes", () => {
    const words = Array(6).fill("Jose\u0301").join(" ");
    const { losses } = fountainExport({
      titlePage: newTitlePage(),
      elements: [
        { type: "character", text: "MAYA" },
        { type: "dialogue", text: words, centred: true },
      ],
    });
    expect(losses).toContain(`• Page 1, “${words}”: centring`);
  });
});
