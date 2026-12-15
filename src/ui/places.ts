import {
  type DraftAt,
  keptPlace,
  placeFor,
  type Restored,
  restoredPlace,
  type ScriptPlace,
  withPlace,
} from "../core/places.ts";
import { draftIdentity, projectIdentity } from "../core/project-file.ts";
import type { Settings } from "../core/settings.ts";
import type { Library } from "./library.ts";
import type { Place } from "./saving.ts";

export interface PlacesSide {
  settings(): Settings;
  save(change: Pick<Settings, "places">): void;
  listed(): Library | null;
}

function draftAt({ project, file }: Place): DraftAt | null {
  const { info, folder } = project;
  const draft = draftIdentity(info, folder, file);
  if (draft === undefined) return null;
  return { project: projectIdentity(info, folder), draft, folder, file };
}

function heldElsewhere(library: Library | null, at: DraftAt): boolean {
  if (!library) return true;
  return library.projects.some(
    ({ folder, info }) =>
      folder !== at.folder &&
      projectIdentity(info, folder) === at.project &&
      info.drafts.some(({ file }) => draftIdentity(info, folder, file) === at.draft),
  );
}

export class Places {
  private readonly side: PlacesSide;

  constructor(side: PlacesSide) {
    this.side = side;
  }

  keep(place: Place, left: ScriptPlace): void {
    const at = draftAt(place);
    if (!at) return;
    const { library, places } = this.side.settings();
    const next = withPlace(places, keptPlace(library, at, left));
    if (next !== places) this.side.save({ places: next });
  }

  restoredFor(place: Place, texts: readonly string[]): Restored | null {
    const at = draftAt(place);
    if (!at) return null;
    const { library, places } = this.side.settings();
    const kept = placeFor(places, library, at, heldElsewhere(this.side.listed(), at));
    return kept ? restoredPlace(texts, kept) : null;
  }
}
