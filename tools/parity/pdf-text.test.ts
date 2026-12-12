import { PDFDocument, StandardFonts } from "@cantoo/pdf-lib";
import { describe, expect, it } from "vitest";
import { readPdfText } from "./pdf-text.ts";

async function pdfSaying(texts: readonly { text: string; x: number; y: number }[], producer = "") {
  const doc = await PDFDocument.create({ updateMetadata: false });
  if (producer) doc.setProducer(producer);
  const font = await doc.embedFont(StandardFonts.Courier);
  const page = doc.addPage([612, 792]);
  for (const { text, x, y } of texts) page.drawText(text, { x, y, size: 12, font });
  return doc.save();
}

describe("a PDF's text", () => {
  it("places each run in points, from the page's left edge and up from its bottom to the baseline", async () => {
    const runs = [
      { text: "FADE IN:", x: 108, y: 711 },
      { text: "Rain.", x: 180, y: 72.5 },
    ];
    expect((await readPdfText(await pdfSaying(runs))).pages).toEqual([{ height: 792, runs }]);
  });

  it("leaves out the blank runs pdf.js puts between texts in a row", async () => {
    const pdf = await pdfSaying([
      { text: "MAYA", x: 108, y: 711 },
      { text: "Rain.", x: 300, y: 711 },
    ]);
    const texts = (await readPdfText(pdf)).pages[0]?.runs.map(({ text }) => text);
    expect(texts).toEqual(["MAYA", "Rain."]);
  });

  it("names the program that made the PDF, if the PDF does", async () => {
    expect((await readPdfText(await pdfSaying([], "Final Draft 12"))).producer).toBe(
      "Final Draft 12",
    );
    expect((await readPdfText(await pdfSaying([]))).producer).toBeNull();
  });

  it("leaves the bytes it was given whole, though pdf.js takes over its buffer", async () => {
    const bytes = await pdfSaying([{ text: "Rain.", x: 108, y: 711 }]);
    const before = bytes.slice();
    await readPdfText(bytes);
    expect(bytes).toEqual(before);
  });
});
