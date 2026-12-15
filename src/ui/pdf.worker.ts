import { writePdf } from "../core/pdf.ts";
import { answerWith, type PdfRequest, transferredBytes } from "./pdf-answer.ts";
import { scriptFonts } from "./pdf-fonts.ts";
import { answerCalls } from "./worker-calls.ts";

answerCalls(
  async ({ script, options }: PdfRequest) =>
    answerWith(writePdf(script, await scriptFonts(), options)),
  transferredBytes,
);
