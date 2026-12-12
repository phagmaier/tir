import { closeTirWindowOnHyprland, waylandSocket } from "../hyprland.ts";
import { processesWith } from "../processes.ts";
import { closeTirWindowOf, DISPLAY, displayReady } from "./display.ts";

export interface Screen {
  readonly name: string;
  readonly environment: () => Promise<Readonly<Record<string, string>>>;
  readonly closeTirWindow: (running: readonly number[]) => Promise<boolean>;
}

export const KIT_DISPLAY: Screen = {
  name: DISPLAY,
  environment: async () => {
    if (!displayReady()) {
      throw new Error(`No display ${DISPLAY}: run \`mise run trial display start\` first.`);
    }
    return { DISPLAY, GDK_BACKEND: "x11" };
  },
  closeTirWindow: async (running) => closeTirWindowOf(running),
};

export const HYPRLAND: Screen = {
  name: "Hyprland",
  environment: async () => ({ WAYLAND_DISPLAY: await waylandSocket(), GDK_BACKEND: "wayland" }),
  closeTirWindow: closeTirWindowOnHyprland,
};

export function screenOf(running: readonly number[]): Screen {
  const onKitDisplay = processesWith(`DISPLAY=${DISPLAY}`);
  return running.some((pid) => onKitDisplay.includes(pid)) ? KIT_DISPLAY : HYPRLAND;
}
