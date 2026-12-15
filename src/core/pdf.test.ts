import { readFileSync } from "node:fs";
import fontkit, { type Font } from "@cantoo/fontkit";
import {
  decodePDFRawStream,
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFName,
  type PDFRawStream,
  PDFRef,
  PDFStream,
} from "@cantoo/pdf-lib";
import { getDocumentProxy } from "unpdf";
import { describe, expect, it } from "vitest";
import { el, everyFormat } from "./fixtures/scripts.ts";
import {
  type Element,
  emptyTitlePage,
  newTitlePage,
  type Script,
  type Span,
  type TitlePage,
} from "./model.ts";
import { type PageLineKind, paginate } from "./paginate.ts";
import { type FontFace, type PdfFonts, type PdfOptions, writePdf } from "./pdf.ts";
import { PdfRefusal, type Refusal, refusalMessage } from "./pdf-preflight.ts";

const FONT_FILES: Readonly<Record<FontFace, string>> = {
  regular: "Regular",
  bold: "Bold",
  italic: "Italic",
  boldItalic: "BoldItalic",
};
const FACES = Object.keys(FONT_FILES) as FontFace[];
const family = (name: string) =>
  Object.fromEntries(
    FACES.map((face) => [
      face,
      readFileSync(new URL(`../ui/fonts/${name}-${FONT_FILES[face]}.ttf`, import.meta.url)),
    ]),
  ) as unknown as Record<FontFace, Uint8Array>;
const fonts: PdfFonts = {
  courierPrime: family("CourierPrime"),
  cyrillic: family("CourierPrimeCyrillic"),
};

const REGULAR = "TIRAAA+CourierPrime-Regular";
const BOLD = "TIRAAB+CourierPrime-Bold";
const ITALIC = "TIRAAC+CourierPrime-Italic";
const BOLD_ITALIC = "TIRAAD+CourierPrime-BoldItalic";
const CYRILLIC = "TIRAAE+CourierPrime";
const CYRILLIC_BOLD = "TIRAAF+CourierPrime-Bold";

const ACUTE = "\u0301";
const DIAERESIS = "\u0308";
const BREVE = "\u0306";
const COMMA_BELOW = "\u0326";
const SOFT_HYPHEN = "\u00ad";
const ZERO_WIDTH_SPACE = "\u200b";
const OHM_SIGN = "\u2126";
const ANGSTROM_SIGN = "\u212B";

const PAPER_WIDTH_IN = 8.5;
const PAPER_HEIGHT_IN = 11;
const INCH_PT = 72;
const LETTER_HEIGHT_PT = PAPER_HEIGHT_IN * INCH_PT;
const CELLS_PER_INCH = 10;
const CELL_PT = INCH_PT / CELLS_PER_INCH;
const ROW_PT = 12;
const FONT_PT = 12;
const TOP_MARGIN_IN = 1;
const BOTTOM_MARGIN_FROM_TOP_IN = 10;
const TITLE_TOP_IN = 3.5;
const ROWS_PER_INCH = 6;
const COURIER_PRIME_EM = { units: 2048, ascent: 1600, descent: 700 };
const HALF_LEADING_BASELINE_PT =
  (ROW_PT +
    ((COURIER_PRIME_EM.ascent - COURIER_PRIME_EM.descent) / COURIER_PRIME_EM.units) * FONT_PT) /
  2;

interface Across {
  readonly left: number;
  readonly right: number;
}
const MARGINS: Across = { left: 1.5, right: 7.5 };
const LEFT_COLUMN: Across = { left: 1.5, right: 4.375 };
const RIGHT_COLUMN: Across = { left: 4.625, right: 7.5 };
const PAPER_EDGE_CELLS = (PAPER_WIDTH_IN - MARGINS.left) * CELLS_PER_INCH;
const DUAL_PARENTHETICAL_LEFT_IN = 1.75;
const CUE_LEFT_IN = 3.5;
const DIALOGUE_LEFT_IN = 2.5;
const TRANSITION_RIGHT_IN = 7.1;
const PAGE_NUMBER_TOP_IN = 0.5;
const NEXT_COLUMN_GAP_CELLS = 2;

const cellsOf = (text: string) => [...text].length;
const inches = (from: number, cells = 0) => from * INCH_PT + cells * CELL_PT;
const centredIn = ({ left, right }: Across, text: string) =>
  ((left + right) / 2) * INCH_PT - (cellsOf(text) * CELL_PT) / 2;
const endingAt = (at: number, text: string) => at * INCH_PT - cellsOf(text) * CELL_PT;
const baselineBelow = (topIn: number) =>
  LETTER_HEIGHT_PT - topIn * INCH_PT - HALF_LEADING_BASELINE_PT;
const rowTopY = (row: number) => LETTER_HEIGHT_PT - TOP_MARGIN_IN * INCH_PT - ROW_PT * row;
const rowY = (row: number) => rowTopY(row) - HALF_LEADING_BASELINE_PT;
const titleRowY = (row: number) => baselineBelow(TITLE_TOP_IN + row / ROWS_PER_INCH);
const rowAboveFootY = (row: number) =>
  baselineBelow(BOTTOM_MARGIN_FROM_TOP_IN - row / ROWS_PER_INCH);

interface ReadLine {
  readonly text: string;
  readonly x: number;
  readonly y: number;
}

interface TextItem {
  readonly str: string;
  readonly transform: readonly number[];
  readonly width: number;
}

async function readBack(bytes: Uint8Array) {
  const pdf = await getDocumentProxy(new Uint8Array(bytes));
  const pages: ReadLine[][] = [];
  for (let number = 1; number <= pdf.numPages; number++) {
    const page = await pdf.getPage(number);
    const items = ((await page.getTextContent()).items as TextItem[])
      .filter((item) => item.str.trim() !== "" && item.transform)
      .map((item) => ({ ...item, x: item.transform[4] as number, y: item.transform[5] as number }))
      .sort((a, b) => b.y - a.y || a.x - b.x);
    const lines: { text: string; x: number; y: number; end: number }[] = [];
    for (const item of items) {
      const last = lines.at(-1);
      const gap = last ? Math.round((item.x - last.end) / CELL_PT) : 0;
      if (last && Math.abs(last.y - item.y) < 0.01 && gap < NEXT_COLUMN_GAP_CELLS) {
        last.text += " ".repeat(Math.max(0, gap)) + item.str;
        last.end = item.x + item.width;
      } else {
        lines.push({ text: item.str, x: item.x, y: item.y, end: item.x + item.width });
      }
    }
    pages.push(lines.map(({ text, x, y }) => ({ text, x, y })));
  }
  return { pdf, pages };
}

type ReadPdf = Awaited<ReturnType<typeof readBack>>["pdf"];

async function propertiesOf(pdf: ReadPdf): Promise<Record<string, unknown>> {
  return (await pdf.getMetadata()).info as Record<string, unknown>;
}

async function bookmarksOf(pdf: ReadPdf) {
  return Promise.all(
    ((await pdf.getOutline()) ?? []).map(async (item) => {
      const [page, kind, left, top] = item.dest as [object, { name: string }, null, number];
      const index = await pdf.getPageIndex(page as never);
      return { title: item.title, page: index, kind: kind.name, left, top };
    }),
  );
}

async function pageItems(bytes: Uint8Array, number: number): Promise<TextItem[]> {
  const pdf = await getDocumentProxy(new Uint8Array(bytes));
  return (await (await pdf.getPage(number)).getTextContent()).items as TextItem[];
}

function lineAt(lines: readonly ReadLine[], text: string, nth = 0): ReadLine {
  const line = lines.filter((candidate) => candidate.text === text)[nth];
  if (!line) throw new Error(`No line “${text}” in ${JSON.stringify(lines.map((l) => l.text))}`);
  return line;
}

function expectAt(line: ReadLine, x: number, y: number): void {
  expect(line.x).toBeCloseTo(x, 3);
  expect(line.y).toBeCloseTo(y, 3);
}

interface DrawnText {
  readonly font: string | undefined;
  readonly x: number;
  readonly y: number;
}

interface Rule {
  readonly from: number;
  readonly to: number;
  readonly y: number;
  readonly thickness: number;
}

async function drawn(bytes: Uint8Array) {
  const doc = await PDFDocument.load(bytes);
  return doc.getPages().map((page) => {
    const fonts = page.node.Resources()?.lookupMaybe(PDFName.of("Font"), PDFDict);
    const baseFont = (key: string) => {
      const font = doc.context.lookup(fonts?.get(PDFName.of(key)), PDFDict);
      return font.get(PDFName.of("BaseFont"))?.toString().slice(1);
    };
    const contents = page.node.Contents();
    const streams = contents instanceof PDFArray ? contents.asArray() : contents ? [contents] : [];
    const operators = streams
      .map((ref) => doc.context.lookup(ref) as PDFRawStream)
      .map((stream) => new TextDecoder().decode(decodePDFRawStream(stream).decode()))
      .join("\n");
    const texts: DrawnText[] = [];
    let font: string | undefined;
    for (const match of operators.matchAll(/\/(\S+) [\d.]+ Tf|1 0 0 1 ([\d.-]+) ([\d.-]+) Tm/g)) {
      if (match[1]) font = baseFont(match[1]);
      else texts.push({ font, x: Number(match[2]), y: Number(match[3]) });
    }
    const rules: Rule[] = [
      ...operators.matchAll(/([\d.]+) w\s[\s\S]*?([\d.]+) ([\d.]+) m\s+([\d.]+) ([\d.]+) l/g),
    ].map((match) => ({
      thickness: Number(match[1]),
      from: Number(match[2]),
      to: Number(match[4]),
      y: Number(match[3]),
    }));
    return { texts, rules };
  });
}

function fontAt(texts: readonly DrawnText[] | undefined, x: number, y: number) {
  return texts?.find((text) => Math.abs(text.x - x) < 0.001 && Math.abs(text.y - y) < 0.001)?.font;
}

async function embeddedFonts(script: Script): Promise<Map<string, number>> {
  const doc = await PDFDocument.load(await writePdf(script, fonts, noTitlePage));
  const found = new Map<string, number>();
  doc.context.enumerateIndirectObjects().forEach(([, object]) => {
    if (!(object instanceof PDFDict) || object.get(PDFName.of("Type")) !== PDFName.of("Font")) {
      return;
    }
    if (object.get(PDFName.of("Subtype")) !== PDFName.of("CIDFontType2")) return;
    const descriptor = doc.context.lookup(object.get(PDFName.of("FontDescriptor")), PDFDict);
    const file = descriptor.get(PDFName.of("FontFile2"));
    const stream = doc.context.lookup(file instanceof PDFRef ? file : undefined);
    expect(stream).toBeInstanceOf(PDFStream);
    const name = object.get(PDFName.of("BaseFont"))?.toString().slice(1) ?? "";
    found.set(name, decodePDFRawStream(stream as PDFRawStream).decode().length);
  });
  return found;
}

function refusalOf(script: Script, options: PdfOptions): Promise<string> {
  return writePdf(script, fonts, options).then(
    () => "",
    (error: Error) => error.message,
  );
}

async function refusedOf(
  elements: readonly Element[],
  titlePage: TitlePage = newTitlePage(),
  options: PdfOptions = noTitlePage,
): Promise<Refusal> {
  const error = await writePdf({ titlePage, elements }, fonts, options).then(
    () => null,
    (refused: unknown) => refused,
  );
  expect(error).toBeInstanceOf(PdfRefusal);
  const { refusal, message } = error as PdfRefusal;
  expect(message).toBe(refusalMessage(refusal));
  return refusal;
}

function underlineOf(bytes: Uint8Array): { thickness: number; centreDrop: number } {
  const font = fontkit.create(bytes) as Font;
  const scale = FONT_PT / font.unitsPerEm;
  const thickness = font.underlineThickness * scale;
  const topEdgeDrop = -font.underlinePosition * scale;
  return { thickness, centreDrop: topEdgeDrop + thickness / 2 };
}

function numberedLines(count: number, word = "Line"): string {
  return Array.from({ length: count }, (_, i) => `${word} ${i + 1}.`).join("\n");
}

function pastTheFoot(firstLine: string): Script {
  return {
    titlePage: newTitlePage(),
    elements: [
      el("character", "MAYA"),
      el("parenthetical", `${firstLine}\n${numberedLines(70, "beat")}`),
    ],
  };
}

const salt: Script = everyFormat;
const lantern: Script = {
  ...salt,
  titlePage: {
    ...salt.titlePage,
    title: "The Drowned Lantern\nPart One",
    authors: "Mara Ellison\nTomás Ruiz",
  },
};
const standard: PdfOptions = { titlePage: "standard" };
const titleOnly: PdfOptions = { titlePage: "titleOnly" };
const noTitlePage: PdfOptions = { titlePage: "none" };

const SIGN = "The sign reads «Жить», and Сергей waits.";
const signAction = el("action", SIGN.replace("й", `и${BREVE}`), {
  bold: [[SIGN.indexOf("«"), SIGN.indexOf("»") + 1]],
  underline: [[SIGN.indexOf("reads"), SIGN.indexOf("»")]],
});

const untilNearPageFoot = () => [
  el("sceneHeading", "INT. LAMP ROOM - NIGHT"),
  ...Array.from({ length: 24 }, (_, i) => el("action", `The lamp turns, turn ${i + 1}.`)),
];
const SPEECH_OVER_PAGE_BREAK = Array.from(
  { length: 30 },
  (_, i) => `The tide is in, wave ${i + 1}.`,
).join(" ");

describe("writePdf", () => {
  it("sets each line where the engine puts it, at exact points", async () => {
    const { pages } = await readBack(await writePdf(salt, fonts, noTitlePage));
    expect(pages).toHaveLength(2);
    const [one = [], two = []] = pages;
    expectAt(lineAt(one, "EXT. HARBOUR WALL - NIGHT"), inches(MARGINS.left), rowY(0));
    expectAt(lineAt(one, "quay."), inches(MARGINS.left), rowY(3));
    expectAt(lineAt(one, "MAYA"), centredIn(LEFT_COLUMN, "MAYA"), rowY(7));
    expectAt(lineAt(one, "TOMÁS"), centredIn(RIGHT_COLUMN, "TOMÁS"), rowY(7));
    expectAt(lineAt(one, "(out of breath)"), inches(DUAL_PARENTHETICAL_LEFT_IN), rowY(8));
    expectAt(lineAt(one, "Six. I said six."), inches(RIGHT_COLUMN.left), rowY(8));
    expectAt(lineAt(one, "Tomás said six — not seven."), inches(LEFT_COLUMN.left), rowY(9));
    expectAt(lineAt(one, "CLOSE ON THE LAMP"), inches(MARGINS.left), rowY(12));
    expectAt(lineAt(one, "CUT TO:"), endingAt(TRANSITION_RIGHT_IN, "CUT TO:"), rowY(16));
    expect(one.some((line) => line.text === "1." || line.text === "1")).toBe(false);
    expectAt(lineAt(two, "2."), endingAt(MARGINS.right, "2."), baselineBelow(PAGE_NUMBER_TOP_IN));
    expectAt(lineAt(two, "INT. HARBOUR OFFICE - CONTINUOUS"), inches(MARGINS.left), rowY(0));
    expectAt(lineAt(two, "Low water 12:07"), inches(MARGINS.left), rowY(5));
    expectAt(lineAt(two, "THE END"), centredIn(MARGINS, "THE END"), rowY(7));
  });

  it("prints continued speeches but leaves separate cues as written", async () => {
    const elements = [
      ...untilNearPageFoot(),
      el("character", "MAYA"),
      el("dialogue", SPEECH_OVER_PAGE_BREAK),
      el("action", "She waits."),
      el("character", "MAYA"),
      el("dialogue", "Still here."),
      el("action", "The light dims."),
      el("action", "She closes the door."),
      el("character", "MAYA"),
      el("dialogue", "Come in."),
      el("action", "Nobody moves."),
      el("character", "Maya (cont'd)"),
      el("dialogue", "Please."),
    ];
    const script = { titlePage: newTitlePage(), elements };
    const engine = paginate(elements);
    const { pages } = await readBack(await writePdf(script, fonts, noTitlePage));
    expect(pages).toHaveLength(engine.length);
    const printed = engine.flatMap((page) =>
      page.lines.filter((line) => line.text.trim()).map((line) => ({ page, line })),
    );
    expect(printed.map(({ line }) => line.kind)).toEqual(
      expect.arrayContaining(["more", "continued"]),
    );
    for (const { page, line } of printed) {
      const read = pages[page.number - 1] ?? [];
      const x = line.x * INCH_PT;
      const y = rowY(line.row);
      const found = read.some(
        (candidate) =>
          candidate.text === line.text.trim() &&
          Math.abs(candidate.x - x) < 0.001 &&
          Math.abs(candidate.y - y) < 0.001,
      );
      expect(found, `“${line.text}” on page ${page.number}, row ${line.row}`).toBe(true);
    }
    const texts = pages.flat().map(({ text }) => text);
    expect(texts.filter((text) => text.startsWith("MAYA"))).toEqual([
      "MAYA",
      "MAYA (CONT’D)",
      "MAYA",
      "MAYA",
      "MAYA (CONT'D)",
    ]);
    expect(texts.filter((text) => text === "(MORE)")).toEqual(["(MORE)"]);
  });

  it("prints (MORE) and a repeated cue unstyled, as the editor shows them", async () => {
    const elements = [
      ...untilNearPageFoot(),
      el("character", "MAYA", { bold: [[0, 4]] }),
      el("dialogue", SPEECH_OVER_PAGE_BREAK, { bold: [[0, SPEECH_OVER_PAGE_BREAK.length]] }),
    ];
    const engine = paginate(elements);
    const pages = await drawn(
      await writePdf({ titlePage: newTitlePage(), elements }, fonts, noTitlePage),
    );
    const fontOf = (kind: PageLineKind, text: string) => {
      for (const page of engine) {
        const line = page.lines.find((each) => each.kind === kind && each.text === text);
        if (line) return fontAt(pages[page.number - 1]?.texts, line.x * INCH_PT, rowY(line.row));
      }
      throw new Error(`No ${kind} line “${text}”`);
    };
    expect(fontOf("element", "MAYA")).toBe(BOLD);
    expect(fontOf("more", "(MORE)")).toBe(REGULAR);
    expect(fontOf("continued", "MAYA (CONT’D)")).toBe(REGULAR);
  });

  it("styles runs in Courier Prime's faces on the engine's character grid", async () => {
    const [one] = await drawn(await writePdf(salt, fonts, noTitlePage));
    const kicks = "The gate is locked. Again. She kicks it anyway.";
    const fontAtCell = (row: number, cell: number) =>
      fontAt(one?.texts, inches(MARGINS.left, cell), rowY(row));
    expect(fontAtCell(5, 0)).toBe(REGULAR);
    expect(fontAtCell(5, kicks.indexOf("locked"))).toBe(BOLD_ITALIC);
    expect(fontAtCell(5, kicks.indexOf(". Again."))).toBe(ITALIC);
    expect(fontAtCell(5, kicks.indexOf(" She"))).toBe(REGULAR);
    expect(fontAtCell(9, "Tomás said six".indexOf("six"))).toBe(BOLD);
    const rules = one?.rules ?? [];
    expect(rules).toHaveLength(2);
    expect(rules[0]?.from).toBeCloseTo(inches(MARGINS.left), 3);
    expect(rules[0]?.to).toBeCloseTo(inches(MARGINS.left, "The".length), 3);
    expect(rules[1]?.from).toBeCloseTo(inches(MARGINS.left, kicks.indexOf("anyway")), 3);
    expect(rules[1]?.to).toBeCloseTo(inches(MARGINS.left, kicks.lastIndexOf(".")), 3);
    for (const rule of rules) {
      expect(rowY(5) - rule.y).toBeGreaterThan(0.5);
      expect(rowY(5) - rule.y).toBeLessThan(3);
    }
  });

  it("keeps italic “fi” and “fl” as two characters", async () => {
    const text = "The final flight leaves now.";
    const elements = [
      el("sceneHeading", "INT. LAMP ROOM - NIGHT"),
      el("action", text, { italic: [[0, 16]] }),
    ];
    const bytes = await writePdf({ titlePage: newTitlePage(), elements }, fonts, noTitlePage);
    const items = await pageItems(bytes, 1);
    const word = (shown: string) => items.find((item) => item.str === shown)?.transform[4];
    for (const shown of ["final", "flight", "leaves"]) {
      expect(word(shown)).toBeCloseTo(inches(MARGINS.left, text.indexOf(shown)), 3);
    }
  });

  it("embeds a subset of each Courier Prime face the script uses, and only those", async () => {
    const plain = await embeddedFonts({
      titlePage: newTitlePage(),
      elements: [el("action", "The tide is out.")],
    });
    expect([...plain.keys()]).toEqual([REGULAR]);
    const every = await embeddedFonts(salt);
    expect([...every.keys()].sort()).toEqual([REGULAR, BOLD, ITALIC, BOLD_ITALIC]);
    for (const [name, size] of every) {
      const face = FACES.find((key) => name.endsWith(`+CourierPrime-${FONT_FILES[key]}`));
      expect(size).toBeLessThan(fonts.courierPrime[face ?? "regular"].length / 2);
    }
  });

  it("embeds Courier Prime's Cyrillic, as a subset, only for the letters it sets", async () => {
    const cyrillic = await embeddedFonts({
      titlePage: newTitlePage(),
      elements: [el("action", "Жить.")],
    });
    expect([...cyrillic.keys()].sort()).toEqual([REGULAR, CYRILLIC]);
    expect(cyrillic.get(CYRILLIC)).toBeLessThan(fonts.cyrillic.regular.length / 2);
  });

  it("puts the title page first, outside the page numbering", async () => {
    const { pdf, pages } = await readBack(await writePdf(salt, fonts, standard));
    expect(pages).toHaveLength(3);
    expect(await pdf.getPageLabels()).toEqual(["Title page", "1", "2"]);
    expect(pages[1]?.[0]?.text).toBe("EXT. HARBOUR WALL - NIGHT");
    expectAt(
      lineAt(pages[2] ?? [], "2."),
      endingAt(MARGINS.right, "2."),
      baselineBelow(PAGE_NUMBER_TOP_IN),
    );

    const titled = await readBack(await writePdf(salt, fonts, titleOnly));
    expect(await titled.pdf.getPageLabels()).toEqual(["Title page", "1", "2"]);
    const without = await readBack(await writePdf(salt, fonts, noTitlePage));
    expect(await without.pdf.getPageLabels()).toBeNull();
  });

  it("sets the title page where its preview shows it", async () => {
    const { pages } = await readBack(await writePdf(salt, fonts, standard));
    const page = pages[0] ?? [];
    const centred = (text: string, row: number) =>
      expectAt(lineAt(page, text), centredIn(MARGINS, text), titleRowY(row));
    centred("SALT LINE", 0);
    centred("Written by", 2);
    centred("Mara Ellison", 4);
    centred("Based on the short story by Tomás Ruiz", 6);
    expectAt(lineAt(page, "Mara Ellison", 1), inches(MARGINS.left), rowAboveFootY(4));
    expectAt(lineAt(page, "mara@example.com"), inches(MARGINS.left), rowAboveFootY(1));
    const draftDate = ["Second draft", "26 November 2026"];
    draftDate.forEach((text, i) => {
      const rowsAbove = draftDate.length - i;
      expectAt(lineAt(page, text), endingAt(MARGINS.right, text), rowAboveFootY(rowsAbove));
    });
    expect(page).toHaveLength(10);
  });

  it("closes up empty title page fields, starts no line after a field's last line break, and leaves out the draft date when it is off", async () => {
    const titlePage = {
      ...newTitlePage(),
      title: "Salt line",
      credit: " ",
      authors: "Mara Ellison\nTomás Ruiz",
      contact: "mara@example.com\n",
      draftDate: "Second draft",
    };
    const { pages } = await readBack(await writePdf({ titlePage, elements: [] }, fonts, standard));
    const page = pages[0] ?? [];
    expect(page.map((line) => line.text)).toEqual([
      "SALT LINE",
      "Mara Ellison",
      "Tomás Ruiz",
      "mara@example.com",
    ]);
    expectAt(lineAt(page, "Mara Ellison"), centredIn(MARGINS, "Mara Ellison"), titleRowY(2));
    expectAt(lineAt(page, "Tomás Ruiz"), centredIn(MARGINS, "Tomás Ruiz"), titleRowY(3));
    expectAt(lineAt(page, "mara@example.com"), inches(MARGINS.left), rowAboveFootY(1));
  });

  it("keeps an empty title's place and centres title page lines as typed, spaces included", async () => {
    const credit = "  Written by";
    const titlePage = { ...emptyTitlePage(), credit };
    const [page] = await drawn(await writePdf({ titlePage, elements: [] }, fonts, standard));
    expect(page?.texts).toHaveLength(1);
    expect(page?.texts[0]?.x).toBeCloseTo(centredIn(MARGINS, credit), 3);
    expect(page?.texts[0]?.y).toBeCloseTo(titleRowY(2), 3);
  });

  it("starts a title page line wider than the margins at the left margin, as the preview does", async () => {
    const titlePage = { ...emptyTitlePage(), title: "W".repeat(65) };
    const [page] = await drawn(await writePdf({ titlePage, elements: [] }, fonts, standard));
    expect(page?.texts[0]?.x).toBeCloseTo(inches(MARGINS.left), 3);
  });

  it("aligns pasted title-page tabs on eight-character stops", async () => {
    const titlePage = { ...newTitlePage(), title: "a\tB" };
    const bytes = await writePdf({ titlePage, elements: [] }, fonts, standard);
    const items = await pageItems(bytes, 1);
    const expanded = `${"A".padEnd(8)}B`;
    const start = centredIn(MARGINS, expanded);
    expect(items.find((item) => item.str === "A")?.transform[4]).toBeCloseTo(start, 3);
    expect(items.find((item) => item.str === "B")?.transform[4]).toBeCloseTo(
      start + expanded.indexOf("B") * CELL_PT,
      3,
    );
  });

  it("marks each scene with a bookmark opening at its heading", async () => {
    const elements = [
      el("sceneHeading", "int. lamp room - night"),
      el("action", "The lamp turns."),
      el("sceneHeading", ""),
      el("action", "Dark."),
      el("sceneHeading", "EXT. TOMÁS’S BOAT - DAY", { pageBreakBefore: true }),
    ];
    const bytes = await writePdf({ titlePage: newTitlePage(), elements }, fonts, standard);
    const { pdf } = await readBack(bytes);
    const opensAt = { kind: "XYZ", left: null };
    const firstScriptPage = 1;
    expect(await bookmarksOf(pdf)).toEqual([
      { ...opensAt, title: "INT. LAMP ROOM - NIGHT", page: firstScriptPage, top: rowTopY(0) },
      { ...opensAt, title: "Scene 2", page: firstScriptPage, top: rowTopY(5) },
      { ...opensAt, title: "EXT. TOMÁS’S BOAT - DAY", page: firstScriptPage + 1, top: rowTopY(0) },
    ]);

    const none = await readBack(
      await writePdf(
        { titlePage: newTitlePage(), elements: [el("action", "x")] },
        fonts,
        noTitlePage,
      ),
    );
    expect(await none.pdf.getOutline()).toBeNull();
  });

  it("puts on the first sheet and in the properties only what the choice names, and prints the same script after it", async () => {
    const exported = async (options: PdfOptions) => {
      const { pdf, pages } = await readBack(await writePdf(lantern, fonts, options));
      return { pages, properties: await propertiesOf(pdf), bookmarks: await bookmarksOf(pdf) };
    };
    const full = await exported(standard);
    const titled = await exported(titleOnly);
    const untitled = await exported(noTitlePage);

    const made = { Creator: "Tir", Language: "en-US" };
    expect(full.properties).toMatchObject({
      ...made,
      Title: "The Drowned Lantern Part One",
      Author: "Mara Ellison, Tomás Ruiz",
    });
    expect(titled.properties).toMatchObject({ ...made, Title: "The Drowned Lantern Part One" });
    expect(titled.properties).not.toHaveProperty("Author");
    expect(untitled.properties).toMatchObject(made);
    expect(untitled.properties).not.toHaveProperty("Title");
    expect(untitled.properties).not.toHaveProperty("Author");

    const [fullSheet = [], ...scriptPages] = full.pages;
    const [titleSheet, ...afterTitle] = titled.pages;
    expect(fullSheet.map((line) => line.text)).toContain("mara@example.com");
    expect(titleSheet).toEqual([
      lineAt(fullSheet, "THE DROWNED LANTERN"),
      lineAt(fullSheet, "PART ONE"),
    ]);
    expect(scriptPages[0]?.[0]?.text).toBe("EXT. HARBOUR WALL - NIGHT");
    expect(scriptPages).toHaveLength(2);
    expect(afterTitle).toEqual(scriptPages);
    expect(untitled.pages).toEqual(scriptPages);

    const opensAtTop = { kind: "XYZ", left: null, top: rowTopY(0) };
    const bookmarksFrom = (firstScriptPage: number) => [
      { ...opensAtTop, title: "EXT. HARBOUR WALL - NIGHT", page: firstScriptPage },
      { ...opensAtTop, title: "INT. HARBOUR OFFICE - CONTINUOUS", page: firstScriptPage + 1 },
    ];
    expect(full.bookmarks).toEqual(bookmarksFrom(1));
    expect(titled.bookmarks).toEqual(bookmarksFrom(1));
    expect(untitled.bookmarks).toEqual(bookmarksFrom(0));
  });

  it("prints accented Latin as Courier Prime's own letters, typed whole or pasted as a letter and a mark", async () => {
    const titlePage = {
      ...newTitlePage(),
      title: `Cafe${ACUTE} Noir`,
      authors: `Rene${ACUTE}e Dubois`,
    };
    const counts = "José counts: un, deux. Zoë waits.";
    const elements = [
      el("sceneHeading", `int. cafe${ACUTE} - night`),
      el("action", `Jose${ACUTE} counts: un, deux. Zoe${DIAERESIS} waits.`),
      el("character", `jose${ACUTE}`),
      el("dialogue", "Ça va, señor? Øresund, Łódź, Șiret."),
    ];
    const bytes = await writePdf({ titlePage, elements }, fonts, standard);
    const { pages } = await readBack(bytes);
    const [title = [], one = []] = pages;
    expectAt(lineAt(title, "CAFÉ NOIR"), centredIn(MARGINS, "CAFÉ NOIR"), titleRowY(0));
    expectAt(lineAt(title, "Renée Dubois"), centredIn(MARGINS, "Renée Dubois"), titleRowY(4));
    expectAt(lineAt(one, "INT. CAFÉ - NIGHT"), inches(MARGINS.left), rowY(0));
    expectAt(lineAt(one, counts), inches(MARGINS.left), rowY(2));
    expectAt(lineAt(one, "JOSÉ"), inches(CUE_LEFT_IN), rowY(4));
    expectAt(lineAt(one, "Ça va, señor? Øresund, Łódź, Șiret."), inches(DIALOGUE_LEFT_IN), rowY(5));
    const items = await pageItems(bytes, 2);
    const word = (shown: string) => items.find((item) => item.str === shown)?.transform[4];
    for (const shown of ["counts:", "waits."]) {
      expect(word(shown)).toBeCloseTo(inches(MARGINS.left, counts.indexOf(shown)), 3);
    }
  });

  it("styles a letter and its pasted accent whole, in the letter's style", async () => {
    const elements = [el("action", `Jose${ACUTE} counts.`, { bold: [[0, "Jose".length]] })];
    const [page] = await drawn(
      await writePdf({ titlePage: newTitlePage(), elements }, fonts, noTitlePage),
    );
    expect(fontAt(page?.texts, inches(MARGINS.left), rowY(0))).toBe(BOLD);
    expect(fontAt(page?.texts, inches(MARGINS.left, "José".length), rowY(0))).toBe(REGULAR);
  });

  it("prints Cyrillic in Courier Prime's Cyrillic, one cell to a letter, and the rest in Courier Prime", async () => {
    const titlePage = { ...newTitlePage(), title: "Соль", authors: "Анна Петрова" };
    const elements = [
      el("sceneHeading", "int. квартира анны - ночь"),
      signAction,
      el("character", "анна"),
      el("dialogue", "Привет! Ґанок, Ўладзімір, Ђорђе."),
    ];
    const bytes = await writePdf({ titlePage, elements }, fonts, standard);
    const { pages } = await readBack(bytes);
    const [title = [], one = []] = pages;
    expectAt(lineAt(title, "СОЛЬ"), centredIn(MARGINS, "СОЛЬ"), titleRowY(0));
    expectAt(lineAt(title, "Анна Петрова"), centredIn(MARGINS, "Анна Петрова"), titleRowY(4));
    expectAt(lineAt(one, "INT. КВАРТИРА АННЫ - НОЧЬ"), inches(MARGINS.left), rowY(0));
    expectAt(lineAt(one, SIGN), inches(MARGINS.left), rowY(2));
    expectAt(lineAt(one, "АННА"), inches(CUE_LEFT_IN), rowY(4));
    expectAt(lineAt(one, "Привет! Ґанок, Ўладзімір, Ђорђе."), inches(DIALOGUE_LEFT_IN), rowY(5));
    const [, page] = await drawn(bytes);
    const fontAtCell = (cell: number) => fontAt(page?.texts, inches(MARGINS.left, cell), rowY(2));
    expect(fontAtCell(0)).toBe(REGULAR);
    expect(fontAtCell(SIGN.indexOf("«"))).toBe(BOLD);
    expect(fontAtCell(SIGN.indexOf("Ж"))).toBe(CYRILLIC_BOLD);
    expect(fontAtCell(SIGN.indexOf("»"))).toBe(BOLD);
    expect(fontAtCell(SIGN.indexOf(", and"))).toBe(REGULAR);
    expect(fontAtCell(SIGN.indexOf("Сергей"))).toBe(CYRILLIC);
    expect(fontAtCell(SIGN.indexOf(" waits"))).toBe(REGULAR);
  });

  it("underlines across Courier Prime and its Cyrillic unbroken, with Courier Prime's own line", async () => {
    const [page] = await drawn(
      await writePdf({ titlePage: newTitlePage(), elements: [signAction] }, fonts, noTitlePage),
    );
    const rules = page?.rules ?? [];
    expect(rules.at(0)?.from).toBeCloseTo(inches(MARGINS.left, SIGN.indexOf("reads")), 3);
    expect(rules.at(-1)?.to).toBeCloseTo(inches(MARGINS.left, SIGN.indexOf("»")), 3);
    for (const [before, after] of rules.slice(0, -1).map((rule, i) => [rule, rules[i + 1]])) {
      expect(after?.from).toBeCloseTo(before?.to ?? Number.NaN, 3);
    }
    const regular = underlineOf(fonts.courierPrime.regular);
    const bold = underlineOf(fonts.courierPrime.bold);
    expect(underlineOf(fonts.cyrillic.bold).thickness).not.toBeCloseTo(bold.thickness, 3);
    expect(bold.centreDrop).not.toBeCloseTo(regular.centreDrop, 3);
    const [reads, word] = rules;
    expect(rules).toHaveLength(2);
    expect(reads?.y).toBeCloseTo(rowY(0) - regular.centreDrop, 3);
    expect(reads?.thickness).toBeCloseTo(regular.thickness, 3);
    expect(word?.y).toBeCloseTo(rowY(0) - bold.centreDrop, 3);
    expect(word?.thickness).toBeCloseTo(bold.thickness, 3);
  });

  it("sets a tab in the script's text in one cell, as the engine lays it out", async () => {
    const text = "Name:\tMara Ellison\tAge:\t34";
    const bytes = await writePdf(
      { titlePage: newTitlePage(), elements: [el("action", text)] },
      fonts,
      noTitlePage,
    );
    const items = await pageItems(bytes, 1);
    const word = (shown: string) => items.find((item) => item.str === shown)?.transform[4];
    for (const shown of ["Name:", "Mara", "Age:", "34"]) {
      expect(word(shown)).toBeCloseTo(inches(MARGINS.left, text.indexOf(shown)), 3);
    }
  });

  describe("refusing characters it cannot print as shown", () => {
    const stressed = `Not за${ACUTE}мок but замо${ACUTE}к. Өскемен, then Өскемен.`;
    const lastWord = stressed.lastIndexOf("Өскемен");
    const boldItalic: Span[] = [[lastWord, lastWord + "Өскемен".length]];
    const script = {
      titlePage: { ...newTitlePage(), title: "Salt Line", contact: "mara@example.com ✓" },
      elements: [
        el("sceneHeading", "INT. TAVERNA - NIGHT"),
        el("action", "A sign over the door reads Ζωή."),
        el("action", stressed, { bold: boldItalic, italic: boldItalic }),
        el("action", `The hos${SOFT_HYPHEN}pital door swings.`, { pageBreakBefore: true }),
        el("action", "Under it, Ζωή again."),
      ],
    };

    it("makes no PDF, and names each character once with where it is and how many more places hold it", async () => {
      const refusal = await refusalOf(script, standard);
      expect(refusal).toMatch(
        /Title page, Contact: Courier Prime, the script’s font, has no “✓” \(U\+2713\)\./,
      );
      expect(refusal).toMatch(/Page 1, in “Ζωή\.”.*“Ζ” \(U\+0396\).*1 more place/);
      expect(refusal.match(/U\+0396/g)).toHaveLength(1);
    });

    it("refuses a letter and accent that compose into no letter the fonts hold", async () => {
      const refusal = await refusalOf(script, standard);
      expect(refusal).toMatch(/Page 1, in “за\u0301мок”.*“а\u0301” \(U\+0430 U\+0301\)/);
      expect(refusal).toMatch(/Page 1, in “замо\u0301к\.”.*“о\u0301” \(U\+043E U\+0301\)/);
    });

    it("refuses a letter only in a face whose font lacks it", async () => {
      const refusal = await refusalOf(script, standard);
      expect(refusal).toMatch(/Page 1, in “Өскемен\.”.*“Ө” \(U\+04E8\)/);
      expect(refusal.match(/U\+04E8/g)).toHaveLength(1);
    });

    it("names an invisible character by its code point alone", async () => {
      const refusal = await refusalOf(script, standard);
      expect(refusal).toMatch(
        /Page 2, in “hos\u00adpital”: The invisible character U\+00AD would not print as it shows\./,
      );
    });

    it("checks only the title page fields the choice prints", async () => {
      const titled = (fields: Partial<TitlePage>) => ({
        ...lantern,
        titlePage: { ...lantern.titlePage, ...fields },
      });
      const contact = titled({ contact: "mara@example.com ✓" });
      expect(await refusalOf(contact, standard)).toMatch(/Title page, Contact: .*“✓”/);
      expect(await refusalOf(contact, titleOnly)).toBe("");
      expect(await refusalOf(contact, noTitlePage)).toBe("");
      const title = titled({ title: "The Drowned Lantern ✓" });
      expect(await refusalOf(title, titleOnly)).toMatch(/Title page, Title: .*“✓”/);
      expect(await refusalOf(title, noTitlePage)).toBe("");
    });
  });

  it("makes no PDF of an accent with no letter, or of a character only its canonical twin prints", async () => {
    const elements = [
      el("action", `${COMMA_BELOW}abc def`),
      el("action", `ab\n${COMMA_BELOW}cd`),
      el("action", `Ten ${OHM_SIGN}, then ${ANGSTROM_SIGN}.`),
    ];
    const refusal = await refusalOf({ titlePage: newTitlePage(), elements }, noTitlePage);
    expect(refusal).toMatch(/Page 1, in “\u0326abc”: .*U\+0326.* It is in 1 more place\./);
    expect(refusal).toMatch(/has no “\u2126” \(U\+2126\)/);
    expect(refusal).toMatch(/has no “\u212B” \(U\+212B\)/);
  });

  it("prints a comma below joined to the letter before it", async () => {
    const elements = [el("action", `Pas${COMMA_BELOW}cani`)];
    await expect(
      writePdf({ titlePage: newTitlePage(), elements }, fonts, noTitlePage),
    ).resolves.toBeInstanceOf(Uint8Array);
  });

  it("lists six problems, naming three characters in each, and counts the rest", async () => {
    const elements = [el("action", "中文字体测 甲 乙 丙 丁 戊 己 庚")];
    const refusal = await refusalOf({ titlePage: newTitlePage(), elements }, noTitlePage);
    expect(refusal.match(/^• /gm)).toHaveLength(6);
    expect(refusal).toMatch(/\n…and 2 more\.$/);
    expect(refusal).toMatch(
      /has no “中” \(U\+4E2D\), “文” \(U\+6587\), “字” \(U\+5B57\) or 2 more\./,
    );
  });

  it("counts more places in the plural, and names a word's invisible characters together", async () => {
    const elements = [el("action", `Ζ one, Ζ two, Ζ three, a${ZERO_WIDTH_SPACE}${SOFT_HYPHEN}b.`)];
    const refusal = await refusalOf({ titlePage: newTitlePage(), elements }, noTitlePage);
    expect(refusal).toMatch(
      /Page 1: Courier Prime, the script’s font, has no “Ζ” \(U\+0396\)\. It is in 2 more places\./,
    );
    expect(refusal).toMatch(
      /Page 1, in “a\u200b\u00adb\.”: The invisible characters U\+200B and U\+00AD would not print as they show\./,
    );
  });

  describe("placing each refused occurrence in the script", () => {
    const CHECK = "✓";
    const at = (element: number, text: string, marker: string, length = marker.length) => {
      const from = text.indexOf(marker);
      return { element, from, to: from + length };
    };

    it("places the occurrence it refuses, not an earlier copy of its word", async () => {
      const text = `Bob waves. Bob${CHECK} waves back.`;
      const refusal = await refusedOf([el("sceneHeading", "INT. HALL - DAY"), el("action", text)]);
      expect(refusal.listed).toEqual([
        { text: expect.stringMatching(/^Page 1, in “Bob✓”: /), place: at(1, text, CHECK) },
      ]);
    });

    it("places an occurrence on a wrapped line by its offset in the element", async () => {
      const text = `${"The tide comes in. ".repeat(5)}Then the ${CHECK} mark.`;
      const { listed } = await refusedOf([el("action", text)]);
      expect(paginate([el("action", text)])[0]?.lines[1]?.start).toBeLessThan(text.indexOf(CHECK));
      expect(listed.map(({ place }) => place)).toEqual([at(0, text, CHECK)]);
    });

    it("places an occurrence in a heading shown in capitals", async () => {
      const text = `ext. pier ${CHECK} - day`;
      const { listed } = await refusedOf([el("sceneHeading", text)]);
      expect(listed.map(({ place }) => place)).toEqual([at(0, text, CHECK)]);
    });

    it("places a zero-width character, and spans a word's refused characters together", async () => {
      const lone = `Wait${ZERO_WIDTH_SPACE}ing.`;
      const pair = `a${ZERO_WIDTH_SPACE}${SOFT_HYPHEN}b.`;
      const { listed } = await refusedOf([el("action", lone), el("action", pair)]);
      expect(listed.map(({ place }) => place)).toEqual([
        at(0, lone, ZERO_WIDTH_SPACE),
        at(1, pair, ZERO_WIDTH_SPACE, 2),
      ]);
    });

    it("spans a letter and accent as typed, though they compose into one character", async () => {
      const text = `The sign says Ω${ACUTE}.`;
      const { listed } = await refusedOf([el("action", text)]);
      expect(listed.map(({ place }) => place)).toEqual([at(0, text, "Ω", 2)]);
    });

    it("places an occurrence in a speech continued on the next page, and in a dual column", async () => {
      const speech = SPEECH_OVER_PAGE_BREAK.replace("wave 30.", `wave 30${CHECK}.`);
      const elements = [...untilNearPageFoot(), el("character", "MARA"), el("dialogue", speech)];
      const pages = paginate(elements);
      const continued = pages[1]?.lines.find(
        ({ element, kind }) => element === 26 && kind === "element",
      );
      expect(continued?.start).toBeGreaterThan(0);
      const split = await refusedOf(elements);
      expect(split.listed).toEqual([
        { text: expect.stringMatching(/^Page 2, /), place: at(26, speech, CHECK) },
      ]);
      const left = `Hi${ZERO_WIDTH_SPACE}.`;
      const right = `Yo${CHECK}.`;
      const dual = await refusedOf([
        el("character", "maya"),
        el("dialogue", left),
        el("character", "jo", { dual: true }),
        el("dialogue", right),
      ]);
      expect(dual.listed.map(({ place }) => place)).toEqual([
        at(1, left, ZERO_WIDTH_SPACE),
        at(3, right, CHECK),
      ]);
    });

    it("places the first occurrence of a note that counts more places", async () => {
      const first = `Ζ one, Ζ two.`;
      const { listed } = await refusedOf([el("action", "Calm."), el("action", first)]);
      expect(listed).toEqual([
        { text: expect.stringMatching(/It is in 1 more place\.$/), place: at(1, first, "Ζ") },
      ]);
    });

    it("lists six notes as the message does", async () => {
      const many = await refusedOf([el("action", "中文字体测 甲 乙 丙 丁 戊 己 庚")]);
      expect(many.listed).toHaveLength(6);
      expect(many.unlisted).toBe(2);
    });

    it("places text past the foot as its whole element", async () => {
      const { elements } = pastTheFoot("(quietly)");
      const { listed } = await refusedOf(elements);
      expect(listed).toEqual([
        {
          text: expect.stringMatching(/^Page 1: the text from “\(quietly\)” runs past the foot/),
          place: { element: 1, from: 0, to: elements[1]?.text.length },
        },
      ]);
    });

    it.each<[string, Element[], number]>([
      [
        "its first column",
        [
          el("sceneHeading", "INT. HALL - DAY"),
          el("character", "maya"),
          el("dialogue", numberedLines(60)),
          el("character", "jo", { dual: true }),
          el("dialogue", numberedLines(5)),
        ],
        1,
      ],
      [
        "its second column",
        [
          el("character", "maya"),
          el("dialogue", numberedLines(5)),
          el("character", " ", { dual: true }),
          el("dialogue", numberedLines(60)),
        ],
        0,
      ],
    ])("places dual dialogue too long in %s at the pair's first cue", async (_, elements, cue) => {
      const { listed } = await refusedOf(elements);
      expect(listed).toEqual([
        {
          text: expect.stringMatching(/the dual dialogue of MAYA and .+ is longer than a page/),
          place: { element: cue, from: 0, to: 4 },
        },
      ]);
    });
  });

  describe("placing each refused title page line in its field", () => {
    const CHECK = "✓";
    const calm = [el("action", "Calm.")];
    const titled = (fields: Partial<TitlePage>) => ({ ...emptyTitlePage(), ...fields });
    const lineOf = (field: keyof TitlePage, text: string, line: string) => {
      const from = text.indexOf(line);
      return { field, from, to: from + line.length };
    };

    it.each([
      ["Standard", standard],
      ["Title only", titleOnly],
    ])(
      "places a title line off the paper under %s as the line typed, though capitals lengthen an earlier one",
      async (_, options) => {
        const wide = "x".repeat(PAPER_WIDTH_IN * CELLS_PER_INCH + 1);
        const title = `Die Straße\n${wide}\nPart Two`;
        const { listed } = await refusedOf(calm, titled({ title }), options);
        expect("Die Straße".toUpperCase()).toHaveLength(11);
        expect(listed).toEqual([
          {
            text: "Title page, Title: a line runs off the paper. Shorten it.",
            place: lineOf("title", title, wide),
          },
        ]);
      },
    );

    it("places the first of a field's lines off the paper, past tabs and above its top edge", async () => {
      const pushed = `\t${"x".repeat(PAPER_EDGE_CELLS - 7)}`;
      const wideContact = `Mara Ellison\n${pushed}\n${pushed}`;
      const right = await refusedOf(calm, titled({ contact: wideContact }), standard);
      expect(right.listed.map(({ place }) => place)).toEqual([
        lineOf("contact", wideContact, pushed),
      ]);
      const tallContact = numberedLines(BOTTOM_MARGIN_FROM_TOP_IN * ROWS_PER_INCH + 2);
      const top = await refusedOf(calm, titled({ contact: tallContact }), standard);
      expect(top.listed.map(({ place }) => place)).toEqual([
        lineOf("contact", tallContact, "Line 1."),
      ]);
    });

    it("places an unprintable character in a contact past a tab, and in a title shown in capitals, past a tab and as two code units", async () => {
      const contact = `Mara Ellison\n\tmara${ZERO_WIDTH_SPACE}@example.test`;
      const WAVE = "\u{1F30A}";
      const title = `Die Straße${CHECK}\t${WAVE}`;
      const { listed } = await refusedOf(calm, titled({ title, contact }), standard);
      expect(listed).toEqual([
        {
          text: expect.stringMatching(/^Title page, Title, in “STRASSE✓”: /),
          place: lineOf("title", title, CHECK),
        },
        {
          text: expect.stringMatching(/^Title page, Title: .+\(U\+1F30A\)/),
          place: lineOf("title", title, WAVE),
        },
        {
          text: expect.stringMatching(/^Title page, Contact, in “mara\u200b@example\.test”: /),
          place: lineOf("contact", contact, ZERO_WIDTH_SPACE),
        },
      ]);
    });
  });

  it("makes no PDF when a line runs past the foot, and quotes the start of its element's first line with text", async () => {
    expect(await refusalOf(pastTheFoot("(quietly)"), noTitlePage)).toMatch(
      /Page 1: the text from “\(quietly\)” runs past the foot of the page\. Shorten it\./,
    );
    expect(
      await refusalOf(pastTheFoot("  (quietly, to the harbour crew and all of them)"), noTitlePage),
    ).toMatch(/the text from “\(quietly, to the harbour crew…” runs past/);
    expect(await refusalOf(pastTheFoot(""), noTitlePage)).toMatch(
      /Page 1: the text from “beat 1\.” runs past the foot of the page\. Shorten it\./,
    );
  });

  it("quotes the first 30 characters of an overlong line, however many code units each takes", async () => {
    const jose = `Jose${ACUTE}`;
    expect(await refusalOf(pastTheFoot(`${jose} `.repeat(7)), noTitlePage)).toContain(
      `the text from “${Array(6).fill(jose).join(" ")}…” runs past`,
    );
    const thumbsUp = "\u{1F44D}";
    expect(await refusalOf(pastTheFoot(`${"a".repeat(29)}${thumbsUp} up`), noTitlePage)).toContain(
      `the text from “${"a".repeat(29)}${thumbsUp}…” runs past`,
    );
  });

  it("makes no PDF when dual dialogue is longer than a page, and names its page and speakers", async () => {
    const elements = [
      el("sceneHeading", "INT. HALL - DAY"),
      el("action", "They argue at once."),
      el("character", "maya"),
      el("dialogue", numberedLines(60)),
      el("character", "jo", { dual: true }),
      el("dialogue", numberedLines(5)),
    ];
    const refusal = await refusalOf({ titlePage: newTitlePage(), elements }, noTitlePage);
    expect(refusal).toMatch(/Page 2: the dual dialogue of MAYA and JO is longer than a page/);
    const justShortEnough = [
      ...elements.slice(0, 3),
      el("dialogue", numberedLines(53)),
      ...elements.slice(4),
    ];
    const { pages } = await readBack(
      await writePdf({ titlePage: newTitlePage(), elements: justShortEnough }, fonts, noTitlePage),
    );
    expectAt(lineAt(pages[1] ?? [], "Line 53."), inches(MARGINS.left), rowY(53));
  });

  it("names the speakers of overlong dual dialogue from its second column, and a cue with no name", async () => {
    const elements = [
      el("character", "maya"),
      el("dialogue", numberedLines(5)),
      el("character", " ", { dual: true }),
      el("dialogue", numberedLines(60)),
    ];
    expect(await refusalOf({ titlePage: newTitlePage(), elements }, noTitlePage)).toMatch(
      /the dual dialogue of MAYA and a speaker with no name is longer than a page\. Shorten a speech, or put the two in one column with Ctrl\+Alt\+D\./,
    );
  });

  it.each<[string, Element[]]>([
    [
      "the speech before it already paired",
      [el("character", "ben", { dual: true }), el("dialogue", "Hey.")],
    ],
    [
      "an action comes between",
      [el("character", "ben"), el("dialogue", "Hey."), el("action", "They turn.")],
    ],
  ])(
    "names the pair the page sets for a dual cue in the left column when %s",
    async (_, before) => {
      const elements = [
        el("character", "ana"),
        el("dialogue", "Hi."),
        ...before,
        el("character", "cal", { dual: true }),
        el("dialogue", numberedLines(60)),
        el("character", "dee", { dual: true }),
        el("dialogue", "Hello."),
      ];
      expect(await refusalOf({ titlePage: newTitlePage(), elements }, noTitlePage)).toMatch(
        /Page 2: the dual dialogue of CAL and DEE is longer than a page/,
      );
    },
  );

  it("prints title page fields that overlap, each in its own place", async () => {
    const contact = "C".repeat(55);
    const draftDate = "Second draft";
    const titlePage = { ...emptyTitlePage(), contact, draftDate, showDraftDate: true };
    const [page] = await drawn(await writePdf({ titlePage, elements: [] }, fonts, standard));
    expect(page?.texts).toHaveLength(2);
    expect(page?.texts[0]?.x).toBeCloseTo(inches(MARGINS.left), 3);
    expect(page?.texts[1]?.x).toBeCloseTo(endingAt(MARGINS.right, draftDate), 3);
    for (const { y } of page?.texts ?? []) expect(y).toBeCloseTo(rowAboveFootY(1), 3);
  });

  describe("a title page line off the paper", () => {
    const LOWEST_ROW = (PAPER_HEIGHT_IN - TITLE_TOP_IN) * ROWS_PER_INCH - 1;
    const CREDIT_FIRST_ROW = 2;
    const titled = (fields: Partial<TitlePage>) => ({
      titlePage: { ...emptyTitlePage(), ...fields },
      elements: [],
    });
    const offPaper = (field: string) =>
      new RegExp(`Title page, ${field}: a line runs off the paper\\. Shorten it\\.`);
    const expectPrints = (script: Script) =>
      expect(writePdf(script, fonts, standard)).resolves.toBeInstanceOf(Uint8Array);

    it("makes no PDF when a line runs past the paper's right edge", async () => {
      const past = titled({ contact: "x".repeat(PAPER_EDGE_CELLS + 1) });
      expect(await refusalOf(past, standard)).toMatch(offPaper("Contact"));
      await expectPrints(titled({ contact: "x".repeat(PAPER_EDGE_CELLS) }));
    });

    it("makes no PDF when a line runs past the paper's left edge", async () => {
      const cellsToLeftEdge = MARGINS.right * CELLS_PER_INCH;
      const draftDate = (cells: number) =>
        titled({ draftDate: "y".repeat(cells), showDraftDate: true });
      expect(await refusalOf(draftDate(cellsToLeftEdge + 1), standard)).toMatch(
        offPaper("Draft and date"),
      );
      await expectPrints(draftDate(cellsToLeftEdge));
    });

    it("makes no PDF when a line falls below the paper's last row", async () => {
      const credit = (count: number) => titled({ credit: numberedLines(count) });
      const fitting = LOWEST_ROW - CREDIT_FIRST_ROW + 1;
      expect(await refusalOf(credit(fitting + 1), standard)).toMatch(offPaper("Credit"));
      await expectPrints(credit(fitting));
    });

    it("makes no PDF when a line rises above the paper's top edge", async () => {
      const contact = (count: number) => titled({ contact: numberedLines(count) });
      const fitting = BOTTOM_MARGIN_FROM_TOP_IN * ROWS_PER_INCH;
      expect(await refusalOf(contact(fitting + 1), standard)).toMatch(offPaper("Contact"));
      await expectPrints(contact(fitting));
    });

    it("checks only the fields the choice prints", async () => {
      const contact = titled({ title: "Lantern", contact: "x".repeat(PAPER_EDGE_CELLS + 1) });
      expect(await refusalOf(contact, titleOnly)).toBe("");
      expect(await refusalOf(contact, noTitlePage)).toBe("");
      const title = titled({ title: "x".repeat(PAPER_WIDTH_IN * CELLS_PER_INCH + 1) });
      expect(await refusalOf(title, titleOnly)).toMatch(offPaper("Title"));
      expect(await refusalOf(title, noTitlePage)).toBe("");
    });

    it("notes a field once however many of its lines run off", async () => {
      const wide = "x".repeat(PAPER_EDGE_CELLS + 1);
      const refusal = await refusalOf(titled({ contact: `${wide}\n${wide}` }), standard);
      expect(refusal.match(/a line runs off the paper/g)).toHaveLength(1);
    });
  });
});
