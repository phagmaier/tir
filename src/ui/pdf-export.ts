import type { Script } from "../core/model.ts";
import type { PdfOptions } from "../core/pdf.ts";
import { WorkerCalls } from "./worker-calls.ts";

export interface PdfRequest {
  readonly script: Script;
  readonly options: PdfOptions;
}

export async function makePdf(
  script: Script,
  options: PdfOptions,
  make: () => Worker = () =>
    new Worker(new URL("./pdf.worker.ts", import.meta.url), { type: "module" }),
): Promise<Uint8Array> {
  const pdf = new WorkerCalls(
    make,
    pdfOnInterfaceThread,
    "Tir makes the PDF on the interface thread:",
  );
  try {
    return await pdf.call({ script, options });
  } finally {
    pdf.end();
  }
}

async function pdfOnInterfaceThread({ script, options }: PdfRequest): Promise<Uint8Array> {
  const [{ writePdf }, { scriptFonts }] = await Promise.all([
    import("../core/pdf.ts"),
    import("./pdf-fonts.ts"),
  ]);
  return writePdf(script, await scriptFonts(), options);
}
