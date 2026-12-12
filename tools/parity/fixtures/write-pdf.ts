import { readFileSync } from "node:fs";
import fontkit from "@cantoo/fontkit";
import { PDFDocument, type PDFFont } from "@cantoo/pdf-lib";
import {
  CHARS_PER_INCH,
  FONT_SIZE_PT,
  LINES_PER_INCH,
  PAGE,
  POINTS_PER_INCH,
} from "../../../src/core/format.ts";
import type { Element, TitlePage } from "../../../src/core/model.ts";
import { type Page, type PageLine, pageLabel } from "../../../src/core/paginate.ts";

const FONT = new URL("../../../src/ui/fonts/CourierPrime-Regular.ttf", import.meta.url);
const PRODUCER = "Final Draft 12.0.9";
const PAGE_HEIGHT_PT = PAGE.heightIn * POINTS_PER_INCH;
const PAGE_SIZE: [number, number] = [PAGE.widthIn * POINTS_PER_INCH, PAGE_HEIGHT_PT];
const LINE_TOP_TO_BASELINE_IN = 9.6 / POINTS_PER_INCH;
const RIGHT_EDGE_IN = PAGE.widthIn - PAGE.rightMarginIn;
const SCENE_NUMBER_GAP_CELLS = 4;
const RIGHT_SCENE_NUMBER_IN = RIGHT_EDGE_IN + 0.1;
const CONTINUED_ROWS_OUTSIDE = 2;
const TITLE_BASELINE_IN = 3.5;
const CREDIT_BASELINE_IN = 4;
const AUTHORS_BASELINE_IN = 4.33;
const CONTACT_BASELINE_IN = 9;

export interface PdfOptions {
  readonly titlePage?: TitlePage;
  readonly sceneNumbers?: boolean;
  readonly continueds?: boolean;
  readonly splitRuns?: boolean;
}

type Draw = (text: string, xIn: number, baselineIn: number) => void;

export async function writeScriptPdf(
  elements: readonly Element[],
  pages: readonly Page[],
  { titlePage, sceneNumbers, continueds, splitRuns }: PdfOptions = {},
): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  doc.setProducer(PRODUCER);
  const font = await doc.embedFont(readFileSync(FONT), { subset: true });

  if (titlePage) drawTitlePage(drawingOn(doc, font), titlePage);
  for (const page of pages) {
    const drawWhole = drawingOn(doc, font);
    const draw = splitRuns ? wordByWord(drawWhole) : drawWhole;
    drawPageLabel(draw, page.number);
    for (const line of page.lines) draw(line.text, line.x, baselineOf(line.row));
    if (sceneNumbers) drawSceneNumbers(draw, elements, page.lines);
    if (continueds) drawContinueds(draw, page, pages);
  }
  return doc.save();
}

function drawingOn(doc: PDFDocument, font: PDFFont): Draw {
  const page = doc.addPage(PAGE_SIZE);
  return (text, xIn, baselineIn) =>
    page.drawText(text, {
      x: xIn * POINTS_PER_INCH,
      y: PAGE_HEIGHT_PT - baselineIn * POINTS_PER_INCH,
      size: FONT_SIZE_PT,
      font,
    });
}

function wordByWord(draw: Draw): Draw {
  return (text, xIn, baselineIn) => {
    for (const word of text.matchAll(/\S+/g)) {
      draw(word[0], xIn + word.index / CHARS_PER_INCH, baselineIn);
    }
  };
}

function baselineOf(row: number): number {
  return PAGE.topMarginIn + row / LINES_PER_INCH + LINE_TOP_TO_BASELINE_IN;
}

function endingAtRightEdge(text: string): number {
  return RIGHT_EDGE_IN - text.length / CHARS_PER_INCH;
}

function drawPageLabel(draw: Draw, number: number): void {
  const label = pageLabel(number);
  if (label) draw(label, endingAtRightEdge(label), PAGE.headerIn + LINE_TOP_TO_BASELINE_IN);
}

function drawSceneNumbers(
  draw: Draw,
  elements: readonly Element[],
  lines: readonly PageLine[],
): void {
  for (const { element, row } of lines) {
    if (elements[element]?.type !== "sceneHeading") continue;
    const scenes = elements.slice(0, element + 1).filter(({ type }) => type === "sceneHeading");
    const number = String(scenes.length);
    const cellsLeftOfText = number.length + SCENE_NUMBER_GAP_CELLS;
    draw(number, PAGE.leftMarginIn - cellsLeftOfText / CHARS_PER_INCH, baselineOf(row));
    draw(number, RIGHT_SCENE_NUMBER_IN, baselineOf(row));
  }
}

function drawContinueds(draw: Draw, page: Page, pages: readonly Page[]): void {
  if (page !== pages[0]) {
    draw("CONTINUED:", PAGE.leftMarginIn, baselineOf(-CONTINUED_ROWS_OUTSIDE));
  }
  if (page !== pages.at(-1)) {
    const lastRow = Math.max(0, ...page.lines.map(({ row }) => row));
    const below = "(CONTINUED)";
    draw(below, endingAtRightEdge(below), baselineOf(lastRow + CONTINUED_ROWS_OUTSIDE));
  }
}

function drawTitlePage(draw: Draw, { title, credit, authors, contact }: TitlePage): void {
  const centre = (text: string, baselineIn: number) =>
    draw(text, (PAGE.widthIn - text.length / CHARS_PER_INCH) / 2, baselineIn);
  centre(title.toUpperCase(), TITLE_BASELINE_IN);
  centre(credit, CREDIT_BASELINE_IN);
  centre(authors, AUTHORS_BASELINE_IN);
  contact.split("\n").forEach((line, i) => {
    draw(line, PAGE.leftMarginIn, CONTACT_BASELINE_IN + i / LINES_PER_INCH);
  });
}
