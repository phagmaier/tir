import { existsSync } from "node:fs";
import { join } from "node:path";
import type { Script } from "../../../src/core/model.ts";
import { DEFAULT_SETTINGS, type Theme } from "../../../src/core/settings.ts";
import { Page, usingPage } from "../../inspector.ts";
import { Run, runFolder } from "../capture.ts";
import { close, launch } from "../launch.ts";
import { LIBRARY, SALT_LINE, setTrialTheme, writeProjectFolder } from "../library.ts";
import { KIT_DISPLAY } from "../screen.ts";
import { reset, setFileTimes, TRIAL } from "../trial.ts";
import { Driver, type Pictures } from "./driver.ts";

export interface Flow {
  readonly prepare?: () => void;
  readonly drive: (driver: Driver) => Promise<void>;
}

export function withSaltLineFirstDraft(script: Script): void {
  writeProjectFolder(join(TRIAL, LIBRARY), {
    ...SALT_LINE,
    scripts: { ...SALT_LINE.scripts, "First Draft.tir": script },
  });
  setFileTimes(join(TRIAL, LIBRARY, SALT_LINE.folder));
}

function drive(flow: Flow, run: Run, pictures: Pictures): Promise<void> {
  return usingPage(Page.open(TRIAL), async (page) =>
    flow.drive(await Driver.start(page, run, pictures)),
  );
}

async function closeAfterFailing(): Promise<void> {
  try {
    console.log(await close());
  } catch (closing) {
    console.error(closing);
  }
}

export async function runFlow(
  flow: Flow,
  name: string,
  pictures: Pictures,
  theme: Theme,
): Promise<string> {
  const folder = runFolder(name);
  if (existsSync(folder)) throw new Error(`Run ${name} already exists: name a new run.`);
  reset();
  if (theme !== DEFAULT_SETTINGS.theme) setTrialTheme(TRIAL, theme);
  flow.prepare?.();
  console.log(await launch(KIT_DISPLAY));
  const run = Run.open(name);
  try {
    await drive(flow, run, pictures);
  } catch (failure) {
    await closeAfterFailing();
    throw failure;
  }
  console.log(await close());
  await run.filesOnly("closed");
  return `Run ${name} is in ${folder}.`;
}
