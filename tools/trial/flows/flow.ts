import { existsSync } from "node:fs";
import { join } from "node:path";
import { Page } from "../../inspector.ts";
import { Run } from "../capture.ts";
import { close, launch } from "../launch.ts";
import { RUNS, reset, TRIAL } from "../trial.ts";
import { Driver } from "./driver.ts";

export interface Flow {
  readonly prepare?: () => void;
  readonly drive: (driver: Driver) => Promise<void>;
}

async function drive(flow: Flow, run: Run): Promise<void> {
  const page = await Page.open(TRIAL);
  try {
    await flow.drive(await Driver.start(page, run));
  } finally {
    page.close();
  }
}

export async function runFlow(flow: Flow, name: string): Promise<string> {
  const folder = join(RUNS, name);
  if (existsSync(folder)) throw new Error(`Run ${name} already exists: name a new run.`);
  reset();
  flow.prepare?.();
  console.log(await launch());
  const run = Run.open(name);
  try {
    await drive(flow, run);
  } finally {
    console.log(await close());
  }
  await run.filesOnly("closed");
  return `Run ${name} is in ${folder}.`;
}
