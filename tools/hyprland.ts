import { execFile } from "node:child_process";
import { readdirSync } from "node:fs";
import { promisify } from "node:util";
import { trialProcesses } from "./processes.ts";

const MAIN_WINDOW_TITLE = "Tir";
const exec = promisify(execFile);

export interface Window {
  readonly address: string;
  readonly title: string;
  readonly pid: number;
  readonly at: readonly [number, number];
  readonly size: readonly [number, number];
}

function instanceNamedInRuntimeFolder(): string | undefined {
  return readdirSync(`${process.env.XDG_RUNTIME_DIR}/hypr`)[0];
}

async function hyprctl(...args: string[]): Promise<string> {
  const instance = process.env.HYPRLAND_INSTANCE_SIGNATURE || instanceNamedInRuntimeFolder();
  const { stdout } = await exec("hyprctl", args, {
    env: { ...process.env, HYPRLAND_INSTANCE_SIGNATURE: instance },
  });
  return stdout;
}

export async function dispatch(command: string): Promise<void> {
  await hyprctl("dispatch", command);
}

export async function trialWindows(trial: string): Promise<Window[]> {
  const windows = JSON.parse(await hyprctl("clients", "-j")) as Window[];
  const processes = trialProcesses(trial);
  return windows.filter(({ pid }) => processes.includes(pid));
}

export async function mainWindowIfOnHyprland(trial: string): Promise<Window | undefined> {
  const windows = await trialWindows(trial).catch(() => []);
  const [main, ...others] = windows.filter(({ title }) => title === MAIN_WINDOW_TITLE);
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
