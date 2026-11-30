/**
 * Combining both machines' changes (brief, "Saving and backup";
 * `src/core/combine.ts` for the rules, `src-tauri/src/sync.rs` for the
 * Rust side). The Rust side describes how the two histories differ, the
 * core makes the plan, and the Rust side applies it and records one commit
 * with both histories as parents. No DOM here.
 */
import {
  type Clash,
  combine,
  type Divergence,
  type LostRename,
  type Source,
} from "../core/combine.ts";
import type { BroughtIn, Change } from "./backup.ts";
import type { Fate } from "./sync.ts";

/** How the histories stand, as the Rust side describes them (`sync::Described`). */
export type Described =
  | { readonly result: "upToDate" }
  | { readonly result: "behind" }
  | {
      readonly result: "diverged";
      /** This machine's commit and GitHub's, which the plan names back. */
      readonly ours: string;
      readonly theirs: string;
      /** This machine's name, for its copies. */
      readonly host: string;
      readonly divergence: Divergence;
    }
  /** A combination that stopped part way, to finish as it was planned. */
  | { readonly result: "unfinished"; readonly plan: Plan }
  | { readonly result: "refused"; readonly reason: string }
  | { readonly result: "failed"; readonly reason: string };

/** What the page tells the writer once a plan is applied: the core's clashes and lost names. */
export interface Notes {
  readonly clashes: readonly Clash[];
  readonly renames: readonly LostRename[];
  /**
   * Drafts GitHub moved, as renaming them or their project moves them,
   * that this machine left as they were: each one's file before and after,
   * as `folder/drafts/file.tir`.
   */
  readonly moves?: readonly { readonly from: string; readonly to: string }[];
}

const DRAFT_PATH = /^([^/]+)\/drafts\/([^/]+\.tir)$/;

/** The drafts `divergence` shows GitHub moved, bytes and all, and this machine did not change. */
function moves(divergence: Divergence): { from: string; to: string }[] {
  const found: { from: string; to: string }[] = [];
  for (const gone of divergence.changes) {
    if (!DRAFT_PATH.test(gone.path) || gone.theirs !== null || gone.ours !== gone.base) continue;
    const arrivals = divergence.changes.filter(
      (each) =>
        DRAFT_PATH.test(each.path) &&
        each.base === null &&
        each.ours === null &&
        each.theirs === gone.base,
    );
    const folder = gone.path.slice(0, gone.path.indexOf("/"));
    const file = gone.path.slice(gone.path.lastIndexOf("/") + 1);
    const to =
      arrivals.find((each) => each.path.startsWith(`${folder}/`)) ??
      arrivals.find((each) => each.path.endsWith(`/drafts/${file}`)) ??
      arrivals[0];
    if (to) found.push({ from: gone.path, to: to.path });
  }
  return found;
}

/** A plan as the Rust side applies it (`sync::Plan`). */
export interface Plan {
  readonly ours: string;
  readonly theirs: string;
  readonly writes: readonly { readonly path: string; readonly source: Source }[];
  readonly notes: Notes;
  /** Why the page will not combine: backup pauses with it. */
  readonly refused?: string;
}

/** What came of applying a plan (`sync::Combined`). */
export type Combined =
  | { readonly result: "combined"; readonly changes: readonly Change[] }
  /** The library or GitHub's history moved on since it was described: describe it again. */
  | { readonly result: "stale" }
  | { readonly result: "refused"; readonly reason: string }
  | { readonly result: "failed"; readonly reason: string };

/** The plan for a described divergence, made on `day`; one that refuses when the core will not combine. */
export function planFor(described: Extract<Described, { result: "diverged" }>, day: Date): Plan {
  const { ours, theirs, host, divergence } = described;
  const combined = combine(divergence, host, day);
  if (!combined.ok) {
    return {
      ours,
      theirs,
      writes: [],
      notes: { clashes: [], renames: [] },
      refused: combined.reason,
    };
  }
  const { writes, clashes, renames } = combined.plan;
  return { ours, theirs, writes, notes: { clashes, renames, moves: moves(divergence) } };
}

/** What `plan` makes of the draft in `file` of the project in `folder`. */
export type PlannedFate =
  | Fate
  /** This machine's version, the one on screen, went to a copy beside GitHub's. */
  | { readonly kind: "copied"; readonly folder: string; readonly file: string };

export function fateUnder(plan: Plan, folder: string, file: string): PlannedFate {
  for (const clash of plan.notes.clashes) {
    if (clash.folder !== folder) continue;
    if (clash.kind === "project") return { kind: "moved", folder: clash.copyFolder, file };
    if (clash.file === file && clash.copyFile) {
      return { kind: "copied", folder: clash.copyFolder, file: clash.copyFile };
    }
  }
  const path = `${folder}/drafts/${file}`;
  const write = plan.writes.find((each) => each.path === path);
  if (!write) return { kind: "same" };
  if (write.source !== null) return { kind: "changed" };
  const moved = plan.notes.moves?.find((move) => move.from === path);
  const to = moved && DRAFT_PATH.exec(moved.to);
  if (to) return { kind: "moved", folder: to[1] as string, file: to[2] as string };
  const project = plan.writes.some(
    (each) => each.path === `${folder}/project.json` && each.source === null,
  );
  return { kind: "deleted", project };
}

/** Whether `fate` swaps out or closes the draft on screen, which waits for a moment nobody is in it. */
export function replaces(fate: PlannedFate): boolean {
  return fate.kind === "changed" || fate.kind === "deleted";
}

/** What bringing changes in at launch needs from the Rust side. */
export interface LaunchSide {
  describe(): Promise<Described>;
  /** Brings in what GitHub has; nothing is on screen yet to keep. */
  bringIn(): Promise<BroughtIn>;
  combine(plan: Plan): Promise<Combined>;
}

/**
 * Brings in, before the last draft opens, what GitHub has, or combines
 * both machines' changes, finishing first one that stopped part way: what
 * changed, and what to tell the writer; null when nothing came in.
 * Describing is local, so a combination left unfinished is finished even
 * when GitHub cannot be reached.
 */
export async function atLaunch(
  side: LaunchSide,
  day: Date,
): Promise<{ readonly changes: readonly Change[]; readonly notes: Notes | null } | null> {
  for (let attempt = 0; attempt < 3; attempt++) {
    const described = await side.describe();
    if (described.result === "behind") {
      const brought = await side.bringIn();
      if (brought.result === "updated") return { changes: brought.changes, notes: null };
      if (brought.result !== "diverged") return null;
      continue;
    }
    if (described.result !== "diverged" && described.result !== "unfinished") return null;
    const plan = described.result === "diverged" ? planFor(described, day) : described.plan;
    const combined = await side.combine(plan);
    if (combined.result === "combined") return { changes: combined.changes, notes: plan.notes };
    if (combined.result !== "stale") return null;
  }
  return null;
}
