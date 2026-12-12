import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { trialProcesses } from "./processes.ts";

export const TIR_WINDOW_TITLE = "Tir";
const FIRST_SESSION = ["--instance", "0"];
const DISPATCHED = "ok";
const exec = promisify(execFile);

export interface Window {
  readonly address: string;
  readonly title: string;
  readonly pid: number;
  readonly at: readonly [number, number];
  readonly size: readonly [number, number];
}

async function hyprctl(...args: string[]): Promise<string> {
  const { stdout } = await exec("hyprctl", args);
  return stdout;
}

export async function waylandSocket(): Promise<string> {
  const sessions = JSON.parse(await hyprctl("instances", "-j")) as { wl_socket: string }[];
  const [first] = sessions;
  if (!first) throw new Error("No Hyprland session runs.");
  return first.wl_socket;
}

export async function dispatch(command: string): Promise<void> {
  const answer = (await hyprctl(...FIRST_SESSION, "dispatch", command)).trim();
  if (answer !== DISPATCHED) throw new Error(`Hyprland did not run ${command}: ${answer}`);
}

async function windowsOf(pids: readonly number[]): Promise<Window[]> {
  const windows = JSON.parse(await hyprctl(...FIRST_SESSION, "clients", "-j")) as Window[];
  return windows.filter(({ pid }) => pids.includes(pid));
}

export function trialWindows(trial: string): Promise<Window[]> {
  return windowsOf(trialProcesses(trial));
}

export async function mainWindowIfOnHyprland(trial: string): Promise<Window | undefined> {
  const windows = await trialWindows(trial).catch(() => []);
  const [main, ...others] = windows.filter(({ title }) => title === TIR_WINDOW_TITLE);
  return others.length === 0 ? main : undefined;
}

export function focusWindow(window: Window): Promise<void> {
  return dispatch(`hl.dsp.focus({ window = "address:${window.address}" })`);
}

export function sendKey(window: Window, key: string, mods = ""): Promise<void> {
  return dispatch(
    `hl.dsp.send_shortcut({ window = "address:${window.address}", mods = "${mods}", key = "${key}" })`,
  );
}

export function closeWindow(window: Window): Promise<void> {
  return dispatch(`hl.dsp.window.close({ window = "address:${window.address}" })`);
}

export async function closeTirWindowOnHyprland(pids: readonly number[]): Promise<boolean> {
  const windows = (await windowsOf(pids)).filter(({ title }) => title === TIR_WINDOW_TITLE);
  for (const window of windows) await closeWindow(window);
  return windows.length > 0;
}
