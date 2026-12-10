import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { DRAFT_VERSION } from "../core/draft-file.ts";
import { PROJECT_VERSION, writeProject } from "../core/project-file.ts";
import {
  type BackupStatus,
  type BroughtIn,
  type Change,
  NOT_CONNECTED,
  UPDATED,
} from "./backup.ts";
import type { Combined, Described, Plan, PlannedFate } from "./combining.ts";
import { FRESH_MS, fateOf, mayReplace, type OnScreen, Sync } from "./sync.ts";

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

  it("follows a verified move and reloads it at its new path when its text changed", () => {
    const to = "Salt Line/drafts/Rewrite.tir";
    const renamed = [
      change(FIRST, "a", null),
      change(to, null, "a"),
      change("Salt Line/project.json", "p", "q"),
    ];
    expect(
      fateOf(renamed, "Salt Line", "First Draft.tir", [{ from: FIRST, to, changed: false }]),
    ).toEqual({
      kind: "moved",
      folder: "Salt Line",
      file: "Rewrite.tir",
    });
    expect(
      fateOf([change(FIRST, "a", null), change(to, null, "b")], "Salt Line", "First Draft.tir", [
        { from: FIRST, to, changed: true },
      ]),
    ).toEqual({ kind: "changed", at: { folder: "Salt Line", file: "Rewrite.tir" } });
  });

  it("is deleted when it went, with its project when the project file went too", () => {
    expect(fateOf([change(FIRST, "a", null)], "Salt Line", "First Draft.tir")).toEqual({
      kind: "deleted",
      project: false,
    });
    // A byte-identical blank draft is not evidence that the deleted one moved.
    const gone = [
      change(FIRST, "a", null),
      change("Salt Line/project.json", "p", null),
      change("Tide Line/drafts/First Draft.tir", null, "a"),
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
  brought: BroughtIn = { result: "updated", changes: [change(FIRST, "a", "b")], moves: [] };
  time = 0;
  /** Each bring-in's draft to keep, and whether it may go. */
  readonly kept: [string | null, boolean][] = [];
  /** What happened, in order. */
  readonly log: string[] = [];
  readonly arrived: (PlannedFate | null)[] = [];
  /** What describing the divergence answers, in turn; the last again once they run out. */
  described: Described[] = [{ result: "upToDate" }];
  combined: Combined[] = [{ result: "combined", changes: [change(FIRST, "a", "t")] }];
  readonly plans: Plan[] = [];
  readonly told: string[] = [];
  readonly toasts: string[] = [];
  banner: string | null = null;
  settled = 0;
  /** Events while an IPC reply waits. */
  saving: () => void | Promise<void> = () => {};
  holdingSaves: () => void | Promise<void> = () => {};
  describing: () => void | Promise<void> = () => {};
  arriving: () => void | Promise<void> = () => {};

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
        await this.saving();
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
      describe: async () => {
        this.log.push("describe");
        await this.describing();
        return (
          this.described.length > 1 ? this.described.shift() : this.described[0]
        ) as Described;
      },
      combine: async (plan) => {
        this.log.push("combine");
        this.plans.push(plan);
        const combined = (
          this.combined.length > 1 ? this.combined.shift() : this.combined[0]
        ) as Combined;
        if (combined.result === "combined") {
          this.status = { ...this.status, state: "backedUp", version: this.status.version + 1 };
        }
        return combined;
      },
      holdSaves: async () => {
        this.log.push("saves held");
        await this.holdingSaves();
        return () => this.log.push("saves go on");
      },
      today: () => new Date(2026, 10, 29, 12),
      tell: async (title) => {
        this.log.push("tell");
        this.told.push(title);
      },
      syncing: (on) => this.log.push(on ? "syncing" : "done"),
      hold: (on) => this.log.push(on ? "hold" : "release"),
      arrived: async (_, fate) => {
        this.log.push("arrived");
        this.arrived.push(fate);
        await this.arriving();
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
      moves: [],
    };
    await window.publish(behind(["Tide Line/drafts/First Draft.tir"]));
    expect(window.settled).toBe(1);
    expect(window.kept).toEqual([[FIRST, false]]);
    expect(window.log).toEqual([
      "syncing",
      "saves held",
      "bring in",
      "arrived",
      "saves go on",
      "done",
    ]);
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
    expect(window.log).toEqual([
      "syncing",
      "saves held",
      "hold",
      "bring in",
      "arrived",
      "release",
      "saves go on",
      "done",
    ]);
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

  it("retries a pending change when Projects covers the draft or a dialog closes", async () => {
    const window = new Window();
    await window.publish(behind());
    expect(window.banner).not.toBeNull();
    window.busy = true;
    window.screen = { ...(window.screen as OnScreen), inView: false };
    await window.sync.changed();
    expect(window.kept).toEqual([]);

    window.busy = false;
    await window.sync.changed();
    expect(window.kept).toEqual([[null, true]]);
    expect(window.arrived).toEqual([{ kind: "changed" }]);
    expect(window.banner).toBeNull();
  });

  it("keeps a draft revealed while saves are being held", async () => {
    const window = new Window();
    window.screen = { ...(window.screen as OnScreen), inView: false };
    const holding = Promise.withResolvers<void>();
    const reply = Promise.withResolvers<void>();
    window.holdingSaves = () => {
      holding.resolve();
      return reply.promise;
    };
    const updating = window.publish(behind());
    await holding.promise;
    window.screen = { ...(window.screen as OnScreen), inView: true };
    void window.sync.changed();
    reply.resolve();
    await updating;

    expect(window.kept).toEqual([]);
    expect(window.banner).not.toBeNull();
    expect(window.log).toEqual(["syncing", "saves held", "saves go on", "done"]);
  });

  it.each(["blurred", "expired"] as const)(
    "does not replace a draft when a %s focus token was valid before saving",
    async (invalidated) => {
      const window = new Window();
      const saving = Promise.withResolvers<void>();
      const reply = Promise.withResolvers<void>();
      window.saving = () => {
        saving.resolve();
        return reply.promise;
      };
      window.sync.focused();
      await saving.promise;
      if (invalidated === "blurred") {
        window.focused = false;
        window.sync.blurred();
      } else {
        window.time += FRESH_MS + 1;
      }
      const done = window.sync.changed();
      reply.resolve();
      await done;

      expect(window.kept).toEqual([]);
      expect(window.arrived).toEqual([]);
    },
  );

  it("closes a draft deleted elsewhere at once, unless it has unsaved edits", async () => {
    const window = new Window();
    window.brought = { result: "updated", changes: [change(FIRST, "a", null)], moves: [] };
    await window.publish({ ...behind(), deleted: [FIRST] });
    // Kept as it is if GitHub changed it after all, let go if it deleted it.
    expect(window.kept).toEqual([[FIRST, true]]);
    expect(window.toasts).toEqual(["“First Draft” was deleted on your other computer."]);
    const project = new Window();
    project.brought = {
      result: "updated",
      changes: [change(FIRST, "a", null), change("Salt Line/project.json", "p", null)],
      moves: [],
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

  it("loads a draft the Rust side held despite backup's stale list", async () => {
    const window = new Window();
    window.brought = { result: "held" };
    await window.publish(behind([]));
    expect(window.kept).toEqual([[FIRST, false]]);
    expect(window.banner).not.toBeNull();

    window.brought = { result: "updated", changes: [change(FIRST, "a", "b")], moves: [] };
    await window.sync.load();
    expect(window.kept).toEqual([
      [FIRST, false],
      [null, true],
    ]);
    expect(window.arrived).toEqual([{ kind: "changed" }]);
    expect(window.banner).toBeNull();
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

const SALT = writeProject({
  name: "Salt Line",
  drafts: [{ name: "First Draft", file: "First Draft.tir" }],
  activeDraft: "First Draft.tir",
});

/** Both machines changed the library: First Draft is `ours` on this machine, `theirs` on GitHub. */
function bothChanged(
  ours: string,
  theirs: string,
  changes?: Extract<Described, { result: "diverged" }>["divergence"]["changes"],
): Described {
  return {
    result: "diverged",
    ours: "o1",
    theirs: "t1",
    host: "nix-desktop",
    divergence: {
      changes: changes ?? [
        { path: FIRST, base: "a", ours, theirs },
        { path: "dictionary.txt", base: "d", ours: "d", theirs: "e" },
      ],
      texts: { "Salt Line/project.json": { base: SALT, ours: SALT, theirs: SALT } },
      files: { "Salt Line": ["First Draft.fountain", "First Draft.tir"] },
      names: ["Salt Line", "dictionary.txt"],
    },
  };
}

describe("combining both machines' changes", () => {
  const diverged = (): BackupStatus => ({ ...behind(), state: "diverged" });

  it("keeps the draft on screen as this machine's copy, at any moment, holding saves meanwhile", async () => {
    const window = new Window();
    window.described = [bothChanged("o", "t")];
    await window.publish(diverged());
    // Told once saves go on and the indicator is done.
    expect(window.log).toEqual([
      "syncing",
      "saves held",
      "describe",
      "combine",
      "arrived",
      "saves go on",
      "done",
      "tell",
    ]);
    expect(window.arrived).toEqual([
      { kind: "copied", folder: "Salt Line", file: "First Draft (from nix-desktop, Nov 29).tir" },
    ]);
    expect(window.told).toEqual(["Both versions kept"]);
    expect(window.plans[0]).toMatchObject({ ours: "o1", theirs: "t1" });
  });

  it("swaps the draft on screen for GitHub's only at a moment nobody is in it", async () => {
    const window = new Window();
    window.described = [bothChanged("a", "t")];
    await window.publish(diverged());
    expect(window.log).not.toContain("combine");
    expect(window.banner).not.toBeNull();
    window.sync.focused();
    await window.sync.changed();
    expect(window.log).toContain("combine");
    expect(window.log.indexOf("hold")).toBeLessThan(window.log.indexOf("combine"));
    expect(window.log.indexOf("release")).toBeGreaterThan(window.log.indexOf("arrived"));
    expect(window.arrived).toEqual([{ kind: "changed" }]);
    expect(window.banner).toBeNull();
  });

  it("opens GitHub's version on Load, this machine's being kept as the copy", async () => {
    const window = new Window();
    window.status = diverged();
    window.described = [bothChanged("o", "t")];
    await window.sync.load();
    expect(window.arrived).toEqual([{ kind: "changed" }]);
    expect(window.log).toContain("hold");
    expect(window.told).toEqual(["Both versions kept"]);
  });

  it("releases the editor and saver before reporting a failed read after combination", async () => {
    const window = new Window();
    window.status = diverged();
    window.described = [bothChanged("a", "t")];
    const arrived = Promise.withResolvers<void>();
    const reply = Promise.withResolvers<void>();
    window.arriving = () => {
      arrived.resolve();
      return reply.promise;
    };
    const updating = window.sync.load();
    await arrived.promise;
    expect(window.log.indexOf("hold")).toBeLessThan(window.log.indexOf("combine"));
    expect(window.log).not.toContain("release");

    reply.reject(new Error("The new draft could not be read."));
    await updating;
    expect(window.log.slice(-5)).toEqual(["arrived", "release", "saves go on", "done", "tell"]);
    expect(window.told).toEqual(["Tir brought in changes, but could not update the window"]);
  });

  it("rechecks a revealed draft before applying a described combination", async () => {
    const window = new Window();
    window.screen = { ...(window.screen as OnScreen), inView: false };
    window.described = [bothChanged("a", "t")];
    const describing = Promise.withResolvers<void>();
    const reply = Promise.withResolvers<void>();
    window.describing = () => {
      describing.resolve();
      return reply.promise;
    };
    const updating = window.publish(diverged());
    await describing.promise;
    window.screen = { ...(window.screen as OnScreen), inView: true };
    reply.resolve();
    await updating;

    expect(window.plans).toEqual([]);
    expect(window.arrived).toEqual([]);
    expect(window.banner).not.toBeNull();
  });

  it("keeps Load available when a combination fails and can be tried again", async () => {
    const window = new Window();
    window.described = [bothChanged("a", "t")];
    await window.publish(diverged());
    const message = window.banner;
    expect(message).not.toBeNull();
    window.combined.unshift({ result: "failed", reason: "The draft is temporarily unavailable." });
    await window.sync.load();
    expect(window.banner).toBe(message);
    expect(window.toasts).toEqual(["The draft is temporarily unavailable."]);
    expect(window.arrived).toEqual([]);

    await window.sync.load();
    expect(window.banner).toBeNull();
    expect(window.arrived).toEqual([{ kind: "changed" }]);
  });

  it("describes again when the library moved on, and combines once the plan is current", async () => {
    const window = new Window();
    window.described = [bothChanged("o", "t"), bothChanged("o2", "t")];
    window.combined = [
      { result: "stale" },
      { result: "combined", changes: [change(FIRST, "o2", "t")] },
    ];
    await window.publish(diverged());
    expect(window.log.filter((step) => step === "describe")).toHaveLength(2);
    expect(window.plans).toHaveLength(2);
    expect(window.arrived).toHaveLength(1);
  });

  it("combines in the same run when bringing in finds this machine has commits of its own", async () => {
    const window = new Window();
    window.status = behind([]);
    window.brought = { result: "diverged" };
    window.described = [bothChanged("o", "t")];
    await window.sync.changed();
    expect(window.log).toEqual([
      "syncing",
      "saves held",
      "bring in",
      "describe",
      "combine",
      "arrived",
      "saves go on",
      "done",
      "tell",
    ]);
  });

  it("keeps the draft on screen when the writer types while Tir describes the library", async () => {
    const window = new Window();
    window.status = diverged();
    window.described = [bothChanged("a", "t")];
    // The writer types as the Rust side answers.
    window.describing = () => {
      window.edits++;
    };
    window.sync.focused();
    await window.sync.changed();
    expect(window.log).toContain("describe");
    expect(window.log).not.toContain("combine");
    expect(window.arrived).toEqual([]);
    expect(window.banner).not.toBeNull();
  });

  it("keeps a draft GitHub replaced when the writer types while Tir saves it first", async () => {
    const window = new Window();
    window.saving = () => {
      window.edits++;
    };
    window.sync.focused();
    await window.sync.changed();
    expect(window.settled).toBeGreaterThan(0);
    expect(window.kept).toEqual([]);
    expect(window.banner).not.toBeNull();
  });

  it("finishes a combination that stopped part way as it was planned", async () => {
    const window = new Window();
    const plan: Plan = {
      ours: "o1",
      theirs: "t1",
      writes: [],
      notes: { clashes: [], renames: [] },
    };
    window.described = [{ result: "unfinished", plan }];
    await window.publish(diverged());
    expect(window.plans).toEqual([plan]);
  });

  it("hands Tir's reason not to combine to the Rust side, which pauses for it", async () => {
    const window = new Window();
    window.described = [
      bothChanged("o", "t", [{ path: ".gitignore", base: "a", ours: "o", theirs: "t" }]),
    ];
    window.combined = [{ result: "refused", reason: "Both computers changed “.gitignore”." }];
    await window.publish(diverged());
    expect(window.plans[0]?.refused).toContain("Both computers changed “.gitignore”");
    expect(window.plans[0]?.writes).toEqual([]);
    expect(window.banner).toBeNull();
  });
});

describe("the Rust side's format check", () => {
  it("reads the same newest versions as the readers", () => {
    const rust = readFileSync(
      new URL("../../src-tauri/src/sync/format.rs", import.meta.url),
      "utf8",
    );
    const declared = (name: string) =>
      Number(
        rust.match(new RegExp(`^(?:pub(?:\\(\\w+\\))? )?const ${name}: u64 = (\\d+);$`, "m"))?.[1],
      );
    expect(declared("DRAFT_VERSION")).toBe(DRAFT_VERSION);
    expect(declared("PROJECT_VERSION")).toBe(PROJECT_VERSION);
  });
});
