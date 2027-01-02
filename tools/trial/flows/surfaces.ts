import { type Element, newTitlePage, type Script } from "../../../src/core/model.ts";
import { opened, shown } from "./conditions.ts";
import type { Driver } from "./driver.ts";
import { type Flow, withSaltLineFirstDraft } from "./flow.ts";
import { connectBackup, loadFromTheBanner } from "./steps.ts";

const WIDE = { width: 1440, height: 900 };
const NARROW = { width: 600, height: 700 };
const FORMATS_FOLDED = { width: 520, height: 700 };
const SHORT_WINDOWS = [
  { width: 390, height: 300 },
  { width: 586, height: 300 },
];
const TABS_FROM_TITLE_TO_PREVIEW = 6;
const POPUP_SHOWN_MS = 10_000;
const SPELL_CHECKED_MS = 30_000;

const OPENING: readonly Element[] = [
  { type: "sceneHeading", text: "INT. HARBOUR OFFICE - NIGHT" },
  { type: "action", text: "The bell rings teh hour." },
  { type: "character", text: "MARA" },
  { type: "dialogue", text: "The tide is wrong tonight." },
  { type: "character", text: "TEO" },
  { type: "sceneHeading", text: "EXT. PIER - DAY" },
  { type: "action", text: "Gulls." },
];

const script = (elements: readonly Element[]): Script => ({
  titlePage: newTitlePage(),
  elements: [...elements],
});

const ELSEWHERE = script([...OPENING, { type: "action", text: "Someone else wrote this." }]);

async function statusBar(driver: Driver): Promise<void> {
  await driver.step("writing window", { picture: true });
  for (let step = 0; step < 2; step++) {
    await driver.clickOn("#topbar .theme-switch");
    await driver.idle();
    const theme = await driver.evaluate<string>("document.documentElement.dataset.theme");
    await driver.step(`${theme === "eink" ? "E-ink" : theme} theme`, { picture: true });
  }
  await driver.clickOn("#topbar .theme-switch");
  await driver.idle();
  await driver.clickOn('#statusbar .zoom-step[aria-label="Zoom in"]');
  await driver.idle();
  await driver.step("zoomed in", { picture: true });
  await driver.clickOn('#statusbar .zoom-step[aria-label="Zoom out"]');
  await driver.idle();
  await driver.focusScript();
  await driver.key("ctrl+g");
  await driver.step("go to page", { picture: true });
  await driver.key("Escape");
  await driver.idle();
}

async function topBarPanels(driver: Driver): Promise<void> {
  await driver.focusScript();
  await driver.key("ctrl+f");
  await driver.type("tide");
  await driver.idle();
  await driver.step("find bar", { picture: true });
  await driver.key("Escape");
  await driver.idle();
  await driver.key("ctrl+slash");
  await driver.until("the shortcuts sheet", opened("dialog.shortcuts"), POPUP_SHOWN_MS);
  await driver.step("shortcuts", { picture: true });
  await driver.key("Escape");
  await driver.idle();
  await driver.clickOn("#title-page-row");
  await driver.idle();
  await driver.step("title page", { picture: true });
  await driver.key("Escape");
  await driver.idle();
}

async function focusMode(driver: Driver): Promise<void> {
  await driver.focusScript();
  await driver.key("ctrl+shift+f");
  await driver.idle();
  await driver.step("focus mode", { picture: true });
  await driver.key("F6");
  await driver.idle();
  await driver.step("focus mode with the top bar", { picture: true });
  await driver.key("Escape");
  await driver.idle();
  await driver.key("ctrl+shift+f");
  await driver.idle();
  await driver.step("focus mode off");
}

async function scriptPopups(driver: Driver): Promise<void> {
  await driver.until("a misspelling", `!!document.querySelector(".misspelled")`, SPELL_CHECKED_MS);
  await driver.focusScript();
  await driver.key("F7");
  await driver.until("the spelling menu", shown("#spelling-menu"), POPUP_SHOWN_MS);
  await driver.step("spelling menu", { picture: true });
  await driver.key("Escape");
  await driver.idle();
  await driver.key("F8");
  await driver.idle();
  await driver.step("formatting finding", { picture: true });
  await driver.focusScript();
  await driver.key("ctrl+End", "Return", "ctrl+3");
  await driver.type("MA");
  await driver.until("the completion list", shown("#completion"), POPUP_SHOWN_MS);
  await driver.step("autocomplete", { picture: true });
  await driver.key("Escape");
  await driver.idle();
}

async function narrowWindow(driver: Driver): Promise<void> {
  await driver.resize(NARROW.width, NARROW.height);
  await driver.step("narrow window", { picture: true });
  await driver.clickOn("#element-picker .fold");
  await driver.until("the element menu", shown("#element-menu"), POPUP_SHOWN_MS);
  await driver.step("element menu", { picture: true });
  await driver.key("Escape");
  await driver.idle();
  await driver.resize(FORMATS_FOLDED.width, FORMATS_FOLDED.height);
  await driver.clickOn("#formats .fold");
  await driver.until("the format menu", shown("#format-menu"), POPUP_SHOWN_MS);
  await driver.step("format menu", { picture: true });
  await driver.key("Escape");
  await driver.idle();
  await driver.resize(WIDE.width, WIDE.height);
}

async function titlePageInShortWindows(driver: Driver): Promise<void> {
  for (const { width, height } of SHORT_WINDOWS) {
    const size = `${width} by ${height}`;
    await driver.resize(width, height);
    await driver.clickOn(".side-toggle");
    await driver.until("the Scenes overlay", `document.body.classList.contains("sidebar-overlay")`);
    await driver.clickOn("#title-page-row");
    await driver.until("the Title field", `document.activeElement.id === "tp-title"`);
    await driver.step(`title page at ${size}`, { picture: true });
    await driver.key(...Array<string>(TABS_FROM_TITLE_TO_PREVIEW).fill("Tab"));
    await driver.until("the preview", `document.activeElement.matches(".title-preview")`);
    await driver.step(`title preview at ${size}`, { picture: true });
    await driver.key("Escape");
    await driver.idle();
    await driver.step(`back from the title page at ${size}`);
  }
  await driver.resize(WIDE.width, WIDE.height);
}

export const surfaces: Flow = {
  prepare: () => withSaltLineFirstDraft(script(OPENING)),
  async drive(driver) {
    await statusBar(driver);
    await topBarPanels(driver);
    await focusMode(driver);
    await scriptPopups(driver);
    await narrowWindow(driver);
    await titlePageInShortWindows(driver);
    await connectBackup(driver);
    await loadFromTheBanner(driver, ELSEWHERE, "brought in");
  },
};
