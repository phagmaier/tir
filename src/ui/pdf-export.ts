import type { Script } from "../core/model.ts";
import type { PdfOptions } from "../core/pdf.ts";
import { PdfRefusal } from "../core/pdf-preflight.ts";
import { answerWith, type PdfAnswer, type PdfRequest } from "./pdf-answer.ts";
import { WorkerCalls } from "./worker-calls.ts";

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
    const answer = await pdf.call({ script, options });
    if ("refusal" in answer) throw new PdfRefusal(answer.refusal);
    return answer.bytes;
  } finally {
    pdf.end();
  }
}

async function pdfOnInterfaceThread({ script, options }: PdfRequest): Promise<PdfAnswer> {
  const [{ writePdf }, { scriptFonts }] = await Promise.all([
    import("../core/pdf.ts"),
    import("./pdf-fonts.ts"),
  ]);
  return answerWith(writePdf(script, await scriptFonts(), options));
}
