import { join } from "node:path";
import { type Element, newTitlePage, type Script } from "../../../src/core/model.ts";
import { draftTexts } from "../../../src/ui/draft-texts.ts";
import { SALT_LINE } from "../library.ts";
import { pushFromOtherMachine, REMOTE_ADDRESS } from "../trial.ts";
import type { Driver } from "./driver.ts";
import { type Flow, withSaltLineFirstDraft } from "./flow.ts";

const WIDE = { width: 1440, height: 900 };
const NARROW = { width: 600, height: 700 };
const POPUP_SHOWN_MS = 10_000;
const SPELL_CHECKED_MS = 30_000;
const CONNECTED_MS = 60_000;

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

const shown = (id: string) => `document.getElementById(${JSON.stringify(id)})?.hidden === false`;
const open = (selector: string) =>
  `document.querySelector(${JSON.stringify(selector)})?.open === true`;

async function statusBar(driver: Driver): Promise<void> {
  await driver.step("writing window", { picture: true });
  await driver.clickOn("#statusbar .paper");
  await driver.idle();
  await driver.step("white paper", { picture: true });
  await driver.clickOn("#statusbar .paper");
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
  await driver.until("the shortcuts sheet", open("dialog.shortcuts"), POPUP_SHOWN_MS);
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
  await driver.until("the spelling menu", shown("spelling-menu"), POPUP_SHOWN_MS);
  await driver.step("spelling menu", { picture: true });
  await driver.key("Escape");
  await driver.idle();
  await driver.key("F8");
  await driver.idle();
  await driver.step("formatting finding", { picture: true });
  await driver.focusScript();
  await driver.key("ctrl+End", "Return", "ctrl+3");
  await driver.type("MA");
  await driver.until("the completion list", shown("completion"), POPUP_SHOWN_MS);
  await driver.step("autocomplete", { picture: true });
  await driver.key("Escape");
  await driver.idle();
}

async function narrowWindow(driver: Driver): Promise<void> {
  await driver.resize(NARROW.width, NARROW.height);
  await driver.step("narrow window", { picture: true });
  await driver.clickOn("#elements .fold");
  await driver.until("the element menu", shown("element-menu"), POPUP_SHOWN_MS);
  await driver.step("element menu", { picture: true });
  await driver.key("Escape");
  await driver.idle();
  await driver.clickOn("#formats .fold");
  await driver.until("the format menu", shown("format-menu"), POPUP_SHOWN_MS);
  await driver.step("format menu", { picture: true });
  await driver.key("Escape");
  await driver.idle();
  await driver.resize(WIDE.width, WIDE.height);
}

export async function connectBackup(driver: Driver): Promise<void> {
  await driver.clickOn("#statusbar .status");
  await driver.until("the backup panel", shown("backup"), POPUP_SHOWN_MS);
  await driver.step("backup panel", { picture: true });
  await driver.clickOn("#backup .btn", "Connect");
  await driver.until("the connect dialog", open("dialog.connect-dialog"), POPUP_SHOWN_MS);
  await driver.step("connect dialog", { picture: true });
  await driver.type(REMOTE_ADDRESS);
  await driver.key("Return");
  await driver.until(
    "the connection",
    `document.querySelector("dialog.connect-dialog .btn.primary")?.textContent === "Done"`,
    CONNECTED_MS,
  );
  await driver.step("connected", { picture: true });
  await driver.key("Return");
  await driver.idle();
  await driver.until(
    "the backup",
    `document.querySelector("#statusbar .status")?.textContent.includes("Backed up")`,
    CONNECTED_MS,
  );
  await driver.clickOn("#statusbar .status");
  await driver.until("the backup panel", shown("backup"), POPUP_SHOWN_MS);
  await driver.step("backup panel when backed up", { picture: true });
  await driver.key("Escape");
  await driver.idle();
}

async function changeFromTheOtherMachine(driver: Driver): Promise<void> {
  pushFromOtherMachine(
    join(SALT_LINE.folder, "drafts", "First Draft.tir"),
    draftTexts(ELSEWHERE).draft,
  );
  await driver.glanceUntil("the sync banner", shown("sync-banner"));
  await driver.idle();
  await driver.step("sync banner", { picture: true });
  await driver.clickOn("#sync-banner .btn");
  await driver.idle();
  await driver.until(
    "the change brought in",
    `document.getElementById("sync-banner")?.hidden === true`,
    CONNECTED_MS,
  );
  await driver.idle();
  await driver.step("brought in", { picture: true });
}

export const surfaces: Flow = {
  prepare: () => withSaltLineFirstDraft(script(OPENING)),
  async drive(driver) {
    await statusBar(driver);
    await topBarPanels(driver);
    await focusMode(driver);
    await scriptPopups(driver);
    await narrowWindow(driver);
    await connectBackup(driver);
    await changeFromTheOtherMachine(driver);
  },
};
