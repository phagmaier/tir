import { ZOOM_STEPS } from "../src/core/settings.ts";

export function countFrom(option: string, value: string | undefined): number | undefined {
  if (value === undefined) return undefined;
  const count = Number(value);
  if (!Number.isInteger(count) || count < 1) {
    throw new Error(`${option} needs a whole number from 1, not “${value}”.`);
  }
  return count;
}

export function zoomFrom(value: string | undefined): number | undefined {
  if (value === undefined) return undefined;
  const zoom = Number(value);
  if (!ZOOM_STEPS.includes(zoom)) {
    throw new Error(
      `--zoom needs a scale the window has (${ZOOM_STEPS.join(", ")}), not “${value}”.`,
    );
  }
  return zoom;
}

export function trialFrom(positionals: readonly string[]): string {
  const [trial, ...others] = positionals;
  if (!trial || others.length > 0) throw new Error("Give the path of one isolated trial.");
  return trial;
}

export async function runTool<Options>(
  usage: string,
  optionsFrom: (args: string[]) => Options,
  run: (options: Options) => Promise<number>,
): Promise<void> {
  let options: Options;
  try {
    options = optionsFrom(process.argv.slice(2));
  } catch (error) {
    console.error(`${(error as Error).message}\n${usage}`);
    process.exitCode = 2;
    return;
  }
  process.exitCode = await run(options);
}
