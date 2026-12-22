import { isSafeName, uniqueName } from "./file-names.ts";
import { isRecord, JsonFile, oneLineJson } from "./json.ts";
import type { DraftInfo, ProjectInfo } from "./model.ts";

const PROJECT_FORMAT = "tir-project";

export const DRAFT_EXTENSION = ".tir";
export const COPY_EXTENSION = ".fountain";
export const DICTIONARY = "dictionary.txt";
const RENAME_CHECKPOINT = "Tir rename";

const DRAFT_PATH = /^([^/]+)\/drafts\/([^/]+)$/;

export interface DraftLocation {
  readonly folder: string;
  readonly file: string;
}

export function manifestPath(folder: string): string {
  return `${folder}/project.json`;
}

export function draftPath(folder: string, file: string): string {
  return `${folder}/drafts/${file}`;
}

export function draftAt(path: string): DraftLocation | null {
  const [, folder, file] = DRAFT_PATH.exec(path) ?? [];
  return folder !== undefined && file?.endsWith(DRAFT_EXTENSION) ? { folder, file } : null;
}

type ProjectRead =
  | { readonly ok: true; readonly project: ProjectInfo }
  | { readonly ok: false; readonly error: string };

const TOP_KEYS = ["format", "version", "name", "activeDraft", "drafts"] as const;
const DRAFT_KEYS = ["name", "file"] as const;

interface ProjectVersion {
  readonly number: number;
  readonly topKeys: readonly string[];
  readonly draftKeys: readonly (keyof DraftInfo)[];
  readonly identity: (id: unknown, where: string) => { readonly id?: string };
}

const BY_PATH: ProjectVersion = {
  number: 1,
  topKeys: TOP_KEYS,
  draftKeys: DRAFT_KEYS,
  identity: () => ({}),
};

const BY_ID: ProjectVersion = {
  number: 2,
  topKeys: [...TOP_KEYS, "id"],
  draftKeys: [...DRAFT_KEYS, "id"],
  identity: (id, where) => ({ id: readId(id, where) }),
};

const WITH_COVER: ProjectVersion = {
  ...BY_ID,
  number: 3,
  topKeys: [...BY_ID.topKeys, "cover"],
};

const VERSIONS = [BY_PATH, BY_ID, WITH_COVER];

export const PROJECT_VERSION = WITH_COVER.number;

const PROJECT_FILE = new JsonFile("project", PROJECT_FORMAT, PROJECT_VERSION);

export function writeProject(project: ProjectInfo): string {
  const { id, cover } = project;
  const version = versionHolding(project);
  const drafts = project.drafts
    .map((draft) => Object.fromEntries(version.draftKeys.map((key) => [key, draft[key]])))
    .map((record) => `    ${oneLineJson(record)}`)
    .join(",\n");
  const text = [
    "{",
    `  "format": ${JSON.stringify(PROJECT_FORMAT)},`,
    `  "version": ${version.number},`,
    ...(id === undefined ? [] : [`  "id": ${oneLineJson(id)},`]),
    ...(cover === undefined ? [] : [`  "cover": ${oneLineJson(cover)},`]),
    `  "name": ${oneLineJson(project.name)},`,
    `  "activeDraft": ${oneLineJson(project.activeDraft)},`,
    `  "drafts": [\n${drafts}\n  ]`,
    "}",
    "",
  ].join("\n");
  return PROJECT_FILE.readBack(text, readData);
}

function versionHolding({ id, cover }: ProjectInfo): ProjectVersion {
  if (cover !== undefined) return WITH_COVER;
  return id === undefined ? BY_PATH : BY_ID;
}

export function readProject(text: string): ProjectRead {
  const read = PROJECT_FILE.read(text, readData);
  return read.ok ? { ok: true, project: read.value } : read;
}

function readData(data: Record<string, unknown>, versionNumber: number): ProjectInfo {
  const version = VERSIONS.find(({ number }) => number === versionNumber) ?? WITH_COVER;
  PROJECT_FILE.rejectUnknownKeys(data, version.topKeys, "the file");
  if (typeof data.name !== "string") {
    throw PROJECT_FILE.damaged(`the project's "name" is missing or not text`);
  }
  if (!Array.isArray(data.drafts) || data.drafts.length === 0) {
    throw PROJECT_FILE.damaged("the draft list is missing or empty");
  }
  const identity = version.identity(data.id, "the project");
  const cover = readCover(data.cover);
  const drafts = data.drafts.map((draft, index) => readDraftInfo(draft, index + 1, version));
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
  return { name: data.name, drafts, activeDraft: data.activeDraft, ...identity, ...cover };
}

function readId(id: unknown, where: string): string {
  if (!isWholeText(id)) throw PROJECT_FILE.damaged(`${where} has no valid identity`);
  return id;
}

function readCover(cover: unknown): Pick<ProjectInfo, "cover"> {
  if (cover === undefined) return {};
  if (!isWholeText(cover)) throw PROJECT_FILE.damaged("the project has no valid cover");
  return { cover };
}

function isWholeText(value: unknown): value is string {
  return typeof value === "string" && value !== "" && !/\p{Cs}/u.test(value);
}

function readDraftInfo(data: unknown, number: number, version: ProjectVersion): DraftInfo {
  const where = `draft ${number}`;
  if (!isRecord(data)) throw PROJECT_FILE.damaged(`${where} is not a draft`);
  PROJECT_FILE.rejectUnknownKeys(data, version.draftKeys, where);
  if (typeof data.name !== "string") throw PROJECT_FILE.damaged(`${where} has no name`);
  if (!isDraftFile(data.file)) {
    throw PROJECT_FILE.damaged(
      `${where}'s file ${JSON.stringify(data.file)} is not a draft file in the project`,
    );
  }
  const identity = version.identity(data.id, where);
  return { name: data.name, file: data.file, ...identity };
}

function isDraftFile(file: unknown): file is string {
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

export function projectIdentity(project: ProjectInfo, folder: string): string {
  return project.id ?? `legacy:${folder}`;
}

const draftIdentityOf = ({ id, file }: DraftInfo, folder: string) =>
  id ?? `legacy:${draftPath(folder, file)}`;

export function draftIdentity(
  project: ProjectInfo,
  folder: string,
  file: string,
): string | undefined {
  const draft = project.drafts.find((each) => each.file === file);
  return draft && draftIdentityOf(draft, folder);
}

export function withProjectIdentities(project: ProjectInfo, folder: string): ProjectInfo {
  if (project.id !== undefined) return project;
  return {
    ...project,
    id: projectIdentity(project, folder),
    drafts: project.drafts.map((draft) => ({ ...draft, id: draftIdentityOf(draft, folder) })),
  };
}

export function withCover(project: ProjectInfo, folder: string, cover: string): ProjectInfo {
  return { ...withProjectIdentities(project, folder), cover };
}

function newDraftFile(project: ProjectInfo, name: string, inFolder: readonly string[]): string {
  return draftFile(name, [...inFolder, ...project.drafts.map((draft) => draft.file)]);
}

export function withNewDraft(
  project: ProjectInfo,
  draft: Omit<DraftInfo, "file">,
  inFolder: readonly string[],
): ProjectChange {
  const { name, ...identity } = draft;
  const file = newDraftFile(project, name, inFolder);
  return {
    project: { ...project, drafts: [...project.drafts, { name, file, ...identity }] },
    file,
  };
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
  return { project: withDraftMoved(project, file, { name, file: to }), file: to };
}

export function renameCheckpoint(
  project: ProjectInfo,
  file: string,
  to: string,
  inFolder: readonly string[],
): ProjectChange {
  const staged = newDraftFile(project, RENAME_CHECKPOINT, [...inFolder, to]);
  return { project: withDraftMoved(project, file, { file: staged }), file: staged };
}

function withDraftMoved(
  project: ProjectInfo,
  file: string,
  moved: Pick<DraftInfo, "file"> & Partial<Pick<DraftInfo, "name">>,
): ProjectInfo {
  return {
    ...project,
    drafts: project.drafts.map((draft) => (draft.file === file ? { ...draft, ...moved } : draft)),
    activeDraft: project.activeDraft === file ? moved.file : project.activeDraft,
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

export function draftName(project: ProjectInfo, file: string): string | undefined {
  return project.drafts.find((draft) => draft.file === file)?.name;
}

export function otherDrafts(project: ProjectInfo, file: string): readonly DraftInfo[] {
  return project.drafts.filter((draft) => draft.file !== file);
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
