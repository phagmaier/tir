import { sleep } from "../../inspector.ts";
import type { Driver } from "./driver.ts";
import type { Flow } from "./flow.ts";

const DRAFT_MENU_SHOWN_MS = 5_000;
const DRAFT_DIALOG_SHOWN_MS = 10_000;
const DRAFT_DIALOG_SETTLE_MS = 200;
const CONTACT_FOUNTAIN_CANNOT_KEEP = "Ada Shaw\n\nada@example.test";

async function draftMenu(driver: Driver, action: string): Promise<void> {
  await driver.clickOn("#draft");
  await driver.until(
    "the draft menu",
    `!!document.querySelector(".draft-menu .draft-action")?.getClientRects().length`,
    DRAFT_MENU_SHOWN_MS,
  );
  await driver.clickOn(".draft-menu .draft-action", action);
}

async function draftDialog(driver: Driver): Promise<void> {
  await driver.until(
    "the draft dialog",
    `document.querySelector(".draft-dialog")?.open === true`,
    DRAFT_DIALOG_SHOWN_MS,
  );
  await sleep(DRAFT_DIALOG_SETTLE_MS);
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

async function exportEveryFormat(driver: Driver): Promise<void> {
  await driver.focusScript();
  await driver.type("Typed before exports ");

  await draftMenu(driver, "Export PDF");
  await draftDialog(driver);
  await driver.key("Return");
  await driver.saveAs("with title page.pdf");
  await driver.step("pdf with title page");

  await draftMenu(driver, "Export PDF");
  await draftDialog(driver);
  await driver.clickOn(".draft-dialog input[type=checkbox]");
  await driver.clickOn(".draft-dialog button[type=submit]");
  await driver.saveAs("without title page.pdf");
  await driver.step("pdf without title page");

  await draftMenu(driver, "Export Fountain");
  await driver.saveAs("plain.fountain");
  await driver.step("fountain");

  await draftMenu(driver, "Export Final Draft");
  await driver.saveAs("plain.fdx");
  await driver.step("final draft");

  await draftMenu(driver, "Export Final Draft");
  await driver.nativeDialog();
  await driver.key("Escape");
  await driver.idle();
  await driver.step("final draft cancelled");
}

async function exportFountainWithLosses(driver: Driver): Promise<void> {
  await driver.evaluate(
    `(tirSaver.editTitlePage({ ...tirSaver.snapshot().titlePage, contact: ${JSON.stringify(CONTACT_FOUNTAIN_CANNOT_KEEP)} }), true)`,
  );
  await draftMenu(driver, "Export Fountain");
  await driver.nativeDialog();
  await driver.key("Escape");
  await driver.idle();
  await driver.step("fountain losses declined");

  await draftMenu(driver, "Export Fountain");
  await driver.nativeDialog();
  await driver.key("Return");
  await driver.saveAs("losses.fountain");
  await driver.step("fountain losses accepted");
}

async function save(driver: Driver): Promise<void> {
  await driver.focusScript();
  await driver.key("ctrl+s");
  await driver.idle();
  await driver.step("saved", { picture: true });
}

export const drafts: Flow = {
  async drive(driver) {
    await driver.step("start");
    await switchToSecondDraft(driver);
    await forkRenameAndDelete(driver);
    await switchToTheOpenDraft(driver);
    await exportEveryFormat(driver);
    await exportFountainWithLosses(driver);
    await save(driver);
  },
};
