import { expect, test } from "vitest";
import { waitingProcess } from "../fixtures/waiting-process.ts";
import { HYPRLAND, KIT_DISPLAY, screenOf } from "./screen.ts";

test("a trial launched on the kit's display is closed there", async () => {
  expect(screenOf([await waitingProcess({ DISPLAY: ":77" })])).toBe(KIT_DISPLAY);
});

test("a trial launched on Hyprland is closed there while another process uses the kit's display", async () => {
  await waitingProcess({ DISPLAY: ":77" });
  const onHyprland = await waitingProcess({ WAYLAND_DISPLAY: "wayland-1" });
  expect(screenOf([onHyprland])).toBe(HYPRLAND);
});
