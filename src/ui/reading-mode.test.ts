// @vitest-environment happy-dom

import { closeHistory, redo, undo, undoDepth } from "prosemirror-history";
import { AllSelection, type Command, TextSelection, type Transaction } from "prosemirror-state";
import { afterEach, describe, expect, it } from "vitest";
import { clippingFromFountain } from "../core/clipping.ts";
import { action, cue, dialogue, heading } from "../core/fixtures/scripts.ts";
import { type Element, newTitlePage } from "../core/model.ts";
import { DEFAULT_SETTINGS, type Settings } from "../core/settings.ts";
import { popupOf } from "./autocomplete.ts";
import { cut, deleteAcross, paste } from "./clipping-edits.ts";
import { FORMATS } from "./command-records.ts";
import { enter, setElementType, togglePageBreak } from "./commands.ts";
import { Desk } from "./desk.ts";
import { button, el } from "./dom.ts";
import { draftTexts } from "./draft-texts.ts";
import { textStart } from "./editor-harness.ts";
import { findNext, replaceAll, replaceMatch, setFindQuery } from "./find.ts";
import { findBar } from "./find-bar.ts";
import { pressEscape, pressKey, pressOnAButton } from "./fixtures/keys.ts";
import { inMountedEditors, laidOutEditor } from "./fixtures/mounted-editor.ts";
import { listedProject } from "./fixtures/projects.ts";
import { appStyles } from "./fixtures/stylesheets.ts";
import { settled } from "./fixtures/waits.ts";
import { formattingCheck } from "./formatting-check.ts";
import { type Place, Saver, savingPlugin } from "./saving.ts";
import { sceneSidebar } from "./sidebar.ts";
import { spellCheck } from "./spell-check.ts";
import { spellingMenu } from "./spelling.ts";
import { elementPicker, formatToolbar, historyToolbar } from "./toolbar.ts";
import {
  WritingWindow,
  type WritingWindowParts,
  type WritingWindowSide,
} from "./writing-window.ts";

inMountedEditors();

afterEach(() => {
  document.documentElement.classList.remove("reading");
});

const SCRIPT = [
  heading("INT. LAMP ROOM - NIGHT"),
  action("Rian on the glass."),
  cue("MARA"),
  dialogue("Light it."),
  action("She waits by the lamp."),
];

const MISSPELLED = "Rian";

const LAMP_ROOM: Place = { project: listedProject("Lamp Room"), file: "First Draft.tir" };

const BOLD = FORMATS.find(({ id }) => id === "bold")?.command as Command;

const typing: Command = (state, dispatch) => {
  dispatch?.(state.tr.insertText("x"));
  return true;
};

function transfer() {
  const data = new Map<string, string>();
  return {
    data,
    clearData: () => data.clear(),
    getData: (type: string) => data.get(type) ?? "",
    setData: (type: string, value: string) => data.set(type, value),
  };
}

const clipboardEvent = (type: string, clipboardData: ReturnType<typeof transfer>) =>
  Object.assign(new Event(type, { bubbles: true, cancelable: true }), {
    clipboardData,
    dataTransfer: clipboardData,
    clientX: 0,
    clientY: 0,
  });

function inputEvent(view: { dom: HTMLElement }, inputType: string, data: string | null) {
  const event = Object.assign(new Event("beforeinput", { bubbles: true, cancelable: true }), {
    inputType,
    data,
    dataTransfer: (() => {
      const pasted = transfer();
      pasted.setData("text/plain", "Pasted.");
      return pasted;
    })(),
    isComposing: false,
    getTargetRanges: () => [],
  });
  view.dom.dispatchEvent(event);
}

function deskOverAReadableScript(
  settings: Settings = DEFAULT_SETTINGS,
  elements: readonly Element[] = SCRIPT,
) {
  const part = (tag: "header" | "aside" | "div" | "section" | "main", id: string) => {
    const dom = el(tag);
    dom.id = id;
    return dom;
  };
  const topbar = part("header", "topbar");
  const barLeft = part("div", "bar-left");
  const barRight = part("div", "bar-right");
  const history = part("div", "history");
  const formats = part("div", "formats");
  const backToWriting = button("bar-button", "Back to writing");
  backToWriting.id = "back-to-writing";
  topbar.append(barLeft, history, formats, backToWriting, barRight);
  const banner = part("div", "sync-banner");
  banner.hidden = true;
  const sidebar = part("aside", "sidebar");
  const canvas = part("main", "canvas");
  const pages = part("div", "pages");
  const preview = part("section", "version-preview");
  preview.hidden = true;
  canvas.append(pages, preview);
  const toasts: string[] = [];
  const written: string[] = [];
  const saver = new Saver(
    {
      texts: async (script) => draftTexts(script),
      write: async (_place, texts) => {
        written.push(texts.draft);
      },
      reconcileCopy: async () => {},
      create: async () => LAMP_ROOM,
    },
    { state: () => {}, shown: () => {}, failed: () => {}, placed: () => {} },
  );
  const settingsSaved: Settings[] = [];
  const asked: string[] = [];
  const announced: string[] = [];
  const find = findBar(topbar, (text) => toasts.push(text));
  const spelling = spellCheck({
    checker: {
      check: async (checked) =>
        checked.map(({ text }) => {
          const start = text.indexOf(MISSPELLED);
          return start < 0 ? [] : [{ start, end: start + MISSPELLED.length, text: MISSPELLED }];
        }),
      suggest: async () => ["Rain"],
    },
    dictionary: { read: async () => [], add: async () => {} },
    canNavigate: () => true,
    showScript: () => {},
    toast: (text) => toasts.push(text),
    report: () => {},
    announce: (text) => announced.push(text),
  });
  const picker = part("div", "element-picker");
  const statusWork = part("div", "status-work");
  const statusRight = part("div", "status-right");
  statusRight.append(picker);
  const m = laidOutEditor(elements, {
    plugins: ({ projection, zoom, script, jump }) => [
      sceneSidebar(sidebar, projection, jump, () => {}).plugin,
      savingPlugin(saver),
      historyToolbar(history),
      formatToolbar(formats, () => {}),
      elementPicker(picker, () => {}),
      formattingCheck({
        bar: statusWork,
        script,
        projection,
        zoom,
        showScript: () => {},
        canNavigate: () => true,
        toast: (text) => toasts.push(text),
        announce: (text) => announced.push(text),
      }).plugin,
      find.plugin,
      spelling.plugin,
    ],
  });
  const { editor, view } = m;
  saver.show(LAMP_ROOM, newTitlePage(), view.state.doc);
  pages.append(m.frame);
  const statusBar = document.getElementById("statusbar") as HTMLElement;
  const statusLeft = part("div", "status-left");
  statusBar.append(statusLeft, statusWork, statusRight);
  document.body.prepend(topbar, banner, sidebar, canvas);
  const read = () => {
    if (view.isDestroyed) return;
    editor.startReading((reading) => desk.showReading(reading));
    view.focus();
  };
  const leave = () => {
    if (view.isDestroyed || !editor.reading) return;
    editor.stopReading();
    view.focus();
  };
  const routes = {
    toggleReading: () => (editor.reading ? leave() : read()),
    leaveReading: leave,
  };
  const desk: Desk = new Desk(
    editor,
    settings,
    {
      topbar,
      sidebar,
      statusBar,
      statusLeft,
      barLeft,
      barRight,
      pages,
      canvas,
      banner,
      preview,
      backToWriting,
    },
    {
      save: (next) => settingsSaved.push(next),
      focusScript: () => {
        if (!view.isDestroyed) view.focus();
      },
      enteredFocusMode: () => {},
      find: () => {
        if (!view.isDestroyed) find.open();
      },
      goToPage: () => asked.push("goToPage"),
      goToScene: () => asked.push("goToScene"),
      previousScene: () => asked.push("previousScene"),
      nextScene: () => asked.push("nextScene"),
      goBack: () => {
        asked.push("goBack");
        editor.goBack();
      },
      shortcuts: () => {},
      toggleReading: () => routes.toggleReading(),
      leaveReading: () => routes.leaveReading(),
      toast: (text) => toasts.push(text),
    },
  );
  const select = (anchor: number, head = anchor) =>
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, anchor, head)));
  const barButton = (name: string) =>
    barRight.querySelector(`[aria-label='${name}']`) as HTMLButtonElement;
  const findButton = barButton("Find and replace");
  const readingButton = barButton("Reading mode");
  const focusButton = barButton("Focus mode");
  return {
    m,
    view,
    editor,
    desk,
    topbar,
    history,
    formats,
    backToWriting,
    findButton,
    readingButton,
    focusButton,
    toasts,
    saver,
    written,
    settingsSaved,
    asked,
    announced,
    select,
    read,
    routes,
    copied() {
      const data = transfer();
      view.dom.dispatchEvent(clipboardEvent("copy", data));
      return Object.fromEntries(data.data);
    },
  };
}

async function withAnUndoAndARedoSaved(desk: ReturnType<typeof deskOverAReadableScript>) {
  const { view, saver, written } = desk;
  desk.select(view.state.doc.child(0).nodeSize + 1);
  view.dispatch(view.state.tr.insertText("Soft "));
  view.dispatch(closeHistory(view.state.tr));
  view.dispatch(view.state.tr.insertText("rain. "));
  undo(view.state, view.dispatch);
  expect(undoDepth(view.state)).toBe(1);
  expect(await saver.settle()).toBe(true);
  expect(written).toHaveLength(1);
  expect(saver.unsaved).toBe(false);
}

function unchangedFrom(desk: ReturnType<typeof deskOverAReadableScript>) {
  const { view, saver, written } = desk;
  const { doc, storedMarks } = view.state;
  const depth = undoDepth(view.state);
  const edits = saver.edits;
  const writes = written.length;
  return async () => {
    expect(view.state.doc).toBe(doc);
    expect(view.state.storedMarks).toBe(storedMarks);
    expect(undoDepth(view.state)).toBe(depth);
    expect(redo(view.state)).toBe(true);
    expect(saver.edits).toBe(edits);
    expect(saver.unsaved).toBe(false);
    expect(await saver.settle()).toBe(true);
    expect(written).toHaveLength(writes);
    expect(view.editable).toBe(false);
  };
}

const KEYS_THAT_WOULD_EDIT: readonly [string, KeyboardEventInit][] = [
  ["a typed letter", { key: "x" }],
  ["Enter", { key: "Enter" }],
  ["Ctrl+Enter", { key: "Enter", ctrlKey: true }],
  ["Tab", { key: "Tab" }],
  ["Backspace", { key: "Backspace" }],
  ["Delete", { key: "Delete" }],
  ["Ctrl+Backspace", { key: "Backspace", ctrlKey: true }],
  ["Ctrl+Z", { key: "z", ctrlKey: true }],
  ["Ctrl+Shift+Z", { key: "Z", ctrlKey: true, shiftKey: true }],
  ["Ctrl+Y", { key: "y", ctrlKey: true }],
  ["Ctrl+B", { key: "b", ctrlKey: true }],
  ["Ctrl+I", { key: "i", ctrlKey: true }],
  ["Ctrl+U", { key: "u", ctrlKey: true }],
  ["Ctrl+1", { key: "1", ctrlKey: true }],
  ["Ctrl+5", { key: "5", ctrlKey: true }],
  ["Ctrl+7", { key: "7", ctrlKey: true }],
  ["Ctrl+V", { key: "v", ctrlKey: true }],
  ["Shift+Insert", { key: "Insert", shiftKey: true }],
  ["Ctrl+X", { key: "x", ctrlKey: true }],
  ["F7", { key: "F7" }],
];

const CTRL_SHIFT_R: KeyboardEventInit = { key: "R", code: "KeyR", ctrlKey: true, shiftKey: true };
const CTRL_A: KeyboardEventInit = { key: "a", code: "KeyA", ctrlKey: true };

describe("editing while reading (brief, Look)", () => {
  it("refuses, at one point, each command that edits in writing, though the script can still be selected in", async () => {
    const desk = deskOverAReadableScript();
    const { view, editor, select } = desk;
    await withAnUndoAndARedoSaved(desk);
    const second = view.state.doc.child(0).nodeSize;
    const inSecond = (offset: number) => second + 1 + offset;
    const cueAt = second + view.state.doc.child(1).nodeSize + 1;
    view.dispatch(setFindQueryTransaction(view.state, MISSPELLED));
    const attempts: [string, () => void, Command][] = [
      ["typing", () => select(inSecond(4)), typing],
      ["undo", () => {}, undo],
      ["redo", () => {}, redo],
      ["Enter", () => select(inSecond(4)), enter],
      ["an element key", () => select(cueAt), setElementType("action")],
      ["a format over a selection", () => select(inSecond(0), inSecond(4)), BOLD],
      ["a format at the caret", () => select(inSecond(4)), BOLD],
      ["a forced page break", () => select(inSecond(4)), togglePageBreak],
      ["paste", () => select(inSecond(4)), paste(clippingFromFountain("Pasted."))],
      ["cut", () => select(inSecond(0), inSecond(4)), cut],
      ["deleting across elements", () => select(inSecond(2), cueAt + 2), deleteAcross],
      ["Replace", () => findNext(view.state, view.dispatch), replaceMatch("Rain")],
      ["Replace all", () => {}, replaceAll("Rain")],
    ];
    for (const [name, place, command] of attempts) {
      place();
      let edit: Transaction | undefined;
      command(view.state, (tr) => {
        edit = tr;
      });
      expect(edit?.docChanged || edit?.storedMarksSet, name).toBe(true);
    }
    select(inSecond(4));
    desk.read();
    const unchanged = unchangedFrom(desk);
    const { doc } = view.state;
    for (const [name, place, command] of attempts) {
      place();
      command(view.state, view.dispatch);
      expect(view.state.doc, name).toBe(doc);
    }
    select(inSecond(4));
    await unchanged();
    expect(editor.reading).toBe(true);
  });

  it("leaves the script, history and saves as they were after keys, input events, clipboard events and toolbar and Find buttons, in the script and from a bar's button", async () => {
    const desk = deskOverAReadableScript();
    const { view, findButton, history, formats, topbar } = desk;
    await withAnUndoAndARedoSaved(desk);
    desk.select(view.state.doc.child(0).nodeSize + 2, view.state.doc.child(0).nodeSize + 6);
    desk.read();
    const unchanged = unchangedFrom(desk);
    const { doc } = view.state;
    for (const target of [view.dom, findButton]) {
      for (const [name, init] of KEYS_THAT_WOULD_EDIT) {
        target.focus();
        pressKey(init, target);
        expect(view.state.doc, `${name} on ${target.className}`).toBe(doc);
      }
    }
    for (const [inputType, data] of [
      ["insertText", "x"],
      ["insertReplacementText", "x"],
      ["deleteContentBackward", null],
      ["deleteContentForward", null],
      ["deleteWordBackward", null],
      ["insertParagraph", null],
      ["insertFromPaste", null],
      ["insertFromDrop", null],
    ] as const) {
      inputEvent(view, inputType, data);
    }
    const pasted = transfer();
    pasted.setData("text/plain", "Pasted.");
    view.dom.dispatchEvent(new MouseEvent("mouseup", { bubbles: true, button: 1 }));
    inputEvent(view, "insertFromPaste", null);
    for (const type of ["paste", "cut", "drop"]) {
      view.dom.dispatchEvent(clipboardEvent(type, pasted));
    }
    for (const step of history.querySelectorAll("button")) step.click();
    for (const format of formats.querySelectorAll("button")) format.click();
    pressKey({ key: "f", ctrlKey: true }, view.dom);
    const query = topbar.querySelector(".find-bar input") as HTMLInputElement;
    expect(document.activeElement).toBe(query);
    query.value = MISSPELLED;
    query.dispatchEvent(new InputEvent("input", { bubbles: true }));
    pressKey({ key: "Enter" }, query);
    const replacement = topbar.querySelector("#find-replacement input") as HTMLInputElement;
    replacement.value = "Rain";
    pressKey({ key: "Enter" }, replacement);
    for (const name of ["Replace", "Replace all"]) {
      const control = [...topbar.querySelectorAll<HTMLButtonElement>(".find-bar button")].find(
        (each) => each.textContent === name,
      );
      control?.click();
    }
    await settled();
    expect(spellingMenu(view.state)).toBeNull();
    expect(desk.toasts.filter((text) => text.startsWith("Replaced"))).toEqual([]);
    await unchanged();
  });

  it("copies what writing copies, from a selection and after Ctrl+A in the script or on a bar's button", () => {
    const desk = deskOverAReadableScript();
    const { view, findButton } = desk;
    const second = view.state.doc.child(0).nodeSize;
    desk.select(second + 2, second + 30);
    const selectionCopied = desk.copied();
    view.focus();
    expect(pressKey(CTRL_A, view.dom).defaultPrevented).toBe(true);
    expect(view.state.selection).toBeInstanceOf(AllSelection);
    const allCopied = desk.copied();
    desk.select(second + 2);
    desk.read();
    desk.select(second + 2, second + 30);
    expect(desk.copied()).toEqual(selectionCopied);
    desk.select(second + 2);
    expect(pressKey(CTRL_A, view.dom).defaultPrevented).toBe(true);
    expect(view.state.selection).toBeInstanceOf(AllSelection);
    expect(desk.copied()).toEqual(allCopied);
    desk.select(second + 2);
    findButton.focus();
    expect(pressKey(CTRL_A, findButton).defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(view.dom);
    expect(view.state.selection).toBeInstanceOf(AllSelection);
    expect(Object.keys(allCopied)).toContain("text/plain");
  });
});

function setFindQueryTransaction(state: Parameters<Command>[0], text: string): Transaction {
  let found: Transaction | undefined;
  setFindQuery({ text, matchCase: false, wholeWord: false })(state, (tr) => {
    found = tr;
  });
  return found as Transaction;
}

describe("entering and leaving reading mode (brief, Look)", () => {
  it("toggles with Ctrl+Shift+R from the script, a bar's button and a field, showing Back to writing in the tools' place", () => {
    const desk = deskOverAReadableScript();
    const { view, editor, findButton, focusButton, topbar } = desk;
    const html = document.documentElement;
    expect(pressKey(CTRL_SHIFT_R, view.dom).defaultPrevented).toBe(true);
    expect(editor.reading).toBe(true);
    expect(html.classList.contains("reading")).toBe(true);
    expect(focusButton.getAttribute("aria-disabled")).toBe("true");
    pressKey(CTRL_SHIFT_R, findButton);
    expect(editor.reading).toBe(false);
    expect(html.classList.contains("reading")).toBe(false);
    expect(focusButton.hasAttribute("aria-disabled")).toBe(false);
    pressKey({ key: "f", ctrlKey: true }, view.dom);
    const query = topbar.querySelector(".find-bar input") as HTMLInputElement;
    expect(document.activeElement).toBe(query);
    pressKey(CTRL_SHIFT_R, query);
    expect(editor.reading).toBe(true);
    pressKey(CTRL_SHIFT_R, query);
    expect(editor.reading).toBe(false);
  });

  it("closes an element list and Format menu opened by pointer on entering, as their buttons hide", () => {
    const { editor, desk } = deskOverAReadableScript();
    const menus = ["element-menu", "format-menu"].map((id) => {
      const trigger = document.querySelector(`[aria-controls="${id}"]`) as HTMLButtonElement;
      trigger.dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 1 }));
      return { trigger, menu: document.getElementById(id) as HTMLElement };
    });
    for (const { trigger, menu } of menus) {
      expect(menu.hidden, menu.id).toBe(false);
      expect(trigger.getAttribute("aria-expanded"), menu.id).toBe("true");
    }
    editor.startReading((reading) => desk.showReading(reading));
    for (const { trigger, menu } of menus) {
      expect(menu.hidden, menu.id).toBe(true);
      expect(trigger.getAttribute("aria-expanded"), menu.id).toBe("false");
    }
  });

  it("leaves by Esc once Find has closed, by Esc or a click on Back to writing, and by a second Esc from a bar", () => {
    const desk = deskOverAReadableScript();
    const { view, editor, topbar, backToWriting, findButton } = desk;
    desk.read();
    pressKey({ key: "f", ctrlKey: true }, view.dom);
    const query = topbar.querySelector(".find-bar input") as HTMLInputElement;
    pressEscape(query);
    expect(editor.reading).toBe(true);
    expect(document.activeElement).toBe(view.dom);
    expect(pressEscape(view.dom).defaultPrevented).toBe(true);
    expect(editor.reading).toBe(false);
    expect(view.editable).toBe(true);
    desk.read();
    backToWriting.focus();
    pressEscape(backToWriting);
    expect(editor.reading).toBe(false);
    desk.read();
    backToWriting.click();
    expect(editor.reading).toBe(false);
    desk.read();
    findButton.focus();
    pressEscape(findButton);
    expect(editor.reading).toBe(true);
    expect(document.activeElement).toBe(view.dom);
    pressEscape(view.dom);
    expect(editor.reading).toBe(false);
  });

  it("shows both bars over Focus mode without changing it, refuses Focus mode, and returns to it on leaving", () => {
    const desk = deskOverAReadableScript({ ...DEFAULT_SETTINGS, focus: true });
    const { view, editor, desk: shown, focusButton, settingsSaved } = desk;
    const { body } = document;
    expect(body.classList.contains("focus")).toBe(true);
    desk.read();
    expect(body.classList.contains("focus")).toBe(false);
    focusButton.click();
    expect(body.classList.contains("focus")).toBe(false);
    pressKey({ key: "F", ctrlKey: true, shiftKey: true }, view.dom);
    expect(shown.settings.focus).toBe(true);
    expect(settingsSaved).toEqual([]);
    pressEscape(view.dom);
    expect(editor.reading).toBe(false);
    expect(body.classList.contains("focus")).toBe(true);
    pressEscape(view.dom);
    expect(shown.settings.focus).toBe(false);
  });

  it("jumps from a speech while reading and returns by Alt+Left without moving the review", () => {
    const { m, editor, view, read } = deskOverAReadableScript(DEFAULT_SETTINGS, [
      ...SCRIPT,
      cue("MARA"),
      dialogue("Again."),
    ]);
    m.scrollsAsLaidOut(64, () => 1300);
    read();
    scrollTo(133, 40);
    const head = view.state.selection.head;
    const button = (selector: string) => document.querySelector(selector) as HTMLButtonElement;
    button(".show-dialogue").click();
    button(".speaker").click();
    pressOnAButton(button("li:last-child .speech"), "Enter");
    expect(view.state.selection.head).toBe(textStart(view.state.doc, 5));
    expect(view.hasFocus()).toBe(true);
    pressKey({ key: "ArrowLeft", altKey: true }, view.dom);
    expect([view.state.selection.head, scrollX, scrollY]).toEqual([head, 133, 40]);
    expect(button(".speech[aria-current]").textContent).toContain("Again.");
    expect(editor.reading).toBe(true);
  });

  it("sends Find, Go to page, Go to scene, scene jumps and Go back from the reading script", () => {
    const desk = deskOverAReadableScript();
    const { view, asked, topbar } = desk;
    desk.read();
    for (const init of [
      { key: "g", ctrlKey: true },
      { key: "G", ctrlKey: true, shiftKey: true },
      { key: "ArrowUp", altKey: true },
      { key: "ArrowDown", altKey: true },
      { key: "ArrowLeft", altKey: true },
    ]) {
      view.focus();
      expect(pressKey(init, view.dom).defaultPrevented, init.key).toBe(true);
    }
    expect(asked).toEqual(["goToPage", "goToScene", "previousScene", "nextScene", "goBack"]);
    pressKey({ key: "f", ctrlKey: true }, view.dom);
    expect(document.activeElement).toBe(topbar.querySelector(".find-bar input"));
  });
});

describe("the header's Reading mode button (brief, Look)", () => {
  function throughTheWindow(desk: ReturnType<typeof deskOverAReadableScript>) {
    const holds = { dialog: false, sheet: false, projects: false };
    const parts = {
      editor: desk.editor,
      findings: { goTo: () => false },
      titlePage: { close: () => false, focus: () => false, setEditable: () => {} },
      preview: {
        open: () => {},
        close: () => false,
        focus: () => false,
        withdraw: () => {},
        setEditable: () => {},
      },
      title: el("strong"),
      toProjects: button(),
      regions: [],
      saver: desk.saver,
      places: { keep: () => {}, restoredFor: () => null },
      desk: desk.desk,
      draftMenu: {
        get dialogOpen() {
          return holds.dialog;
        },
        withdraw: () => {},
      },
      exportMenu: { dialogOpen: false, withdraw: () => {} },
      projects: {},
      screen: {
        get shown() {
          return holds.projects;
        },
        dialogOpen: false,
        setEditable: () => {},
      },
      backupPanel: { dialogOpen: false, close: () => {} },
      shortcuts: {
        get open() {
          return holds.sheet;
        },
      },
    };
    const side = {
      readVersion: () => new Promise<string>(() => {}),
      wakeSync: () => {},
    };
    const writing = new WritingWindow(
      parts as unknown as WritingWindowParts,
      side as unknown as WritingWindowSide,
    );
    desk.routes.toggleReading = () => {
      if (!desk.view.isDestroyed) writing.toggleReading();
    };
    desk.routes.leaveReading = () => {
      if (!desk.view.isDestroyed) writing.leaveReading();
    };
    return { writing, holds };
  }

  const PRESSES: readonly [string, (reading: HTMLButtonElement) => void][] = [
    ["a click", (reading) => reading.click()],
    ["Enter", (reading) => pressOnAButton(reading, "Enter")],
    ["Space", (reading) => pressOnAButton(reading, " ")],
  ];

  it("enters and leaves by pointer, Enter and Space, giving back the caret and leaving the script as it was", () => {
    const desk = deskOverAReadableScript();
    const { view, editor, readingButton, focusButton, select, written } = desk;
    throughTheWindow(desk);
    const caret = view.state.doc.child(0).nodeSize + 4;
    select(caret);
    const { doc } = view.state;
    for (const [entering, enter] of PRESSES) {
      for (const [leaving, leave] of PRESSES) {
        const by = `${entering}, then ${leaving}`;
        enter(readingButton);
        expect(editor.reading, by).toBe(true);
        expect(document.documentElement.classList.contains("reading"), by).toBe(true);
        expect(readingButton.getAttribute("aria-pressed"), by).toBe("true");
        expect(focusButton.getAttribute("aria-disabled"), by).toBe("true");
        expect(document.activeElement, by).toBe(view.dom);
        leave(readingButton);
        expect(editor.reading, by).toBe(false);
        expect(readingButton.getAttribute("aria-pressed"), by).toBe("false");
        expect(view.editable, by).toBe(true);
        expect(document.activeElement, by).toBe(view.dom);
        expect(view.state.selection.head, by).toBe(caret);
      }
    }
    expect(view.state.doc).toBe(doc);
    expect(written).toEqual([]);
  });

  it("neither enters nor leaves, nor does Ctrl+Shift+R on it, while a dialog, the shortcut sheet, Projects, a close or a draft action holds the window", () => {
    const desk = deskOverAReadableScript();
    const { editor, readingButton } = desk;
    const { writing, holds } = throughTheWindow(desk);
    const pressedThrough = (hold: () => void, release: () => void, reading: boolean) => {
      for (const [name, press] of [
        ...PRESSES,
        ["Ctrl+Shift+R", (on: HTMLButtonElement) => pressKey(CTRL_SHIFT_R, on)] as const,
      ]) {
        hold();
        press(readingButton);
        expect(editor.reading, name).toBe(reading);
        release();
      }
    };
    for (const reading of [false, true]) {
      if (reading) readingButton.click();
      expect(editor.reading).toBe(reading);
      for (const hold of ["dialog", "sheet", "projects"] as const) {
        pressedThrough(
          () => {
            holds[hold] = true;
          },
          () => {
            holds[hold] = false;
          },
          reading,
        );
      }
      pressedThrough(
        () => writing.closingChanged(true),
        () => writing.closingChanged(false),
        reading,
      );
    }
    writing.previewVersion({ listing: 0, index: 0, label: "Dec 14, 3:42 PM", date: 0 });
    pressedThrough(
      () => {},
      () => {},
      true,
    );
    expect(readingButton.getAttribute("aria-pressed")).toBe("true");
  });
});

const AIDED = [
  heading("INT. LAMP ROOM - NIGHT"),
  action("Rian on the glass."),
  cue("MARA"),
  action("She waits."),
  cue("TEO"),
  dialogue("Light it now. ".repeat(300).trim()),
  action("The bell rings.", { pageBreakBefore: true }),
];

describe("the writing aids while reading (brief, Look)", () => {
  const styles = appStyles("script.css", "status-bar.css");
  const one = (selector: string) => document.querySelector(selector) as HTMLElement;

  it("hide the spelling underline and status and the formatting and forced-break marks, and the formatting count in its place, but keep continuations and page numbers, until reading ends", async () => {
    const desk = deskOverAReadableScript(DEFAULT_SETTINGS, AIDED);
    await settled();
    const squiggle = one(".script-editor .misspelled");
    const marks = [
      ".formatting-marks .finding-mark",
      ".break-marks .break-mark",
      ".spelling-status",
    ];
    const count = one(".formatting-count");
    const sheets = one(".sheets");
    const furniture = [...sheets.querySelectorAll(".page-number, .printed")];
    expect(squiggle.textContent).toBe(MISSPELLED);
    expect(count.textContent).toBe("1");
    expect(furniture.map(({ textContent }) => textContent)).toEqual(
      expect.arrayContaining(["2.", "3.", "(MORE)", "TEO (CONT’D)"]),
    );
    const printed = sheets.innerHTML;
    const shown = () => ({
      underline: styles.declared(squiggle, "text-decoration"),
      marks: marks.map((selector) => styles.shown(one(selector))),
      count: styles.shown(count),
      furniture: [...new Set(furniture.map((dom) => styles.shown(dom)))],
    });
    const writing = shown();
    expect(writing).toEqual({
      underline: ["underline wavy var(--spell)"],
      marks: ["shown", "shown", "shown"],
      count: "shown",
      furniture: ["shown"],
    });
    desk.read();
    expect(shown()).toEqual({
      underline: [],
      marks: ["gone", "gone", "gone"],
      count: "hidden in its place",
      furniture: ["shown"],
    });
    expect(sheets.innerHTML).toBe(printed);
    desk.routes.leaveReading();
    expect(shown()).toEqual(writing);
    expect(sheets.innerHTML).toBe(printed);
  });

  it("announces no misspelling at a collapsed selection while reading, and does again once writing", async () => {
    const desk = deskOverAReadableScript(DEFAULT_SETTINGS, AIDED);
    const { view, select, announced } = desk;
    await settled();
    const inTheMisspelling = textStart(view.state.doc, 1) + 2;
    desk.read();
    select(inTheMisspelling);
    expect(announced).toEqual([]);
    expect(one(".spelling-status").textContent).toBe("");
    desk.routes.leaveReading();
    select(inTheMisspelling);
    expect(announced).toEqual([`Misspelling: ${MISSPELLED}. Press F7 for suggestions.`]);
  });

  it("close the suggestion and spelling lists on entering, keep them closed by keys and pointer, and let them open again after", async () => {
    const desk = deskOverAReadableScript(DEFAULT_SETTINGS, AIDED);
    const { view, select } = desk;
    await settled();
    const misspelling = textStart(view.state.doc, 1);
    view.posAtCoords = () => ({ pos: misspelling + 2, inside: 0, affinity: 0 });
    const rightClick = async () => {
      one(".script-editor .misspelled").dispatchEvent(
        new MouseEvent("contextmenu", { bubbles: true, cancelable: true }),
      );
      await settled();
    };
    const pressF7 = async () => {
      select(misspelling);
      pressKey({ key: "F7" }, view.dom);
      await settled();
    };
    const lists = () => ({
      spelling: !!spellingMenu(view.state),
      suggestions: !!popupOf(view.state),
    });
    await pressF7();
    expect(lists()).toEqual({ spelling: true, suggestions: false });
    desk.read();
    expect(lists()).toEqual({ spelling: false, suggestions: false });
    desk.routes.leaveReading();
    const teo = textStart(view.state.doc, 4);
    select(teo, teo + 3);
    view.dispatch(view.state.tr.insertText("M"));
    expect(lists()).toEqual({ spelling: false, suggestions: true });
    desk.read();
    expect(lists()).toEqual({ spelling: false, suggestions: false });
    await pressF7();
    await rightClick();
    expect(lists()).toEqual({ spelling: false, suggestions: false });
    desk.routes.leaveReading();
    view.dispatch(view.state.tr.insertText("A"));
    expect(lists()).toEqual({ spelling: false, suggestions: true });
    await rightClick();
    expect(lists()).toEqual({ spelling: true, suggestions: false });
  });
});
