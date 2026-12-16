import { type ReadResult, readDraft } from "../core/draft-file.ts";
import { straightApostrophes } from "../core/format.ts";
import type { ProjectInfo } from "../core/model.ts";
import { paginate } from "../core/paginate.ts";
import { draftName, projectIdentity } from "../core/project-file.ts";
import { type Coverage, deletionNote } from "./backup.ts";
import type { Library, Project } from "./library.ts";
import { counted } from "./messages.ts";

export interface Row {
  readonly folder: string;
  readonly name: string;
  readonly showFolder: boolean;
  readonly project: Project | null;
  readonly problem: string | null;
  readonly edited: number | null;
  readonly open: boolean;
  readonly version: string;
}

export function projectSearchKey(text: string): string {
  return straightApostrophes(text)
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .toUpperCase();
}

function lastEdit(project: Project): number | null {
  let last: number | null = null;
  for (const { file } of project.info.drafts) {
    const time = project.edited[file];
    if (time !== undefined && (last === null || time > last)) last = time;
  }
  return last;
}

export function rows(library: Library, open: string | null): Row[] {
  const projects = library.projects.map(
    (project): Row => ({
      folder: project.folder,
      name: project.info.name,
      showFolder: false,
      project,
      problem: null,
      edited: lastEdit(project),
      open: project.folder === open,
      version: project.version,
    }),
  );
  projects.sort(
    (a, b) =>
      (b.edited ?? Number.NEGATIVE_INFINITY) - (a.edited ?? Number.NEGATIVE_INFINITY) ||
      a.name.localeCompare(b.name),
  );
  const unreadable = library.unreadable
    .map(
      ({ folder, error, version }): Row => ({
        folder,
        name: folder,
        showFolder: false,
        project: null,
        problem: error,
        edited: null,
        open: false,
        version,
      }),
    )
    .sort((a, b) => a.folder.localeCompare(b.folder));
  const all = [...projects, ...unreadable];
  const shared = repeated(all.map((row) => row.name));
  return all.map((row, i) => (row.project && shared[i] ? { ...row, showFolder: true } : row));
}

const rowAt = (rows: readonly Row[], folder: string) => rows.find((row) => row.folder === folder);

const identityOf = ({ project, folder }: Row) => project && projectIdentity(project.info, folder);

export function folderNow(folder: string, before: readonly Row[], now: readonly Row[]): string {
  const was = rowAt(before, folder);
  const identity = was && identityOf(was);
  if (!identity || rowAt(now, folder)) return folder;
  const moved = now.find((row) => identityOf(row) === identity && !rowAt(before, row.folder));
  return moved?.folder ?? folder;
}

export function repeated(names: readonly string[]): boolean[] {
  const keys = names.map((name) => name.normalize("NFC"));
  const counts = new Map<string, number>();
  for (const key of keys) counts.set(key, (counts.get(key) ?? 0) + 1);
  return keys.map((key) => (counts.get(key) ?? 0) > 1);
}

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DATE = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric" });

export function whenEdited(time: number, now: number): string {
  const ago = now - time;
  if (ago < MINUTE) return "Just now";
  if (ago < HOUR) return `${counted(Math.floor(ago / MINUTE), "minute")} ago`;
  const then = new Date(time);
  const today = new Date(now);
  const day = (date: Date) =>
    new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  if (day(then) === day(today)) return `${counted(Math.floor(ago / HOUR), "hour")} ago`;
  const yesterday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1);
  if (day(then) === yesterday.getTime()) return "Yesterday";
  return DATE.format(then);
}

export const pagesText = (n: number) => counted(n, "page");
export const draftsText = (n: number) => counted(n, "draft");
export const projectsText = (n: number) => counted(n, "project");

export const inFolder = (folder: string) => `folder “${folder}”`;

export function activeDraftName(project: ProjectInfo): string {
  return draftName(project, project.activeDraft) ?? "";
}

export function moreLabel(row: Row): string {
  return `More for ${row.name}${row.showFolder ? `, ${inFolder(row.folder)}` : ""}`;
}

export function deletion(row: Row, coverage: Coverage): string {
  const drafts = row.project?.info.drafts.length;
  const what =
    drafts === undefined
      ? "Everything in its folder"
      : drafts === 1
        ? "Its draft"
        : `Its ${drafts} drafts`;
  const which = row.showFolder ? `This is the “${row.name}” in the ${inFolder(row.folder)}. ` : "";
  return `${which}${what} will be deleted from this machine. ${deletionNote(coverage)}`;
}

export function importTarget(targets: readonly Project[], open: string | null): string {
  return (targets.find((project) => project.folder === open) ?? targets[0])?.folder ?? "";
}

export class PageCounter {
  private readonly read: (project: Project, file: string) => Promise<string>;
  private readonly known = new Map<string, { version: string; pages: number }>();

  constructor(read: (project: Project, file: string) => Promise<string>) {
    this.read = read;
  }

  async count(project: Project): Promise<number | null> {
    const file = project.info.activeDraft;
    const key = `${project.folder}/${file}`;
    const known = this.known.get(key);
    if (project.version && known?.version === project.version) return known.pages;
    let read: ReadResult;
    try {
      read = readDraft(await this.read(project, file));
    } catch {
      return null;
    }
    if (!read.ok) return null;
    const pages = paginate(read.script.elements).length;
    if (project.version) this.known.set(key, { version: project.version, pages });
    return pages;
  }
}
