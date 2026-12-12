import { describe, expect, it } from "vitest";
import {
  action,
  cue,
  dialogue,
  general,
  heading,
  paren,
  pick,
  seededRandom,
  shot,
  transition,
} from "../../src/core/fixtures/scripts.ts";
import { PAGINATION } from "../../src/core/format.ts";
import { type Element, emptyTitlePage, type TitlePage } from "../../src/core/model.ts";
import { pageLabel, paginate } from "../../src/core/paginate.ts";
import { compare } from "./compare.ts";
import { type PdfOptions, writeScriptPdf } from "./fixtures/write-pdf.ts";
import { readPdfText } from "./pdf-text.ts";
import { rebuild } from "./rebuild.ts";
import { report } from "./report.ts";

const WORDS =
  "the lamp harbour keeper glass night wall boat tide stair window rope salt bell light cold dark water old long slow gull".split(
    " ",
  );
const PLACES = ["LIGHTHOUSE", "HARBOUR WALL", "LAMP ROOM", "FERRY", "BOATHOUSE"];
const SPEAKERS = ["MAYA", "TOMÁS (V.O.)", "THE KEEPER", "ISLA"];
const SCENES = 14;

const brokenLines = [
  action("BANG\nThe shutters slam."),
  action("TIDE TABLE\nHigh water 05:52\nLow water 12:07"),
];
const continuedSpeaker = [
  cue("MAYA"),
  dialogue("Still here?"),
  action("The keeper says nothing."),
  cue("MAYA (CONT’D)"),
  dialogue("I thought so."),
  cue("THE KEEPER"),
  paren("(to the gulls, not unkindly, with a long look at the sea)"),
  dialogue("Go home."),
];
const dualDialogue = [
  cue("MAYA (CONT’D)"),
  dialogue("Left, then."),
  cue("TOMÁS", { dual: true }),
  dialogue("Right."),
  action("They part."),
];
const emptyLine = [general(""), action("The lamp turns.")];
const shotOfTheLamp = [shot("CLOSE ON THE LAMP"), action("It flickers.")];
const ENDS_OF_SCENES: Readonly<Record<number, readonly Element[]>> = {
  3: brokenLines,
  5: continuedSpeaker,
  7: [...dualDialogue, ...emptyLine],
  8: shotOfTheLamp,
};

function harbourScript(): Element[] {
  const next = seededRandom(2026);
  const sentence = () => {
    const text = Array.from({ length: 4 + Math.floor(next() * 12) }, () => pick(next, WORDS)).join(
      " ",
    );
    return `${text[0]?.toUpperCase()}${text.slice(1)}${pick(next, [".", ".", "?", "!"])}`;
  };
  const sentences = (most: number) =>
    Array.from({ length: 1 + Math.floor(next() * most) }, sentence).join(" ");
  const beat = (): Element[] => {
    if (next() < 0.3) return [action(sentences(4))];
    const speaker = cue(pick(next, SPEAKERS));
    const manner = next() < 0.25 ? [paren(`(${pick(next, WORDS)} ${pick(next, WORDS)})`)] : [];
    return [speaker, ...manner, dialogue(sentences(next() < 0.2 ? 9 : 3))];
  };
  const script: Element[] = [action("FADE IN:")];
  for (let scene = 0; scene < SCENES; scene++) {
    const setting = pick(next, ["INT.", "EXT."]);
    script.push(
      heading(`${setting} ${pick(next, PLACES)} - ${pick(next, ["DAY", "NIGHT"])}`),
      action(sentences(6)),
    );
    for (let i = 0; i < 3 + Math.floor(next() * 5); i++) script.push(...beat());
    script.push(...(ENDS_OF_SCENES[scene] ?? []));
    script.push(transition(pick(next, ["CUT TO:", "DISSOLVE TO:"])));
  }
  return [...script, action("THE END", { centred: true })];
}

const script = harbourScript();
const titlePage: TitlePage = {
  ...emptyTitlePage(),
  title: "Salt Line",
  credit: "Written by",
  authors: "Mara Ellison",
  contact: "Mara Ellison\n12 Harbour Row",
};

async function pdfOf(
  elements: readonly Element[],
  options: PdfOptions = {},
  linesPerPage: number = PAGINATION.linesPerPage,
) {
  const pages = paginate(elements, { linesPerPage });
  return { pages, pdf: await readPdfText(await writeScriptPdf(elements, pages, options)) };
}

describe("the parity tool on PDFs made from known scripts", () => {
  it.each<[string, PdfOptions]>([
    ["a plain PDF", {}],
    [
      "a PDF with a title page, scene numbers, CONTINUEDs and a run per word",
      { titlePage, sceneNumbers: true, continueds: true, splitRuns: true },
    ],
  ])("rebuilds %s exactly and finds every page the same", async (_name, options) => {
    const { pages, pdf } = await pdfOf(script, options);
    expect(pages.length).toBeGreaterThanOrEqual(8);
    const rebuilt = rebuild(pdf);
    expect(rebuilt.elements).toEqual(script);
    expect(rebuilt.titlePage).toBe(options.titlePage !== undefined);
    expect(rebuilt.labels).toEqual(pages.map((page) => pageLabel(page.number)));
    const mores = pages.flatMap((page) => page.lines).filter((line) => line.kind === "more");
    expect(mores.length).toBeGreaterThan(0);
    expect(rebuilt.found.mores).toBe(mores.length);
    if (options.sceneNumbers) {
      expect(rebuilt.found.marks).toBe(script.filter((e) => e.type === "sceneHeading").length);
      expect(rebuilt.found.continueds).toBe(2 * (pages.length - 1));
    }
    if (options.splitRuns) {
      const runs = pdf.pages.slice(options.titlePage ? 1 : 0).flatMap((page) => page.runs);
      expect(runs.filter(({ text }) => /\s/.test(text))).toEqual([]);
    }
    const comparison = compare(rebuilt);
    expect(comparison.starts.filter(({ same }) => !same)).toEqual([]);
    expect(comparison.tirPageCount).toBe(pages.length);
  });

  it("reports a page break moved on purpose, after pages that match", async () => {
    const usualLines = paginate(script).flatMap((page) => page.lines);
    const midPageHeading = script.findIndex(({ type }, i) => {
      const row = usualLines.find((line) => line.element === i)?.row ?? 0;
      return type === "sceneHeading" && i > 60 && row > 20;
    });
    const withBreak = script.map((element, i) =>
      i === midPageHeading ? { ...element, pageBreakBefore: true as const } : element,
    );
    const { pages, pdf } = await pdfOf(withBreak);
    const movedPage =
      pages.findIndex((page) => page.lines.some((line) => line.element === midPageHeading)) + 1;

    const rebuilt = rebuild(pdf);
    expect(rebuilt.elements).toEqual(script);
    const comparison = compare(rebuilt);
    expect(comparison.starts.slice(0, movedPage - 1).every(({ same }) => same)).toBe(true);
    expect(comparison.starts[movedPage - 1]).toMatchObject({
      same: false,
      finalDraft: { element: midPageHeading, offset: 0 },
    });
    const { producer } = pdf;
    const text = report({ name: "moved.pdf", producer, rebuilt, comparison }, "differences");
    expect(text).toContain(
      `page ${String(movedPage).padStart(4)}  differs: Final Draft starts at element ${midPageHeading + 1}`,
    );
    expect(text).toContain(`first difference on page ${movedPage}`);
  });

  it("matches at the lines per page a PDF was made with, and reports the rest", async () => {
    const { pdf } = await pdfOf(script, {}, 50);
    const at50 = compare(rebuild(pdf, 50), 50);
    expect(at50.starts.every(({ same }) => same)).toBe(true);
    const at54 = compare(rebuild(pdf), 54);
    expect(at54.starts.some(({ same }) => !same)).toBe(true);
  });

  it("ends each page where the PDF does, each starting in one speech under its repeated cue", async () => {
    const speech = Array.from(
      { length: 120 },
      (_, i) => `The tide turns at ${i + 1} and the boat waits.`,
    ).join(" ");
    const elements = [
      heading("INT. LAMP ROOM - NIGHT"),
      action("Rain."),
      cue("MAYA"),
      dialogue(speech),
      action("She stops."),
    ];
    const { pages, pdf } = await pdfOf(elements);
    expect(pages.length).toBeGreaterThanOrEqual(3);
    const rebuilt = rebuild(pdf);
    expect(rebuilt.elements).toEqual(elements);
    const { ends } = compare(rebuilt);
    expect(ends).toHaveLength(pages.length - 1);
    expect(ends.filter(({ same }) => !same)).toEqual([]);
  });
});
