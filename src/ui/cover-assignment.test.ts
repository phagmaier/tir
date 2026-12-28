// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { COVERS, coverOf } from "../core/covers.ts";
import { IDENTITY_SHOWING, inOrder, seededIdentities } from "../core/fixtures/identities.ts";
import type { ProjectInfo } from "../core/model.ts";
import { copyOf, newProject, projectIdentity, writeProject } from "../core/project-file.ts";
import { draftTexts } from "./draft-texts.ts";
import { focusDialogsAsWebKitDoes } from "./fixtures/dialogs.ts";
import { loadFontsWith } from "./fixtures/fonts.ts";
import { drawIdentities } from "./fixtures/identities.ts";
import { identifiedAs } from "./fixtures/projects.ts";
import { settled } from "./fixtures/waits.ts";
import { createDraft, createProject, listLibrary } from "./library.ts";
import { FIRST_DRAFT } from "./opening.ts";
import { type Opened, Projects } from "./projects.ts";
import { PageCounter } from "./projects-list.ts";
import { ProjectsScreen } from "./projects-screen.ts";
import { Saver } from "./saving.ts";

const { invoke } = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock("@tauri-apps/api/core", () => ({ invoke }));

focusDialogsAsWebKitDoes();
loadFontsWith(async () => []);

afterEach(() => {
  invoke.mockReset();
  vi.restoreAllMocks();
});

interface Folder {
  text: string;
  readonly files: string[];
}

function libraryOf(folders: Map<string, Folder>): void {
  invoke.mockImplementation(async (command: string, sent: Record<string, string> = {}) => {
    const { folder = "", project = "", draft = "" } = sent;
    switch (command) {
      case "list_library":
        return {
          names: [...folders.keys()],
          projects: [...folders].map(([name, { text, files }]) => ({
            folder: name,
            text,
            problem: null,
            files,
            edited: {},
            version: text,
          })),
        };
      case "create_project":
        folders.set(folder, { text: project, files: [draft, copyOf(draft)] });
        return null;
      case "create_draft": {
        const { files } = folders.get(folder) as Folder;
        folders.set(folder, { text: project, files: [...files, draft, copyOf(draft)] });
        return null;
      }
      default:
        throw new Error(`Unexpected command ${command}`);
    }
  });
}

function projectsPicking(pick: () => Opened | null, shown: () => void = () => {}) {
  const told: string[] = [];
  const unused = async () => {
    throw new Error("Expected only projects and drafts to be made");
  };
  const saver = new Saver(
    {
      texts: async (script) => draftTexts(script),
      write: unused,
      reconcileCopy: unused,
      create: unused,
    },
    { state: () => {}, shown: () => {}, failed: () => {}, placed: () => {} },
  );
  const projects = new Projects(
    saver,
    {
      list: listLibrary,
      read: unused,
      texts: async (script) => draftTexts(script),
      create: async (...made) => (await createProject(...made)).project,
      createDraft,
      activate: unused,
      rename: unused,
      changeCover: unused,
      remove: unused,
      pick: async () => pick(),
      tell: async (title, message) => {
        told.push(`${title}: ${message}`);
      },
    },
    { show: shown, moved: () => {}, closed: () => {} },
    () => "",
  );
  return { projects, told };
}

describe("covers in a fresh library", () => {
  let screen: ProjectsScreen;

  afterEach(() => {
    screen.hide();
    for (const dialog of document.querySelectorAll("dialog")) dialog.close();
    document.body.replaceChildren();
  });

  const button = (within: ParentNode, label: string) =>
    [...within.querySelectorAll("button")].find((dom) =>
      dom.textContent?.startsWith(label),
    ) as HTMLButtonElement;
  const dialog = () => document.querySelector("#projects dialog") as HTMLDialogElement;
  const submit = () => (dialog().querySelector("form") as HTMLFormElement).requestSubmit();
  const count = () => document.querySelector("#projects .count")?.textContent;
  const coversShown = () =>
    [...document.querySelectorAll<HTMLElement>("#projects .prow .cover")].map(
      (cover) => /\/covers\/thumbnails\/(\w+)\.webp/.exec(cover.style.backgroundImage)?.[1],
    );

  it("gives eight projects, made and imported while a filter hides others, the eight covers, and a ninth one of them again", async () => {
    libraryOf(new Map());
    drawIdentities(seededIdentities(20261221));
    let picked: Opened | null = null;
    const { projects, told } = projectsPicking(
      () => picked,
      () => screen.hide(),
    );
    screen = new ProjectsScreen({
      projects,
      pages: new PageCounter(async () => {
        throw new Error("No drafts here");
      }),
      list: listLibrary,
      libraryPlace: async () => "~/Screenplays",
      settleReportingFailure: async () => {},
      openFolder: () => null,
      guardScript: () => {},
      visibilityChanged: () => {},
      back: () => {},
      rememberPlace: () => () => {},
      backupOf: async () => "none",
      backupPanel: { toggle: () => {}, close: () => {} },
      themeSwitch: document.createElement("button"),
    });

    async function showOnlyTheFerry(): Promise<void> {
      await screen.show({ state: "saved" });
      const filter = document.querySelector(".projects-filter input") as HTMLInputElement;
      filter.value = "ferry";
      filter.dispatchEvent(new Event("input"));
    }
    async function showAll(): Promise<void> {
      screen.hide();
      await screen.show({ state: "saved" });
    }
    async function makeProject(name: string): Promise<void> {
      button(document, "New project").click();
      (dialog().querySelector("input") as HTMLInputElement).value = name;
      submit();
      await settled();
    }
    async function importAsProject(name: string): Promise<void> {
      picked = { name: `${name}.fountain`, text: "EXT. QUAY - DAWN\n" };
      button(document, "Import…").click();
      await settled();
      submit();
      await settled();
      button(dialog(), "Done").click();
      await settled();
    }

    const names = [
      "Night Ferry",
      "Salt Line",
      "Tide Line",
      "Low Tide",
      "Rain Dogs",
      "Afterimage",
      "Harbour Night",
      "Last Reel",
    ];
    for (const [made, name] of names.entries()) {
      await showOnlyTheFerry();
      if (made % 2 === 0) {
        await makeProject(name);
        expect(screen.shown).toBe(false);
      } else {
        await importAsProject(name);
        expect(count()).toBe(`1 of ${made + 1} projects`);
      }
    }
    await showAll();
    expect(coversShown().toSorted()).toEqual(COVERS.toSorted());

    await showOnlyTheFerry();
    await importAsProject("Ninth Wave");
    expect(count()).toBe("1 of 9 projects");
    await showAll();
    expect(coversShown()).toHaveLength(9);
    expect(new Set(coversShown())).toEqual(new Set(COVERS));

    const written = invoke.mock.calls.filter(([command]) => command !== "list_library");
    expect(written.map(([command, sent]) => [command, sent.folder])).toEqual(
      [...names, "Ninth Wave"].map((name) => ["create_project", name]),
    );
    expect(told).toEqual([]);
  });
});

describe("a draft imported into a project", () => {
  const older = newProject("Salt Line", FIRST_DRAFT);
  const identified = identifiedAs(IDENTITY_SHOWING.forest, "Salt Line");

  it.each<[string, ProjectInfo, string]>([
    ["an older project its folder's cover", older, "road"],
    ["an identified project its identity's cover", identified, "forest"],
  ])("draws an identity for the draft alone, leaving %s", async (_, info, cover) => {
    libraryOf(new Map([["Salt Line", { text: writeProject(info), files: [info.activeDraft] }]]));
    drawIdentities(inOrder(IDENTITY_SHOWING.cinema));
    const { projects, told } = projectsPicking(() => ({
      name: "night.fountain",
      text: "INT. STATION - NIGHT\n",
    }));
    const source = await projects.pickScript();
    if (!source) throw new Error("Expected the picked Fountain file");
    expect(await projects.importFile(source, "Salt Line")).not.toBe(false);
    expect(told).toEqual([]);
    const [listed] = (await listLibrary()).projects;
    if (!listed) throw new Error("Expected the project to be listed");
    expect(projectIdentity(listed.info, listed.folder)).toBe(projectIdentity(info, "Salt Line"));
    expect(coverOf(listed.info, listed.folder)).toBe(cover);
    expect(listed.info.drafts.map(({ name, id }) => [name, id]).at(-1)).toEqual([
      "night",
      IDENTITY_SHOWING.cinema,
    ]);
  });
});
