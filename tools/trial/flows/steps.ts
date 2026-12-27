import { join } from "node:path";
import type { Script } from "../../../src/core/model.ts";
import { draftTexts } from "../../../src/ui/draft-texts.ts";
import { bookmarked } from "../bookmarked.ts";
import { SALT_LINE } from "../library.ts";
import { pushFromOtherMachine, REMOTE_ADDRESS } from "../trial.ts";
import { hidden, opened, shown } from "./conditions.ts";
import type { Driver } from "./driver.ts";

const POPUP_SHOWN_MS = 10_000;
const SYNCED_MS = 60_000;
const DRAFT_ON_SCREEN = SALT_LINE.info.activeDraft;

const BACKED_UP = `import("/src/ui/ipc.ts")
  .then(({ call }) => call("backup_status"))
  .then((status) => status.state === "backedUp" && !status.checking)`;

function holds(folder: string, file: string, text: string): string {
  return `import("/src/ui/ipc.ts")
    .then(({ call }) => call("read_draft", ${JSON.stringify({ folder, draft: file })}))
    .then((text) => text === ${JSON.stringify(text)})`;
}

export async function save(
  driver: Driver,
  { picture = false }: { picture?: boolean } = {},
): Promise<void> {
  await driver.focusScript();
  await driver.key("ctrl+s");
  await driver.idle();
  await driver.step("saved", { picture });
}

async function openBackupPanel(driver: Driver): Promise<void> {
  await driver.clickOn("#statusbar .status");
  await driver.until("the backup panel", shown("#backup"), POPUP_SHOWN_MS);
}

export async function connectBackup(driver: Driver): Promise<void> {
  await openBackupPanel(driver);
  await driver.step("backup panel", { picture: true });
  await driver.clickOn("#backup .btn", "Connect");
  await driver.until("the connect dialog", opened("dialog.connect-dialog"), POPUP_SHOWN_MS);
  await driver.step("connect dialog", { picture: true });
  await driver.type(REMOTE_ADDRESS);
  await driver.key("Return");
  await driver.until(
    "the connection",
    `document.querySelector("dialog.connect-dialog .btn.primary")?.textContent === "Done"`,
    SYNCED_MS,
  );
  await driver.until(
    "the backup",
    `document.querySelector("#statusbar .status")?.title.includes("Backed up to GitHub")`,
    SYNCED_MS,
  );
  await driver.step("connected", { picture: true });
  await driver.key("Return");
  await driver.idle();
  await openBackupPanel(driver);
  await driver.step("backup panel when backed up", { picture: true });
  await driver.key("Escape");
  await driver.idle();
}

export async function backedUp(driver: Driver): Promise<void> {
  await driver.until("the library to be backed up", BACKED_UP, SYNCED_MS);
}

export async function pushDraft(
  driver: Driver,
  folder: string,
  file: string,
  script: Script,
): Promise<string> {
  await backedUp(driver);
  const { draft } = draftTexts(driver.bookmarked ? bookmarked(script) : script);
  pushFromOtherMachine(join(folder, "drafts", file), draft);
  return holds(folder, file, draft);
}

export async function offerLoad(driver: Driver, script: Script): Promise<void> {
  await pushDraft(driver, SALT_LINE.folder, DRAFT_ON_SCREEN, script);
  await driver.glanceUntil("the sync banner", shown("#sync-banner"));
  await driver.idle();
  await driver.step("sync banner", { picture: true });
}

export async function load(driver: Driver, loadedStep: string): Promise<void> {
  await driver.clickOn("#sync-banner .btn");
  await driver.idle();
  await driver.until("the draft loaded", hidden("#sync-banner"), SYNCED_MS);
  await driver.idle();
  await driver.step(loadedStep, { picture: true });
}

export async function loadFromTheBanner(
  driver: Driver,
  script: Script,
  loadedStep: string,
): Promise<void> {
  await offerLoad(driver, script);
  await load(driver, loadedStep);
}
