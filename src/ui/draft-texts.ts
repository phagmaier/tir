import { writeDraft } from "../core/draft-file.ts";
import { writeFountain } from "../core/fountain/write.ts";
import type { Script } from "../core/model.ts";

export interface DraftTexts {
  readonly draft: string;
  readonly copy: string;
}

export function draftTexts(script: Script): DraftTexts {
  return { draft: writeDraft(script), copy: writeFountain(script) };
}
