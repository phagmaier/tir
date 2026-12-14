import { readFileSync } from "node:fs";
import { basename } from "node:path";
import { getDocumentProxy } from "unpdf";
import { afterEach, expect, it, vi } from "vitest";
import { el, everyFormat } from "../core/fixtures/scripts.ts";
import { newTitlePage } from "../core/model.ts";
import type { PdfOptions } from "../core/pdf.ts";
import { FailingWorker, inProcessWorker } from "./fixtures/workers.ts";
import { makePdf } from "./pdf-export.ts";

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const servingFonts = () =>
  vi.stubGlobal(
    "fetch",
    async (url: string) =>
      new Response(readFileSync(new URL(`./fonts/${basename(url)}`, import.meta.url))),
  );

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

it("rejects with the reason its worker could not make the PDF, and ends the worker", async () => {
  servingFonts();
  const worker = await inProcessWorker(() => import("./pdf.worker.ts"));
  const script = { titlePage: newTitlePage(), elements: [el("action", "A sign reads Ζωή.")] };
  await expect(
    makePdf(script, { titlePage: "none" }, () => worker as unknown as Worker),
  ).rejects.toThrow("has no “Ζ” (U+0396)");
  expect(worker.terminated).toBe(true);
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
