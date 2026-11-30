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
 * the banner says why. No DOM here: `main.ts` does what this decides.
 */
import {
  type BackupStatus,
  BOTH_CHANGED,
  type BroughtIn,
  type Change,
  changedElsewhere,
  deletedElsewhere,
  UPDATED,
} from "./backup.ts";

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
  | { readonly kind: "changed" }
  /** Its bytes moved to `file` of the project in `folder`, as a rename does. */
  | { readonly kind: "moved"; readonly folder: string; readonly file: string }
  /** It went, with its whole project when `project`. */
  | { readonly kind: "deleted"; readonly project: boolean };

const DRAFT_PATH = /^([^/]+)\/drafts\/([^/]+\.tir)$/;

/** What `changes` made of the draft in `file` of the project in `folder`. */
export function fateOf(changes: readonly Change[], folder: string, file: string): Fate {
  const path = `${folder}/drafts/${file}`;
  const change = changes.find((each) => each.path === path);
  if (!change) return { kind: "same" };
  if (change.after !== null) return { kind: "changed" };
  // The same bytes arriving elsewhere are this draft moved, as renaming it
  // or its project on the other computer moves it: in the same project
  // first, then under the same file name.
  const arrivals = changes.filter(
    (each) => each.before === null && each.after === change.before && DRAFT_PATH.test(each.path),
  );
  const moved =
    arrivals.find((each) => each.path.startsWith(`${folder}/`)) ??
    arrivals.find((each) => each.path.endsWith(`/drafts/${file}`)) ??
    arrivals[0];
  const parts = moved && DRAFT_PATH.exec(moved.path);
  if (parts) return { kind: "moved", folder: parts[1] as string, file: parts[2] as string };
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
  /** Changes came in: show the library as it now is, given the draft on screen's `fate`. */
  arrived(changes: readonly Change[], fate: Fate | null): Promise<void>;
  /** Shows the banner over the draft on screen, or hides it with null. */
  banner(text: string | null): void;
  toast(text: string): void;
}

const STRENGTH: Readonly<Record<Moment, number>> = { arrival: 0, focus: 1, launch: 2, load: 3 };

export class Sync {
  private readonly side: SyncSide;
  private readonly now: () => number;
  /** The launch or return to the window under way, while nobody has typed since. */
  private fresh: {
    readonly moment: "launch" | "focus";
    readonly at: number;
    edits: number;
  } | null = null;
  private running: Promise<void> | null = null;
  /** The moment to run for once the run under way ends. */
  private wanted: Moment | null = null;
  /** The newest of backup's statuses heard (`BackupStatus.version`). */
  private version = -1;

  constructor(side: SyncSide, now: () => number = () => performance.now()) {
    this.side = side;
    this.now = now;
  }

  /** Tir has just opened. */
  launched(): void {
    this.fresh = { moment: "launch", at: this.now(), edits: this.side.edits() };
    void this.run("launch");
  }

  /** The window has regained focus. */
  focused(): void {
    this.fresh = { moment: "focus", at: this.now(), edits: this.side.edits() };
    void this.run("focus");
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

  /** Runs for `moment`, after the run under way, if any; one at a time. */
  private run(moment: Moment): Promise<void> {
    if (this.wanted === null || STRENGTH[moment] > STRENGTH[this.wanted]) this.wanted = moment;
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

  /** The moment a check's answer arriving now counts as. */
  private moment(moment: Moment): Moment {
    const fresh = this.fresh;
    if (!fresh) return moment;
    if (this.now() - fresh.at > FRESH_MS || this.side.edits() !== fresh.edits) {
      this.fresh = null;
      return moment;
    }
    return STRENGTH[fresh.moment] > STRENGTH[moment] ? fresh.moment : moment;
  }

  /**
   * What the draft on screen allows now: bring in, keeping it as it is or
   * letting it go, or nothing, which the banner explains.
   */
  private allows(
    moment: Moment,
    open: OnScreen | null,
    unsaved: boolean,
  ): { readonly keep: string | null; readonly mayDelete: boolean; readonly hold: boolean } | null {
    const status = this.side.status();
    const path = open ? `${open.folder}/drafts/${open.file}` : null;
    if (!open || path === null || !status.incoming.includes(path)) {
      // GitHub changed nothing of it, as backup last heard: the Rust side keeps it so.
      return { keep: path, mayDelete: false, hold: false };
    }
    // Nobody is in a draft the Projects screen covers.
    if (!open.inView || mayReplace(moment, unsaved))
      return { keep: null, mayDelete: true, hold: true };
    // A draft deleted elsewhere closes, unless it has edits to keep.
    if (status.deleted.includes(path) && !unsaved)
      return { keep: path, mayDelete: true, hold: true };
    return null;
  }

  private async once(asked: Moment): Promise<void> {
    const { side } = this;
    if (side.status().state !== "behind") {
      side.banner(null);
      return;
    }
    if (side.busy()) return;
    const moment = this.moment(asked);
    const open = side.onScreen();
    const unsaved = side.unsaved();
    if (!this.allows(moment, open, unsaved)) {
      if (open && side.focused()) side.banner(changedElsewhere(open.name));
      return;
    }
    await side.exclusive(async () => {
      if (side.busy() || side.status().state !== "behind") return;
      side.syncing(true);
      let held = false;
      try {
        if (!(await side.settle())) return;
        // The draft on screen and what it allows, as they are now.
        const now = side.onScreen();
        const allowed = this.allows(moment, now, unsaved);
        if (!allowed || now?.file !== open?.file || now?.folder !== open?.folder) {
          this.wanted ??= moment;
          return;
        }
        held = allowed.hold;
        if (held) side.hold(true);
        let brought: BroughtIn;
        try {
          brought = await side.bringIn(allowed.keep, allowed.mayDelete);
        } catch (error) {
          brought = { result: "failed", reason: String(error) };
        }
        // Edits wait until the draft on screen is what came in.
        await this.after(brought, open, moment);
      } finally {
        if (held) side.hold(false);
        side.syncing(false);
      }
    });
  }

  private async after(brought: BroughtIn, open: OnScreen | null, moment: Moment): Promise<void> {
    const { side } = this;
    switch (brought.result) {
      case "updated": {
        side.banner(null);
        const fate = open ? fateOf(brought.changes, open.folder, open.file) : null;
        await side.arrived(brought.changes, fate);
        if (open && fate?.kind === "deleted") {
          side.toast(deletedElsewhere(fate.project ? open.project : open.name));
        } else if (side.focused() && brought.changes.length > 0) side.toast(UPDATED);
        return;
      }
      case "held":
        // Backup's word was older than the library: the draft changed after all.
        if (open) side.banner(changedElsewhere(open.name));
        return;
      case "diverged":
        side.banner(null);
        if (moment === "load") side.toast(BOTH_CHANGED);
        return;
      case "refused":
        side.banner(null);
        if (moment === "load") side.toast(brought.reason);
        return;
      case "failed":
        if (moment === "load") side.toast(brought.reason);
        return;
      case "upToDate":
        side.banner(null);
        return;
    }
  }
}
