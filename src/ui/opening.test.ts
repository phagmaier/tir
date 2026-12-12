// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { DRAFT_VERSION, writeDraft } from "../core/draft-file.ts";
import { everyFormat } from "../core/fixtures/scripts.ts";
import { newTitlePage, type Script } from "../core/model.ts";
import { listedProject } from "./fixtures/projects.ts";
import type { Library, Project } from "./library.ts";
import {
  fileKey,
  listenForFileKeys,
  type Opening,
  openAtLaunch,
  projectName,
  UNTITLED,
  unplaced,
} from "./opening.ts";

const harbour: Script = {
  titlePage: { ...newTitlePage(), title: "Salt Line" },
  elements: [
    { type: "sceneHeading", text: "INT. HARBOUR OFFICE - NIGHT" },
    { type: "action", text: "The gate is locked." },
  ],
};
const station: Script = {
  titlePage: newTitlePage(),
  elements: [{ type: "sceneHeading", text: "INT. STATION - NIGHT" }],
};

describe("opening at launch", () => {
  const tide = listedProject("Tide Line", {
    version: "",
    info: {
      name: "Tide Line",
      drafts: [
        { name: "First Draft", file: "First Draft.tir" },
        { name: "Rewrite", file: "Rewrite.tir" },
      ],
      activeDraft: "Rewrite.tir",
    },
  });
  const salt = listedProject("Salt Line", { version: "" });
  const drafts: Record<string, string> = {
    "Salt Line/First Draft.tir": writeDraft(harbour),
    "Tide Line/First Draft.tir": writeDraft(everyFormat),
    "Tide Line/Rewrite.tir": writeDraft(station),
  };
  const library = (projects: Project[], unreadable: Library["unreadable"] = []): Library => ({
    names: [...projects.map((each) => each.folder), ...unreadable.map((each) => each.folder)],
    projects,
    unreadable,
  });
  const reader = (shelf: Library) => ({
    list: async () => shelf,
    read: async (from: Project, file: string) => {
      const text = drafts[`${from.folder}/${file}`];
      if (text === undefined) throw new Error(`The draft file “${file}” is missing.`);
      return text;
    },
  });
  const opened = ({ opening }: { opening: Opening | null }) =>
    opening && {
      script: opening.script,
      folder: opening.place?.project.folder ?? null,
      file: opening.place?.file ?? null,
      name: opening.name,
    };

  it("opens the project last shown, on its active draft", async () => {
    const shown = await openAtLaunch("Tide Line", reader(library([salt, tide])));
    expect(opened(shown)).toEqual({
      script: station,
      folder: "Tide Line",
      file: "Rewrite.tir",
      name: "Tide Line",
    });
    expect(shown.problem).toBeNull();
  });

  it("opens the library's first project when none was shown or it is gone", async () => {
    for (const last of [null, "Low Tide"]) {
      const shown = await openAtLaunch(last, reader(library([salt, tide])));
      expect(opened(shown)?.folder).toBe("Salt Line");
      expect(shown.opening?.script).toEqual(harbour);
      expect(shown.problem).toBeNull();
    }
  });

  it("opens nothing when the library is empty, so the Projects screen shows", async () => {
    const shown = await openAtLaunch(null, reader(library([])));
    expect(shown).toEqual({ opening: null, problem: null });
  });

  it("says why it cannot open the project last shown, and opens another", async () => {
    const damaged = { folder: "Low Tide", error: "The project file is damaged: …", version: "" };
    const shown = await openAtLaunch("Low Tide", reader(library([tide], [damaged])));
    expect(shown.problem).toEqual({
      title: "Tir could not open “Low Tide”",
      message: damaged.error,
    });
    expect(opened(shown)?.folder).toBe("Tide Line");
  });

  it("opens nothing and says why when the draft cannot be read", async () => {
    const newer = writeDraft(harbour).replace(
      `"version": ${DRAFT_VERSION},`,
      `"version": ${DRAFT_VERSION + 1},`,
    );
    for (const text of [newer, undefined]) {
      if (text === undefined) delete drafts["Salt Line/First Draft.tir"];
      else drafts["Salt Line/First Draft.tir"] = text;
      const shown = await openAtLaunch("Salt Line", reader(library([salt])));
      expect(shown.opening).toBeNull();
      expect(shown.problem?.title).toBe("Tir could not open “Salt Line”");
    }
    drafts["Salt Line/First Draft.tir"] = writeDraft(harbour);
  });

  it("opens nothing and says why when the library cannot be read", async () => {
    const failing = {
      list: async (): Promise<Library> => {
        throw new Error("Permission denied (os error 13)");
      },
      read: async () => "",
    };
    expect(await openAtLaunch("Salt Line", failing)).toEqual({
      opening: null,
      problem: {
        title: "Tir could not read the library",
        message: "Permission denied (os error 13)",
      },
    });
  });
});

describe("the file keys", () => {
  const key = (
    key: string,
    mods: Partial<Record<"ctrl" | "shift" | "alt" | "super", boolean>> = {},
  ) =>
    fileKey({
      key,
      ctrlKey: !!mods.ctrl,
      shiftKey: !!mods.shift,
      altKey: !!mods.alt,
      metaKey: !!mods.super,
    });

  it("opens with Ctrl+O and saves with Ctrl+S, and nothing else", () => {
    expect(key("o", { ctrl: true })).toBe("open");
    expect(key("s", { ctrl: true })).toBe("save");
    expect(key("S", { ctrl: true, shift: true })).toBeNull();
    expect(key("O", { ctrl: true, shift: true })).toBeNull();
    expect(key("s", { ctrl: true, alt: true })).toBeNull();
    expect(key("s")).toBeNull();
  });

  it("open and save with Caps Lock on too, but not with Super", () => {
    expect(key("O", { ctrl: true })).toBe("open");
    expect(key("S", { ctrl: true })).toBe("save");
    expect(key("o", { ctrl: true, super: true })).toBeNull();
    expect(key("s", { ctrl: true, super: true })).toBeNull();
  });

  it("reach Tir from a field that keeps its own keys, but not while composing", () => {
    const acted: string[] = [];
    listenForFileKeys((action) => acted.push(action));
    const field = document.createElement("input");
    field.addEventListener("keydown", (event) => event.stopPropagation());
    document.body.append(field);
    const press = (key: string, isComposing = false) => {
      const event = new KeyboardEvent("keydown", {
        key,
        ctrlKey: true,
        isComposing,
        bubbles: true,
        cancelable: true,
      });
      field.dispatchEvent(event);
      return event.defaultPrevented;
    };
    expect(press("s")).toBe(true);
    expect(press("o")).toBe(true);
    expect(press("s", true)).toBe(false);
    expect(press("b")).toBe(false);
    expect(acted).toEqual(["save", "open"]);
    field.remove();
  });
});

describe("a new project's name", () => {
  const titled = (title: string) => ({ ...newTitlePage(), title });

  it("is its script's title's first line, without the spaces round it", () => {
    expect(projectName(titled("  Salt Line \nA Thriller"), UNTITLED)).toBe("Salt Line");
  });

  it("is the fallback when the title's first line is blank", () => {
    expect(projectName(titled(""), UNTITLED)).toBe(UNTITLED);
    expect(projectName(titled("   \nSalt Line"), UNTITLED)).toBe(UNTITLED);
  });

  it("names a script not in the library for its title until its first save", () => {
    const opening = unplaced({ ...harbour, titlePage: titled("Salt Line") });
    expect(opening.place).toBeNull();
    expect(opening.name).toBe("Salt Line");
    expect(unplaced(station).name).toBe(UNTITLED);
  });
});
