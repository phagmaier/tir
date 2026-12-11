import { join } from "node:path";
import type { Script } from "../../../src/core/model.ts";
import { draftTexts } from "../../../src/ui/draft-texts.ts";
import { SALT_LINE, scene, TIDE_LINE } from "../library.ts";
import { deleteFromOtherMachine, pushFromOtherMachine } from "../trial.ts";
import type { Driver } from "./driver.ts";
import type { Flow } from "./flow.ts";
import { connectBackup } from "./surfaces.ts";

const SETTLED_MS = 60_000;
const DRAFT = "First Draft.tir";
const SECOND_DRAFT = "Second Draft.tir";

const BACKED_UP = `import("/src/ui/ipc.ts")
  .then(({ call }) => call("backup_status"))
  .then((status) => status.state === "backedUp")`;
const BANNER_SHOWN = `document.getElementById("sync-banner")?.hidden === false`;
const BANNER_HIDDEN = `document.getElementById("sync-banner")?.hidden === true`;
const PROJECTS_SHOWN = `document.getElementById("projects")?.hidden === false`;

function holds(folder: string, file: string, text: string): string {
  return `import("/src/ui/ipc.ts")
    .then(({ call }) => call("read_draft", ${JSON.stringify({ folder, draft: file })}))
    .then((text) => text === ${JSON.stringify(text)})`;
}

async function pushDraft(
  driver: Driver,
  folder: string,
  file: string,
  script: Script,
): Promise<string> {
  await driver.until("the library to be backed up", BACKED_UP, SETTLED_MS);
  const { draft } = draftTexts(script);
  pushFromOtherMachine(join(folder, "drafts", file), draft);
  return holds(folder, file, draft);
}

async function changeNotOnScreen(driver: Driver): Promise<void> {
  const script = scene("EXT. PLATFORM - NIGHT", "The last train.");
  const arrived = await pushDraft(driver, SALT_LINE.folder, SECOND_DRAFT, script);
  await driver.glanceUntil("the second draft's change", arrived);
  await driver.idle();
  await driver.step("change not on screen", { picture: true });
}

async function loadFromTheBanner(driver: Driver): Promise<void> {
  const script = scene("INT. HARBOUR OFFICE - DAWN", "Someone else wrote this.");
  await pushDraft(driver, SALT_LINE.folder, DRAFT, script);
  await driver.glanceUntil("the sync banner", BANNER_SHOWN);
  await driver.idle();
  await driver.step("sync banner", { picture: true });
  await driver.clickOn("#sync-banner .btn");
  await driver.idle();
  await driver.until("the draft loaded", BANNER_HIDDEN, SETTLED_MS);
  await driver.idle();
  await driver.step("loaded", { picture: true });
}

async function deletedOnScreen(driver: Driver): Promise<void> {
  await driver.until("the library to be backed up", BACKED_UP, SETTLED_MS);
  deleteFromOtherMachine(SALT_LINE.folder);
  await driver.glanceUntil("the projects screen", PROJECTS_SHOWN);
  await driver.idle();
  await driver.step("deleted on screen", { picture: true });
}

async function changeWithNothingOpen(driver: Driver): Promise<void> {
  const script = scene("INT. CELLAR - NIGHT", "Water rises.");
  const arrived = await pushDraft(driver, TIDE_LINE.folder, DRAFT, script);
  await driver.glanceUntil("Tide Line's change", arrived);
  await driver.idle();
  await driver.step("change with nothing open", { picture: true });
}

export const sync: Flow = {
  async drive(driver) {
    await connectBackup(driver);
    await changeNotOnScreen(driver);
    await loadFromTheBanner(driver);
    await deletedOnScreen(driver);
    await changeWithNothingOpen(driver);
  },
};
