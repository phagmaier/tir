import { draftPath } from "../core/project-file.ts";
import {
  type BackupStatus,
  type BroughtIn,
  type Change,
  changedElsewhere,
  combinedMessage,
  deletedElsewhere,
  type Failed,
  LOAD_RACED,
  type Notice,
  type Refused,
  UPDATED,
  WINDOW_NOT_UPDATED,
} from "./backup.ts";
import {
  type Arrival,
  broughtArrival,
  type Combined,
  combinable,
  combinedArrival,
  DESCRIBE_AGAIN,
  type Described,
  type Plan,
  planFor,
  type Uncombinable,
  untilCurrent,
} from "./combining.ts";
import { type Fate, fateOf, fateUnder, replaces } from "./fate.ts";
import { errorMessage } from "./messages.ts";
import type { Toast } from "./toast.ts";

export type Moment = "launch" | "focus" | "arrival" | "load";

export const FRESH_MS = 15_000;

function mayReplace(moment: Moment, unsaved: boolean): boolean {
  if (moment === "load") return true;
  if (moment === "arrival") return false;
  return !unsaved;
}

export interface OnScreen {
  readonly folder: string;
  readonly file: string;
  readonly name: string;
  readonly project: string;
  readonly inView: boolean;
}

export type Keep =
  | { readonly kind: "nothing" }
  | { readonly kind: "draft"; readonly path: string }
  | { readonly kind: "draftUnlessDeleted"; readonly path: string };

export interface SyncSide {
  status(): BackupStatus;
  onScreen(): OnScreen | null;
  unsaved(): boolean;
  edits(): number;
  busy(): boolean;
  focused(): boolean;
  now(): number;
  settle(): Promise<boolean>;
  bringIn(keep: Keep): Promise<BroughtIn>;
  exclusive<T>(task: () => Promise<T>): Promise<T>;
  syncing(on: boolean): void;
  hold(on: boolean): void;
  describe(): Promise<Described>;
  combine(plan: Plan): Promise<Combined>;
  holdSaves(): Promise<() => void>;
  today(): Date;
  tell(title: string, message: string): Promise<void>;
  arrived(changes: readonly Change[], fate: Fate | null): Promise<void>;
  banner(text: string | null): void;
  readonly toast: Toast;
}

type Request = "arrival" | "load";

interface Fresh {
  readonly moment: "launch" | "focus";
  readonly at: number;
  readonly edits: number;
  readonly draft: OnScreen | null;
}

interface Start {
  readonly asked: Request;
  readonly fresh: Fresh | null;
  readonly open: OnScreen | null;
  readonly unsaved: boolean;
  readonly edits: number;
}

interface Current {
  readonly open: OnScreen | null;
  readonly moment: Moment;
  readonly unsaved: boolean;
  readonly typed: boolean;
}

type Hold = (on: boolean) => void;

const KEEP_NOTHING: Keep = { kind: "nothing" };
const GITHUBS_VERSION: Fate = { kind: "changed" };

export class Sync {
  private readonly side: SyncSide;
  private fresh: Fresh | null = null;
  private running: Promise<void> | null = null;
  private queued: Request | null = null;
  private newestHeard = -1;

  constructor(side: SyncSide) {
    this.side = side;
  }

  launched(): void {
    this.arm("launch");
  }

  focused(): void {
    this.arm("focus");
  }

  blurred(): void {
    this.fresh = null;
  }

  heard(status: BackupStatus): Promise<void> {
    if (status.version <= this.newestHeard) return this.running ?? Promise.resolve();
    this.newestHeard = status.version;
    return this.run("arrival");
  }

  changed(): Promise<void> {
    return this.run("arrival");
  }

  load(): Promise<void> {
    return this.run("load");
  }

  private arm(moment: Fresh["moment"]): void {
    const { side } = this;
    this.fresh = { moment, at: side.now(), edits: side.edits(), draft: side.onScreen() };
    void this.run("arrival");
  }

  private run(wanted: Request): Promise<void> {
    if (wanted === "load" || this.queued === null) this.queued = wanted;
    this.running ??= this.drain().finally(() => {
      this.running = null;
    });
    return this.running;
  }

  private async drain(): Promise<void> {
    while (this.queued !== null) {
      const asked = this.queued;
      this.queued = null;
      try {
        await this.once(asked);
      } catch (error) {
        console.error("Tir could not bring in changes:", error);
      }
    }
  }

  private async once(asked: Request): Promise<void> {
    const { side } = this;
    if (!hasIncoming(side.status())) {
      side.banner(null);
      return;
    }
    if (side.busy()) return;
    const start: Start = {
      asked,
      fresh: this.fresh,
      open: side.onScreen(),
      unsaved: side.unsaved(),
      edits: side.edits(),
    };
    if (this.waitsForTheWriter(start)) {
      this.offer(start.open);
      return;
    }
    const notice = await side.exclusive(() => this.catchUp(start));
    if (notice) await side.tell(notice.title, notice.message);
  }

  private waitsForTheWriter({ asked, fresh, open, unsaved }: Start): boolean {
    if (this.side.status().state !== "behind") return false;
    const moment = this.momentOf(asked, fresh, open);
    return !this.keepFor({ open, moment, unsaved, typed: false });
  }

  private async catchUp(start: Start): Promise<Notice | null> {
    const { side } = this;
    if (side.busy() || !hasIncoming(side.status())) return null;
    let release: (() => void) | null = null;
    let held = false;
    const hold: Hold = (on) => {
      if (on === held) return;
      held = on;
      side.hold(on);
    };
    try {
      side.syncing(true);
      if (!(await side.settle()) || side.busy()) return null;
      release = await side.holdSaves();
      return await this.catchUpWhileSavesWait(start, hold);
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
  }

  private async catchUpWhileSavesWait(start: Start, hold: Hold): Promise<Notice | null> {
    const { side } = this;
    const now = this.current(start);
    if (!now || !hasIncoming(side.status())) return null;
    if (side.status().state === "behind") {
      const keep = this.keepFor(now);
      if (!keep) {
        this.offer(now.open);
        return null;
      }
      hold(mayGoFromScreen(keep, now.open));
      const brought = await answered(() => side.bringIn(keep));
      if (brought.result !== "diverged") return this.broughtIn(brought, now.open, start.asked);
    }
    const notice = await untilCurrent(() => this.combineOnce(start, hold));
    if (notice !== DESCRIBE_AGAIN) return notice;
    if (start.asked === "load") side.toast(LOAD_RACED);
    return null;
  }

  private current(start: Start): Current | null {
    const { side } = this;
    if (side.busy()) return null;
    const open = side.onScreen();
    if (!sameDraft(open, start.open)) {
      this.queued ??= "arrival";
      return null;
    }
    return {
      open,
      moment: this.momentOf(start.asked, start.fresh, open),
      unsaved: start.unsaved || side.unsaved(),
      typed: side.edits() !== start.edits,
    };
  }

  private momentOf(asked: Request, fresh: Fresh | null, open: OnScreen | null): Moment {
    return asked === "arrival" && fresh && this.stillFresh(fresh, open) ? fresh.moment : asked;
  }

  private stillFresh(fresh: Fresh, open: OnScreen | null): boolean {
    const { side } = this;
    return (
      fresh === this.fresh &&
      (fresh.moment === "launch" || side.focused()) &&
      sameDraft(fresh.draft, open) &&
      side.now() - fresh.at <= FRESH_MS &&
      side.edits() === fresh.edits
    );
  }

  private keepFor(current: Current): Keep | null {
    const { open, moment, typed } = current;
    if (!open) return KEEP_NOTHING;
    const status = this.side.status();
    const path = draftPath(open.folder, open.file);
    const listMatters = moment !== "load" && (open.inView || typed);
    if (listMatters && !status.incoming.includes(path)) return { kind: "draft", path };
    if (mayReplaceNow(current, open)) return KEEP_NOTHING;
    if (mayCloseNow(current) && status.deleted.includes(path))
      return { kind: "draftUnlessDeleted", path };
    return null;
  }

  private offer(open: OnScreen | null): void {
    if (open && this.side.focused()) this.side.banner(changedElsewhere(open.name));
  }

  private async combineOnce(
    start: Start,
    hold: Hold,
  ): Promise<Notice | null | typeof DESCRIBE_AGAIN> {
    const { side } = this;
    const described = await answered(() => side.describe());
    if (!combinable(described)) {
      this.nothingToCombine(described, start.asked);
      return null;
    }
    const plan = planFor(described, side.today());
    const now = this.current(start);
    if (!now) return null;
    const { open } = now;
    const fate = fateOnScreen(plan, now);
    const swaps = open !== null && fate !== null && replaces(fate);
    if (swaps && !mayReplaceNow(now, open) && !(fate.kind === "deleted" && mayCloseNow(now))) {
      this.offer(open);
      return null;
    }
    hold(swaps);
    const combined = await answered(() => side.combine(plan));
    if (combined.result === "stale") return DESCRIBE_AGAIN;
    if (combined.result !== "combined") {
      this.refusedOrFailed(combined, start.asked);
      return null;
    }
    return this.showArrival(combinedArrival(plan, combined), open, fate);
  }

  private nothingToCombine(described: Uncombinable, asked: Request): void {
    if (described.result === "upToDate") this.side.banner(null);
    else if (described.result !== "behind") this.refusedOrFailed(described, asked);
  }

  private refusedOrFailed(outcome: Refused | Failed, asked: Request): void {
    const { side } = this;
    if (outcome.result === "refused") side.banner(null);
    if (asked === "load") side.toast(outcome.reason);
  }

  private async broughtIn(
    brought: Exclude<BroughtIn, { readonly result: "diverged" }>,
    open: OnScreen | null,
    asked: Request,
  ): Promise<Notice | null> {
    const { side } = this;
    switch (brought.result) {
      case "updated": {
        const fate = open && fateOf(brought.changes, open.folder, open.file, brought.moves);
        return this.showArrival(broughtArrival(brought), open, fate);
      }
      case "held":
        if (open) side.banner(changedElsewhere(open.name));
        return null;
      case "refused":
      case "failed":
        this.refusedOrFailed(brought, asked);
        return null;
      case "upToDate":
        side.banner(null);
        return null;
    }
  }

  private async showArrival(
    arrival: Arrival,
    open: OnScreen | null,
    fate: Fate | null,
  ): Promise<Notice | null> {
    const { side } = this;
    side.banner(null);
    try {
      await side.arrived(arrival.changes, fate);
    } catch (error) {
      return { title: WINDOW_NOT_UPDATED, message: errorMessage(error) };
    }
    const deleted = fate?.kind === "deleted";
    if (open && deleted) side.toast(deletedElsewhere(fate.project ? open.project : open.name));
    const notice = arrival.notes && combinedMessage(arrival.notes);
    if (!notice && !deleted && side.focused() && arrival.changes.length > 0) side.toast(UPDATED);
    return notice;
  }
}

function hasIncoming(status: BackupStatus): boolean {
  return status.state === "behind" || status.state === "diverged";
}

function sameDraft(one: OnScreen | null, other: OnScreen | null): boolean {
  return one?.folder === other?.folder && one?.file === other?.file;
}

function mayReplaceNow({ moment, unsaved, typed }: Current, open: OnScreen): boolean {
  return !typed && (!open.inView || mayReplace(moment, unsaved));
}

function mayCloseNow({ unsaved, typed }: Current): boolean {
  return !typed && !unsaved;
}

function mayGoFromScreen(keep: Keep, open: OnScreen | null): boolean {
  return open !== null && keep.kind !== "draft";
}

function fateOnScreen(plan: Plan, { open, moment }: Current): Fate | null {
  if (!open) return null;
  const fate = fateUnder(plan, open.folder, open.file);
  return moment === "load" && fate.kind === "copied" ? GITHUBS_VERSION : fate;
}

async function answered<T>(ask: () => Promise<T>): Promise<T | Failed> {
  try {
    return await ask();
  } catch (error) {
    return { result: "failed", reason: errorMessage(error) };
  }
}
