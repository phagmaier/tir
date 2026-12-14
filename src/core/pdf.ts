import fontkit, { type Font } from "@cantoo/fontkit";
import {
  PDFDocument,
  type PDFFont,
  PDFHexString,
  PDFName,
  type PDFPage,
  type PDFRef,
  rgb,
} from "@cantoo/pdf-lib";
import {
  CELL_PT,
  CENTRED_TITLE_FIELDS,
  CHARS_PER_INCH,
  FONT_SIZE_PT,
  LINE_PT,
  LINES_PER_INCH,
  PAGE,
  POINTS_PER_INCH,
  TITLE_PAGE,
} from "./format.ts";
import { cellStarts, expandTitleTabs, graphemeCount } from "./layout.ts";
import {
  type Element,
  emptyTitlePage,
  type Script,
  type Span,
  type TitleField,
  type TitlePage,
} from "./model.ts";
import { type Page, type PageLine, pageLabel, paginate } from "./paginate.ts";
import { Misprints, type TitleLine, type Unprintable } from "./pdf-preflight.ts";
import { ScriptMap } from "./script-map.ts";

export type FontFace = "regular" | "bold" | "italic" | "boldItalic";
const FAMILIES_IN_FALLBACK_ORDER = ["courierPrime", "cyrillic"] as const;
export type FontFamily = (typeof FAMILIES_IN_FALLBACK_ORDER)[number];
export type PdfFonts = Readonly<Record<FontFamily, Readonly<Record<FontFace, Uint8Array>>>>;

export type TitlePageChoice = "standard" | "titleOnly" | "none";

export interface PdfOptions {
  readonly titlePage: TitlePageChoice;
}

const PAGE_HEIGHT_PT = PAGE.heightIn * POINTS_PER_INCH;
const PAGE_SIZE: [number, number] = [PAGE.widthIn * POINTS_PER_INCH, PAGE_HEIGHT_PT];
const TEXT_LEFT_IN = PAGE.leftMarginIn;
const TEXT_RIGHT_IN = PAGE.widthIn - PAGE.rightMarginIn;
const BLACK = rgb(0, 0, 0);
const SPACE = 0x20;
const PLAIN = /^[\x20-\x7e]*$/;
const PRINTS_UNLIKE_SCREEN = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\p{Co}\p{Cn}\p{Cs}\p{M}]/u;
const CENTRED_BELOW_TITLE = CENTRED_TITLE_FIELDS.filter((field) => field !== "title");

const SUBSET_TAGS: Readonly<Record<FontFamily, Readonly<Record<FontFace, string>>>> = {
  courierPrime: { regular: "TIRAAA", bold: "TIRAAB", italic: "TIRAAC", boldItalic: "TIRAAD" },
  cyrillic: { regular: "TIRAAE", bold: "TIRAAF", italic: "TIRAAG", boldItalic: "TIRAAH" },
};

type FallbackFonts = Readonly<Record<FontFamily, Font>>;
type FontsOfFace = (face: FontFace) => FallbackFonts;
type Refuse = (at: number, grapheme: string) => void;

interface EmbeddedFace {
  readonly font: PDFFont;
  readonly cellSpacing: number;
}

interface Style {
  readonly face: FontFace;
  readonly underline: boolean;
}

interface Run extends Style {
  readonly start: number;
  readonly end: number;
}

interface Piece {
  readonly text: string;
  readonly family: FontFamily;
  readonly cell: number;
}

interface SetText {
  readonly pieces: readonly Piece[];
  readonly cells: number;
}

interface Placed extends SetText, Style {
  readonly xPt: number;
  readonly topPt: number;
}

interface SetScript {
  readonly title: readonly Placed[];
  readonly body: readonly (readonly Placed[])[];
}

const UNSTYLED: Style = { face: "regular", underline: false };

export async function writePdf(
  script: Script,
  fonts: PdfFonts,
  options: PdfOptions,
): Promise<Uint8Array> {
  const pages = paginate(script.elements);
  const fontsOf = parsedFonts(fonts);
  const titlePage = exportedTitlePage(script.titlePage, options.titlePage);
  const set = setAndCheck(titlePage, script.elements, pages, fontsOf);

  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  if (titlePage) nameTitleAndAuthors(doc, titlePage);
  doc.setCreator("Tir");
  doc.setLanguage("en-US");
  const pen = new Pen(doc, fonts, fontsOf);
  if (titlePage) await pen.drawPage(set.title);
  const pdfPages: PDFPage[] = [];
  for (const placed of set.body) pdfPages.push(await pen.drawPage(placed));
  outline(doc, script.elements, pages, pdfPages);
  if (titlePage) labelPages(doc);
  return doc.save();
}

function exportedTitlePage(page: TitlePage, choice: TitlePageChoice): TitlePage | null {
  switch (choice) {
    case "standard":
      return page;
    case "titleOnly":
      return { ...emptyTitlePage(), title: page.title };
    case "none":
      return null;
  }
}

function setAndCheck(
  titlePage: TitlePage | null,
  elements: readonly Element[],
  pages: readonly Page[],
  fontsOf: FontsOfFace,
): SetScript {
  const misprints = new Misprints();
  const title = titlePage ? titlePageText(titlePage, fontsOf("regular"), misprints) : [];
  const body = pages.map((page) => pageText(page, elements, fontsOf, misprints));
  if (misprints.found) throw new Error(misprints.message());
  return { title, body };
}

function parsedFonts(files: PdfFonts): FontsOfFace {
  const parsed = new Map<FontFace, FallbackFonts>();
  return (face) => {
    let fonts = parsed.get(face);
    if (!fonts) {
      fonts = Object.fromEntries(
        FAMILIES_IN_FALLBACK_ORDER.map((family) => [family, parseFont(files[family][face])]),
      ) as Record<FontFamily, Font>;
      parsed.set(face, fonts);
    }
    return fonts;
  };
}

class Pen {
  private readonly doc: PDFDocument;
  private readonly files: PdfFonts;
  private readonly fontsOf: FontsOfFace;
  private readonly baselinePt: number;
  private readonly embedded = new Map<string, Promise<EmbeddedFace>>();

  constructor(doc: PDFDocument, files: PdfFonts, fontsOf: FontsOfFace) {
    this.doc = doc;
    this.files = files;
    this.fontsOf = fontsOf;
    this.baselinePt = halfLeadingBaselinePt(fontsOf("regular").courierPrime);
  }

  async drawPage(placed: readonly Placed[]): Promise<PDFPage> {
    const page = this.doc.addPage(PAGE_SIZE);
    let current: EmbeddedFace | undefined;
    for (const text of placed) {
      if (!text.cells) continue;
      const y = PAGE_HEIGHT_PT - text.topPt - this.baselinePt;
      for (const piece of text.pieces) {
        const face = await this.embed(piece.family, text.face);
        if (face !== current) {
          page.setFont(face.font);
          current = face;
        }
        page.drawText(piece.text, {
          x: text.xPt + piece.cell * CELL_PT,
          y,
          size: FONT_SIZE_PT,
          color: BLACK,
          characterSpacing: face.cellSpacing,
        });
      }
      if (text.underline) this.underline(page, text, y);
    }
    return page;
  }

  private underline(page: PDFPage, { xPt, cells, face }: Placed, baselineY: number): void {
    const { centreDropPt, thicknessPt } = underlinePt(this.fontsOf(face).courierPrime);
    const y = baselineY - centreDropPt;
    page.drawLine({
      start: { x: xPt, y },
      end: { x: xPt + cells * CELL_PT, y },
      thickness: thicknessPt,
      color: BLACK,
    });
  }

  private embed(family: FontFamily, face: FontFace): Promise<EmbeddedFace> {
    const key = `${family} ${face}`;
    let embedded = this.embedded.get(key);
    if (!embedded) {
      const metrics = this.fontsOf(face)[family];
      embedded = embedFace(this.doc, this.files[family][face], metrics, SUBSET_TAGS[family][face]);
      this.embedded.set(key, embedded);
    }
    return embedded;
  }
}

function pageText(
  page: Page,
  elements: readonly Element[],
  fontsOf: FontsOfFace,
  misprints: Misprints,
): Placed[] {
  misprints.checkFoot(page, elements);
  const placed = pageNumber(page, fontsOf("regular"));
  for (const line of page.lines) {
    const topPt = rowTopPt(line.row);
    const unprintable: Unprintable[] = [];
    for (const run of runsOf(line, elements[line.element])) {
      const xPt = line.x * POINTS_PER_INCH + graphemeCount(line.text.slice(0, run.start)) * CELL_PT;
      const set = setText(line.text.slice(run.start, run.end), fontsOf(run.face), (at, grapheme) =>
        unprintable.push({ at: run.start + at, grapheme }),
      );
      placed.push({ ...set, xPt, topPt, face: run.face, underline: run.underline });
    }
    misprints.checkPageLine(page, line, unprintable);
  }
  return placed;
}

function pageNumber(page: Page, fonts: FallbackFonts): Placed[] {
  const label = pageLabel(page.number);
  if (!label) return [];
  const xIn = TEXT_RIGHT_IN - graphemeCount(label) / CHARS_PER_INCH;
  const set = setText(label, fonts, () => {});
  return [
    { ...set, xPt: xIn * POINTS_PER_INCH, topPt: PAGE.headerIn * POINTS_PER_INCH, ...UNSTYLED },
  ];
}

function rowTopPt(row: number): number {
  return (PAGE.topMarginIn + row / LINES_PER_INCH) * POINTS_PER_INCH;
}

function setText(text: string, fonts: FallbackFonts, refuse: Refuse): SetText {
  const spaced = text.replaceAll("\t", " ");
  if (PLAIN.test(spaced)) {
    const pieces = spaced ? [{ text: spaced, family: "courierPrime" as const, cell: 0 }] : [];
    return { pieces, cells: spaced.length };
  }
  const starts = cellStarts(spaced);
  const pieces: Piece[] = [];
  let family: FontFamily = "courierPrime";
  let cell = 0;
  let joined = "";
  for (let i = 0; i + 1 < starts.length; i++) {
    const at = starts[i] as number;
    const grapheme = composed(spaced.slice(at, starts[i + 1]));
    const holder = familyHolding(grapheme, fonts);
    if (!holder) refuse(at, grapheme);
    const next = holder ?? "courierPrime";
    if (i > 0 && next !== family) {
      pieces.push({ text: joined, family, cell });
      cell = i;
      joined = "";
    }
    family = next;
    joined += grapheme;
  }
  pieces.push({ text: joined, family, cell });
  return { pieces, cells: starts.length - 1 };
}

function composed(typed: string): string {
  return isOneCodePoint(typed) ? typed : typed.normalize("NFC");
}

function familyHolding(grapheme: string, fonts: FallbackFonts): FontFamily | undefined {
  if (!isOneCodePoint(grapheme) || PRINTS_UNLIKE_SCREEN.test(grapheme)) return undefined;
  const code = grapheme.codePointAt(0) as number;
  return FAMILIES_IN_FALLBACK_ORDER.find((family) => fonts[family].hasGlyphForCodePoint(code));
}

function isOneCodePoint(text: string): boolean {
  return text.length === ((text.codePointAt(0) as number) > 0xffff ? 2 : 1);
}

function parseFont(bytes: Uint8Array): Font {
  const font = fontkit.create(bytes);
  if (!("unitsPerEm" in font)) throw new Error("A font file holds a collection, not one font.");
  return font;
}

async function embedFace(
  doc: PDFDocument,
  bytes: Uint8Array,
  metrics: Font,
  tag: string,
): Promise<EmbeddedFace> {
  const space = metrics.glyphForCodePoint(SPACE);
  const advancePt = space ? space.advanceWidth * (FONT_SIZE_PT / metrics.unitsPerEm) : CELL_PT;
  const font = await doc.embedFont(bytes, {
    subset: true,
    features: { liga: false },
    customName: `${tag}+${metrics.postscriptName ?? "CourierPrime"}`,
  });
  return { font, cellSpacing: CELL_PT - advancePt };
}

function halfLeadingBaselinePt(metrics: Font): number {
  const scale = FONT_SIZE_PT / metrics.unitsPerEm;
  return (LINE_PT + (metrics.ascent + metrics.descent) * scale) / 2;
}

function underlinePt(metrics: Font): { centreDropPt: number; thicknessPt: number } {
  const scale = FONT_SIZE_PT / metrics.unitsPerEm;
  const thicknessPt = metrics.underlineThickness * scale;
  const topEdgeDropPt = -metrics.underlinePosition * scale;
  return { centreDropPt: topEdgeDropPt + thicknessPt / 2, thicknessPt };
}

function nameTitleAndAuthors(doc: PDFDocument, titlePage: TitlePage): void {
  const oneLine = (text: string, joiner: string) =>
    text
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean)
      .join(joiner);
  const title = oneLine(titlePage.title, " ");
  if (title) doc.setTitle(title, { showInWindowTitleBar: true });
  const authors = oneLine(titlePage.authors, ", ");
  if (authors) doc.setAuthor(authors);
}

function runsOf(line: PageLine, element: Element | undefined): Run[] {
  const length = line.text.length;
  if (length === 0) return [];
  if (line.kind !== "element" || !element) return [{ start: 0, end: length, ...UNSTYLED }];
  const edges = styleEdges(line, element);
  const runs: Run[] = [];
  for (let i = 0; i + 1 < edges.length; i++) {
    const start = edges[i] as number;
    runs.push({ start, end: edges[i + 1] as number, ...styleAt(element, line.start + start) });
  }
  return runs;
}

function styleEdges(line: PageLine, element: Element): number[] {
  const length = line.text.length;
  const edges = new Set([0, length]);
  const starts = cellStarts(line.text);
  for (const spans of [element.bold, element.italic, element.underline]) {
    for (const span of spans ?? []) {
      for (const at of span) {
        const offset = at - line.start;
        const edge = starts.find((start) => start >= offset) ?? length;
        if (edge > 0 && edge < length) edges.add(edge);
      }
    }
  }
  return [...edges].sort((a, b) => a - b);
}

function styleAt(element: Element, at: number): Style {
  const bold = covers(element.bold, at);
  const italic = covers(element.italic, at);
  return {
    face: bold && italic ? "boldItalic" : bold ? "bold" : italic ? "italic" : "regular",
    underline: covers(element.underline, at),
  };
}

function covers(spans: readonly Span[] | undefined, at: number): boolean {
  return !!spans?.some(([start, end]) => start <= at && at < end);
}

function titlePageText(page: TitlePage, fonts: FallbackFonts, misprints: Misprints): Placed[] {
  return titlePageLines(page).map((line) => {
    const unprintable: Unprintable[] = [];
    const set = setText(line.text, fonts, (at, grapheme) => unprintable.push({ at, grapheme }));
    misprints.checkTitleLine(line, unprintable);
    return {
      ...set,
      xPt: line.xIn * POINTS_PER_INCH,
      topPt: line.topIn * POINTS_PER_INCH,
      ...UNSTYLED,
    };
  });
}

function titlePageLines(page: TitlePage): TitleLine[] {
  const lines = centredLines(page);
  if (page.contact.trim()) lines.push(...footLines(page, "contact", () => TEXT_LEFT_IN));
  if (page.showDraftDate) {
    lines.push(...footLines(page, "draftDate", (text) => TEXT_RIGHT_IN - widthIn(text)));
  }
  return lines;
}

function centredLines(page: TitlePage): TitleLine[] {
  const fields: [TitleField, string][] = [
    ["title", page.title.trim() ? page.title.toUpperCase() : ""],
  ];
  for (const field of CENTRED_BELOW_TITLE) {
    if (page[field].trim()) fields.push([field, page[field]]);
  }
  const lines: TitleLine[] = [];
  let row = 0;
  fields.forEach(([field, text], i) => {
    if (i > 0) row++;
    for (const line of fieldLines(text)) {
      const indentIn = Math.max(0, (TEXT_RIGHT_IN - TEXT_LEFT_IN - widthIn(line)) / 2);
      const topIn = TITLE_PAGE.centreTopIn + row / LINES_PER_INCH;
      lines.push({ field, text: line, xIn: TEXT_LEFT_IN + indentIn, topIn });
      row++;
    }
  });
  return lines;
}

function footLines(page: TitlePage, field: TitleField, xIn: (text: string) => number): TitleLine[] {
  const texts = fieldLines(page[field]);
  const bottomIn = PAGE.heightIn - PAGE.bottomMarginIn;
  return texts.map((text, k) => ({
    field,
    text,
    xIn: xIn(text),
    topIn: bottomIn - (texts.length - k) / LINES_PER_INCH,
  }));
}

function fieldLines(text: string): string[] {
  const lines = expandTitleTabs(text).split("\n");
  if (lines.length > 1 && lines.at(-1) === "") lines.pop();
  return lines;
}

function widthIn(text: string): number {
  return graphemeCount(text) / CHARS_PER_INCH;
}

function outline(
  doc: PDFDocument,
  elements: readonly Element[],
  pages: readonly Page[],
  pdfPages: readonly PDFPage[],
): void {
  const scenes = new ScriptMap(elements, pages).scenes;
  if (scenes.length === 0) return;
  const { context } = doc;
  const root = context.nextRef();
  const refs = scenes.map(() => context.nextRef());
  scenes.forEach((scene, i) => {
    const page = pdfPages[scene.page - 1] as PDFPage;
    const heading = scene.heading.replaceAll("\n", " ").trim();
    const item = context.obj({
      Title: PDFHexString.fromText(heading || `Scene ${i + 1}`),
      Parent: root,
      Dest: [page.ref, "XYZ", null, PAGE_HEIGHT_PT - rowTopPt(scene.row), null],
      ...(i > 0 ? { Prev: refs[i - 1] } : {}),
      ...(i + 1 < refs.length ? { Next: refs[i + 1] } : {}),
    });
    context.assign(refs[i] as PDFRef, item);
  });
  context.assign(
    root,
    context.obj({
      Type: "Outlines",
      First: refs[0],
      Last: refs.at(-1),
      Count: refs.length,
    }),
  );
  doc.catalog.set(PDFName.of("Outlines"), root);
}

function labelPages(doc: PDFDocument): void {
  const labels = doc.context.obj({
    Nums: [0, { P: PDFHexString.fromText("Title page") }, 1, { S: "D" }],
  });
  doc.catalog.set(PDFName.of("PageLabels"), labels);
}
