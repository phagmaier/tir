// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { combine, type Divergence } from "../core/combine.ts";
import type { ProjectInfo } from "../core/model.ts";
import { readProject, writeProject } from "../core/project-file.ts";
import { largeCoverOf, thumbnailOf } from "./cover.ts";
import { loadFontsWith } from "./fixtures/fonts.ts";
import { listedProject } from "./fixtures/projects.ts";
import {
  changeCover,
  createActiveDraft,
  createDraft,
  deleteDraft,
  type Project,
  renameDraft,
  renameProject,
  setActiveDraft,
} from "./library.ts";

const { invoke } = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock("@tauri-apps/api/core", () => ({ invoke }));

loadFontsWith(async () => []);

const ANSWERS: Record<string, unknown> = {
  rename_project: { folder: "Tide Line", renamed: true, warning: null },
  rename_draft: { file: "Polish.tir", retained: [], warning: null },
};

beforeEach(() => {
  invoke.mockImplementation(async (command: string) => ANSWERS[command] ?? null);
});

afterEach(() => {
  invoke.mockReset();
});

const FOLDER = "Salt Line";
const SALT_LINE: ProjectInfo = {
  name: "Salt Line",
  activeDraft: "First Draft.tir",
  drafts: [
    { name: "First Draft", file: "First Draft.tir" },
    { name: "Rewrite", file: "Rewrite.tir" },
  ],
};
const identifiedAs = (id: string): ProjectInfo => ({
  ...SALT_LINE,
  id,
  drafts: SALT_LINE.drafts.map((draft) => ({ ...draft, id: `${id}:${draft.file}` })),
});
const FOREST = "f".repeat(32);
const FAIRGROUND = "0123456789abcdef0123456789abcdef";

function coverOf(folder: string, info: ProjectInfo): string | undefined {
  const shown = thumbnailOf(listedProject(folder, { info })).style.backgroundImage;
  return /\/covers\/thumbnails\/(\w+)\.webp/.exec(shown)?.[1];
}

function largeCoverShown(folder: string, info: ProjectInfo): string | undefined {
  const shown = largeCoverOf(listedProject(folder, { info })).style.backgroundImage;
  return /\/covers\/featured\/(\w+)\.webp/.exec(shown)?.[1];
}

function readBack(text: string): ProjectInfo {
  const read = readProject(text);
  if (!read.ok) throw new Error(read.error);
  return read.project;
}

function coverAsNextListed({ folder, text }: Project): string | undefined {
  return coverOf(folder, readBack(text));
}

function coversAsNextListed({ folder, text }: Project): (string | undefined)[] {
  const info = readBack(text);
  return [coverOf(folder, info), largeCoverShown(folder, info)];
}

describe("a project's cover today", () => {
  const texts = { draft: '{"format": "tir-draft"}\n', copy: "INT. HARBOUR OFFICE - NIGHT\n" };
  const library = { names: [FOLDER], projects: [], unreadable: [] };
  const files = ["First Draft.tir", "Rewrite.tir"];
  const changes: [string, (project: Project) => Promise<Project>][] = [
    [
      "the project is renamed into another folder",
      async (project) => (await renameProject(library, project, "Tide Line")).project,
    ],
    ["it is given a draft", (project) => createDraft(project, "Polish", texts)],
    [
      "it is given a draft it switches to",
      (project) => createActiveDraft(project, "Polish", texts),
    ],
    ["it switches to another draft", (project) => setActiveDraft(project, "Rewrite.tir")],
    [
      "a draft is renamed",
      async (project) => (await renameDraft(project, "Rewrite.tir", "Polish")).project,
    ],
    ["a draft is deleted", async (project) => (await deleteDraft(project, "Rewrite.tir")).project],
  ];

  it.each(changes)("stays its first folder's for an older project when %s", async (_, change) => {
    const older = listedProject(FOLDER, { info: SALT_LINE, files });
    expect(coverAsNextListed(older)).toBe("road");
    expect(coverAsNextListed(await change(older))).toBe("road");
  });

  it.each(changes)("stays its identity's when %s", async (_, change) => {
    const identified = listedProject(FOLDER, { info: identifiedAs(FOREST), files });
    expect(coverAsNextListed(identified)).toBe("forest");
    expect(coverAsNextListed(await change(identified))).toBe("forest");
  });

  describe.each([
    ["an older project", SALT_LINE],
    ["an identified project", identifiedAs(FOREST)],
  ])("once chosen for %s", (_, info) => {
    const chosen = () => changeCover(listedProject(FOLDER, { info, files }), "cinema");

    it("shows small and large", async () => {
      expect(coversAsNextListed(await chosen())).toEqual(["cinema", "cinema"]);
    });

    it.each(changes)("stays, small and large, when %s", async (_, change) => {
      expect(coversAsNextListed(await change(await chosen()))).toEqual(["cinema", "cinema"]);
    });
  });

  it.each(changes)(
    "stays stored, showing the identity's, when Tir bundles no such cover and %s",
    async (_, change) => {
      const info = { ...identifiedAs(FOREST), cover: "harbour" };
      const unbundled = listedProject(FOLDER, { info, files });
      expect(coversAsNextListed(unbundled)).toEqual(["forest", "forest"]);
      const changed = await change(unbundled);
      expect(readBack(changed.text).cover).toBe("harbour");
      expect(coversAsNextListed(changed)).toEqual(["forest", "forest"]);
      expect(coversAsNextListed(await changeCover(changed, "road"))).toEqual(["road", "road"]);
    },
  );
});

describe("a project file holding a cover", () => {
  it.each([
    ["1", SALT_LINE],
    ["2", identifiedAs(FOREST)],
  ])("is refused whole as damaged in format %s, which holds none", (version, info) => {
    const text = writeProject(info).replace('  "name"', '  "cover": "forest",\n  "name"');
    expect(text).toContain(`"version": ${version},`);
    expect(readProject(text)).toEqual({
      ok: false,
      error: 'The project file is damaged: the file has an unexpected field "cover".',
    });
  });
});

describe("combining what two computers did to a project", () => {
  const manifest = `${FOLDER}/project.json`;
  const HOST = "nix-laptop";
  const DAY = new Date(2026, 10, 29, 12);

  function planned(divergence: Divergence) {
    const combined = combine(divergence, HOST, DAY);
    if (!combined.ok) throw new Error(combined.reason);
    return combined.plan.writes;
  }

  function writtenTo(divergence: Divergence, path: string): ProjectInfo {
    const source = planned(divergence).find((write) => write.path === path)?.source;
    if (!source || !("text" in source)) throw new Error(`No text planned for ${path}.`);
    return readBack(source.text);
  }

  it("keeps its cover when this one renamed it and the other added a draft", () => {
    const base = identifiedAs(FOREST);
    const ours = { ...base, name: "Salt Line Redux" };
    const polish = { name: "Polish", file: "Polish.tir", id: "polish" };
    const theirs = { ...base, drafts: [...base.drafts, polish] };
    const divergence: Divergence = {
      changes: [
        { path: manifest, base: "p", ours: "po", theirs: "pt" },
        { path: `${FOLDER}/drafts/Polish.tir`, base: null, ours: null, theirs: "t" },
      ],
      texts: {
        [manifest]: {
          base: writeProject(base),
          ours: writeProject(ours),
          theirs: writeProject(theirs),
        },
      },
      files: { [FOLDER]: ["First Draft.tir", "Rewrite.tir"] },
      names: [FOLDER],
    };
    const combined = writtenTo(divergence, manifest);
    expect(combined).toEqual({ ...ours, drafts: theirs.drafts });
    expect(coverOf(FOLDER, combined)).toBe("forest");
  });

  it("keeps each computer's cover when both made a project in the same folder", () => {
    const ours = identifiedAs(FOREST);
    const theirs = identifiedAs(FAIRGROUND);
    const divergence: Divergence = {
      changes: [
        { path: manifest, base: null, ours: "po", theirs: "pt" },
        { path: `${FOLDER}/drafts/First Draft.tir`, base: null, ours: "o", theirs: "t" },
      ],
      texts: { [manifest]: { base: null, ours: writeProject(ours), theirs: writeProject(theirs) } },
      files: { [FOLDER]: ["First Draft.tir", "Rewrite.tir"] },
      names: [FOLDER],
    };
    expect(coverOf("Salt Line 2", writtenTo(divergence, "Salt Line 2/project.json"))).toBe(
      "forest",
    );
    expect(planned(divergence)).toContainEqual({
      path: manifest,
      source: { side: "theirs", path: manifest },
    });
  });

  it("keeps each computer's chosen cover when both made a project in the same folder", () => {
    const ours = { ...identifiedAs(FOREST), cover: "cinema" };
    const theirs = { ...identifiedAs(FAIRGROUND), cover: "desert" };
    const divergence: Divergence = {
      changes: [
        { path: manifest, base: null, ours: "po", theirs: "pt" },
        { path: `${FOLDER}/drafts/First Draft.tir`, base: null, ours: "o", theirs: "t" },
      ],
      texts: { [manifest]: { base: null, ours: writeProject(ours), theirs: writeProject(theirs) } },
      files: { [FOLDER]: ["First Draft.tir", "Rewrite.tir"] },
      names: [FOLDER],
    };
    expect(coverOf("Salt Line 2", writtenTo(divergence, "Salt Line 2/project.json"))).toBe(
      "cinema",
    );
    expect(planned(divergence)).toContainEqual({
      path: manifest,
      source: { side: "theirs", path: manifest },
    });
  });
});
