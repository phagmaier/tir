import { describe, expect, it } from "vitest";
import { pick, seededRandom } from "../fixtures/scripts.ts";
import { type Span, STYLES, type Style } from "../model.ts";
import { parseInline, plainOffsets, visibleStyles, writeInline } from "./inline.ts";

type StyledLine = { text: string } & Record<Style, Span[]>;

function styled(text: string, spans: Partial<Record<Style, Span[]>> = {}): StyledLine {
  return { text, bold: [], italic: [], underline: [], ...spans };
}

describe("parseInline: the spec's emphasis examples", () => {
  it.each([
    ["*italics*", styled("italics", { italic: [[0, 7]] })],
    ["**bold**", styled("bold", { bold: [[0, 4]] })],
    ["***bold italics***", styled("bold italics", { bold: [[0, 12]], italic: [[0, 12]] })],
    ["_underline_", styled("underline", { underline: [[0, 9]] })],
    ["code: **\\*9765\\***", styled("code: *9765*", { bold: [[6, 12]] })],
  ])("%s", (line, expected) => {
    expect(parseInline(line)).toEqual(expected);
  });
});

describe("parseInline: spaces around the delimiters decide whether they pair", () => {
  it.each([
    [
      "He dialed *69 and then *23, and then hung up.",
      styled("He dialed *69 and then *23, and then hung up."),
    ],
    [
      "He dialed *69 and then 23*, and then hung up.",
      styled("He dialed 69 and then 23, and then hung up.", { italic: [[10, 24]] }),
    ],
    [
      "He dialed *69 and then 23\\*, and then hung up.",
      styled("He dialed *69 and then 23*, and then hung up."),
    ],
  ])("%s", (line, expected) => {
    expect(parseInline(line)).toEqual(expected);
  });
});

describe("parseInline: combinations and escapes", () => {
  it.each([
    ["_**bold underline**_", styled("bold underline", { bold: [[0, 14]], underline: [[0, 14]] })],
    [
      "*italic **both** italic*",
      styled("italic both italic", { bold: [[7, 11]], italic: [[0, 18]] }),
    ],
    ["**a*b***", styled("ab", { bold: [[0, 2]], italic: [[1, 2]] })],
    ["an * alone and _ alone", styled("an * alone and _ alone")],
    ["**unclosed bold", styled("**unclosed bold")],
    ["a\\\\b \\_c\\_ \\[\\[", styled("a\\b _c_ [[")],
    ["C:\\Users stays", styled("C:\\Users stays")],
    ["Tomás *dijo* «sí»", styled("Tomás dijo «sí»", { italic: [[6, 10]] })],
  ])("%s", (line, expected) => {
    expect(parseInline(line)).toEqual(expected);
  });

  it("leaves a marker inside a closed pair unable to open", () => {
    expect(parseInline("*a _b* c_")).toEqual(styled("a _b c_", { italic: [[0, 4]] }));
  });

  it("keeps a run that can open and close from pairing with one making a multiple of three", () => {
    expect(parseInline("*foo**bar**baz*")).toEqual(
      styled("foobarbaz", { bold: [[3, 6]], italic: [[0, 9]] }),
    );
  });
});

describe("plainOffsets", () => {
  it.each([
    ["*a**", [0, 0, 1, 1, 2]],
    ["**a*b***", [0, 0, 0, 1, 1, 2, 2, 2, 2]],
    ["\\*a **b***", [0, 0, 1, 2, 3, 3, 3, 4, 4, 4, 5]],
  ])("places each column of %s where it falls in the plain text", (line, offsets) => {
    const columns = Array.from({ length: line.length + 1 }, (_, column) => column);
    expect(plainOffsets(line, columns)).toEqual(offsets);
  });
});

describe("writeInline", () => {
  it.each([
    ["plain text", styled("plain text"), "plain text"],
    ["a bold word", styled("bold word", { bold: [[0, 4]] }), "**bold** word"],
    ["bold and italic", styled("both", { bold: [[0, 4]], italic: [[0, 4]] }), "***both***"],
    [
      "every style opening together, underline outermost",
      styled("all", { bold: [[0, 3]], italic: [[0, 3]], underline: [[0, 3]] }),
      "_***all***_",
    ],
    [
      "bold nested in underline",
      styled("under it", { underline: [[0, 8]], bold: [[6, 8]] }),
      "_under **it**_",
    ],
    ["escaped syntax", styled("a*b_c\\d [[x]]"), "a\\*b\\_c\\\\d \\[\\[x]]"],
    ["each [ in a run of them", styled("[[[a [b"), "\\[\\[\\[a [b"],
    [
      "each [ in a run of them beside a style",
      styled("[[[a [b", { bold: [[3, 4]] }),
      "\\[\\[\\[**a** [b",
    ],
    [
      "a / before a bold marker, which would open boneyard",
      styled("and/or", { bold: [[4, 6]] }),
      "and\\/**or**",
    ],
    [
      "whitespace at a span's edge outside its markers",
      styled("say it now", { bold: [[3, 7]] }),
      "say **it** now",
    ],
    [
      "underline and bold crossing at a word boundary",
      styled("under both bold", { underline: [[0, 10]], bold: [[6, 15]] }),
      "_under **both**_ **bold**",
    ],
    [
      "an underline ending on a space, stopped at the word",
      styled("a b", { underline: [[0, 2]] }),
      "_a_ b",
    ],
    [
      "an underline starting on a space, started at the word",
      styled("a b", { underline: [[1, 3]] }),
      "a _b_",
    ],
    [
      "bold on both words around an unstyled space, across it",
      styled("a b", {
        bold: [
          [0, 1],
          [2, 3],
        ],
      }),
      "**a b**",
    ],
    [
      "bold and italic crossing inside a word, without the italic",
      styled("abc", { bold: [[0, 2]], italic: [[1, 3]] }),
      "**ab**c",
    ],
  ])("writes %s", (_name, input, expected) => {
    expect(writeInline(input)).toBe(expected);
  });
});

describe("writeInline then parseInline", () => {
  it("keeps the text and every visible character's styles when styles cover whole words", () => {
    const next = seededRandom(20261126);
    for (let round = 0; round < 3000; round++) {
      const words = Array.from({ length: 1 + Math.floor(next() * 6) }, () =>
        Array.from({ length: 1 + Math.floor(next() * 4) }, () =>
          pick(next, [..."abé*_\\[]!.#"]),
        ).join(""),
      );
      let text = "";
      const bounds: Span[] = [];
      for (const word of words) {
        if (text) text += pick(next, [" ", " ", "  "]);
        bounds.push([text.length, text.length + word.length]);
        text += word;
      }
      const input = styled(text);
      for (const style of STYLES) {
        for (let k = Math.floor(next() * 3); k > 0; k--) {
          const a = Math.floor(next() * bounds.length);
          const b = Math.floor(next() * bounds.length);
          const first = bounds[Math.min(a, b)] as Span;
          const last = bounds[Math.max(a, b)] as Span;
          input[style].push([first[0], last[1]]);
        }
      }
      const written = writeInline(input);
      const parsed = parseInline(written);
      expect({ written, text: parsed.text, styles: visibleStyles(parsed) }).toEqual({
        written,
        text,
        styles: visibleStyles(input),
      });
    }
  });

  it("always keeps the text exactly, wherever styles start and end", () => {
    const next = seededRandom(42);
    for (let round = 0; round < 3000; round++) {
      const length = 1 + Math.floor(next() * 14);
      const text = Array.from({ length }, () => pick(next, [..."ab cdé *_\\[]!."])).join("");
      const input = styled(text);
      for (const style of STYLES) {
        for (let k = Math.floor(next() * 3); k > 0; k--) {
          const a = Math.floor(next() * (length + 1));
          const b = Math.floor(next() * (length + 1));
          if (a !== b) input[style].push([Math.min(a, b), Math.max(a, b)]);
        }
      }
      const written = writeInline(input);
      expect({ written, text: parseInline(written).text }).toEqual({ written, text });
    }
  });
});
