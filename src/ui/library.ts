/**
 * The library through the Rust side's commands (`src-tauri/src/library.rs`;
 * architecture, "Library on disk"). The page names a project by its folder
 * and a draft by its file, never by a path, and makes every name and every
 * file's text here, from the core; the Rust side refuses a name that is not
 * one entry of its folder, and writes. A draft is always written with its
 * Fountain copy (`DraftTexts`). Each change to a project sends the project
 * file's text it was made from, and the Rust side refuses it when the file
 * has changed since, so a change from an older reading never undoes a
 * newer one. Each change returns the project as it leaves it; after a
 * change fails, `listLibrary` reads what is there.
 */
import type { ProjectInfo, Script } from "../core/model.ts";
import {
  copyOf,
  newDraftFile,
  newProject,
  projectFolder,
  readProject,
  withActiveDraft,
  withDraftRenamed,
  withNewDraft,
  withoutDraft,
  withProjectIdentities,
  writeProject,
} from "../core/project-file.ts";
import type { DraftTexts } from "./draft-texts.ts";
import { CommandError, call, type Tell } from "./ipc.ts";
import { FIRST_DRAFT, projectName, UNTITLED } from "./opening.ts";
import { DraftChanged, type Place, type SaveSide } from "./saving.ts";

/** A project in the library. */
export interface Project {
  readonly folder: string;
  readonly info: ProjectInfo;
  /** The project file's text as Tir last read or wrote it. */
  readonly text: string;
  /** The entries of its `drafts` folder. */
  readonly files: readonly string[];
  /**
   * Each draft's edit date in milliseconds since 1970, as last listed:
   * none for a draft made since.
   */
  readonly edited: Readonly<Record<string, number>>;
  /** What its folder held as last listed, which Delete must find unchanged; empty for a project made since. */
  readonly version: string;
}

/** A folder of the library that is no project Tir can open, and why. */
export interface Unreadable {
  readonly folder: string;
  readonly error: string;
  /** What it held as listed, which Delete must find unchanged. */
  readonly version: string;
}

export interface Library {
  /** Every entry of the library that is not hidden: a new project's folder may be none of them. */
  readonly names: readonly string[];
  readonly projects: readonly Project[];
  readonly unreadable: readonly Unreadable[];
}

/** The library's projects, and the folders whose project file Tir cannot read. */
export async function listLibrary(): Promise<Library> {
  const listing = await call("list_library");
  const projects: Project[] = [];
  const unreadable: Unreadable[] = [];
  for (const { folder, text, problem, files, edited, version } of listing.projects) {
    if (text === null) {
      unreadable.push({ folder, error: problem ?? "", version });
      continue;
    }
    const read = readProject(text);
    if (read.ok) projects.push({ folder, info: read.project, text, files, edited, version });
    else unreadable.push({ folder, error: read.error, version });
  }
  return { names: listing.names, projects, unreadable };
}

/**
 * Where the library is, as the writer would type it, such as
 * "~/Screenplays", to show. No command takes a path back.
 */
export function libraryPlace(): Promise<string> {
  return call("library_place");
}

/** A project that reached the library; a warning does not undo the change. */
export interface ProjectChange {
  readonly project: Project;
  readonly warning: string | null;
}

/** Available in the custom-protocol webview as well as in the development server. */
function newId(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
}

/** Makes a project, `name`, in a folder named from it, with one draft, `draftName`, holding `texts`. */
export async function createProject(
  library: Library,
  name: string,
  draftName: string,
  texts: DraftTexts,
): Promise<ProjectChange> {
  const folder = projectFolder(name, library.names);
  const made = newProject(name, draftName);
  const info: ProjectInfo = {
    ...made,
    id: newId(),
    drafts: made.drafts.map((draft) => ({ ...draft, id: newId() })),
  };
  const text = writeProject(info);
  const warning = await call("create_project", {
    folder,
    project: text,
    draft: info.activeDraft,
    text: texts.draft,
    copy: texts.copy,
  });
  return {
    project: {
      folder,
      info,
      text,
      files: [copyOf(info.activeDraft), info.activeDraft],
      edited: {},
      version: "",
    },
    warning,
  };
}

export async function createProjectTellingWarning(
  tell: Tell,
  ...args: Parameters<typeof createProject>
): Promise<Project> {
  const { project, warning } = await createProject(...args);
  if (warning) void tell("Project created, but not confirmed on disk", warning);
  return project;
}

/** Renames `project`. If only its folder moved, the result keeps the old manifest. */
export async function renameProject(
  library: Library,
  project: Project,
  name: string,
): Promise<ProjectChange> {
  const folder = projectFolder(
    name,
    library.names.filter((entry) => entry !== project.folder),
  );
  const info = { ...withProjectIdentities(project.info, project.folder), name };
  const text = writeProject(info);
  const {
    folder: reached,
    renamed,
    warning,
  } = await call("rename_project", {
    folder: project.folder,
    to: folder,
    was: project.text,
    project: text,
  });
  return {
    project: renamed
      ? { ...project, folder: reached, info, text }
      : { ...project, folder: reached },
    warning,
  };
}

/**
 * Deletes a project's folder and everything in it, readable or not, if it
 * still holds what it held as listed (`version`). The Rust side deletes
 * only a folder with a project file that declares Tir's format or,
 * declaring none it can read, sits beside a draft among only Tir's files.
 */
export async function deleteProject(project: {
  readonly folder: string;
  readonly version: string;
}): Promise<void> {
  await call("delete_project", { folder: project.folder, version: project.version });
}

/** Adds a draft, `name`, holding `texts`, to `project`; it becomes the active draft when `active`. */
export async function createDraft(
  project: Project,
  name: string,
  texts: DraftTexts,
  active: boolean,
): Promise<Project> {
  const added = withNewDraft(
    withProjectIdentities(project.info, project.folder),
    { name, id: newId() },
    project.files,
  );
  const info = active ? withActiveDraft(added.project, added.file) : added.project;
  const text = writeProject(info);
  await call("create_draft", {
    folder: project.folder,
    draft: added.file,
    text: texts.draft,
    copy: texts.copy,
    was: project.text,
    project: text,
  });
  return {
    ...project,
    info,
    text,
    files: [...project.files, added.file, copyOf(added.file)],
  };
}

/**
 * The text of the draft in `file`, to show and edit: the Rust side then
 * refuses a save over the draft once it has changed on disk, as a
 * `git pull` changes it (architecture, "Backup").
 */
export function readDraftText(project: { readonly folder: string }, file: string): Promise<string> {
  return call("open_draft", { folder: project.folder, draft: file });
}

/** The text of the draft in `file`, only to read, as the Projects screen counts its pages. */
export function readDraftToCount(
  project: { readonly folder: string },
  file: string,
): Promise<string> {
  return call("read_draft", { folder: project.folder, draft: file });
}

export function saveDraft(
  project: { readonly folder: string },
  file: string,
  texts: DraftTexts,
): Promise<void> {
  return withSaveFailures(
    call("write_draft", {
      folder: project.folder,
      draft: file,
      text: texts.draft,
      copy: texts.copy,
    }),
  );
}

export function reconcileDraftCopy(
  project: { readonly folder: string },
  file: string,
  copy: string,
): Promise<void> {
  return withSaveFailures(call("reconcile_copy", { folder: project.folder, draft: file, copy }));
}

function withSaveFailures(saving: Promise<void>): Promise<void> {
  return saving.catch((error: unknown) => {
    throw error instanceof CommandError && error.kind === "changed"
      ? new DraftChanged(error.message)
      : error;
  });
}

/**
 * Renames the draft and its Fountain copy. If interrupted after publishing
 * the intermediate file, the saver follows that file rather than the old one.
 */
export async function renameDraft(
  project: Project,
  file: string,
  name: string,
): Promise<{ project: Project; file: string; warning: string | null }> {
  const identified = withProjectIdentities(project.info, project.folder);
  const renamed = withDraftRenamed(identified, file, name, project.files);
  const to = renamed.file;
  const text = writeProject(renamed.project);
  // The native command only uses this manifest if the volume aliases the
  // old and new spellings. Its file must be different from both.
  const staged = newDraftFile(identified, "Tir rename", [...project.files, to, copyOf(to)]);
  const stagedInfo: ProjectInfo = {
    ...identified,
    drafts: identified.drafts.map((draft) =>
      draft.file === file ? { ...draft, file: staged } : draft,
    ),
    activeDraft: identified.activeDraft === file ? staged : identified.activeDraft,
  };
  const stagedText = writeProject(stagedInfo);
  const {
    file: reached,
    retained,
    warning,
  } = await call("rename_draft", {
    folder: project.folder,
    draft: file,
    to,
    was: project.text,
    project: text,
    checkpoint: { file: staged, project: stagedText },
  });
  const oldCopy = copyOf(file);
  const files = project.files.filter((entry) => entry !== file && entry !== oldCopy);
  files.push(reached, ...retained);
  if (project.files.includes(oldCopy)) files.push(copyOf(reached));
  const edited = { ...project.edited };
  const time = edited[file];
  if (time !== undefined) {
    delete edited[file];
    edited[reached] = time;
  }
  return {
    project: {
      ...project,
      info: reached === to ? renamed.project : stagedInfo,
      text: reached === to ? text : stagedText,
      files,
      edited,
    },
    file: reached,
    warning,
  };
}

/**
 * Deletes the draft in `file`, and its Fountain copy; never a project's
 * last draft. A warning says what was left once the project no longer names it.
 */
export async function deleteDraft(
  project: Project,
  file: string,
): Promise<{ project: Project; warning: string | null }> {
  const info = withoutDraft(project.info, file);
  const text = writeProject(info);
  const warning = await call("delete_draft", {
    folder: project.folder,
    draft: file,
    was: project.text,
    project: text,
  });
  // With a warning, what was left keeps its names taken.
  const gone = warning ? [] : [file, copyOf(file)];
  return {
    project: {
      ...project,
      info,
      text,
      files: project.files.filter((entry) => !gone.includes(entry)),
    },
    warning,
  };
}

/** Makes the draft in `file` the one `project` opens on. */
export async function setActiveDraft(project: Project, file: string): Promise<Project> {
  const info = withActiveDraft(project.info, file);
  const text = writeProject(info);
  await call("write_project", { folder: project.folder, was: project.text, project: text });
  return { ...project, info, text };
}

/** The words the writer added to the dictionary, `dictionary.txt` in the library, one a line. */
export async function readDictionary(): Promise<string[]> {
  const text = await call("read_dictionary");
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
}

/** Adds `word` to the writer's dictionary; the Rust side makes the library if need be. */
export async function addToDictionary(word: string): Promise<void> {
  await call("add_to_dictionary", { word });
}

export function librarySaves(
  texts: SaveSide["texts"],
  tell: Tell,
  notRebound: () => Place | null,
): SaveSide {
  const refuseNotRebound = (place: Place) => {
    if (place === notRebound()) {
      throw new DraftChanged("Tir could not verify the draft on disk after bringing in changes");
    }
  };
  return {
    texts,
    write(place, made) {
      refuseNotRebound(place);
      return saveDraft(place.project, place.file, made);
    },
    reconcileCopy(place, copy) {
      refuseNotRebound(place);
      return reconcileDraftCopy(place.project, place.file, copy);
    },
    async create(script: Script, made) {
      const name = projectName(script.titlePage, UNTITLED);
      const library = await listLibrary();
      const project = await createProjectTellingWarning(tell, library, name, FIRST_DRAFT, made);
      return { project, file: project.info.activeDraft };
    },
  };
}
