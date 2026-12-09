/**
 * Combining two machines' changes to the library (brief, "Saving and
 * backup"; architecture, "Backup"). When both have changed it since they
 * last agreed, `base`, each file is taken from the side that changed it,
 * `ours` (this machine) or `theirs` (GitHub's). Tir never merges a draft's
 * text: a draft both changed is kept twice, GitHub's version under its own
 * name and this machine's as a copy beside it; a project both made under
 * the same folder is kept twice too. Project files are combined field by
 * field, and the dictionary keeps every word either has. Nothing here
 * reads or writes a file: the Rust side describes the divergence and
 * applies the plan (`src-tauri/src/sync.rs`).
 */
import { safeName, uniqueName } from "./file-names.ts";
import type { DraftInfo, ProjectInfo } from "./model.ts";
import {
  COPY_EXTENSION,
  copyOf,
  DICTIONARY,
  DRAFT_EXTENSION,
  projectFolder,
  readProject,
  withProjectIdentities,
  writeProject,
} from "./project-file.ts";

/** A path either side changed, with its blob at the base and on each side; null where absent. */
export interface PathSides {
  readonly path: string;
  readonly base: string | null;
  readonly ours: string | null;
  readonly theirs: string | null;
}

/** A small file's text at the base and on each side; null where absent. */
export interface Texts {
  readonly base: string | null;
  readonly ours: string | null;
  readonly theirs: string | null;
}

/** How the two sides differ, as the Rust side describes it. */
export interface Divergence {
  readonly changes: readonly PathSides[];
  /** The project file of every project folder either side changed, and the dictionary when both did. */
  readonly texts: Readonly<Record<string, Texts>>;
  /** The entries of those projects' `drafts` folders, on either side or on disk. */
  readonly files: Readonly<Record<string, readonly string[]>>;
  /** The library's entries, on either side or on disk. */
  readonly names: readonly string[];
  /** Remote relocations proven by manifest identities, supplied by the Git boundary. */
  readonly moves?: readonly DraftMove[];
}

export interface DraftMove {
  readonly from: string;
  readonly to: string;
  readonly changed: boolean;
}

/** What a path holds once combined: a side's file, a text made here, or nothing. */
export type Source =
  | { readonly side: "ours" | "theirs"; readonly path: string; readonly optional?: boolean }
  | { readonly text: string }
  | null;

/** One path whose combined content differs from this machine's. */
export interface Write {
  readonly path: string;
  readonly source: Source;
}

/** A draft, or a project, both machines changed differently: kept twice. */
export interface Clash {
  readonly kind: "draft" | "project";
  /** Its project's folder, and for a draft its file, as GitHub's version keeps them. */
  readonly folder: string;
  readonly file: string | null;
  /** The name both had, which GitHub's keeps. */
  readonly name: string;
  /** Where this machine's version went: its copy's file, or its project's new folder, and name. */
  readonly copyFolder: string;
  readonly copyFile: string | null;
  readonly copyName: string;
}

/** A name both machines changed differently, where this machine's was kept. */
export interface LostRename {
  readonly kind: "draft" | "project";
  readonly kept: string;
  readonly lost: string;
}

export interface Plan {
  readonly writes: readonly Write[];
  readonly clashes: readonly Clash[];
  readonly renames: readonly LostRename[];
}

export type Combined =
  | { readonly ok: true; readonly plan: Plan }
  | { readonly ok: false; readonly reason: string };

const DAY = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric" });

/**
 * The name of this machine's version of a draft both changed: "First
 * Draft (from nix-laptop, Nov 29)", from this machine's `host` on `day`.
 */
export function copyName(name: string, host: string, day: Date): string {
  return `${name} (from ${host}, ${DAY.format(day)})`;
}

/**
 * The dictionary with every word either side has: this machine's lines as
 * they are, then GitHub's words it lacks, in GitHub's order, each on a
 * line of its own, as Tir's dictionary writer adds them (`library.rs`).
 */
export function unionWords(ours: string, theirs: string): string {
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

/** What the two sides did to one draft's file. */
export interface DraftEdits {
  /** The draft files whose bytes this machine, or GitHub, changed or added since the base. */
  readonly ours: ReadonlySet<string>;
  readonly theirs: ReadonlySet<string>;
}

/** A copy made of this machine's version of the draft in `of`. */
export interface Copy {
  readonly of: string;
  readonly file: string;
  readonly name: string;
  readonly id?: string;
}

/** The combined project, or null when no draft is left; with any name this machine's beat. */
export interface CombinedProject {
  readonly project: ProjectInfo | null;
  readonly renames: readonly LostRename[];
}

/**
 * Picks a name both may have changed from `base`: the one side's change,
 * or this machine's when both changed it differently, which `lost` notes.
 */
function pickName(
  base: string | undefined,
  ours: string,
  theirs: string,
  lost: (kept: string, lost: string) => void,
): string {
  if (ours === theirs || theirs === base) return ours;
  if (ours === base) return theirs;
  lost(ours, theirs);
  return ours;
}

/**
 * The project file once combined, from its base and each side's (null
 * where a side has none, as when it deleted the project). The drafts are
 * every draft either side lists, less those one side removed and the
 * other did not edit; each clash `copies` adds a draft after its original.
 * Names follow `pickName`. The active draft is one side's change, else
 * this machine's, and its copy when it was this machine's and clashed.
 */
export function combineProject(
  base: ProjectInfo | null,
  ours: ProjectInfo | null,
  theirs: ProjectInfo | null,
  edits: DraftEdits,
  copies: readonly Copy[] = [],
): CombinedProject {
  const renames: LostRename[] = [];
  const inList = (project: ProjectInfo | null, file: string) =>
    project?.drafts.find((draft) => draft.file === file);
  const keep = (file: string): boolean => {
    const [b, o, t] = [inList(base, file), inList(ours, file), inList(theirs, file)];
    if (o && t) return true;
    // Added on one side, or removed on the other and edited here, or the reverse.
    if (o) return !b || edits.ours.has(file);
    if (t) return !b || edits.theirs.has(file);
    return false;
  };
  const clashed = new Set(copies.map((copy) => copy.of));
  const named = (file: string): DraftInfo => {
    const [b, o, t] = [inList(base, file), inList(ours, file), inList(theirs, file)];
    // GitHub's version keeps its name; this machine's is the copy's.
    if (t && clashed.has(file)) return t;
    if (o && t) {
      const name = pickName(b?.name, o.name, t.name, (kept, lost) =>
        renames.push({ kind: "draft", kept, lost }),
      );
      const identity = o.id === b?.id ? t : o;
      return { ...identity, name };
    }
    return (o ?? t) as DraftInfo;
  };
  const order: string[] = [];
  for (const project of [ours, theirs]) {
    for (const { file } of project?.drafts ?? []) if (!order.includes(file)) order.push(file);
  }
  const drafts: DraftInfo[] = [];
  for (const file of order.filter(keep)) {
    drafts.push(named(file));
    for (const copy of copies) {
      if (copy.of === file) {
        const { name, file, id } = copy;
        drafts.push({ name, file, ...(id === undefined ? {} : { id }) });
      }
    }
  }
  const first = drafts[0];
  const either = ours ?? theirs;
  if (!first || !either) return { project: null, renames };
  const name =
    ours && theirs
      ? pickName(base?.name, ours.name, theirs.name, (kept, lost) =>
          renames.push({ kind: "project", kept, lost }),
        )
      : either.name;
  // This machine's choice, unless only GitHub changed it; this machine's
  // draft that clashed is the copy, which stays on screen here.
  const theirsOnly =
    !!base &&
    !!ours &&
    !!theirs &&
    ours.activeDraft === base.activeDraft &&
    theirs.activeDraft !== base.activeDraft;
  let active = theirsOnly ? (theirs as ProjectInfo).activeDraft : either.activeDraft;
  if (!theirsOnly && ours) active = copies.find((copy) => copy.of === active)?.file ?? active;
  const files = new Set(drafts.map((draft) => draft.file));
  if (!files.has(active)) {
    active =
      [theirs?.activeDraft, ours?.activeDraft].find((file) => file && files.has(file)) ??
      first.file;
  }
  const id = ours?.id ?? theirs?.id;
  if (id === undefined) return { project: { name, drafts, activeDraft: active }, renames };
  // An edit on one side and a move on the other can leave two files for
  // one draft. Keep the remote identity with its current path.
  const remotePaths = new Map(theirs?.drafts.map((draft) => [draft.id, draft.file]));
  const used = new Set(drafts.flatMap(({ id }) => (id === undefined ? [] : [id])));
  const kept = new Set<string>();
  const identified = drafts.map((draft) => {
    const remote = remotePaths.get(draft.id);
    if (
      draft.id !== undefined &&
      (remote === draft.file || !files.has(remote ?? "")) &&
      !kept.has(draft.id)
    ) {
      kept.add(draft.id);
      return draft;
    }
    let id = `combined-file:${draft.file}`;
    while (used.has(id)) id = `${id}:copy`;
    used.add(id);
    return { ...draft, id };
  });
  return { project: { id, name, drafts: identified, activeDraft: active }, renames };
}

const DRAFT = /^([^/]+)\/drafts\/([^/]+)$/;

/** The project folder a library path belongs to, or null for one at the library's top. */
function folderOf(path: string): string | null {
  const slash = path.indexOf("/");
  return slash < 0 ? null : path.slice(0, slash);
}

const changed = (side: string | null, base: string | null) => side !== base;

/**
 * Combines `divergence` into the writes that turn this machine's library
 * into the combined one, with the clashes and lost names to tell the
 * writer of; or why Tir will not, such as a project file it cannot read.
 * This machine's copies are named for `host` on `day` (`copyName`).
 */
export function combine(divergence: Divergence, host: string, day: Date): Combined {
  const writes = new Map<string, Source>();
  const clashes: Clash[] = [];
  const renames: LostRename[] = [];
  const byPath = new Map(divergence.changes.map((change) => [change.path, change]));
  const take = (path: string, change: PathSides) => {
    if (change.theirs !== change.ours) {
      writes.set(path, change.theirs === null ? null : { side: "theirs", path });
    }
  };
  const folders = new Map<string, PathSides[]>();
  for (const change of divergence.changes) {
    const folder = folderOf(change.path);
    if (folder === null) {
      const top = topFile(change, divergence.texts[change.path]);
      if (!top.ok) return top;
      if (top.source !== undefined) writes.set(change.path, top.source);
      continue;
    }
    folders.set(folder, [...(folders.get(folder) ?? []), change]);
  }
  const taken = [...divergence.names];
  for (const [folder, changes] of folders) {
    const texts = divergence.texts[`${folder}/project.json`] ?? {
      base: null,
      ours: null,
      theirs: null,
    };
    const read = (text: string | null): ProjectInfo | null | string => {
      if (text === null) return null;
      const result = readProject(text);
      return result.ok ? result.project : result.error;
    };
    const [base, ours, theirs] = [read(texts.base), read(texts.ours), read(texts.theirs)];
    for (const side of [base, ours, theirs]) {
      if (typeof side === "string") {
        return { ok: false, reason: `Tir couldn’t combine “${folder}”: ${side}` };
      }
    }
    const identified = [base, ours, theirs].some(
      (project) => project !== null && typeof project !== "string" && project.id !== undefined,
    );
    const prepare = (project: ProjectInfo | string | null): ProjectInfo | null =>
      !project || typeof project === "string"
        ? null
        : identified
          ? withProjectIdentities(project, folder)
          : project;
    const info = { base: prepare(base), ours: prepare(ours), theirs: prepare(theirs) };
    const differs = changes.some((change) => change.ours !== change.theirs);
    if (info.base === null && info.ours && info.theirs && differs) {
      // Both made a project in this folder: GitHub's keeps it, and this
      // machine's moves to a folder and name of its own.
      // Folder names stand for the library's other projects' names.
      const name = numbered(info.ours.name, [info.theirs.name, ...taken]);
      const to = projectFolder(name, taken);
      taken.push(to);
      for (const change of changes) {
        if (change.ours !== null && change.path !== `${folder}/project.json`) {
          writes.set(`${to}${change.path.slice(folder.length)}`, {
            side: "ours",
            path: change.path,
          });
        }
        take(change.path, change);
      }
      writes.set(`${to}/project.json`, { text: writeProject({ ...info.ours, name }) });
      clashes.push({
        kind: "project",
        folder,
        file: null,
        name: info.theirs.name,
        copyFolder: to,
        copyFile: null,
        copyName: name,
      });
      continue;
    }
    const edits = { ours: new Set<string>(), theirs: new Set<string>() };
    const copies: Copy[] = [];
    const inFolder = [...(divergence.files[folder] ?? [])];
    for (const change of changes) {
      const draft = DRAFT.exec(change.path);
      if (!draft || !change.path.endsWith(DRAFT_EXTENSION)) continue;
      const file = draft[2] as string;
      const oursChanged = changed(change.ours, change.base);
      const theirsChanged = changed(change.theirs, change.base);
      if (oursChanged && change.ours !== null) edits.ours.add(file);
      if (theirsChanged && change.theirs !== null) edits.theirs.add(file);
      // Its Fountain copy follows it.
      const fountain = `${folder}/drafts/${copyOf(file)}`;
      const copy = byPath.get(fountain);
      if (!theirsChanged || change.ours === change.theirs) continue;
      if (!oursChanged || change.ours === null) {
        // Only GitHub changed it, or this machine deleted what GitHub edited.
        take(change.path, change);
        if (copy) take(fountain, copy);
        continue;
      }
      // GitHub deleted what this machine edited: this machine's stays.
      if (change.theirs === null) continue;
      // Both changed it: GitHub's keeps the name, this machine's is a copy.
      const name =
        info.ours?.drafts.find((each) => each.file === file)?.name ??
        file.slice(0, -DRAFT_EXTENSION.length);
      const wanted = copyName(name, host, day);
      const stem = uniqueName(wanted, inFolder, [DRAFT_EXTENSION, COPY_EXTENSION]);
      const copyFile = stem + DRAFT_EXTENSION;
      const shown = stem === safeName(wanted) ? wanted : stem;
      inFolder.push(copyFile, copyOf(copyFile));
      const id = identified
        ? `combined-draft:${folder}/drafts/${copyFile}:${change.ours}`
        : undefined;
      copies.push({ of: file, file: copyFile, name: shown, ...(id === undefined ? {} : { id }) });
      // The copy first: this machine's version is never only in history.
      writes.set(`${folder}/drafts/${copyFile}`, { side: "ours", path: change.path });
      writes.set(`${folder}/drafts/${copyOf(copyFile)}`, {
        side: "ours",
        path: fountain,
        optional: true,
      });
      writes.delete(change.path);
      writes.set(change.path, { side: "theirs", path: change.path });
      if (copy) {
        writes.delete(fountain);
        take(fountain, copy);
      }
      clashes.push({
        kind: "draft",
        folder,
        file,
        name: info.theirs?.drafts.find((each) => each.file === file)?.name ?? name,
        copyFolder: folder,
        copyFile,
        copyName: shown,
      });
    }
    // A Fountain copy whose draft neither side changed: one side's change.
    for (const change of changes) {
      if (!change.path.endsWith(COPY_EXTENSION) || writes.has(change.path)) continue;
      const draft = `${change.path.slice(0, -COPY_EXTENSION.length)}${DRAFT_EXTENSION}`;
      if (byPath.has(draft)) continue;
      if (!changed(change.ours, change.base)) take(change.path, change);
    }
    const combined = combineProject(info.base, info.ours, info.theirs, edits, copies);
    renames.push(...combined.renames);
    const path = `${folder}/project.json`;
    if (combined.project === null) {
      if (texts.ours !== null) writes.set(path, null);
      else writes.delete(path);
      continue;
    }
    const text = writeProject(combined.project);
    if (text !== texts.ours) writes.set(path, { text });
    else writes.delete(path);
  }
  return {
    ok: true,
    plan: {
      writes: [...writes].map(([path, source]) => ({ path, source })),
      clashes,
      renames,
    },
  };
}

/** `name`, or with " 2", " 3" and so on when one of `taken` has it already. */
function numbered(name: string, taken: readonly string[]): string {
  const names = new Set(taken.map((each) => each.normalize("NFC")));
  if (!names.has(name.normalize("NFC"))) return name;
  for (let n = 2; ; n++) {
    const next = `${name} ${n}`;
    if (!names.has(next.normalize("NFC"))) return next;
  }
}

/** The dictionary or `.gitignore` once combined: undefined to leave this machine's. */
function topFile(
  change: PathSides,
  texts: Texts | undefined,
):
  | { readonly ok: true; readonly source: Source | undefined }
  | { readonly ok: false; readonly reason: string } {
  const { path, base, ours, theirs } = change;
  const keep = { ok: true, source: undefined } as const;
  if (!changed(theirs, base) || ours === theirs) return keep;
  if (!changed(ours, base) || ours === null) {
    return { ok: true, source: theirs === null ? null : { side: "theirs", path } };
  }
  if (theirs === null) return keep;
  if (path === DICTIONARY && texts?.ours != null && texts.theirs != null) {
    return { ok: true, source: { text: unionWords(texts.ours, texts.theirs) } };
  }
  return {
    ok: false,
    reason: `Both computers changed “${path}”, so Tir brings nothing in. Make them the same on both, then resume backup.`,
  };
}
