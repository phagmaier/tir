import { existsSync } from "node:fs";
import { join } from "node:path";
import type { Script } from "../../../src/core/model.ts";
import { DEFAULT_SETTINGS, type Theme } from "../../../src/core/settings.ts";
import { Page, usingPage } from "../../inspector.ts";
import { bookmarkEveryDraft } from "../bookmarked.ts";
import { Run, runFolder } from "../capture.ts";
import { close, launch } from "../launch.ts";
import { LIBRARY, SALT_LINE, setTrialTheme, writeProjectFolder } from "../library.ts";
import { KIT_DISPLAY } from "../screen.ts";
import { FILE_TIME, reset, setFileTimes, TRIAL } from "../trial.ts";
import { Driver, type Pictures } from "./driver.ts";

type Drive = (driver: Driver) => Promise<void>;
type Visit = (trial: TrialRun) => Promise<void>;

export interface Flow {
  readonly prepare?: () => void;
  readonly drive: Drive;
  readonly reopen?: readonly Drive[];
}

export function withSaltLineFirstDraft(script: Script): void {
  writeProjectFolder(join(TRIAL, LIBRARY), {
    ...SALT_LINE,
    scripts: { ...SALT_LINE.scripts, "First Draft.tir": script },
  });
  setFileTimes(join(TRIAL, LIBRARY, SALT_LINE.folder));
}

async function closeAfterFailing(): Promise<void> {
  try {
    console.log(await close());
  } catch (closing) {
    console.error(closing);
  }
}

export interface TrialRun {
  readonly page: Page;
  readonly run: Run;
  readonly driver: Driver;
}

export interface TrialStart {
  readonly pictures: Pictures;
  readonly theme: Theme;
  readonly prepare?: (() => void) | undefined;
  readonly bookmarked?: boolean;
}

export async function runInTrial(
  name: string,
  { pictures, theme, prepare, bookmarked = false }: TrialStart,
  use: Visit,
  ...reopen: Visit[]
): Promise<string> {
  const folder = runFolder(name);
  if (existsSync(folder)) throw new Error(`Run ${name} already exists: name a new run.`);
  reset();
  if (theme !== DEFAULT_SETTINGS.theme) setTrialTheme(TRIAL, theme);
  prepare?.();
  if (bookmarked) bookmarkEveryDraft(join(TRIAL, LIBRARY));
  const run = Run.open(name);
  for (const [index, visit] of [use, ...reopen].entries()) {
    const date = reopen.length
      ? new Date(FILE_TIME.getTime() + index * 86_400_000).toISOString()
      : undefined;
    console.log(await launch(KIT_DISPLAY, date));
    try {
      await usingPage(Page.open(TRIAL), async (page) =>
        visit({ page, run, driver: await Driver.start(page, run, pictures, index, bookmarked) }),
      );
    } catch (failure) {
      await closeAfterFailing();
      throw failure;
    }
    console.log(await close());
    await run.filesOnly("closed");
  }
  return `Run ${name} is in ${folder}.`;
}

export function runFlow(
  flow: Flow,
  name: string,
  pictures: Pictures,
  theme: Theme,
  bookmarked = false,
): Promise<string> {
  const visit =
    (drive: Drive): Visit =>
    ({ driver }) =>
      drive(driver);
  return runInTrial(
    name,
    { pictures, theme, prepare: flow.prepare, bookmarked },
    visit(flow.drive),
    ...(flow.reopen ?? []).map(visit),
  );
}
