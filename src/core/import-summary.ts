import type { LeftOut, LeftOutKind, ScriptRead } from "./import-report.ts";
import { type Element, TITLE_FIELDS, type TitleField } from "./model.ts";
import { type Page, paginate } from "./paginate.ts";
import { usesOf } from "./suggestions.ts";

interface ElementLine {
  readonly page: number;
  readonly start: number;
  readonly end: number;
}

function linesByElement(pages: readonly Page[]): Map<number, ElementLine[]> {
  const lines = new Map<number, ElementLine[]>();
  for (const page of pages) {
    for (const { kind, element, start, end } of page.lines) {
      if (kind !== "element") continue;
      const line = { page: page.number, start, end };
      const list = lines.get(element);
      if (list) list.push(line);
      else lines.set(element, [line]);
    }
  }
  return lines;
}

function marksTheRunAfter(kind: LeftOutKind): boolean {
  return kind === "formatting" || kind === "revision";
}

function pageLocator(pages: readonly Page[]): (item: LeftOut) => number | null {
  const lines = linesByElement(pages);
  return ({ kind, at, offset = 0 }) => {
    const list = at === null ? undefined : lines.get(at);
    if (!list) return null;
    const holds = ({ start, end }: ElementLine) =>
      offset < end || (offset === end && (!marksTheRunAfter(kind) || start === offset));
    return (list.find(holds) ?? list.at(-1))?.page ?? null;
  };
}

interface Located {
  readonly kind: LeftOutKind;
  readonly text: string;
  readonly page: number | null;
}

export interface ImportSummary {
  readonly pages: number;
  readonly scenes: number;
  readonly characters: number;
  readonly titlePage: readonly TitleField[];
  readonly leftOut: readonly Located[];
}

export function importSummary({ script, leftOut }: ScriptRead): ImportSummary {
  const pages = paginate(script.elements);
  const pageOf = pageLocator(pages);
  return {
    pages: pages.length,
    scenes: script.elements.filter(({ type }) => type === "sceneHeading").length,
    characters: characterNames(script.elements).size,
    titlePage: TITLE_FIELDS.filter((field) => script.titlePage[field].trim()),
    leftOut: leftOut.map((item) => ({ kind: item.kind, text: item.text, page: pageOf(item) })),
  };
}

function characterNames(elements: readonly Element[]): Set<string> {
  const names = new Set<string>();
  for (const { type, text } of elements) {
    const name = usesOf(type, text).find((use) => use.source === "character");
    if (name) names.add(name.text.toUpperCase());
  }
  return names;
}
