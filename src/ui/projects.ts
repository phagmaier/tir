import type { Cover } from "../core/covers.ts";
import { type ReadResult, readDraft } from "../core/draft-file.ts";
import { readFdx } from "../core/fdx/read.ts";
import { readFountainImport } from "../core/fountain/read.ts";
import type { ScriptRead } from "../core/import-report.ts";
import type { DraftInfo, Script } from "../core/model.ts";
import { withoutControlCharacters } from "../core/styled-text.ts";
import type { DraftTexts } from "./draft-texts.ts";
import type { ChangedProject, Library, Project } from "./library.ts";
import { couldNotSave, errorMessage, sentence } from "./messages.ts";
import { emptyScript, FIRST_DRAFT, type Opening, projectName, UNTITLED } from "./opening.ts";
import type { Place, Saver } from "./saving.ts";

export interface Opened {
  readonly name: string;
  readonly text: string;
}

export interface ScriptImport extends ScriptRead {
  readonly format: "fdx" | "fountain";
  readonly fileName: string;
  readonly projectName: string;
  readonly draftName: string;
  readonly targets: readonly Project[];
}

export interface ProjectsSide {
  list(): Promise<Library>;
  read(project: Project, file: string): Promise<string>;
  texts(script: Script): Promise<DraftTexts>;
  create(library: Library, name: string, draftName: string, texts: DraftTexts): Promise<Project>;
  createDraft(project: Project, name: string, texts: DraftTexts): Promise<Project>;
  activate(project: Project, file: string): Promise<Project>;
  rename(library: Library, project: Project, name: string): Promise<ChangedProject>;
  changeCover(project: Project, cover: Cover): Promise<Project>;
  remove(project: { readonly folder: string; readonly version: string }): Promise<void>;
  pick(): Promise<Opened | null>;
  tell(title: string, message: string): Promise<void>;
}

export interface ProjectsWindow {
  show(opening: Opening): void;
  moved(place: Place): void;
  closed(): void;
}

export class Projects {
  private readonly saver: Saver;
  private readonly side: ProjectsSide;
  private readonly window: ProjectsWindow;
  private readonly nameOnScreen: () => string;
  private lastInTurn: Promise<unknown> = Promise.resolve();

  constructor(
    saver: Saver,
    side: ProjectsSide,
    window: ProjectsWindow,
    nameOnScreen: () => string,
  ) {
    this.saver = saver;
    this.side = side;
    this.window = window;
    this.nameOnScreen = nameOnScreen;
  }

  open(project: Project, file = project.info.activeDraft): Promise<boolean> {
    return this.inTurn(async () => {
      const name = project.info.name;
      if (!(await this.saved(`“${name}” was not opened.`))) return false;
      let read: ReadResult;
      try {
        read = readDraft(await this.side.read(project, file));
      } catch (error) {
        read = { ok: false, error: errorMessage(error) };
      }
      if (!read.ok) {
        await this.side.tell(`Tir could not open “${name}”`, read.error);
        return false;
      }
      if (file !== project.info.activeDraft) {
        try {
          project = await this.side.activate(project, file);
        } catch (error) {
          await this.side.tell(`Tir could not open “${name}”`, errorMessage(error));
          return false;
        }
      }
      const opening = { script: read.script, place: { project, file }, name };
      return this.showWhenSaved(opening, `“${name}”`);
    });
  }

  create(name: string, draftName: string): Promise<boolean> {
    return this.inTurn(async () => {
      if (!(await this.saved(`“${name}” was not made.`))) return false;
      const script = emptyScript();
      let project: Project;
      try {
        const texts = await this.side.texts(script);
        project = await this.side.create(await this.side.list(), name, draftName, texts);
      } catch (error) {
        await this.side.tell(`Tir could not make “${name}”`, errorMessage(error));
        return false;
      }
      const opening = {
        script,
        place: { project, file: project.info.activeDraft },
        name: project.info.name,
      };
      return this.showWhenSaved(opening, `“${project.info.name}”, now in the library,`);
    });
  }

  rename(project: Project, name: string): Promise<boolean> {
    return this.inTurn(async () => {
      const was = project.info.name;
      const open = this.isOpen(project.folder);
      if (open && !(await this.saved(`“${was}” was not renamed.`))) return false;
      let change: ChangedProject;
      try {
        change = await this.side.rename(await this.side.list(), project, name);
      } catch (error) {
        await this.side.tell(`Tir could not rename “${was}”`, errorMessage(error));
        return false;
      }
      const { project: renamed, warning } = change;
      this.follow(project.folder, renamed);
      const complete = renamed.info.name === name;
      if (warning) {
        const title = complete
          ? "Project renamed, but not confirmed on disk"
          : `Tir could not finish renaming “${was}”`;
        await this.side.tell(title, warning);
      }
      return complete;
    });
  }

  changeCover(project: Project, cover: Cover): Promise<boolean> {
    return this.inTurn(async () => {
      let covered: Project;
      try {
        covered = await this.side.changeCover(project, cover);
      } catch (error) {
        await this.side.tell(
          `Tir could not change the cover of “${project.info.name}”`,
          errorMessage(error),
        );
        return false;
      }
      this.follow(project.folder, covered);
      return true;
    });
  }

  remove(
    row: { readonly folder: string; readonly version: string },
    name: string,
  ): Promise<boolean> {
    return this.inTurn(async () => {
      const open = this.isOpen(row.folder);
      const saved = !open || (await this.saver.settle());
      try {
        await this.side.remove(row);
      } catch (error) {
        const unsaved = saved ? "" : ` Nor could Tir save it: ${this.saver.failure ?? ""}`;
        await this.side.tell(
          `Tir could not delete “${name}”`,
          `${sentence(errorMessage(error))}${unsaved}`,
        );
        return false;
      }
      if (open) this.window.closed();
      return true;
    });
  }

  exclusive<T>(task: () => Promise<T>): Promise<T> {
    const next = this.lastInTurn.then(task);
    this.lastInTurn = next.catch(failureIsTheCallers);
    return next;
  }

  idle(): Promise<void> {
    return this.lastInTurn.then(() => {});
  }

  async pickScript(): Promise<ScriptImport | null> {
    let name: string | undefined;
    try {
      const picked = await this.side.pick();
      if (!picked) return null;
      name = picked.name;
      const dot = name.lastIndexOf(".");
      const format = name.slice(dot + 1).toLowerCase();
      if (dot < 0 || (format !== "fdx" && format !== "fountain")) {
        throw new Error("Choose a Fountain (.fountain) or Final Draft (.fdx) file.");
      }
      const read = format === "fdx" ? readFdx(picked.text) : readFountainImport(picked.text);
      const stem = withoutControlCharacters(name.slice(0, dot)).trim() || UNTITLED;
      return {
        ...read,
        format,
        fileName: picked.name,
        projectName: projectName(read.script.titlePage, stem),
        draftName: stem,
        targets: (await this.side.list()).projects,
      };
    } catch (error) {
      await this.side.tell(
        name ? `Tir could not import “${name}”` : "Tir could not import the script",
        errorMessage(error),
      );
      return null;
    }
  }

  importFile(source: ScriptImport, folder: string | null): Promise<Place | false> {
    return this.inTurn<Place>(async () => {
      const { fileName, script } = source;
      if (!(await this.saved(`“${fileName}” was not imported.`))) return false;
      try {
        const library = await this.side.list();
        const texts = await this.side.texts(script);
        if (folder === null) {
          const project = await this.side.create(library, source.projectName, FIRST_DRAFT, texts);
          return { project, file: project.info.activeDraft };
        }
        const target = library.projects.find((project) => project.folder === folder);
        if (!target) throw new Error("The chosen project is no longer available.");
        const project = await this.side.createDraft(target, source.draftName, texts);
        const added = appendedDraft(project);
        this.follow(project.folder, project);
        return { project, file: added.file };
      } catch (error) {
        await this.side.tell(`Tir could not import “${fileName}”`, errorMessage(error));
        return false;
      }
    });
  }

  private follow(folder: string, project: Project): void {
    const current = this.saver.where;
    if (current?.project.folder !== folder) return;
    const place = { project, file: current.file };
    this.saver.move(place);
    this.window.moved(place);
  }

  private isOpen(folder: string): boolean {
    return this.saver.where?.project.folder === folder;
  }

  private inTurn<T>(action: () => Promise<T | false>): Promise<T | false> {
    return this.exclusive(() => action().catch(loggedAsNotDone));
  }

  private async showWhenSaved(opening: Opening, what: string): Promise<boolean> {
    if (!(await this.saved(`${what} was not opened.`))) return false;
    this.window.show(opening);
    return true;
  }

  private async saved(after: string): Promise<boolean> {
    if (await this.saver.settle()) return true;
    await this.side.tell(
      couldNotSave(this.nameOnScreen()),
      `${this.saver.failure ?? ""} So the script on screen stays, and ${after}`,
    );
    return false;
  }
}

const failureIsTheCallers = () => {};

function loggedAsNotDone(error: unknown): false {
  console.error(error);
  return false;
}

function appendedDraft({ info }: Project): DraftInfo {
  return info.drafts.at(-1) as DraftInfo;
}
