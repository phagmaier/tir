import { readDraft } from "../core/draft-file.ts";
import { DICTIONARY, draftName, manifestPath } from "../core/project-file.ts";
import type { BackupStatus, Change } from "./backup.ts";
import type { BackupWiring } from "./backup-wiring.ts";
import type { Fate } from "./fate.ts";
import { call, type Tell } from "./ipc.ts";
import type { Library, Project } from "./library.ts";
import { errorMessage } from "./messages.ts";
import type { Opening } from "./opening.ts";
import type { Place, Saver } from "./saving.ts";
import { type OnScreen, Sync } from "./sync.ts";
import { SyncBanner } from "./sync-banner.ts";
import type { Toast } from "./toast.ts";

export interface ArrivalSide {
  readonly saver: Pick<Saver, "where" | "unsaved">;
  readonly tell: Tell;
  list(): Promise<Library>;
  open(project: Project, file: string): Promise<string>;
  follow(place: Place): void;
  replace(opening: Opening): void;
  closeToProjects(): void;
  notRebound(place: Place): void;
  filesChanged(changes: readonly Change[]): void;
  relist(): void;
  refreshDictionary(): Promise<void>;
}

const NOT_REBOUND =
  "The draft on screen could not be rebound. To keep your edits, choose Export Final Draft in the Export menu.";

async function listedProject(side: ArrivalSide, folder: string, file: string): Promise<Project> {
  const project = (await side.list()).projects.find((entry) => entry.folder === folder);
  if (!project?.info.drafts.some((entry) => entry.file === file)) {
    throw new Error(`Tir could not find “${file}” in the project at “${folder}”.`);
  }
  return project;
}

async function showFate(
  changes: readonly Change[],
  fate: Fate,
  place: Place,
  side: ArrivalSide,
): Promise<void> {
  const { folder } = place.project;
  switch (fate.kind) {
    case "same": {
      if (changes.some(({ path }) => path === manifestPath(folder))) {
        side.follow({ project: await listedProject(side, folder, place.file), file: place.file });
      }
      return;
    }
    case "changed": {
      const at = fate.at ?? { folder, file: place.file };
      const project = await listedProject(side, at.folder, at.file);
      const read = readDraft(await side.open(project, at.file));
      if (!read.ok) throw new Error(read.error);
      side.replace({
        script: read.script,
        place: { project, file: at.file },
        name: project.info.name,
      });
      return;
    }
    case "moved":
    case "copied": {
      const project = await listedProject(side, fate.folder, fate.file);
      await side.open(project, fate.file);
      side.follow({ project, file: fate.file });
      return;
    }
    case "deleted":
      side.closeToProjects();
      return;
  }
}

export async function showArrival(
  changes: readonly Change[],
  fate: Fate | null,
  side: ArrivalSide,
): Promise<void> {
  const { saver } = side;
  const place = saver.where;
  try {
    side.filesChanged(changes);
    if (place && fate) await showFate(changes, fate, place, side);
  } catch (error) {
    if (place && saver.where === place) {
      side.notRebound(place);
      if (saver.unsaved) throw new Error(`${errorMessage(error)}\n\n${NOT_REBOUND}`);
      side.closeToProjects();
    }
    throw error;
  } finally {
    side.relist();
    if (changes.some(({ path }) => path === DICTIONARY)) {
      void side
        .refreshDictionary()
        .catch((error) => side.tell("Tir could not refresh the dictionary", errorMessage(error)));
    }
  }
}

export interface SyncWiringSide {
  readonly saver: Pick<
    Saver,
    "where" | "unsaved" | "edits" | "settleReportingFailure" | "holdSaves"
  >;
  readonly backup: Pick<BackupWiring, "status" | "showBringingIn" | "askAgain">;
  readonly arrival: ArrivalSide;
  readonly tell: Tell;
  readonly toast: Toast;
  inView(): boolean;
  busy(): boolean;
  dialogOpen(): boolean;
  focusWritingWindow(): void;
  exclusive<T>(task: () => Promise<T>): Promise<T>;
  syncing(on: boolean): void;
  hold(on: boolean): void;
}

function onScreen(saver: SyncWiringSide["saver"], inView: boolean): OnScreen | null {
  const place = saver.where;
  if (!place) return null;
  const { folder, info } = place.project;
  return {
    folder,
    file: place.file,
    name: draftName(info, place.file) ?? place.file,
    project: info.name,
    inView,
  };
}

export class SyncWiring {
  readonly banner: SyncBanner;
  private readonly sync: Sync;

  constructor(side: SyncWiringSide) {
    const { saver, backup } = side;
    this.banner = new SyncBanner({
      load: () => void this.sync.load(),
      hiddenWithFocus: () => {
        if (!side.dialogOpen()) side.focusWritingWindow();
      },
    });
    this.sync = new Sync({
      status: () => backup.status,
      onScreen: () => onScreen(saver, side.inView()),
      unsaved: () => saver.unsaved,
      edits: () => saver.edits,
      busy: side.busy,
      focused: () => document.hasFocus(),
      now: () => performance.now(),
      settle: () => saver.settleReportingFailure(),
      bringIn: async (keep) => {
        const brought = await call("bring_in", { keep });
        await backup.askAgain();
        return brought;
      },
      describe: () => call("describe_divergence"),
      combine: (plan) => call("combine", { plan }),
      holdSaves: () => saver.holdSaves(),
      today: () => new Date(),
      tell: side.tell,
      exclusive: side.exclusive,
      syncing: (on) => {
        side.syncing(on);
        this.banner.waiting = on;
        backup.showBringingIn(on);
      },
      hold: side.hold,
      arrived: (changes, fate) => showArrival(changes, fate, side.arrival),
      banner: (text) => this.banner.show(text),
      toast: side.toast,
    });
    document.addEventListener("close", () => this.wake(), true);
  }

  wake(): void {
    queueMicrotask(() => void this.sync.changed());
  }

  changed(): void {
    void this.sync.changed();
  }

  heard(status: BackupStatus): void {
    void this.sync.heard(status);
  }

  listen(): void {
    addEventListener("focus", () => {
      void call("glance_at_github").catch(console.error);
      this.sync.focused();
    });
    addEventListener("blur", () => this.sync.blurred());
    this.sync.launched();
  }
}
