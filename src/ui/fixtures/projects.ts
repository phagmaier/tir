import type { ProjectInfo } from "../../core/model.ts";
import { newProject, withProjectIdentities, writeProject } from "../../core/project-file.ts";
import type { Project } from "../library.ts";
import { FIRST_DRAFT } from "../opening.ts";

export interface Listing {
  readonly files?: readonly string[];
  readonly info?: ProjectInfo;
  readonly edited?: Readonly<Record<string, number>>;
  readonly version?: string;
}

export const withDrafts = (name: string, files: readonly string[]): ProjectInfo => ({
  name,
  drafts: files.map((file) => ({ name: file.replace(/\.tir$/, ""), file })),
  activeDraft: files[0] ?? "",
});

export const identifiedAs = (id: string, name: string): ProjectInfo => ({
  ...withProjectIdentities(newProject(name, FIRST_DRAFT), name),
  id,
});

export function listedProject(
  folder: string,
  {
    files,
    info = files ? withDrafts(folder, files) : newProject(folder, FIRST_DRAFT),
    edited = {},
    version = `${folder} as listed`,
  }: Listing = {},
): Project {
  return {
    folder,
    info,
    text: writeProject(info),
    files: files ?? [info.activeDraft],
    edited,
    version,
  };
}
