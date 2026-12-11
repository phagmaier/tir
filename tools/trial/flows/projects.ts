import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { sleep } from "../../inspector.ts";
import { LIBRARY } from "../library.ts";
import { setFileTimes, TRIAL } from "../trial.ts";
import type { Driver } from "./driver.ts";
import type { Flow } from "./flow.ts";

const UNREADABLE = "Broken Reel";
const LIST_SHOWN_MS = 20_000;
const LIST_SETTLE_MS = 900;
const DIALOG_SHOWN_MS = 10_000;
const DIALOG_SETTLE_MS = 200;
const ROW_MENU_SHOWN_MS = 5_000;
const REPORT_SHOWN_MS = 20_000;
const REPORT_SETTLE_MS = 300;
const SAVE_SETTLE_MS = 800;

const HARBOUR_NIGHT = [
  "Title: Harbour Night",
  "Credit: written by",
  "Author: Someone",
  "Draft date: 1 March 2025",
  "",
  "# Act One",
  "",
  "INT. HARBOUR - NIGHT",
  "",
  "Rain [[a note]] falls.",
  "",
  "= A synopsis",
  "",
  "MARA",
  "We wait.",
  "",
  "TEO (V.O.)",
  "For what?",
  "",
  "mara",
  "The tide.",
  "",
  "/* cut this */",
  "",
  "EXT. PIER - DAY #12#",
  "",
  "Gulls.",
  "",
].join("\n");
const GULLS = ["EXT. PIER - DAY", "", "Gulls [[loud]].", ""].join("\n");

function addUnreadableProject(): void {
  const folder = join(TRIAL, LIBRARY, UNREADABLE);
  mkdirSync(join(folder, "drafts"), { recursive: true });
  writeFileSync(join(folder, "project.json"), "{\n");
  writeFileSync(join(folder, "drafts", "First Draft.tir"), "not a draft\n");
  setFileTimes(folder);
}

const row = (folder: string) => `.prow[data-folder=${JSON.stringify(folder)}]`;

async function listed(driver: Driver): Promise<void> {
  await driver.idle();
  await driver.until(
    "the project list",
    `!!document.querySelector("#projects .plist, #projects .empty")`,
    LIST_SHOWN_MS,
  );
  await sleep(LIST_SETTLE_MS);
}

async function showProjects(driver: Driver): Promise<void> {
  await driver.key("ctrl+o");
  await listed(driver);
}

async function dialogOpen(driver: Driver): Promise<void> {
  await driver.until(
    "the projects dialog",
    `document.querySelector("#projects dialog")?.open === true`,
    DIALOG_SHOWN_MS,
  );
  await sleep(DIALOG_SETTLE_MS);
}

async function rowMenu(driver: Driver, folder: string): Promise<void> {
  await driver.clickOn(`${row(folder)} .more`);
  await driver.until(
    "the row menu",
    `document.querySelector("#projects .row-menu")?.hidden === false`,
    ROW_MENU_SHOWN_MS,
  );
}

async function rename(driver: Driver, folder: string, name: string): Promise<void> {
  await rowMenu(driver, folder);
  await driver.key("Return");
  await dialogOpen(driver);
  if (name) await driver.type(name);
  else await driver.key("BackSpace");
  await driver.key("Return");
  await listed(driver);
}

async function deleteProject(
  driver: Driver,
  folder: string,
  { picture = false, label = `delete ${folder}` }: { picture?: boolean; label?: string } = {},
): Promise<void> {
  await rowMenu(driver, folder);
  const items = await driver.json<number>(
    `document.querySelectorAll("#projects .row-menu button").length`,
  );
  if (items > 1) await driver.key("Down");
  await driver.key("Return");
  await dialogOpen(driver);
  await driver.step(`${label} dialog`, { picture });
  await driver.clickOn("#projects dialog button[type=submit]");
  await listed(driver);
  await driver.step(`${label} done`);
}

async function typeAndSave(driver: Driver, text: string): Promise<void> {
  await driver.focusScript();
  await driver.type(text);
  await driver.key("ctrl+s");
  await sleep(SAVE_SETTLE_MS);
}

async function pickToImport(driver: Driver, name: string, text: string): Promise<void> {
  const picked = JSON.stringify({ name, text });
  await driver.evaluate(`(tirScreen.side.projects.side.pick = async () => (${picked}), true)`);
}

async function importDialog(driver: Driver): Promise<void> {
  await driver.clickOn("#projects .acts button", "Import");
  await dialogOpen(driver);
}

async function importReport(driver: Driver): Promise<void> {
  await driver.until(
    "the import report",
    `document.querySelector("#projects dialog")?.open === true && !!document.querySelector("#projects .import-summary")`,
    REPORT_SHOWN_MS,
  );
  await sleep(REPORT_SETTLE_MS);
}

async function theList(driver: Driver): Promise<void> {
  await driver.focusScript();
  await showProjects(driver);
  await driver.step("projects", { picture: true });
  await driver.key("Tab");
  await driver.step("projects Tab");
}

async function openAnotherProjectAndBack(driver: Driver): Promise<void> {
  await driver.clickOn(`${row("Tide Line")} .open`);
  await driver.idle();
  await driver.step("opened Tide Line");
  await showProjects(driver);
  await driver.step("projects with Tide Line open");
  await driver.clickOn(`${row("Tide Line")} .open`);
  await driver.idle();
  await driver.step("back by the open row");
  await showProjects(driver);
}

async function unreadableRowMenu(driver: Driver): Promise<void> {
  await rowMenu(driver, UNREADABLE);
  await driver.step("unreadable row menu", { picture: true });
  await driver.key("Escape");
}

async function renameToASharedName(driver: Driver): Promise<void> {
  await rename(driver, "Salt Line", "Tide Line");
  await driver.step("renamed to a shared name", { picture: true });
  await rowMenu(driver, "Tide Line 2");
  await driver.key("Down", "Return");
  await dialogOpen(driver);
  await driver.step("delete dialog with folder", { picture: true });
  await driver.key("Escape");
  await driver.step("delete dialog Escape");
}

async function renameToNothingNew(driver: Driver): Promise<void> {
  await rename(driver, "Tide Line", "");
  await driver.step("rename blank");
  await rename(driver, "Tide Line", "Tide Line");
  await driver.step("rename same");
}

async function renameTheOpenProject(driver: Driver): Promise<void> {
  await rename(driver, "Tide Line", "Harbour Lights");
  await driver.step("renamed the open project", { picture: true });
  await driver.key("Escape");
  await driver.idle();
  await driver.step("back after rename");
  await typeAndSave(driver, "Renamed and typed ");
  await showProjects(driver);
  await driver.step("projects after typing");
}

async function newProject(driver: Driver): Promise<void> {
  await driver.clickOn("#projects .acts button", "New project");
  await dialogOpen(driver);
  await driver.type("Night Ferry");
  await driver.key("Tab");
  await driver.type("Outline");
  await driver.key("Return");
  await driver.idle();
  await driver.step("new project open");
  await showProjects(driver);
  await driver.step("projects with new project", { picture: true });
}

async function importAsANewProject(driver: Driver): Promise<void> {
  await pickToImport(driver, "Harbour Night.fountain", HARBOUR_NIGHT);
  await importDialog(driver);
  await driver.step("import dialog", { picture: true });
  await driver.key("Return");
  await importReport(driver);
  await driver.step("import report new project", { picture: true });
  await driver.clickOn("#projects dialog button", "Done");
  await listed(driver);
  await driver.step("import report Done");
}

async function importAsADraftOfAClosedProject(driver: Driver): Promise<void> {
  await importDialog(driver);
  await driver.key("Down");
  await driver.evaluate(`(() => {
    const project = document.querySelector("#projects dialog select");
    project.value = "Harbour Lights";
    project.dispatchEvent(new Event("change", { bubbles: true }));
    return true;
  })()`);
  await driver.step("import as draft of Harbour Lights", { picture: true });
  await driver.clickOn("#projects dialog button[type=submit]");
  await importReport(driver);
  await driver.step("import report new draft", { picture: true });
  await driver.key("Return");
  await driver.idle();
  await driver.step("import opened");
}

async function importAsADraftOfTheOpenProject(driver: Driver): Promise<void> {
  await showProjects(driver);
  await pickToImport(driver, "Gulls.fountain", GULLS);
  await importDialog(driver);
  await driver.key("Down");
  await driver.step("import as draft of the open project");
  await driver.key("Return");
  await importReport(driver);
  await driver.step("import report open project", { picture: true });
  await driver.clickOn("#projects dialog button", "Done");
  await listed(driver);
  await driver.step("after import into the open project");
  await driver.key("Escape");
  await driver.idle();
  await driver.step("back after import into the open project");
  await typeAndSave(driver, "More ");
}

async function deleteEveryProject(driver: Driver): Promise<void> {
  await showProjects(driver);
  await deleteProject(driver, UNREADABLE, { picture: true });
  await deleteProject(driver, "Tide Line 2");
  await deleteProject(driver, "Harbour Lights", {
    picture: true,
    label: "delete the open project",
  });
  await driver.key("Escape");
  await driver.step("Escape with no script");
  await deleteProject(driver, "Harbour Night");
  await deleteProject(driver, "Night Ferry", { picture: true, label: "delete the last project" });
  await driver.step("empty library", { picture: true });
}

async function newProjectFromTheEmptyLibrary(driver: Driver): Promise<void> {
  await driver.clickOn("#projects .empty button", "New project");
  await dialogOpen(driver);
  await driver.key("Return");
  await driver.idle();
  await driver.step("new project from empty");
}

export const projects: Flow = {
  prepare: addUnreadableProject,
  async drive(driver) {
    await theList(driver);
    await openAnotherProjectAndBack(driver);
    await unreadableRowMenu(driver);
    await renameToASharedName(driver);
    await renameToNothingNew(driver);
    await renameTheOpenProject(driver);
    await newProject(driver);
    await importAsANewProject(driver);
    await importAsADraftOfAClosedProject(driver);
    await importAsADraftOfTheOpenProject(driver);
    await deleteEveryProject(driver);
    await newProjectFromTheEmptyLibrary(driver);
  },
};
