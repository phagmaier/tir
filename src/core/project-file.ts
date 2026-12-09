import { isSafeName, uniqueName } from "./file-names.ts";
import { isRecord, JsonFile, oneLineJson } from "./json.ts";
import type { DraftInfo, ProjectInfo } from "./model.ts";

export const PROJECT_FORMAT = "tir-project";
export const PROJECT_VERSION = 2;

export const DRAFT_EXTENSION = ".tir";
export const COPY_EXTENSION = ".fountain";
export const DICTIONARY = "dictionary.txt";

export type ProjectRead =
  | { readonly ok: true; readonly project: ProjectInfo }
  | { readonly ok: false; readonly error: string };

const PROJECT_FILE = new JsonFile("project", PROJECT_FORMAT, PROJECT_VERSION);

const TOP_KEYS = ["format", "version", "name", "activeDraft", "drafts"] as const;
const DRAFT_KEYS = ["name", "file"] as const;
const IDENTIFIED_TOP_KEYS = [...TOP_KEYS, "id"];
const IDENTIFIED_DRAFT_KEYS = [...DRAFT_KEYS, "id"];

export function writeProject(project: ProjectInfo): string {
  const { id: projectId } = project;
  const identified = projectId !== undefined;
  const drafts = project.drafts
    .map(
      ({ name, file, id }) =>
        `    ${oneLineJson(identified ? { name, file, id } : { name, file })}`,
    )
    .join(",\n");
  const text = [
    "{",
    `  "format": ${JSON.stringify(PROJECT_FORMAT)},`,
    `  "version": ${identified ? PROJECT_VERSION : 1},`,
    ...(projectId === undefined ? [] : [`  "id": ${oneLineJson(projectId)},`]),
    `  "name": ${oneLineJson(project.name)},`,
    `  "activeDraft": ${oneLineJson(project.activeDraft)},`,
    `  "drafts": [\n${drafts}\n  ]`,
    "}",
    "",
  ].join("\n");
  return PROJECT_FILE.readBack(text, readData);
}

export function readProject(text: string): ProjectRead {
  const read = PROJECT_FILE.read(text, readData);
  return read.ok ? { ok: true, project: read.value } : read;
}

function readData(data: Record<string, unknown>, version: number): ProjectInfo {
  const identified = version === 2;
  PROJECT_FILE.rejectUnknownKeys(data, identified ? IDENTIFIED_TOP_KEYS : TOP_KEYS, "the file");
  if (typeof data.name !== "string") {
    throw PROJECT_FILE.damaged(`the project's "name" is missing or not text`);
  }
  if (!Array.isArray(data.drafts) || data.drafts.length === 0) {
    throw PROJECT_FILE.damaged("the draft list is missing or empty");
  }
  const id = identified ? readId(data.id, "the project") : undefined;
  const drafts = data.drafts.map((draft, index) => readDraftInfo(draft, index + 1, identified));
  const files = new Set<string>();
  const draftIds = new Set<string>();
  for (const { file, id } of drafts) {
    if (id !== undefined) {
      if (draftIds.has(id)) throw PROJECT_FILE.damaged("two drafts have the same identity");
      draftIds.add(id);
    }
    if (files.has(file)) throw PROJECT_FILE.damaged(`two drafts have the file "${file}"`);
    files.add(file);
  }
  if (typeof data.activeDraft !== "string" || !files.has(data.activeDraft)) {
    throw PROJECT_FILE.damaged("its active draft is not one of its drafts");
  }
  return {
    name: data.name,
    drafts,
    activeDraft: data.activeDraft,
    ...(id === undefined ? {} : { id }),
  };
}

function readId(id: unknown, where: string): string {
  if (typeof id !== "string" || id === "" || /\p{Cs}/u.test(id)) {
    throw PROJECT_FILE.damaged(`${where} has no valid identity`);
  }
  return id;
}

function readDraftInfo(data: unknown, number: number, identified: boolean): DraftInfo {
  const where = `draft ${number}`;
  if (!isRecord(data)) throw PROJECT_FILE.damaged(`${where} is not a draft`);
  PROJECT_FILE.rejectUnknownKeys(data, identified ? IDENTIFIED_DRAFT_KEYS : DRAFT_KEYS, where);
  if (typeof data.name !== "string") throw PROJECT_FILE.damaged(`${where} has no name`);
  if (!isDraftFile(data.file)) {
    throw PROJECT_FILE.damaged(
      `${where}'s file ${JSON.stringify(data.file)} is not a draft file in the project`,
    );
  }
  const id = identified ? { id: readId(data.id, where) } : {};
  return { name: data.name, file: data.file, ...id };
}

export function isDraftFile(file: unknown): file is string {
  return typeof file === "string" && file.endsWith(DRAFT_EXTENSION) && isSafeName(file);
}

export interface ProjectChange {
  readonly project: ProjectInfo;
  readonly file: string;
}

export function newProject(name: string, draftName: string): ProjectInfo {
  const file = draftFile(draftName, []);
  return { name, drafts: [{ name: draftName, file }], activeDraft: file };
}

export function withProjectIdentities(project: ProjectInfo, folder: string): ProjectInfo {
  if (project.id !== undefined) return project;
  return {
    ...project,
    id: `legacy:${folder}`,
    drafts: project.drafts.map((draft) => ({
      ...draft,
      id: `legacy:${folder}/drafts/${draft.file}`,
    })),
  };
}

export function withNewDraft(
  project: ProjectInfo,
  name: string,
  inFolder: readonly string[],
  id?: string,
): ProjectChange {
  const file = draftFile(name, [...inFolder, ...project.drafts.map((draft) => draft.file)]);
  const draft = id === undefined ? { name, file } : { name, file, id };
  return { project: { ...project, drafts: [...project.drafts, draft] }, file };
}

export function withDraftRenamed(
  project: ProjectInfo,
  file: string,
  name: string,
  inFolder: readonly string[],
): ProjectChange {
  draftIn(project, file);
  const ownFileAndCopy = [file, copyOf(file)];
  const taken = [...inFolder, ...project.drafts.map((draft) => draft.file)].filter(
    (entry) => !ownFileAndCopy.includes(entry),
  );
  const to = draftFile(name, taken);
  return {
    project: {
      ...project,
      drafts: project.drafts.map((draft) =>
        draft.file === file ? { ...draft, name, file: to } : draft,
      ),
      activeDraft: project.activeDraft === file ? to : project.activeDraft,
    },
    file: to,
  };
}

export function withoutDraft(project: ProjectInfo, file: string): ProjectInfo {
  draftIn(project, file);
  if (project.drafts.length === 1) throw new Error("A project keeps at least one draft.");
  const index = project.drafts.findIndex((draft) => draft.file === file);
  const drafts = project.drafts.filter((draft) => draft.file !== file);
  const activeDraft =
    project.activeDraft === file
      ? (drafts[Math.max(0, index - 1)] as DraftInfo).file
      : project.activeDraft;
  return { ...project, drafts, activeDraft };
}

export function withActiveDraft(project: ProjectInfo, file: string): ProjectInfo {
  draftIn(project, file);
  return { ...project, activeDraft: file };
}

export function copyOf(file: string): string {
  return file.slice(0, -DRAFT_EXTENSION.length) + COPY_EXTENSION;
}

export function projectFolder(name: string, taken: readonly string[]): string {
  return uniqueName(name, [...taken, DICTIONARY]);
}

function draftFile(name: string, taken: readonly string[]): string {
  return uniqueName(name, taken, [DRAFT_EXTENSION, COPY_EXTENSION]) + DRAFT_EXTENSION;
}

function draftIn(project: ProjectInfo, file: string): void {
  if (!project.drafts.some((draft) => draft.file === file)) {
    throw new Error(`The project has no draft in "${file}".`);
  }
}
