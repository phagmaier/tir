import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { processesWith, trialProcesses, waitFor } from "../inspector.ts";
import { BackgroundProcess, terminateUnlessGone } from "./background.ts";
import { KIT, TRIAL, WORKING_TREE } from "./trial.ts";

export const DISPLAY = ":77";
const DISPLAY_NUMBER = DISPLAY.slice(1);
const X_LOCK = `/tmp/.X${DISPLAY_NUMBER}-lock`;
const X_SOCKET = `/tmp/.X11-unix/X${DISPLAY_NUMBER}`;
const SCREEN = "1440x900x24";
const DOTS_PER_INCH = "96";
const UNHINTED_TEXT = [
  "Xft/Antialias 1",
  'Xft/HintStyle "hintnone"',
  "Xft/Hinting 0",
  'Xft/RGBA "none"',
];
const STARTED_BY_KIT = "TIR_TRIAL_DISPLAY";
const STARTED_BY_KIT_HERE = `${STARTED_BY_KIT}=${DISPLAY}`;
const FOLDER = join(KIT, "display");
const READY_MS = 10_000;
const TIR_WINDOW_TITLE = "Tir";

type Tool = "xvfb" | "xsettingsd" | "openbox" | "wmctrl" | "xdotool";
type Queries = Record<"xsettingsd" | "wmctrl", string>;

export function fromFlakeNixpkgs<Name extends Tool>(names: readonly Name[]): Record<Name, string> {
  const paths = execFileSync(
    "nix",
    [
      "build",
      "--no-link",
      "--print-out-paths",
      "--inputs-from",
      WORKING_TREE,
      ...names.map((name) => `nixpkgs#${name}`),
    ],
    { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
  )
    .trim()
    .split("\n");
  const storeName = (path: string) => basename(path).slice(basename(path).indexOf("-") + 1);
  return Object.fromEntries(
    names.map((name) => {
      const path = paths.find((built) => storeName(built).startsWith(`${name}-`));
      if (!path) throw new Error(`nix build gave no ${name} in ${paths.join(", ")}.`);
      return [name, path];
    }),
  ) as Record<Name, string>;
}

function onDisplay(command: string, args: readonly string[]): string {
  return execFileSync(command, args, {
    env: { ...process.env, DISPLAY },
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
}

function wmctrl(wmctrlPackage: string, args: readonly string[]): string {
  return onDisplay(join(wmctrlPackage, "bin", "wmctrl"), args);
}

function xLockHolder(): number | undefined {
  return existsSync(X_LOCK) ? Number(readFileSync(X_LOCK, "utf8").trim()) : undefined;
}

function textUnhinted(xsettingsd: string): boolean {
  try {
    const settings = onDisplay(join(xsettingsd, "bin", "dump_xsettings"), []);
    const lines = settings.split("\n").map((line) => line.trim().replace(/\s+/g, " "));
    return UNHINTED_TEXT.every((setting) => lines.includes(setting));
  } catch {
    return false;
  }
}

function openboxManagesWindows(wmctrlPackage: string): boolean {
  try {
    return wmctrl(wmctrlPackage, ["-m"]).includes("Name: Openbox");
  } catch {
    return false;
  }
}

function displayProcesses(): number[] {
  return processesWith(STARTED_BY_KIT_HERE);
}

function displayAnswers({ xsettingsd, wmctrl }: Queries): boolean {
  const xServer = xLockHolder();
  return (
    xServer !== undefined &&
    displayProcesses().includes(xServer) &&
    existsSync(X_SOCKET) &&
    textUnhinted(xsettingsd) &&
    openboxManagesWindows(wmctrl)
  );
}

export function displayReady(): boolean {
  return displayAnswers(fromFlakeNixpkgs(["xsettingsd", "wmctrl"]));
}

function noDisplayProcessLeftToTerminate(): boolean {
  const left = displayProcesses();
  for (const pid of left) terminateUnlessGone(pid);
  return left.length === 0;
}

async function stopDisplayProcesses(): Promise<void> {
  await waitFor(`${DISPLAY} to stop`, noDisplayProcessLeftToTerminate, READY_MS, 100);
}

export async function startDisplay(): Promise<string> {
  const tools = fromFlakeNixpkgs(["xvfb", "xsettingsd", "openbox", "wmctrl"]);
  if (displayAnswers(tools)) return `${DISPLAY} already runs.`;
  await stopDisplayProcesses();
  mkdirSync(FOLDER, { recursive: true });
  const xsettings = join(FOLDER, "xsettings");
  writeFileSync(xsettings, `${UNHINTED_TEXT.join("\n")}\n`);
  const env = { ...process.env, DISPLAY, [STARTED_BY_KIT]: DISPLAY };
  const start = (name: string, command: readonly [string, ...string[]]) =>
    new BackgroundProcess(name, command, join(FOLDER, `${name}.log`), { env });
  try {
    const xvfb = start("xvfb", [
      join(tools.xvfb, "bin", "Xvfb"),
      DISPLAY,
      ...["-screen", "0", SCREEN, "-dpi", DOTS_PER_INCH, "-nolisten", "tcp"],
    ]);
    await waitFor(
      `Xvfb on ${DISPLAY}`,
      () => xvfb.stillRunning() && xLockHolder() === xvfb.pid && existsSync(X_SOCKET),
      READY_MS,
    );
    const settings = start("xsettingsd", [
      join(tools.xsettingsd, "bin", "xsettingsd"),
      ...["-c", xsettings],
    ]);
    await waitFor(
      "unhinted text",
      () => settings.stillRunning() && textUnhinted(tools.xsettingsd),
      READY_MS,
    );
    const openbox = start("openbox", [join(tools.openbox, "bin", "openbox")]);
    await waitFor(
      "Openbox",
      () => openbox.stillRunning() && openboxManagesWindows(tools.wmctrl),
      READY_MS,
    );
  } catch (error) {
    await stopDisplayProcesses();
    throw error;
  }
  return `${DISPLAY} runs: ${SCREEN} at ${DOTS_PER_INCH} DPI, unhinted text, Openbox.`;
}

export async function stopDisplay(): Promise<string> {
  const running = trialProcesses(TRIAL);
  if (running.length > 0) {
    throw new Error(
      `Tir still runs in ${TRIAL} (processes ${running.join(", ")}): run \`mise run trial close\` first.`,
    );
  }
  if (displayProcesses().length === 0) return `${DISPLAY} does not run.`;
  await stopDisplayProcesses();
  return `${DISPLAY} stopped.`;
}

export function closeTirWindowOf(pids: readonly number[]): boolean {
  const { wmctrl: wmctrlPackage } = fromFlakeNixpkgs(["wmctrl"]);
  try {
    const windows = wmctrl(wmctrlPackage, ["-l", "-p"])
      .trim()
      .split("\n")
      .map((line) => {
        const [id = "", , pid = "", , ...title] = line.split(/\s+/);
        return { id, pid: Number(pid), title: title.join(" ") };
      })
      .filter(({ pid, title }) => pids.includes(pid) && title === TIR_WINDOW_TITLE);
    for (const { id } of windows) wmctrl(wmctrlPackage, ["-i", "-c", id]);
    return windows.length > 0;
  } catch {
    return false;
  }
}
