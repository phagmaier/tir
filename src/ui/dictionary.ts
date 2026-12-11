import { Dictionary, SCREENPLAY_WORDS } from "../core/spelling.ts";
import aff from "./dictionary/en_US.aff?url&no-inline";
import dic from "./dictionary/en_US.dic?url&no-inline";

async function served(file: string): Promise<string> {
  const response = await fetch(file);
  if (!response.ok) throw new Error(`The dictionary could not be loaded (${response.status}).`);
  return response.text();
}

export async function loadDictionary(): Promise<Dictionary> {
  const [affText, dicText] = await Promise.all([served(aff), served(dic)]);
  const dictionary = Dictionary.parse(affText, dicText);
  for (const word of SCREENPLAY_WORDS) dictionary.add(word);
  return dictionary;
}
