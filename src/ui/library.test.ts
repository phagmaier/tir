import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ANOTHER_SHOWING_FOREST, IDENTITY_SHOWING, inOrder } from "../core/fixtures/identities.ts";
import type { DraftInfo, ProjectInfo } from "../core/model.ts";
import { writeProject } from "../core/project-file.ts";
import { drawIdentities } from "./fixtures/identities.ts";
import { identifiedAs, listedProject } from "./fixtures/projects.ts";
import {
  addToDictionary,
  changeCover,
  createActiveDraft,
  createDraft,
  createProject,
  createProjectTellingWarning,
  deleteDraft,
  deleteProject,
  lastListed,
  listLibrary,
  openDraft,
  readDictionary,
  readDraftWithoutOpening,
  renameDraft,
  renameProject,
  setActiveDraft,
} from "./library.ts";

const { invoke } = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock("@tauri-apps/api/core", () => ({ invoke }));

beforeEach(() => {
  invoke.mockResolvedValue(null);
});

afterEach(() => {
  invoke.mockReset();
  vi.restoreAllMocks();
});

const texts = { draft: '{"format": "tir-draft"}\n', copy: "INT. HARBOUR OFFICE - NIGHT\n" };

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

const FIRST_DRAFT: DraftInfo = { name: "First Draft", file: "First Draft.tir" };
const REWRITE: DraftInfo = { name: "Rewrite", file: "Rewrite.tir" };
const SALT_LINE: ProjectInfo = {
  name: "Salt Line",
  activeDraft: "First Draft.tir",
  drafts: [FIRST_DRAFT, REWRITE],
};
const IDENTIFIED_FIRST_DRAFT = { ...FIRST_DRAFT, id: "legacy:Salt Line/drafts/First Draft.tir" };
const IDENTIFIED_REWRITE = { ...REWRITE, id: "legacy:Salt Line/drafts/Rewrite.tir" };
const IDENTIFIED_SALT_LINE: ProjectInfo = {
  ...SALT_LINE,
  id: "legacy:Salt Line",
  drafts: [IDENTIFIED_FIRST_DRAFT, IDENTIFIED_REWRITE],
};

const saltLine = listedProject("Salt Line", {
  info: SALT_LINE,
  files: ["First Draft.tir", "First Draft.fountain", "Rewrite.tir", "Tir rename.tir"],
  edited: { "First Draft.tir": 1_740_787_200_000 },
});

function answering(answers: Record<string, unknown>): void {
  invoke.mockImplementation(async (command: string) => answers[command] ?? null);
}

function sent(command: string): unknown {
  return invoke.mock.calls.find(([name]) => name === command)?.[1];
}

describe("the library as listed", () => {
  it("lists a folder whose project file is missing or unreadable as unreadable, with why", async () => {
    const listed = (folder: string, text: string | null, problem: string | null) => ({
      folder,
      text,
      problem,
      files: [],
      edited: {},
      version: `${folder} as listed`,
    });
    answering({
      list_library: {
        names: ["Salt Line", "Notes", "Torn", "Gone"],
        projects: [
          listed("Salt Line", saltLine.text, null),
          listed("Notes", "{}", null),
          listed("Torn", null, "The project file is not UTF-8."),
          listed("Gone", null, null),
        ],
      },
    });
    const library = await listLibrary();
    expect(library.names).toEqual(["Salt Line", "Notes", "Torn", "Gone"]);
    expect(library.projects.map((project) => [project.folder, project.info])).toEqual([
      ["Salt Line", SALT_LINE],
    ]);
    expect(library.unreadable).toEqual([
      { folder: "Notes", error: expect.stringMatching(/./), version: "Notes as listed" },
      { folder: "Torn", error: "The project file is not UTF-8.", version: "Torn as listed" },
      { folder: "Gone", error: "", version: "Gone as listed" },
    ]);
    expect(lastListed()).toBe(library);
  });

  it("remembers the listing asked for last when an earlier one finishes after it", async () => {
    const answers: Array<(listing: unknown) => void> = [];
    invoke.mockImplementation(() => new Promise((answer) => answers.push(answer)));
    const earlier = listLibrary();
    const later = listLibrary();
    answers[1]?.({ names: ["Later"], projects: [] });
    const listedLater = await later;
    answers[0]?.({ names: ["Earlier"], projects: [] });
    await earlier;
    expect(lastListed()).toBe(listedLater);
  });
});

describe("making a project in the library", () => {
  it("puts it in a folder apart from every entry, with fresh identities, its draft and copy taken", async () => {
    const made = await createProject(
      { names: ["Salt Line", "dictionary.txt"], projects: [], unreadable: [] },
      "Salt Line",
      "First Draft",
      texts,
    );
    const { info } = made.project;
    expect(made.project).toMatchObject({
      folder: "Salt Line 2",
      files: expect.arrayContaining(["First Draft.tir", "First Draft.fountain"]),
      version: "",
    });
    expect(made.project.files).toHaveLength(2);
    expect(made.project.edited).toStrictEqual({});
    expect(info.id).toMatch(/^[0-9a-f]{32}$/);
    expect(info.drafts[0]?.id).toMatch(/^[0-9a-f]{32}$/);
    expect(info.drafts[0]?.id).not.toBe(info.id);
    expect(sent("create_project")).toEqual({
      folder: "Salt Line 2",
      project: made.project.text,
      draft: "First Draft.tir",
      text: texts.draft,
      copy: texts.copy,
    });
    expect(made.project.text).toBe(writeProject(info));
  });

  it("draws its identity until its cover is one no project Tir can read shows, then its draft's, and writes itself alone", async () => {
    const { road, forest, cinema, bridge } = IDENTITY_SHOWING;
    drawIdentities(inOrder(road, ANOTHER_SHOWING_FOREST, cinema, bridge));
    const identified = listedProject("Rain Dogs", { info: identifiedAs(forest, "Rain Dogs") });
    const made = await createProject(
      {
        names: ["Salt Line", "Rain Dogs", "Tide Line"],
        projects: [listedProject("Salt Line"), identified],
        unreadable: [{ folder: "Tide Line", error: "The project file is damaged.", version: "" }],
      },
      "Night Ferry",
      "First Draft",
      texts,
    );
    expect(made.project.text).toBe(
      [
        "{",
        '  "format": "tir-project",',
        '  "version": 2,',
        `  "id": "${cinema}",`,
        '  "name": "Night Ferry",',
        '  "activeDraft": "First Draft.tir",',
        '  "drafts": [',
        `    {"name":"First Draft","file":"First Draft.tir","id":"${bridge}"}`,
        "  ]",
        "}",
        "",
      ].join("\n"),
    );
    expect(invoke.mock.calls.map(([command]) => command)).toEqual(["create_project"]);
  });

  it("counts a project by the cover chosen for it, which frees its identity's", async () => {
    const { road, forest, cinema } = IDENTITY_SHOWING;
    drawIdentities(inOrder(cinema, forest, road));
    const covered = { ...identifiedAs(forest, "Rain Dogs"), cover: "cinema" };
    const made = await createProject(
      {
        names: ["Rain Dogs"],
        projects: [listedProject("Rain Dogs", { info: covered })],
        unreadable: [],
      },
      "Night Ferry",
      "First Draft",
      texts,
    );
    expect(made.project.info.id).toBe(forest);
    expect(made.project.info.cover).toBeUndefined();
  });
});

describe("changing a project's cover", () => {
  it("writes the project file alone, over the one listed, with the identities a rename gives", async () => {
    const project = await changeCover(saltLine, "cinema");
    const info = { ...IDENTIFIED_SALT_LINE, cover: "cinema" };
    expect(invoke.mock.calls).toEqual([
      ["write_project", { folder: "Salt Line", was: saltLine.text, project: writeProject(info) }],
    ]);
    expect(project).toEqual({ ...saltLine, info, text: writeProject(info) });
  });

  it("replaces a cover chosen before, keeping the project's identities", async () => {
    const info = { ...identifiedAs(IDENTITY_SHOWING.forest, "Rain Dogs"), cover: "cinema" };
    const project = await changeCover(listedProject("Rain Dogs", { info }), "road");
    expect(project.info).toEqual({ ...info, cover: "road" });
  });
});

describe("renaming a project", () => {
  const library = { names: ["Salt Line", "Salt Line Redux"], projects: [], unreadable: [] };

  it("may keep its own folder's name and writes the new name with identities", async () => {
    answering({ rename_project: { folder: "salt line", renamed: true, warning: null } });
    const { project, warning } = await renameProject(library, saltLine, "salt line");
    const named = { ...IDENTIFIED_SALT_LINE, name: "salt line" };
    expect(sent("rename_project")).toEqual({
      folder: "Salt Line",
      to: "salt line",
      was: saltLine.text,
      project: writeProject(named),
    });
    expect(project).toEqual({
      ...saltLine,
      folder: "salt line",
      info: named,
      text: writeProject(named),
    });
    expect(warning).toBeNull();
  });

  it("keeps the old manifest when only the folder moved", async () => {
    const stopped = "The folder moved, but the project name is unchanged.";
    answering({
      rename_project: { folder: "Salt Line Redux 2", renamed: false, warning: stopped },
    });
    const { project, warning } = await renameProject(library, saltLine, "Salt Line Redux");
    expect(sent("rename_project")).toMatchObject({ to: "Salt Line Redux 2" });
    expect(project).toEqual({ ...saltLine, folder: "Salt Line Redux 2" });
    expect(warning).toBe(stopped);
  });
});

describe("deleting a project", () => {
  it("names the folder and the version it was listed at", async () => {
    await deleteProject(saltLine);
    expect(sent("delete_project")).toEqual({ folder: "Salt Line", version: "Salt Line as listed" });
  });
});

describe("adding a draft to a project", () => {
  it("names it apart from every file, takes its file and copy, and leaves the active draft", async () => {
    const project = await createDraft(saltLine, "Tir rename", texts);
    const file = "Tir rename 2.tir";
    expect(project.info).toEqual({
      ...IDENTIFIED_SALT_LINE,
      drafts: [
        ...IDENTIFIED_SALT_LINE.drafts,
        { name: "Tir rename", file, id: expect.stringMatching(/^[0-9a-f]{32}$/) },
      ],
    });
    expect(project.text).toBe(writeProject(project.info));
    expect(project.files).toEqual(
      expect.arrayContaining([...saltLine.files, file, "Tir rename 2.fountain"]),
    );
    expect(project.files).toHaveLength(saltLine.files.length + 2);
    expect(project.edited).toEqual(saltLine.edited);
    expect(sent("create_draft")).toEqual({
      folder: "Salt Line",
      draft: file,
      text: texts.draft,
      copy: texts.copy,
      was: saltLine.text,
      project: project.text,
    });
  });

  it("makes it the active draft when asked", async () => {
    const project = await createActiveDraft(saltLine, "Polish", texts);
    expect(project.info.activeDraft).toBe("Polish.tir");
    expect(sent("create_draft")).toMatchObject({ project: writeProject(project.info) });
  });
});

describe("renaming a draft", () => {
  it("sends a checkpoint that moves the draft, active with it, apart from both names and copies", async () => {
    answering({ rename_draft: { file: "Tir rename 2.tir", retained: [], warning: null } });
    await renameDraft(saltLine, "First Draft.tir", "Tir rename");
    expect(sent("rename_draft")).toEqual({
      folder: "Salt Line",
      draft: "First Draft.tir",
      to: "Tir rename 2.tir",
      was: saltLine.text,
      project: writeProject({
        ...IDENTIFIED_SALT_LINE,
        activeDraft: "Tir rename 2.tir",
        drafts: [
          { ...IDENTIFIED_FIRST_DRAFT, name: "Tir rename", file: "Tir rename 2.tir" },
          IDENTIFIED_REWRITE,
        ],
      }),
      checkpoint: {
        file: "Tir rename 3.tir",
        project: writeProject({
          ...IDENTIFIED_SALT_LINE,
          activeDraft: "Tir rename 3.tir",
          drafts: [{ ...IDENTIFIED_FIRST_DRAFT, file: "Tir rename 3.tir" }, IDENTIFIED_REWRITE],
        }),
      },
    });
  });

  it("leaves the active draft alone in the checkpoint when another draft is renamed", async () => {
    answering({ rename_draft: { file: "Polish.tir", retained: [], warning: null } });
    await renameDraft(saltLine, "Rewrite.tir", "Polish");
    expect(sent("rename_draft")).toMatchObject({
      checkpoint: {
        file: "Tir rename 2.tir",
        project: writeProject({
          ...IDENTIFIED_SALT_LINE,
          drafts: [IDENTIFIED_FIRST_DRAFT, { ...IDENTIFIED_REWRITE, file: "Tir rename 2.tir" }],
        }),
      },
    });
  });

  it("follows the renamed draft, its copy and its edit date to the new name", async () => {
    answering({ rename_draft: { file: "Polish.tir", retained: [], warning: null } });
    const renamed = await renameDraft(saltLine, "First Draft.tir", "Polish");
    const info = {
      ...IDENTIFIED_SALT_LINE,
      activeDraft: "Polish.tir",
      drafts: [
        { ...IDENTIFIED_FIRST_DRAFT, name: "Polish", file: "Polish.tir" },
        IDENTIFIED_REWRITE,
      ],
    };
    expect(renamed).toEqual({
      project: {
        ...saltLine,
        info,
        text: writeProject(info),
        files: expect.arrayContaining([
          "Rewrite.tir",
          "Tir rename.tir",
          "Polish.tir",
          "Polish.fountain",
        ]),
        edited: { "Polish.tir": 1_740_787_200_000 },
      },
      file: "Polish.tir",
      warning: null,
    });
    expect(renamed.project.files).toHaveLength(4);
  });

  it("gives a draft without a copy none, and one without an edit date none", async () => {
    answering({ rename_draft: { file: "Polish.tir", retained: [], warning: null } });
    const renamed = await renameDraft(saltLine, "Rewrite.tir", "Polish");
    expect(renamed.project.files).toEqual(
      expect.arrayContaining([
        "First Draft.tir",
        "First Draft.fountain",
        "Tir rename.tir",
        "Polish.tir",
      ]),
    );
    expect(renamed.project.files).toHaveLength(4);
    expect(renamed.project.edited).toStrictEqual(saltLine.edited);
  });

  it("follows the checkpoint, keeping what the rename left behind taken, when it stopped there", async () => {
    const stopped = "Retry Rename to finish.";
    answering({
      rename_draft: {
        file: "Tir rename 2.tir",
        retained: ["First Draft.tir", "First Draft.fountain"],
        warning: stopped,
      },
    });
    const renamed = await renameDraft(saltLine, "First Draft.tir", "first draft");
    const info = {
      ...IDENTIFIED_SALT_LINE,
      activeDraft: "Tir rename 2.tir",
      drafts: [{ ...IDENTIFIED_FIRST_DRAFT, file: "Tir rename 2.tir" }, IDENTIFIED_REWRITE],
    };
    expect(renamed).toEqual({
      project: {
        ...saltLine,
        info,
        text: writeProject(info),
        files: expect.arrayContaining([
          "First Draft.tir",
          "First Draft.fountain",
          "Rewrite.tir",
          "Tir rename.tir",
          "Tir rename 2.tir",
          "Tir rename 2.fountain",
        ]),
        edited: { "Tir rename 2.tir": 1_740_787_200_000 },
      },
      file: "Tir rename 2.tir",
      warning: stopped,
    });
    expect(renamed.project.files).toHaveLength(6);
  });
});

describe("deleting a draft", () => {
  it("frees the names of the draft and its copy", async () => {
    const { project, warning } = await deleteDraft(saltLine, "First Draft.tir");
    const info = { ...SALT_LINE, activeDraft: "Rewrite.tir", drafts: [REWRITE] };
    expect(sent("delete_draft")).toEqual({
      folder: "Salt Line",
      draft: "First Draft.tir",
      was: saltLine.text,
      project: writeProject(info),
    });
    expect(project).toEqual({
      ...saltLine,
      info,
      text: writeProject(info),
      files: ["Rewrite.tir", "Tir rename.tir"],
    });
    expect(warning).toBeNull();
  });

  it("keeps the names of what it left behind taken", async () => {
    const left = "“First Draft.fountain” was left in the project folder.";
    answering({ delete_draft: left });
    const { project, warning } = await deleteDraft(saltLine, "First Draft.tir");
    expect(project.files).toEqual(saltLine.files);
    expect(warning).toBe(left);
  });
});

describe("opening a draft", () => {
  it("opens it in its project, or only reads it to count its pages", async () => {
    answering({ open_draft: "opened text", read_draft: "counted text" });
    expect(await openDraft(saltLine, "Rewrite.tir")).toBe("opened text");
    expect(await readDraftWithoutOpening(saltLine, "First Draft.tir")).toBe("counted text");
    expect(invoke.mock.calls).toEqual([
      ["open_draft", { folder: "Salt Line", draft: "Rewrite.tir" }],
      ["read_draft", { folder: "Salt Line", draft: "First Draft.tir" }],
    ]);
  });

  it("makes it the active draft over the project file as listed", async () => {
    const project = await setActiveDraft(saltLine, "Rewrite.tir");
    const info = { ...SALT_LINE, activeDraft: "Rewrite.tir" };
    expect(sent("write_project")).toEqual({
      folder: "Salt Line",
      was: saltLine.text,
      project: writeProject(info),
    });
    expect(project).toEqual({ ...saltLine, info, text: writeProject(info) });
  });
});

describe("the writer's dictionary", () => {
  it("reads one word a line, skipping blank lines and the spaces and returns around words", async () => {
    answering({ read_dictionary: "Quinn\r\n  Tirwen \n\n\t\nHarbourside" });
    expect(await readDictionary()).toEqual(["Quinn", "Tirwen", "Harbourside"]);
  });

  it("adds a word as typed", async () => {
    await addToDictionary("Tirwen’s");
    expect(sent("add_to_dictionary")).toEqual({ word: "Tirwen’s" });
  });
});
