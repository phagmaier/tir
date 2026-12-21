import { type Cover, coverOf, identityWithFreeCover } from "../core/covers.ts";
import type { ProjectInfo } from "../core/model.ts";
import {
  copyOf,
  newProject,
  type ProjectChange,
  projectFolder,
  readProject,
  renameCheckpoint,
  withActiveDraft,
  withCover,
  withDraftRenamed,
  withNewDraft,
  withoutDraft,
  withProjectIdentities,
  writeProject,
} from "../core/project-file.ts";
import type { DraftTexts } from "./draft-texts.ts";
import { newId } from "./ids.ts";
import { call, type Tell } from "./ipc.ts";

export interface Project {
  readonly folder: string;
  readonly info: ProjectInfo;
  readonly text: string;
  readonly files: readonly string[];
  readonly edited: Readonly<Record<string, number>>;
  readonly version: string;
}

export interface Unreadable {
  readonly folder: string;
  readonly error: string;
  readonly version: string;
}

export interface Library {
  readonly names: readonly string[];
  readonly projects: readonly Project[];
  readonly unreadable: readonly Unreadable[];
}

export interface ChangedProject {
  readonly project: Project;
  readonly warning: string | null;
}

let latest: Library | null = null;
let listingsAskedFor = 0;
let latestAskedAs = 0;

export function lastListed(): Library | null {
  return latest;
}

export async function listLibrary(): Promise<Library> {
  const askedAs = ++listingsAskedFor;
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
  const library = { names: listing.names, projects, unreadable };
  if (askedAs > latestAskedAs) {
    latest = library;
    latestAskedAs = askedAs;
  }
  return library;
}

export function libraryPlace(): Promise<string> {
  return call("library_place");
}

function draftAndCopy(file: string): string[] {
  return [file, copyOf(file)];
}

function withoutDraftAndCopy(files: readonly string[], file: string): string[] {
  const gone = draftAndCopy(file);
  return files.filter((entry) => !gone.includes(entry));
}

export async function createProject(
  library: Library,
  name: string,
  draftName: string,
  texts: DraftTexts,
): Promise<ChangedProject> {
  const folder = projectFolder(name, library.names);
  const made = newProject(name, draftName);
  const shown = library.projects.map((project) => coverOf(project.info, project.folder));
  const info: ProjectInfo = {
    ...made,
    id: identityWithFreeCover(newId, shown),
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
      files: draftAndCopy(info.activeDraft),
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

export async function renameProject(
  library: Library,
  project: Project,
  name: string,
): Promise<ChangedProject> {
  const otherEntries = library.names.filter((entry) => entry !== project.folder);
  const info = { ...withProjectIdentities(project.info, project.folder), name };
  const text = writeProject(info);
  const {
    folder: reached,
    renamed,
    warning,
  } = await call("rename_project", {
    folder: project.folder,
    to: projectFolder(name, otherEntries),
    was: project.text,
    project: text,
  });
  const moved = { ...project, folder: reached };
  return { project: renamed ? { ...moved, info, text } : moved, warning };
}

export async function deleteProject(project: {
  readonly folder: string;
  readonly version: string;
}): Promise<void> {
  await call("delete_project", { folder: project.folder, version: project.version });
}

export function createDraft(project: Project, name: string, texts: DraftTexts): Promise<Project> {
  const added = newDraft(project, name);
  return publishNewDraft(project, added.file, added.project, texts);
}

export function createActiveDraft(
  project: Project,
  name: string,
  texts: DraftTexts,
): Promise<Project> {
  const added = newDraft(project, name);
  return publishNewDraft(project, added.file, withActiveDraft(added.project, added.file), texts);
}

function newDraft(project: Project, name: string): ProjectChange {
  return withNewDraft(
    withProjectIdentities(project.info, project.folder),
    { name, id: newId() },
    project.files,
  );
}

async function publishNewDraft(
  project: Project,
  file: string,
  info: ProjectInfo,
  texts: DraftTexts,
): Promise<Project> {
  const text = writeProject(info);
  await call("create_draft", {
    folder: project.folder,
    draft: file,
    text: texts.draft,
    copy: texts.copy,
    was: project.text,
    project: text,
  });
  return { ...project, info, text, files: [...project.files, ...draftAndCopy(file)] };
}

export function openDraft(project: { readonly folder: string }, file: string): Promise<string> {
  return call("open_draft", { folder: project.folder, draft: file });
}

export function readDraftWithoutOpening(
  project: { readonly folder: string },
  file: string,
): Promise<string> {
  return call("read_draft", { folder: project.folder, draft: file });
}

export async function renameDraft(
  project: Project,
  file: string,
  name: string,
): Promise<ChangedProject & { readonly file: string }> {
  const identified = withProjectIdentities(project.info, project.folder);
  const renamed = withDraftRenamed(identified, file, name, project.files);
  const checkpoint = renameCheckpoint(identified, file, renamed.file, project.files);
  const text = writeProject(renamed.project);
  const checkpointText = writeProject(checkpoint.project);
  const {
    file: reached,
    retained,
    warning,
  } = await call("rename_draft", {
    folder: project.folder,
    draft: file,
    to: renamed.file,
    was: project.text,
    project: text,
    checkpoint: { file: checkpoint.file, project: checkpointText },
  });
  const finished = reached === renamed.file;
  return {
    project: {
      ...project,
      info: finished ? renamed.project : checkpoint.project,
      text: finished ? text : checkpointText,
      files: [...renamedFiles(project.files, file, reached), ...retained],
      edited: withEditDateMoved(project.edited, file, reached),
    },
    file: reached,
    warning,
  };
}

function renamedFiles(files: readonly string[], file: string, reached: string): string[] {
  const moved = files.includes(copyOf(file)) ? draftAndCopy(reached) : [reached];
  return [...withoutDraftAndCopy(files, file), ...moved];
}

function withEditDateMoved(
  edited: Project["edited"],
  file: string,
  reached: string,
): Project["edited"] {
  const { [file]: time, ...others } = edited;
  return time === undefined ? edited : { ...others, [reached]: time };
}

export async function deleteDraft(project: Project, file: string): Promise<ChangedProject> {
  const info = withoutDraft(project.info, file);
  const text = writeProject(info);
  const warning = await call("delete_draft", {
    folder: project.folder,
    draft: file,
    was: project.text,
    project: text,
  });
  const files = warning ? project.files : withoutDraftAndCopy(project.files, file);
  return { project: { ...project, info, text, files }, warning };
}

export function setActiveDraft(project: Project, file: string): Promise<Project> {
  return writeProjectFile(project, withActiveDraft(project.info, file));
}

export function changeCover(project: Project, cover: Cover): Promise<Project> {
  return writeProjectFile(project, withCover(project.info, project.folder, cover));
}

async function writeProjectFile(project: Project, info: ProjectInfo): Promise<Project> {
  const text = writeProject(info);
  await call("write_project", { folder: project.folder, was: project.text, project: text });
  return { ...project, info, text };
}

export async function readDictionary(): Promise<string[]> {
  const text = await call("read_dictionary");
  return text
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
}

export async function addToDictionary(word: string): Promise<void> {
  await call("add_to_dictionary", { word });
}
