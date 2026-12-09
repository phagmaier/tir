import { readElementList } from "./draft-file.ts";
import { readFountain } from "./fountain/read.ts";
import { elementLines, writeFountain } from "./fountain/write.ts";
import { parseRecord } from "./json.ts";
import { type Element, emptyTitlePage } from "./model.ts";

export interface Clipping {
  readonly elements: readonly Element[];
  readonly openStart: boolean;
  readonly openEnd: boolean;
}

export function isText(clipping: Clipping): boolean {
  return clipping.elements.length === 1 && clipping.openStart && clipping.openEnd;
}

const FORMAT = "tir-clipping";
const VERSION = 1;

export function writeClipping({ elements, openStart, openEnd }: Clipping): string {
  return JSON.stringify({ format: FORMAT, version: VERSION, openStart, openEnd, elements });
}

export function readClipping(text: string): Clipping | null {
  const data = parseRecord(text);
  if (data?.format !== FORMAT || data.version !== VERSION) return null;
  const { openStart, openEnd, elements } = data;
  if (typeof openStart !== "boolean" || typeof openEnd !== "boolean") return null;
  const read = readElementList(elements);
  return read?.length ? { elements: read, openStart, openEnd } : null;
}

export function clippingToFountain(clipping: Clipping): string {
  const [first] = clipping.elements;
  if (first && isText(clipping)) return elementLines(first, "action").join("\n");
  const fountain = writeFountain(
    { titlePage: emptyTitlePage(), elements: clipping.elements },
    "fragment",
  );
  return fountain.replace(/\n$/, "");
}

export function clippingFromFountain(text: string): Clipping {
  const { elements } = readFountain(text, { titlePage: false }).script;
  const [only] = elements;
  const prose =
    elements.length === 1 && only?.type === "action" && !only.centred && !only.pageBreakBefore;
  return { elements, openStart: prose, openEnd: prose };
}
