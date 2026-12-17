import { readFileSync } from "node:fs";
import { join } from "node:path";
import { writeDraft } from "../../../src/core/draft-file.ts";
import type { Script } from "../../../src/core/model.ts";
import { copyOf, readProject } from "../../../src/core/project-file.ts";
import { draftTexts } from "../../../src/ui/draft-texts.ts";
import { bookmarked } from "../bookmarked.ts";
import { LIBRARY, SALT_LINE } from "../library.ts";
import { TRIAL } from "../trial.ts";
import { hidden, shown } from "./conditions.ts";
import { draftMenu, renameDraft } from "./drafts.ts";
import type { Driver, Point } from "./driver.ts";
import { type Flow, withSaltLineFirstDraft } from "./flow.ts";

const PROJECT = join(TRIAL, LIBRARY, SALT_LINE.folder);
const FIRST = "First Draft";
const RENAMED = "Harbour Draft";
const RESTORED = "Early Pages";
const ORIGINAL = SALT_LINE.scripts[SALT_LINE.info.activeDraft];
if (!ORIGINAL) throw new Error("Missing Salt Line's First Draft.");
const EARLY: Script = {
  ...ORIGINAL,
  titlePage: { ...ORIGINAL.titlePage, title: "Salt Line", authors: "Mara Bell" },
};
const ADDITION = " The fog is lifting.";
const LATER: Script = {
  titlePage: { ...EARLY.titlePage, title: "Harbour Lights" },
  elements: EARLY.elements.map((element) =>
    element.type === "dialogue" ? { ...element, text: element.text + ADDITION } : element,
  ),
};

function checkFiles(driver: Driver, name: string, script: Script, current?: Script): void {
  const file = `${name}.tir`;
  const { draft, copy } = draftTexts(driver.bookmarked ? bookmarked(script) : script);
  if (current && writeDraft(current) !== draft) {
    throw new Error(`Wrong script or title page on screen for ${name}.`);
  }
  const folder = join(PROJECT, "drafts");
  if (
    readFileSync(join(folder, file), "utf8") !== draft ||
    readFileSync(join(folder, copyOf(file)), "utf8") !== copy
  ) {
    throw new Error(`Wrong script, title page or Fountain copy for ${name}.`);
  }
}

async function checkActive(driver: Driver, name: string, script: Script): Promise<string> {
  const read = readProject(readFileSync(join(PROJECT, "project.json"), "utf8"));
  if (!read.ok) throw new Error(read.error);
  const { activeDraft, drafts } = read.project;
  const original = drafts.find((draft) => draft.name === (name === FIRST ? FIRST : RENAMED));
  const first = SALT_LINE.info.drafts.find((draft) => draft.file === SALT_LINE.info.activeDraft);
  if (!original?.id || original.id !== first?.id) throw new Error("Lost First Draft's identity.");
  const label = await driver.evaluate<string>(`document.querySelector("#draft").title`);
  const active = drafts.find((draft) => draft.file === activeDraft);
  if (!active?.id || active.name !== name || label !== name) {
    throw new Error(`${name} is not active with its own identity.`);
  }
  checkFiles(driver, name, script, await driver.json<Script>("tirSaver.snapshot()"));
  return active.id;
}

async function titlePage(driver: Driver, step: string, script: Script): Promise<void> {
  await driver.clickOn("#title-page-row");
  await driver.until("the Title field", `document.activeElement.id === "tp-title"`);
  const title = await driver.evaluate<string>(`document.activeElement.value`);
  if (title !== script.titlePage.title) throw new Error(`Wrong ${step}: ${title}`);
  await driver.step(step, { picture: true });
  await driver.key("Escape");
}

async function history(driver: Driver, step: string, dates: readonly string[]): Promise<void> {
  await draftMenu(driver, "Earlier versions");
  await driver.until("recorded versions", shown(".version-list .version"), 15_000);
  const listed = await driver.json<string[]>(
    `[...document.querySelectorAll(".version-list time")].map(time => time.dateTime)`,
  );
  await driver.step(step, { picture: true });
  if (listed.join() !== dates.join()) throw new Error(`Unexpected ${step}: ${listed.join(", ")}`);
}

const PREVIEW_SCRIPT = `document.querySelector(".version-pages .script-editor")`;
const PRESSED_BEFORE_LETTER = 2;
const INTO_THE_FIRST_LINE = `(() => {
  const line = ${PREVIEW_SCRIPT}.firstElementChild;
  const text = document.createTreeWalker(line, NodeFilter.SHOW_TEXT).nextNode();
  const letter = document.createRange();
  letter.setStart(text, ${PRESSED_BEFORE_LETTER});
  letter.setEnd(text, ${PRESSED_BEFORE_LETTER + 1});
  const box = letter.getBoundingClientRect();
  return { x: box.left, y: (box.top + box.bottom) / 2 };
})()`;
const PAST_THE_FOOT_PX = 12;
const BELOW_THE_PREVIEW = (x: number) => `(() => {
  const preview = document.getElementById("version-preview");
  const top = preview.getBoundingClientRect().top + preview.clientTop;
  return { x: ${x}, y: top + preview.clientHeight + ${PAST_THE_FOOT_PX} };
})()`;
const PREVIEW_AT_ITS_END = `(() => {
  const preview = document.getElementById("version-preview");
  return preview.scrollTop > 0 && preview.scrollTop + preview.clientHeight >= preview.scrollHeight - 1;
})()`;
const SELECTED_THROUGH = (first: string, last: string) => `(() => {
  const script = ${PREVIEW_SCRIPT};
  const selection = getSelection();
  const text = selection.toString().trim();
  return script.contains(selection.anchorNode) && script.contains(selection.focusNode) &&
    text.startsWith(${JSON.stringify(first.slice(PRESSED_BEFORE_LETTER))}) &&
    text.endsWith(${JSON.stringify(last)});
})()`;

const ACROSS_RENAME = ["2025-03-02T12:00:00.000Z", "2025-03-01T12:00:00.000Z"];
const RESTORED_HISTORY = ["2025-03-03T12:00:00.000Z"];

async function dragPastThePreviewsFoot(driver: Driver, script: Script): Promise<void> {
  const from = await driver.json<Point>(INTO_THE_FIRST_LINE);
  const to = await driver.json<Point>(BELOW_THE_PREVIEW(from.x + 20));
  await driver.dragUntil(from, to, "the preview to scroll to its end", PREVIEW_AT_ITS_END);
  const first = script.elements.at(0)?.text ?? "";
  const last = script.elements.at(-1)?.text ?? "";
  if (!(await driver.evaluate<boolean>(SELECTED_THROUGH(first, last)))) {
    throw new Error(
      "Expected the drag to select the version's script from its first line to its end.",
    );
  }
  await driver.step("dragged past the preview's foot", { picture: true });
}

async function revise(driver: Driver): Promise<void> {
  await checkActive(driver, FIRST, EARLY);
  await renameDraft(driver, RENAMED);
  await driver.focusScript();
  await driver.key("ctrl+End");
  await driver.type(ADDITION);
  await driver.clickOn("#title-page-row");
  await driver.until("the Title field", `document.activeElement.id === "tp-title"`);
  await driver.key("ctrl+a");
  await driver.type(LATER.titlePage.title);
  await driver.step("renamed title page");
  await driver.key("Escape", "ctrl+s");
  await driver.idle();
  await checkActive(driver, RENAMED, LATER);
  await driver.step("renamed script");
}

let restoredId: string;

async function previewAndRestore(driver: Driver): Promise<void> {
  await checkActive(driver, RENAMED, LATER);
  await history(driver, "versions across rename", ACROSS_RENAME);
  await driver.key("Tab", "End", "Return");
  await driver.until("the older preview", shown("#version-preview"));
  await driver.step("earlier title page", { picture: true });
  await driver.evaluate(
    `document.querySelector(".version-pages .script-editor p").scrollIntoView({ block: "center" })`,
  );
  await driver.type("Forbidden");
  await driver.step("read-only script", { picture: true });
  const text = EARLY.elements.map((element) => element.text).join("");
  const preview = await driver.evaluate<boolean>(`(() => {
    const script = document.querySelector(".version-pages .script-editor");
    const viewport = document.querySelector("#version-preview").getBoundingClientRect();
    return !script.isContentEditable && script.textContent === ${JSON.stringify(text)} &&
      script.firstElementChild.getBoundingClientRect().top >= viewport.top &&
      script.lastElementChild.getBoundingClientRect().bottom <= viewport.bottom &&
      document.querySelector(".version-pages [data-print=title]").textContent === "SALT LINE";
  })()`);
  if (!preview) throw new Error("Expected the read-only First Draft recording.");
  await dragPastThePreviewsFoot(driver, EARLY);
  await checkActive(driver, RENAMED, LATER);
  await driver.key("Escape");
  await driver.until("back to the script", hidden("#version-preview"));
  await checkActive(driver, RENAMED, LATER);
  await driver.step("back to unchanged draft", { picture: true });

  await draftMenu(driver, "Earlier versions");
  await driver.until("the older version", shown(".version-list li:nth-child(2) .version"));
  await driver.clickOn(".version-list li:nth-child(2) .version");
  await driver.until("the preview", shown("#version-preview"));
  await driver.clickOn("#version-restore");
  await driver.until("the new draft name", shown(".version-restore input"));
  await driver.type(RESTORED);
  await driver.step("restore as new draft", { picture: true });
  await driver.key("Return");
  await driver.idle();
  restoredId = await checkActive(driver, RESTORED, EARLY);
  checkFiles(driver, RENAMED, LATER);
  await driver.step("restored", { picture: true });
}

async function reopened(driver: Driver): Promise<void> {
  if ((await checkActive(driver, RESTORED, EARLY)) !== restoredId) {
    throw new Error("Early Pages changed identity on restart.");
  }
  await driver.step("reopened offline", { picture: true });
  await titlePage(driver, "restored title page", EARLY);
  await history(driver, "restored history", RESTORED_HISTORY);
  await driver.clickOn(".draft-menu .draft-row", RENAMED);
  await driver.idle();
  await checkActive(driver, RENAMED, LATER);
  await driver.step("renamed draft retained", { picture: true });
  await titlePage(driver, "renamed title page retained", LATER);
  await history(driver, "original history retained", ACROSS_RENAME);
  await driver.key("Escape");
}

export const versions: Flow = {
  prepare: () => withSaltLineFirstDraft(EARLY),
  async drive(driver) {
    await checkActive(driver, FIRST, EARLY);
    await driver.step("First Draft");
  },
  reopen: [revise, previewAndRestore, reopened],
};
