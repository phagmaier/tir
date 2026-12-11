import type { ElementType } from "../core/model.ts";
import { type Dictionary, misspelled, type Word } from "../core/spelling.ts";

export interface Checked {
  readonly type: ElementType;
  readonly text: string;
}

export type SpellingRequest =
  | { readonly check: readonly Checked[] }
  | {
      readonly suggest: string;
      readonly names: readonly string[];
      readonly words: readonly string[];
    };

export function answer(dictionary: Dictionary, request: SpellingRequest): Word[][] | string[] {
  if ("check" in request) {
    return request.check.map(({ type, text }) => misspelled(dictionary, type, text));
  }
  return dictionary.suggest(request.suggest, request.names, request.words);
}
