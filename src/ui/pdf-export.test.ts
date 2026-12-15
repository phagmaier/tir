import { getDocumentProxy } from "unpdf";
import { afterEach, expect, it, vi } from "vitest";
import { el, everyFormat } from "../core/fixtures/scripts.ts";
import { newTitlePage } from "../core/model.ts";
import type { PdfOptions } from "../core/pdf.ts";
import { PdfRefusal } from "../core/pdf-preflight.ts";
import { servingFonts } from "./fixtures/fonts.ts";
import { FailingWorker, inProcessWorker } from "./fixtures/workers.ts";
import { makePdf } from "./pdf-export.ts";

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it("makes the PDF in its worker, and ends the worker once it answers", async () => {
  servingFonts();
  const worker = await inProcessWorker(() => import("./pdf.worker.ts"));
  const made = await makePdf(
    everyFormat,
    { titlePage: "standard" },
    () => worker as unknown as Worker,
  );
  expect((await getDocumentProxy(new Uint8Array(made))).numPages).toBe(3);
  expect(worker.posted).toHaveLength(1);
  expect(worker.terminated).toBe(true);
});

it.each<[PdfOptions["titlePage"], RegExp]>([
  ["standard", /^SALT LINE Written by/],
  ["titleOnly", /^SALT LINE$/],
  ["none", /^EXT\. HARBOUR WALL - NIGHT/],
])(
  "makes the same PDF with the title page %s in its worker and on the interface thread",
  async (titlePage, firstSheet) => {
    vi.useFakeTimers({ toFake: ["Date"] });
    servingFonts();
    vi.spyOn(console, "error").mockImplementation(() => {});
    const worker = await inProcessWorker(() => import("./pdf.worker.ts"));
    const inWorker = await makePdf(everyFormat, { titlePage }, () => worker as unknown as Worker);
    const failing = new FailingWorker();
    const made = makePdf(everyFormat, { titlePage }, () => failing as unknown as Worker);
    failing.fail();
    expect(Buffer.from(await made).equals(Buffer.from(inWorker))).toBe(true);
    const page = await (await getDocumentProxy(new Uint8Array(inWorker))).getPage(1);
    const { items } = await page.getTextContent();
    const text = items.flatMap((item) => ("str" in item && item.str.trim() ? [item.str] : []));
    expect(text.join(" ")).toMatch(firstSheet);
  },
);

it("refuses with the same places in its worker and on the interface thread, and ends the worker", async () => {
  servingFonts();
  vi.spyOn(console, "error").mockImplementation(() => {});
  const script = { titlePage: newTitlePage(), elements: [el("action", "A sign reads Ζωή.")] };
  const refusedBy = (make: () => Worker) =>
    makePdf(script, { titlePage: "none" }, make).then(
      () => null,
      (error: unknown) => error,
    );
  const worker = await inProcessWorker(() => import("./pdf.worker.ts"));
  const inWorker = await refusedBy(() => worker as unknown as Worker);
  expect(worker.terminated).toBe(true);
  const failing = new FailingWorker();
  const here = refusedBy(() => failing as unknown as Worker);
  failing.fail();
  const onInterfaceThread = await here;
  for (const refused of [inWorker, onInterfaceThread]) {
    expect(refused).toBeInstanceOf(PdfRefusal);
    expect((refused as PdfRefusal).message).toContain("has no “Ζ” (U+0396)");
  }
  const { refusal } = inWorker as PdfRefusal;
  expect(refusal.listed.map(({ place }) => place)).toEqual([{ element: 0, from: 13, to: 16 }]);
  expect((onInterfaceThread as PdfRefusal).refusal).toEqual(refusal);
});

it("makes the PDF on the interface thread when its worker fails", async () => {
  servingFonts();
  vi.spyOn(console, "error").mockImplementation(() => {});
  const worker = new FailingWorker();
  const made = makePdf(everyFormat, { titlePage: "standard" }, () => worker as unknown as Worker);
  expect(worker.posted).toHaveLength(1);
  worker.fail();
  const pdf = await getDocumentProxy(new Uint8Array(await made));
  expect(worker.terminated).toBe(true);
  expect(pdf.numPages).toBe(3);
});
