import { SALT_LINE, scene, TIDE_LINE } from "../library.ts";
import { deleteFromOtherMachine } from "../trial.ts";
import { shown } from "./conditions.ts";
import type { Driver } from "./driver.ts";
import type { Flow } from "./flow.ts";
import { backedUp, connectBackup, loadFromTheBanner, pushDraft } from "./steps.ts";

const DRAFT = "First Draft.tir";
const SECOND_DRAFT = "Second Draft.tir";
const ON_SCREEN_ELSEWHERE = scene("INT. HARBOUR OFFICE - DAWN", "Someone else wrote this.");

async function changeNotOnScreen(driver: Driver): Promise<void> {
  const script = scene("EXT. PLATFORM - NIGHT", "The last train.");
  const arrived = await pushDraft(driver, SALT_LINE.folder, SECOND_DRAFT, script);
  await driver.glanceUntil("the second draft's change", arrived);
  await driver.idle();
  await driver.step("change not on screen", { picture: true });
}

async function deletedOnScreen(driver: Driver): Promise<void> {
  await backedUp(driver);
  deleteFromOtherMachine(SALT_LINE.folder);
  await driver.glanceUntil("the projects screen", shown("#projects"));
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
    await loadFromTheBanner(driver, ON_SCREEN_ELSEWHERE, "loaded");
    await deletedOnScreen(driver);
    await changeWithNothingOpen(driver);
  },
};
