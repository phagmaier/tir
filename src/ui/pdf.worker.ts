import { writePdf } from "../core/pdf.ts";
import type { PdfRequest } from "./pdf-export.ts";
import { scriptFonts } from "./pdf-fonts.ts";
import { answerCalls } from "./worker-calls.ts";

answerCalls(
  async ({ script, options }: PdfRequest) => writePdf(script, await scriptFonts(), options),
  (bytes) => [bytes.buffer as ArrayBuffer],
);
