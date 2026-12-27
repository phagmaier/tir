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
import type { Combined, Described, Plan } from "./combining.ts";
import { type Fate, fateOf } from "./fate.ts";
import { FRESH_MS, type Keep, type OnScreen, Sync } from "./sync.ts";

const FIRST = "Salt Line/drafts/First Draft.tir";
const KEEP_NOTHING: Keep = { kind: "nothing" };
const KEEP_FIRST: Keep = { kind: "draft", path: FIRST };
const KEEP_FIRST_UNLESS_DELETED: Keep = { kind: "draftUnlessDeleted", path: FIRST };
const change = (path: string, before: string | null, after: string | null): Change => ({
  path,
  before,
  after,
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

  it("is deleted when it went", () => {
    expect(fateOf([change(FIRST, "a", null)], "Salt Line", "First Draft.tir")).toEqual({
      kind: "deleted",
      project: false,
    });
  });

  it("is deleted with its project, not moved, when a draft with the same bytes appears elsewhere", () => {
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

  it("keeps its project when only its project file changed", () => {
    const rewritten = [change(FIRST, "a", null), change("Salt Line/project.json", "p", "q")];
    expect(fateOf(rewritten, "Salt Line", "First Draft.tir")).toEqual({
      kind: "deleted",
      project: false,
    });
  });
});

const behind = (incoming: readonly string[] = [FIRST]) =>
  ({
    ...NOT_CONNECTED,
    state: "behind",
    remote: "git@github.com:you/screenplays.git",
    incoming,
  }) satisfies BackupStatus;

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
  readonly kept: Keep[] = [];
  readonly log: string[] = [];
  readonly arrived: (Fate | null)[] = [];
  described: Described[] = [{ result: "upToDate" }];
  combined: Combined[] = [{ result: "combined", changes: [change(FIRST, "a", "t")] }];
  readonly plans: Plan[] = [];
  readonly told: string[] = [];
  readonly messages: string[] = [];
  readonly toasts: string[] = [];
  banner: string | null = null;
  settled = 0;
  saving: () => void | Promise<void> = () => {};
  holdingSaves: () => void | Promise<void> = () => {};
  describing: () => void | Promise<void> = () => {};
  arriving: () => void | Promise<void> = () => {};
  bringing: () => void | Promise<void> = () => {};
  combining: () => void | Promise<void> = () => {};
  exclusiving: () => void | Promise<void> = () => {};

  readonly sync = new Sync({
    status: () => this.status,
    onScreen: () => this.screen,
    unsaved: () => this.unsaved,
    edits: () => this.edits,
    busy: () => this.busy,
    focused: () => this.focused,
    now: () => this.time,
    settle: async () => {
      this.settled++;
      await this.saving();
      return this.saves;
    },
    bringIn: async (keep) => {
      this.kept.push(keep);
      this.log.push("bring in");
      await this.bringing();
      if (this.brought.result === "updated") {
        this.status = {
          ...this.status,
          state: "backedUp",
          refused: null,
          incoming: [],
          deleted: [],
          version: this.status.version + 1,
        };
      }
      void this.sync.heard(this.status);
      return this.brought;
    },
    exclusive: async (task) => {
      await this.exclusiving();
      return task();
    },
    describe: async () => {
      this.log.push("describe");
      await this.describing();
      return inTurn(this.described);
    },
    combine: async (plan) => {
      this.log.push("combine");
      this.plans.push(plan);
      await this.combining();
      const combined = inTurn(this.combined);
      if (combined.result === "combined") {
        this.status = {
          ...this.status,
          state: "backedUp",
          refused: null,
          version: this.status.version + 1,
        };
      }
      return combined;
    },
    holdSaves: async () => {
      this.log.push("saves held");
      await this.holdingSaves();
      return () => this.log.push("saves go on");
    },
    today: () => new Date(2026, 10, 29, 12),
    tell: async (title, message) => {
      this.log.push("tell");
      this.told.push(title);
      this.messages.push(message);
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
  });

  publish(status: BackupStatus): Promise<void> {
    this.status = { ...status, version: this.status.version + 1 };
    return this.sync.heard(this.status);
  }
}

function inTurn<T>(answers: T[]): T {
  return (answers.length > 1 ? answers.shift() : answers[0]) as T;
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
    expect(window.kept).toEqual([KEEP_FIRST]);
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
    expect(window.kept).toEqual([KEEP_NOTHING]);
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
      expect(window.kept).toEqual([KEEP_NOTHING]);
    }
    for (const moment of ["launch", "focus"] as const) {
      const typed = new Window();
      typed.status = NOT_CONNECTED;
      if (moment === "launch") typed.sync.launched();
      else typed.sync.focused();
      typed.edits = 1;
      await typed.publish(behind());
      expect(typed.kept).toEqual([]);
      expect(typed.banner).not.toBeNull();
    }
    const late = new Window();
    late.status = NOT_CONNECTED;
    late.sync.launched();
    late.time = FRESH_MS + 1;
    await late.publish(behind());
    expect(late.kept).toEqual([]);
    expect(late.banner).not.toBeNull();
  });

  it("brings the change in on Load, even over unsaved edits, which are saved first", async () => {
    const window = new Window();
    window.unsaved = true;
    await window.publish(behind());
    expect(window.kept).toEqual([]);
    await window.sync.load();
    expect(window.settled).toBe(1);
    expect(window.kept).toEqual([KEEP_NOTHING]);
    expect(window.banner).toBeNull();
  });

  it("replaces a draft the Projects screen covers, holding it in case the writer goes back to it", async () => {
    const window = new Window();
    window.screen = { ...(window.screen as OnScreen), inView: false };
    await window.publish(behind());
    expect(window.kept).toEqual([KEEP_NOTHING]);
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
    expect(window.kept).toEqual([KEEP_NOTHING]);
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
    expect(window.kept).toEqual([KEEP_FIRST_UNLESS_DELETED]);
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
      expect(window.kept.length).toBeLessThanOrEqual(2);
    }
  });

  it("loads a draft the Rust side held despite backup's stale list", async () => {
    const window = new Window();
    window.brought = { result: "held" };
    await window.publish(behind([]));
    expect(window.kept).toEqual([KEEP_FIRST]);
    expect(window.banner).not.toBeNull();

    window.brought = { result: "updated", changes: [change(FIRST, "a", "b")], moves: [] };
    await window.sync.load();
    expect(window.kept).toEqual([KEEP_FIRST, KEEP_NOTHING]);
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

  it("brings in with nothing to keep and holds nothing when no draft is open", async () => {
    const window = new Window();
    window.screen = null;
    await window.publish(behind());
    expect(window.kept).toEqual([KEEP_NOTHING]);
    expect(window.log).not.toContain("hold");
  });

  it("runs Load next when it is asked during a run, over a change heard meanwhile", async () => {
    const window = new Window();
    window.brought = { result: "held" };
    let asked = false;
    window.saving = () => {
      if (asked) return;
      asked = true;
      void window.sync.changed();
      void window.sync.load();
    };
    await window.publish(behind([]));
    expect(window.kept).toEqual([KEEP_FIRST, KEEP_NOTHING]);
  });

  it("no longer counts the window's return once it has lost focus, even with focus back", async () => {
    const window = new Window();
    window.saving = () => window.sync.blurred();
    window.sync.focused();
    await window.sync.changed();
    expect(window.kept).toEqual([]);
    expect(window.banner).not.toBeNull();
  });

  it("counts a launch while the window is elsewhere, but not a return to it", async () => {
    for (const moment of ["launch", "focus"] as const) {
      const window = new Window();
      window.status = NOT_CONNECTED;
      if (moment === "launch") window.sync.launched();
      else window.sync.focused();
      window.focused = false;
      await window.publish(behind());
      expect(window.kept).toEqual(moment === "launch" ? [KEEP_NOTHING] : []);
    }
  });

  it("counts a launch or return only for the draft then on screen", async () => {
    for (const other of [
      { folder: "Salt Line", file: "Second Draft.tir" },
      { folder: "Tide Line", file: "First Draft.tir" },
    ]) {
      const window = new Window();
      window.status = NOT_CONNECTED;
      window.sync.focused();
      window.screen = { ...(window.screen as OnScreen), ...other };
      await window.publish(behind([`${other.folder}/drafts/${other.file}`]));
      expect(window.kept).toEqual([]);
      expect(window.banner).not.toBeNull();
    }
  });

  it("counts GitHub's answer FRESH_MS after the window's return as that moment", async () => {
    const window = new Window();
    window.status = NOT_CONNECTED;
    window.sync.focused();
    window.time = FRESH_MS;
    await window.publish(behind());
    expect(window.kept).toEqual([KEEP_NOTHING]);
  });

  it("brings in a covered draft the writer typed in while Tir saved it only when GitHub left it alone", async () => {
    for (const incoming of [[], [FIRST]]) {
      const window = new Window();
      window.screen = { ...(window.screen as OnScreen), inView: false };
      window.saving = () => {
        window.edits++;
      };
      await window.publish(behind(incoming));
      expect(window.kept).toEqual(incoming.length ? [] : [KEEP_FIRST]);
    }
  });

  it("keeps the draft on Load, or one deleted elsewhere, when the writer types while Tir saves it", async () => {
    const load = new Window();
    load.status = behind();
    load.saving = () => {
      load.edits++;
    };
    await load.sync.load();
    expect(load.kept).toEqual([]);
    expect(load.banner).not.toBeNull();
    const deleted = new Window();
    deleted.saving = () => {
      deleted.edits++;
    };
    await deleted.publish({ ...behind(), deleted: [FIRST] });
    expect(deleted.kept).toEqual([]);
    expect(deleted.banner).not.toBeNull();
  });

  it.each([
    ["draft", [change(FIRST, "a", null)], "“First Draft” was deleted on your other computer."],
    [
      "project",
      [change(FIRST, "a", null), change("Salt Line/project.json", "p", null)],
      "“Salt Line” was deleted on your other computer.",
    ],
  ] as const)(
    "closes a clean draft when GitHub answers after launch that its %s was deleted",
    async (_, changes, said) => {
      const window = new Window();
      window.status = NOT_CONNECTED;
      window.brought = { result: "updated", changes, moves: [] };
      window.sync.launched();
      await window.publish({ ...behind(), deleted: [FIRST] });
      expect(window.arrived[0]?.kind).toBe("deleted");
      expect(window.toasts).toEqual([said]);
    },
  );

  it("holds a draft deleted elsewhere while it may close", async () => {
    const window = new Window();
    window.brought = { result: "updated", changes: [change(FIRST, "a", null)], moves: [] };
    await window.publish({ ...behind(), deleted: [FIRST] });
    expect(window.log.slice(0, window.log.indexOf("bring in"))).toContain("hold");
  });

  it("shows nothing while the window is busy", async () => {
    const window = new Window();
    window.busy = true;
    await window.publish(behind());
    expect(window.banner).toBeNull();
    expect(window.log).toEqual([]);
  });

  it("brings nothing in once the window turns busy or GitHub's changes are in", async () => {
    const turn = async (when: "exclusiving" | "saving" | "holdingSaves", busy: boolean) => {
      const window = new Window();
      window.screen = { ...(window.screen as OnScreen), inView: false };
      window[when] = () => {
        if (busy) window.busy = true;
        else window.status = { ...window.status, state: "backedUp", refused: null };
      };
      await window.sync.changed();
      return window;
    };
    for (const busy of [true, false]) {
      expect((await turn("exclusiving", busy)).log).toEqual([]);
      expect((await turn("holdingSaves", busy)).log).toEqual([
        "syncing",
        "saves held",
        "saves go on",
        "done",
      ]);
    }
    expect((await turn("saving", true)).log).toEqual(["syncing", "done"]);
  });

  it("starts again for another draft opened while Tir saves", async () => {
    for (const other of [
      { folder: "Salt Line", file: "Second Draft.tir" },
      { folder: "Tide Line", file: "First Draft.tir" },
    ]) {
      const window = new Window();
      window.saving = () => {
        window.screen = { ...(window.screen as OnScreen), ...other };
      };
      await window.publish(behind([]));
      expect(window.settled).toBe(2);
      expect(window.kept).toEqual([
        { kind: "draft", path: `${other.folder}/drafts/${other.file}` },
      ]);
    }
  });

  it("says on Load why bringing in failed or was refused, clearing the banner only for a refusal", async () => {
    for (const brought of [
      { result: "failed", reason: "Disk is full." },
      { result: "refused", reason: "Not Tir’s." },
    ] satisfies BroughtIn[]) {
      const window = new Window();
      window.brought = brought;
      window.banner = "left over";
      await window.publish(behind([]));
      expect(window.toasts).toEqual([]);
      expect(window.banner).toBe(brought.result === "refused" ? null : "left over");
      await window.sync.load();
      expect(window.toasts).toEqual([brought.reason]);
    }
    const thrown = new Window();
    thrown.bringing = () => {
      throw new Error("Disk is full.");
    };
    await thrown.sync.load();
    expect(thrown.toasts).toEqual(["Disk is full."]);
  });

  it("clears the banner when GitHub had nothing after all", async () => {
    const window = new Window();
    window.brought = { result: "upToDate" };
    window.banner = "left over";
    await window.publish(behind([]));
    expect(window.banner).toBeNull();
  });

  it("clears the banner before showing what came in, and tells only the writer at the window it was updated", async () => {
    const window = new Window();
    window.banner = "left over";
    const shown: (string | null)[] = [];
    window.arriving = () => {
      shown.push(window.banner);
    };
    window.focused = false;
    await window.publish(behind([]));
    expect(shown).toEqual([null]);
    expect(window.toasts).toEqual([]);
    const nothing = new Window();
    nothing.brought = { result: "updated", changes: [], moves: [] };
    await nothing.publish(behind([]));
    expect(nothing.toasts).toEqual([]);
  });

  it("tells why the window could not be updated with what came in, instead of saying it was", async () => {
    const window = new Window();
    window.arriving = () => {
      throw new Error("The new draft could not be read.");
    };
    await window.publish(behind([]));
    expect(window.toasts).toEqual([]);
    expect(window.told).toEqual(["Tir brought in changes, but could not update the window"]);
    expect(window.messages).toEqual(["The new draft could not be read."]);
  });
});

const SALT = writeProject({
  name: "Salt Line",
  drafts: [{ name: "First Draft", file: "First Draft.tir" }],
  activeDraft: "First Draft.tir",
});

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
  const diverged = () => ({ ...behind(), state: "diverged" }) satisfies BackupStatus;

  it("keeps the draft on screen as this machine's copy, at any moment, holding saves meanwhile and telling once they go on", async () => {
    const window = new Window();
    window.described = [bothChanged("o", "t")];
    await window.publish(diverged());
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

  it("tells what was kept twice only once", async () => {
    const window = new Window();
    window.described = [bothChanged("o", "t")];
    await window.publish(diverged());
    window.exclusiving = () => {
      window.busy = true;
    };
    await window.publish(diverged());
    expect(window.told).toEqual(["Both versions kept"]);
    expect(window.toasts).toEqual([]);
  });

  it("keeps the draft GitHub changed when it had unsaved edits on the window's return, or gains some meanwhile", async () => {
    for (const when of ["saving", "describing"] as const) {
      const window = new Window();
      window.status = NOT_CONNECTED;
      window.described = [bothChanged("a", "t")];
      window.unsaved = when === "saving";
      window[when] = () => {
        window.unsaved = when === "describing";
      };
      window.sync.focused();
      await window.publish(diverged());
      expect(window.plans).toEqual([]);
      expect(window.banner).not.toBeNull();
    }
  });

  it("keeps the draft on Load when the writer types while Tir describes the library", async () => {
    const window = new Window();
    window.status = diverged();
    window.described = [bothChanged("a", "t")];
    window.describing = () => {
      window.edits++;
    };
    await window.sync.load();
    expect(window.plans).toEqual([]);
    expect(window.banner).not.toBeNull();
  });

  it("combines nothing once the window turns busy while Tir describes the library", async () => {
    const window = new Window();
    window.described = [bothChanged("o", "t")];
    window.describing = () => {
      window.busy = true;
    };
    await window.publish(diverged());
    expect(window.plans).toEqual([]);
  });

  it("swaps a covered draft for GitHub's as changes arrive", async () => {
    const window = new Window();
    window.screen = { ...(window.screen as OnScreen), inView: false };
    window.described = [bothChanged("a", "t")];
    await window.publish(diverged());
    expect(window.arrived).toEqual([{ kind: "changed" }]);
  });

  it("closes a draft GitHub deleted as changes arrive, unless it has unsaved edits", async () => {
    for (const unsaved of [false, true]) {
      const window = new Window();
      window.unsaved = unsaved;
      window.described = [
        {
          ...(bothChanged("a", "t") as Extract<Described, { result: "diverged" }>),
          divergence: {
            changes: [
              { path: FIRST, base: "a", ours: "a", theirs: null },
              { path: "Salt Line/project.json", base: "p", ours: "p", theirs: null },
            ],
            texts: { "Salt Line/project.json": { base: SALT, ours: SALT, theirs: null } },
            files: { "Salt Line": ["First Draft.fountain", "First Draft.tir"] },
            names: ["Salt Line"],
          },
        },
      ];
      await window.publish(diverged());
      expect(window.arrived).toEqual(unsaved ? [] : [{ kind: "deleted", project: true }]);
      expect(window.toasts).toEqual(
        unsaved ? [] : ["“Salt Line” was deleted on your other computer."],
      );
    }
  });

  it("says the library was updated after combining only when there is nothing to tell, the writer is at the window, and something came in", async () => {
    const toasted = async (focused: boolean, changes: Change[]) => {
      const window = new Window();
      window.focused = focused;
      window.described = [bothChanged("o", "o")];
      window.combined = [{ result: "combined", changes }];
      await window.publish(diverged());
      return window.toasts;
    };
    const dictionary = [change("dictionary.txt", "d", "e")];
    expect(await toasted(true, dictionary)).toEqual([UPDATED]);
    expect(await toasted(false, dictionary)).toEqual([]);
    expect(await toasted(true, [])).toEqual([]);
  });

  it("clears the banner when Tir refuses to combine, saying why only on Load", async () => {
    for (const asked of ["changed", "load"] as const) {
      const window = new Window();
      window.status = diverged();
      window.banner = "left over";
      window.described = [bothChanged("o", "t")];
      window.combined = [{ result: "refused", reason: "Not Tir’s." }];
      await window.sync[asked]();
      expect(window.banner).toBeNull();
      expect(window.toasts).toEqual(asked === "load" ? ["Not Tir’s."] : []);
    }
  });

  it("says on Load why describing or combining failed", async () => {
    for (const when of ["describing", "combining"] as const) {
      const window = new Window();
      window.status = diverged();
      window.described = [bothChanged("o", "t")];
      window[when] = () => {
        throw new Error("Disk is full.");
      };
      await window.sync.load();
      expect(window.toasts).toEqual(["Disk is full."]);
    }
  });

  it("answers a library that needs no combining by what it is", async () => {
    const reason = "Not Tir’s.";
    for (const [described, cleared, toast] of [
      [{ result: "upToDate" }, true, null],
      [{ result: "behind" }, false, null],
      [{ result: "refused", reason }, true, reason],
      [{ result: "failed", reason }, false, reason],
    ] satisfies [Described, boolean, string | null][]) {
      for (const asked of ["changed", "load"] as const) {
        const window = new Window();
        window.status = diverged();
        window.banner = "left over";
        window.described = [described];
        await window.sync[asked]();
        expect(window.banner).toBe(cleared ? null : "left over");
        expect(window.toasts).toEqual(asked === "load" && toast ? [toast] : []);
      }
    }
  });

  it("gives up after the library moved on three times, saying so only on Load", async () => {
    for (const asked of ["changed", "load"] as const) {
      const window = new Window();
      window.status = diverged();
      window.described = [bothChanged("o", "t")];
      window.combined = [{ result: "stale" }];
      await window.sync[asked]();
      expect(window.log.filter((step) => step === "describe")).toHaveLength(3);
      expect(window.toasts).toEqual(
        asked === "load" ? ["The library changed during Load. Try again."] : [],
      );
    }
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
