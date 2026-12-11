import { join } from "node:path";
import { featureScript } from "../../../src/core/fixtures/scripts.ts";
import { newTitlePage } from "../../../src/core/model.ts";
import { LIBRARY, SALT_LINE, writeProjectFolder } from "../library.ts";
import { setFileTimes, TRIAL } from "../trial.ts";
import type { Driver } from "./driver.ts";
import type { Flow } from "./flow.ts";

const SCENES = 30;
const CLICKED = 12;
const EDITED = 20;
const DISABLED = 5;

function writeLongFirstDraft(): void {
  writeProjectFolder(join(TRIAL, LIBRARY), {
    ...SALT_LINE,
    scripts: {
      ...SALT_LINE.scripts,
      "First Draft.tir": { titlePage: newTitlePage(), elements: featureScript(SCENES) },
    },
  });
  setFileTimes(join(TRIAL, LIBRARY, SALT_LINE.folder));
}

const scene = (number: number) => `#sidebar .scenes li:nth-child(${number}) .scene`;

async function goToScenes(driver: Driver): Promise<void> {
  await driver.step("start", { picture: true });
  await driver.clickOn(scene(CLICKED));
  await driver.idle();
  await driver.step(`clicked scene ${CLICKED}`, { picture: true });
  await driver.key("ctrl+End");
  await driver.idle();
  await driver.step("caret at the end", { picture: true });
}

async function editAScene(driver: Driver): Promise<void> {
  await driver.clickOn(scene(EDITED));
  await driver.idle();
  await driver.type("NEW ");
  await driver.idle();
  await driver.step("typed in a heading", { picture: true });
  await driver.key("ctrl+Return");
  await driver.idle();
  await driver.step("page break before a heading", { picture: true });
}

async function focusAScene(driver: Driver): Promise<void> {
  await driver.clickOn(".scene-focus");
  await driver.idle();
  await driver.step("focused scene", { picture: true });
  await driver.clickOn(scene(DISABLED));
  await driver.idle();
  await driver.step("clicked a scene outside the focus");
  await driver.key("ctrl+Home");
  await driver.clickOn(scene(EDITED));
  await driver.idle();
  await driver.step("clicked the focused scene");
  await driver.clickOn(".scene-focus");
  await driver.idle();
  await driver.step("full script", { picture: true });
}

async function collapseTheSidebar(driver: Driver): Promise<void> {
  await driver.clickOn(".side-toggle");
  await driver.idle();
  await driver.step("collapsed", { picture: true });
  await driver.key("ctrl+Home");
  await driver.idle();
  await driver.step("moved while collapsed");
  await driver.clickOn(".side-toggle");
  await driver.idle();
  await driver.step("shown again", { picture: true });
}

async function reachAScene(driver: Driver): Promise<void> {
  await driver.key("F6", "F6");
  await driver.step("F6 to the sidebar");
  await driver.key("Tab", "Tab", "Tab");
  await driver.step("Tab to scene 4");
  await driver.key("Return");
  await driver.idle();
  await driver.step("Enter on scene 4", { picture: true });
}

async function save(driver: Driver): Promise<void> {
  await driver.focusScript();
  await driver.key("ctrl+s");
  await driver.idle();
  await driver.step("saved");
}

export const sidebar: Flow = {
  prepare: writeLongFirstDraft,
  async drive(driver) {
    await goToScenes(driver);
    await editAScene(driver);
    await focusAScene(driver);
    await collapseTheSidebar(driver);
    await reachAScene(driver);
    await save(driver);
  },
};
