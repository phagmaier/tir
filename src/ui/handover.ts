import { couldNotSave } from "./messages.ts";
import type { Saver } from "./saving.ts";

export interface CloseSide {
  hold(): Promise<void>;
  written(): Promise<void>;
  close(): Promise<void>;
  ask(title: string, question: string, yes: string): Promise<boolean>;
}

function blurBeforeWebKitDropsThePage(): void {
  const focused = document.activeElement;
  if (focused instanceof HTMLElement) focused.blur();
}

export function closer(
  saver: Saver,
  side: CloseSide,
  editable: (on: boolean) => void,
  projectName: () => string,
): () => Promise<void> {
  let closing = false;
  return async () => {
    if (closing) return;
    closing = true;
    editable(false);
    try {
      const close =
        (await saver.settle()) ||
        (await side.ask(
          couldNotSave(projectName()),
          `${saver.failure ?? ""} Closing now loses what was written since the last save.`,
          "Close without saving",
        ));
      if (close) {
        await side.written();
        blurBeforeWebKitDropsThePage();
        await side.close();
        return;
      }
    } catch (error) {
      console.error("Tir could not close:", error);
    }
    await side.hold().catch(console.error);
    editable(true);
    closing = false;
  };
}

export interface BackupOpenSide {
  idle(): Promise<void>;
  wanted(): boolean;
  settingsWritten(): Promise<void>;
  open(address: string): Promise<boolean>;
}

export function backupOpener(
  saver: Saver,
  side: BackupOpenSide,
  editable: (on: boolean) => void,
): (address: string) => Promise<boolean> {
  return async (address) => {
    await side.idle();
    if (!side.wanted()) return false;
    editable(false);
    let opened = false;
    try {
      if (!(await saver.settle())) {
        throw new Error(saver.failure ?? "Tir could not save the current draft.");
      }
      await side.settingsWritten();
      if (side.wanted()) opened = await side.open(address);
      return opened;
    } finally {
      if (!opened) editable(true);
    }
  };
}

export interface LibraryMoveHandover {
  idle(): Promise<void>;
  wanted(): boolean;
  settingsWritten(): Promise<void>;
  move(name: string): Promise<void>;
}

export const DRAFT_NOT_SAVED = "Tir could not save the draft on screen, so nothing was moved.";

export function libraryMover(
  saver: Saver,
  side: LibraryMoveHandover,
  editable: (on: boolean) => void,
): (name: string) => Promise<boolean> {
  return async (name) => {
    await side.idle();
    if (!side.wanted()) return false;
    editable(false);
    let moving = false;
    try {
      if (!(await saver.settle())) {
        throw new Error(`${DRAFT_NOT_SAVED} ${saver.failure ?? ""}`.trim());
      }
      await side.settingsWritten();
      if (!side.wanted()) return false;
      await side.move(name);
      moving = true;
      return true;
    } finally {
      if (!moving) editable(true);
    }
  };
}
