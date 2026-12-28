// @vitest-environment happy-dom
import { describe, expect, it, onTestFinished, vi } from "vitest";
import {
  type DiskSide,
  editing,
  gate,
  harbour,
  inTemporaryLibrary,
  pass,
} from "./fixtures/saving.ts";
import {
  type BackupOpenSide,
  backupOpener,
  type CloseSide,
  closer,
  DRAFT_NOT_SAVED,
  type LibraryMoveHandover,
  libraryMover,
} from "./handover.ts";
import { TYPING_PAUSE_MS } from "./saving.ts";

inTemporaryLibrary();

describe("closing", () => {
  function closing(answer: boolean[] = []) {
    const did: string[] = [];
    const side: CloseSide = {
      hold: async () => {
        did.push("hold");
      },
      written: async () => {},
      close: async () => {
        did.push("close");
      },
      ask: async (title) => {
        did.push(`ask ${title}`);
        return answer.shift() ?? false;
      },
    };
    return { did, side, editable: (on: boolean) => did.push(on ? "editable" : "frozen") };
  }

  it("mid-save, waits for the save, saves what was typed since, and only then closes, whatever asks again meanwhile", async () => {
    const { side, saver, typed, script } = editing(harbour);
    const window = closing();
    const close = closer(saver, window.side, window.editable, () => "Salt Line");
    const open = gate(side);
    typed("a");
    await pass(TYPING_PAUSE_MS);
    typed("b");
    const closed = close();
    void close();
    await pass(0);
    expect(window.did).toEqual(["frozen"]);
    open();
    await closed;
    expect(window.did).toEqual(["frozen", "close"]);
    expect(side.writes).toHaveLength(2);
    expect(side.onDisk().draft).toEqual(script());
    expect(side.onDisk().draft.elements[0]?.text).toBe("abINT. HARBOUR OFFICE - NIGHT");
  });

  it("takes focus from the page only once everything is written, just before the window closes", async () => {
    const { saver } = editing(harbour);
    const field = document.body.appendChild(document.createElement("textarea"));
    onTestFinished(() => field.remove());
    const focusedAt: Record<string, boolean> = {};
    const window = closing();
    window.side.written = async () => {
      focusedAt.written = document.activeElement === field;
    };
    window.side.close = async () => {
      focusedAt.close = document.activeElement === field;
    };
    field.focus();
    await closer(saver, window.side, window.editable, () => "Salt Line")();
    expect(focusedAt).toEqual({ written: true, close: false });
  });

  it("when the save fails, closes only if the writer chooses to, and otherwise lets typing go on", async () => {
    const { side, saver, typed } = editing(harbour);
    const window = closing([false, true]);
    const close = closer(saver, window.side, window.editable, () => "Salt Line");
    side.fail = "No space left on device.";
    typed("a");
    await close();
    expect(window.did).toEqual([
      "frozen",
      "ask Tir could not save “Salt Line”",
      "hold",
      "editable",
    ]);
    await close();
    expect(window.did.slice(4)).toEqual(["frozen", "ask Tir could not save “Salt Line”", "close"]);
  });

  it("lets typing go on, logging why, when the window cannot close or be held open", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const { saver } = editing(harbour);
    const window = closing();
    const stayed = new Error("The window stayed.");
    const unheld = new Error("Tir could not hold the window.");
    window.side.close = async () => {
      window.did.push("close");
      throw stayed;
    };
    window.side.hold = async () => {
      window.did.push("hold");
      throw unheld;
    };
    const close = closer(saver, window.side, window.editable, () => "Salt Line");
    await close();
    expect(window.did).toEqual(["frozen", "close", "hold", "editable"]);
    expect(error.mock.calls).toEqual([["Tir could not close:", stayed], [unheld]]);
    await close();
    expect(window.did.slice(4)).toEqual(["frozen", "close", "hold", "editable"]);
    error.mockRestore();
  });
});

describe("opening a backup", () => {
  const address = "git@github.com:you/screenplays.git";

  function handover(disk: DiskSide, opens: () => Promise<boolean>, wanted = () => true) {
    const did: string[] = [];
    const side: BackupOpenSide = {
      idle: async () => {
        did.push("idle");
      },
      wanted,
      settingsWritten: async () => {
        did.push("settings");
      },
      open: (to) => {
        did.push(`open ${to} over “${disk.onDisk().draft.elements[0]?.text}”`);
        return opens();
      },
    };
    return { did, side, editable: (on: boolean) => did.push(on ? "editable" : "frozen") };
  }

  it("saves what was typed and the settings before opening, and keeps typing stopped for the restart", async () => {
    const { side, saver, typed } = editing(harbour);
    const window = handover(side, async () => true);
    typed("a");
    expect(await backupOpener(saver, window.side, window.editable)(address)).toBe(true);
    expect(window.did).toEqual([
      "idle",
      "frozen",
      "settings",
      `open ${address} over “aINT. HARBOUR OFFICE - NIGHT”`,
    ]);
  });

  it("never opens after a failed save, and gives the reason with typing back", async () => {
    const { side, saver, typed } = editing(harbour);
    const window = handover(side, async () => true);
    side.fail = "No space left on device.";
    typed("a");
    await expect(backupOpener(saver, window.side, window.editable)(address)).rejects.toThrow(
      "No space left on device.",
    );
    expect(window.did).toEqual(["idle", "frozen", "editable"]);
  });

  it("does nothing once Tir is closing", async () => {
    const { side, saver, typed } = editing(harbour);
    const window = handover(
      side,
      async () => true,
      () => false,
    );
    typed("a");
    expect(await backupOpener(saver, window.side, window.editable)(address)).toBe(false);
    expect(window.did).toEqual(["idle"]);
  });

  it("does not open once Tir starts closing during the save, and gives typing back", async () => {
    const { side, saver, typed } = editing(harbour);
    let closing = false;
    const window = handover(
      side,
      async () => true,
      () => !closing,
    );
    const open = gate(side);
    typed("a");
    const opening = backupOpener(saver, window.side, window.editable)(address);
    await pass(0);
    closing = true;
    open();
    expect(await opening).toBe(false);
    expect(window.did).toEqual(["idle", "frozen", "settings", "editable"]);
  });

  it("gives typing back when the writer cancels", async () => {
    const { side, saver, typed } = editing(harbour);
    const window = handover(side, async () => false);
    typed("a");
    expect(await backupOpener(saver, window.side, window.editable)(address)).toBe(false);
    expect(window.did.slice(-2)).toEqual([
      `open ${address} over “aINT. HARBOUR OFFICE - NIGHT”`,
      "editable",
    ]);
  });

  it("gives typing back when the backup cannot be opened", async () => {
    const { side, saver, typed } = editing(harbour);
    const window = handover(side, async () => {
      throw new Error("The download failed.");
    });
    typed("a");
    await expect(backupOpener(saver, window.side, window.editable)(address)).rejects.toThrow(
      "The download failed.",
    );
    expect(window.did.slice(-2)).toEqual([
      `open ${address} over “aINT. HARBOUR OFFICE - NIGHT”`,
      "editable",
    ]);
  });
});

describe("moving the library", () => {
  function handover(
    disk: DiskSide,
    moves: () => Promise<void> = async () => {},
    wanted = () => true,
  ) {
    const did: string[] = [];
    const side: LibraryMoveHandover = {
      idle: async () => {
        did.push("idle");
      },
      wanted,
      settingsWritten: async () => {
        did.push("settings");
      },
      move: (name) => {
        did.push(`move to ${name} over “${disk.onDisk().draft.elements[0]?.text}”`);
        return moves();
      },
    };
    return { did, side, editable: (on: boolean) => did.push(on ? "editable" : "frozen") };
  }

  it("saves what was typed and the settings before moving, and keeps typing stopped for the restart", async () => {
    const { side, saver, typed } = editing(harbour);
    const window = handover(side);
    typed("a");
    expect(await libraryMover(saver, window.side, window.editable)("Scripts")).toBe(true);
    expect(window.did).toEqual([
      "idle",
      "frozen",
      "settings",
      "move to Scripts over “aINT. HARBOUR OFFICE - NIGHT”",
    ]);
  });

  it("stops before the backup does when the draft can't be saved, giving the reason and the window back", async () => {
    const { side, saver, typed } = editing(harbour);
    const window = handover(side);
    side.fail = "No space left on device.";
    typed("a");
    await expect(libraryMover(saver, window.side, window.editable)("Scripts")).rejects.toThrow(
      `${DRAFT_NOT_SAVED} No space left on device.`,
    );
    expect(window.did).toEqual(["idle", "frozen", "editable"]);
  });

  it("gives the window back with Tir's reason when the move is refused", async () => {
    const { side, saver, typed } = editing(harbour);
    const window = handover(side, async () => {
      throw new Error("Something in that folder is already called “Scripts”.");
    });
    typed("a");
    await expect(libraryMover(saver, window.side, window.editable)("Scripts")).rejects.toThrow(
      "already called “Scripts”",
    );
    expect(window.did.at(-1)).toBe("editable");
  });

  it("does nothing once Tir is closing, and gives typing back if closing starts during the save", async () => {
    const { side, saver, typed } = editing(harbour);
    const closed = handover(side, undefined, () => false);
    expect(await libraryMover(saver, closed.side, closed.editable)("Scripts")).toBe(false);
    expect(closed.did).toEqual(["idle"]);
    let closing = false;
    const window = handover(side, undefined, () => !closing);
    const open = gate(side);
    typed("a");
    const moving = libraryMover(saver, window.side, window.editable)("Scripts");
    await pass(0);
    closing = true;
    open();
    expect(await moving).toBe(false);
    expect(window.did).toEqual(["idle", "frozen", "settings", "editable"]);
  });
});
