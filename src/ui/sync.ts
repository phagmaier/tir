/**
 * In-app sync with the writer's other computer (brief, "Saving and
 * backup"; architecture, "Backup"). When GitHub is simply ahead, the page
 * brings its changes in (`bring_in`, `src-tauri/src/sync.rs`), which
 * writes them into the library and says what changed. The page decides
 * when, since only it knows whether the draft on screen has edits in hand;
 * the Rust side decides whether it is safe.
 *
 * Projects and drafts not on screen come in at any time. The draft on
 * screen is replaced only at a moment nobody is working in it: at launch
 * or as the window regains focus, while it holds no unsaved edits and the
 * writer has typed nothing since, or when the writer asks with the
 * banner's Load. While the writer is working in it, nothing comes in and
 * the banner says why. When both machines changed the library, the two
 * are combined file by file (`combining.ts`): the draft on screen stays,
 * as this machine's copy when both changed it, and is swapped for
 * GitHub's version only at those same moments. No DOM here: `main.ts`
 * does what this decides.
 */
import type { DraftMove } from "../core/combine.ts";
import {
  type BackupStatus,
  type BroughtIn,
  type Change,
  changedElsewhere,
  combinedMessage,
  deletedElsewhere,
  UPDATED,
} from "./backup.ts";
import {
  type Combined,
  type Described,
  fateUnder,
  movedFate,
  type Plan,
  type PlannedFate,
  planFor,
  replaces,
} from "./combining.ts";
import { errorMessage } from "./messages.ts";

/**
 * Why Tir is bringing changes in now. A check's answer that comes soon
 * after launch or regaining focus counts as that moment, until the writer
 * types (`FRESH_MS`).
 */
export type Moment = "launch" | "focus" | "arrival" | "load";

/** How long a launch or a return to the window stays its moment, while nobody types. */
export const FRESH_MS = 15_000;

/** Whether the draft on screen may be replaced at `moment`, given whether it has edits not yet saved. */
export function mayReplace(moment: Moment, unsaved: boolean): boolean {
  if (moment === "load") return true;
  if (moment === "arrival") return false;
  return !unsaved;
}

/** What became of the draft on screen once changes came in. */
export type Fate =
  /** Its file is as it was; its project's file may have changed. */
  | { readonly kind: "same" }
  /** Its text changed: it opens again as it now is. */
  | { readonly kind: "changed"; readonly at?: { readonly folder: string; readonly file: string } }
  /** Its bytes moved to `file` of the project in `folder`, as a rename does. */
  | { readonly kind: "moved"; readonly folder: string; readonly file: string }
  /** It went, with its whole project when `project`. */
  | { readonly kind: "deleted"; readonly project: boolean };

/** What `changes` made of the draft in `file` of the project in `folder`. */
export function fateOf(
  changes: readonly Change[],
  folder: string,
  file: string,
  moves?: readonly DraftMove[],
): Fate {
  const path = `${folder}/drafts/${file}`;
  const change = changes.find((each) => each.path === path);
  if (!change) return { kind: "same" };
  if (change.after !== null) return { kind: "changed" };
  const moved = movedFate(path, moves);
  if (moved) return moved;
  const project = changes.some((each) => each.path === `${folder}/project.json` && !each.after);
  return { kind: "deleted", project };
}

/** The draft on screen, for sync. */
export interface OnScreen {
  readonly folder: string;
  readonly file: string;
  /** Its name, and its project's, as the writer knows them. */
  readonly name: string;
  readonly project: string;
  /** Whether the writer can be working in it: false while the Projects screen covers it. */
  readonly inView: boolean;
}

/** What sync needs from the window. */
export interface SyncSide {
  status(): BackupStatus;
  /** The draft on screen, null when none in the library is open. */
  onScreen(): OnScreen | null;
  /** Whether the script on screen has edits not yet saved. */
  unsaved(): boolean;
  /** Counts the writer's edits (`Saver.edits`). */
  edits(): number;
  /** Whether a draft action, a dialog or closing has the window, so sync waits. */
  busy(): boolean;
  focused(): boolean;
  /** Saves the script on screen; false when it could not be, which the writer is told of. */
  settle(): Promise<boolean>;
  /**
   * Brings in what GitHub has (`bring_in`), keeping the draft at `keep`
   * as it is unless GitHub deleted it and `mayDelete`.
   */
  bringIn(keep: string | null, mayDelete: boolean): Promise<BroughtIn>;
  /** Runs `task` between the Projects screen's actions. */
  exclusive<T>(task: () => Promise<T>): Promise<T>;
  /** Tir is bringing changes in, as the indicator says: no draft action starts meanwhile. */
  syncing(on: boolean): void;
  /** The script on screen takes no edits while Tir may replace or close it. */
  hold(on: boolean): void;
  /** How the two histories differ, once the library's changes are recorded (`describe_divergence`). */
  describe(): Promise<Described>;
  /** Applies a plan for combining both machines' changes (`combine`). */
  combine(plan: Plan): Promise<Combined>;
  /** Holds every save until the returned function is called (`Saver.holdSaves`). */
  holdSaves(): Promise<() => void>;
  /** Today, for naming this machine's copies. */
  today(): Date;
  /** Tells the writer in a message box. */
  tell(title: string, message: string): Promise<void>;
  /** Changes came in: show the library as it now is, given the draft on screen's `fate`. */
  arrived(changes: readonly Change[], fate: PlannedFate | null): Promise<void>;
  /** Shows the banner over the draft on screen, or hides it with null. */
  banner(text: string | null): void;
  toast(text: string): void;
}

type Request = "arrival" | "load";

interface Current {
  readonly open: OnScreen | null;
  readonly moment: Moment;
  readonly unsaved: boolean;
  readonly typed: boolean;
}

export class Sync {
  private readonly side: SyncSide;
  private readonly now: () => number;
  /** The launch or return to the window under way, while nobody has typed since. */
  private fresh: {
    readonly moment: "launch" | "focus";
    readonly at: number;
    readonly edits: number;
    readonly draft: OnScreen | null;
  } | null = null;
  private running: Promise<void> | null = null;
  /** The moment to run for once the run under way ends. */
  private wanted: Request | null = null;
  /** The newest of backup's statuses heard (`BackupStatus.version`). */
  private version = -1;
  /** What to tell the writer once a combination is done and the window is theirs again. */
  private toTell: { readonly title: string; readonly message: string } | null = null;

  constructor(side: SyncSide, now: () => number = () => performance.now()) {
    this.side = side;
    this.now = now;
  }

  /** Tir has just opened. */
  launched(): void {
    this.arm("launch");
  }

  /** The window has regained focus. */
  focused(): void {
    this.arm("focus");
  }

  private arm(moment: "launch" | "focus"): void {
    const { side } = this;
    this.fresh = { moment, at: this.now(), edits: side.edits(), draft: side.onScreen() };
    void this.run("arrival");
  }

  /** The window has lost focus: what comes now waits for the writer's return. */
  blurred(): void {
    this.fresh = null;
  }

  /**
   * Backup published `status`. Only a newer one runs sync: reading how
   * backup stands after bringing changes in must not start it again.
   */
  heard(status: BackupStatus): Promise<void> {
    if (status.version <= this.version) return this.running ?? Promise.resolve();
    this.version = status.version;
    return this.run("arrival");
  }

  /** The window or the draft on screen changed: what waited may come in now. */
  changed(): Promise<void> {
    return this.run("arrival");
  }

  /** The banner's Load. */
  load(): Promise<void> {
    return this.run("load");
  }

  /** Runs after the run under way, if any; one at a time. */
  private run(wanted: Request): Promise<void> {
    if (wanted === "load" || this.wanted === null) this.wanted = wanted;
    this.running ??= this.drain().finally(() => {
      this.running = null;
    });
    return this.running;
  }

  private async drain(): Promise<void> {
    while (this.wanted !== null) {
      const moment = this.wanted;
      this.wanted = null;
      try {
        await this.once(moment);
      } catch (error) {
        console.error("Tir could not bring in changes:", error);
      }
    }
  }

  /** The launch or focus that began this run still authorizes it only while it is fresh. */
  private moment(asked: Request, fresh: Sync["fresh"], open: OnScreen | null): Moment {
    return asked === "arrival" &&
      fresh &&
      fresh === this.fresh &&
      (fresh.moment === "launch" || this.side.focused()) &&
      fresh.draft?.folder === open?.folder &&
      fresh.draft?.file === open?.file &&
      this.now() - fresh.at <= FRESH_MS &&
      this.side.edits() === fresh.edits
      ? fresh.moment
      : asked;
  }

  /**
   * What the draft on screen allows now: bring in, keeping it as it is or
   * letting it go, or nothing, which the banner explains.
   */
  private allows({ moment, open, unsaved, typed }: Current): {
    readonly keep: string | null;
    readonly mayDelete: boolean;
    readonly hold: boolean;
  } | null {
    const status = this.side.status();
    if (!open) return { keep: null, mayDelete: false, hold: false };
    const path = `${open.folder}/drafts/${open.file}`;
    // Load and a covered draft do not depend on backup's list being current.
    if (moment === "load" || (!open.inView && !typed)) {
      return typed ? null : { keep: null, mayDelete: true, hold: true };
    }
    if (!status.incoming.includes(path)) {
      // Native sync keeps this draft unchanged if backup's status predates the library.
      return { keep: path, mayDelete: false, hold: false };
    }
    if (!typed && mayReplace(moment, unsaved)) return { keep: null, mayDelete: true, hold: true };
    // A draft deleted elsewhere closes, unless it has edits to keep.
    if (!typed && status.deleted.includes(path) && !unsaved)
      return { keep: path, mayDelete: true, hold: true };
    return null;
  }

  private async once(asked: Request): Promise<void> {
    const { side } = this;
    if (!waiting(side.status())) {
      side.banner(null);
      return;
    }
    if (side.busy()) return;
    const fresh = this.fresh;
    const open = side.onScreen();
    const unsaved = side.unsaved();
    const edits = side.edits();
    // The same draft, but its visibility and permission can change as IPC answers.
    const current = (): Current | null => {
      if (side.busy()) return null;
      const now = side.onScreen();
      if (now?.file !== open?.file || now?.folder !== open?.folder) {
        this.wanted ??= "arrival";
        return null;
      }
      return {
        open: now,
        moment: this.moment(asked, fresh, now),
        unsaved: unsaved || side.unsaved(),
        typed: side.edits() !== edits,
      };
    };
    // GitHub simply ahead: nothing comes in while the writer is in the
    // draft it changed. Both ahead: the plan says what becomes of it.
    if (
      side.status().state === "behind" &&
      !this.allows({ open, moment: this.moment(asked, fresh, open), unsaved, typed: false })
    ) {
      this.offer(open);
      return;
    }
    await side.exclusive(async () => {
      if (side.busy() || !waiting(side.status())) return;
      let release: (() => void) | null = null;
      let held = false;
      const hold = (on: boolean) => {
        if (on === held) return;
        held = on;
        side.hold(on);
      };
      try {
        side.syncing(true);
        if (!(await side.settle())) return;
        if (side.busy()) return;
        // No save between what Tir reads of the library and what it writes.
        release = await side.holdSaves();
        const now = current();
        if (!now || !waiting(side.status())) return;
        if (side.status().state === "behind") {
          const allowed = this.allows(now);
          if (!allowed) {
            this.offer(now.open);
            return;
          }
          hold(allowed.hold);
          let brought: BroughtIn;
          try {
            brought = await side.bringIn(allowed.keep, allowed.mayDelete);
          } catch (error) {
            brought = { result: "failed", reason: errorMessage(error) };
          }
          if (brought.result !== "diverged") {
            // Edits wait until the draft on screen is what came in.
            await this.after(brought, now.open, asked);
            return;
          }
        }
        await this.combine(asked, current, hold);
      } finally {
        try {
          hold(false);
        } finally {
          try {
            release?.();
          } finally {
            side.syncing(false);
          }
        }
      }
    });
    // Once saves go on and the indicator is done.
    const told = this.toTell;
    this.toTell = null;
    if (told) await side.tell(told.title, told.message);
  }

  private offer(open: OnScreen | null): void {
    if (open && this.side.focused()) this.side.banner(changedElsewhere(open.name));
  }

  /** Combines both histories, unless that would swap out or close a draft in use. */
  private async combine(
    asked: Request,
    current: () => Current | null,
    hold: (on: boolean) => void,
  ): Promise<void> {
    const { side } = this;
    // A plan made from a library that changed since is made again.
    for (let attempt = 0; attempt < 3; attempt++) {
      let described: Described;
      try {
        described = await side.describe();
      } catch (error) {
        described = { result: "failed", reason: errorMessage(error) };
      }
      let plan: Plan;
      if (described.result === "diverged") plan = planFor(described, side.today());
      else if (described.result === "unfinished") plan = described.plan;
      else {
        // Up to date, or GitHub simply ahead after all, which backup's next
        // check says; or why Tir would not combine.
        if (described.result === "upToDate" || described.result === "refused") side.banner(null);
        if (asked === "load" && "reason" in described) side.toast(described.reason);
        return;
      }
      const now = current();
      if (!now) return;
      const { open, moment, unsaved, typed } = now;
      const planned = open ? fateUnder(plan, open.folder, open.file) : null;
      // Load asks for the other computer's version: GitHub's, under the draft's own name.
      const fate: PlannedFate | null =
        moment === "load" && planned?.kind === "copied" ? { kind: "changed" } : planned;
      const swaps = !!open && !!fate && replaces(fate);
      // Edits made while Tir described the library are the writer's, kept.
      const allowed =
        !swaps ||
        (!typed &&
          (!open.inView || mayReplace(moment, unsaved) || (fate.kind === "deleted" && !unsaved)));
      if (!allowed) {
        this.offer(open);
        return;
      }
      hold(swaps);
      let combined: Combined;
      try {
        combined = await side.combine(plan);
      } catch (error) {
        combined = { result: "failed", reason: errorMessage(error) };
      }
      if (combined.result === "stale") continue;
      if (combined.result !== "combined") {
        if (combined.result === "refused") side.banner(null);
        if (asked === "load") side.toast(combined.reason);
        return;
      }
      side.banner(null);
      if (!(await this.arrive(combined.changes, fate))) return;
      if (open && fate?.kind === "deleted") {
        side.toast(deletedElsewhere(fate.project ? open.project : open.name));
      }
      this.toTell = combinedMessage(plan.notes);
      if (
        !this.toTell &&
        side.focused() &&
        combined.changes.length > 0 &&
        fate?.kind !== "deleted"
      ) {
        side.toast(UPDATED);
      }
      return;
    }
    if (asked === "load") side.toast("The library changed during Load. Try again.");
  }

  /** The library has committed; page reconciliation errors must be told after releasing holds. */
  private async arrive(changes: readonly Change[], fate: PlannedFate | null): Promise<boolean> {
    try {
      await this.side.arrived(changes, fate);
      return true;
    } catch (error) {
      this.toTell = {
        title: "Tir brought in changes, but could not update the window",
        message: errorMessage(error),
      };
      return false;
    }
  }

  private async after(brought: BroughtIn, open: OnScreen | null, asked: Request): Promise<void> {
    const { side } = this;
    switch (brought.result) {
      case "updated": {
        side.banner(null);
        const fate = open ? fateOf(brought.changes, open.folder, open.file, brought.moves) : null;
        if (!(await this.arrive(brought.changes, fate))) return;
        if (open && fate?.kind === "deleted") {
          side.toast(deletedElsewhere(fate.project ? open.project : open.name));
        } else if (side.focused() && brought.changes.length > 0) side.toast(UPDATED);
        return;
      }
      case "held":
        // Backup's word was older than the library: the draft changed after all.
        if (open) side.banner(changedElsewhere(open.name));
        return;
      case "refused":
      case "failed":
        if (brought.result === "refused") side.banner(null);
        if (asked === "load") side.toast(brought.reason);
        return;
      case "diverged":
      case "upToDate":
        side.banner(null);
        return;
    }
  }
}

/** Whether backup says GitHub has changes this machine lacks, which sync brings in. */
function waiting(status: BackupStatus): boolean {
  return status.state === "behind" || status.state === "diverged";
}
