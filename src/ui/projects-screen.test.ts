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

function press(key: string) {
  const target = document.activeElement ?? document.body;
  target.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
}

describe("a project's menu", () => {
  let screen: ProjectsScreen;

  afterEach(() => {
    screen.hide();
    document.body.replaceChildren();
  });

  it.each([
    ["ArrowDown", "Rename…"],
    ["ArrowUp", "Delete…"],
  ])("%s with no item focused moves to %s", async (key, item) => {
    screen = new ProjectsScreen(side);
    await screen.show("saved", null);
    document.querySelector<HTMLButtonElement>(".prow .more")?.click();
    screen.focus();
    press(key);
    expect(document.activeElement?.textContent).toBe(item);
  });
});
