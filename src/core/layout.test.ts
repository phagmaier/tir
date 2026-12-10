import { describe, expect, it } from "vitest";
import { el } from "./fixtures/scripts.ts";
import { cellStarts, graphemeCount, type Layout, LayoutCache, layoutElement } from "./layout.ts";
import type { Element, ElementType } from "./model.ts";

const shown = (layout: Layout) => layout.lines.map((line) => line.text);
const xs = (layout: Layout) => layout.lines.map((line) => Number(line.x.toFixed(4)));

describe("each element's indent, spacing and capitals", () => {
  it.each<[ElementType, string, string, number, number]>([
    ["sceneHeading", "int. lighthouse - night", "INT. LIGHTHOUSE - NIGHT", 1.5, 2],
    ["action", "The lamp turns.", "The lamp turns.", 1.5, 1],
    ["character", "maya (v.o.)", "MAYA (V.O.)", 3.5, 1],
    ["parenthetical", "(quietly)", "(quietly)", 2.9, 0],
    ["dialogue", "Go on.", "Go on.", 2.5, 0],
    ["transition", "cut to:", "CUT TO:", 6.4, 1],
    ["shot", "close on the lamp", "CLOSE ON THE LAMP", 1.5, 2],
    ["general", "A note.", "A note.", 1.5, 0],
  ])("%s", (type, text, expected, x, spaceBefore) => {
    const layout = layoutElement(el(type, text));
    expect(layout).toEqual({
      spaceBefore,
      lines: [{ start: 0, end: text.length, text: expected, x }],
    });
  });
});

describe("wrapping at each element's width", () => {
  it("fits 61 characters of action on a line, and breaks at the last space that fits", () => {
    const text = Array(13).fill("abcd").join(" ");
    const layout = layoutElement(el("action", text));
    expect(shown(layout)).toEqual([Array(12).fill("abcd").join(" "), "abcd"]);
    expect(layout.lines.map((l) => [l.start, l.end])).toEqual([
      [0, 59],
      [60, 64],
    ]);
  });

  it("keeps a line of exactly 61 characters whole, one more than the indents give", () => {
    const full = ["abcdefg", ...Array(9).fill("abcde")].join(" ");
    expect(shown(layoutElement(el("action", full)))).toEqual([full]);
    expect(shown(layoutElement(el("action", `${full} x`)))).toEqual([full, "x"]);
  });

  it("wraps dialogue at 35 characters", () => {
    const layout = layoutElement(el("dialogue", "You said the boat leaves at six, not seven."));
    expect(shown(layout)).toEqual(["You said the boat leaves at six,", "not seven."]);
    expect(xs(layout)).toEqual([2.5, 2.5]);
  });

  it("wraps a cue at 38 characters", () => {
    expect(shown(layoutElement(el("character", "THE OLD WOMAN WHO KEEPS THE LIGHTHOUSE")))).toEqual(
      ["THE OLD WOMAN WHO KEEPS THE LIGHTHOUSE"],
    );
    const name = "THE OLD MAN WHO KEEPS THE LIGHTHOUSE ON";
    expect(shown(layoutElement(el("character", name)))).toEqual([
      "THE OLD MAN WHO KEEPS THE LIGHTHOUSE",
      "ON",
    ]);
  });

  it("gives a parenthetical's first line 26 characters from 2.9 in, then 25 from 3.0 in", () => {
    const text = `(${"a".repeat(24)} ${"b".repeat(22)} c)`;
    const layout = layoutElement(el("parenthetical", text));
    expect(shown(layout)).toEqual([`(${"a".repeat(24)}`, `${"b".repeat(22)} c)`]);
    expect(xs(layout)).toEqual([2.9, 3.0]);
    const exact = layoutElement(el("parenthetical", `(${"a".repeat(25)} ${"b".repeat(25)}`));
    expect(shown(exact)).toEqual([`(${"a".repeat(25)}`, "b".repeat(25)]);
  });

  it("right-aligns every line of a transition at 7.10 in, 16 characters wide", () => {
    const layout = layoutElement(el("transition", "slow fade to the harbour at dawn:"));
    expect(shown(layout)).toEqual(["SLOW FADE TO THE", "HARBOUR AT DAWN:"]);
    expect(xs(layout)).toEqual([5.5, 5.5]);
    expect(xs(layoutElement(el("transition", "MATCH CUT TO:")))).toEqual([5.8]);
  });

  it("breaks after a hyphen inside a word, which may hang one past the width", () => {
    expect(
      shown(layoutElement(el("dialogue", "Everybody in the harbour has a well-known secret."))),
    ).toEqual(["Everybody in the harbour has a well-", "known secret."]);
    expect(
      shown(layoutElement(el("dialogue", "Everybody in the harbour has a wells-known secret."))),
    ).toEqual(["Everybody in the harbour has a", "wells-known secret."]);
    expect(shown(layoutElement(el("dialogue", "I never said you ought to go, Tomás-")))).toEqual([
      "I never said you ought to go, Tomás-",
    ]);
    expect(
      shown(layoutElement(el("dialogue", "The lamp was lit and the door shut - then the wind."))),
    ).toEqual(["The lamp was lit and the door shut -", "then the wind."]);
    expect(
      shown(layoutElement(el("dialogue", "I waited by the old harbour wall--then left."))),
    ).toEqual(["I waited by the old harbour wall--", "then left."]);
    expect(
      shown(layoutElement(el("dialogue", "I waited by the old harbour, sure - then left."))),
    ).toEqual(["I waited by the old harbour, sure -", "then left."]);
  });

  it("never breaks between the two hyphens of a double hyphen", () => {
    expect(
      shown(layoutElement(el("dialogue", "I waited by the old harbour seawall--then left."))),
    ).toEqual(["I waited by the old harbour", "seawall--then left."]);
  });

  it("drops spaces at a break and keeps runs of spaces inside a line", () => {
    const text = `${"a".repeat(57)}    word  two`;
    expect(shown(layoutElement(el("action", text)))).toEqual(["a".repeat(57), "word  two"]);
  });
});

describe("centred text", () => {
  it("centres each line between the element's indents", () => {
    const layout = layoutElement(el("action", "THE END\nfor now", { centred: true }));
    expect(shown(layout)).toEqual(["THE END", "for now"]);
    expect(xs(layout)).toEqual([4.15, 4.15]);
  });
});

describe("line breaks inside an element", () => {
  it("start a new line at the element's indent, keeping action's leading spaces", () => {
    const layout = layoutElement(el("action", "TIDE TABLE\n  High water 05:52"));
    expect(layout.lines).toEqual([
      { start: 0, end: 10, text: "TIDE TABLE", x: 1.5 },
      { start: 11, end: 29, text: "  High water 05:52", x: 1.5 },
    ]);
  });

  it("give a parenthetical's later lines the 3.0 in indent", () => {
    expect(xs(layoutElement(el("parenthetical", "(to the gulls,\nnot unkindly)")))).toEqual([
      2.9, 3.0,
    ]);
  });

  it("keep an empty line", () => {
    expect(shown(layoutElement(el("dialogue", "One.\n\nTwo.")))).toEqual(["One.", "", "Two."]);
  });
});

describe("edge cases", () => {
  it("lays out an empty element as one empty line", () => {
    expect(layoutElement(el("action", ""))).toEqual({
      spaceBefore: 1,
      lines: [{ start: 0, end: 0, text: "", x: 1.5 }],
    });
    expect(layoutElement(el("transition", "")).lines).toEqual([
      { start: 0, end: 0, text: "", x: 7.1 },
    ]);
  });

  it("breaks a word longer than a line where the line is full", () => {
    const word = "x".repeat(70);
    expect(shown(layoutElement(el("action", `a ${word}`)))).toEqual([
      "a",
      "x".repeat(61),
      "x".repeat(9),
    ]);
    expect(shown(layoutElement(el("dialogue", "y".repeat(40))))).toEqual([
      "y".repeat(35),
      "y".repeat(5),
    ]);
  });

  it("fills a line with the start of an overwide word after a typed indent", () => {
    const layout = layoutElement(el("action", `  ${"x".repeat(70)}`));
    expect(layout.lines.map(({ start, end, text }) => [start, end, text])).toEqual([
      [0, 61, `  ${"x".repeat(59)}`],
      [61, 72, "x".repeat(11)],
    ]);
  });

  it("counts an accented letter as one character, composed or not", () => {
    const composed = "é".repeat(60);
    const decomposed = "e\u0301".repeat(60);
    expect(layoutElement(el("action", composed)).lines).toHaveLength(1);
    const layout = layoutElement(el("action", `${decomposed} é`));
    expect(layout.lines.map((l) => [l.start, l.end])).toEqual([
      [0, 120],
      [121, 122],
    ]);
  });

  it("counts other non-ASCII characters as one each", () => {
    const text = `${"—".repeat(30)}${"ñ".repeat(29)}👍 next`;
    const layout = layoutElement(el("action", text));
    expect(shown(layout)).toEqual([`${"—".repeat(30)}${"ñ".repeat(29)}👍`, "next"]);
    expect(layout.lines[0]?.end).toBe(61);
  });

  it("counts characters as the platform's grapheme segmentation does", () => {
    const segmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" });
    const misses: string[] = [];
    for (let code = 0; code <= 0xffff; code++) {
      if (code >= 0xd800 && code <= 0xdfff) continue;
      const char = String.fromCharCode(code);
      for (const text of [`a${char}a`, `\u1100${char}`, `${char}\u1161`, `\uac00${char}`]) {
        if (graphemeCount(text) !== [...segmenter.segment(text)].length) {
          misses.push(`U+${code.toString(16).toUpperCase().padStart(4, "0")}`);
          break;
        }
      }
    }
    expect(misses).toEqual([]);
    expect(layoutElement(el("dialogue", "a\u200c".repeat(40))).lines[0]).toMatchObject({
      start: 0,
      end: 70,
    });
  });

  it("starts a cell at each grapheme and then the text's end, one cell to each code unit of plain text", () => {
    expect(cellStarts("e\u0301👍a")).toEqual([0, 2, 4, 5]);
    expect(cellStarts("plain - text")).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
  });

  it("capitalises accented letters but keeps ß, whose capital is two letters", () => {
    expect(shown(layoutElement(el("character", "josé straße")))).toEqual(["JOSÉ STRAßE"]);
  });

  it("right-aligns a transition by its visible width, ignoring trailing spaces", () => {
    expect(xs(layoutElement(el("transition", "CUT TO:   ")))).toEqual([6.4]);
  });
});

describe('dual dialogue columns (findings, "Dual dialogue")', () => {
  it.each<["left" | "right", ElementType, number]>([
    ["left", "character", 2.6875],
    ["left", "parenthetical", 1.75],
    ["left", "dialogue", 1.5],
    ["right", "character", 5.8125],
    ["right", "parenthetical", 4.875],
    ["right", "dialogue", 4.625],
  ])("%s column %s starts at %s in", (column, type, x) => {
    expect(xs(layoutElement(el(type, "(Yes)"), column))).toEqual([x]);
  });

  it("wraps column dialogue at 29 characters", () => {
    const layout = layoutElement(
      el("dialogue", "Six o'clock, I said, and not a minute later."),
      "left",
    );
    expect(shown(layout)).toEqual(["Six o'clock, I said, and not", "a minute later."]);
  });

  it("leaves other elements in their usual place", () => {
    expect(xs(layoutElement(el("action", "Rain."), "right"))).toEqual([1.5]);
  });
});

describe("the layout cache", () => {
  it("keeps the same text apart when type, centring or column differ", () => {
    const text = "The lamp went out before the boat came in.";
    const cases: [Element, ("left" | "right")?][] = [
      [el("action", text)],
      [el("action", text, { centred: true })],
      [el("dialogue", text)],
      [el("dialogue", text), "left"],
      [el("dialogue", text), "right"],
      [el("character", text)],
    ];
    const cache = new LayoutCache();
    for (let run = 0; run < 2; run++) {
      cache.startRun();
      for (const [element, column] of cases) {
        expect(cache.layout(element, column)).toEqual(layoutElement(element, column));
      }
    }
  });

  it("reuses each layout while every run uses it, and lays out afresh one a run skipped", () => {
    const kept = el("action", "The lamp went out.");
    const centred = el("action", "THE END", { centred: true });
    const skipped = el("action", "The boat came in.");
    const cache = new LayoutCache();
    cache.startRun();
    const first = {
      kept: cache.layout(kept),
      centred: cache.layout(centred),
      skipped: cache.layout(skipped),
    };
    cache.startRun();
    expect(cache.layout(kept)).toBe(first.kept);
    expect(cache.layout(centred)).toBe(first.centred);
    cache.startRun();
    expect(cache.layout(kept)).toBe(first.kept);
    const again = cache.layout(skipped);
    expect(again).not.toBe(first.skipped);
    expect(again).toEqual(first.skipped);
  });
});
