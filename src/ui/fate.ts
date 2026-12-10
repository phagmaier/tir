import type { DraftMove } from "../core/combine.ts";
import { type DraftLocation, draftAt, draftPath, manifestPath } from "../core/project-file.ts";
import type { Change } from "./backup.ts";
import { type Plan, provenMoves } from "./combining.ts";

export type Fate =
  | { readonly kind: "same" }
  | { readonly kind: "changed"; readonly at?: DraftLocation }
  | ({ readonly kind: "moved" } & DraftLocation)
  | ({ readonly kind: "copied" } & DraftLocation)
  | { readonly kind: "deleted"; readonly project: boolean };

export function fateOf(
  changes: readonly Change[],
  folder: string,
  file: string,
  moves?: readonly DraftMove[],
): Fate {
  const after = (path: string) => changes.find((change) => change.path === path)?.after;
  return fateBy(after, { folder, file }, moves);
}

export function fateUnder(plan: Plan, folder: string, file: string): Fate {
  for (const clash of plan.notes.clashes) {
    if (clash.folder !== folder) continue;
    if (clash.kind === "project") return { kind: "moved", folder: clash.copyFolder, file };
    if (clash.file === file && clash.copyFile) {
      return { kind: "copied", folder: clash.copyFolder, file: clash.copyFile };
    }
  }
  const after = (path: string) => plan.writes.find((write) => write.path === path)?.source;
  return fateBy(after, { folder, file }, provenMoves(plan.notes));
}

export function replaces(fate: Fate): boolean {
  return fate.kind === "changed" || fate.kind === "deleted";
}

function fateBy(
  after: (path: string) => unknown,
  { folder, file }: DraftLocation,
  moves: readonly DraftMove[] | undefined,
): Fate {
  const path = draftPath(folder, file);
  const draft = after(path);
  if (draft === undefined) return { kind: "same" };
  if (draft !== null) return { kind: "changed" };
  return movedTo(path, moves) ?? { kind: "deleted", project: after(manifestPath(folder)) === null };
}

function movedTo(path: string, moves: readonly DraftMove[] | undefined): Fate | undefined {
  const move = moves?.find((each) => each.from === path);
  const to = move && draftAt(move.to);
  if (!to) return undefined;
  return move.changed ? { kind: "changed", at: to } : { kind: "moved", ...to };
}
