import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { readDraft } from "../core/draft-file.ts";
import { everyFormat } from "../core/fixtures/scripts.ts";
import type { Script } from "../core/model.ts";
import { copyOf } from "../core/project-file.ts";
import { devScript } from "./development.ts";
import { draftTexts } from "./draft-texts.ts";
import { scriptState } from "./editor.ts";
import { pause } from "./editor-harness.ts";
import {
  DiskSide,
  editing,
  gate,
  Heard,
  harbour,
  inTemporaryLibrary,
  libraryFolder,
  pass,
  salt,
  withHeading,
} from "./fixtures/saving.ts";
import { FailingWorker, inProcessWorker } from "./fixtures/workers.ts";
import {
  DraftChanged,
  RETRY_MS,
  SAVE_WITHIN_MS,
  Saver,
  TYPING_PAUSE_MS,
  textsInWorker,
} from "./saving.ts";

inTemporaryLibrary();

describe("what an export asks of the saver", () => {
  it("still shows a snapshot until the script or title page changes or another script is shown", () => {
    const { saver, typed, undo } = editing(harbour);
    const checked = saver.snapshot();
    expect(saver.stillShows(checked)).toBe(true);
    expect(saver.stillShows({ ...checked })).toBe(false);
    typed("x");
    expect(saver.stillShows(checked)).toBe(false);
    const typedOnce = saver.snapshot();
    undo();
    expect(saver.snapshot().elements).toEqual(checked.elements);
    expect(saver.stillShows(typedOnce)).toBe(false);
    expect(saver.stillShows(checked)).toBe(false);
    const undone = saver.snapshot();
    saver.editTitlePage({ ...harbour.titlePage, contact: "mara@example.test" });
    expect(saver.stillShows(undone)).toBe(false);
    const titled = saver.snapshot();
    saver.show(salt, harbour.titlePage, scriptState(harbour.elements).doc);
    expect(saver.stillShows(titled)).toBe(false);
    const shown = saver.snapshot();
    saver.showOpened(salt, harbour, scriptState(harbour.elements).doc);
    expect(saver.stillShows(shown)).toBe(false);
  });
});

describe("what sync asks of the saver", () => {
  it("has unsaved edits from the first change until a save takes them, and after one fails, and counts each", async () => {
    const { side, saver, typed } = editing(harbour);
    expect(saver.unsaved).toBe(false);
    expect(saver.edits).toBe(0);
    typed("x");
    typed("y");
    expect(saver.unsaved).toBe(true);
    expect(saver.edits).toBe(2);
    await pass(TYPING_PAUSE_MS);
    expect(saver.unsaved).toBe(false);
    side.fail = "No space left on device";
    typed("z");
    await pass(TYPING_PAUSE_MS);
    expect(saver.unsaved).toBe(true);
    expect(saver.edits).toBe(3);
  });

  it("holds saves while held, after the one under way, then saves to where the draft went", async () => {
    const { side, saver, typed } = editing(harbour);
    typed("x");
    const release = gate(side);
    await pass(TYPING_PAUSE_MS);
    expect(side.writing).toBe(1);
    let held = false;
    const holding = saver.holdSaves().then((open) => {
      held = true;
      return open;
    });
    await pass(0);
    expect(held).toBe(false);
    release();
    const open = await holding;
    expect(side.writes).toHaveLength(1);
    typed("y");
    await pass(SAVE_WITHIN_MS * 2);
    expect(side.writes).toHaveLength(1);
    expect(saver.unsaved).toBe(true);
    const moved = { ...salt, file: "Rewrite.tir" };
    saver.move(moved);
    open();
    await pass(TYPING_PAUSE_MS);
    expect(side.writes).toHaveLength(2);
    expect(side.onDisk("Rewrite.tir").draft.elements[0]?.text).toMatch(/^xy/);
    expect(saver.unsaved).toBe(false);
  });

  it("has none while it only checks a just-opened draft's Fountain copy", async () => {
    const side = new DiskSide();
    const release = gate(side);
    const saver = new Saver(side, new Heard());
    saver.showOpened(salt, harbour, scriptState(harbour.elements).doc);
    expect(saver.unsaved).toBe(false);
    release();
    await pass(0);
  });
});

describe("saving after a pause", () => {
  it("saves a moment after typing pauses, not while typing goes on", async () => {
    const { side, heard, typed, script } = editing(harbour);
    expect(heard.states).toEqual([["saved", null]]);
    for (const letter of "Wav") {
      typed(letter);
      await pass(TYPING_PAUSE_MS - 100);
    }
    expect(side.writes).toEqual([]);
    expect(heard.last).toBe("saving");
    await pass(100);
    expect(side.writes).toHaveLength(1);
    expect(side.onDisk().draft).toEqual(script());
    expect(heard.states).toEqual([
      ["saved", null],
      ["saving", null],
      ["saved", null],
    ]);
    await pass(10 * TYPING_PAUSE_MS);
    expect(side.writes).toHaveLength(1);
  });

  it.each([
    ["every element type and format", everyFormat],
    ["the 120-page fixture", devScript(null)],
  ])("writes a Fountain copy that matches the draft at every save: %s", async (_, start) => {
    const { side, typed, script } = editing(start);
    for (const text of ["INT. ", "LIGHTHOUSE - DAWN"]) {
      typed(text);
      await pass(TYPING_PAUSE_MS);
      const { draft, copy } = side.onDisk();
      expect(draft).toEqual(script());
      expect(copy).toEqual(draft);
    }
    expect(side.writes).toHaveLength(2);
  });

  it.each([
    ["title", { title: "The Breakwater" }],
    ["credit", { credit: "Story by" }],
    ["authors", { authors: "Ada Shaw" }],
    ["source", { source: "Based on the novel by Ben Rivers" }],
    ["contact", { contact: "ada@example.com" }],
    ["draftDate", { draftDate: "March 2025" }],
    ["showDraftDate", { showDraftDate: true }],
  ])(
    "marks the draft unsaved after a change to the title page's %s, then saves it",
    async (_, change) => {
      const { side, saver } = editing(harbour);
      const titlePage = { ...harbour.titlePage, ...change };
      saver.editTitlePage(titlePage);
      expect(saver.unsaved).toBe(true);
      await pass(TYPING_PAUSE_MS);
      expect(saver.unsaved).toBe(false);
      expect(side.onDisk().draft.titlePage).toEqual(titlePage);
    },
  );

  it("tells the state of each script it shows to be drawn at once, and the changes after it as they come", async () => {
    const { saver, heard, typed } = editing(harbour);
    typed("x");
    await pass(TYPING_PAUSE_MS);
    saver.showOpened(salt, harbour, scriptState(harbour.elements).doc);
    await pass(0);
    expect(heard.states).toEqual([
      ["saved", null],
      ["saving", null],
      ["saved", null],
      ["saving", null],
      ["saved", null],
    ]);
    expect(heard.drawnAtOnce).toEqual([
      ["saved", null],
      ["saving", null],
    ]);
  });

  it("writes nothing when the script is back as it was saved", async () => {
    const { side, heard, saver, typed, undo } = editing(harbour);
    typed("x");
    undo();
    saver.editTitlePage({ ...harbour.titlePage, title: "The Breakwater" });
    saver.editTitlePage({ ...harbour.titlePage });
    await pass(TYPING_PAUSE_MS);
    expect(side.writes).toEqual([]);
    expect(heard.last).toBe("saved");
  });

  it("saves one at a time, and what is typed during a save after it", async () => {
    const { side, heard, typed, script } = editing(harbour);
    const open = gate(side);
    typed("a");
    await pass(TYPING_PAUSE_MS);
    typed("b");
    await pass(TYPING_PAUSE_MS);
    expect(side.writes).toEqual([]);
    open();
    await pass(0);
    expect(side.writes).toHaveLength(2);
    expect(side.mostAtOnce).toBe(1);
    expect(side.onDisk().draft).toEqual(script());
    expect(heard.last).toBe("saved");
  });

  it("saves title-page-only changes and does not mark a newer title page saved during a write", async () => {
    const { side, heard, saver } = editing(harbour);
    const firstPage = {
      ...harbour.titlePage,
      authors: "Ada Shaw\nBen Rivers",
      draftDate: "Revised draft\nNovember 27",
      showDraftDate: true,
    };
    const open = gate(side);
    saver.editTitlePage(firstPage);
    expect(heard.last).toBe("saving");
    await pass(TYPING_PAUSE_MS);
    expect(side.writing).toBe(1);
    saver.editTitlePage({ ...firstPage, showDraftDate: false });
    open();
    await pass(0);
    expect(side.onDisk().draft.titlePage).toEqual(firstPage);
    expect(heard.last).toBe("saving");
    await pass(TYPING_PAUSE_MS);
    const { draft, copy } = side.onDisk();
    expect(draft).toEqual({ ...harbour, titlePage: { ...firstPage, showDraftDate: false } });
    expect(copy).toEqual(draft);
    expect(heard.last).toBe("saved");
  });

  it("makes a project for a script not in the library at its first save, then saves to it", async () => {
    const { side, heard, typed, script } = editing(harbour, null);
    typed("x");
    await pass(TYPING_PAUSE_MS);
    typed("y");
    await pass(TYPING_PAUSE_MS);
    expect(side.created).toHaveLength(1);
    expect(heard.places.map((place) => place.project.folder)).toEqual(["Untitled"]);
    expect(side.writes).toHaveLength(2);
    expect(side.onDisk().draft).toEqual(script());
  });

  it("saves typing that never pauses, each key at most SAVE_WITHIN_MS after it was typed", async () => {
    const { side, typed, script } = editing(harbour);
    const every = 200;
    const typedAt: [number, string | undefined][] = [];
    for (let now = 0; now < 10_000; now += every) {
      typed("x");
      typedAt.push([now, script().elements[0]?.text]);
      await pass(every);
      const due = typedAt.filter(([at]) => at <= now + every - SAVE_WITHIN_MS).at(-1);
      if (due) {
        const onDisk = side.onDisk().draft.elements[0]?.text ?? "";
        expect(onDisk.length).toBeGreaterThanOrEqual(due[1]?.length ?? 0);
      }
    }
    expect(side.writes.length).toBeLessThanOrEqual(Math.ceil(10_000 / SAVE_WITHIN_MS));
    await pass(TYPING_PAUSE_MS);
    expect(side.onDisk().draft).toEqual(script());
  });

  it("typing on during a long save waits for one save after it, not one a key", async () => {
    const { side, typed, script } = editing(harbour);
    const first = gate(side);
    for (let key = 0; key < 40; key++) {
      typed("a");
      await pass(200);
    }
    expect(side.writes).toEqual([]);
    first();
    const second = gate(side);
    await pass(0);
    expect(side.writes).toHaveLength(1);
    typed("b");
    await pass(200);
    second();
    await pass(0);
    expect(side.writes).toHaveLength(2);
    expect(side.mostAtOnce).toBe(1);
    await pass(TYPING_PAUSE_MS);
    expect(side.writes).toHaveLength(3);
    expect(side.onDisk().draft).toEqual(script());
  });
});

describe("a save that fails", () => {
  it("is told once, tried again, and forgotten once a save succeeds", async () => {
    const { side, heard, saver, typed, script } = editing(harbour);
    side.fail = "No space left on device.";
    typed("x");
    await pass(TYPING_PAUSE_MS);
    expect(heard.states.at(-1)).toEqual([
      "failed",
      "No space left on device. Tir tries again in a moment.",
    ]);
    expect(saver.failure).toBe("No space left on device.");
    await pass(RETRY_MS);
    typed("y");
    await pass(TYPING_PAUSE_MS);
    expect(heard.failures).toEqual(["No space left on device. Tir tries again in a moment."]);
    expect(side.writes).toEqual([]);

    side.fail = null;
    await pass(RETRY_MS);
    expect(side.onDisk().draft).toEqual(script());
    expect(heard.last).toBe("saved");
    expect(saver.failure).toBeNull();
    side.fail = "The draft file “First Draft.tir” is missing.";
    typed("z");
    await pass(TYPING_PAUSE_MS);
    expect(heard.failures).toHaveLength(2);
  });

  it("writes the script again after a save that wrote the draft but not its copy", async () => {
    const { side, heard, typed, undo, script } = editing(harbour);
    typed("a");
    await pass(TYPING_PAUSE_MS);
    pause(1000);
    side.failCopy = true;
    typed("b");
    await pass(TYPING_PAUSE_MS);
    expect(heard.last).toBe("failed");
    side.failCopy = false;
    undo();
    expect(script().elements[0]?.text).toBe("aINT. HARBOUR OFFICE - NIGHT");
    await pass(TYPING_PAUSE_MS);
    const { draft, copy } = side.onDisk();
    expect(draft).toEqual(script());
    expect(copy).toEqual(withHeading(draft, "AINT. HARBOUR OFFICE - NIGHT"));
    expect(heard.last).toBe("saved");
  });

  it("updates only the Fountain copy when opening an older draft", async () => {
    const older = withHeading(harbour, "int. harbour office - night");
    const file = join(libraryFolder(), salt.file);
    const oldCopy = join(libraryFolder(), copyOf(salt.file));
    const held = `${draftTexts(older).draft}\n`;
    writeFileSync(file, held);
    writeFileSync(
      oldCopy,
      "Title: Salt Line\nCredit: Written by\n\nint. harbour office - night\n\nThe gate is locked.\n",
    );
    const side = new DiskSide();
    const heard = new Heard();
    const reopened = new Saver(side, heard);
    reopened.showOpened(salt, older, scriptState(older.elements).doc);
    await pass(0);
    expect(side.onDisk()).toEqual({ draft: older, copy: harbour });
    expect(readFileSync(file, "utf8")).toBe(held);
    expect(heard.last).toBe("saved");
  });

  it("keeps the reopened draft and does not report Saved until its copy is repaired", async () => {
    const { side, typed, script } = editing(harbour);
    await side.write(salt, draftTexts(harbour));
    side.failCopy = true;
    typed("a");
    await pass(TYPING_PAUSE_MS);
    expect(side.onDisk()).toEqual({ draft: script(), copy: harbour });
    vi.clearAllTimers();

    const file = join(libraryFolder(), salt.file);
    const nonCanonical = `${readFileSync(file, "utf8")}\n`;
    writeFileSync(file, nonCanonical);
    const read = readDraft(nonCanonical);
    if (!read.ok) throw new Error(read.error);

    const disk = new DiskSide();
    disk.failCopy = true;
    const heard = new Heard();
    const reopened = new Saver(disk, heard);
    reopened.showOpened(salt, read.script, scriptState(read.script.elements).doc);
    expect(heard.last).toBe("saving");
    await pass(0);
    expect(heard.last).toBe("failed");
    expect(heard.failures[0]).toBe(
      "Tir could not check or repair the Fountain copy. No space left on device. Tir tries again in a moment.",
    );
    expect(disk.onDisk()).toEqual({ draft: read.script, copy: harbour });

    disk.failCopy = false;
    await pass(RETRY_MS);
    expect(disk.onDisk()).toEqual({
      draft: read.script,
      copy: withHeading(read.script, "AINT. HARBOUR OFFICE - NIGHT"),
    });
    expect(readFileSync(file, "utf8")).toBe(nonCanonical);
    expect(heard.last).toBe("saved");
  });

  it("repairs both files if a full save fails during recovery and the writer undoes the edit", async () => {
    const { side, saver, typed, undo, script, heard } = editing(harbour);
    await side.write(salt, draftTexts(harbour));
    side.failCopy = true;
    saver.showOpened(salt, harbour, scriptState(harbour.elements).doc);
    await pass(0);
    typed("a");
    await pass(TYPING_PAUSE_MS);
    expect(side.onDisk()).toEqual({ draft: script(), copy: harbour });

    undo();
    side.failCopy = false;
    await pass(TYPING_PAUSE_MS);
    expect(side.onDisk()).toEqual({ draft: harbour, copy: harbour });
    expect(heard.last).toBe("saved");
  });

  it("lets the writer leave a reopened draft whose copy alone could not be repaired", async () => {
    const { side, saver, typed } = editing(harbour);
    await side.write(salt, draftTexts(harbour));
    side.failCopy = true;
    saver.showOpened(salt, harbour, scriptState(harbour.elements).doc);
    await pass(0);
    expect(await saver.settle()).toBe(true);
    expect(saver.failure).toBe(
      "Tir could not check or repair the Fountain copy. No space left on device.",
    );
    const open = gate(side);
    const settled = saver.settle();
    typed("a");
    open();
    expect(await settled).toBe(false);
  });

  it("says how to keep what is on screen when the draft changed on disk, without promising a retry", async () => {
    const { side, heard, saver, typed } = editing(harbour);
    const refused =
      "“First Draft” has changed on disk since Tir opened it, perhaps by a git pull, so Tir saved nothing over it.";
    side.fail = new DraftChanged(refused);
    typed("x");
    await pass(TYPING_PAUSE_MS);
    expect(heard.last).toBe("failed");
    expect(heard.failures).toHaveLength(1);
    const told = heard.failures[0] ?? "";
    expect(told.startsWith(`${refused} `)).toBe(true);
    expect(told).toContain("Export Final Draft");
    expect(told).not.toContain("tries again");
    expect(saver.failure).toBe(told);
    expect(heard.states.at(-1)).toEqual(["failed", told]);
  });

  it("tries again after the draft changed on disk, and saves once it is back as Tir last saw it", async () => {
    const { side, heard, typed, script } = editing(harbour);
    side.fail = new DraftChanged("“First Draft” has changed on disk since Tir opened it.");
    typed("x");
    await pass(TYPING_PAUSE_MS);
    expect(heard.last).toBe("failed");
    side.fail = null;
    await pass(RETRY_MS);
    expect(side.onDisk().draft).toEqual(script());
    expect(heard.last).toBe("saved");
    expect(heard.failures).toHaveLength(1);
  });
});

describe("making a save's texts", () => {
  it("makes them in the worker, which rejects with the reason it cannot write a script", async () => {
    const worker = await inProcessWorker(() => import("./draft-texts.worker.ts"));
    const texts = textsInWorker(() => worker as unknown as Worker);
    expect(await texts(harbour)).toEqual(draftTexts(harbour));
    const unwritable: Script = {
      ...harbour,
      elements: [{ type: "action", text: "Rain.", dual: true }],
    };
    expect(() => draftTexts(unwritable)).toThrow("is not a character cue");
    await expect(texts(unwritable)).rejects.toThrow(
      "Tir made a draft file it could not read back. The draft file is damaged: element 1 is marked as dual dialogue but is not a character cue.",
    );
    expect(worker.posted).toHaveLength(2);
  });

  it("makes them on the interface thread when no worker can be made", async () => {
    const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
    const texts = textsInWorker(() => {
      throw new Error("Workers are not allowed here.");
    });
    expect(await texts(harbour)).toEqual(draftTexts(harbour));
    quiet.mockRestore();
  });

  it("makes them on the interface thread once the worker fails, for the waiting saves too", async () => {
    const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
    const worker = new FailingWorker();
    const texts = textsInWorker(() => worker as unknown as Worker);
    const waiting = texts(harbour);
    expect(worker.posted).toHaveLength(1);
    worker.fail();
    expect(await waiting).toEqual(draftTexts(harbour));
    expect(await texts(everyFormat)).toEqual(draftTexts(everyFormat));
    expect(worker.posted).toHaveLength(1);
    quiet.mockRestore();
  });
});

describe("saving at once", () => {
  it("waits for the save under way, then saves what is on screen", async () => {
    const { side, saver, typed, script } = editing(harbour);
    const open = gate(side);
    typed("a");
    await pass(TYPING_PAUSE_MS);
    typed("b");
    let settled: boolean | undefined;
    void saver.settle().then((saved) => {
      settled = saved;
    });
    await pass(0);
    expect(settled).toBeUndefined();
    open();
    await pass(0);
    expect(settled).toBe(true);
    expect(side.onDisk().draft).toEqual(script());
  });

  it("answers false when it cannot save, leaving the telling to its caller", async () => {
    const { side, heard, saver, typed } = editing(harbour);
    side.fail = "Permission denied.";
    typed("a");
    expect(await saver.settle()).toBe(false);
    expect(saver.failure).toBe("Permission denied.");
    expect(heard.failures).toEqual([]);
  });

  it("tells a failure itself when asked to report it, once until a save succeeds", async () => {
    const { side, heard, saver, typed } = editing(harbour);
    side.fail = "Permission denied.";
    typed("a");
    expect(await saver.settleReportingFailure()).toBe(false);
    expect(heard.failures).toEqual(["Permission denied. Tir tries again in a moment."]);
    expect(await saver.settleReportingFailure()).toBe(false);
    await pass(RETRY_MS);
    expect(heard.failures).toEqual(["Permission denied. Tir tries again in a moment."]);
    side.fail = null;
    expect(await saver.settleReportingFailure()).toBe(true);
  });
});
