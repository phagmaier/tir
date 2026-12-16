import { readDraft } from "../core/draft-file.ts";
import { writeFdx } from "../core/fdx/write.ts";
import { exportName } from "../core/file-names.ts";
import { fountainExport } from "../core/fountain/losses.ts";
import type { Script } from "../core/model.ts";
import type { PdfOptions } from "../core/pdf.ts";
import { PdfRefusal, type Refusal, type RefusedPlace } from "../core/pdf-preflight.ts";
import { draftName, withoutDraft } from "../core/project-file.ts";
import type { DraftTexts } from "./draft-texts.ts";
import type { Exported, Tell } from "./ipc.ts";
import type { Project } from "./library.ts";
import { couldNotSave, errorMessage } from "./messages.ts";
import type { Opening } from "./opening.ts";
import type { Place, Saver } from "./saving.ts";
import type { Toast } from "./toast.ts";

export type DraftChange =
  | { readonly kind: "switch"; readonly file: string }
  | { readonly kind: "duplicate" | "rename"; readonly name: string }
  | { readonly kind: "restore"; readonly name: string; readonly script: Script }
  | { readonly kind: "delete" };

export type DraftExport =
  | { readonly kind: "exportFountain" }
  | { readonly kind: "exportFdx" }
  | ({ readonly kind: "exportPdf"; readonly script: Script } & PdfOptions);

export type DraftOutcome =
  | { readonly kind: "opened"; readonly opening: Opening }
  | { readonly kind: "deleted"; readonly opening: Opening; readonly warning: string | null }
  | { readonly kind: "renamed"; readonly moved: Place; readonly warning: string | null };

export interface DraftChangeSide {
  texts(script: Script): Promise<DraftTexts>;
  read(project: Project, file: string): Promise<string>;
  create(project: Project, name: string, texts: DraftTexts): Promise<Project>;
  rename(project: Project, file: string, name: string): Promise<Place & { warning: string | null }>;
  remove(project: Project, file: string): Promise<{ project: Project; warning: string | null }>;
  activate(project: Project, file: string): Promise<Project>;
  readonly tell: Tell;
}

export interface DraftExportSide {
  exportFountain(name: string, text: string): Promise<Exported>;
  exportFdx(name: string, text: string): Promise<Exported>;
  pdf(script: Script, options: PdfOptions): Promise<Uint8Array>;
  exportPdf(name: string, bytes: Uint8Array): Promise<Exported>;
  exported(exported: Exported): void;
  readonly tell: Tell;
  refused(name: string, refusal: Refusal): Promise<RefusedPlace | null>;
  readonly toast: Toast;
  ask(title: string, question: string, yes: string): Promise<boolean>;
}

export async function changeDraft(
  saver: Saver,
  side: DraftChangeSide,
  action: DraftChange,
): Promise<DraftOutcome | null> {
  const place = saver.where;
  if (!place) return null;
  const { project, file } = place;
  const { info } = project;
  if (action.kind === "switch" && action.file === file) return null;
  if (action.kind === "delete" && info.drafts.length === 1) return null;

  const name = draftName(info, file) ?? file;
  const operation =
    action.kind === "switch"
      ? "switch drafts"
      : action.kind === "restore"
        ? "restore this version"
        : `${action.kind} “${name}”`;
  if (!(await saver.settle())) {
    await side.tell(
      couldNotSave(name),
      `${saver.failure ?? ""} The draft on screen stays; Tir did not ${operation}.`,
    );
    return null;
  }

  const opening = (script: Script, next: Project): Opening => ({
    script,
    place: activePlace(next),
    name: info.name,
  });
  const load = async (target: string) => {
    const read = readDraft(await side.read(project, target));
    if (!read.ok) {
      throw new Error(`“${draftName(info, target) ?? target}” could not be read. ${read.error}`);
    }
    return read.script;
  };
  try {
    switch (action.kind) {
      case "duplicate":
      case "restore": {
        const script = action.kind === "restore" ? action.script : saver.snapshot();
        const next = await side.create(project, action.name, await side.texts(script));
        return { kind: "opened", opening: opening(script, next) };
      }
      case "switch": {
        const script = await load(action.file);
        const next = await side.activate(project, action.file);
        return { kind: "opened", opening: opening(script, next) };
      }
      case "rename": {
        const {
          project: renamed,
          file: reached,
          warning,
        } = await side.rename(project, file, action.name);
        return { kind: "renamed", moved: { project: renamed, file: reached }, warning };
      }
      case "delete": {
        const replacement = withoutDraft(info, file).activeDraft;
        const script = await load(replacement);
        const { project: next, warning } = await side.remove(project, file);
        return { kind: "deleted", opening: opening(script, next), warning };
      }
    }
  } catch (error) {
    await side.tell(`Tir could not ${operation}`, errorMessage(error));
    return null;
  }
}

export async function exportDraft(
  saver: Pick<Saver, "where" | "snapshot">,
  side: DraftExportSide,
  action: DraftExport,
): Promise<RefusedPlace | null> {
  const place = saver.where;
  if (!place) return null;
  const { info } = place.project;
  const name = draftName(info, place.file) ?? place.file;
  const fileName = exportName(info.name);
  const written = async (): Promise<Exported | null> => {
    switch (action.kind) {
      case "exportFountain": {
        const { fountain, losses } = fountainExport(saver.snapshot());
        if (
          losses &&
          !(await side.ask(`Fountain cannot hold all of “${name}”`, losses, "Export Fountain"))
        ) {
          return null;
        }
        return side.exportFountain(fileName, fountain);
      }
      case "exportFdx":
        return side.exportFdx(fileName, writeFdx(saver.snapshot()));
      case "exportPdf": {
        const { script, titlePage } = action;
        return side.exportPdf(fileName, await side.pdf(script, { titlePage }));
      }
    }
  };
  try {
    const exported = await written();
    if (exported) side.exported(exported);
  } catch (error) {
    if (error instanceof PdfRefusal) return side.refused(name, error.refusal);
    await side.tell(`Tir could not export “${name}”`, errorMessage(error));
  }
  return null;
}

function activePlace(project: Project): Place {
  return { project, file: project.info.activeDraft };
}
