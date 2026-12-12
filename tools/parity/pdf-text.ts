import { getDocumentProxy } from "unpdf";

export interface Run {
  readonly text: string;
  readonly x: number;
  readonly y: number;
}

export interface PdfPage {
  readonly height: number;
  readonly runs: readonly Run[];
}

export interface PdfText {
  readonly producer: string | null;
  readonly pages: readonly PdfPage[];
}

type PdfDocument = Awaited<ReturnType<typeof getDocumentProxy>>;

export async function readPdfText(bytes: Uint8Array): Promise<PdfText> {
  const pdf = await getDocumentProxy(new Uint8Array(bytes));
  const pages: PdfPage[] = [];
  for (let number = 1; number <= pdf.numPages; number++) pages.push(await readPage(pdf, number));
  return { producer: await producerOf(pdf), pages };
}

async function readPage(pdf: PdfDocument, number: number): Promise<PdfPage> {
  const page = await pdf.getPage(number);
  const [, bottom, , top] = page.view as [number, number, number, number];
  const { items } = await page.getTextContent();
  const runs = items.flatMap((item): Run[] => {
    if (!("str" in item) || item.str.trim() === "") return [];
    const [, , , , x, y] = item.transform as [number, number, number, number, number, number];
    return [{ text: item.str, x, y }];
  });
  return { height: top - bottom, runs };
}

async function producerOf(pdf: PdfDocument): Promise<string | null> {
  const { info } = await pdf.getMetadata();
  const { Producer: producer } = info as { Producer?: unknown };
  return typeof producer === "string" ? producer : null;
}
