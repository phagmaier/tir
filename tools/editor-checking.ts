import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { writeDraft } from "../src/core/draft-file.ts";
import { newTitlePage } from "../src/core/model.ts";
import { newProject, writeProject } from "../src/core/project-file.ts";
import { DEFAULT_SETTINGS, writeSettings } from "../src/core/settings.ts";
import { Page, sendKey, sleep, type Window } from "./inspector.ts";

const PREFIX = "tir-checking-";
const SECOND_MATCH = "The bell falls silent.";
const LAST_ACTION = "She opens the door.";
const FIRST_HEADING = "INT. STATION - DAY";
const NEW_HEADING = "INT. CELLAR";

// These fixtures use ASCII; send each key to the verified trial address,
// rather than sending text to whichever window has desktop focus.
async function typeFixture(window: Window, text: string): Promise<void> {
  for (const char of text) {
    const lower = char.toLowerCase();
    const key = char === " " ? "space" : char === "." ? "period" : lower;
    await sendKey(window, key, char === lower ? "" : "SHIFT");
  }
}

async function prepare(): Promise<string> {
  const trial = await mkdtemp(join(tmpdir(), PREFIX));
  // The unique project name also proves that the inspector sees this trial.
  const name = basename(trial);
  const folder = join(trial, "Screenplays", name);
  const drafts = join(folder, "drafts");
  const project = newProject(name, "First Draft");
  await mkdir(drafts, { recursive: true });
  await writeFile(join(folder, "project.json"), writeProject(project));
  await writeFile(
    join(drafts, project.activeDraft),
    writeDraft({
      titlePage: newTitlePage(),
      elements: [
        { type: "sceneHeading", text: FIRST_HEADING },
        { type: "action", text: "The bell rings." },
        { type: "sceneHeading", text: "EXT. PLATFORM - NIGHT", pageBreakBefore: true },
        { type: "action", text: SECOND_MATCH },
        { type: "character", text: "MARA" },
        { type: "action", text: LAST_ACTION },
      ],
    }),
  );
  await writeFile(
    join(trial, "settings.json"),
    writeSettings({ ...DEFAULT_SETTINGS, project: name }),
  );
  return trial;
}

async function until(page: Page, description: string, condition: string): Promise<void> {
  const deadline = Date.now() + 5_000;
  do {
    if (await page.evaluate<boolean>(condition)) return;
    await sleep(50);
  } while (Date.now() < deadline);
  throw new Error(`Timed out waiting for ${description}.`);
}

async function holds(page: Page, description: string, condition: string): Promise<void> {
  await sleep(500);
  if (!(await page.evaluate<boolean>(condition))) throw new Error(`Expected ${description}.`);
}

// Read native focus and selection, not ProseMirror state: the commands can
// set that state correctly while WebKit leaves focus or selection elsewhere.
const EDITOR = 'document.querySelector(".script-editor[contenteditable=true]")';
const FOCUSED = `document.activeElement === ${EDITOR}`;
const SPELLING_STATUS = `document.querySelector('.spelling-status[role="status"]')?.textContent`;
const PARAGRAPH = `(() => {
  const node = getSelection()?.anchorNode;
  return (node instanceof Element ? node : node?.parentElement)?.closest('.script-editor p')?.textContent;
})()`;
const COUNT = `document.querySelector('.formatting-count')?.textContent`;
const EMPTY_SCENE_MARK = `[...document.querySelectorAll('.finding-mark')].some((mark) =>
  mark.getAttribute('aria-label')?.includes('nothing under its heading'))`;

async function check(trial: string): Promise<void> {
  const name = basename(trial);
  if (!name.startsWith(PREFIX)) {
    throw new Error("Expected a Tir trial created with --prepare.");
  }
  const page = await Page.open(trial);
  const { window } = page;
  try {
    await until(
      page,
      "the prepared draft in the trial's inspector (before sending any keys)",
      `location.origin === 'http://localhost:1420' &&
       document.querySelector('#title')?.textContent === ${JSON.stringify(name)} &&
       ${EDITOR}?.lastElementChild?.textContent === ${JSON.stringify(LAST_ACTION)} && ${FOCUSED}`,
    );

    await sendKey(window, "f", "CTRL");
    await until(
      page,
      "the focused Find field",
      `document.activeElement?.matches('input[aria-label="Find"]')`,
    );
    await typeFixture(window, "bell");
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
      `document.querySelector('.find-bar')?.hidden && ${FOCUSED} &&
       getSelection()?.toString() === 'bell' && ${PARAGRAPH} === ${JSON.stringify(SECOND_MATCH)}`,
    );

    await sendKey(window, "f", "CTRL");
    await until(
      page,
      "Find reopened",
      `document.activeElement?.matches('input[aria-label="Find"]')`,
    );
    const sidebarOpen = await page.evaluate<boolean>(
      `document.querySelector('[aria-label="Scene sidebar"]')?.getAttribute('aria-pressed') === 'true'`,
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
      `!document.querySelector('.find-bar')?.hidden && ${FOCUSED} && getSelection()?.toString() === 'bell'`,
    );
    await sendKey(window, "Escape");
    await until(
      page,
      "Escape closing Find from the script without disturbing the selection",
      `document.querySelector('.find-bar')?.hidden && ${FOCUSED} &&
       getSelection()?.toString() === 'bell' && ${PARAGRAPH} === ${JSON.stringify(SECOND_MATCH)}`,
    );
    console.log("Find: F6 followed visible regions; Escape retained the match.");

    await sendKey(window, "F8");
    await until(
      page,
      "F8 placing the caret on the cue and activating its margin finding",
      `${FOCUSED} && getSelection()?.isCollapsed && ${PARAGRAPH} === 'MARA' &&
       document.querySelector('.formatting-count')?.textContent === '1' &&
       document.querySelector('.finding-mark.at-caret')?.getAttribute('aria-label')?.includes('no dialogue')`,
    );
    console.log("Formatting: F8 jumped to the cue with no dialogue and activated its margin mark.");

    await sendKey(window, "End", "CTRL");
    await until(
      page,
      "the caret in the last action",
      `${FOCUSED} && ${PARAGRAPH} === ${JSON.stringify(LAST_ACTION)}`,
    );
    await typeFixture(window, " She sees teh train.");
    // F7 can flush a pending check. Wait for the newly typed squiggle first
    // so a broken post-edit schedule cannot pass just because F7 works.
    await until(
      page,
      "the spell worker marking the newly typed typo without F7",
      `document.querySelector('.script-editor .misspelled')?.textContent === 'teh'`,
    );
    await sendKey(window, "Left", "CTRL");
    await until(
      page,
      "no spelling announcement on the correctly spelled word",
      `${FOCUSED} && ${SPELLING_STATUS} === ''`,
    );
    await sendKey(window, "Left", "CTRL");
    await sendKey(window, "Right");
    await until(
      page,
      "the squiggle at the caret announcing itself and the keyboard shortcut",
      `${FOCUSED} && getSelection()?.isCollapsed &&
       getSelection()?.anchorNode?.parentElement?.closest('.misspelled')?.textContent === 'teh' &&
       ${SPELLING_STATUS} === 'Misspelling: teh. Press F7 for suggestions.'`,
    );
    await sendKey(window, "F7");
    await until(
      page,
      "F7 selecting the typo and showing its correction in the menu",
      `${FOCUSED} && getSelection()?.toString() === 'teh' && ${SPELLING_STATUS} === '' &&
       document.querySelector('#spelling-menu:not([hidden]) [aria-selected="true"]')?.textContent === 'the'`,
    );
    await sendKey(window, "Return");
    await until(
      page,
      "Enter applying the correction, dismissing the menu and clearing the squiggle",
      `${FOCUSED} && document.querySelector('#spelling-menu')?.hidden &&
       !document.querySelector('.script-editor .misspelled') &&
       ${SPELLING_STATUS} === '' &&
       ${EDITOR}?.lastElementChild?.textContent === ${JSON.stringify(`${LAST_ACTION} She sees the train.`)}`,
    );
    console.log("Spelling: the caret exposed the typo; F7 selected it and Enter corrected it.");

    await sendKey(window, "End", "CTRL");
    await sendKey(window, "Return");
    await sendKey(window, "1", "CTRL");
    await typeFixture(window, NEW_HEADING);
    await until(
      page,
      "a new scene heading at the end of the script",
      `${FOCUSED} && ${PARAGRAPH} === ${JSON.stringify(NEW_HEADING)} &&
       [...document.querySelectorAll('.scene .hd')].at(-1)?.textContent === ${JSON.stringify(NEW_HEADING)}`,
    );
    await holds(
      page,
      "no empty-scene finding with the caret on the new heading, and the cue's finding still counted",
      `${COUNT} === '1' && !${EMPTY_SCENE_MARK}`,
    );
    await sendKey(window, "Return");
    await until(
      page,
      "the caret in a blank element below the new heading",
      `${FOCUSED} && ${EDITOR}?.lastElementChild?.textContent === '' &&
       ${EDITOR}.lastElementChild.contains(getSelection()?.anchorNode ?? null) &&
       ${EDITOR}.lastElementChild.previousElementSibling?.textContent === ${JSON.stringify(NEW_HEADING)}`,
    );
    await holds(
      page,
      "no empty-scene or blank-element finding while writing below the new heading",
      `${COUNT} === '1' && !${EMPTY_SCENE_MARK}`,
    );
    await sendKey(window, "Home", "CTRL");
    await until(
      page,
      "the empty scene and its blank element flagged, without an edit, once the caret is in another scene",
      `${FOCUSED} && ${PARAGRAPH} === ${JSON.stringify(FIRST_HEADING)} && ${COUNT} === '3' && ${EMPTY_SCENE_MARK}`,
    );
    const hiddenWhilePending = await page.evaluate<boolean>(`(() => {
      const view = tirView;
      const caret = view.state.selection;
      const endOfAction = view.state.doc.child(0).nodeSize + view.state.doc.child(1).nodeSize - 1;
      view.dispatch(view.state.tr.insertText(' Again.', endOfAction));
      const emptyHeadingEnd = view.state.doc.content.size - view.state.doc.lastChild.nodeSize - 1;
      view.dispatch(view.state.tr.setSelection(caret.constructor.create(view.state.doc, emptyHeadingEnd)));
      const hidden = ${COUNT} === '2' && !${EMPTY_SCENE_MARK};
      view.dispatch(view.state.tr.setSelection(caret.constructor.create(view.state.doc, caret.head)));
      return hidden;
    })()`);
    if (!hiddenWhilePending) {
      throw new Error("Expected the empty-scene finding to hide before the edit timer.");
    }
    await sendKey(window, "F8");
    await until(page, "F8 stopping at the cue first", `${FOCUSED} && ${PARAGRAPH} === 'MARA'`);
    await sendKey(window, "F8");
    await until(
      page,
      "F8 stopping at the empty scene's heading, whose finding then hides again",
      `${FOCUSED} && ${PARAGRAPH} === ${JSON.stringify(NEW_HEADING)} && ${COUNT} === '2' && !${EMPTY_SCENE_MARK}`,
    );
    await sendKey(window, "Down");
    await typeFixture(window, "Dark.");
    await until(
      page,
      "content typed under the new heading",
      `${FOCUSED} && ${EDITOR}?.lastElementChild?.textContent === 'Dark.'`,
    );
    await sendKey(window, "Home", "CTRL");
    await until(
      page,
      "no empty-scene finding once the scene has content and the caret is elsewhere",
      `${FOCUSED} && ${PARAGRAPH} === ${JSON.stringify(FIRST_HEADING)} && ${COUNT} === '1' && !${EMPTY_SCENE_MARK}`,
    );
    console.log(
      "Formatting: the scene being written was not flagged; another scene's caret restored it for F8, and content cleared it.",
    );
  } finally {
    page.close();
  }
}

const [argument, extra] = process.argv.slice(2);
if (!argument || extra !== undefined) {
  throw new Error("Usage: mise run editor-checking --prepare | mise run editor-checking <trial>");
}
if (argument === "--prepare") console.log(await prepare());
else await check(argument);
