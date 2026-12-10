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
  type DraftMove,
  type Source,
} from "../core/combine.ts";
import type { LostRename } from "../core/combine-project.ts";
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
  /** Remote draft moves proven by their project and draft identities. */
  readonly moves?: readonly DraftMove[];
}

const DRAFT_PATH = /^([^/]+)\/drafts\/([^/]+\.tir)$/;

/** Follows a proven move, or reloads at its destination when the bytes changed as well. */
export function movedFate(path: string, moves?: readonly DraftMove[]): Fate | undefined {
  const move = moves?.find((each) => each.from === path && typeof each.changed === "boolean");
  const to = move && DRAFT_PATH.exec(move.to);
  if (!move || !to) return undefined;
  const at = { folder: to[1] as string, file: to[2] as string };
  return move.changed ? { kind: "changed", at } : { kind: "moved", ...at };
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
  const { moves } = divergence;
  return { ours, theirs, writes, notes: { clashes, renames, ...(moves ? { moves } : {}) } };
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
  const moved = movedFate(path, plan.notes.moves);
  if (moved) return moved;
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

export interface LaunchUpdate {
  readonly changes: readonly Change[];
  readonly moves: readonly DraftMove[];
  readonly notes: Notes | null;
}

/** The same project after reconciling the library before the editor mounts. */
export function lastProjectAfterSync(
  last: string | null,
  update: LaunchUpdate | null,
): string | null {
  if (last === null || update === null) return last;
  const copy = update.notes?.clashes.find(
    (clash) => clash.kind === "project" && clash.folder === last,
  );
  if (copy) return copy.copyFolder;
  if (
    !update.changes.some(({ path, after }) => path === `${last}/project.json` && after === null)
  ) {
    return last;
  }
  const destinations = new Set<string>();
  for (const move of update.moves) {
    if (typeof move.changed !== "boolean" || DRAFT_PATH.exec(move.from)?.[1] !== last) continue;
    const to = DRAFT_PATH.exec(move.to)?.[1];
    if (to) destinations.add(to);
  }
  if (destinations.size === 1) return destinations.values().next().value ?? last;
  return last;
}

/**
 * Brings in, before the last draft opens, what GitHub has, or combines
 * both machines' changes, finishing first one that stopped part way: what
 * changed, and what to tell the writer; null when nothing came in.
 * Describing is local, so a combination left unfinished is finished even
 * when GitHub cannot be reached.
 */
export async function atLaunch(side: LaunchSide, day: Date): Promise<LaunchUpdate | null> {
  for (let attempt = 0; attempt < 3; attempt++) {
    const described = await side.describe();
    if (described.result === "behind") {
      const brought = await side.bringIn();
      if (brought.result === "updated") {
        return { changes: brought.changes, moves: brought.moves, notes: null };
      }
      if (brought.result !== "diverged") return null;
      continue;
    }
    if (described.result !== "diverged" && described.result !== "unfinished") return null;
    const plan = described.result === "diverged" ? planFor(described, day) : described.plan;
    const combined = await side.combine(plan);
    if (combined.result === "combined") {
      return { changes: combined.changes, moves: plan.notes.moves ?? [], notes: plan.notes };
    }
    if (combined.result !== "stale") return null;
  }
  return null;
}
