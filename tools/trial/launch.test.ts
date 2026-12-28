import { expect, test, vi } from "vitest";
import { hyprctlAnswering } from "../fixtures/hyprctl.ts";
import { waitingProcess } from "../fixtures/waiting-process.ts";
import { dumpingCore, trialProcesses } from "../processes.ts";
import { inAnEmptyKit } from "./fixtures/empty-kit.ts";

vi.mock("../processes.ts", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../processes.ts")>()),
  dumpingCore: vi.fn(() => false),
}));

const { close, TRIAL } = await inAnEmptyKit(async () => ({
  ...(await import("./launch.ts")),
  ...(await import("./trial.ts")),
}));

const tirRunning = () => waitingProcess({ TIR_CONFIG_DIR: TRIAL });

test("closing the trial's window waits for its processes to exit", async () => {
  const pid = await tirRunning();
  hyprctlAnswering({
    windows: [{ address: "0xc", title: "Tir", pid }],
    dispatching: `(sleep 0.3; kill ${pid}) > /dev/null 2>&1 & echo ok`,
  });
  expect(await close()).toBe(`Tir in ${TRIAL} closed.`);
  expect(trialProcesses(TRIAL)).toEqual([]);
});

test("closing fails, naming the core dump, when a trial process crashes as it exits", async () => {
  const pid = await tirRunning();
  hyprctlAnswering({
    windows: [{ address: "0xc", title: "Tir", pid }],
    dispatching: `(sleep 0.3; kill ${pid}) > /dev/null 2>&1 & echo ok`,
  });
  vi.mocked(dumpingCore).mockImplementationOnce((dumping) => dumping === pid);
  await expect(close()).rejects.toThrow(`crashed as it did: see \`coredumpctl info ${pid}\`.`);
  expect(trialProcesses(TRIAL)).toEqual([]);
});

test("a trial with no window to close is stopped, and closing fails", async () => {
  await tirRunning();
  hyprctlAnswering({ windows: [] });
  await expect(close()).rejects.toThrow("had no window to close on Hyprland");
  expect(trialProcesses(TRIAL)).toEqual([]);
});

test("a trial that cannot be asked to close is stopped, and the failure says why", async () => {
  const pid = await tirRunning();
  hyprctlAnswering({
    windows: [{ address: "0xc", title: "Tir", pid }],
    dispatching: "echo 'warning: no such window'",
  });
  await expect(close()).rejects.toMatchObject({
    message: expect.stringContaining("could not be asked to close on Hyprland"),
    cause: expect.objectContaining({ message: expect.stringContaining("no such window") }),
  });
  expect(trialProcesses(TRIAL)).toEqual([]);
});

test("with nothing running there is nothing to close", async () => {
  expect(await close()).toBe(`Nothing runs in ${TRIAL}.`);
});
