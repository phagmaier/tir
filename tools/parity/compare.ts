import { PAGINATION } from "../../src/core/format.ts";
import { layoutElement } from "../../src/core/layout.ts";
import type { Element } from "../../src/core/model.ts";
import { type Page, type PageLine, paginate } from "../../src/core/paginate.ts";
import type { LinePosition, PageFromOne, Rebuilt } from "./rebuilt.ts";

const ELEMENTS_TO_FILL_TWO_PAGES = 160;

export interface PageResult {
  readonly page: PageFromOne;
  readonly same: boolean;
  readonly finalDraft: LinePosition | null;
  readonly tir: LinePosition | null;
}

export interface Comparison {
  readonly starts: readonly PageResult[];
  readonly ends: readonly PageResult[];
  readonly tirPageCount: number;
}

export function compare(
  rebuilt: Rebuilt,
  linesPerPage: number = PAGINATION.linesPerPage,
): Comparison {
  const tirPages = paginate(rebuilt.elements, { linesPerPage });
  return {
    starts: startsFromPageOne(rebuilt, tirPages),
    ends: endsFromFinalDraftStarts(rebuilt, linesPerPage),
    tirPageCount: tirPages.length,
  };
}

export function countSame(results: readonly PageResult[]): number {
  return results.filter((result) => result.same).length;
}

export function localPages(
  { elements, starts }: Rebuilt,
  page: PageFromOne,
  linesPerPage: number,
): Page[] | null {
  const from = starts[page - 1];
  if (!from) return null;
  const head = elements[from.element] as Element;
  const below = elements.slice(from.element + 1, from.element + ELEMENTS_TO_FILL_TWO_PAGES);
  const script = [{ ...head, text: head.text.slice(from.offset) }, ...below];
  const cue = cueOfSpeechAround(elements, from.element);
  const cueRows = cue ? layoutElement(cue.element).lines.length : 0;

  const inWholeScript = (line: PageLine): PageLine => {
    const index = line.element - (cue ? 1 : 0);
    if (cue && index < 0) return { ...line, kind: "continued", element: cue.index };
    const before = index === 0 ? from.offset : 0;
    return {
      ...line,
      element: from.element + index,
      start: line.start + before,
      end: line.end + before,
    };
  };

  const pages = paginate(cue ? [cue.element, ...script] : script, {
    linesPerPage: linesPerPage + cueRows,
  });
  return pages.map(({ number, lines }, index) => ({
    number,
    lines: lines.map((line) => ({
      ...inWholeScript(line),
      row: index === 0 ? line.row - cueRows : line.row,
    })),
  }));
}

function startsFromPageOne({ elements, starts }: Rebuilt, tirPages: readonly Page[]): PageResult[] {
  const asTyped = ({ element, start, end }: PageLine) =>
    (elements[element] as Element).text.slice(start, end);
  const count = Math.max(starts.length, tirPages.length);
  return Array.from({ length: count }, (_, index) =>
    pageResult(index + 1, starts[index] ?? null, scriptStart(tirPages[index], asTyped)),
  );
}

function endsFromFinalDraftStarts(rebuilt: Rebuilt, linesPerPage: number): PageResult[] {
  const asSet = ({ text }: PageLine) => text;
  const results: PageResult[] = [];
  for (let page = 1; page < rebuilt.starts.length; page++) {
    if (rebuilt.unreadable.has(page) || rebuilt.actionBreaks.has(page)) continue;
    const nextStart = rebuilt.starts[page];
    const pages = localPages(rebuilt, page, linesPerPage);
    if (pages && nextStart) {
      results.push(pageResult(page, nextStart, scriptStart(pages[1], asSet)));
    }
  }
  return results;
}

function pageResult(
  page: PageFromOne,
  finalDraft: LinePosition | null,
  tir: LinePosition | null,
): PageResult {
  const same =
    finalDraft !== null &&
    tir !== null &&
    finalDraft.element === tir.element &&
    finalDraft.offset === tir.offset;
  return { page, same, finalDraft, tir };
}

function scriptStart(
  page: Page | undefined,
  textOf: (line: PageLine) => string,
): LinePosition | null {
  const line = page?.lines.find(({ kind }) => kind === "element");
  return line ? { element: line.element, offset: line.start, text: textOf(line) } : null;
}

function cueOfSpeechAround(
  elements: readonly Element[],
  index: number,
): { index: number; element: Element } | null {
  if (!isSpoken(elements[index])) return null;
  const above = elements.slice(0, index).findLastIndex((element) => !isSpoken(element));
  const element = elements[above];
  return element?.type === "character" && !element.dual ? { index: above, element } : null;
}

function isSpoken(element: Element | undefined): boolean {
  return element?.type === "parenthetical" || element?.type === "dialogue";
}
