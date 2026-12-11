import { afterEach, describe, expect, it, vi } from "vitest";
import { newTitlePage } from "../core/model.ts";
import { CommandError } from "./ipc.ts";
import {
  createProjectTellingWarning,
  librarySaves,
  type Project,
  reconcileDraftCopy,
  saveDraft,
} from "./library.ts";
import { DraftChanged, type Place } from "./saving.ts";

const { invoke } = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock("@tauri-apps/api/core", () => ({ invoke }));

afterEach(() => {
  invoke.mockReset();
});

const salt = { folder: "Salt Line" };
const texts = { draft: '{"format": "tir-draft"}\n', copy: "INT. HARBOUR OFFICE - NIGHT\n" };
const CHANGED = "“First Draft.tir” has changed on disk since Tir read it.";

describe("a save the library refuses", () => {
  it("rejects with DraftChanged, carrying the command's message, when the draft changed on disk", async () => {
    invoke.mockRejectedValue({ kind: "changed", message: CHANGED });
    const saving = saveDraft(salt, "First Draft.tir", texts);
    await expect(saving).rejects.toBeInstanceOf(DraftChanged);
    await expect(saving).rejects.toThrow(CHANGED);
    const reconciling = reconcileDraftCopy(salt, "First Draft.tir", texts.copy);
    await expect(reconciling).rejects.toBeInstanceOf(DraftChanged);
    await expect(reconciling).rejects.toThrow(CHANGED);
  });

  it("rejects with the command's error for its other failures and passes Tauri's own string on", async () => {
    invoke.mockRejectedValueOnce({
      kind: "other",
      message: "No space left on device (os error 28)",
    });
    const failed = await saveDraft(salt, "First Draft.tir", texts).catch((error: unknown) => error);
    expect(failed).toBeInstanceOf(CommandError);
    expect(failed).toMatchObject({
      kind: "other",
      message: "No space left on device (os error 28)",
    });
    expect(failed).not.toBeInstanceOf(DraftChanged);

    invoke.mockRejectedValueOnce("Command write_draft not found");
    await expect(saveDraft(salt, "First Draft.tir", texts)).rejects.toBe(
      "Command write_draft not found",
    );
  });
});

const project = (folder: string): Project => ({
  folder,
  info: { name: folder, activeDraft: "First Draft.tir", drafts: [] },
  text: "",
  files: [],
  edited: {},
  version: "1",
});

describe("saving the script on screen to the library", () => {
  const onSalt: Place = { project: project("Salt Line"), file: "First Draft.tir" };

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
    const untitled = await saves.create({ titlePage: newTitlePage(), elements: [] }, texts);
    expect(untitled.project.info.name).toBe("Untitled");
  });
});

describe("making a project", () => {
  it("answers with the project without waiting for the writer to read a warning", async () => {
    invoke.mockResolvedValue("The folder was not synced.");
    const warned: string[] = [];
    const made = await createProjectTellingWarning(
      (title, message) => {
        warned.push(`${title}: ${message}`);
        return new Promise(() => {});
      },
      { names: [], projects: [], unreadable: [] },
      "Salt Line",
      "First Draft",
      texts,
    );
    expect(made.folder).toBe("Salt Line");
    expect(warned).toEqual([
      "Project created, but not confirmed on disk: The folder was not synced.",
    ]);
  });

  it("tells nothing when the project is safely on disk", async () => {
    invoke.mockResolvedValue(null);
    const warned: string[] = [];
    await createProjectTellingWarning(
      async (title) => {
        warned.push(title);
      },
      { names: [], projects: [], unreadable: [] },
      "Salt Line",
      "First Draft",
      texts,
    );
    expect(warned).toEqual([]);
  });
});
