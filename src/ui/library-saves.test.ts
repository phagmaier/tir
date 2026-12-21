import { afterEach, describe, expect, it, vi } from "vitest";
import { ANOTHER_SHOWING_FOREST, IDENTITY_SHOWING, inOrder } from "../core/fixtures/identities.ts";
import { newTitlePage } from "../core/model.ts";
import { drawIdentities } from "./fixtures/identities.ts";
import { identifiedAs, listedProject } from "./fixtures/projects.ts";
import { CommandError } from "./ipc.ts";
import { librarySaves } from "./library-saves.ts";
import { DraftChanged, type Place } from "./saving.ts";

const { invoke } = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock("@tauri-apps/api/core", () => ({ invoke }));

afterEach(() => {
  invoke.mockReset();
  vi.restoreAllMocks();
});

const texts = { draft: '{"format": "tir-draft"}\n', copy: "INT. HARBOUR OFFICE - NIGHT\n" };
const CHANGED = "“First Draft.tir” has changed on disk since Tir read it.";

const onSalt: Place = { project: listedProject("Salt Line"), file: "First Draft.tir" };

function library(notRebound: Place | null) {
  invoke.mockImplementation(async (command: string) =>
    command === "list_library" ? { names: [], projects: [] } : null,
  );
  const told: string[] = [];
  const saves = librarySaves(
    async () => texts,
    async (title) => {
      told.push(title);
    },
    () => notRebound,
  );
  return { saves, told };
}

describe("a save the library refuses", () => {
  it("rejects with DraftChanged, carrying the command's message, when the draft changed on disk", async () => {
    const { saves } = library(null);
    invoke.mockRejectedValue({ kind: "changed", message: CHANGED });
    const saving = saves.write(onSalt, texts);
    await expect(saving).rejects.toBeInstanceOf(DraftChanged);
    await expect(saving).rejects.toThrow(CHANGED);
    const reconciling = saves.reconcileCopy(onSalt, texts.copy);
    await expect(reconciling).rejects.toBeInstanceOf(DraftChanged);
    await expect(reconciling).rejects.toThrow(CHANGED);
  });

  it("rejects with the command's error for its other failures and passes Tauri's own string on", async () => {
    const { saves } = library(null);
    invoke.mockRejectedValueOnce({
      kind: "other",
      message: "No space left on device (os error 28)",
    });
    const failed = await saves.write(onSalt, texts).catch((error: unknown) => error);
    expect(failed).toBeInstanceOf(CommandError);
    expect(failed).toMatchObject({
      kind: "other",
      message: "No space left on device (os error 28)",
    });
    expect(failed).not.toBeInstanceOf(DraftChanged);

    invoke.mockRejectedValueOnce("Command write_draft not found");
    await expect(saves.write(onSalt, texts)).rejects.toBe("Command write_draft not found");
  });
});

describe("saving the script on screen to the library", () => {
  it("writes the draft and its copy where the draft is", async () => {
    const { saves } = library(null);
    await saves.write(onSalt, texts);
    await saves.reconcileCopy(onSalt, texts.copy);
    expect(invoke.mock.calls).toEqual([
      [
        "write_draft",
        { folder: "Salt Line", draft: "First Draft.tir", text: texts.draft, copy: texts.copy },
      ],
      ["reconcile_copy", { folder: "Salt Line", draft: "First Draft.tir", copy: texts.copy }],
    ]);
  });

  it("refuses to write over a draft that changes from the other computer could not rebind", async () => {
    const { saves } = library(onSalt);
    const refused = "Tir could not verify the draft on disk after bringing in changes";
    expect(() => saves.write(onSalt, texts)).toThrow(new DraftChanged(refused));
    expect(() => saves.reconcileCopy(onSalt, texts.copy)).toThrow(DraftChanged);
    await saves.write({ ...onSalt }, texts);
    expect(invoke.mock.calls.map(([command]) => command)).toEqual(["write_draft"]);
  });

  it("makes a project for a new script, named for its title, on a first draft", async () => {
    const { saves, told } = library(null);
    invoke.mockImplementation(async (command: string) =>
      command === "list_library" ? { names: [], projects: [] } : "The folder was not synced.",
    );
    const titled = {
      titlePage: { ...newTitlePage(), title: "Salt Line\nA Thriller" },
      elements: [],
    };
    const place = await saves.create(titled, texts);
    expect(place.project.folder).toBe("Salt Line");
    expect(place.project.info.name).toBe("Salt Line");
    expect(place.file).toBe("First Draft.tir");
    expect(place.project.info.drafts[0]?.name).toBe("First Draft");
    expect(told).toEqual(["Project created, but not confirmed on disk"]);
  });

  it("draws a new script's project a cover that no project listed then shows", async () => {
    const { saves } = library(null);
    const { folder, text, files, edited, version } = listedProject("Rain Dogs", {
      info: identifiedAs(ANOTHER_SHOWING_FOREST, "Rain Dogs"),
    });
    invoke.mockImplementation(async (command: string) =>
      command === "list_library"
        ? { names: [folder], projects: [{ folder, text, problem: null, files, edited, version }] }
        : null,
    );
    const { forest, cinema, bridge } = IDENTITY_SHOWING;
    drawIdentities(inOrder(forest, cinema, bridge));
    const place = await saves.create({ titlePage: newTitlePage(), elements: [] }, texts);
    expect(place.project.info.id).toBe(cinema);
  });

  it("names the project for a script without a title Untitled", async () => {
    const { saves } = library(null);
    const untitled = await saves.create({ titlePage: newTitlePage(), elements: [] }, texts);
    expect(untitled.project.info.name).toBe("Untitled");
  });
});
