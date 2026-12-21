import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { sleep } from "../../waits.ts";
import { LIBRARY, scene, writeProjectFolder } from "../library.ts";
import { setFileTimes, TRIAL } from "../trial.ts";
import { opened, shown } from "./conditions.ts";
import type { Driver } from "./driver.ts";
import type { Flow } from "./flow.ts";

const UNREADABLE = "Broken Reel";
const APOSTROPHE = "Keeper's Light";
const CURLY_QUERY = "keeper’s";
const NO_MATCH = "lantern";
const OPEN_PROJECT_QUERY = "salt";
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

function addProjectNamedWithAnApostrophe(): void {
  writeProjectFolder(join(TRIAL, LIBRARY), {
    folder: APOSTROPHE,
    info: {
      name: APOSTROPHE,
      activeDraft: "First Draft.tir",
      drafts: [{ name: "First Draft", file: "First Draft.tir" }],
    },
    scripts: { "First Draft.tir": scene("EXT. LIGHTHOUSE - NIGHT", "The lamp turns.") },
  });
  setFileTimes(join(TRIAL, LIBRARY, APOSTROPHE));
}

export const row = (folder: string) => `.prow[data-folder=${JSON.stringify(folder)}]`;
const counted = (count: string) =>
  `document.querySelector("#projects .count")?.textContent === ${JSON.stringify(count)}`;

export async function listed(driver: Driver): Promise<void> {
  await driver.idle();
  await driver.until(
    "the project list",
    `!!document.querySelector("#projects .books, #projects .notice")`,
    LIST_SHOWN_MS,
  );
  await sleep(LIST_SETTLE_MS);
}

export async function showProjects(driver: Driver): Promise<void> {
  await driver.key("ctrl+o");
  await listed(driver);
}

export async function dialogOpen(driver: Driver): Promise<void> {
  await driver.until("the projects dialog", opened("#projects dialog"), DIALOG_SHOWN_MS);
  await sleep(DIALOG_SETTLE_MS);
}

export async function rowMenu(driver: Driver, folder: string): Promise<void> {
  await driver.clickOn(`${row(folder)} .more`);
  await driver.until("the row menu", shown("#projects .action-menu"), ROW_MENU_SHOWN_MS);
}

export async function rename(driver: Driver, folder: string, name: string): Promise<void> {
  await rowMenu(driver, folder);
  await driver.key("Return");
  await dialogOpen(driver);
  if (name) await driver.type(name);
  else await driver.key("BackSpace");
  await driver.key("Return");
  await listed(driver);
}

export async function deleteProject(
  driver: Driver,
  folder: string,
  { picture = false, label = `delete ${folder}` }: { picture?: boolean; label?: string } = {},
): Promise<void> {
  await rowMenu(driver, folder);
  await driver.key("Up", "Return");
  await dialogOpen(driver);
  await driver.step(`${label} dialog`, { picture });
  await driver.clickOn("#projects dialog button[type=submit]");
  await listed(driver);
  await driver.step(`${label} done`);
}

export async function coverDialog(driver: Driver, folder: string): Promise<void> {
  await rowMenu(driver, folder);
  await driver.key("Down", "Return");
  await dialogOpen(driver);
}

async function typeAndSave(driver: Driver, text: string): Promise<void> {
  await driver.focusScript();
  await driver.type(text);
  await driver.key("ctrl+s");
  await sleep(SAVE_SETTLE_MS);
}

export async function pickToImport(driver: Driver, name: string, text: string): Promise<void> {
  const picked = JSON.stringify({ name, text });
  await driver.evaluate(`(tirScreen.side.projects.side.pick = async () => (${picked}), true)`);
}

export async function importDialog(driver: Driver): Promise<void> {
  await driver.clickOn("#projects .acts button", "Import");
  await dialogOpen(driver);
}

export async function importReport(driver: Driver): Promise<void> {
  await driver.until(
    "the import report",
    `${opened("#projects dialog")} && !!document.querySelector("#projects .import-summary")`,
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

async function filterProjects(driver: Driver): Promise<void> {
  await driver.clickOn("#projects .projects-filter input");
  await driver.type(CURLY_QUERY);
  await driver.until("one match", counted("1 of 3 projects"));
  await driver.step("filtered with a curly apostrophe", { picture: true });
  await driver.key("ctrl+a");
  await driver.type(NO_MATCH);
  await driver.until("no match", counted("0 of 3 projects"));
  await driver.step("no matching projects", { picture: true });
  await driver.key("Escape");
  await driver.until("the filter cleared", counted("3 projects"));
  await driver.step("filter cleared by Escape");
  await driver.type(OPEN_PROJECT_QUERY);
  await driver.until("the open project", counted("1 of 3 projects"));
  await driver.clickOn(`${row("Salt Line")} .open`);
  await driver.idle();
  await driver.step("resumed from a filtered list");
  await showProjects(driver);
  await driver.until("Projects unfiltered", counted("3 projects"));
  await driver.step("projects unfiltered", { picture: true });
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
  await driver.key("Up", "Return");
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
  await deleteProject(driver, APOSTROPHE);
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
  await driver.clickOn("#projects .acts button", "New project");
  await dialogOpen(driver);
  await driver.key("Return");
  await driver.idle();
  await driver.step("new project from empty");
}

async function changeCovers(driver: Driver): Promise<void> {
  await driver.clickOn("#topbar #to-projects");
  await listed(driver);
  await coverDialog(driver, "Untitled Screenplay");
  await driver.step("cover dialog", { picture: true });
  await driver.key("Down");
  await driver.step("another cover previewed", { picture: true });
  await driver.key("Escape");
  await driver.step("cover dialog Escape");
  await coverDialog(driver, "Untitled Screenplay");
  await driver.clickOn("#projects .cover-picker label", "Forest");
  await driver.key("Return");
  await listed(driver);
  await driver.step("cover of the open project changed", { picture: true });
}

export const projects: Flow = {
  prepare: () => {
    addUnreadableProject();
    addProjectNamedWithAnApostrophe();
  },
  async drive(driver) {
    await theList(driver);
    await filterProjects(driver);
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
    await changeCovers(driver);
  },
};
