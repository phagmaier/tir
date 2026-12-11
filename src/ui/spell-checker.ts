import type { Dictionary, Word } from "../core/spelling.ts";
import { loadDictionary } from "./dictionary.ts";
import { answer, type Checked, type SpellingRequest } from "./spelling-requests.ts";
import { WorkerCalls } from "./worker-calls.ts";

export interface Checker {
  check(elements: readonly Checked[]): Promise<Word[][]>;
  suggest(word: string, names: readonly string[], words: readonly string[]): Promise<string[]>;
}

export function workerChecker(
  make: () => Worker = () =>
    new Worker(new URL("./spelling.worker.ts", import.meta.url), { type: "module" }),
): Checker {
  let dictionary: Promise<Dictionary> | null = null;
  const dictionaryHere = () => {
    dictionary ??= loadDictionary();
    return dictionary;
  };
  const calls = new WorkerCalls<SpellingRequest, Word[][] | string[]>(
    make,
    async (request) => answer(await dictionaryHere(), request),
    "Tir checks spelling on the interface thread:",
  );
  return {
    check: (elements) => calls.call({ check: elements }) as Promise<Word[][]>,
    suggest: (word, names, words) =>
      calls.call({ suggest: word, names, words }) as Promise<string[]>,
  };
}
