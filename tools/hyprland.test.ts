import { expect, test } from "vitest";
import { hyprctlAnswering } from "./fixtures/hyprctl.ts";
import { waitingProcess } from "./fixtures/waiting-process.ts";
import { closeTirWindowOnHyprland, dispatch, mainWindowIfOnHyprland } from "./hyprland.ts";

const TRIAL = `/nowhere/tir-trial-${process.pid}`;
const TRIAL_PID = 4100;
const WRITERS_PID = 4200;

test("a command Hyprland answers with a warning fails, though hyprctl exits 0", async () => {
  hyprctlAnswering({ windows: [], dispatching: "echo 'warning: no such window'" });
  await expect(dispatch("hl.dsp.focus()")).rejects.toThrow(
    "Hyprland did not run hl.dsp.focus(): warning: no such window",
  );
});

test("a command Hyprland runs succeeds", async () => {
  const { dispatched } = hyprctlAnswering({ windows: [] });
  await dispatch("hl.dsp.focus()");
  expect(dispatched()).toEqual(["hl.dsp.focus()"]);
});

test("closing a trial leaves its dialogs and the writer's own Tir open", async () => {
  const { dispatched } = hyprctlAnswering({
    windows: [
      { address: "0xa", title: "Tir", pid: WRITERS_PID },
      { address: "0xb", title: "Save", pid: TRIAL_PID },
      { address: "0xc", title: "Tir", pid: TRIAL_PID },
    ],
  });
  expect(await closeTirWindowOnHyprland([TRIAL_PID])).toBe(true);
  expect(dispatched()).toEqual(['hl.dsp.window.close({ window = "address:0xc" })']);
});

test("closing reports that the trial has no Tir window", async () => {
  const { dispatched } = hyprctlAnswering({
    windows: [
      { address: "0xa", title: "Tir", pid: WRITERS_PID },
      { address: "0xb", title: "Save", pid: TRIAL_PID },
    ],
  });
  expect(await closeTirWindowOnHyprland([TRIAL_PID])).toBe(false);
  expect(dispatched()).toEqual([]);
});

test("a trial's main window is its only one titled Tir", async () => {
  const pid = await waitingProcess({ TIR_CONFIG_DIR: TRIAL });
  const main = { address: "0xc", title: "Tir", pid };
  const dialog = { address: "0xb", title: "Save", pid };
  hyprctlAnswering({ windows: [{ address: "0xa", title: "Tir", pid: WRITERS_PID }, dialog, main] });
  expect(await mainWindowIfOnHyprland(TRIAL)).toEqual(main);
});

test("with two windows titled Tir a trial's main window is unknown", async () => {
  const pid = await waitingProcess({ TIR_CONFIG_DIR: TRIAL });
  hyprctlAnswering({
    windows: [
      { address: "0xb", title: "Tir", pid },
      { address: "0xc", title: "Tir", pid },
    ],
  });
  expect(await mainWindowIfOnHyprland(TRIAL)).toBeUndefined();
});
