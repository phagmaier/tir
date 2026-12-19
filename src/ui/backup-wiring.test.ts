// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { type BackupStatus, NOT_CONNECTED } from "./backup.ts";
import { BackupWiring, type BackupWiringSide } from "./backup-wiring.ts";
import { listedProject } from "./fixtures/projects.ts";
import { flush, painted } from "./fixtures/waits.ts";
import type { Place, SaveStatus } from "./saving.ts";

const { invoke, listen } = vi.hoisted(() => ({ invoke: vi.fn(), listen: vi.fn() }));
vi.mock("@tauri-apps/api/core", () => ({ invoke }));
vi.mock("@tauri-apps/api/event", () => ({ listen }));

afterEach(() => {
  vi.restoreAllMocks();
  invoke.mockReset();
  listen.mockReset();
  document.body.replaceChildren();
});

const REMOTE = "git@github.com:you/screenplays.git";
const BACKED_UP_AT = Date.now();
const backedUp = (version: number): BackupStatus => ({
  ...NOT_CONNECTED,
  state: "backedUp",
  remote: REMOTE,
  backedUp: BACKED_UP_AT,
  private: true,
  version,
});
const paused = (version: number): BackupStatus => ({
  ...backedUp(version),
  state: "paused",
  refused: "GitHub holds a file that is not Tir's.",
});

const salt: Place = {
  project: listedProject("Salt Line"),
  file: "First Draft.tir",
};

function wired(rust: Record<string, (args: unknown) => unknown> = {}) {
  const heard: string[] = [];
  const onScreen: BackupStatus[] = [];
  const savedOnScreen: SaveStatus[] = [];
  const state = { closing: false, screenShown: false, saved: true };
  const saver = {
    where: salt as Place | null,
    failure: "The disk is full." as string | null,
    settle: async () => state.saved,
    settleReportingFailure: async () => state.saved,
  };
  invoke.mockImplementation(async (command: string, args: unknown) => {
    heard.push(`rust: ${command}`);
    const answers: Record<string, (args: unknown) => unknown> = {
      library_place: () => "~/Screenplays",
      ...rust,
    };
    const answer = answers[command];
    if (!answer) throw new Error(`Nothing answers ${command}`);
    return answer(args);
  });
  const statusBar = document.createElement("footer");
  const statusWork = document.createElement("div");
  statusBar.append(statusWork);
  document.body.append(statusBar);
  const side: BackupWiringSide = {
    saver,
    toast: (text) => heard.push(`toast: ${text}`),
    tell: async (title, message) => {
      heard.push(`tell: ${title}: ${message}`);
    },
    projectShown: () => "Salt Line",
    openBackup: async () => false,
    moveLibrary: async () => false,
    focusWritingWindow: () => heard.push("focus"),
    closing: () => state.closing,
    screenShown: () => state.screenShown,
    savedOnScreen: (status) => savedOnScreen.push(status),
    backupOnScreen: (status) => onScreen.push(status),
    heard: (status) => heard.push(`sync heard ${status.version}`),
  };
  const backup = new BackupWiring(statusBar, statusWork, side);
  const indicator = statusWork.querySelector("button.status") as HTMLButtonElement;
  const savedState = () => indicator.dataset.saved;
  return { backup, heard, onScreen, savedOnScreen, state, saver, indicator, savedState };
}

describe("backup's status in the window", () => {
  it("shows on the indicator, the Projects screen and the panel, then reaches sync", async () => {
    const { backup, heard, onScreen, indicator } = wired();
    backup.heard(backedUp(1));
    await painted();
    expect(indicator.title).toContain("Backed up to GitHub");
    expect(onScreen).toEqual([backedUp(1)]);
    expect(backup.status).toEqual(backedUp(1));
    expect(heard).toContain("sync heard 1");
  });

  it("keeps a newer status over one that arrives after it", () => {
    const { backup, heard, onScreen } = wired();
    backup.heard(backedUp(2));
    backup.heard(backedUp(1));
    backup.heard(backedUp(2));
    expect(onScreen.map(({ version }) => version)).toEqual([2, 2]);
    expect(heard.filter((each) => each.startsWith("sync"))).toEqual([
      "sync heard 2",
      "sync heard 2",
    ]);
    expect(backup.status.version).toBe(2);
  });

  it("shows Tir bringing changes in as updating, without the refusal, then as it was", () => {
    const { backup, onScreen } = wired();
    backup.heard(paused(1));
    backup.showBringingIn(true);
    expect(onScreen.at(-1)).toEqual({ ...paused(1), state: "updating", refused: null });
    expect(backup.status).toEqual(paused(1));
    backup.showBringingIn(false);
    expect(onScreen.at(-1)).toEqual(paused(1));
  });

  it("hears backup's events and asks once for how it stands", async () => {
    const { backup, onScreen } = wired({ backup_status: () => backedUp(3) });
    const events = new Map<string, (message: { payload: unknown }) => void>();
    listen.mockImplementation(
      async (name: string, handler: (message: { payload: unknown }) => void) => {
        events.set(name, handler);
      },
    );
    await backup.listen();
    expect([...events.keys()]).toEqual(["tir://backup", "tir://library-move"]);
    await flush();
    expect(onScreen).toEqual([backedUp(3)]);
    events.get("tir://backup")?.({ payload: backedUp(4) });
    expect(backup.status.version).toBe(4);
    const waiting = vi.spyOn(backup.panel, "libraryMoveWaiting");
    events.get("tir://library-move")?.({ payload: null });
    expect(waiting).toHaveBeenCalledOnce();
  });

  it("asks again how backup stands, and carries on when it cannot tell", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    let answer: () => unknown = () => backedUp(5);
    const { backup } = wired({ backup_status: () => answer() });
    await backup.askAgain();
    expect(backup.status.version).toBe(5);
    answer = () => {
      throw new Error("Backup is not running.");
    };
    await backup.askAgain();
    expect(console.error).toHaveBeenCalledWith(new Error("Backup is not running."));
  });
});

describe("the save state in the window", () => {
  it("shows on the Projects screen only while it shows", () => {
    const { backup, savedOnScreen, state } = wired();
    backup.savedChanged({ state: "saving" });
    state.screenShown = true;
    backup.savedChanged({ state: "saved" });
    expect(savedOnScreen).toEqual([{ state: "saved" }]);
    expect(backup.lastSaved).toEqual({ state: "saved" });
  });

  it("draws a newly shown script's state at once, and a change after the next paint", async () => {
    const { backup, savedState } = wired();
    backup.savedShownAtOnce({ state: "saving" });
    expect(savedState()).toBe("saving");
    expect(backup.lastSaved).toEqual({ state: "saving" });
    backup.savedChanged({ state: "saved" });
    expect(savedState()).toBe("saving");
    await painted();
    expect(savedState()).toBe("saved");
  });
});

describe("the backup panel", () => {
  it("opens from the indicator, but not while Tir closes", () => {
    const { indicator, state } = wired();
    const panel = () => document.getElementById("backup") as HTMLElement;
    state.closing = true;
    indicator.click();
    expect(panel().hidden).toBe(true);
    state.closing = false;
    indicator.click();
    expect(panel().hidden).toBe(false);
  });

  it("shows the script's save state as it changes", () => {
    const { backup, indicator } = wired();
    backup.heard(backedUp(1));
    indicator.click();
    backup.savedChanged({ state: "failed", problem: "The disk is full." });
    expect(document.getElementById("backup")?.textContent).toContain("The disk is full.");
  });

  it("backs up once the script on screen is saved", async () => {
    const { backup, heard, indicator } = wired({ back_up_now: () => backedUp(7) });
    backup.heard(backedUp(6));
    indicator.click();
    const backUp = [...document.querySelectorAll<HTMLButtonElement>("#backup button")].find(
      (button) => button.textContent === "Back up now",
    );
    backUp?.click();
    await flush();
    expect(heard).toContain("rust: back_up_now");
    expect(heard).toContain("toast: Up to date on GitHub.");
  });

  it("resumes a paused backup by backing up once the script is saved", async () => {
    const { backup, heard, indicator } = wired({ back_up_now: () => backedUp(7) });
    backup.heard(paused(6));
    indicator.click();
    const resume = [...document.querySelectorAll<HTMLButtonElement>("#backup button")].find(
      (button) => button.textContent === "Resume backup",
    );
    resume?.click();
    await flush();
    expect(heard).toContain("rust: back_up_now");
    expect(heard).toContain("toast: Backup resumed. Up to date on GitHub.");
  });

  it("tells why the script could not be saved, and backs nothing up", async () => {
    const { backup, heard, indicator, state } = wired({ back_up_now: () => backedUp(7) });
    state.saved = false;
    backup.heard(paused(6));
    indicator.click();
    const resume = [...document.querySelectorAll<HTMLButtonElement>("#backup button")].find(
      (button) => button.textContent === "Resume backup",
    );
    resume?.click();
    await flush();
    expect(heard).toContain("tell: Tir could not save “Salt Line”: The disk is full.");
    expect(heard).not.toContain("rust: back_up_now");
  });
});

describe("the library's Show in folder", () => {
  it("asks Rust to show the library it holds, telling why only when the desktop could not", async () => {
    const refusal =
      "Tir could not open a file manager to show the library ~/Screenplays (Timeout was reached).";
    let answer: () => unknown = () => null;
    const { heard, indicator } = wired({ show_library: () => answer() });
    await flush();
    indicator.click();
    const show = () =>
      [...document.querySelectorAll<HTMLButtonElement>("#backup button")].find(
        (button) => button.textContent === "Show in folder",
      );
    show()?.click();
    await flush();
    answer = () => {
      throw { kind: "other", message: refusal };
    };
    show()?.click();
    await flush();
    expect(heard.filter((each) => !each.includes("library_place"))).toEqual([
      "rust: show_library",
      "rust: show_library",
      `tell: Show in folder: ${refusal}`,
    ]);
  });
});

describe("how much GitHub holds", () => {
  it("asks for another project at once, and answers unknown when it cannot tell", async () => {
    let answer: () => unknown = () => "all";
    const { backup, heard, state } = wired({ backup_of: () => answer() });
    state.saved = false;
    expect(await backup.backupOf("Tide Line")).toBe("all");
    expect(invoke).toHaveBeenLastCalledWith("backup_of", { folder: "Tide Line", draft: null });
    expect(await backup.backupOf("Tide Line", "Rewrite.tir")).toBe("all");
    expect(invoke).toHaveBeenLastCalledWith("backup_of", {
      folder: "Tide Line",
      draft: "Rewrite.tir",
    });
    answer = () => {
      throw new Error("Git is not installed.");
    };
    expect(await backup.backupOf("Tide Line")).toBe("unknown");
    expect(heard.filter((each) => each === "rust: backup_of")).toHaveLength(3);
  });

  it("answers for the project on screen only once its script is saved", async () => {
    const { backup, heard, state } = wired({ backup_of: () => "all" });
    state.saved = false;
    expect(await backup.backupOf("Salt Line")).toBe("unknown");
    expect(heard).not.toContain("rust: backup_of");
    state.saved = true;
    expect(await backup.backupOf("Salt Line", "First Draft.tir")).toBe("all");
  });

  it("answers unknown when the script on screen changed while Git looked", async () => {
    const looked = Promise.withResolvers<string>();
    const { backup } = wired({ backup_of: () => looked.promise });
    const coverage = backup.backupOf("Salt Line");
    await flush();
    backup.savedChanged({ state: "saving" });
    looked.resolve("all");
    expect(await coverage).toBe("unknown");
  });
});
