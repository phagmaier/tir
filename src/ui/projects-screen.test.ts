// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from "vitest";
import { newProject, writeProject } from "../core/project-file.ts";
import type { Library } from "./library.ts";
import { FIRST_DRAFT } from "./opening.ts";
import { PageCounter, type Projects } from "./projects.ts";
import { ProjectsScreen, type ScreenSide } from "./projects-screen.ts";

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
  backupPanel: { toggle: () => {}, close: () => {}, open: false },
};

const TAB = { key: "Tab", code: "Tab", keyCode: 9 };
const SHIFT_TAB_AS_WEBKITGTK_REPORTS_IT = {
  key: "Unidentified",
  code: "Tab",
  keyCode: 9,
  shiftKey: true,
};

function press(init: KeyboardEventInit): KeyboardEvent {
  const target = document.activeElement ?? document.body;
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
    await screen.show("saved", null);
    const more = document.querySelector<HTMLButtonElement>(".prow .more") as HTMLButtonElement;
    more.click();
    return { more, menu: document.querySelector('[role="menu"]') as HTMLElement };
  }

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
    await screen.show("saved", null);
    document.querySelector<HTMLButtonElement>(".prow .more")?.focus();
    expect(press(SHIFT_TAB_AS_WEBKITGTK_REPORTS_IT).defaultPrevented).toBe(false);
  });
});
