import type { DraftInfo, ProjectInfo } from "./model.ts";

export interface Sides<T> {
  readonly base: T;
  readonly ours: T;
  readonly theirs: T;
}

export type ProjectSides = Sides<ProjectInfo | null>;

export interface DraftEdits {
  readonly ours: ReadonlySet<string>;
  readonly theirs: ReadonlySet<string>;
}

export interface Copy {
  readonly of: string;
  readonly file: string;
  readonly name: string;
  readonly id?: string;
}

export interface LostRename {
  readonly kind: "draft" | "project";
  readonly kept: string;
  readonly lost: string;
}

interface CombinedProject {
  readonly project: ProjectInfo | null;
  readonly renames: readonly LostRename[];
}

interface Names extends Sides<string | undefined> {
  readonly ours: string;
  readonly theirs: string;
}

export function keptSide<T>({ base, ours, theirs }: Sides<T>): "ours" | "theirs" | "both" {
  if (theirs === base || ours === theirs) return "ours";
  if (ours === base) return "theirs";
  return "both";
}

export function combineProject(
  sides: ProjectSides,
  edits: DraftEdits,
  copies: readonly Copy[],
): CombinedProject {
  const renames: LostRename[] = [];
  const pickName = (kind: LostRename["kind"], names: Names): string => {
    const side = keptSide(names);
    if (side === "both") renames.push({ kind, kept: names.ours, lost: names.theirs });
    return side === "theirs" ? names.theirs : names.ours;
  };
  const clashed = new Set(copies.map((copy) => copy.of));
  const combinedDraft = (file: string): DraftInfo => {
    const { base, ours, theirs } = listings(sides, file);
    if (theirs && clashed.has(file)) return theirs;
    if (!ours || !theirs) return (ours ?? theirs) as DraftInfo;
    const ids = { base: base?.id, ours: ours.id, theirs: theirs.id };
    const identity = keptSide(ids) === "theirs" ? theirs : ours;
    const names = { base: base?.name, ours: ours.name, theirs: theirs.name };
    return { ...identity, name: pickName("draft", names) };
  };
  const drafts = stillListed(sides, edits).flatMap((listed) => [
    combinedDraft(listed),
    ...copies
      .filter((copy) => copy.of === listed)
      .map(({ name, file, id }) => ({ name, file, ...(id === undefined ? {} : { id }) })),
  ]);
  const { base, ours, theirs } = sides;
  const either = ours ?? theirs;
  if (drafts.length === 0 || !either) return { project: null, renames };
  const name =
    ours && theirs
      ? pickName("project", { base: base?.name, ours: ours.name, theirs: theirs.name })
      : either.name;
  const activeDraft = activeDraftOf(sides, copies, drafts);
  const id = projectId(sides);
  if (id === undefined) return { project: { name, drafts, activeDraft }, renames };
  return {
    project: {
      id,
      name,
      drafts: oneFilePerIdentity(drafts, theirs),
      activeDraft,
    },
    renames,
  };
}

function projectId({ base, ours, theirs }: ProjectSides): string | undefined {
  if (!ours || !theirs) return (ours ?? theirs)?.id;
  const ids = { base: base?.id, ours: ours.id, theirs: theirs.id };
  return keptSide(ids) === "theirs" ? theirs.id : ours.id;
}

export function combinedCover({ base, ours, theirs }: ProjectSides): Pick<ProjectInfo, "cover"> {
  const covers = { base: base?.cover, ours: ours?.cover, theirs: theirs?.cover };
  const takesTheirs = !ours || (theirs !== null && keptSide(covers) === "theirs");
  const cover = takesTheirs ? covers.theirs : covers.ours;
  return cover === undefined ? {} : { cover };
}

export function listings(sides: ProjectSides, file: string): Sides<DraftInfo | undefined> {
  const listing = (project: ProjectInfo | null) =>
    project?.drafts.find((draft) => draft.file === file);
  return { base: listing(sides.base), ours: listing(sides.ours), theirs: listing(sides.theirs) };
}

function stillListed(sides: ProjectSides, edits: DraftEdits): string[] {
  const listed = [...(sides.ours?.drafts ?? []), ...(sides.theirs?.drafts ?? [])];
  return [...new Set(listed.map((draft) => draft.file))].filter((file) => {
    const { base, ours, theirs } = listings(sides, file);
    if (ours && theirs) return true;
    return !base || (ours ? edits.ours : edits.theirs).has(file);
  });
}

function activeDraftOf(
  sides: ProjectSides,
  copies: readonly Copy[],
  drafts: readonly DraftInfo[],
): string {
  const files = new Set(drafts.map((draft) => draft.file));
  const candidates = [
    chosenDraft(sides, copies),
    sides.theirs?.activeDraft,
    sides.ours?.activeDraft,
  ];
  const listed = candidates.find((file): file is string => file !== undefined && files.has(file));
  return listed ?? (drafts[0] as DraftInfo).file;
}

function chosenDraft(
  { base, ours, theirs }: ProjectSides,
  copies: readonly Copy[],
): string | undefined {
  if (base && ours && theirs) {
    const active = { base: base.activeDraft, ours: ours.activeDraft, theirs: theirs.activeDraft };
    if (keptSide(active) === "theirs") return theirs.activeDraft;
  }
  if (!ours) return theirs?.activeDraft;
  return copies.find((copy) => copy.of === ours.activeDraft)?.file ?? ours.activeDraft;
}

function oneFilePerIdentity(drafts: readonly DraftInfo[], theirs: ProjectInfo | null): DraftInfo[] {
  const files = new Set(drafts.map((draft) => draft.file));
  const theirFiles = new Map(theirs?.drafts.map((draft) => [draft.id, draft.file]));
  const keepsIdentity = ({ id, file }: DraftInfo) => {
    const theirFile = theirFiles.get(id);
    return theirFile === file || theirFile === undefined || !files.has(theirFile);
  };
  const used = new Set(drafts.flatMap(({ id }) => (id === undefined ? [] : [id])));
  const kept = new Set<string>();
  return drafts.map((draft) => {
    if (draft.id !== undefined && !kept.has(draft.id) && keepsIdentity(draft)) {
      kept.add(draft.id);
      return draft;
    }
    let id = `combined-file:${draft.file}`;
    while (used.has(id)) id = `${id}:copy`;
    used.add(id);
    return { ...draft, id };
  });
}
