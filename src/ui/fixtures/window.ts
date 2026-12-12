import type { Covered } from "../viewport.ts";

export interface WindowSize {
  readonly width: number;
  readonly height: number;
}

export const WINDOW: WindowSize = { width: 1000, height: 700 };
export const STATUS_BAR_HEIGHT = 30;
export const BARS: Covered = { top: 40, left: 0 };

const SIDES = ["clientWidth", "clientHeight"] as const;

export function stubWindow(
  size: () => WindowSize = () => WINDOW,
  statusBarTop: () => number = () => size().height - STATUS_BAR_HEIGHT,
): void {
  const measures = { clientWidth: () => size().width, clientHeight: () => size().height };
  for (const side of SIDES) {
    Object.defineProperty(document.documentElement, side, {
      configurable: true,
      get: measures[side],
    });
  }
  const statusBar = document.createElement("footer");
  statusBar.id = "statusbar";
  statusBar.getBoundingClientRect = () =>
    new DOMRect(0, statusBarTop(), size().width, STATUS_BAR_HEIGHT);
  document.body.append(statusBar);
}

export function clearWindow(): void {
  document.body.replaceChildren();
  document.body.removeAttribute("class");
  for (const side of SIDES) Reflect.deleteProperty(document.documentElement, side);
}
