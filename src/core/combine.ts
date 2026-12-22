import {
  type Copy,
  combinedCover,
  combineProject,
  type DraftEdits,
  keptSide,
  type LostRename,
  listings,
  type ProjectSides,
  type Sides,
} from "./combine-project.ts";
import { safeName, uniqueName } from "./file-names.ts";
import type { ProjectInfo } from "./model.ts";
import {
  COPY_EXTENSION,
  copyOf,
  DICTIONARY,
  DRAFT_EXTENSION,
  draftAt,
  draftPath,
  manifestPath,
  projectFolder,
  readProject,
  withProjectIdentities,
  writeProject,
} from "./project-file.ts";

type Texts = Sides<string | null>;

interface PathSides extends Sides<string | null> {
  readonly path: string;
}

export interface Divergence {
  readonly changes: readonly PathSides[];
  readonly texts: Readonly<Record<string, Texts>>;
  readonly files: Readonly<Record<string, readonly string[]>>;
  readonly names: readonly string[];
  readonly moves?: readonly DraftMove[];
}

export interface DraftMove {
  readonly from: string;
  readonly to: string;
  readonly changed: boolean;
}

export type Source =
  | { readonly side: "ours" | "theirs"; readonly path: string; readonly optional?: boolean }
  | { readonly text: string }
  | null;

interface Write {
  readonly path: string;
  readonly source: Source;
}

export interface Clash {
  readonly kind: "draft" | "project";
  readonly folder: string;
  readonly file: string | null;
  readonly name: string;
  readonly copyFolder: string;
  readonly copyFile: string | null;
  readonly copyName: string;
}

interface Plan {
  readonly writes: readonly Write[];
  readonly clashes: readonly Clash[];
  readonly renames: readonly LostRename[];
}

interface Refused {
  readonly ok: false;
  readonly reason: string;
}

type Combined = { readonly ok: true; readonly plan: Plan } | Refused;

interface Projects extends ProjectSides {
  readonly identified: boolean;
}

interface Folder {
  readonly name: string;
  readonly changes: readonly PathSides[];
  readonly projects: Projects;
  readonly entries: string[];
}

const DAY = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric" });
const NO_TEXTS: Texts = { base: null, ours: null, theirs: null };
const SIDES = ["base", "ours", "theirs"] as const;

export function combine(divergence: Divergence, host: string, day: Date): Combined {
  const combining = new Combining(divergence, ` (from ${host}, ${DAY.format(day)})`);
  const byFolder = Map.groupBy(divergence.changes, (change) => folderOf(change.path));
  for (const change of byFolder.get(null) ?? []) {
    const refused = combining.rootFile(change);
    if (refused) return refused;
  }
  const folders: Folder[] = [];
  for (const [name, changes] of byFolder) {
    if (name === null) continue;
    const read = readProjects(name, divergence.texts[manifestPath(name)] ?? NO_TEXTS);
    if (!read.ok) return read;
    const entries = [...(divergence.files[name] ?? [])];
    folders.push({ name, changes, projects: read.projects, entries });
  }
  for (const folder of folders) combining.folder(folder, folders);
  return { ok: true, plan: combining.plan() };
}

class Combining {
  private readonly writes = new Map<string, Source>();
  private readonly clashes: Clash[] = [];
  private readonly renames: LostRename[] = [];
  private readonly divergence: Divergence;
  private readonly changes: ReadonlyMap<string, PathSides>;
  private readonly taken: string[];
  private readonly copySuffix: string;

  constructor(divergence: Divergence, copySuffix: string) {
    this.divergence = divergence;
    this.changes = new Map(divergence.changes.map((change) => [change.path, change]));
    this.taken = [...divergence.names];
    this.copySuffix = copySuffix;
  }

  plan(): Plan {
    const writes = [...this.writes].map(([path, source]) => ({ path, source }));
    return { writes, clashes: this.clashes, renames: this.renames };
  }

  rootFile(change: PathSides): Refused | null {
    const side = keptVersion(change);
    if (side === "theirs") this.take(change);
    if (side !== "both") return null;
    const texts = this.divergence.texts[change.path];
    if (change.path !== DICTIONARY || texts?.ours == null || texts.theirs == null) {
      return {
        ok: false,
        reason: `Both computers changed “${change.path}”, so Tir brings nothing in. Make them the same on both, then resume backup.`,
      };
    }
    this.writes.set(change.path, { text: unionWords(texts.ours, texts.theirs) });
    return null;
  }

  folder(folder: Folder, folders: readonly Folder[]): void {
    const { base, ours, theirs } = folder.projects;
    if (base === null && ours && theirs && !sameButForCover(folder, { ours, theirs })) {
      this.keepBothProjects(folder, { ours, theirs }, folders);
    } else {
      this.combineFolder(folder, folders);
    }
  }

  private keepBothProjects(
    folder: Folder,
    { ours, theirs }: Omit<Sides<ProjectInfo>, "base">,
    folders: readonly Folder[],
  ): void {
    const name = numbered(ours.name, [theirs.name, ...this.taken]);
    const to = projectFolder(name, this.taken);
    this.taken.push(to);
    for (const change of folder.changes) {
      if (change.ours !== null && change.path !== manifestPath(folder.name)) {
        const path = `${to}${change.path.slice(folder.name.length)}`;
        this.writes.set(path, { side: "ours", path: change.path });
      }
      this.take(change);
    }
    const copy = withItsCover({ ...ours, name }, folder, folders);
    this.writes.set(manifestPath(to), { text: writeProject(copy) });
    const kept = withItsCover(theirs, folder, folders, "theirs");
    if (kept.cover !== theirs.cover) {
      this.writes.set(manifestPath(folder.name), { text: writeProject(kept) });
    }
    this.clashes.push({
      kind: "project",
      folder: folder.name,
      file: null,
      name: theirs.name,
      copyFolder: to,
      copyFile: null,
      copyName: name,
    });
  }

  private combineFolder(folder: Folder, folders: readonly Folder[]): void {
    const copies: Copy[] = [];
    for (const change of folder.changes) {
      const file = draftAt(change.path)?.file;
      if (file === undefined) continue;
      const side = keptVersion(change);
      if (side === "theirs") this.takeDraft(change);
      if (side === "both") copies.push(this.keepBothDrafts(folder, file, change));
    }
    this.takeCopiesOfUnchangedDrafts(folder);
    const combined = combineProject(folder.projects, draftEdits(folder.changes), copies);
    this.renames.push(...combined.renames);
    const text = combined.project && writeProject(withItsCover(combined.project, folder, folders));
    if (text !== (this.divergence.texts[manifestPath(folder.name)] ?? NO_TEXTS).ours) {
      this.writes.set(manifestPath(folder.name), text === null ? null : { text });
    }
  }

  private keepBothDrafts(folder: Folder, file: string, change: PathSides): Copy {
    const { identified } = folder.projects;
    const listed = listings(folder.projects, file);
    const ourName = listed.ours?.name ?? file.slice(0, -DRAFT_EXTENSION.length);
    const copy = this.nameCopy(folder, ourName);
    const copied = draftPath(folder.name, copy.file);
    this.writes.set(copied, { side: "ours", path: change.path });
    this.writes.set(copyOf(copied), {
      side: "ours",
      path: copyOf(change.path),
      optional: true,
    });
    this.takeDraft(change);
    this.clashes.push({
      kind: "draft",
      folder: folder.name,
      file,
      name: listed.theirs?.name ?? ourName,
      copyFolder: folder.name,
      copyFile: copy.file,
      copyName: copy.name,
    });
    if (!identified) return { of: file, ...copy };
    return { of: file, ...copy, id: `combined-draft:${copied}:${change.ours}` };
  }

  private nameCopy(folder: Folder, name: string): { file: string; name: string } {
    const wanted = name + this.copySuffix;
    const stem = uniqueName(wanted, folder.entries, [DRAFT_EXTENSION, COPY_EXTENSION]);
    const file = stem + DRAFT_EXTENSION;
    folder.entries.push(file, copyOf(file));
    return { file, name: stem === safeName(wanted) ? wanted : stem };
  }

  private takeCopiesOfUnchangedDrafts(folder: Folder): void {
    for (const change of folder.changes) {
      if (!change.path.endsWith(COPY_EXTENSION)) continue;
      const draft = change.path.slice(0, -COPY_EXTENSION.length) + DRAFT_EXTENSION;
      if (!this.changes.has(draft) && change.ours === change.base) this.take(change);
    }
  }

  private takeDraft(change: PathSides): void {
    this.take(change);
    const copy = this.changes.get(copyOf(change.path));
    if (copy) this.take(copy);
  }

  private take({ path, ours, theirs }: PathSides): void {
    if (theirs !== ours) this.writes.set(path, theirs === null ? null : { side: "theirs", path });
  }
}

function sameButForCover(
  { name, changes }: Folder,
  { ours, theirs }: Omit<Sides<ProjectInfo>, "base">,
): boolean {
  const differing = changes.filter((change) => change.ours !== change.theirs);
  if (differing.length === 0) return true;
  if (differing.some(({ path }) => path !== manifestPath(name))) return false;
  const cover = ours.cover ?? theirs.cover;
  if (cover === undefined) return false;
  return writeProject({ ...ours, cover }) === writeProject({ ...theirs, cover });
}

function withItsCover(
  project: ProjectInfo,
  folder: Folder,
  folders: readonly Folder[],
  preferred: "ours" | "theirs" = "ours",
): ProjectInfo {
  if (project.id === undefined) return project;
  const listed = (side: keyof ProjectSides) =>
    folders.flatMap(({ projects }) => (projects[side]?.id === project.id ? [projects[side]] : []));
  const copied = SIDES.some((side) => listed(side).length > 1);
  const onSide = (side: keyof ProjectSides): ProjectInfo | null => {
    const here = folder.projects[side];
    if (here?.id === project.id) return here;
    return copied ? null : (listed(side)[0] ?? null);
  };
  const other = preferred === "ours" ? "theirs" : "ours";
  const sides = { base: onSide("base"), ours: onSide(preferred), theirs: onSide(other) };
  return { ...project, ...combinedCover(sides) };
}

function keptVersion(change: PathSides): "ours" | "theirs" | "both" {
  const side = keptSide(change);
  if (side !== "both") return side;
  if (change.ours === null) return "theirs";
  if (change.theirs === null) return "ours";
  return "both";
}

function readProjects(
  folder: string,
  texts: Texts,
): { readonly ok: true; readonly projects: Projects } | Refused {
  const read: Record<keyof Texts, ProjectInfo | null> = { base: null, ours: null, theirs: null };
  for (const side of SIDES) {
    const text = texts[side];
    if (text === null) continue;
    const result = readProject(text);
    if (!result.ok)
      return { ok: false, reason: `Tir couldn’t combine “${folder}”: ${result.error}` };
    read[side] = result.project;
  }
  const identified = SIDES.some((side) => read[side]?.id !== undefined);
  const prepared = (project: ProjectInfo | null) =>
    project && identified ? withProjectIdentities(project, folder) : project;
  return {
    ok: true,
    projects: {
      base: prepared(read.base),
      ours: prepared(read.ours),
      theirs: prepared(read.theirs),
      identified,
    },
  };
}

function draftEdits(changes: readonly PathSides[]): DraftEdits {
  const edits = { ours: new Set<string>(), theirs: new Set<string>() };
  for (const change of changes) {
    const file = draftAt(change.path)?.file;
    if (file === undefined) continue;
    if (change.ours !== change.base && change.ours !== null) edits.ours.add(file);
    if (change.theirs !== change.base && change.theirs !== null) edits.theirs.add(file);
  }
  return edits;
}

function folderOf(path: string): string | null {
  const slash = path.indexOf("/");
  return slash < 0 ? null : path.slice(0, slash);
}

function numbered(name: string, taken: readonly string[]): string {
  const names = new Set(taken.map((each) => each.normalize("NFC")));
  if (!names.has(name.normalize("NFC"))) return name;
  for (let n = 2; ; n++) {
    const next = `${name} ${n}`;
    if (!names.has(next.normalize("NFC"))) return next;
  }
}

function unionWords(ours: string, theirs: string): string {
  const lines = ours.split(/\r?\n/);
  if (lines.at(-1) === "") lines.pop();
  const have = new Set(lines.map((line) => line.trim()));
  for (const line of theirs.split(/\r?\n/)) {
    const word = line.trim();
    if (word && !have.has(word)) {
      have.add(word);
      lines.push(word);
    }
  }
  return lines.length ? `${lines.join("\n")}\n` : "";
}
