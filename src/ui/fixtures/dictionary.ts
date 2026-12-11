import { readFileSync } from "node:fs";
import { Dictionary, SCREENPLAY_WORDS } from "../../core/spelling.ts";

export const bundledFile = (name: string) =>
  readFileSync(new URL(`../dictionary/${name}`, import.meta.url), "utf8");

export function bundledDictionary(): Dictionary {
  const dictionary = Dictionary.parse(bundledFile("en_US.aff"), bundledFile("en_US.dic"));
  for (const word of SCREENPLAY_WORDS) dictionary.add(word);
  return dictionary;
}
