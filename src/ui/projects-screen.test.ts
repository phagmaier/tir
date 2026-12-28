// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { writeDraft } from "../core/draft-file.ts";
import { action, cue, dialogue, heading } from "../core/fixtures/scripts.ts";
import { emptyTitlePage } from "../core/model.ts";
import { newProject, withProjectIdentities } from "../core/project-file.ts";
import { type Coverage, deletionNote, NOT_CONNECTED } from "./backup.ts";
import { BackupPanel } from "./backup-panel.ts";
import { focusDialogsAsWebKitDoes } from "./fixtures/dialogs.ts";
import { loadFontsWith } from "./fixtures/fonts.ts";
import {
  pressEscape,
  pressKey,
  recordEscapesPassedOn,
  SHIFT_TAB_AS_WEBKITGTK_REPORTS_IT,
  TAB,
} from "./fixtures/keys.ts";
import { inMountedEditors } from "./fixtures/mounted-editor.ts";
import { listedProject } from "./fixtures/projects.ts";
import { HEADER_CHANGES, movedDown, scriptBehind } from "./fixtures/script-behind.ts";
import { flush, settled } from "./fixtures/waits.ts";
import type { Library, Project } from "./library.ts";
import { FIRST_DRAFT } from "./opening.ts";
import type { Projects, ScriptImport } from "./projects.ts";
import { PageCounter, type Row } from "./projects-list.ts";
import { ProjectsScreen, type ScreenSide } from "./projects-screen.ts";

focusDialogsAsWebKitDoes();
loadFontsWith(async () => []);

const project = listedProject("Salt Line");
const { info } = project;
const library: Library = { names: ["Salt Line"], projects: [project], unreadable: [] };

const side: ScreenSide = {
  projects: {} as Projects,
  pages: new PageCounter(async () => {
    throw new Error("No drafts here");
  }),
  list: async () => library,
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
};

const button = (within: ParentNode, label: string) =>
  [...within.querySelectorAll("button")].find((dom) =>
    dom.textContent?.startsWith(label),
  ) as HTMLButtonElement;

describe("a project's menu", () => {
  let screen: ProjectsScreen;

  afterEach(() => {
    screen.hide();
    document.body.replaceChildren();
  });

  async function openMenu(): Promise<{ more: HTMLButtonElement; menu: HTMLElement }> {
    screen = new ProjectsScreen(side);
    await screen.show({ state: "saved" });
    const more = document.querySelector<HTMLButtonElement>(".prow .more") as HTMLButtonElement;
    more.click();
    return { more, menu: document.querySelector('[role="menu"]') as HTMLElement };
  }

  it("opens below its More button, right-aligned with it, kept 12px off the window's right edge", async () => {
    screen = new ProjectsScreen(side);
    await screen.show({ state: "saved" });
    const more = document.querySelector<HTMLButtonElement>(".prow .more") as HTMLButtonElement;
    const menu = document.querySelector('[role="menu"]') as HTMLElement;
    Object.defineProperty(menu, "offsetWidth", { configurable: true, value: 160 });
    more.getBoundingClientRect = () => new DOMRect(470, 40, 30, 30);
    more.click();
    expect([menu.style.top, menu.style.left]).toEqual(["76px", "340px"]);
    more.click();
    more.getBoundingClientRect = () => new DOMRect(990, 40, 30, 30);
    more.click();
    expect(menu.style.left).toBe(`${innerWidth - 160 - 12}px`);
  });

  it("opens above its More button when the window has no room below it", async () => {
    const { more, menu } = await openMenu();
    more.click();
    Object.defineProperty(menu, "offsetHeight", { configurable: true, value: 76 });
    more.getBoundingClientRect = () => new DOMRect(470, innerHeight - 100, 32, 32);
    more.click();
    expect(menu.style.top).toBe(`${innerHeight - 100 - 76 - 6}px`);
    more.click();
    more.getBoundingClientRect = () => new DOMRect(470, innerHeight - 130, 32, 32);
    more.click();
    expect(menu.style.top).toBe(`${innerHeight - 98 + 6}px`);
    more.click();
    Object.defineProperty(menu, "offsetHeight", { configurable: true, value: innerHeight });
    more.click();
    expect(menu.style.top).toBe("12px");
  });

  it("stays where it opened as the window resizes", async () => {
    const { more, menu } = await openMenu();
    const opened = [menu.style.top, menu.style.left];
    more.getBoundingClientRect = () => new DOMRect(500, 300, 30, 30);
    dispatchEvent(new Event("resize"));
    expect(menu.hidden).toBe(false);
    expect([menu.style.top, menu.style.left]).toEqual(opened);
  });

  it("gives focus back to its More button on Esc, scrolling it into view", async () => {
    const { more } = await openMenu();
    const focus = vi.spyOn(more, "focus");
    pressEscape();
    expect(focus).toHaveBeenCalledWith();
  });

  it.each([
    ["ArrowDown", "Rename…"],
    ["ArrowUp", "Delete…"],
  ])("%s with no item focused moves to %s", async (key, item) => {
    await openMenu();
    screen.focus();
    pressKey({ key });
    expect(document.activeElement?.textContent).toBe(item);
  });

  it("Tab from its last item closes it and leaves focus to move on from its More button", async () => {
    const { more, menu } = await openMenu();
    pressKey({ key: "ArrowUp" });
    expect(document.activeElement?.textContent).toBe("Delete…");
    const tab = pressKey(TAB);
    expect(menu.hidden).toBe(true);
    expect(more.getAttribute("aria-expanded")).toBe("false");
    expect(document.activeElement).toBe(more);
    expect(tab.defaultPrevented).toBe(false);
  });

  it("Shift+Tab as WebKitGTK reports it, from its first item, closes it with focus on its More button", async () => {
    const { more, menu } = await openMenu();
    expect(document.activeElement?.textContent).toBe("Rename…");
    const shiftTab = pressKey(SHIFT_TAB_AS_WEBKITGTK_REPORTS_IT);
    expect(menu.hidden).toBe(true);
    expect(more.getAttribute("aria-expanded")).toBe("false");
    expect(document.activeElement).toBe(more);
    expect(shiftTab.defaultPrevented).toBe(true);
  });

  it("leaves Shift+Tab alone while no menu is open", async () => {
    screen = new ProjectsScreen(side);
    await screen.show({ state: "saved" });
    document.querySelector<HTMLButtonElement>(".prow .more")?.focus();
    expect(pressKey(SHIFT_TAB_AS_WEBKITGTK_REPORTS_IT).defaultPrevented).toBe(false);
  });
});

describe("a project's cover on the screen", () => {
  it("is the artwork of the project's identity, large for the open project, or a file icon for an entry Tir can't open", async () => {
    const broken = { folder: "Broken Reel", error: "It is damaged.", version: "broken" };
    const screen = new ProjectsScreen({
      ...side,
      openFolder: () => "Salt Line",
      list: async () => ({
        ...library,
        projects: [project, listedProject("Tide Line")],
        unreadable: [broken],
      }),
    });
    await screen.show({ state: "saved" });
    const covers = [...document.querySelectorAll<HTMLElement>(".prow .cover")];
    expect(covers.map((cover) => cover.style.backgroundImage)).toEqual([
      expect.stringContaining("/covers/featured/road.webp"),
      expect.stringContaining("/thumbnails/cinema.webp"),
      "",
    ]);
    expect(covers.map((cover) => cover.getAttribute("aria-hidden"))).toEqual([
      "true",
      "true",
      "true",
    ]);
    expect(covers.map((cover) => cover.querySelector("svg") !== null)).toEqual([
      false,
      false,
      true,
    ]);
    screen.hide();
    document.body.replaceChildren();
  });
});

const source: ScriptImport = {
  script: {
    elements: [heading("INT. HARBOUR - NIGHT"), action("Rain."), cue("MARA"), dialogue("Go.")],
    titlePage: { ...emptyTitlePage(), title: "Harbour", authors: "Someone" },
  },
  leftOut: [{ kind: "note", text: "check the tide", at: 1 }],
  format: "fountain",
  fileName: "Harbour.fountain",
  projectName: "Harbour",
  draftName: "Imported",
  targets: [project],
};

interface Recorded {
  readonly opened: Promise<boolean>;
  readonly pickScript: Projects["pickScript"];
  readonly imported: Projects["importFile"];
}

function recordingProjects({ opened, pickScript, imported }: Recorded) {
  const asked: unknown[][] = [];
  const projects = {
    open: (...args: unknown[]) => {
      asked.push(["open", ...args]);
      return opened;
    },
    create: async (...args: unknown[]) => asked.push(["create", ...args]),
    rename: async (...args: unknown[]) => asked.push(["rename", ...args]),
    changeCover: async (...args: unknown[]) => asked.push(["changeCover", ...args]),
    remove: async (...args: unknown[]) => asked.push(["remove", ...args]),
    pickScript,
    importFile: (script: ScriptImport, folder: string | null) => {
      asked.push(["importFile", script, folder]);
      return imported(script, folder);
    },
  } as unknown as Projects;
  return { asked, projects };
}

describe("the screen's Esc and dialogs", () => {
  let screen: ProjectsScreen;

  afterEach(() => {
    screen.hide();
    for (const dialog of document.querySelectorAll("dialog")) dialog.close();
    document.body.replaceChildren();
  });

  async function shown(listed = library) {
    const backs: string[] = [];
    const listings: string[] = [];
    const opening = Promise.withResolvers<boolean>();
    const coverage = Promise.withResolvers<"none">();
    const statusBar = document.createElement("div");
    document.body.append(statusBar);
    const backupPanel = new BackupPanel(statusBar, {
      status: () => NOT_CONNECTED,
      saved: () => ({ state: "saved" }),
      place: async () => "~/Screenplays",
      showLibrary: () => {},
      backUpNow: async () => null,
      connect: async () => ({ result: "holds" }),
      openBackup: async () => false,
      libraryMovePlace: async () => ({ location: "~", name: "Screenplays" }),
      chooseLibraryLocation: async () => null,
      moveLibrary: async () => false,
      library: async () => ({ projects: 0, drafts: 0 }),
      toast: () => {},
      focusScript: () => {},
    });
    const { asked, projects } = recordingProjects({
      opened: opening.promise,
      pickScript: async () => source,
      imported: async () => ({ project, file: info.activeDraft }),
    });
    screen = new ProjectsScreen({
      ...side,
      projects,
      list: async () => {
        listings.push("listed");
        return listed;
      },
      back: () => {
        backs.push("back");
      },
      backupOf: () => coverage.promise,
      backupPanel,
    });
    await screen.show({ state: "saved" });
    const escapesPassedOn = recordEscapesPassedOn();
    const dialog = document.querySelector("#projects dialog") as HTMLDialogElement;
    return { asked, backs, escapesPassedOn, dialog, listings, opening, coverage, backupPanel };
  }

  const more = () => document.querySelector(".prow .more") as HTMLButtonElement;
  const menu = () => document.querySelector('[role="menu"]') as HTMLElement;

  it("Esc closes a row's menu with focus on its More button, then goes back to the script", async () => {
    const { backs, escapesPassedOn } = await shown();
    more().click();
    expect(menu().hidden).toBe(false);
    expect(more().getAttribute("aria-expanded")).toBe("true");
    const first = pressEscape();
    expect(menu().hidden).toBe(true);
    expect(more().getAttribute("aria-expanded")).toBe("false");
    expect(document.activeElement).toBe(more());
    expect(first.defaultPrevented).toBe(true);
    expect(backs).toEqual([]);
    const second = pressEscape();
    expect(second.defaultPrevented).toBe(true);
    expect(backs).toEqual(["back"]);
    expect(escapesPassedOn).toEqual([]);
  });

  it("a row's menu closes on its More button again, on a click outside it, and as the list scrolls", async () => {
    await shown();
    more().click();
    more().click();
    expect(menu().hidden).toBe(true);
    more().click();
    menu().click();
    expect(menu().hidden).toBe(false);
    document.body.click();
    expect(menu().hidden).toBe(true);
    more().click();
    (document.querySelector(".projects-scroll") as HTMLElement).dispatchEvent(new Event("scroll"));
    expect(menu().hidden).toBe(true);
  });

  it("the window's other keys do nothing while it shows", async () => {
    const { backs } = await shown();
    for (const init of [{ key: "=", ctrlKey: true }, { key: "F6" }]) {
      expect(pressKey(init).defaultPrevented).toBe(true);
    }
    expect(backs).toEqual([]);
  });

  it("Up and Down are the list's own while no menu is open", async () => {
    await shown();
    expect(pressKey({ key: "ArrowDown" }).defaultPrevented).toBe(false);
  });

  it("Esc over the backup panel closes the panel, and the screen stays", async () => {
    const { backs } = await shown();
    (document.querySelector("#projects .bar-right button") as HTMLButtonElement).click();
    const panel = document.querySelector("#backup") as HTMLElement;
    expect(panel.hidden).toBe(false);
    pressEscape(panel.querySelector("button") ?? undefined);
    expect(panel.hidden).toBe(true);
    expect(backs).toEqual([]);
    expect(screen.shown).toBe(true);
  });

  it("opens the backup panel with no projects, and leaves focus in it when listed again", async () => {
    const { listings } = await shown({ names: [], projects: [], unreadable: [] });
    (document.querySelector("#projects .bar-right button") as HTMLButtonElement).click();
    const panel = document.querySelector("#projects #backup") as HTMLElement;
    expect(panel.hidden).toBe(false);
    const inside = panel.querySelector("button") as HTMLButtonElement;
    inside.focus();
    const before = listings.length;
    screen.relist();
    await settled();
    expect(listings).toHaveLength(before + 1);
    expect(panel.hidden).toBe(false);
    expect(document.activeElement).toBe(inside);
  });

  it("while an action is under way, Esc does not go back and no row's menu opens", async () => {
    const { backs, opening } = await shown();
    (document.querySelector(".prow .open") as HTMLButtonElement).click();
    expect(document.getElementById("projects")?.getAttribute("aria-busy")).toBe("true");
    expect(pressEscape().defaultPrevented).toBe(true);
    expect(backs).toEqual([]);
    more().click();
    expect(menu().hidden).toBe(true);
    opening.resolve(true);
  });

  it("New project: its fields, the first selected, and Enter creates it, a blank title Untitled", async () => {
    const { asked, dialog } = await shown();
    button(document, "New project").click();
    expect(dialog.open).toBe(true);
    expect(screen.dialogOpen).toBe(true);
    expect(dialog.querySelector("h2")?.textContent).toBe("New project");
    expect(dialog.getAttribute("aria-labelledby")).toBe("dialog-title");
    expect(dialog.querySelector("#dialog-title")?.textContent).toBe("New project");
    const [title, draft] = [...dialog.querySelectorAll("input")];
    expect(document.activeElement).toBe(title);
    expect(title?.value).toBe("Untitled Screenplay");
    expect(title?.selectionStart).toBe(0);
    expect(title?.selectionEnd).toBe("Untitled Screenplay".length);
    expect(dialog.querySelector(`label[for="${title?.id}"]`)?.textContent).toBe("Title");
    expect(draft?.value).toBe(FIRST_DRAFT);
    (title as HTMLInputElement).value = "  ";
    (draft as HTMLInputElement).value = " Night ";
    (dialog.querySelector("form") as HTMLFormElement).requestSubmit();
    expect(dialog.open).toBe(false);
    await flush();
    expect(asked).toEqual([["create", "Untitled Screenplay", "Night"]]);
  });

  it("undoes the project title independently of the draft name and creates what is shown", async () => {
    const { asked, dialog } = await shown();
    button(document, "New project").click();
    const title = dialog.querySelector("#dialog-field-0") as HTMLInputElement;
    const draft = dialog.querySelector("#dialog-field-1") as HTMLInputElement;
    title.value = "Harbour";
    title.dispatchEvent(new Event("input"));
    draft.focus();
    draft.value = "Night";
    draft.dispatchEvent(new Event("input"));
    title.focus();
    pressKey({ key: "z", ctrlKey: true });
    expect(title.value).toBe("Untitled Screenplay");
    expect(draft.value).toBe("Night");
    pressKey({ key: "y", ctrlKey: true });
    draft.focus();
    pressKey({ key: "z", ctrlKey: true });
    (dialog.querySelector("form") as HTMLFormElement).requestSubmit();
    await flush();
    expect(asked).toEqual([["create", "Harbour", FIRST_DRAFT]]);
  });

  it("Esc in a dialog is the dialog's: the screen stays, and the window's keys never see it", async () => {
    const { backs, escapesPassedOn, dialog } = await shown();
    button(document, "New project").click();
    pressEscape();
    expect(backs).toEqual([]);
    expect(escapesPassedOn).toEqual([]);
    expect(screen.shown).toBe(true);
    dialog.close();
  });

  it("a dialog closes by Cancel and by a click on the dimmed window around it", async () => {
    const { asked, dialog } = await shown();
    button(document, "New project").click();
    button(dialog, "Cancel").click();
    expect(dialog.open).toBe(false);
    button(document, "New project").click();
    (dialog.querySelector("h2") as HTMLElement).dispatchEvent(
      new MouseEvent("click", { bubbles: true, clientX: 5, clientY: 5 }),
    );
    expect(dialog.open).toBe(true);
    dialog.dispatchEvent(new MouseEvent("click", { clientX: 5, clientY: 5 }));
    expect(dialog.open).toBe(false);
    expect(asked).toEqual([]);
  });

  it("lists the library again once a dialog open meanwhile closes", async () => {
    const { listings, dialog } = await shown();
    button(document, "New project").click();
    const before = listings.length;
    screen.relist();
    await flush();
    expect(listings).toHaveLength(before);
    dialog.close();
    await flush();
    expect(listings).toHaveLength(before + 1);
  });

  it("closes its dialog on leaving", async () => {
    const { dialog } = await shown();
    button(document, "New project").click();
    screen.hide();
    expect(dialog.open).toBe(false);
  });

  it("Rename renames nothing for a blank name", async () => {
    const { asked, dialog } = await shown();
    more().click();
    button(menu(), "Rename…").click();
    (dialog.querySelector("input") as HTMLInputElement).value = "   ";
    (dialog.querySelector("form") as HTMLFormElement).requestSubmit();
    await flush();
    expect(asked).toEqual([]);
  });

  it("Delete asks nothing once another dialog has opened, or Tir has begun closing, meanwhile", async () => {
    const first = await shown();
    more().click();
    button(menu(), "Delete…").click();
    button(document, "Import…").click();
    await flush();
    expect(first.dialog.querySelector("h2")?.textContent).toBe("Import a script");
    first.coverage.resolve("none");
    await flush();
    expect(first.dialog.querySelector("h2")?.textContent).toBe("Import a script");
    first.dialog.close();
    screen.hide();
    document.body.replaceChildren();
    const second = await shown();
    more().click();
    button(menu(), "Delete…").click();
    screen.setEditable(false);
    second.coverage.resolve("none");
    await flush();
    expect(second.dialog.open).toBe(false);
  });

  it("Rename renames only to a new name", async () => {
    const { asked, dialog } = await shown();
    more().click();
    expect(document.activeElement?.textContent).toBe("Rename…");
    (document.activeElement as HTMLButtonElement).click();
    expect(dialog.querySelector("h2")?.textContent).toBe("Rename project");
    const name = dialog.querySelector("input") as HTMLInputElement;
    expect(name.value).toBe("Salt Line");
    name.value = " Salt Line ";
    (dialog.querySelector("form") as HTMLFormElement).requestSubmit();
    more().click();
    button(menu(), "Rename…").click();
    (dialog.querySelector("input") as HTMLInputElement).value = "Tide Line";
    (dialog.querySelector("form") as HTMLFormElement).requestSubmit();
    await flush();
    expect(asked).toEqual([["rename", project, "Tide Line"]]);
  });

  it("Delete asks, with Cancel focused, and deletes once confirmed", async () => {
    const { asked, dialog, coverage } = await shown();
    more().click();
    button(menu(), "Delete…").click();
    coverage.resolve("none");
    await flush();
    expect(dialog.open).toBe(true);
    expect(dialog.querySelector("h2")?.textContent).toBe("Delete “Salt Line”?");
    expect(dialog.querySelector("p")?.textContent).toMatch(
      /^Its draft will be deleted from this machine\. /,
    );
    expect(dialog.querySelector("input")).toBeNull();
    expect(document.activeElement?.textContent).toBe("Cancel");
    const confirm = dialog.querySelector("button[type=submit]") as HTMLButtonElement;
    expect(confirm.textContent).toBe("Delete project");
    expect(confirm.className).toBe("btn danger");
    (dialog.querySelector("form") as HTMLFormElement).requestSubmit();
    await flush();
    expect(asked.map(([what, row]) => [what, (row as Row).folder])).toEqual([
      ["remove", "Salt Line"],
    ]);
  });

  it("Import asks where the script goes, then reports what came in", async () => {
    const { asked, dialog } = await shown();
    button(document, "Import…").click();
    await flush();
    expect(dialog.open).toBe(true);
    expect(dialog.querySelector("h2")?.textContent).toBe("Import a script");
    expect(dialog.querySelector(".import-file")?.textContent).toBe("Harbour.fountainFountain file");
    const [create, draft] = [...dialog.querySelectorAll<HTMLInputElement>("input[type=radio]")];
    const target = dialog.querySelector("select") as HTMLSelectElement;
    expect(document.activeElement).toBe(create);
    expect(target.disabled).toBe(true);
    (draft as HTMLInputElement).checked = true;
    dialog.querySelector(".choices")?.dispatchEvent(new Event("change"));
    expect(target.disabled).toBe(false);
    expect(target.value).toBe("Salt Line");
    (dialog.querySelector("form") as HTMLFormElement).requestSubmit();
    await flush();
    await flush();
    expect(asked).toEqual([["importFile", source, "Salt Line"]]);
    expect(dialog.open).toBe(true);
    expect(dialog.querySelector("h2")?.textContent).toBe("Imported");
    expect(dialog.querySelector("p")?.textContent).toBe(
      "Harbour.fountain is now a new draft, “First Draft”, in “Salt Line”.",
    );
    expect(dialog.querySelector(".import-summary")?.textContent).toBe(
      "Script1 page, 1 scene, 1 characterTitle pageTitle, Author",
    );
    expect(dialog.querySelector(".import-omissions li")?.textContent).toBe(
      "Note: check the tide (on page 1)",
    );
    expect(document.activeElement?.textContent).toBe("Open it");
    (document.activeElement as HTMLButtonElement).click();
    expect(dialog.open).toBe(false);
    await flush();
    expect(asked.at(-1)).toEqual(["open", project, info.activeDraft]);
  });

  it("Import's report closes on Done", async () => {
    const { dialog } = await shown();
    button(document, "Import…").click();
    await flush();
    (dialog.querySelector("form") as HTMLFormElement).requestSubmit();
    await flush();
    await flush();
    expect(dialog.querySelector("p")?.textContent).toBe(
      "Harbour.fountain is now a new project, “Salt Line”.",
    );
    button(dialog, "Done").click();
    expect(dialog.open).toBe(false);
  });
});

describe("the script behind the screen", () => {
  inMountedEditors();

  it.each(HEADER_CHANGES)(
    "comes back where it was on screen, its caret clear, with $name, even when focusing it scrolls",
    async (change) => {
      const script = scriptBehind(change);
      const left = script.place();
      const screen = new ProjectsScreen({
        ...side,
        rememberPlace: () => script.editor.rememberPlace(),
      });
      await screen.show({ state: "saved" });
      script.headerBecomes(change.to);
      scrollTo(0, 0);
      screen.hide(() => scrollTo(0, 120));
      expect(script.place()).toEqual(movedDown(left, change.moved));
    },
  );

  it("has its place remembered, then is guarded, before the screen takes focus", async () => {
    const steps: string[] = [];
    const screen = new ProjectsScreen({
      ...side,
      rememberPlace: () => {
        steps.push("place remembered");
        return () => {};
      },
      guardScript: () => steps.push("script guarded"),
    });
    document.addEventListener("focusin", () => steps.push("focus taken"), { once: true });
    await screen.show({ state: "saved" });
    expect(steps).toEqual(["place remembered", "script guarded", "focus taken"]);
    screen.hide();
  });
});

describe("what the screen shows and asks", () => {
  let screen: ProjectsScreen;

  afterEach(() => {
    screen.hide();
    for (const dialog of document.querySelectorAll("dialog")) dialog.close();
    document.body.replaceChildren();
  });

  const marchFirst = new Date(2025, 2, 1, 12).getTime();
  const salt = listedProject("Salt Line", {
    edited: { "First Draft.tir": marchFirst },
    info: {
      name: "Salt Line",
      drafts: [
        { name: "First Draft", file: "First Draft.tir" },
        { name: "Rewrite", file: "Rewrite.tir" },
      ],
      activeDraft: "Rewrite.tir",
    },
  });
  const tide = listedProject("Tide Line");
  const tideAgain = listedProject("Tide Line 2", { info: newProject("Tide Line", FIRST_DRAFT) });
  const broken = { folder: "Broken Reel", error: "The project file is damaged.", version: "v" };
  const shelf: Library = {
    names: ["Broken Reel", "Salt Line", "Tide Line", "Tide Line 2"],
    projects: [salt, tide, tideAgain],
    unreadable: [broken],
  };
  const twoPages = writeDraft({
    titlePage: emptyTitlePage(),
    elements: [heading("INT. A - DAY"), { ...heading("INT. B - DAY"), pageBreakBefore: true }],
  });
  const onePage = writeDraft({ titlePage: emptyTitlePage(), elements: [heading("INT. C - DAY")] });

  async function showing({
    listing = async () => shelf,
    open = "Salt Line" as string | null,
    libraryPlace = async () => "~/Screenplays",
    backupOf = async (): Promise<Coverage> => "none",
    opened = Promise.resolve(true),
    picked = null as Promise<ScriptImport | null> | null,
    importing = Promise.resolve(),
  }: {
    listing?: () => Promise<Library>;
    open?: string | null;
    libraryPlace?: () => Promise<string>;
    backupOf?: () => Promise<Coverage>;
    opened?: Promise<boolean>;
    picked?: Promise<ScriptImport | null> | null;
    importing?: Promise<void>;
  } = {}) {
    const backs: string[] = [];
    let toPick: ScriptImport | null = null;
    const { asked, projects } = recordingProjects({
      opened,
      pickScript: () => picked ?? Promise.resolve(toPick),
      imported: async (script, folder) => {
        await importing;
        const into =
          folder === null ? salt : (script.targets.find((each) => each.folder === folder) ?? salt);
        return { project: into, file: into.info.activeDraft };
      },
    });
    screen = new ProjectsScreen({
      ...side,
      projects,
      pages: new PageCounter(async ({ folder }) => {
        if (folder === "Salt Line") return twoPages;
        if (folder === "Tide Line 2") return onePage;
        throw new Error("No drafts here");
      }),
      list: listing,
      libraryPlace,
      openFolder: () => open,
      backupOf,
      back: () => {
        backs.push("back");
      },
    });
    const showingDone = screen.show({ state: "saved" });
    return {
      asked,
      backs,
      showingDone,
      pick: (chosen: ScriptImport) => {
        toPick = chosen;
      },
      dialog: () => document.querySelector("#projects dialog") as HTMLDialogElement,
    };
  }

  const rowOf = (folder: string) =>
    document.querySelector(`.prow[data-folder="${folder}"]`) as HTMLElement;
  const foldersIn = (selector: string) =>
    [...document.querySelectorAll<HTMLElement>(selector)].map((row) => row.dataset.folder);
  const menuItems = () =>
    [...document.querySelectorAll('[role="menu"] button')].map((item) => item.textContent);

  it("lists each project with its active draft, pages, drafts and last edit, and a shared name with its folder", async () => {
    await (await showing()).showingDone;
    await settled();
    expect(document.querySelector(".projects-head .count")?.textContent).toBe("3 projects");
    expect([...document.querySelectorAll(".prow")].map((row) => row.textContent)).toEqual([
      "Open nowSalt LineRewrite · 2 pages2 drafts · Mar 1, 2025Resume writing→",
      "Tide LineFirst Draft1 draftFolder “Tide Line”",
      "Tide LineFirst Draft · 1 page1 draftFolder “Tide Line 2”",
      "Broken ReelTir can’t open it. The project file is damaged.",
    ]);
    const mores = [...document.querySelectorAll<HTMLElement>(".prow .more")];
    const names = [
      "More for Salt Line",
      "More for Tide Line, folder “Tide Line”",
      "More for Tide Line, folder “Tide Line 2”",
      "More for Broken Reel",
    ];
    expect(mores.map((more) => more.getAttribute("aria-label"))).toEqual(names);
    expect(mores.map((more) => more.title)).toEqual(names);
    expect(document.activeElement).toBe(rowOf("Salt Line").querySelector(".open"));
  });

  function filterBy(value: string) {
    const field = document.querySelector<HTMLInputElement>('input[aria-label="Filter projects"]');
    if (!field) throw new Error("Missing project filter");
    field.focus();
    field.value = value;
    field.dispatchEvent(new Event("input"));
    return field;
  }

  it("filters names, not folders or drafts, keeping duplicates, unreadable rows and More focus", async () => {
    const { showingDone, asked, backs } = await showing();
    await showingDone;
    const field = filterBy("LINE tide");
    const shown = () => foldersIn(".prow:not([hidden])");
    expect(shown()).toEqual(["Tide Line", "Tide Line 2", "Broken Reel"]);
    expect(document.querySelector(".books")?.className).toBe("books plain");
    expect(document.querySelector(".projects-head .count")?.textContent).toBe("2 of 3 projects");
    expect(document.activeElement).toBe(field);
    const more = rowOf("Tide Line 2").querySelector("button.more") as HTMLButtonElement;
    more.click();
    await settled();
    expect(document.activeElement?.textContent).toBe("Rename…");
    expect(rowOf("Tide Line 2").textContent).toContain("1 page");
    pressEscape();
    expect(document.activeElement).toBe(more);
    expect(field.value).toBe("LINE tide");
    pressEscape();
    expect(document.activeElement).toBe(more);
    expect(shown()).toEqual(["Salt Line", "Tide Line", "Tide Line 2", "Broken Reel"]);
    expect(rowOf("Tide Line 2").textContent).toContain("Folder “Tide Line 2”");
    expect(rowOf("Salt Line").textContent).toContain("2 pages");
    expect(field.value).toBe("");
    for (const query of ["Line 2", "Rewrite"]) {
      filterBy(query);
      expect(shown()).toEqual(["Broken Reel"]);
      expect(document.querySelector(".notice:not([hidden]) h2")?.textContent).toBe(
        "No matching projects",
      );
    }
    expect(asked).toEqual([]);
    expect(backs).toEqual([]);
  });

  it("finds an accented feature alone and clears to the ordered shelf without leaving the field", async () => {
    const cafe = listedProject("Pier", { info: newProject("Café STRAẞE", FIRST_DRAFT) });
    const listing = async () => ({ names: [], projects: [tide, cafe, salt], unreadable: [] });
    await (await showing({ listing, open: "Pier" })).showingDone;
    for (const query of ["CAFE", "cafe\u0301", "straße"]) {
      const field = filterBy(query);
      expect(foldersIn(".prow:not([hidden])")).toEqual(["Pier"]);
      expect(document.querySelector(".others:not([hidden])")).toBeNull();
      document
        .querySelector<HTMLButtonElement>('.projects-head [aria-label="Clear the filter"]')
        ?.click();
      expect(document.activeElement).toBe(field);
      expect(foldersIn(".prow:not([hidden])")).toEqual(["Pier", "Salt Line", "Tide Line"]);
    }
  });

  it("undoes clearing a filter against the latest listing, but never into a previous visit", async () => {
    let listing = shelf;
    await (await showing({ listing: async () => listing })).showingDone;
    const field = filterBy("tide");
    field.setSelectionRange(1, 3);
    pressEscape();
    listing = { ...shelf, projects: [salt, tide] };
    screen.relist();
    await settled();
    pressKey({ key: "z", ctrlKey: true });
    expect([field.value, field.selectionStart, field.selectionEnd]).toEqual(["tide", 1, 3]);
    expect(foldersIn(".prow:not([hidden])")).toEqual(["Tide Line", "Broken Reel"]);
    expect(document.querySelector(".projects-head .count")?.textContent).toBe("1 of 2 projects");
    pressKey({ key: "Z", ctrlKey: true, shiftKey: true });
    expect(field.value).toBe("");
    expect(document.querySelector(".projects-head .count")?.textContent).toBe("2 projects");
    screen.hide();
    await screen.show({ state: "saved" });
    field.focus();
    pressKey({ key: "z", ctrlKey: true });
    expect(field.value).toBe("");
  });

  it("matches curly and straight apostrophes either way", async () => {
    const curly = listedProject("Curly", { info: newProject("O’Neil", FIRST_DRAFT) });
    const straight = listedProject("Straight", { info: newProject("O'Neil", FIRST_DRAFT) });
    const listing = async () => ({ names: [], projects: [curly, tide, straight], unreadable: [] });
    await (await showing({ listing, open: null })).showingDone;
    for (const query of ["o'neil", "o’neil"]) {
      filterBy(query);
      expect(foldersIn(".prow:not([hidden])").sort()).toEqual(["Curly", "Straight"]);
    }
  });

  it("opens again unfiltered, its field empty and every project listed", async () => {
    await (await showing()).showingDone;
    filterBy("tide");
    screen.hide();
    await screen.show({ state: "saved" });
    const field = document.querySelector<HTMLInputElement>('input[aria-label="Filter projects"]');
    expect(field?.value).toBe("");
    expect(foldersIn(".prow:not([hidden])")).toEqual([
      "Salt Line",
      "Tide Line",
      "Tide Line 2",
      "Broken Reel",
    ]);
  });

  it("keeps the query across a relist, never focusing a renamed row it now hides", async () => {
    let listing = shelf;
    await (await showing({ listing: async () => listing })).showingDone;
    const field = filterBy("salt");
    rowOf("Salt Line").querySelector<HTMLElement>(".more")?.focus();
    const renamed = listedProject("Salt Line", { info: { ...salt.info, name: "Pier" } });
    listing = { ...shelf, projects: [renamed, tide] };
    screen.relist();
    await settled();
    expect(field.value).toBe("salt");
    expect(document.activeElement).toBe(field);
    expect(foldersIn(".prow:not([hidden])")).toEqual(["Broken Reel"]);
  });

  it("features the open project first, wherever the list has it, and at first focuses Resume writing", async () => {
    await (await showing({ open: "Tide Line 2" })).showingDone;
    expect(foldersIn(".featured")).toEqual(["Tide Line 2"]);
    expect(foldersIn(".others .prow")).toEqual(["Salt Line", "Tide Line", "Broken Reel"]);
    expect(document.activeElement).toBe(rowOf("Tide Line 2").querySelector(".open"));
    expect(document.activeElement?.textContent).toMatch(/^Resume writing/);
  });

  it("without an open project lists every project alike, with nothing to resume", async () => {
    await (await showing({ open: null })).showingDone;
    expect(foldersIn(".featured")).toEqual([]);
    expect(foldersIn(".others .prow")).toEqual([
      "Salt Line",
      "Tide Line",
      "Tide Line 2",
      "Broken Reel",
    ]);
    expect(document.querySelector(".others h2")).toBeNull();
    expect(document.querySelector("#projects")?.textContent).not.toContain("Resume writing");
    expect(document.activeElement).toBe(rowOf("Salt Line").querySelector(".open"));
  });

  it("features a single open project alone, counted as one", async () => {
    await (await showing({ listing: async () => library })).showingDone;
    expect(document.querySelector(".projects-head .count")?.textContent).toBe("1 project");
    expect(foldersIn(".featured")).toEqual(["Salt Line"]);
    expect(document.querySelector(".others")).toBeNull();
  });

  it.each([
    ["beside the open project up to three others", 3, "Salt Line", "books"],
    ["below it when there are more", 4, "Salt Line", "books below"],
    ["in columns alone when none is open", 4, null, "books plain"],
  ])("lays out %s", async (_, others, open, layout) => {
    const projects = [
      salt,
      ...["A", "B", "C", "D"].slice(0, others).map((it) => listedProject(it)),
    ];
    const names = projects.map(({ folder }) => folder);
    await (await showing({ open, listing: async () => ({ names, projects, unreadable: [] }) }))
      .showingDone;
    expect(document.querySelector(".books")?.className).toBe(layout);
  });

  it("describes what opens a project with its details, so two of the same name differ", async () => {
    await (await showing()).showingDone;
    await settled();
    const described = (folder: string) =>
      rowOf(folder)
        .querySelector(".open")
        ?.getAttribute("aria-describedby")
        ?.split(" ")
        .map((id) => document.getElementById(id)?.textContent);
    expect(described("Salt Line")).toEqual([
      "Salt Line",
      "Rewrite · 2 pages2 drafts · Mar 1, 2025",
    ]);
    expect(described("Tide Line")).toEqual(["First Draft1 draftFolder “Tide Line”"]);
    expect(described("Tide Line 2")).toEqual(["First Draft · 1 page1 draftFolder “Tide Line 2”"]);
  });

  it.each([
    ["a project's row", "Tide Line", ".open", ".open"],
    ["a row's More button", "Tide Line", ".more", ".more"],
    ["the More button of an entry Tir cannot read", "Broken Reel", ".more", ".more"],
  ])("keeps focus in the same entry when listed again from %s", async (_, folder, from, to) => {
    await (await showing()).showingDone;
    const before = rowOf(folder);
    (before.querySelector(from) as HTMLButtonElement).focus();
    screen.relist();
    await settled();
    expect(rowOf(folder)).not.toBe(before);
    expect(document.activeElement).toBe(rowOf(folder).querySelector(to));
  });

  it("focuses the More button of a project Tir can no longer read, and the first project once it is gone", async () => {
    const unreadable = [{ folder: "Tide Line", error: "It is damaged.", version: "damaged" }];
    const listings = [shelf, { ...shelf, projects: [salt], unreadable }, library];
    await (await showing({ listing: async () => listings.shift() as Library })).showingDone;
    (rowOf("Tide Line").querySelector(".open") as HTMLButtonElement).focus();
    screen.relist();
    await settled();
    expect(document.activeElement).toBe(rowOf("Tide Line").querySelector(".more"));
    screen.relist();
    await settled();
    expect(document.activeElement).toBe(rowOf("Salt Line").querySelector(".open"));
  });

  const identified = withProjectIdentities(newProject("Anchor", FIRST_DRAFT), "Anchor");
  const renamedTo = (folder: string, was: Project): Project => ({
    ...was,
    folder,
    info: { ...withProjectIdentities(was.info, was.folder), name: folder },
  });
  const anchor = listedProject("Anchor", { info: identified });
  const anchorCopy = listedProject("Anchor copy", { info: identified });

  it.each([
    ["a project with an identity", anchor, []],
    ["an older project without one", tide, []],
    ["a project whose folder the writer copied", anchor, [anchorCopy]],
  ])("keeps focus on %s when a rename moves its folder", async (_, was, copies) => {
    const listings = [was, renamedTo("Zephyr", was)].map(
      (each): Library => ({ names: [], projects: [salt, ...copies, each], unreadable: [] }),
    );
    const { dialog } = await showing({ listing: async () => listings.shift() as Library });
    await settled();
    (rowOf(was.folder).querySelector(".more") as HTMLButtonElement).click();
    button(document.querySelector('[role="menu"]') as HTMLElement, "Rename…").click();
    (dialog().querySelector("input") as HTMLInputElement).value = "Zephyr";
    (dialog().querySelector("form") as HTMLFormElement).requestSubmit();
    await settled();
    expect(rowOf(was.folder)).toBeNull();
    expect(document.activeElement).toBe(rowOf("Zephyr").querySelector(".more"));
  });

  it("tells a project from its copied folder when listed again, and focuses the first project once it is gone", async () => {
    const both = { names: [], projects: [salt, anchor, anchorCopy], unreadable: [] };
    const listings = [both, both, { ...both, projects: [salt, anchor] }];
    await (await showing({ listing: async () => listings.shift() as Library })).showingDone;
    (rowOf("Anchor copy").querySelector(".more") as HTMLButtonElement).focus();
    screen.relist();
    await settled();
    expect(document.activeElement).toBe(rowOf("Anchor copy").querySelector(".more"));
    screen.relist();
    await settled();
    expect(document.activeElement).toBe(rowOf("Salt Line").querySelector(".open"));
  });

  it.each([
    ["Tir's theme switch", () => side.themeSwitch],
    ["an action beside the heading", () => button(document, "Import…")],
  ])("leaves focus on %s when listed again", async (_, control) => {
    await (await showing()).showingDone;
    const before = rowOf("Salt Line");
    control().focus();
    screen.relist();
    await settled();
    expect(rowOf("Salt Line")).not.toBe(before);
    expect(document.activeElement).toBe(control());
  });

  it("closes a row's menu when listed again, with focus on its More button", async () => {
    await (await showing()).showingDone;
    (rowOf("Tide Line").querySelector(".more") as HTMLButtonElement).click();
    expect(document.activeElement?.textContent).toBe("Rename…");
    screen.relist();
    await settled();
    expect((document.querySelector('[role="menu"]') as HTMLElement).hidden).toBe(true);
    expect(document.activeElement).toBe(rowOf("Tide Line").querySelector(".more"));
  });

  it("puts Tir's theme switch after the status in its bar", async () => {
    await (await showing()).showingDone;
    const controls = [...document.querySelectorAll("#projects > header button")];
    expect(controls[0]?.className).toContain("status");
    expect(controls[1]).toBe(side.themeSwitch);
    expect(controls).toHaveLength(2);
  });

  it("a folder Tir cannot read opens nothing, and its menu only deletes", async () => {
    const { asked } = await showing();
    await settled();
    const broken = rowOf("Broken Reel");
    expect(broken.querySelector(".open")).toBeNull();
    expect(broken.querySelector(".problem")?.textContent).toBe(
      "Tir can’t open it. The project file is damaged.",
    );
    broken.click();
    (rowOf("Broken Reel").querySelector(".more") as HTMLButtonElement).click();
    expect(menuItems()).toEqual(["Delete…"]);
    (rowOf("Salt Line").querySelector(".more") as HTMLButtonElement).click();
    (rowOf("Salt Line").querySelector(".more") as HTMLButtonElement).click();
    expect(menuItems()).toEqual(["Rename…", "Change cover…", "Delete…"]);
    expect(asked).toEqual([]);
  });

  it("goes back to the open project from Resume writing and opens another from its row", async () => {
    const { asked, backs } = await showing();
    await settled();
    (rowOf("Salt Line").querySelector(".open") as HTMLButtonElement).click();
    expect(backs).toEqual(["back"]);
    (rowOf("Tide Line 2").querySelector(".open") as HTMLButtonElement).click();
    await settled();
    expect(asked).toEqual([["open", tideAgain]]);
  });

  it("does not go back from Resume writing while another project is opening", async () => {
    const opening = Promise.withResolvers<boolean>();
    const { backs } = await showing({ opened: opening.promise });
    await settled();
    (rowOf("Tide Line").querySelector(".open") as HTMLButtonElement).click();
    (rowOf("Salt Line").querySelector(".open") as HTMLButtonElement).click();
    expect(backs).toEqual([]);
    opening.resolve(true);
    await settled();
  });

  const emptyLibrary: Library = { names: [], projects: [], unreadable: [] };
  const noticeLines = () =>
    [...document.querySelectorAll(".notice > *")].map((line) => line.textContent);
  const projectsActions = () =>
    [...document.querySelectorAll("#projects .acts button")].map((action) => action.textContent);

  it("with no project, says so and where the library lives, under the same two actions", async () => {
    await (await showing({ listing: async () => emptyLibrary })).showingDone;
    expect(document.querySelector(".projects-head .count")?.textContent).toBe("");
    expect(noticeLines()).toEqual([
      "No projects yet",
      "Start a new script, or bring one in from a Fountain or Final Draft file.",
      "Your library lives in ~/Screenplays.",
    ]);
    expect(projectsActions()).toEqual(["Import…", "New project"]);
    expect(document.activeElement?.textContent).toBe("New project");
  });

  it.each([
    ["does not know", async () => ""],
    ["cannot say", () => Promise.reject(new Error("No home folder"))],
  ])("with no project, leaves out where the library lives when Tir %s", async (_, libraryPlace) => {
    await (await showing({ listing: async () => emptyLibrary, libraryPlace })).showingDone;
    expect(noticeLines()).toEqual([
      "No projects yet",
      "Start a new script, or bring one in from a Fountain or Final Draft file.",
    ]);
  });

  it("says why the library could not be read, with a warning icon, and never that it is empty", async () => {
    const listing = async (): Promise<Library> => {
      throw new Error("Permission denied (os error 13)");
    };
    await (await showing({ listing })).showingDone;
    expect(document.querySelector(".projects-head .count")?.textContent).toBe("");
    expect(noticeLines()).toEqual([
      "Tir could not read the library",
      "Permission denied (os error 13)",
    ]);
    expect(document.querySelector(".notice.failed h2 svg")).not.toBeNull();
    expect(projectsActions()).toEqual(["Import…", "New project"]);
    expect(document.activeElement?.textContent).toBe("New project");
  });

  it("with only entries it cannot read, lists them and counts no projects", async () => {
    const listing = async (): Promise<Library> => ({
      names: ["Broken Reel"],
      projects: [],
      unreadable: [broken],
    });
    await (await showing({ listing, open: null })).showingDone;
    expect(foldersIn(".others .prow")).toEqual(["Broken Reel"]);
    expect(document.querySelector(".projects-head .count")?.textContent).toBe("");
    expect(document.querySelector(".notice")).toBeNull();
  });

  it("shows no row of its last showing, and holds focus off the script, until the library is listed again", async () => {
    const again = Promise.withResolvers<Library>();
    const listings = [Promise.resolve(shelf), again.promise];
    await (await showing({ listing: () => listings.shift() as Promise<Library> })).showingDone;
    screen.hide();
    const showingAgain = screen.show({ state: "saved" });
    expect(document.querySelectorAll(".prow")).toHaveLength(0);
    expect(document.querySelector(".projects-head .count")?.textContent).toBe("");
    expect(document.activeElement?.id).toBe("projects");
    again.resolve(shelf);
    await showingAgain;
    expect(document.querySelectorAll(".prow")).toHaveLength(4);
  });

  it("forgets a listing that a later one overtook", async () => {
    const first = Promise.withResolvers<Library>();
    const listings = [first.promise, Promise.resolve(library)];
    const { showingDone } = await showing({ listing: () => listings.shift() as Promise<Library> });
    screen.relist();
    await settled();
    first.resolve(shelf);
    await showingDone;
    expect(
      [...document.querySelectorAll<HTMLElement>(".prow")].map((row) => row.dataset.folder),
    ).toEqual(["Salt Line"]);
  });

  it("clears the count when listing again fails", async () => {
    let failing = false;
    const listing = async (): Promise<Library> => {
      if (failing) throw new Error("Permission denied (os error 13)");
      return shelf;
    };
    await (await showing({ listing })).showingDone;
    filterBy("no match");
    failing = true;
    screen.relist();
    await settled();
    expect(document.querySelector(".projects-head .count")?.textContent).toBe("");
    expect(noticeLines()).toEqual([
      "Tir could not read the library",
      "Permission denied (os error 13)",
    ]);
    expect(document.activeElement?.textContent).toBe("New project");
  });

  it("lists the library again once an action is done, and takes no other until then", async () => {
    let listings = 0;
    const opening = Promise.withResolvers<boolean>();
    const { asked } = await showing({
      listing: async () => {
        listings++;
        return shelf;
      },
      opened: opening.promise,
    });
    await settled();
    (rowOf("Tide Line").querySelector(".open") as HTMLButtonElement).click();
    (rowOf("Tide Line 2").querySelector(".open") as HTMLButtonElement).click();
    button(document, "New project").click();
    await settled();
    expect(asked).toEqual([["open", tide]]);
    expect((document.querySelector("#projects dialog") as HTMLDialogElement).open).toBe(false);
    const before = listings;
    opening.resolve(true);
    await settled();
    expect(listings).toBe(before + 1);
  });

  it("lists the library again, once the file chooser is cancelled, when it changed meanwhile", async () => {
    let listings = 0;
    const picking = Promise.withResolvers<ScriptImport | null>();
    await showing({
      listing: async () => {
        listings++;
        return shelf;
      },
      picked: picking.promise,
    });
    await settled();
    button(document, "Import…").click();
    screen.relist();
    await settled();
    const before = listings;
    picking.resolve(null);
    await settled();
    expect(listings).toBe(before + 1);
  });

  it("leaves the window's keys to the writing window once it hides", async () => {
    await (await showing()).showingDone;
    screen.hide();
    expect(pressKey({ key: "=", ctrlKey: true }).defaultPrevented).toBe(false);
  });

  it("takes no action while Tir closes, and has focus again once Tir stays open", async () => {
    await (await showing()).showingDone;
    screen.setEditable(false);
    expect(document.getElementById("projects")?.inert).toBe(true);
    screen.setEditable(true);
    expect(document.getElementById("projects")?.inert).toBe(false);
    expect(document.activeElement?.id).toBe("projects");
  });

  it("New project names its first draft First Draft when its name is left blank", async () => {
    const { asked, dialog } = await showing();
    await settled();
    button(document, "New project").click();
    const [title, draft] = [...dialog().querySelectorAll("input")];
    (title as HTMLInputElement).value = " Harbour ";
    (draft as HTMLInputElement).value = "  ";
    (dialog().querySelector("form") as HTMLFormElement).requestSubmit();
    await settled();
    expect(asked).toEqual([["create", "Harbour", FIRST_DRAFT]]);
  });

  it.each([
    ["Salt Line", "Salt Line", "Its 2 drafts will be deleted from this machine. "],
    [
      "Tide Line 2",
      "Tide Line",
      "This is the “Tide Line” in the folder “Tide Line 2”. Its draft will be deleted from this machine. ",
    ],
    ["Broken Reel", "Broken Reel", "Everything in its folder will be deleted from this machine. "],
  ])("Delete for %s says what goes", async (folder, name, said) => {
    const { asked, dialog } = await showing();
    await settled();
    (rowOf(folder).querySelector(".more") as HTMLButtonElement).click();
    button(document.querySelector('[role="menu"]') as HTMLElement, "Delete…").click();
    await settled();
    expect(dialog().querySelector("p")?.textContent).toBe(`${said}${deletionNote("none")}`);
    (dialog().querySelector("form") as HTMLFormElement).requestSubmit();
    await settled();
    expect(asked.map(([what, row, called]) => [what, (row as Row).folder, called])).toEqual([
      ["remove", folder, name],
    ]);
  });

  it.each([
    ["left", () => screen.hide()],
    ["listed again", () => screen.relist()],
  ])("Delete asks nothing once the screen has %s meanwhile", async (_, meanwhile) => {
    const coverage = Promise.withResolvers<Coverage>();
    const { dialog } = await showing({ backupOf: () => coverage.promise });
    await settled();
    (rowOf("Salt Line").querySelector(".more") as HTMLButtonElement).click();
    button(document.querySelector('[role="menu"]') as HTMLElement, "Delete…").click();
    meanwhile();
    await settled();
    coverage.resolve("none");
    await settled();
    expect(dialog().open).toBe(false);
  });

  const chooseFromMenu = (folder: string, item: string) => {
    (rowOf(folder).querySelector(".more") as HTMLButtonElement).click();
    button(document.querySelector('[role="menu"]') as HTMLElement, item).click();
  };
  const coverChoices = () => [
    ...document.querySelectorAll<HTMLInputElement>('#projects dialog input[type="radio"]'),
  ];
  const nameOf = (radio: HTMLInputElement) =>
    [...(radio.labels?.[0]?.querySelectorAll("b, small") ?? [])]
      .map((part) => part.textContent)
      .filter(Boolean)
      .join(" ");
  const pickCover = (name: string) => {
    const radio = coverChoices().find((each) => nameOf(each).startsWith(name));
    if (!radio) throw new Error(`No cover is named ${name}.`);
    radio.click();
  };
  const previewed = () =>
    /\/covers\/featured\/(\w+)\.webp/.exec(
      document.querySelector<HTMLElement>("#projects dialog .cover-picker > .cover")?.style
        .backgroundImage ?? "",
    )?.[1];

  it.each([
    ["the open project", "Salt Line", salt, "Road"],
    ["a listed project", "Tide Line", tide, "Cinema"],
  ])(
    "Change cover names every cover for %s, marks and focuses its current one, and previews a choice",
    async (_, folder, project, current) => {
      const { asked, dialog, showingDone } = await showing();
      await showingDone;
      chooseFromMenu(folder, "Change cover…");
      expect(dialog().querySelector("h2")?.textContent).toBe("Change cover");
      const described = dialog().getAttribute("aria-describedby") ?? "";
      expect(document.getElementById(described)?.textContent).toContain(`“${folder}”`);
      const names = [
        "Road",
        "Lighthouse",
        "Cinema",
        "Desert",
        "Bridge",
        "Mountain",
        "Fairground",
        "Forest",
      ];
      expect(coverChoices().map(nameOf)).toEqual(
        names.map((name) => (name === current ? `${name} Current` : name)),
      );
      expect(coverChoices().filter((radio) => radio.checked)).toEqual([document.activeElement]);
      expect(nameOf(document.activeElement as HTMLInputElement)).toBe(`${current} Current`);
      expect(previewed()).toBe(current.toLowerCase());
      const confirm = button(dialog(), "Change cover");
      expect(confirm.disabled).toBe(true);

      pickCover("Forest");
      expect(previewed()).toBe("forest");
      expect(confirm.disabled).toBe(false);
      pickCover(current);
      expect(previewed()).toBe(current.toLowerCase());
      expect(confirm.disabled).toBe(true);

      pickCover("Mountain");
      (dialog().querySelector("form") as HTMLFormElement).requestSubmit();
      expect(dialog().open).toBe(false);
      await settled();
      expect(asked).toEqual([["changeCover", project, "mountain"]]);
      expect(document.activeElement).toBe(rowOf(folder).querySelector(".more"));
    },
  );

  it("Change cover changes nothing on Cancel or Esc, with focus back on More and the filter kept", async () => {
    const { asked, dialog, showingDone, backs } = await showing();
    await showingDone;
    const field = filterBy("tide");
    for (const leave of [() => button(dialog(), "Cancel").click(), () => pressEscape()]) {
      chooseFromMenu("Tide Line", "Change cover…");
      pickCover("Forest");
      leave();
      expect(dialog().open).toBe(false);
      expect(document.activeElement).toBe(rowOf("Tide Line").querySelector(".more"));
    }
    await settled();
    expect(field.value).toBe("tide");
    expect(asked).toEqual([]);
    expect(backs).toEqual([]);
  });

  it("Change cover starts from the cover an unbundled choice shows", async () => {
    const info = { ...withProjectIdentities(tide.info, "Tide Line"), cover: "harbour" };
    const unbundled = listedProject("Tide Line", { info });
    const { showingDone } = await showing({
      listing: async () => ({ ...shelf, projects: [salt, unbundled] }),
    });
    await showingDone;
    chooseFromMenu("Tide Line", "Change cover…");
    expect(nameOf(document.activeElement as HTMLInputElement)).toBe("Cinema Current");
  });

  it("Delete asks nothing once the writer has looked at covers meanwhile", async () => {
    const coverage = Promise.withResolvers<Coverage>();
    const { dialog } = await showing({ backupOf: () => coverage.promise });
    await settled();
    chooseFromMenu("Salt Line", "Delete…");
    chooseFromMenu("Tide Line", "Change cover…");
    button(dialog(), "Cancel").click();
    coverage.resolve("none");
    await settled();
    expect(dialog().open).toBe(false);
  });

  it("Delete asks nothing once the writer has opened and closed another question meanwhile", async () => {
    const coverage = Promise.withResolvers<Coverage>();
    const { dialog } = await showing({ backupOf: () => coverage.promise });
    await settled();
    (rowOf("Salt Line").querySelector(".more") as HTMLButtonElement).click();
    button(document.querySelector('[role="menu"]') as HTMLElement, "Delete…").click();
    button(document, "New project").click();
    button(dialog(), "Cancel").click();
    coverage.resolve("none");
    await settled();
    expect(dialog().open).toBe(false);
  });

  it("Delete asks only the last time it was chosen", async () => {
    const coverages = [Promise.withResolvers<Coverage>(), Promise.withResolvers<Coverage>()];
    const pending = [...coverages];
    const { dialog } = await showing({
      backupOf: () => (pending.shift() as PromiseWithResolvers<Coverage>).promise,
    });
    await settled();
    for (const folder of ["Salt Line", "Tide Line"]) {
      (rowOf(folder).querySelector(".more") as HTMLButtonElement).click();
      button(document.querySelector('[role="menu"]') as HTMLElement, "Delete…").click();
    }
    coverages[0]?.resolve("none");
    await settled();
    expect(dialog().open).toBe(false);
    coverages[1]?.resolve("none");
    await settled();
    expect(dialog().querySelector("h2")?.textContent).toBe("Delete “Tide Line”?");
  });

  const fdx: ScriptImport = {
    script: {
      elements: [
        heading("INT. HARBOUR - NIGHT"),
        cue("MARA"),
        dialogue("Go."),
        { ...heading("EXT. PIER - DAY"), pageBreakBefore: true },
        cue("TEO"),
        dialogue("Why?"),
      ],
      titlePage: {
        ...emptyTitlePage(),
        title: "Harbour",
        credit: "by",
        authors: "Someone",
        source: "A story",
        contact: "someone@example.com",
        draftDate: "1 March 2025",
      },
    },
    leftOut: [],
    format: "fdx",
    fileName: "Harbour.fdx",
    projectName: "Harbour",
    draftName: "Harbour",
    targets: [],
  };

  it("Import asks nothing once the screen has gone while the file chooser was open", async () => {
    const picking = Promise.withResolvers<ScriptImport | null>();
    const { dialog } = await showing({ picked: picking.promise });
    await settled();
    button(document, "Import…").click();
    screen.hide();
    picking.resolve(fdx);
    await settled();
    expect(dialog().open).toBe(false);
  });

  it("Import reports nothing once the screen has gone while the script came in", async () => {
    const importing = Promise.withResolvers<void>();
    const { asked, dialog, pick } = await showing({ importing: importing.promise });
    pick(fdx);
    await settled();
    button(document, "Import…").click();
    await settled();
    (dialog().querySelector("form") as HTMLFormElement).requestSubmit();
    await settled();
    expect(asked).toEqual([["importFile", fdx, null]]);
    screen.hide();
    importing.resolve();
    await settled();
    expect(dialog().open).toBe(false);
  });

  it("Import of a Final Draft file with no project to add to offers a new project alone, and reports every title page field", async () => {
    const { asked, dialog, pick } = await showing();
    pick(fdx);
    await settled();
    button(document, "Import…").click();
    await settled();
    expect(dialog().querySelector(".import-file")?.textContent).toBe("Harbour.fdxFinal Draft file");
    expect(dialog().querySelector(".choices")?.textContent).toBe("As a new project“Harbour”");
    expect(dialog().querySelector("select")).toBeNull();
    (dialog().querySelector("form") as HTMLFormElement).requestSubmit();
    await settled();
    expect(asked).toEqual([["importFile", fdx, null]]);
    expect(dialog().querySelector("p")?.textContent).toBe(
      "Harbour.fdx is now a new project, “Salt Line”.",
    );
    expect(dialog().querySelector(".import-summary")?.textContent).toBe(
      "Script2 pages, 2 scenes, 2 charactersTitle pageTitle, Credit, Author, Source, Contact, Draft date",
    );
    expect([...dialog().querySelectorAll("p")].at(-1)?.textContent).toBe("Nothing was left out.");
  });

  it("Import names a project another shares by its folder, and adds to the open project unless told otherwise", async () => {
    const { asked, dialog, pick } = await showing({ open: "Tide Line 2" });
    pick({ ...fdx, targets: [tide, tideAgain, salt] });
    await settled();
    button(document, "Import…").click();
    await settled();
    expect(dialog().querySelector(".choices")?.textContent).toBe(
      "As a new project“Harbour”As a new draft of a projectDraft name: “Harbour”Tide Line (folder “Tide Line”)Tide Line (folder “Tide Line 2”)Salt Line",
    );
    const target = dialog().querySelector("select") as HTMLSelectElement;
    expect(target.value).toBe("Tide Line 2");
    const [, draft] = [...dialog().querySelectorAll<HTMLInputElement>("input[type=radio]")];
    (draft as HTMLInputElement).checked = true;
    (dialog().querySelector("form") as HTMLFormElement).requestSubmit();
    await settled();
    expect(asked).toEqual([
      ["importFile", { ...fdx, targets: [tide, tideAgain, salt] }, "Tide Line 2"],
    ]);
    expect(dialog().querySelector("p")?.textContent).toBe(
      "Harbour.fdx is now a new draft, “First Draft”, in “Tide Line”.",
    );
  });

  it("Import's report names what it left out, where it was, and says None for an empty title page", async () => {
    const { dialog, pick } = await showing();
    const kinds = [
      "note",
      "boneyard",
      "section",
      "synopsis",
      "sceneNumber",
      "titlePageField",
      "scriptNote",
      "revision",
      "elementType",
      "layout",
      "formatting",
    ] as const;
    pick({
      ...fdx,
      script: { ...fdx.script, titlePage: { ...emptyTitlePage(), title: "  " } },
      leftOut: kinds.map((kind, i) =>
        kind === "layout"
          ? { kind, text: "", at: null }
          : { kind, text: `${kind} text`, at: i % 2 === 0 ? 0 : null },
      ),
    });
    await settled();
    button(document, "Import…").click();
    await settled();
    (dialog().querySelector("form") as HTMLFormElement).requestSubmit();
    await settled();
    expect(dialog().querySelector(".import-summary")?.textContent).toBe(
      "Script2 pages, 2 scenes, 2 charactersTitle pageNone",
    );
    expect(dialog().querySelector(".import-omission-heading")?.textContent).toBe(
      "Left out, because Tir doesn't keep them:",
    );
    expect(
      [...dialog().querySelectorAll(".import-omissions li")].map((li) => li.textContent),
    ).toEqual([
      "Note: note text (on page 1)",
      "Boneyard: boneyard text",
      "Section: section text (on page 1)",
      "Synopsis: synopsis text",
      "Scene number: sceneNumber text (on page 1)",
      "Title page field: titlePageField text",
      "Script note: scriptNote text (on page 1)",
      "Revision marks (text kept): revision text",
      "Element type (text kept as Action): elementType text (on page 1)",
      "Layout",
      "Formatting: formatting text (on page 1)",
    ]);
  });
});
