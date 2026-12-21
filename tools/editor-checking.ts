import { join } from "node:path";
import { newTitlePage } from "../src/core/model.ts";
import { newProject } from "../src/core/project-file.ts";
import { sendKey } from "./hyprland.ts";
import { Page, until, usingPage } from "./inspector.ts";
import { LIBRARY, writeProjectFolder, writeTrialSettings } from "./trial/library.ts";
import { removeTrial, TRIAL } from "./trial/trial.ts";
import { sleep } from "./waits.ts";

const PROJECT = "Editor checking";
const FIRST_HEADING = "INT. STATION - DAY";
const SECOND_MATCH = "The bell falls silent.";
const CUE = "MARA";
const LAST_ACTION = "She opens the door.";
const NEW_HEADING = "INT. CELLAR";
const FORMATTING_CHECKED_MS = 500;
const KEY_NAMES: ReadonlyMap<string, string> = new Map([
  [" ", "space"],
  [".", "period"],
]);

const EDITOR = 'document.querySelector(".script-editor[contenteditable=true]")';
const EDITOR_FOCUSED = `document.activeElement === ${EDITOR}`;
const SELECTED_TEXT = "getSelection()?.toString()";
const SELECTED_PARAGRAPH = `(() => {
  const node = getSelection()?.anchorNode;
  return (node instanceof Element ? node : node?.parentElement)?.closest('.script-editor p')?.textContent;
})()`;
const LAST_PARAGRAPH = `${EDITOR}?.lastElementChild?.textContent`;
const FIND_FOCUSED = `document.activeElement?.matches('input[aria-label="Find"]')`;
const FIND_HIDDEN = "document.querySelector('.find-bar')?.hidden";
const SPELLING_STATUS = `document.querySelector('.spelling-status[role="status"]')?.textContent`;
const FINDING_COUNT = `document.querySelector('.formatting-count')?.textContent`;
const EMPTY_SCENE_MARK = `[...document.querySelectorAll('.finding-mark')].some((mark) =>
  mark.getAttribute('aria-label')?.includes('nothing under its heading'))`;
const CUE_MARKS = `[...document.querySelectorAll('.finding-mark')].filter((mark) =>
  mark.getAttribute('aria-label')?.includes('no dialogue')).length`;
const COMPLETION_CHOSEN = `document.querySelector('#completion:not([hidden]) [aria-selected="true"] > span')?.textContent`;

const editingIn = (text: string) =>
  `${EDITOR_FOCUSED} && ${SELECTED_PARAGRAPH} === ${JSON.stringify(text)}`;
const findings = (count: number, emptyScene: "marked" | "unmarked") =>
  `${FINDING_COUNT} === '${count}' && ${emptyScene === "marked" ? "" : "!"}${EMPTY_SCENE_MARK}`;
const FIND_CLOSED_ON_THE_MATCH = `${FIND_HIDDEN} && ${editingIn(SECOND_MATCH)} && ${SELECTED_TEXT} === 'bell'`;

function prepare(): string {
  removeTrial();
  const info = newProject(PROJECT, "First Draft");
  writeProjectFolder(join(TRIAL, LIBRARY), {
    folder: PROJECT,
    info,
    scripts: {
      [info.activeDraft]: {
        titlePage: newTitlePage(),
        elements: [
          { type: "sceneHeading", text: FIRST_HEADING },
          { type: "action", text: "The bell rings." },
          { type: "sceneHeading", text: "EXT. PLATFORM - NIGHT", pageBreakBefore: true },
          { type: "action", text: SECOND_MATCH },
          { type: "character", text: CUE },
          { type: "action", text: LAST_ACTION },
        ],
      },
    },
  });
  writeTrialSettings(TRIAL, PROJECT);
  return TRIAL;
}

async function type(page: Page, text: string): Promise<void> {
  for (const char of text) {
    const lower = char.toLowerCase();
    await sendKey(page.window, KEY_NAMES.get(char) ?? lower, char === lower ? "" : "SHIFT");
  }
}

async function holdsOnceFormattingIsChecked(
  page: Page,
  description: string,
  condition: string,
): Promise<void> {
  await sleep(FORMATTING_CHECKED_MS);
  if (!(await page.evaluate<boolean>(condition))) throw new Error(`Expected ${description}.`);
}

async function preparedDraftOpens(page: Page): Promise<void> {
  await until(
    page,
    "the prepared draft in the trial's inspector (before sending any keys)",
    `location.origin === 'http://localhost:1420' &&
     document.querySelector('#title')?.textContent === ${JSON.stringify(PROJECT)} &&
     ${LAST_PARAGRAPH} === ${JSON.stringify(LAST_ACTION)} && ${EDITOR_FOCUSED}`,
  );
}

async function findSelectsAMatch(page: Page): Promise<void> {
  const { window } = page;
  await sendKey(window, "f", "CTRL");
  await until(page, "the focused Find field", FIND_FOCUSED);
  await type(page, "bell");
  await until(
    page,
    "two rendered matches with the first current, without pressing Enter",
    `(() => {
      const current = document.querySelector('.script-editor .find-current');
      if (document.querySelector('.find-count')?.textContent !== '1 of 2' || current?.textContent !== 'bell') return false;
      const hits = CSS.highlights?.get('tir-find-hit');
      if (!hits) return document.querySelectorAll('.script-editor .find-hit').length === 2;
      const [hit] = hits;
      if (hits.size !== 1 || !hit) return false;
      const range = new Range();
      range.setStart(hit.startContainer, hit.startOffset);
      range.setEnd(hit.endContainer, hit.endOffset);
      return range.toString() === 'bell' && range.startContainer.parentElement?.closest('p')?.textContent === ${JSON.stringify(SECOND_MATCH)};
    })()`,
  );
  await sendKey(window, "Return");
  await until(
    page,
    "the second match highlighted and scrolled into view",
    `(() => {
      const hit = document.querySelector('.script-editor .find-current');
      if (hit?.textContent !== 'bell' || hit.closest('p')?.textContent !== ${JSON.stringify(SECOND_MATCH)}) return false;
      const box = hit.getBoundingClientRect();
      return document.querySelector('.find-count')?.textContent === '2 of 2' &&
        box.width > 0 && box.top >= document.querySelector('.find-bar').getBoundingClientRect().bottom &&
        box.bottom <= innerHeight && box.left >= 0 && box.right <= innerWidth;
    })()`,
  );
  await sendKey(window, "Escape");
  await until(
    page,
    "Escape returning focus and the match selection to the script",
    FIND_CLOSED_ON_THE_MATCH,
  );
}

async function f6CyclesWithFindOpen(page: Page): Promise<void> {
  const { window } = page;
  await sendKey(window, "f", "CTRL");
  await until(page, "Find reopened", FIND_FOCUSED);
  const sidebarOpen = await page.evaluate<boolean>(
    `document.querySelector('[aria-label="Scenes"]')?.getAttribute('aria-pressed') === 'true'`,
  );
  if (sidebarOpen) {
    await sendKey(window, "F6");
    await until(
      page,
      "F6 moving from Find to the current scene in the sidebar",
      `document.activeElement?.matches('#sidebar .scene[aria-current]')`,
    );
  }
  await sendKey(window, "F6");
  await until(
    page,
    "F6 reaching the status bar",
    `!!document.activeElement?.closest('#statusbar')`,
  );
  await sendKey(window, "F6");
  await until(
    page,
    "F6 returning to the selected match while Find remains open",
    `!${FIND_HIDDEN} && ${EDITOR_FOCUSED} && ${SELECTED_TEXT} === 'bell'`,
  );
  await sendKey(window, "Escape");
  await until(
    page,
    "Escape closing Find from the script without disturbing the selection",
    FIND_CLOSED_ON_THE_MATCH,
  );
  console.log("Find: F6 followed visible regions; Escape retained the match.");
}

async function f8ReachesTheCueWithNoDialogue(page: Page): Promise<void> {
  await sendKey(page.window, "F8");
  await until(
    page,
    "F8 placing the caret on the cue and activating its margin finding",
    `${editingIn(CUE)} && getSelection()?.isCollapsed && ${FINDING_COUNT} === '1' &&
     document.querySelector('.finding-mark.at-caret')?.getAttribute('aria-label')?.includes('no dialogue')`,
  );
  console.log("Formatting: F8 jumped to the cue with no dialogue and activated its margin mark.");
}

async function typingATypoMarksItBeforeF7(page: Page): Promise<void> {
  await sendKey(page.window, "End", "CTRL");
  await until(page, "the caret in the last action", editingIn(LAST_ACTION));
  await type(page, " She sees teh train.");
  await until(
    page,
    "the spell worker marking the newly typed typo without F7",
    `document.querySelector('.script-editor .misspelled')?.textContent === 'teh'`,
  );
}

async function f7CorrectsTheTypo(page: Page): Promise<void> {
  const { window } = page;
  await sendKey(window, "Left", "CTRL");
  await until(
    page,
    "no spelling announcement on the correctly spelled word",
    `${EDITOR_FOCUSED} && ${SPELLING_STATUS} === ''`,
  );
  await sendKey(window, "Left", "CTRL");
  await sendKey(window, "Right");
  await until(
    page,
    "the squiggle at the caret announcing itself and the keyboard shortcut",
    `${EDITOR_FOCUSED} && getSelection()?.isCollapsed &&
     getSelection()?.anchorNode?.parentElement?.closest('.misspelled')?.textContent === 'teh' &&
     ${SPELLING_STATUS} === 'Misspelling: teh. Press F7 for suggestions.'`,
  );
  await sendKey(window, "F7");
  await until(
    page,
    "F7 selecting the typo and showing its correction in the menu",
    `${EDITOR_FOCUSED} && ${SELECTED_TEXT} === 'teh' && ${SPELLING_STATUS} === '' &&
     document.querySelector('#spelling-menu:not([hidden]) [aria-selected="true"]')?.textContent === 'the'`,
  );
  await sendKey(window, "Return");
  await until(
    page,
    "Enter applying the correction, dismissing the menu and clearing the squiggle",
    `${EDITOR_FOCUSED} && document.querySelector('#spelling-menu')?.hidden &&
     !document.querySelector('.script-editor .misspelled') &&
     ${SPELLING_STATUS} === '' &&
     ${LAST_PARAGRAPH} === ${JSON.stringify(`${LAST_ACTION} She sees the train.`)}`,
  );
  console.log("Spelling: the caret exposed the typo; F7 selected it and Enter corrected it.");
}

async function sceneBeingWrittenIsNotFlagged(page: Page): Promise<void> {
  const { window } = page;
  await sendKey(window, "End", "CTRL");
  await sendKey(window, "Return");
  await sendKey(window, "1", "CTRL");
  await type(page, NEW_HEADING);
  await until(
    page,
    "a new scene heading at the end of the script",
    `${editingIn(NEW_HEADING)} &&
     [...document.querySelectorAll('.scene .hd')].at(-1)?.textContent === ${JSON.stringify(NEW_HEADING)}`,
  );
  await holdsOnceFormattingIsChecked(
    page,
    "no empty-scene finding with the caret on the new heading, and the cue's finding still counted",
    findings(1, "unmarked"),
  );
  await sendKey(window, "Return");
  await until(
    page,
    "the caret in a blank element below the new heading",
    `${EDITOR_FOCUSED} && ${LAST_PARAGRAPH} === '' &&
     ${EDITOR}.lastElementChild.contains(getSelection()?.anchorNode ?? null) &&
     ${EDITOR}.lastElementChild.previousElementSibling?.textContent === ${JSON.stringify(NEW_HEADING)}`,
  );
  await holdsOnceFormattingIsChecked(
    page,
    "no empty-scene or blank-element finding while writing below the new heading",
    findings(1, "unmarked"),
  );
}

async function leavingTheEmptySceneFlagsIt(page: Page): Promise<void> {
  await sendKey(page.window, "Home", "CTRL");
  await until(
    page,
    "the empty scene and its blank element flagged, without an edit, once the caret is in another scene",
    `${editingIn(FIRST_HEADING)} && ${findings(3, "marked")}`,
  );
}

async function returningHidesTheFindingBeforeTheEditTimer(page: Page): Promise<void> {
  const hiddenWhilePending = await page.evaluate<boolean>(`(() => {
    const view = tirView;
    const caret = view.state.selection;
    const endOfAction = view.state.doc.child(0).nodeSize + view.state.doc.child(1).nodeSize - 1;
    view.dispatch(view.state.tr.insertText(' Again.', endOfAction));
    const emptyHeadingEnd = view.state.doc.content.size - view.state.doc.lastChild.nodeSize - 1;
    view.dispatch(view.state.tr.setSelection(caret.constructor.create(view.state.doc, emptyHeadingEnd)));
    const hidden = ${findings(2, "unmarked")};
    view.dispatch(view.state.tr.setSelection(caret.constructor.create(view.state.doc, caret.head)));
    return hidden;
  })()`);
  if (!hiddenWhilePending) {
    throw new Error("Expected the empty-scene finding to hide before the edit timer.");
  }
}

async function f8ReachesTheEmptySceneAndContentClearsIt(page: Page): Promise<void> {
  const { window } = page;
  await sendKey(window, "F8");
  await until(page, "F8 stopping at the cue first", editingIn(CUE));
  await sendKey(window, "F8");
  await until(
    page,
    "F8 stopping at the empty scene's heading, whose finding then hides again",
    `${editingIn(NEW_HEADING)} && ${findings(2, "unmarked")}`,
  );
  await sendKey(window, "Down");
  await type(page, "Dark.");
  await until(
    page,
    "content typed under the new heading",
    `${EDITOR_FOCUSED} && ${LAST_PARAGRAPH} === 'Dark.'`,
  );
  await sendKey(window, "Home", "CTRL");
  await until(
    page,
    "no empty-scene finding once the scene has content and the caret is elsewhere",
    `${editingIn(FIRST_HEADING)} && ${findings(1, "unmarked")}`,
  );
  console.log(
    "Formatting: the scene being written was not flagged; another scene's caret restored it for F8, and content cleared it.",
  );
}

async function enteringACueHoldsBackItsFinding(page: Page): Promise<void> {
  const { window } = page;
  const heldBack = `${FINDING_COUNT} === '1' && ${CUE_MARKS} === 1 &&
    !document.querySelector('.finding-mark.at-caret')`;
  await sendKey(window, "End", "CTRL");
  await sendKey(window, "Return");
  await sendKey(window, "Tab");
  await type(page, "ma");
  await until(
    page,
    "a new cue suggesting MARA",
    `${editingIn("ma")} && ${COMPLETION_CHOSEN} === ${JSON.stringify(CUE)}`,
  );
  await holdsOnceFormattingIsChecked(
    page,
    "no mark, count or explanation for the new cue beside its suggestions",
    `${heldBack} && ${COMPLETION_CHOSEN} === ${JSON.stringify(CUE)}`,
  );
  await sendKey(window, "Escape");
  await holdsOnceFormattingIsChecked(
    page,
    "the new cue still unmarked after Escape closes its suggestions",
    `${heldBack} && document.querySelector('#completion')?.hidden`,
  );
  await type(page, "r");
  await until(page, "MARA suggested again", `${COMPLETION_CHOSEN} === ${JSON.stringify(CUE)}`);
  await sendKey(window, "Return");
  await until(page, "Enter accepting MARA", editingIn(CUE));
  await sendKey(window, "Return");
  await until(
    page,
    "an empty Dialogue under the new cue",
    `${EDITOR_FOCUSED} && ${LAST_PARAGRAPH} === '' &&
     ${EDITOR}.lastElementChild.previousElementSibling?.textContent === ${JSON.stringify(CUE)}`,
  );
  await holdsOnceFormattingIsChecked(
    page,
    "the cue and its empty Dialogue unmarked while the speech is begun",
    heldBack,
  );
  await sendKey(window, "Home", "CTRL");
  await until(
    page,
    "leaving the speech marking the cue and its blank Dialogue",
    `${editingIn(FIRST_HEADING)} && ${FINDING_COUNT} === '3' && ${CUE_MARKS} === 2`,
  );
  await sendKey(window, "End", "CTRL");
  await holdsOnceFormattingIsChecked(
    page,
    "both still marked on returning to the speech without typing",
    `${FINDING_COUNT} === '3' && ${CUE_MARKS} === 2`,
  );
  console.log(
    "Formatting: a cue being entered stayed unmarked through suggestions, Escape and its empty Dialogue, and was marked on leaving and returning.",
  );
}

const STEPS_EACH_FROM_WHERE_THE_LAST_LEFT_THE_CARET = [
  preparedDraftOpens,
  findSelectsAMatch,
  f6CyclesWithFindOpen,
  f8ReachesTheCueWithNoDialogue,
  typingATypoMarksItBeforeF7,
  f7CorrectsTheTypo,
  sceneBeingWrittenIsNotFlagged,
  leavingTheEmptySceneFlagsIt,
  returningHidesTheFindingBeforeTheEditTimer,
  f8ReachesTheEmptySceneAndContentClearsIt,
  enteringACueHoldsBackItsFinding,
];

function check(): Promise<void> {
  return usingPage(Page.open(TRIAL), async (page) => {
    for (const step of STEPS_EACH_FROM_WHERE_THE_LAST_LEFT_THE_CARET) await step(page);
  });
}

const options = process.argv.slice(2);
if (options.length === 0) await check();
else if (options.length === 1 && options[0] === "--prepare") console.log(prepare());
else {
  console.error("Usage: mise run editor-checking [--prepare]");
  process.exitCode = 2;
}
