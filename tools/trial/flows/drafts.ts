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
const CONTACT_FOUNTAIN_CANNOT_KEEP = "Ada Shaw\n\nada@example.test";

async function draftMenu(driver: Driver, action: string): Promise<void> {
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

async function forkRenameAndDelete(driver: Driver): Promise<void> {
  await draftMenu(driver, "Fork");
  await driver.type("Fork Test");
  await driver.key("Return");
  await driver.idle();
  await driver.step("forked");

  await draftMenu(driver, "Rename");
  await draftDialog(driver);
  await driver.key("ctrl+a");
  await driver.type("Fork Renamed");
  await driver.key("Return");
  await driver.idle();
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

async function editTitlePage(driver: Driver, fields: Partial<TitlePage>): Promise<void> {
  await driver.evaluate(
    `(tirSaver.editTitlePage({ ...tirSaver.snapshot().titlePage, ...${JSON.stringify(fields)} }), true)`,
  );
}

async function exportEveryFormat(driver: Driver): Promise<void> {
  await editTitlePage(driver, EVERY_TITLE_FIELD);
  await driver.focusScript();
  await driver.type("Typed before exports ");

  await pdfOptions(driver);
  await driver.key("Return");
  await driver.idle();
  await driver.step("pdf with title page");

  await pdfOptions(driver);
  await driver.clickOn(".export-dialog input[type=checkbox]");
  await driver.clickOn(".export-dialog button[type=submit]");
  await driver.idle();
  await driver.step("pdf without title page");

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

export const drafts: Flow = {
  async drive(driver) {
    await driver.step("start");
    await switchToSecondDraft(driver);
    await forkRenameAndDelete(driver);
    await switchToTheOpenDraft(driver);
    await exportEveryFormat(driver);
    await exportFountainWithLosses(driver);
    await save(driver, { picture: true });
  },
};
