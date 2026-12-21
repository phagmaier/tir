import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readDraft, writeDraft } from "../core/draft-file.ts";
import { newTitlePage, type Script } from "../core/model.ts";
import {
  newProject,
  withActiveDraft,
  withCover,
  withNewDraft,
  writeProject,
} from "../core/project-file.ts";
import { type DraftTexts, draftTexts } from "./draft-texts.ts";
import { scriptState } from "./editor.ts";
import { type } from "./editor-harness.ts";
import { listedProject as project } from "./fixtures/projects.ts";
import type { Library } from "./library.ts";
import { emptyScript, type Opening } from "./opening.ts";
import { type Opened, Projects, type ProjectsSide } from "./projects.ts";
import { type Place, Saver, TYPING_PAUSE_MS } from "./saving.ts";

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

describe("the screen's actions", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  function saltLineOnScreenBesideTideLine({
    saves = true,
    picked = null as Opened | null,
  }: {
    saves?: boolean;
    picked?: Opened | null;
  } = {}) {
    const did: string[] = [];
    const shown: Opening[] = [];
    const moved: Place[] = [];
    const made: DraftTexts[] = [];
    let closed = 0;
    const tide = project("Tide Line");
    const salt = project("Salt Line");
    const drafts: Record<string, string> = {
      "Salt Line/First Draft.tir": writeDraft(harbour),
      "Tide Line/First Draft.tir": writeDraft(station),
    };
    const gates: Promise<void>[] = [];
    const readGates: Promise<void>[] = [];
    const saver = new Saver(
      {
        texts: async (script) => draftTexts(script),
        write: async (place) => {
          await gates.shift();
          did.push(`saved “${place.project.folder}”`);
          if (!saves) throw new Error("No space left on device.");
        },
        reconcileCopy: async () => {
          throw new Error("Expected no copy check");
        },
        create: async () => {
          throw new Error("The script on screen is in the library.");
        },
      },
      { state: () => {}, shown: () => {}, failed: () => {}, placed: () => {} },
    );
    let state = scriptState(harbour.elements);
    saver.show({ project: salt, file: "First Draft.tir" }, harbour.titlePage, state.doc);
    const typeOnScreen = (text: string) => {
      state = type(state, text);
      saver.changed(state.doc);
    };
    typeOnScreen("x");
    const library: Library = {
      names: ["Salt Line", "Tide Line"],
      projects: [salt, tide],
      unreadable: [],
    };
    const fail = { remove: false, renameName: false, changeCover: false, tell: false };
    const side: ProjectsSide = {
      list: async () => library,
      read: async (from, file) => {
        await readGates.shift();
        did.push(`read “${from.folder}/${file}”`);
        const text = drafts[`${from.folder}/${file}`];
        if (text === undefined) throw new Error(`The draft file “${file}” is missing.`);
        return text;
      },
      texts: async (script) => draftTexts(script),
      create: async (shelf, name, draftName, texts) => {
        did.push(`made “${name}” with “${draftName}” beside ${shelf.names.join(", ")}`);
        made.push(texts);
        const madeProject = project(name, { info: newProject(name, draftName) });
        drafts[`${madeProject.folder}/${madeProject.info.activeDraft}`] = texts.draft;
        return madeProject;
      },
      createDraft: async (from, name, texts) => {
        const added = withNewDraft(from.info, { name }, from.files);
        drafts[`${from.folder}/${added.file}`] = texts.draft;
        return project(from.folder, { info: added.project });
      },
      activate: async (from, file) =>
        project(from.folder, { info: withActiveDraft(from.info, file) }),
      rename: async (_shelf, from, name) => {
        did.push(`renamed “${from.folder}” “${name}”`);
        if (fail.renameName) {
          return {
            project: { ...from, folder: name },
            warning: "The folder moved, but the project name is unchanged. Retry Rename to finish.",
          };
        }
        const info = { ...from.info, name };
        return {
          project: { ...from, folder: name, info, text: writeProject(info) },
          warning: null,
        };
      },
      changeCover: async (from, cover) => {
        did.push(`covered “${from.folder}” with ${cover}`);
        if (fail.changeCover) throw new Error("“Salt Line” changed since Tir last read it.");
        const info = withCover(from.info, from.folder, cover);
        return { ...from, info, text: writeProject(info) };
      },
      remove: async ({ folder }) => {
        did.push(`deleted “${folder}”`);
        if (fail.remove) throw new Error("Permission denied (os error 13)");
      },
      pick: async () => picked,
      tell: async (title, message) => {
        did.push(`told ${title}: ${message}`);
        if (fail.tell) throw new Error("The message box could not open.");
      },
    };
    const showAsTheWindowDoes = (opening: Opening) => {
      shown.push(opening);
      const doc = scriptState(opening.script.elements).doc;
      saver.show(opening.place, opening.script.titlePage, doc);
    };
    const projects = new Projects(
      saver,
      side,
      {
        show: showAsTheWindowDoes,
        moved: (place) => moved.push(place),
        closed: () => closed++,
      },
      () => "Salt Line",
    );
    const holdNextSave = () => {
      const gate = Promise.withResolvers<void>();
      gates.push(gate.promise);
      return gate.resolve;
    };
    const holdNextRead = () => {
      const gate = Promise.withResolvers<void>();
      readGates.push(gate.promise);
      return gate.resolve;
    };
    return {
      did,
      shown,
      moved,
      made,
      closed: () => closed,
      saver,
      projects,
      salt,
      tide,
      drafts,
      fail,
      typeOnScreen,
      holdNextSave,
      holdNextRead,
    };
  }

  const cannotSave = (after: string) =>
    `told Tir could not save “Salt Line”: No space left on device. So the script on screen stays, and ${after}`;

  describe("opening a project", () => {
    it("saves the script on screen, then shows the project on its active draft", async () => {
      const { did, shown, projects, tide } = saltLineOnScreenBesideTideLine();
      expect(await projects.open(tide)).toBe(true);
      expect(did).toEqual(["saved “Salt Line”", "read “Tide Line/First Draft.tir”"]);
      expect(shown).toEqual([
        {
          script: station,
          place: { project: tide, file: "First Draft.tir" },
          name: "Tide Line",
        },
      ]);
    });

    it("keeps the script on screen, opening nothing, when it cannot be saved", async () => {
      const { did, shown, projects, tide } = saltLineOnScreenBesideTideLine({ saves: false });
      expect(await projects.open(tide)).toBe(false);
      expect(did).toEqual(["saved “Salt Line”", cannotSave("“Tide Line” was not opened.")]);
      expect(shown).toEqual([]);
    });

    it("says why it cannot open a draft, and shows nothing", async () => {
      const { did, shown, projects, tide, drafts } = saltLineOnScreenBesideTideLine();
      drafts["Tide Line/First Draft.tir"] = writeDraft(station).slice(0, 40);
      expect(await projects.open(tide)).toBe(false);
      expect(did.at(-1)).toMatch(/^told Tir could not open “Tide Line”: The draft file is damaged/);
      expect(shown).toEqual([]);
    });

    it("saves what is typed while the project opens before showing it", async () => {
      const { did, shown, projects, tide, typeOnScreen, holdNextRead } =
        saltLineOnScreenBesideTideLine();
      const releaseRead = holdNextRead();
      const opening = projects.open(tide);
      await vi.advanceTimersByTimeAsync(0);
      typeOnScreen("y");
      releaseRead();
      expect(await opening).toBe(true);
      expect(did).toEqual([
        "saved “Salt Line”",
        "read “Tide Line/First Draft.tir”",
        "saved “Salt Line”",
      ]);
      expect(shown).toHaveLength(1);
    });

    it("does one thing at a time: a rename asked for during an open waits for it", async () => {
      const { did, moved, saver, projects, salt, tide, holdNextSave } =
        saltLineOnScreenBesideTideLine();
      const release = holdNextSave();
      const opening = projects.open(tide);
      expect(saver.where?.project.folder).toBe("Salt Line");
      const renaming = projects.rename(salt, "Low Tide");
      let idle = false;
      void projects.idle().then(() => {
        idle = true;
      });
      await vi.advanceTimersByTimeAsync(0);
      expect(did).toEqual([]);
      expect(idle).toBe(false);
      release();
      expect(await opening).toBe(true);
      expect(await renaming).toBe(true);
      await vi.advanceTimersByTimeAsync(0);
      expect(idle).toBe(true);
      expect(did).toEqual([
        "saved “Salt Line”",
        "read “Tide Line/First Draft.tir”",
        "renamed “Salt Line” “Low Tide”",
      ]);
      expect(moved).toEqual([]);
      expect(saver.where?.project.folder).toBe("Tide Line");
    });
  });

  describe("taking turns", () => {
    it("answers an action that fails as it did not expect not done, logs why, and runs the next", async () => {
      const { did, projects, salt, tide, fail, drafts } = saltLineOnScreenBesideTideLine();
      const logged = vi.spyOn(console, "error").mockImplementation(() => {});
      fail.tell = true;
      delete drafts["Tide Line/First Draft.tir"];
      try {
        expect(await projects.open(tide)).toBe(false);
        expect(logged).toHaveBeenCalledWith(new Error("The message box could not open."));
      } finally {
        logged.mockRestore();
      }
      fail.tell = false;
      expect(await projects.rename(salt, "Low Tide")).toBe(true);
      expect(did.at(-1)).toBe("renamed “Salt Line” “Low Tide”");
    });

    it("runs a task asked for exclusively between actions, and gives its failure to its caller alone", async () => {
      const { did, projects, salt, tide, holdNextSave } = saltLineOnScreenBesideTideLine();
      const release = holdNextSave();
      const opening = projects.open(tide);
      const task = projects.exclusive(async () => {
        did.push("brought in changes");
        throw new Error("The library changed.");
      });
      const renaming = projects.rename(salt, "Low Tide");
      await vi.advanceTimersByTimeAsync(0);
      expect(did).toEqual([]);
      release();
      expect(await opening).toBe(true);
      await expect(task).rejects.toThrow("The library changed.");
      expect(await renaming).toBe(true);
      expect(did).toEqual([
        "saved “Salt Line”",
        "read “Tide Line/First Draft.tir”",
        "brought in changes",
        "renamed “Salt Line” “Low Tide”",
      ]);
    });
  });

  it("makes a project with an empty script after saving the script on screen, and shows it", async () => {
    const { did, shown, made, projects } = saltLineOnScreenBesideTideLine();
    expect(await projects.create("Harbor Lights", "Draft One")).toBe(true);
    expect(did).toEqual([
      "saved “Salt Line”",
      "made “Harbor Lights” with “Draft One” beside Salt Line, Tide Line",
    ]);
    expect(made).toEqual([draftTexts(emptyScript())]);
    expect(shown).toHaveLength(1);
    expect(shown[0]?.script).toEqual(emptyScript());
    expect(shown[0]?.name).toBe("Harbor Lights");
    expect(shown[0]?.place?.project.folder).toBe("Harbor Lights");
  });

  describe("renaming", () => {
    it("renames the project on screen once it is saved, and saves it in its new folder after", async () => {
      const { did, moved, saver, projects, salt, typeOnScreen } = saltLineOnScreenBesideTideLine();
      expect(await projects.rename(salt, "Salt Line Redux")).toBe(true);
      expect(did).toEqual(["saved “Salt Line”", "renamed “Salt Line” “Salt Line Redux”"]);
      expect(moved.map((place) => [place.project.folder, place.file])).toEqual([
        ["Salt Line Redux", "First Draft.tir"],
      ]);
      typeOnScreen("y");
      expect(await saver.settle()).toBe(true);
      expect(did.at(-1)).toBe("saved “Salt Line Redux”");
    });

    it("saves in the moved folder and can retry when the rename kept the old name", async () => {
      const { did, moved, saver, projects, salt, fail, typeOnScreen } =
        saltLineOnScreenBesideTideLine();
      fail.renameName = true;
      expect(await projects.rename(salt, "Salt Line Redux")).toBe(false);
      expect(did.at(-1)).toMatch(/could not finish renaming “Salt Line”/);
      const [place] = moved;
      if (!place) throw new Error("The open project did not move.");
      expect(place.project).toEqual({ ...salt, folder: "Salt Line Redux" });
      typeOnScreen("y");
      expect(await saver.settle()).toBe(true);
      expect(did.at(-1)).toBe("saved “Salt Line Redux”");

      fail.renameName = false;
      expect(await projects.rename(place.project, "Salt Line Redux")).toBe(true);
      expect(saver.where?.project.info.name).toBe("Salt Line Redux");
    });

    it("renames the project on screen only once its save under way has finished", async () => {
      const { did, projects, salt, holdNextSave } = saltLineOnScreenBesideTideLine();
      const release = holdNextSave();
      await vi.advanceTimersByTimeAsync(TYPING_PAUSE_MS);
      const renaming = projects.rename(salt, "Salt Line Redux");
      await vi.advanceTimersByTimeAsync(0);
      expect(did).toEqual([]);
      release();
      expect(await renaming).toBe(true);
      expect(did).toEqual(["saved “Salt Line”", "renamed “Salt Line” “Salt Line Redux”"]);
    });

    it("renames nothing when the project on screen cannot be saved", async () => {
      const { did, moved, saver, projects, salt } = saltLineOnScreenBesideTideLine({
        saves: false,
      });
      expect(await projects.rename(salt, "Salt Line Redux")).toBe(false);
      expect(did).toEqual(["saved “Salt Line”", cannotSave("“Salt Line” was not renamed.")]);
      expect(moved).toEqual([]);
      expect(saver.where?.project.folder).toBe("Salt Line");
    });

    it("renames another project without saving the one on screen or moving it", async () => {
      const { did, moved, saver, projects, tide } = saltLineOnScreenBesideTideLine();
      expect(await projects.rename(tide, "Low Tide")).toBe(true);
      expect(did).toEqual(["renamed “Tide Line” “Low Tide”"]);
      expect(moved).toEqual([]);
      expect(saver.where?.project.folder).toBe("Salt Line");
    });
  });

  describe("changing a cover", () => {
    it("moves the project on screen to its new project file, leaving its draft and unsaved typing alone", async () => {
      const { did, shown, moved, saver, projects, salt } = saltLineOnScreenBesideTideLine();
      const typed = saver.snapshot();
      expect(await projects.changeCover(salt, "cinema")).toBe(true);
      expect(did).toEqual(["covered “Salt Line” with cinema"]);
      expect(shown).toEqual([]);
      const info = withCover(salt.info, "Salt Line", "cinema");
      const place = {
        project: { ...salt, info, text: writeProject(info) },
        file: "First Draft.tir",
      };
      expect(moved).toEqual([place]);
      expect(saver.where).toEqual(place);
      expect(saver.stillShows(typed)).toBe(true);
      expect(await saver.settle()).toBe(true);
      expect(did.at(-1)).toBe("saved “Salt Line”");
    });

    it("leaves the project on screen as it is when another's changes", async () => {
      const { did, moved, saver, projects, salt, tide } = saltLineOnScreenBesideTideLine();
      expect(await projects.changeCover(tide, "road")).toBe(true);
      expect(did).toEqual(["covered “Tide Line” with road"]);
      expect(moved).toEqual([]);
      expect(saver.where?.project).toBe(salt);
    });

    it("says why it could not, keeping the project as it was", async () => {
      const { did, moved, saver, projects, salt, fail } = saltLineOnScreenBesideTideLine();
      fail.changeCover = true;
      expect(await projects.changeCover(salt, "cinema")).toBe(false);
      expect(did.at(-1)).toBe(
        "told Tir could not change the cover of “Salt Line”: “Salt Line” changed since Tir last read it.",
      );
      expect(moved).toEqual([]);
      expect(saver.where?.project).toBe(salt);
    });

    it("waits its turn behind an open under way", async () => {
      const { did, projects, salt, tide, holdNextRead } = saltLineOnScreenBesideTideLine();
      const releaseRead = holdNextRead();
      const opening = projects.open(tide);
      const changing = projects.changeCover(salt, "cinema");
      await vi.advanceTimersByTimeAsync(0);
      expect(did).toEqual(["saved “Salt Line”"]);
      releaseRead();
      expect(await opening).toBe(true);
      expect(await changing).toBe(true);
      expect(did.at(-1)).toBe("covered “Salt Line” with cinema");
    });
  });

  describe("deleting", () => {
    it("deletes the project on screen only after its save under way, then closes it", async () => {
      const { did, closed, projects, holdNextSave, salt } = saltLineOnScreenBesideTideLine();
      const releaseSaveAfterTypingPause = holdNextSave();
      await vi.advanceTimersByTimeAsync(TYPING_PAUSE_MS);
      const deleting = projects.remove(salt, "Salt Line");
      await vi.advanceTimersByTimeAsync(0);
      expect(did).toEqual([]);
      releaseSaveAfterTypingPause();
      expect(await deleting).toBe(true);
      expect(did).toEqual(["saved “Salt Line”", "deleted “Salt Line”"]);
      expect(closed()).toBe(1);
    });

    it("deletes the project on screen even when its save fails", async () => {
      const { did, closed, projects, salt } = saltLineOnScreenBesideTideLine({ saves: false });
      expect(await projects.remove(salt, "Salt Line")).toBe(true);
      expect(did).toEqual(["saved “Salt Line”", "deleted “Salt Line”"]);
      expect(closed()).toBe(1);
    });

    it("keeps the project on screen open when it cannot be deleted, and says if it is not saved either", async () => {
      const { did, closed, projects, fail, salt } = saltLineOnScreenBesideTideLine();
      fail.remove = true;
      expect(await projects.remove(salt, "Salt Line")).toBe(false);
      expect(did.at(-1)).toBe(
        "told Tir could not delete “Salt Line”: Permission denied (os error 13).",
      );
      expect(closed()).toBe(0);

      const failing = saltLineOnScreenBesideTideLine({ saves: false });
      failing.fail.remove = true;
      expect(await failing.projects.remove(failing.salt, "Salt Line")).toBe(false);
      expect(failing.did).toEqual([
        "saved “Salt Line”",
        "deleted “Salt Line”",
        "told Tir could not delete “Salt Line”: Permission denied (os error 13). Nor could Tir save it: No space left on device.",
      ]);
      expect(failing.closed()).toBe(0);
    });

    it("deletes another project without saving or closing the one on screen", async () => {
      const { did, closed, saver, projects, tide } = saltLineOnScreenBesideTideLine();
      expect(await projects.remove(tide, "Tide Line")).toBe(true);
      expect(did).toEqual(["deleted “Tide Line”"]);
      expect(closed()).toBe(0);
      expect(saver.where?.project.folder).toBe("Salt Line");
    });
  });

  describe("screenplay import", () => {
    it("copies the script to a new project and preserves the omissions for the report", async () => {
      const picked = {
        name: "harbor.fountain",
        text: "Title: Harbor Lights\nRevision: Green\n\nEXT. QUAY - DAWN #14#\n\n[[Check tide table]]\n\nThe tide is out.\n",
      };
      const { did, shown, drafts, projects } = saltLineOnScreenBesideTideLine({ picked });
      const source = await projects.pickScript();
      if (!source) throw new Error("Expected the picked Fountain file");
      expect(source.leftOut).toEqual([
        { kind: "titlePageField", text: "Revision", at: null },
        { kind: "sceneNumber", text: "14", at: 0 },
        { kind: "note", text: "Check tide table", at: 1 },
      ]);
      expect(did).toEqual([]);
      const place = await projects.importFile(source, null);
      if (!place) throw new Error("Expected a new project");
      expect(did).toEqual([
        "saved “Salt Line”",
        "made “Harbor Lights” with “First Draft” beside Salt Line, Tide Line",
      ]);
      expect(shown).toEqual([]);
      expect(readDraft(drafts["Harbor Lights/First Draft.tir"] ?? "")).toEqual({
        ok: true,
        script: {
          titlePage: { ...station.titlePage, title: "Harbor Lights", credit: "" },
          elements: [
            { type: "sceneHeading", text: "EXT. QUAY - DAWN" },
            { type: "action", text: "The tide is out." },
          ],
        },
      });
      expect(await projects.open(place.project, place.file)).toBe(true);
      expect(shown[0]?.place).toEqual(place);
    });

    it("uses Untitled when removing controls leaves no name for either import choice", async () => {
      const picked = { name: "\u007f \u0080.fountain", text: "EXT. PIER - DAY\n" };
      const { projects } = saltLineOnScreenBesideTideLine({ picked });
      expect(await projects.pickScript()).toMatchObject({
        fileName: picked.name,
        projectName: "Untitled",
        draftName: "Untitled",
      });
    });

    it("adds an independent draft to the open project without activating it until Open it", async () => {
      const picked = { name: "night.sh\u007foot.FOUNTAIN", text: "INT. STATION - NIGHT\n" };
      const { drafts, shown, projects, saver, salt } = saltLineOnScreenBesideTideLine({ picked });
      const before = drafts["Salt Line/First Draft.tir"];
      const source = await projects.pickScript();
      if (!source) throw new Error("Expected the picked Fountain file");
      expect(source.projectName).toBe("night.shoot");
      const place = await projects.importFile(source, salt.folder);
      if (!place) throw new Error("Expected a new draft");
      expect(readDraft(drafts["Salt Line/night.shoot.tir"] ?? "")).toEqual({
        ok: true,
        script: { ...station, titlePage: { ...station.titlePage, credit: "" } },
      });
      expect(drafts["Salt Line/First Draft.tir"]).toBe(before);
      expect(shown).toEqual([]);
      expect(saver.where?.file).toBe("First Draft.tir");
      expect(saver.where?.project.info.drafts.map((draft) => draft.name)).toEqual([
        "First Draft",
        "night.shoot",
      ]);
      expect(await projects.open(place.project, place.file)).toBe(true);
      expect(saver.where?.file).toBe("night.shoot.tir");
      expect(saver.where?.project.info.activeDraft).toBe("night.shoot.tir");
    });

    it("does not copy the source when the current draft cannot be saved", async () => {
      const picked = { name: "q.fountain", text: "EXT. QUAY - DAWN\n" };
      const { did, shown, projects } = saltLineOnScreenBesideTideLine({ picked, saves: false });
      const source = await projects.pickScript();
      if (!source) throw new Error("Expected the picked Fountain file");
      expect(await projects.importFile(source, null)).toBe(false);
      expect(did).toEqual(["saved “Salt Line”", cannotSave("“q.fountain” was not imported.")]);
      expect(shown).toEqual([]);
    });

    it("does nothing when the file chooser is cancelled", async () => {
      const { did, projects } = saltLineOnScreenBesideTideLine();
      expect(await projects.pickScript()).toBeNull();
      expect(did).toEqual([]);
    });

    it.each([
      [".A\n".repeat(50_001), "50,000 lines and style ranges combined"],
      ["[[Cut]]\n".repeat(5_001), "5,000 omissions in the import report"],
    ])("refuses an over-limit Fountain import before any writes (%#)", async (text, limit) => {
      const { did, drafts, projects, saver } = saltLineOnScreenBesideTideLine({
        picked: { name: "oversize.fountain", text },
      });
      const before = { ...drafts };
      expect(await projects.pickScript()).toBeNull();
      expect(did).toEqual([
        `told Tir could not import “oversize.fountain”: The Fountain file exceeds the limit of ${limit}.`,
      ]);
      expect(drafts).toEqual(before);
      expect(saver.where?.project.folder).toBe("Salt Line");
    });

    it("opens a Final Draft file as a project, preserving the screenplay and reporting the old number", async () => {
      const picked = {
        name: "pump.h\u007fouse.FDX",
        text: `<FinalDraft DocumentType="Script"><Content>
          <Paragraph Type="Scene Heading" Number="7A"><Text>EXT. PUMP HOUSE - NIGHT</Text></Paragraph>
          <Paragraph Type="General"><Text Style="Bold">Water rises.</Text></Paragraph>
        </Content></FinalDraft>`,
      };
      const { drafts, projects, shown } = saltLineOnScreenBesideTideLine({ picked });
      const source = await projects.pickScript();
      if (!source) throw new Error("Expected the picked Final Draft file");
      expect(source.leftOut).toEqual([{ kind: "sceneNumber", text: "7A", at: 0 }]);
      const place = await projects.importFile(source, null);
      if (!place) throw new Error("Expected a new project");
      expect(readDraft(drafts["pump.house/First Draft.tir"] ?? "")).toEqual({
        ok: true,
        script: {
          titlePage: { ...station.titlePage, credit: "" },
          elements: [
            { type: "sceneHeading", text: "EXT. PUMP HOUSE - NIGHT" },
            { type: "general", text: "Water rises.", bold: [[0, 12]] },
          ],
        },
      });
      expect(await projects.open(place.project, place.file)).toBe(true);
      expect(shown[0]?.place).toEqual(place);
    });

    it("explains an unreadable Final Draft source before creating anything", async () => {
      const { did, projects } = saltLineOnScreenBesideTideLine({
        picked: { name: "broken.fdx", text: "<FinalDraft><Content>" },
      });
      expect(await projects.pickScript()).toBeNull();
      expect(did).toEqual([
        "told Tir could not import “broken.fdx”: The Final Draft file contains invalid XML (1:21: unclosed tag: Content).",
      ]);
    });
  });
});
