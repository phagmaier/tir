import { CommandError, call, type Tell } from "./ipc.ts";
import { createProjectTellingWarning, listLibrary } from "./library.ts";
import { FIRST_DRAFT, projectName, UNTITLED } from "./opening.ts";
import { DraftChanged, type Place, type SaveSide } from "./saving.ts";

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
      return withSaveFailures(
        call("write_draft", {
          folder: place.project.folder,
          draft: place.file,
          text: made.draft,
          copy: made.copy,
        }),
      );
    },
    reconcileCopy(place, copy) {
      refuseNotRebound(place);
      return withSaveFailures(
        call("reconcile_copy", { folder: place.project.folder, draft: place.file, copy }),
      );
    },
    async create(script, made) {
      const name = projectName(script.titlePage, UNTITLED);
      const library = await listLibrary();
      const project = await createProjectTellingWarning(tell, library, name, FIRST_DRAFT, made);
      return { project, file: project.info.activeDraft };
    },
  };
}

function withSaveFailures(saving: Promise<void>): Promise<void> {
  return saving.catch((error: unknown) => {
    throw error instanceof CommandError && error.kind === "changed"
      ? new DraftChanged(error.message)
      : error;
  });
}
