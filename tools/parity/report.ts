import { CHARS_PER_INCH } from "../../src/core/format.ts";
import { type Comparison, countSame, localPages, type PageResult } from "./compare.ts";
import type { LinePosition, PageFromOne, Rebuilt } from "./rebuilt.ts";

const CHARS_QUOTED = 40;
const CHARS_SHOWN = 62;

export interface ComparedFile {
  readonly name: string;
  readonly producer: string | null;
  readonly rebuilt: Rebuilt;
  readonly comparison: Comparison;
}

export type Detail = "differences" | "every page";

export function report(file: ComparedFile, detail: Detail): string {
  return [
    fileLine(file),
    ...startLines(file.comparison, detail),
    ...endLines(file, detail),
    ...readingLines(file.rebuilt),
  ].join("\n");
}

export function showPage(rebuilt: Rebuilt, page: PageFromOne, linesPerPage: number): string {
  const finalDraft = rebuilt.pages[page - 1] ?? [];
  const tir = localPages(rebuilt, page, linesPerPage)?.[0]?.lines ?? [];
  return [
    `  page ${page} as Final Draft set it (row, indent, text — how it was read):`,
    ...finalDraft.map(({ row, col, text, read }) =>
      shownRow(row, col / CHARS_PER_INCH, text, read),
    ),
    `  page ${page} as Tir sets it, starting where Final Draft does:`,
    ...tir.map(({ row, x, text, element, kind }) =>
      shownRow(row, x, text, `element ${element + 1}${kind === "element" ? "" : ` ${kind}`}`),
    ),
  ].join("\n");
}

function fileLine({ name, producer, rebuilt, comparison }: ComparedFile): string {
  const titlePage = rebuilt.titlePage ? ", title page skipped" : "";
  return `${name} — ${producer ?? "no producer named"}; ${rebuilt.starts.length} script pages${titlePage}; Tir makes ${comparison.tirPageCount}`;
}

function startLines({ starts }: Comparison, detail: Detail): string[] {
  const listed = detail === "every page" ? starts : starts.filter(({ same }) => !same);
  const lines = listed.map(({ page, same, finalDraft, tir }) =>
    same
      ? `  page ${padded(page)}  same: ${quoted(finalDraft)}`
      : `  page ${padded(page)}  differs: Final Draft starts at ${quoted(finalDraft)}; Tir at ${quoted(tir)}`,
  );
  const difference = firstDifference(starts);
  const where = difference ? `; first difference on page ${difference.page}` : "";
  return [
    ...lines,
    `  summary: ${countSame(starts)} of ${starts.length} pages start on the same line${where}.`,
  ];
}

function endLines({ rebuilt, comparison }: ComparedFile, detail: Detail): string[] {
  const { starts, ends } = comparison;
  const { actionBreaks, unreadable } = rebuilt;
  const leftOut = new Set([...actionBreaks, ...unreadable]).size;
  const summary = `  page by page: ${countSame(ends)} of ${ends.length} pages end where Final Draft's do when Tir starts each where Final Draft does (left out: ${leftOut} pages, ${actionBreaks.size} ending inside action and ${unreadable.size} with blank gaps).`;
  if (detail === "differences" && firstDifference(starts)) return [summary];
  const differing = ends.filter(({ same }) => !same);
  return [
    summary,
    ...differing.map(
      ({ page, finalDraft, tir }) =>
        `    page ${padded(page)} ends differently: Final Draft's next page starts at ${quoted(finalDraft)}; Tir's at ${quoted(tir)}`,
    ),
  ];
}

function readingLines({ labels, found, notes }: Rebuilt): string[] {
  const label = labels.find((label) => label !== null);
  const { marks, continueds, mores, emptyLines } = found;
  return [
    ...(label === undefined ? [] : [`  page numbers read like "${label}"`]),
    `  set aside: ${mores} (MORE), ${continueds} CONTINUED, ${marks} lines with scene numbers or revision marks; read ${emptyLines} empty lines`,
    ...notes.map(({ page, text }) => `  note, page ${page}: ${text}`),
  ];
}

function shownRow(row: number, indentIn: number, text: string, description: string): string {
  const indent = indentIn.toFixed(1).padStart(4);
  const cut = text.padEnd(CHARS_SHOWN).slice(0, CHARS_SHOWN);
  return `    ${String(row).padStart(2)} ${indent}  ${cut} ${description}`;
}

function firstDifference(results: readonly PageResult[]): PageResult | undefined {
  return results.find(({ same }) => !same);
}

function padded(page: PageFromOne): string {
  return String(page).padStart(4);
}

function quoted(position: LinePosition | null): string {
  if (!position) return "nothing";
  const line = position.text.split("\n")[0] ?? "";
  const text = line.length > CHARS_QUOTED ? `${line.slice(0, CHARS_QUOTED)}…` : line;
  return `element ${position.element + 1}, "${text}"`;
}
