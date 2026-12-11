import { type ReadResult, readDraft } from "../core/draft-file.ts";
import { newTitlePage, type Script, type TitlePage } from "../core/model.ts";
import type { Library, Project } from "./library.ts";
import { errorMessage } from "./messages.ts";
import type { Place } from "./saving.ts";

export const FIRST_DRAFT = "First Draft";
export const UNTITLED = "Untitled";

export interface Opening {
  readonly script: Script;
  readonly place: Place | null;
  readonly name: string;
}

export interface Problem {
  readonly title: string;
  readonly message: string;
}

export function emptyScript(): Script {
  return { titlePage: newTitlePage(), elements: [{ type: "sceneHeading", text: "" }] };
}

export function projectName(titlePage: TitlePage, fallback: string): string {
  return titlePage.title.split("\n")[0]?.trim() || fallback;
}

export function unplaced(script: Script): Opening {
  return { script, place: null, name: projectName(script.titlePage, UNTITLED) };
}

export interface LibraryReader {
  list(): Promise<Library>;
  read(project: Project, file: string): Promise<string>;
}

export async function openAtLaunch(
  last: string | null,
  reader: LibraryReader,
): Promise<{ opening: Opening | null; problem: Problem | null }> {
  let library: Library;
  try {
    library = await reader.list();
  } catch (error) {
    const problem = { title: "Tir could not read the library", message: errorMessage(error) };
    return { opening: null, problem };
  }
  const lost = library.unreadable.find((folder) => folder.folder === last);
  let problem = lost ? { title: `Tir could not open “${last}”`, message: lost.error } : null;
  const project = library.projects.find((each) => each.folder === last) ?? library.projects[0];
  if (!project) return { opening: null, problem };
  const file = project.info.activeDraft;
  const name = project.info.name;
  let read: ReadResult;
  try {
    read = readDraft(await reader.read(project, file));
  } catch (error) {
    read = { ok: false, error: errorMessage(error) };
  }
  if (read.ok) return { opening: { script: read.script, place: { project, file }, name }, problem };
  problem = { title: `Tir could not open “${name}”`, message: read.error };
  return { opening: null, problem };
}

type Keys = Pick<KeyboardEvent, "key" | "ctrlKey" | "shiftKey" | "altKey" | "metaKey">;

export type FileAction = "open" | "save";

export function fileKey({ key, ctrlKey, shiftKey, altKey, metaKey }: Keys): FileAction | null {
  if (!ctrlKey || shiftKey || altKey || metaKey) return null;
  switch (key.toLowerCase()) {
    case "o":
      return "open";
    case "s":
      return "save";
    default:
      return null;
  }
}

export function listenForFileKeys(act: (action: FileAction) => void): void {
  document.addEventListener(
    "keydown",
    (event) => {
      if (event.isComposing) return;
      const action = fileKey(event);
      if (!action) return;
      event.preventDefault();
      act(action);
    },
    { capture: true },
  );
}
