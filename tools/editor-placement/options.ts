import { parseArgs } from "node:util";
import { type Settings, THEMES, type Theme } from "../../src/core/settings.ts";
import { trialFrom, zoomFrom } from "../options.ts";

export const USAGE = `Usage: mise run editor-placement <trial> [--fixture <name>] [--zoom <scale>] [--focus] [--paper ${THEMES.join("|")}]
  <trial>            the absolute path of the isolated trial that runs
  --fixture <name>   load that script first (default the one open)
  --zoom <scale>     check at that zoom, such as 1.25 (default the window's)
  --focus            check in focus mode
  --paper <theme>    check on the given paper (default the window's)`;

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
  if (value === undefined) return undefined;
  const theme = THEMES.find((known) => known === value);
  if (theme) return theme;
  throw new Error(`--paper needs one of ${THEMES.join(", ")}, not “${value}”.`);
}
