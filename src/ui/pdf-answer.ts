import type { Script } from "../core/model.ts";
import type { PdfOptions } from "../core/pdf.ts";
import { PdfRefusal, type Refusal } from "../core/pdf-preflight.ts";

export interface PdfRequest {
  readonly script: Script;
  readonly options: PdfOptions;
}

export type PdfAnswer = { readonly bytes: Uint8Array } | { readonly refusal: Refusal };

export async function answerWith(writing: Promise<Uint8Array>): Promise<PdfAnswer> {
  try {
    return { bytes: await writing };
  } catch (error) {
    if (error instanceof PdfRefusal) return { refusal: error.refusal };
    throw error;
  }
}

export function transferredBytes(answer: PdfAnswer): Transferable[] {
  return "bytes" in answer ? [answer.bytes.buffer as ArrayBuffer] : [];
}
