import { type BackupStatus, type Coverage, NOT_CONNECTED } from "./backup.ts";
import { BackupPanel } from "./backup-panel.ts";
import { call, onEvent, type Tell } from "./ipc.ts";
import { libraryPlace, listLibrary } from "./library.ts";
import { couldNotSave, errorMessage, SHOW_IN_FOLDER } from "./messages.ts";
import type { Saver, SaveStatus } from "./saving.ts";
import { type StatusIndicator, statusIndicator } from "./status-indicator.ts";
import type { Toast } from "./toast.ts";

export interface BackupWiringSide {
  readonly saver: Pick<Saver, "where" | "failure" | "settle" | "settleReportingFailure">;
  readonly toast: Toast;
  readonly tell: Tell;
  projectShown(): string;
  openBackup(address: string): Promise<boolean>;
  moveLibrary(name: string): Promise<boolean>;
  focusWritingWindow(): void;
  closing(): boolean;
  screenShown(): boolean;
  savedOnScreen(status: SaveStatus): void;
  backupOnScreen(status: BackupStatus): void;
  heard(status: BackupStatus): void;
}

async function libraryCounts(): Promise<{ projects: number; drafts: number }> {
  const { projects } = await listLibrary();
  const drafts = projects.reduce((count, project) => count + project.info.drafts.length, 0);
  return { projects: projects.length, drafts };
}

export class BackupWiring {
  readonly panel: BackupPanel;
  private readonly indicator: StatusIndicator;
  private readonly side: BackupWiringSide;
  private heardStatus: BackupStatus = NOT_CONNECTED;
  private bringingIn = false;
  private saved: SaveStatus = { state: "saved" };
  private savesHeard = 0;

  constructor(statusBar: HTMLElement, statusWork: HTMLElement, side: BackupWiringSide) {
    this.side = side;
    this.panel = new BackupPanel(statusBar, {
      status: () => this.shown,
      saved: () => this.saved,
      place: libraryPlace,
      showLibrary: () =>
        void call("show_library").catch((error: unknown) =>
          side.tell(SHOW_IN_FOLDER, errorMessage(error)),
        ),
      backUpNow: () => this.backUpNow(),
      connect: (address) => call("connect_repository", { address }),
      openBackup: side.openBackup,
      libraryMovePlace: () => call("library_move_place"),
      chooseLibraryLocation: () => call("choose_library_location"),
      moveLibrary: side.moveLibrary,
      library: libraryCounts,
      toast: side.toast,
      focusScript: side.focusWritingWindow,
    });
    this.indicator = statusIndicator(statusWork, (anchor) => {
      if (!side.closing()) this.panel.toggle(anchor);
    });
  }

  get status(): BackupStatus {
    return this.heardStatus;
  }

  get lastSaved(): SaveStatus {
    return this.saved;
  }

  private get shown(): BackupStatus {
    return this.bringingIn
      ? { ...this.heardStatus, state: "updating", refused: null }
      : this.heardStatus;
  }

  savedChanged(status: SaveStatus): void {
    this.heardSaved(status);
    this.indicator.saved(status);
    this.showSaved(status);
  }

  savedShownAtOnce(status: SaveStatus): void {
    this.heardSaved(status);
    this.indicator.savedAtOnce(status);
    this.showSaved(status);
  }

  private heardSaved(status: SaveStatus): void {
    this.saved = status;
    this.savesHeard++;
  }

  private showSaved(status: SaveStatus): void {
    this.panel.update();
    if (this.side.screenShown()) this.side.savedOnScreen(status);
  }

  showBringingIn(on: boolean): void {
    this.bringingIn = on;
    this.show();
  }

  heard(status: BackupStatus): void {
    if (status.version < this.heardStatus.version) return;
    this.heardStatus = status;
    this.show();
    this.side.heard(status);
  }

  private show(): void {
    const status = this.shown;
    this.indicator.backup(status);
    this.side.backupOnScreen(status);
    this.panel.update();
  }

  async listen(): Promise<void> {
    await onEvent("tir://backup", (status) => this.heard(status));
    await onEvent("tir://library-move", () => this.panel.libraryMoveWaiting());
    void this.askAgain();
  }

  async askAgain(): Promise<void> {
    await call("backup_status")
      .then((status) => this.heard(status))
      .catch(console.error);
  }

  private async backUpNow(): Promise<BackupStatus | null> {
    const { saver } = this.side;
    if (await saver.settle()) return call("back_up_now");
    await this.side.tell(couldNotSave(this.side.projectShown()), saver.failure ?? "");
    return null;
  }

  async backupOf(folder: string, file?: string): Promise<Coverage> {
    const ask = () =>
      call("backup_of", { folder, draft: file ?? null }).catch(() => "unknown" as const);
    const { saver } = this.side;
    if (saver.where?.project.folder !== folder) return ask();
    if (!(await saver.settleReportingFailure())) return "unknown";
    const savesBefore = this.savesHeard;
    const coverage = await ask();
    return this.savesHeard === savesBefore ? coverage : "unknown";
  }
}
