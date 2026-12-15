import { afterEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_SETTINGS, writeSettings } from "../core/settings.ts";
import { loadSettings, settingsSaver } from "./settings-file.ts";

const { invoke } = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock("@tauri-apps/api/core", () => ({ invoke }));

const NOT_SAVED =
  "Tir could not save its settings, so it may reopen with an older look, project or place in a draft.";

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

describe("loading the settings", () => {
  it("loads the settings last saved", async () => {
    const saved = { ...DEFAULT_SETTINGS, zoom: 1.25, project: "Salt Line" };
    invoke.mockResolvedValue(writeSettings(saved));
    expect(await loadSettings()).toEqual(saved);
    expect(invoke.mock.calls[0]?.[0]).toBe("read_settings");
  });

  it("loads the defaults when the settings file cannot be read", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    invoke.mockRejectedValue("Permission denied (os error 13)");
    expect(await loadSettings()).toEqual(DEFAULT_SETTINGS);
  });
});

describe("saving the settings", () => {
  it("writes one save at a time, the last settings last, and is written once all are", async () => {
    const writes: PromiseWithResolvers<void>[] = [];
    invoke.mockImplementation(() => {
      const write = Promise.withResolvers<void>();
      writes.push(write);
      return write.promise;
    });
    const saver = settingsSaver(() => {});
    let written = false;
    saver.save({ ...DEFAULT_SETTINGS, zoom: 1.1 });
    saver.save({ ...DEFAULT_SETTINGS, zoom: 1.25 });
    saver.save({ ...DEFAULT_SETTINGS, zoom: 1.5 });
    void saver.written().then(() => {
      written = true;
    });
    expect(writes).toHaveLength(1);
    writes[0]?.resolve();
    await vi.waitFor(() => expect(writes).toHaveLength(2));
    expect(written).toBe(false);
    writes[1]?.resolve();
    await vi.waitFor(() => expect(written).toBe(true));
    expect(invoke.mock.calls).toEqual([
      ["write_settings", { text: writeSettings({ ...DEFAULT_SETTINGS, zoom: 1.1 }) }],
      ["write_settings", { text: writeSettings({ ...DEFAULT_SETTINGS, zoom: 1.5 }) }],
    ]);
  });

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
