import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { DRAFT_VERSION } from "../core/draft-file.ts";
import { PROJECT_VERSION } from "../core/project-file.ts";
import {
  type BackupStatus,
  BOTH_CHANGED,
  type BroughtIn,
  type Change,
  NOT_CONNECTED,
  UPDATED,
} from "./backup.ts";
import { type Fate, FRESH_MS, fateOf, mayReplace, type OnScreen, Sync } from "./sync.ts";

const FIRST = "Salt Line/drafts/First Draft.tir";
const change = (path: string, before: string | null, after: string | null): Change => ({
  path,
  before,
  after,
});

describe("when the draft on screen may be replaced", () => {
  it("is at launch or on the window's return without unsaved edits, or on Load", () => {
    expect(mayReplace("launch", false)).toBe(true);
    expect(mayReplace("focus", false)).toBe(true);
    expect(mayReplace("focus", true)).toBe(false);
    expect(mayReplace("load", true)).toBe(true);
    // A change arriving while the writer is in the window waits for them.
    expect(mayReplace("arrival", false)).toBe(false);
  });
});

describe("what became of the draft on screen", () => {
  it("is the same while its file is untouched, and changed when its text is", () => {
    expect(
      fateOf([change("Salt Line/project.json", "a", "b")], "Salt Line", "First Draft.tir"),
    ).toEqual({ kind: "same" });
    expect(fateOf([change(FIRST, "a", "b")], "Salt Line", "First Draft.tir")).toEqual({
      kind: "changed",
    });
  });

  it("follows its bytes when a rename on the other computer moved them", () => {
    const renamed = [
      change(FIRST, "a", null),
      change("Salt Line/drafts/Rewrite.tir", null, "a"),
      change("Salt Line/project.json", "p", "q"),
    ];
    expect(fateOf(renamed, "Salt Line", "First Draft.tir")).toEqual({
      kind: "moved",
      folder: "Salt Line",
      file: "Rewrite.tir",
    });
    const projectRenamed = [
      change(FIRST, "a", null),
      change("Salt Line/project.json", "p", null),
      change("Tide Line/drafts/First Draft.tir", null, "a"),
      change("Tide Line/project.json", null, "q"),
    ];
    expect(fateOf(projectRenamed, "Salt Line", "First Draft.tir")).toEqual({
      kind: "moved",
      folder: "Tide Line",
      file: "First Draft.tir",
    });
  });

  it("is deleted when it went, with its project when the project file went too", () => {
    expect(fateOf([change(FIRST, "a", null)], "Salt Line", "First Draft.tir")).toEqual({
      kind: "deleted",
      project: false,
    });
    // Other bytes arriving are another draft, not this one moved.
    const gone = [
      change(FIRST, "a", null),
      change("Salt Line/project.json", "p", null),
      change("Tide Line/drafts/First Draft.tir", null, "b"),
    ];
    expect(fateOf(gone, "Salt Line", "First Draft.tir")).toEqual({
      kind: "deleted",
      project: true,
    });
  });
});

const behind = (incoming: readonly string[] = [FIRST]): BackupStatus => ({
  ...NOT_CONNECTED,
  state: "behind",
  remote: "git@github.com:you/screenplays.git",
  incoming,
});

/** A window for sync to work in, recording what it was asked to do. */
class Window {
  status: BackupStatus = behind();
  screen: OnScreen | null = {
    folder: "Salt Line",
    file: "First Draft.tir",
    name: "First Draft",
    project: "Salt Line",
    inView: true,
  };
  unsaved = false;
  edits = 0;
  busy = false;
  focused = true;
  saves = true;
  brought: BroughtIn = { result: "updated", changes: [change(FIRST, "a", "b")] };
  time = 0;
  /** Each bring-in's draft to keep, and whether it may go. */
  readonly kept: [string | null, boolean][] = [];
  /** What happened, in order. */
  readonly log: string[] = [];
  readonly arrived: (Fate | null)[] = [];
  readonly toasts: string[] = [];
  banner: string | null = null;
  settled = 0;

  readonly sync = new Sync(
    {
      status: () => this.status,
      onScreen: () => this.screen,
      unsaved: () => this.unsaved,
      edits: () => this.edits,
      busy: () => this.busy,
      focused: () => this.focused,
      settle: async () => {
        this.settled++;
        return this.saves;
      },
      bringIn: async (keep, mayDelete) => {
        this.kept.push([keep, mayDelete]);
        this.log.push("bring in");
        // As the Rust side does: once in, GitHub is no longer ahead.
        if (this.brought.result === "updated") {
          this.status = {
            ...this.status,
            state: "backedUp",
            incoming: [],
            deleted: [],
            version: this.status.version + 1,
          };
        }
        // As the page does, how backup stands now, newer or not.
        void this.sync.heard(this.status);
        return this.brought;
      },
      exclusive: (task) => task(),
      syncing: (on) => this.log.push(on ? "syncing" : "done"),
      hold: (on) => this.log.push(on ? "hold" : "release"),
      arrived: async (_, fate) => {
        this.log.push("arrived");
        this.arrived.push(fate);
      },
      banner: (text) => {
        this.banner = text;
      },
      toast: (text) => this.toasts.push(text),
    },
    () => this.time,
  );

  /** Backup publishes a newer status. */
  publish(status: BackupStatus): Promise<void> {
    this.status = { ...status, version: this.status.version + 1 };
    return this.sync.heard(this.status);
  }
}

describe("bringing in the other computer's changes", () => {
  it("brings in what spares the draft on screen at once, keeping that draft as it is", async () => {
    const window = new Window();
    window.brought = {
      result: "updated",
      changes: [change("Tide Line/drafts/First Draft.tir", "a", "b")],
    };
    await window.publish(behind(["Tide Line/drafts/First Draft.tir"]));
    expect(window.settled).toBe(1);
    expect(window.kept).toEqual([[FIRST, false]]);
    expect(window.log).toEqual(["syncing", "bring in", "arrived", "done"]);
    expect(window.arrived).toEqual([{ kind: "same" }]);
    expect(window.banner).toBeNull();
    expect(window.toasts).toEqual([UPDATED]);
  });

  it("shows the banner, bringing nothing in, when the draft on screen changed while the writer is in it", async () => {
    const window = new Window();
    await window.publish(behind());
    expect(window.banner).toBe(
      "“First Draft” was changed on your other computer. Load it to continue from there.",
    );
    expect(window.kept).toEqual([]);
    expect(window.settled).toBe(0);
  });

  it("waits for the writer's return when the window is elsewhere, then replaces the draft, held until it is in", async () => {
    const window = new Window();
    window.focused = false;
    await window.publish(behind());
    expect(window.banner).toBeNull();
    expect(window.kept).toEqual([]);
    window.focused = true;
    window.sync.focused();
    await window.sync.changed();
    expect(window.kept).toEqual([[null, true]]);
    // No edits from before the draft is replaced until it has been.
    expect(window.log).toEqual(["syncing", "hold", "bring in", "arrived", "release", "done"]);
    expect(window.arrived).toEqual([{ kind: "changed" }]);
    expect(window.toasts).toEqual([UPDATED]);
  });

  it("keeps the draft on the window's return while it has unsaved edits", async () => {
    const window = new Window();
    window.unsaved = true;
    window.sync.focused();
    await window.publish(behind());
    expect(window.kept).toEqual([]);
    expect(window.banner).not.toBeNull();
  });

  it("counts GitHub's answer soon after launch or the window's return as that moment, until the writer types", async () => {
    for (const moment of ["launch", "focus"] as const) {
      const window = new Window();
      window.status = NOT_CONNECTED;
      if (moment === "launch") window.sync.launched();
      else window.sync.focused();
      window.time = FRESH_MS - 1;
      await window.publish(behind());
      expect(window.kept).toEqual([[null, true]]);
    }
    const typed = new Window();
    typed.status = NOT_CONNECTED;
    typed.sync.focused();
    typed.edits = 1;
    await typed.publish(behind());
    expect(typed.kept).toEqual([]);
    expect(typed.banner).not.toBeNull();
    const late = new Window();
    late.status = NOT_CONNECTED;
    late.sync.launched();
    late.time = FRESH_MS + 1;
    await late.publish(behind());
    expect(late.kept).toEqual([]);
  });

  it("brings the change in on Load, even over unsaved edits, which are saved first", async () => {
    const window = new Window();
    window.unsaved = true;
    await window.publish(behind());
    expect(window.kept).toEqual([]);
    await window.sync.load();
    expect(window.settled).toBe(1);
    expect(window.kept).toEqual([[null, true]]);
    expect(window.banner).toBeNull();
  });

  it("replaces a draft the Projects screen covers, holding it in case the writer goes back to it", async () => {
    const window = new Window();
    window.screen = { ...(window.screen as OnScreen), inView: false };
    await window.publish(behind());
    expect(window.kept).toEqual([[null, true]]);
    expect(window.log).toContain("hold");
  });

  it("closes a draft deleted elsewhere at once, unless it has unsaved edits", async () => {
    const window = new Window();
    window.brought = { result: "updated", changes: [change(FIRST, "a", null)] };
    await window.publish({ ...behind(), deleted: [FIRST] });
    // Kept as it is if GitHub changed it after all, let go if it deleted it.
    expect(window.kept).toEqual([[FIRST, true]]);
    expect(window.toasts).toEqual(["“First Draft” was deleted on your other computer."]);
    const project = new Window();
    project.brought = {
      result: "updated",
      changes: [change(FIRST, "a", null), change("Salt Line/project.json", "p", null)],
    };
    await project.publish({ ...behind(), deleted: [FIRST] });
    expect(project.toasts).toEqual(["“Salt Line” was deleted on your other computer."]);
    const edited = new Window();
    edited.unsaved = true;
    await edited.publish({ ...behind(), deleted: [FIRST] });
    expect(edited.kept).toEqual([]);
    expect(edited.banner).not.toBeNull();
  });

  it("brings nothing in again for how backup stands after it, when nothing came in", async () => {
    for (const brought of [
      { result: "held" },
      { result: "failed", reason: "“Rewrite.tir” is already in the library." },
      { result: "diverged" },
    ] satisfies BroughtIn[]) {
      const window = new Window();
      window.brought = brought;
      await window.publish(behind([]));
      await window.sync.changed();
      // Once for the status, once for the change asked for after.
      expect(window.kept.length).toBeLessThanOrEqual(2);
    }
  });

  it("shows the banner when the Rust side keeps the draft after all, and says why Load could not", async () => {
    const window = new Window();
    window.brought = { result: "held" };
    await window.publish(behind([]));
    expect(window.banner).not.toBeNull();
    window.brought = { result: "diverged" };
    await window.sync.load();
    expect(window.banner).toBeNull();
    expect(window.toasts).toEqual([BOTH_CHANGED]);
  });

  it("does nothing while GitHub is not ahead, the window is busy, or the script cannot be saved", async () => {
    const window = new Window();
    window.banner = "left over";
    await window.publish({ ...behind(), state: "backedUp" });
    expect(window.banner).toBeNull();
    window.busy = true;
    await window.publish(behind([]));
    window.busy = false;
    window.saves = false;
    await window.sync.changed();
    expect(window.kept).toEqual([]);
    expect(window.log).toEqual(["syncing", "done"]);
  });
});

describe("the Rust side's format check", () => {
  it("reads the same newest versions as the readers", () => {
    const rust = readFileSync(new URL("../../src-tauri/src/sync.rs", import.meta.url), "utf8");
    expect(rust).toContain(`pub const DRAFT_VERSION: u64 = ${DRAFT_VERSION};`);
    expect(rust).toContain(`pub const PROJECT_VERSION: u64 = ${PROJECT_VERSION};`);
  });
});
