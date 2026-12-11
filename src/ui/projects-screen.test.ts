// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { action, cue, dialogue, heading } from "../core/fixtures/scripts.ts";
import { emptyTitlePage } from "../core/model.ts";
import { newProject, writeProject } from "../core/project-file.ts";
import { NOT_CONNECTED } from "./backup.ts";
import { BackupPanel } from "./backup-panel.ts";
import { focusDialogsAsWebKitDoes } from "./fixtures/dialogs.ts";
import { SHIFT_TAB_AS_WEBKITGTK_REPORTS_IT, TAB } from "./fixtures/keys.ts";
import type { Library } from "./library.ts";
import { FIRST_DRAFT } from "./opening.ts";
import { PageCounter, type Projects, type Row, type ScriptImport } from "./projects.ts";
import { ProjectsScreen, type ScreenSide } from "./projects-screen.ts";

focusDialogsAsWebKitDoes();

const info = newProject("Salt Line", FIRST_DRAFT);
const library: Library = {
  names: ["Salt Line"],
  projects: [
    {
      folder: "Salt Line",
      info,
      text: writeProject(info),
      files: [info.activeDraft],
      edited: {},
      version: "Salt Line as listed",
    },
  ],
  unreadable: [],
};

const side: ScreenSide = {
  projects: {} as Projects,
  pages: new PageCounter(async () => {
    throw new Error("No drafts here");
  }),
  list: async () => library,
  place: async () => "~/Screenplays",
  settle: async () => {},
  openFolder: () => null,
  visibilityChanged: () => {},
  back: () => false,
  backupOf: async () => "none",
  backupPanel: { toggle: () => {}, close: () => {} },
};

function press(
  init: KeyboardEventInit,
  target: Element = document.activeElement ?? document.body,
): KeyboardEvent {
  const event = new KeyboardEvent("keydown", { ...init, bubbles: true, cancelable: true });
  target.dispatchEvent(event);
  return event;
}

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
    press({ key: "Escape" });
    expect(focus).toHaveBeenCalledWith();
  });

  it.each([
    ["ArrowDown", "Rename…"],
    ["ArrowUp", "Delete…"],
  ])("%s with no item focused moves to %s", async (key, item) => {
    await openMenu();
    screen.focus();
    press({ key });
    expect(document.activeElement?.textContent).toBe(item);
  });

  it("Tab from its last item closes it and leaves focus to move on from its More button", async () => {
    const { more, menu } = await openMenu();
    press({ key: "ArrowUp" });
    expect(document.activeElement?.textContent).toBe("Delete…");
    const tab = press(TAB);
    expect(menu.hidden).toBe(true);
    expect(more.getAttribute("aria-expanded")).toBe("false");
    expect(document.activeElement).toBe(more);
    expect(tab.defaultPrevented).toBe(false);
  });

  it("Shift+Tab as WebKitGTK reports it, from its first item, closes it with focus on its More button", async () => {
    const { more, menu } = await openMenu();
    expect(document.activeElement?.textContent).toBe("Rename…");
    const shiftTab = press(SHIFT_TAB_AS_WEBKITGTK_REPORTS_IT);
    expect(menu.hidden).toBe(true);
    expect(more.getAttribute("aria-expanded")).toBe("false");
    expect(document.activeElement).toBe(more);
    expect(shiftTab.defaultPrevented).toBe(true);
  });

  it("leaves Shift+Tab alone while no menu is open", async () => {
    screen = new ProjectsScreen(side);
    await screen.show({ state: "saved" });
    document.querySelector<HTMLButtonElement>(".prow .more")?.focus();
    expect(press(SHIFT_TAB_AS_WEBKITGTK_REPORTS_IT).defaultPrevented).toBe(false);
  });
});

const project = library.projects[0] as Library["projects"][number];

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

describe("the screen's Esc and dialogs", () => {
  let screen: ProjectsScreen;

  afterEach(() => {
    screen.hide();
    for (const dialog of document.querySelectorAll("dialog")) dialog.close();
    document.body.replaceChildren();
  });

  async function shown() {
    const asked: unknown[][] = [];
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
      backUpNow: async () => null,
      connect: async () => ({ result: "holds" }),
      openBackup: async () => false,
      library: async () => ({ projects: 0, drafts: 0 }),
      toast: () => {},
      focusScript: () => {},
    });
    const projects = {
      open: (...args: unknown[]) => {
        asked.push(["open", ...args]);
        return opening.promise;
      },
      create: async (...args: unknown[]) => asked.push(["create", ...args]),
      rename: async (...args: unknown[]) => asked.push(["rename", ...args]),
      remove: async (...args: unknown[]) => asked.push(["remove", ...args]),
      pickScript: async () => source,
      importFile: async (...args: unknown[]) => {
        asked.push(["importFile", ...args]);
        return { project, file: info.activeDraft };
      },
    } as unknown as Projects;
    screen = new ProjectsScreen({
      ...side,
      projects,
      list: async () => {
        listings.push("listed");
        return library;
      },
      back: () => {
        backs.push("back");
        return true;
      },
      backupOf: () => coverage.promise,
      backupPanel,
    });
    await screen.show({ state: "saved" });
    const escapesPassedOn: KeyboardEvent[] = [];
    document.addEventListener(
      "keydown",
      (event) => {
        if (event.key === "Escape") escapesPassedOn.push(event);
      },
      true,
    );
    const dialog = document.querySelector("#projects dialog") as HTMLDialogElement;
    return { asked, backs, escapesPassedOn, dialog, listings, opening, coverage, backupPanel };
  }

  const flush = () => new Promise((resolve) => setTimeout(resolve, 0));
  const button = (within: ParentNode, label: string) =>
    [...within.querySelectorAll("button")].find((dom) =>
      dom.textContent?.startsWith(label),
    ) as HTMLButtonElement;
  const more = () => document.querySelector(".prow .more") as HTMLButtonElement;
  const menu = () => document.querySelector('[role="menu"]') as HTMLElement;

  it("Esc closes a row's menu with focus on its More button, then goes back to the script", async () => {
    const { backs, escapesPassedOn } = await shown();
    more().click();
    expect(menu().hidden).toBe(false);
    expect(more().getAttribute("aria-expanded")).toBe("true");
    const first = press({ key: "Escape" });
    expect(menu().hidden).toBe(true);
    expect(more().getAttribute("aria-expanded")).toBe("false");
    expect(document.activeElement).toBe(more());
    expect(first.defaultPrevented).toBe(true);
    expect(backs).toEqual([]);
    const second = press({ key: "Escape" });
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
      expect(press(init).defaultPrevented).toBe(true);
    }
    expect(backs).toEqual([]);
  });

  it("Up and Down are the list's own while no menu is open", async () => {
    await shown();
    expect(press({ key: "ArrowDown" }).defaultPrevented).toBe(false);
  });

  it("Esc over the backup panel closes the panel, and the screen stays", async () => {
    const { backs } = await shown();
    (document.querySelector("#projects .bar-right button") as HTMLButtonElement).click();
    const panel = document.querySelector("#backup") as HTMLElement;
    expect(panel.hidden).toBe(false);
    press({ key: "Escape" }, panel.querySelector("button") ?? undefined);
    expect(panel.hidden).toBe(true);
    expect(backs).toEqual([]);
    expect(screen.shown).toBe(true);
  });

  it("while an action is under way, Esc does not go back and no row's menu opens", async () => {
    const { backs, opening } = await shown();
    (document.querySelector(".prow .open") as HTMLButtonElement).click();
    expect(document.getElementById("projects")?.getAttribute("aria-busy")).toBe("true");
    expect(press({ key: "Escape" }).defaultPrevented).toBe(true);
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

  it("Esc in a dialog is the dialog's: the screen stays, and the window's keys never see it", async () => {
    const { backs, escapesPassedOn, dialog } = await shown();
    button(document, "New project").click();
    press({ key: "Escape" });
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
    dialog.querySelector(".import-choices")?.dispatchEvent(new Event("change"));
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
