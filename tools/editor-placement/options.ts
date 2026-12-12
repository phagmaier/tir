import { parseArgs } from "node:util";
import type { Settings, Theme } from "../../src/core/settings.ts";
import { trialFrom, zoomFrom } from "../options.ts";

export const USAGE = `Usage: mise run editor-placement <trial> [--fixture <name>] [--zoom <scale>] [--focus] [--paper dark|light]
  <trial>            the absolute path of the isolated trial that runs
  --fixture <name>   load that script first (default the one open)
  --zoom <scale>     check at that zoom, such as 1.25 (default the window's)
  --focus            check in focus mode
  --paper <theme>    check on dark or light paper (default the window's)`;

export interface Options {
  readonly trial: string;
  readonly fixture: string | undefined;
  readonly settings: Partial<Settings>;
}

export function optionsFrom(args: string[]): Options {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      fixture: { type: "string" },
      zoom: { type: "string" },
      focus: { type: "boolean" },
      paper: { type: "string" },
    },
  });
  const zoom = zoomFrom(values.zoom);
  const theme = paperFrom(values.paper);
  return {
    trial: trialFrom(positionals),
    fixture: values.fixture,
    settings: {
      ...(zoom === undefined ? {} : { zoom }),
      ...(values.focus ? { focus: true } : {}),
      ...(theme === undefined ? {} : { theme }),
    },
  };
}

function paperFrom(value: string | undefined): Theme | undefined {
  if (value === undefined || value === "dark" || value === "light") return value;
  throw new Error(`--paper needs dark or light, not “${value}”.`);
}
