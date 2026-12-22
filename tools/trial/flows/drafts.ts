import { everyFormat } from "../../../src/core/fixtures/scripts.ts";
import type { TitlePage } from "../../../src/core/model.ts";
import { sleep } from "../../waits.ts";
import { opened, shown } from "./conditions.ts";
import type { Driver } from "./driver.ts";
import type { Flow } from "./flow.ts";
import { save } from "./steps.ts";

const MENU_SHOWN_MS = 5_000;
const DIALOG_SHOWN_MS = 10_000;
const DIALOG_SETTLE_MS = 200;
const EVERY_TITLE_FIELD: TitlePage = {
  ...everyFormat.titlePage,
  title: "The Drowned Lantern\nPart One",
  authors: "Mara Ellison\nTomás Ruiz",
};
const TITLE_PAGE_LABEL = ".export-dialog .choices label";
const EXPORT_BUTTON_TO_CANCEL = ["shift+Tab"];
const TITLE_PAGES = [
  { name: "Standard", keys: ["Down", "Up"], clicks: ["Title only", "Standard"] },
  { name: "Title only", keys: ["Down"], clicks: ["Title only"] },
  { name: "No title page", keys: ["Down", "Down"], clicks: ["No title page"] },
];
const CONTACT_FOUNTAIN_CANNOT_KEEP = "Ada Shaw\n\nada@example.test";
export const BEFORE_EXPORTS = "Typed before exports ";

export async function draftMenu(driver: Driver, action: string): Promise<void> {
  await driver.clickOn("#draft");
  await driver.until(
    "the draft menu",
    `!!document.querySelector(".draft-menu .draft-action")?.getClientRects().length`,
    MENU_SHOWN_MS,
  );
  await driver.clickOn(".draft-menu .draft-action", action);
}

async function draftDialog(driver: Driver): Promise<void> {
  await driver.until("the draft dialog", opened(".draft-dialog"), DIALOG_SHOWN_MS);
  await sleep(DIALOG_SETTLE_MS);
}

export async function exportMenu(driver: Driver, format: string): Promise<void> {
  await driver.clickOn("#export");
  await driver.until("the Export menu", shown("#export-menu"), MENU_SHOWN_MS);
  await driver.clickOn("#export-menu .item", format);
}

export async function pdfOptions(driver: Driver): Promise<void> {
  await exportMenu(driver, "Export PDF");
  await driver.until("the PDF options", opened(".export-dialog"), DIALOG_SHOWN_MS);
  await sleep(DIALOG_SETTLE_MS);
}

async function switchToSecondDraft(driver: Driver): Promise<void> {
  await driver.clickOn("#draft");
  await driver.step("menu", { picture: true });
  await driver.clickOn(".draft-menu .draft-row", "Second Draft");
  await driver.idle();
  await driver.step("switched to Second Draft", { picture: true });
}

export async function renameDraft(driver: Driver, name: string): Promise<void> {
  await draftMenu(driver, "Rename");
  await draftDialog(driver);
  await driver.key("ctrl+a");
  await driver.type(name);
  await driver.key("Return");
  await driver.idle();
}

async function duplicateRenameAndDelete(driver: Driver): Promise<void> {
  await draftMenu(driver, "Duplicate draft…");
  await driver.type("Copy Test");
  await driver.key("Return");
  await driver.idle();
  await driver.step("duplicated");

  await renameDraft(driver, "Copy Renamed");
  await driver.step("renamed");

  await draftMenu(driver, "Rename");
  await draftDialog(driver);
  await driver.key("Return");
  await driver.idle();
  await driver.step("renamed to the same name");

  await draftMenu(driver, "Delete");
  await draftDialog(driver);
  await driver.key("Tab", "Return");
  await driver.idle();
  await driver.step("deleted", { picture: true });
}

async function switchToTheOpenDraft(driver: Driver): Promise<void> {
  await driver.clickOn("#draft");
  await driver.clickOn(".draft-menu .draft-row", "Second Draft");
  await driver.idle();
  await driver.step("switched back to the same draft");
}

async function compareWithFirstDraft(driver: Driver): Promise<void> {
  await draftMenu(driver, "Compare with");
  await driver.clickOn(".draft-menu .draft-counterpart", "First Draft");
  await driver.idle();
  await driver.step("compared with First Draft", { picture: true });
  await driver.key("Escape");
  await driver.step("back from the comparison");
}

async function overviewOfTheDraft(driver: Driver): Promise<void> {
  await draftMenu(driver, "Screenplay overview");
  await driver.until("the overview", shown("#overview-note"), MENU_SHOWN_MS);
  await driver.step("screenplay overview", { picture: true });
  await driver.clickOn(".overview-baselines .btn", "First Draft");
  await driver.idle();
  await driver.step("scene lengths compared with First Draft", { picture: true });
  await driver.key("Escape");
  await driver.step("back from the overview");
}

async function editTitlePage(driver: Driver, fields: Partial<TitlePage>): Promise<void> {
  await driver.evaluate(
    `(tirSaver.editTitlePage({ ...tirSaver.snapshot().titlePage, ...${JSON.stringify(fields)} }), true)`,
  );
}

async function exportButtonToTitlePages(driver: Driver): Promise<string[]> {
  const warnings = await driver.evaluate<number>(
    `document.querySelectorAll(".export-warnings button").length`,
  );
  return [...EXPORT_BUTTON_TO_CANCEL, ...Array<string>(warnings + 1).fill("shift+Tab")];
}

async function exportEveryTitlePage(driver: Driver): Promise<void> {
  for (const { name, keys, clicks } of TITLE_PAGES) {
    await pdfOptions(driver);
    await driver.key(...(await exportButtonToTitlePages(driver)), ...keys, "Return");
    await driver.idle();
    await driver.step(`pdf by keyboard, ${name}`);

    await pdfOptions(driver);
    for (const label of clicks) await driver.clickOn(TITLE_PAGE_LABEL, label);
    await driver.clickOn(".export-dialog button[type=submit]");
    await driver.idle();
    await driver.step(`pdf by pointer, ${name}`);
  }
}

async function cancelPdf(driver: Driver): Promise<void> {
  await pdfOptions(driver);
  await driver.clickOn(TITLE_PAGE_LABEL, "Title only");
  await driver.step("pdf options on Title only", { picture: true });
  await driver.key("Escape");
  await driver.idle();
  await driver.step("pdf dismissed");

  await pdfOptions(driver);
  await driver.step("pdf options reopened", { picture: true });
  await driver.clickOn(TITLE_PAGE_LABEL, "Title only");
  await driver.clickOn(".export-dialog button", "Cancel");
  await driver.idle();
  await driver.step("pdf cancelled");
}

async function exportEveryFormat(driver: Driver): Promise<void> {
  await editTitlePage(driver, EVERY_TITLE_FIELD);
  await driver.focusScript();
  await driver.type(BEFORE_EXPORTS);

  await exportEveryTitlePage(driver);
  await cancelPdf(driver);

  await exportMenu(driver, "Export Fountain");
  await driver.idle();
  await driver.step("fountain");

  await exportMenu(driver, "Export Final Draft");
  await driver.idle();
  await driver.step("final draft");

  await exportMenu(driver, "Export Final Draft");
  await driver.idle();
  await driver.step("final draft again");
}

async function exportFountainWithLosses(driver: Driver): Promise<void> {
  await editTitlePage(driver, { contact: CONTACT_FOUNTAIN_CANNOT_KEEP });
  await exportMenu(driver, "Export Fountain");
  await driver.nativeDialog();
  await driver.key("Escape");
  await driver.idle();
  await driver.step("fountain losses declined");

  await exportMenu(driver, "Export Fountain");
  await driver.nativeDialog();
  await driver.key("Return");
  await driver.idle();
  await driver.step("fountain losses accepted");
}

async function exportUnfinishedTitlePage(driver: Driver): Promise<void> {
  await editTitlePage(driver, { title: " ", authors: "" });
  await pdfOptions(driver);
  await driver.step("pdf options with a blank title and no author", { picture: true });
  await driver.clickOn(TITLE_PAGE_LABEL, "Title only");
  await driver.step("pdf options with a blank title, Title only", { picture: true });
  await driver.clickOn(TITLE_PAGE_LABEL, "No title page");
  await driver.step("pdf options with a blank title, No title page", { picture: true });
  await driver.clickOn(TITLE_PAGE_LABEL, "Standard");
  await driver.clickOn(".export-dialog button[type=submit]");
  await driver.idle();
  await driver.step("pdf despite warnings");
  const { title, authors } = EVERY_TITLE_FIELD;
  await editTitlePage(driver, { title, authors });
}

export const drafts: Flow = {
  async drive(driver) {
    await driver.step("start");
    await switchToSecondDraft(driver);
    await duplicateRenameAndDelete(driver);
    await switchToTheOpenDraft(driver);
    await exportEveryFormat(driver);
    await exportFountainWithLosses(driver);
    await exportUnfinishedTitlePage(driver);
    await save(driver, { picture: true });
    await compareWithFirstDraft(driver);
    await overviewOfTheDraft(driver);
  },
};
