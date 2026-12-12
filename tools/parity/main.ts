import { existsSync, readdirSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";
import { PAGINATION } from "../../src/core/format.ts";
import { type Comparison, compare, countSame } from "./compare.ts";
import { type Options, optionsFrom, USAGE } from "./options.ts";
import { readPdfText } from "./pdf-text.ts";
import { rebuild } from "./rebuild.ts";
import { report, showPage } from "./report.ts";

const CALIBRATION = fileURLToPath(new URL("../../calibration", import.meta.url));

function calibrationPdfs(): string[] {
  if (!existsSync(CALIBRATION)) return [];
  return readdirSync(CALIBRATION)
    .filter((name) => name.toLowerCase().endsWith(".pdf"))
    .sort()
    .map((name) => join(CALIBRATION, name));
}

async function compareFile(file: string, { detail, lines, show }: Options): Promise<Comparison> {
  const linesPerPage = lines ?? PAGINATION.linesPerPage;
  const pdf = await readPdfText(readFileSync(file));
  const rebuilt = rebuild(pdf, linesPerPage);
  const comparison = compare(rebuilt, linesPerPage);
  console.log(
    report({ name: basename(file), producer: pdf.producer, rebuilt, comparison }, detail),
  );
  if (show !== undefined) console.log(showPage(rebuilt, show, linesPerPage));
  console.log("");
  return comparison;
}

function totalLine(comparisons: readonly Comparison[], lines: number | undefined): string {
  const starts = comparisons.flatMap((comparison) => comparison.starts);
  const ends = comparisons.flatMap((comparison) => comparison.ends);
  const size = lines === undefined ? "" : ` (${lines} lines a page)`;
  return `All files: ${countSame(starts)} of ${starts.length} pages start on the same line${size}; page by page, ${countSame(ends)} of ${ends.length} end where Final Draft's do.`;
}

async function main(args: string[]): Promise<number> {
  let options: Options;
  try {
    options = optionsFrom(args);
  } catch (error) {
    console.error(`${(error as Error).message}\n${USAGE}`);
    return 2;
  }
  const files = options.files.length > 0 ? options.files : calibrationPdfs();
  if (files.length === 0) {
    console.error(`No files given, and no PDFs in ${CALIBRATION}.`);
    return 1;
  }
  const comparisons: Comparison[] = [];
  for (const file of files) comparisons.push(await compareFile(file, options));
  console.log(totalLine(comparisons, options.lines));
  return 0;
}

process.exitCode = await main(process.argv.slice(2));
