import type { ProjectInfo } from "../../core/model.ts";
import { newProject, writeProject } from "../../core/project-file.ts";
import type { Project } from "../library.ts";
import { FIRST_DRAFT } from "../opening.ts";

export const listedProject = (
  folder: string,
  edited: Record<string, number> = {},
  info: ProjectInfo = newProject(folder, FIRST_DRAFT),
): Project => ({
  folder,
  info,
  text: writeProject(info),
  files: [info.activeDraft],
  edited,
  version: `${folder} as listed`,
});
