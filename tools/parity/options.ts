import { parseArgs } from "node:util";
import { PAGINATION } from "../../src/core/format.ts";
import type { Detail } from "./report.ts";

export const USAGE = `Usage: mise run parity [<pdf>…] [--lines <count>] [--all] [--show <page>]
  <pdf>…            the Final Draft PDFs to compare (default every PDF in calibration/)
  --lines <count>   the lines on a page (default ${PAGINATION.linesPerPage})
  --all             list the pages that match too
  --show <page>     print that script page as Final Draft set it and as Tir sets it`;

export interface Options {
  readonly files: readonly string[];
  readonly detail: Detail;
  readonly lines: number | undefined;
  readonly show: number | undefined;
}

export function optionsFrom(args: string[]): Options {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: { lines: { type: "string" }, all: { type: "boolean" }, show: { type: "string" } },
  });
  return {
    files: positionals,
    detail: values.all ? "every page" : "differences",
    lines: countFrom("--lines", values.lines),
    show: countFrom("--show", values.show),
  };
}

function countFrom(option: string, value: string | undefined): number | undefined {
  if (value === undefined) return undefined;
  const count = Number(value);
  if (!Number.isInteger(count) || count < 1) {
    throw new Error(`${option} needs a whole number from 1, not “${value}”.`);
  }
  return count;
}
