import { SALT_LINE, scene, TIDE_LINE } from "../library.ts";
import { deleteFromOtherMachine } from "../trial.ts";
import { shown } from "./conditions.ts";
import type { Driver } from "./driver.ts";
import type { Flow } from "./flow.ts";
import { backedUp, connectBackup, load, offerLoad, pushDraft } from "./steps.ts";

const DRAFT = "First Draft.tir";
const SECOND_DRAFT = "Second Draft.tir";
const ON_SCREEN_ELSEWHERE = scene("INT. HARBOUR OFFICE - DAWN", "Someone else wrote this.");
const ON_THE_FIRST_LINE = "harbour";
const ONE_MATCH = `document.querySelector(".find-count")?.textContent === "1 of 1"`;
const ON_LOAD = `document.activeElement === document.querySelector("#sync-banner .btn")`;
const MATCH_AND_LOAD_IN_VIEW = `(() => {
  const box = (selector) => document.querySelector(selector).getBoundingClientRect();
  const shows = (selector) => getComputedStyle(document.querySelector(selector)).opacity !== "0";
  const match = document.querySelector(".find-current")?.getBoundingClientRect();
  const load = box("#sync-banner");
  const apart = (a, b) => a.bottom <= b.top || b.bottom <= a.top || a.right <= b.left || b.right <= a.left;
  const covering = [".find-bar", "#sync-banner", "#topbar", "#statusbar"].filter(shows).map(box);
  return !!match && match.top >= 0 && match.bottom <= innerHeight && load.bottom <= innerHeight &&
    covering.every((cover) => apart(match, cover));
})()`;
const IN_THE_SCRIPT = "document.activeElement === tirView.dom";
const FIND_OPEN = `!document.querySelector(".find-bar").hidden`;
const IN_FOCUS_MODE = `document.body.classList.contains("focus")`;
const ESCAPES = [
  { from: "Load", to: `${IN_THE_SCRIPT} && ${FIND_OPEN} && ${IN_FOCUS_MODE}` },
  { from: "Find in focus mode", to: `${IN_THE_SCRIPT} && !${FIND_OPEN} && ${IN_FOCUS_MODE}` },
  { from: "focus mode", to: `${IN_THE_SCRIPT} && !${IN_FOCUS_MODE}` },
];
const SHORT_WINDOWS = [
  { width: 390, height: 400 },
  { width: 390, height: 300 },
];
const ROOMY = { width: 1440, height: 900 };

async function changeNotOnScreen(driver: Driver): Promise<void> {
  const script = scene("EXT. PLATFORM - NIGHT", "The last train.");
  const arrived = await pushDraft(driver, SALT_LINE.folder, SECOND_DRAFT, script);
  await driver.glanceUntil("the second draft's change", arrived);
  await driver.idle();
  await driver.step("change not on screen", { picture: true });
}

async function inShortWindows(driver: Driver, label: string): Promise<void> {
  for (const { width, height } of SHORT_WINDOWS) {
    await driver.resize(width, height);
    await driver.until("the match clear of Find and Load, all in view", MATCH_AND_LOAD_IN_VIEW);
    await driver.step(`${label} at ${width} by ${height}`, { picture: true });
  }
}

async function findBesideLoad(driver: Driver): Promise<void> {
  await driver.focusScript();
  await driver.key("ctrl+f");
  await driver.type(ON_THE_FIRST_LINE);
  await driver.until("the match on the first line", ONE_MATCH);
  await driver.clickOn(".find-scope");
  await driver.clickOn("#find-scope-menu button", "Scene headings");
  await driver.until(
    "a scoped match with Load still waiting",
    `document.querySelector(".find-scope")?.textContent === "Scene headings" &&
      ${shown("#sync-banner")} && ${ONE_MATCH}`,
  );
  await driver.clickOn(".find-bar .find-expand");
  await driver.until("Replace", shown("#find-replacement"));
  await inShortWindows(driver, "Find, Replace and Load");
  await driver.key("Escape");
  await driver.idle();
  await driver.step("Escape from Find");
  await driver.key("ctrl+shift+f", "ctrl+f");
  await driver.until(
    "Find with Replace in focus mode",
    `${shown("#find-replacement")} && ${ONE_MATCH}`,
  );
  await inShortWindows(driver, "focus mode Find, Replace and Load");
  await driver.key("F6");
  await driver.until("Load", ON_LOAD);
  await driver.step("F6 to Load");
  for (const { from, to } of ESCAPES) {
    await driver.key("Escape");
    await driver.until(`Escape from ${from}`, to);
    await driver.idle();
    await driver.step(`Escape from ${from}`);
  }
  await driver.resize(ROOMY.width, ROOMY.height);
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
    await offerLoad(driver, ON_SCREEN_ELSEWHERE);
    await findBesideLoad(driver);
    await load(driver, "loaded");
    await deletedOnScreen(driver);
    await changeWithNothingOpen(driver);
  },
};
