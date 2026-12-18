import type { Element } from "./model.ts";

export interface Utterance {
  readonly element: number;
  readonly text: string;
}

const SOUNDS = /[\p{L}\p{N}]/u;

export function nextUtterance(
  elements: readonly Pick<Element, "text">[],
  from: number,
  offset = 0,
): Utterance | undefined {
  for (let element = Math.max(from, 0); element < elements.length; element++) {
    const { text: whole } = elements[element] as Pick<Element, "text">;
    const text = element === from ? whole.slice(offset) : whole;
    if (SOUNDS.test(text)) return { element, text };
  }
  return undefined;
}
