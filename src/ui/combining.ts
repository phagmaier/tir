import {
  type Clash,
  combine,
  type Divergence,
  type DraftMove,
  type Source,
} from "../core/combine.ts";
import type { LostRename } from "../core/combine-project.ts";
import { draftAt, manifestPath } from "../core/project-file.ts";
import type { BroughtIn, Change, Failed, Refused } from "./backup.ts";

export type Described =
  | { readonly result: "upToDate" }
  | { readonly result: "behind" }
  | {
      readonly result: "diverged";
      readonly ours: string;
      readonly theirs: string;
      readonly host: string;
      readonly divergence: Divergence;
    }
  | { readonly result: "unfinished"; readonly plan: Plan }
  | Refused
  | Failed;

type Combinable = Extract<Described, { readonly result: "diverged" | "unfinished" }>;

export type Uncombinable = Exclude<Described, Combinable>;

type GuessedMove = Omit<DraftMove, "changed">;

export interface Notes {
  readonly clashes: readonly Clash[];
  readonly renames: readonly LostRename[];
  readonly moves?: readonly (DraftMove | GuessedMove)[];
}

export function provenMoves({ moves = [] }: Notes): readonly DraftMove[] {
  return moves.filter((move) => "changed" in move);
}

export interface Plan {
  readonly ours: string;
  readonly theirs: string;
  readonly writes: readonly { readonly path: string; readonly source: Source }[];
  readonly notes: Notes;
  readonly refused?: string;
}

export type Combined =
  | { readonly result: "combined"; readonly changes: readonly Change[] }
  | { readonly result: "stale" }
  | Refused
  | Failed;

export interface Arrival {
  readonly changes: readonly Change[];
  readonly moves: readonly DraftMove[];
  readonly notes: Notes | null;
}

const TRIES = 3;

export const DESCRIBE_AGAIN = Symbol("describe again");

type Again = typeof DESCRIBE_AGAIN;

export async function untilCurrent<T>(attempt: () => Promise<T | Again>): Promise<T | Again> {
  let outcome: T | Again = DESCRIBE_AGAIN;
  for (let tries = 0; tries < TRIES && outcome === DESCRIBE_AGAIN; tries++) {
    outcome = await attempt();
  }
  return outcome;
}

export function combinable(described: Described): described is Combinable {
  return described.result === "diverged" || described.result === "unfinished";
}

export function planFor(described: Combinable, day: Date): Plan {
  if (described.result === "unfinished") return described.plan;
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

export function broughtArrival({
  changes,
  moves,
}: Extract<BroughtIn, { readonly result: "updated" }>): Arrival {
  return { changes, moves, notes: null };
}

export function combinedArrival(
  { notes }: Plan,
  { changes }: Extract<Combined, { readonly result: "combined" }>,
): Arrival {
  return { changes, moves: provenMoves(notes), notes };
}

export function lastProjectAfterSync(last: string | null, arrival: Arrival | null): string | null {
  if (last === null || arrival === null) return last;
  const copy = arrival.notes?.clashes.find(
    (clash) => clash.kind === "project" && clash.folder === last,
  );
  if (copy) return copy.copyFolder;
  const manifest = manifestPath(last);
  if (!arrival.changes.some(({ path, after }) => path === manifest && after === null)) return last;
  const destinations = new Set<string>();
  for (const move of arrival.moves) {
    if (draftAt(move.from)?.folder !== last) continue;
    const to = draftAt(move.to)?.folder;
    if (to) destinations.add(to);
  }
  const [only] = destinations;
  return destinations.size === 1 && only !== undefined ? only : last;
}

export interface LaunchSide {
  describe(): Promise<Described>;
  bringIn(): Promise<BroughtIn>;
  combine(plan: Plan): Promise<Combined>;
}

export async function atLaunch(side: LaunchSide, day: Date): Promise<Arrival | null> {
  const arrival = await untilCurrent(async () => {
    const described = await side.describe();
    if (described.result === "behind") return broughtAtLaunch(await side.bringIn());
    if (!combinable(described)) return null;
    const plan = planFor(described, day);
    return combinedAtLaunch(plan, await side.combine(plan));
  });
  return arrival === DESCRIBE_AGAIN ? null : arrival;
}

function broughtAtLaunch(brought: BroughtIn): Arrival | null | Again {
  if (brought.result === "updated") return broughtArrival(brought);
  return brought.result === "diverged" ? DESCRIBE_AGAIN : null;
}

function combinedAtLaunch(plan: Plan, combined: Combined): Arrival | null | Again {
  if (combined.result === "combined") return combinedArrival(plan, combined);
  return combined.result === "stale" ? DESCRIBE_AGAIN : null;
}
