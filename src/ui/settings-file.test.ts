import { afterEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_SETTINGS } from "../core/settings.ts";
import { settingsSaver } from "./settings-file.ts";

const { invoke } = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock("@tauri-apps/api/core", () => ({ invoke }));

const NOT_SAVED =
  "Tir could not save its settings, so it may reopen with an older look or project.";

afterEach(() => {
  vi.restoreAllMocks();
  invoke.mockReset();
});

function settingsFolder() {
  vi.spyOn(console, "error").mockImplementation(() => {});
  let full = false;
  invoke.mockImplementation(() =>
    full ? Promise.reject("No space left on device (os error 28)") : Promise.resolve(),
  );
  const told: string[] = [];
  const saver = settingsSaver((text) => told.push(text));
  return {
    saver,
    told,
    fill: () => {
      full = true;
    },
    free: () => {
      full = false;
    },
  };
}

describe("saving the settings", () => {
  it("tells the writer once while writes go on failing", async () => {
    const { saver, told, fill } = settingsFolder();
    fill();
    saver.save({ ...DEFAULT_SETTINGS, zoom: 1.1 });
    saver.save({ ...DEFAULT_SETTINGS, zoom: 1.25 });
    await saver.written();
    saver.save({ ...DEFAULT_SETTINGS, zoom: 1.25, theme: "light" });
    await saver.written();
    expect(told).toEqual([NOT_SAVED]);
  });

  it("tells the writer again when a write fails after one was saved", async () => {
    const { saver, told, fill, free } = settingsFolder();
    fill();
    saver.save({ ...DEFAULT_SETTINGS, zoom: 1.1 });
    await saver.written();
    free();
    saver.save({ ...DEFAULT_SETTINGS, zoom: 1.25 });
    await saver.written();
    expect(told).toEqual([NOT_SAVED]);
    fill();
    saver.save({ ...DEFAULT_SETTINGS, zoom: 1.5 });
    await saver.written();
    expect(told).toEqual([NOT_SAVED, NOT_SAVED]);
  });
});
