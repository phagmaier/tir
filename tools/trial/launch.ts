import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { INSPECTOR, inspectorOwner, Page } from "../inspector.ts";
import { dumpingCore, trialProcesses } from "../processes.ts";
import { waitFor } from "../waits.ts";
import { BackgroundProcess, stopEvery } from "./background.ts";
import { type Screen, screenOf } from "./screen.ts";
import { KIT, TRIAL, WORKING_TREE } from "./trial.ts";

const LOG = join(KIT, "dev.log");
const BUILD_AND_LOAD_MS = 600_000;
const SAVE_AND_EXIT_MS = 60_000;
const CORE_DUMP_MS = 120_000;
const APP_LOADED = `document.readyState === "complete" && !!globalThis.tirView`;

function trialEnvironment(screenEnvironment: Readonly<Record<string, string>>): NodeJS.ProcessEnv {
  const { WAYLAND_DISPLAY: _writersWayland, DISPLAY: _writersX, ...outside } = process.env;
  const dataHome = outside.XDG_DATA_HOME ?? join(homedir(), ".local", "share");
  return {
    ...outside,
    MISE_DATA_DIR: outside.MISE_DATA_DIR ?? join(dataHome, "mise"),
    TIR_CONFIG_DIR: TRIAL,
    XDG_DATA_HOME: join(TRIAL, "data"),
    XDG_CACHE_HOME: join(TRIAL, "cache"),
    WEBKIT_INSPECTOR_HTTP_SERVER: INSPECTOR,
    ...screenEnvironment,
  };
}

async function appLoadedOrStillStarting(): Promise<boolean> {
  const page = await Page.openWhen(TRIAL, APP_LOADED);
  page?.close();
  return page !== undefined;
}

function stopTrialProcesses(): Promise<void> {
  return stopEvery(`Tir in ${TRIAL}`, () => trialProcesses(TRIAL), SAVE_AND_EXIT_MS);
}

export async function launch(screen: Screen, recordedAt?: string): Promise<string> {
  const running = trialProcesses(TRIAL);
  if (running.length > 0) {
    throw new Error(`Tir already runs in ${TRIAL} (processes ${running.join(", ")}).`);
  }
  if (!existsSync(TRIAL)) throw new Error("No trial: run `mise run trial reset` first.");
  const screenEnvironment = await screen.environment();
  const holder = inspectorOwner();
  if (holder !== undefined) {
    throw new Error(`Process ${holder} already listens on the inspector's ${INSPECTOR}.`);
  }
  const dev = new BackgroundProcess("mise run dev", ["mise", "run", "dev"], LOG, {
    env: {
      ...trialEnvironment(screenEnvironment),
      ...(recordedAt && { GIT_AUTHOR_DATE: recordedAt, GIT_COMMITTER_DATE: recordedAt }),
    },
    cwd: WORKING_TREE,
  });
  try {
    await waitFor(
      `Tir in ${TRIAL} to load (its output is in ${LOG})`,
      async () => dev.stillRunning() && (await appLoadedOrStillStarting()),
      BUILD_AND_LOAD_MS,
      500,
    );
  } catch (error) {
    await stopTrialProcesses();
    throw error;
  }
  return `Tir runs in ${TRIAL} on ${screen.name}; its output is in ${LOG}.`;
}

interface Exit {
  readonly exited: boolean;
  readonly crashed: readonly number[];
}

async function exitOf(running: readonly number[]): Promise<Exit> {
  const crashed = new Set<number>();
  const noneLeft = () => {
    const dumping = running.filter(dumpingCore);
    for (const pid of dumping) crashed.add(pid);
    return dumping.length === 0 && trialProcesses(TRIAL).length === 0;
  };
  const exitedWithin = (ms: number) =>
    waitFor(`Tir in ${TRIAL} and its dev server to exit`, noneLeft, ms, 100).then(
      () => true,
      () => false,
    );
  const exited =
    (await exitedWithin(SAVE_AND_EXIT_MS)) ||
    (crashed.size > 0 && (await exitedWithin(CORE_DUMP_MS)));
  return { exited, crashed: [...crashed] };
}

async function stopUnclosed(why: string, options?: ErrorOptions): Promise<never> {
  await stopTrialProcesses();
  throw new Error(
    `Tir in ${TRIAL} ${why}, so its processes were stopped without closing; its output is in ${LOG}.`,
    options,
  );
}

export async function close(): Promise<string> {
  const running = trialProcesses(TRIAL);
  if (running.length === 0) return `Nothing runs in ${TRIAL}.`;
  const screen = screenOf(running);
  let closing: boolean;
  try {
    closing = await screen.closeTirWindow(running);
  } catch (failure) {
    return stopUnclosed(`could not be asked to close on ${screen.name}`, { cause: failure });
  }
  if (!closing) return stopUnclosed(`had no window to close on ${screen.name}`);
  const { exited, crashed } = await exitOf(running);
  const dumps = crashed.map((pid) => `\`coredumpctl info ${pid}\``).join(" and ");
  if (!exited) {
    return stopUnclosed(
      crashed.length > 0
        ? `crashed as it closed and was still writing its core dump, ${dumps}`
        : `did not exit within ${SAVE_AND_EXIT_MS / 1000} s of closing its window`,
    );
  }
  if (crashed.length > 0) {
    throw new Error(`Tir in ${TRIAL} closed its window, but crashed as it did: see ${dumps}.`);
  }
  return `Tir in ${TRIAL} closed.`;
}
