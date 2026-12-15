import { readSettings, type Settings, writeSettings } from "../core/settings.ts";
import { call } from "./ipc.ts";
import type { Toast } from "./toast.ts";

export async function loadSettings(): Promise<Settings> {
  try {
    return readSettings(await call("read_settings"));
  } catch (error) {
    console.error("Tir could not read its settings file:", error);
    return readSettings(null);
  }
}

export interface SettingsSaver {
  save(settings: Settings): void;
  written(): Promise<void>;
}

const NOT_SAVED =
  "Tir could not save its settings, so it may reopen with an older look, project or place in a draft.";

export function settingsSaver(toast: Toast): SettingsSaver {
  let next: string | null = null;
  let writing: Promise<void> | null = null;
  let toldOfFailure = false;
  const flush = async () => {
    while (next !== null) {
      const text = next;
      next = null;
      try {
        await call("write_settings", { text });
        toldOfFailure = false;
      } catch (error) {
        console.error("Tir could not save its settings file:", error);
        if (!toldOfFailure) toast(NOT_SAVED);
        toldOfFailure = true;
      }
    }
    writing = null;
  };
  return {
    save(settings) {
      next = writeSettings(settings);
      writing ??= flush();
    },
    written: () => writing ?? Promise.resolve(),
  };
}
