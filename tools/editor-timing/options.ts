import { parseArgs } from "node:util";
import { countFrom, trialFrom, zoomFrom } from "../options.ts";

const DEFAULT_PAIRS = 15;

export const USAGE = `Usage: mise run editor-timing <trial> [--pairs <count>] [--zoom <scale>] [--focus] [--page-boundary]
  <trial>           the absolute path of the isolated trial that runs
  --pairs <count>   how often to press each pair of keys (default ${DEFAULT_PAIRS})
  --zoom <scale>    time at that zoom, such as 1.25 (default 1)
  --focus           time typing in focus mode
  --page-boundary   time only the edit that removes a page, then check the page around it`;

export interface Options {
  readonly trial: string;
  readonly pairs: number;
  readonly zoom: number;
  readonly focus: boolean;
  readonly only: "page boundary" | undefined;
}

export function optionsFrom(args: string[]): Options {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      pairs: { type: "string" },
      zoom: { type: "string" },
      focus: { type: "boolean" },
      "page-boundary": { type: "boolean" },
    },
  });
  return {
    trial: trialFrom(positionals),
    pairs: countFrom("--pairs", values.pairs) ?? DEFAULT_PAIRS,
    zoom: zoomFrom(values.zoom) ?? 1,
    focus: values.focus ?? false,
    only: values["page-boundary"] ? "page boundary" : undefined,
  };
}
