// @vitest-environment happy-dom

import { closeHistory, redo, undo, undoDepth } from "prosemirror-history";
import { AllSelection, type Command, TextSelection, type Transaction } from "prosemirror-state";
import { afterEach, describe, expect, it, vi } from "vitest";
import { clippingFromFountain } from "../core/clipping.ts";
import { action, cue, dialogue, heading } from "../core/fixtures/scripts.ts";
import { type Element, newTitlePage } from "../core/model.ts";
import type { Scene } from "../core/script-map.ts";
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
import { fromIndex } from "./fixtures/index-markup.ts";
import { pressEscape, pressKey, pressOnAButton } from "./fixtures/keys.ts";
import { caretAt, inMountedEditors, laidOutEditor } from "./fixtures/mounted-editor.ts";
import { listedProject } from "./fixtures/projects.ts";
import { appStyles } from "./fixtures/stylesheets.ts";
import { settled } from "./fixtures/waits.ts";
import { formattingCheck } from "./formatting-check.ts";
import { forgetLanding } from "./landing.ts";
import { spotTop } from "./projection.ts";
import { type Place, Saver, savingPlugin } from "./saving.ts";
import { sceneSidebar } from "./sidebar.ts";
import { spellCheck } from "./spell-check.ts";
import { spellingMenu } from "./spelling.ts";
import { TitlePageView } from "./title-page.ts";
import { elementPicker, formatToolbar, historyToolbar } from "./toolbar.ts";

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
  const announced: string[] = [];
  let checks = 0;
  let openFind: () => void;
  const spelling = spellCheck({
    checker: {
      check: async (checked) => {
        checks++;
        return checked.map(({ text }) => {
          const start = text.indexOf(MISSPELLED);
          return start < 0 ? [] : [{ start, end: start + MISSPELLED.length, text: MISSPELLED }];
        });
      },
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
    plugins: ({ projection, zoom, script, jump, inView }) => {
      const find = findBar(topbar, (text) => toasts.push(text), projection, inView);
      openFind = find.open;
      return [
        sceneSidebar(
          sidebar,
          projection,
          jump,
          () => {},
          (text) => toasts.push(text),
          inView,
        ).plugin,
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
      ];
    },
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
      enteredFocusMode: () => forgetLanding(view),
      find: () => {
        if (!view.isDestroyed) openFind();
      },
      goToPage: () => {},
      goToScene: () => {},
      previousScene: () => {},
      nextScene: () => {},
      goBack: () => editor.goBack(),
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
    announced,
    checks: () => checks,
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

const CTRL_A: KeyboardEventInit = { key: "a", code: "KeyA", ctrlKey: true };

describe("editing while reading or held (brief, Look; architecture, Saving and opening)", () => {
  it.each([
    ["while reading", true],
    ["while Tir holds the script", false],
  ])(
    "refuses, at one point, each command that edits in writing %s, though the script can still be selected in",
    async (_, reading) => {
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
      if (reading) desk.read();
      else editor.setWritable(false);
      const unchanged = unchangedFrom(desk);
      const { doc } = view.state;
      for (const [name, place, command] of attempts) {
        place();
        command(view.state, view.dispatch);
        expect(view.state.doc, name).toBe(doc);
      }
      select(inSecond(4));
      await unchanged();
      expect(editor.reading).toBe(reading);
    },
  );

  it("while Tir holds the script, writes nothing from a suggestion, input events, paste or middle click, until the hold ends", async () => {
    const desk = deskOverAReadableScript(DEFAULT_SETTINGS, [
      ...SCRIPT,
      cue("TEO"),
      dialogue("Now."),
    ]);
    const { view, editor, saver, written, select } = desk;
    const teo = textStart(view.state.doc, 5);
    select(teo, teo + 3);
    view.dispatch(view.state.tr.insertText("M"));
    expect(popupOf(view.state)).not.toBeNull();
    expect(await saver.settle()).toBe(true);
    const suggestion = () =>
      document
        .querySelector("#completion [data-index='0']")
        ?.firstElementChild?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    editor.setWritable(false);
    const { doc, storedMarks } = view.state;
    const depth = undoDepth(view.state);
    const { edits } = saver;
    const writes = written.length;
    suggestion();
    for (const [inputType, data] of [
      ["insertText", "x"],
      ["deleteContentBackward", null],
      ["insertParagraph", null],
    ] as const) {
      inputEvent(view, inputType, data);
    }
    const clipboardData = transfer();
    clipboardData.setData("text/plain", "Pasted.");
    view.dom.dispatchEvent(clipboardEvent("paste", clipboardData));
    view.dom.dispatchEvent(new MouseEvent("mouseup", { bubbles: true, button: 1 }));
    inputEvent(view, "insertFromPaste", null);
    expect(view.state.doc).toBe(doc);
    expect(view.state.storedMarks).toBe(storedMarks);
    expect(undoDepth(view.state)).toBe(depth);
    expect(saver.edits).toBe(edits);
    expect(await saver.settle()).toBe(true);
    expect(written).toHaveLength(writes);
    editor.setWritable(true);
    suggestion();
    expect(view.state.doc.child(5).textContent).toBe("MARA");
    expect(undoDepth(view.state)).toBe(depth + 1);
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
    query.value = "lamp";
    query.dispatchEvent(new InputEvent("input", { bubbles: true }));
    const scope = topbar.querySelector(".find-scope") as HTMLButtonElement;
    scope.click();
    const action = [...topbar.querySelectorAll<HTMLButtonElement>("#find-scope-menu button")].find(
      (item) => item.textContent === "Action",
    );
    action?.click();
    pressKey({ key: "Enter" }, query);
    expect(topbar.querySelector(".find-count")?.textContent).toBe("1 of 1");
    expect(view.state.selection.$from.index(0)).toBe(4);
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

  it("adds no bookmark by key in the script or from a bar's button, and says to go back to writing", () => {
    const desk = deskOverAReadableScript();
    const { view, findButton } = desk;
    desk.select(view.state.doc.child(0).nodeSize + 2);
    desk.read();
    const { doc } = view.state;
    for (const target of [view.dom, findButton]) {
      target.focus();
      pressKey({ key: "B", code: "KeyB", keyCode: 66, ctrlKey: true, shiftKey: true }, target);
      expect(view.state.doc).toBe(doc);
    }
    expect(desk.toasts).toEqual([
      "To add a bookmark, go back to writing first.",
      "To add a bookmark, go back to writing first.",
    ]);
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
  it("shows Back to writing in place of the tools and the element picker, and hides Find's replacement, until reading ends", () => {
    const styles = appStyles("top-bar.css", "find-bar.css");
    const desk = deskOverAReadableScript();
    const { view, topbar, backToWriting } = desk;
    const tools = el("div");
    tools.id = "tools";
    topbar.append(tools);
    pressKey({ key: "f", ctrlKey: true }, view.dom);
    const expand = topbar.querySelector(".find-expand") as HTMLButtonElement;
    expand.click();
    const controls = () =>
      [
        backToWriting,
        tools,
        document.getElementById("element-picker") as HTMLElement,
        expand,
        document.getElementById("find-replacement") as HTMLElement,
      ].map((dom) => styles.shown(dom));
    const writing = controls();
    expect(writing).toEqual(["gone", "shown", "shown", "shown", "shown"]);
    desk.read();
    expect(controls()).toEqual(["shown", "gone", "gone", "gone", "gone"]);
    desk.routes.leaveReading();
    expect(controls()).toEqual(writing);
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

  it("leaves by Esc only once Find has closed, then Focus mode by the next Esc", () => {
    const desk = deskOverAReadableScript({ ...DEFAULT_SETTINGS, focus: true });
    const { view, editor, topbar, desk: shown } = desk;
    desk.read();
    pressKey({ key: "f", ctrlKey: true }, view.dom);
    const query = topbar.querySelector(".find-bar input") as HTMLInputElement;
    pressEscape(query);
    expect(editor.reading).toBe(true);
    expect(document.activeElement).toBe(view.dom);
    expect(pressEscape(view.dom).defaultPrevented).toBe(true);
    expect(editor.reading).toBe(false);
    expect(document.body.classList.contains("focus")).toBe(true);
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

  it("pins Find to the scene in view while reading and resets on opening another draft", () => {
    const { m, editor, view, read, topbar, findButton } = deskOverAReadableScript(
      DEFAULT_SETTINGS,
      [...SCRIPT, heading("EXT. LAMP ROOM - NIGHT", { pageBreakBefore: true }), action("A lamp.")],
    );
    m.scrollsAsLaidOut(64, () => 1000);
    read();
    scrollTo(0, spotTop(m.projection.map.scenes[1] as Scene) + 64);
    findButton.click();
    const query = topbar.querySelector(".find-bar input") as HTMLInputElement;
    const scope = topbar.querySelector(".find-scope") as HTMLButtonElement;
    scope.click();
    const scene = [...topbar.querySelectorAll<HTMLButtonElement>("#find-scope-menu button")].find(
      (item) => item.textContent === "Current scene",
    );
    scene?.click();
    query.value = "lamp";
    query.dispatchEvent(new Event("input"));
    pressKey({ key: "Enter" }, query);
    expect(topbar.querySelector(".find-count")?.textContent).toBe("2 of 2");
    expect(view.state.selection.$from.parent.textContent).toBe("A lamp.");
    const { doc } = view.state;
    pressKey({ key: "Enter" }, topbar.querySelector("#find-replacement input") as HTMLInputElement);
    expect(view.state.doc).toBe(doc);
    editor.open(SCRIPT);
    expect((topbar.querySelector(".find-bar") as HTMLElement).hidden).toBe(true);
    findButton.click();
    expect(scope.textContent).toBe("Entire script");
    expect(topbar.querySelector(".find-count")?.textContent).toBe("1 of 2");
  });

  it("finds the speech in the scene at the top of the script in view, not the selection's, and jumps from it with a Go back stop", () => {
    const { m, editor, view, read } = deskOverAReadableScript(DEFAULT_SETTINGS, [
      ...SCRIPT,
      heading("INT. STAIRS - NIGHT", { pageBreakBefore: true }),
      cue("MARA"),
      dialogue("Up."),
      heading("INT. GALLERY - NIGHT", { pageBreakBefore: true }),
      action("Wind."),
      cue("MARA"),
      dialogue("Out."),
    ]);
    m.scrollsAsLaidOut(64, () => 1000);
    read();
    const gallery = m.projection.map.scenes[2] as Scene;
    scrollTo(0, spotTop(gallery) + 64);
    const head = view.state.selection.head;
    const button = (selector: string) => document.querySelector(selector) as HTMLButtonElement;
    button(".show-dialogue").click();
    button(".speaker").click();
    expect(button(".speech[aria-current]").textContent).toContain("Light it.");
    pressOnAButton(button(".locate-speech"), "Enter");
    const located = button(".speech[aria-current]");
    expect(located.textContent).toContain("Out.");
    expect(document.activeElement).toBe(located);
    expect([view.state.selection.head, scrollY]).toEqual([head, spotTop(gallery) + 64]);
    pressOnAButton(located, "Enter");
    expect(view.state.selection.head).toBe(textStart(view.state.doc, 10));
    pressKey({ key: "ArrowLeft", altKey: true }, view.dom);
    expect(view.state.selection.head).toBe(head);
    expect(button(".speech[aria-current]").textContent).toContain("Out.");
    expect(editor.reading).toBe(true);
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

it("opens an unplaced script at its start, not anchored to the last fixed step", () => {
  vi.stubGlobal("innerWidth", 1100);
  const { desk, m } = deskOverAReadableScript({ ...DEFAULT_SETTINGS, fit: "width" }, AIDED);
  expect(m.zoom()).toBe(1.29);
  expect(scrollY).toBe(0);
  desk.set({ fit: null });
});

describe.each(["width", "page"] as const)("resizing under Fit %s", (fit) => {
  it("keeps the first match clear of Find with its extra desk in use", () => {
    vi.stubGlobal("innerWidth", 586);
    vi.stubGlobal("innerHeight", 240);
    const { m, desk, findButton, view } = deskOverAReadableScript(
      { ...DEFAULT_SETTINGS, fit },
      AIDED,
    );
    const pages = document.getElementById("pages") as HTMLElement;
    const extra = () => Number.parseFloat(pages.style.getPropertyValue("--find-space")) || 0;
    const top = () => 24 + extra() - scrollY;
    m.frame.getBoundingClientRect = () => new DOMRect(0, top(), 0, 0);
    const match = () => new DOMRect(200, top() + 96 * m.zoom(), 30, 16 * m.zoom());
    view.coordsAtPos = () => match();
    const status = document.getElementById("statusbar") as HTMLElement;
    status.getBoundingClientRect = () => new DOMRect(0, innerHeight - 30, innerWidth, 30);
    vi.stubGlobal("scrollBy", (_x: number, y: number) => scrollTo(0, Math.max(0, scrollY + y)));
    vi.spyOn(globalThis.Element.prototype, "getBoundingClientRect").mockImplementation(function (
      this: globalThis.Element,
    ) {
      if (this.classList.contains("find-current")) return match();
      if (this.classList.contains("find-bar")) return new DOMRect(10, 62, 470, 130);
      return new DOMRect();
    });
    findButton.click();
    view.dispatch(setFindQueryTransaction(view.state, "LAMP ROOM"));
    findNext(view.state, view.dispatch);
    expect(extra()).toBeGreaterThan(0);
    expect(match().top).toBe(196);
    vi.stubGlobal("innerWidth", 720);
    vi.stubGlobal("innerHeight", 800);
    window.dispatchEvent(new Event("resize"));
    expect(m.zoom()).toBe(fit === "width" ? 0.82 : 0.71);
    expect(match().top).toBeCloseTo(196, 0);
    pressEscape();
    expect(extra()).toBe(0);
    desk.set({ fit: null });
  });

  it("keeps the middle of the script behind the title page and leaves breaks alone", () => {
    vi.stubGlobal("innerWidth", 860);
    vi.stubGlobal("innerHeight", 1104);
    const { m, editor, desk } = deskOverAReadableScript({ ...DEFAULT_SETTINGS, fit }, AIDED);
    const pages = document.getElementById("pages") as HTMLElement;
    const breaks = m.paragraphs();
    const sheets = m.script.querySelector(".sheets") as HTMLElement;
    const printed = sheets.innerHTML;
    m.scrollsAsLaidOut(24, () => 1000);
    scrollTo(0, 1024);
    m.caretAt(caretAt(400, -200));
    const root = fromIndex("#title-page");
    document.body.append(root, fromIndex("#title-page-row"), fromIndex("#back-to-script"));
    const cover = new TitlePageView(
      root,
      pages,
      () => {},
      () => {},
      () => editor.rememberPlace(),
      () => {},
    );
    cover.open();
    vi.stubGlobal("innerWidth", 720);
    vi.stubGlobal("innerHeight", 800);
    window.dispatchEvent(new Event("resize"));
    const scale = fit === "width" ? 0.82 : 0.71;
    expect(m.zoom()).toBe(scale);
    scrollTo(0, 0);
    cover.close();
    expect(m.frame.getBoundingClientRect().top + 1335 * scale).toBeCloseTo(335, 0);
    expect(m.paragraphs()).toEqual(breaks);
    expect(sheets.innerHTML).toBe(printed);
    desk.set({ fit: null });
  });
});

describe("the writing aids in Focus mode (brief, Look)", () => {
  const styles = appStyles("script.css");
  const aids = () => ({
    misspellings: [...document.querySelectorAll(".script-editor .misspelled")]
      .filter((squiggle) => styles.declared(squiggle, "text-decoration").length > 0)
      .map(({ textContent }) => textContent),
    findings: [...document.querySelectorAll(".finding-mark")].filter(
      (mark) => styles.shown(mark) === "shown",
    ).length,
    breaks: [...document.querySelectorAll(".break-mark")].filter(
      (mark) => styles.shown(mark) === "shown",
    ).length,
  });
  const WRITING = { misspellings: [MISSPELLED], findings: 1, breaks: 1 };
  const UNDISTURBED = { misspellings: [], findings: 0, breaks: 1 };
  const F7 = { key: "F7" };
  const F8 = { key: "F8" };

  it("hide the spelling underline and the formatting mark, not the forced break's, and leaving shows the same ones without checking again", async () => {
    const { desk, checks } = deskOverAReadableScript(DEFAULT_SETTINGS, AIDED);
    await settled();
    expect(aids()).toEqual(WRITING);
    const checked = checks();
    const drawn = () => [...document.querySelectorAll(".finding-mark, .misspelled")];
    const marks = drawn();
    desk.set({ focus: true });
    expect(aids()).toEqual(UNDISTURBED);
    desk.set({ focus: false });
    await settled();
    expect(aids()).toEqual(WRITING);
    expect(checks()).toBe(checked);
    expect(drawn()).toEqual(marks);
  });

  it("show what F7 or F8 lands on, until Focus mode is left and entered again", async () => {
    const { desk, view } = deskOverAReadableScript({ ...DEFAULT_SETTINGS, focus: true }, AIDED);
    await settled();
    for (const [key, landed] of [
      [F7, { ...UNDISTURBED, misspellings: [MISSPELLED] }],
      [F8, { ...UNDISTURBED, findings: 1 }],
    ] as const) {
      pressKey(key, view.dom);
      await settled();
      expect(aids()).toEqual(landed);
      desk.set({ focus: false });
      expect(aids()).toEqual(WRITING);
      desk.set({ focus: true });
      expect(aids()).toEqual(UNDISTURBED);
    }
  });

  it("hide at Select all, and stay hidden once Focus mode is entered again and the caret comes back", async () => {
    const { desk, view } = deskOverAReadableScript({ ...DEFAULT_SETTINGS, focus: true }, AIDED);
    await settled();
    for (const key of [F7, F8]) {
      pressKey(key, view.dom);
      await settled();
      expect(aids()).not.toEqual(UNDISTURBED);
      const { selection } = view.state;
      view.dispatch(view.state.tr.setSelection(new AllSelection(view.state.doc)));
      expect(aids()).toEqual(UNDISTURBED);
      desk.set({ focus: false });
      desk.set({ focus: true });
      expect(aids()).toEqual(UNDISTURBED);
      view.dispatch(view.state.tr.setSelection(selection));
      expect(aids()).toEqual(UNDISTURBED);
    }
  });

  it("give the script the keys when entering or leaving Focus mode takes the focused one away", async () => {
    const { desk, view, select } = deskOverAReadableScript({ ...DEFAULT_SETTINGS, focus: true }, [
      heading("INT. LAMP ROOM - NIGHT"),
      action("The lamp turns."),
      heading("INT. BOAT - NIGHT"),
      heading("EXT. SHORE - DAY"),
      action("Wind."),
      cue("TEO"),
      action("He waits."),
    ]);
    const focusTheMarkShown = () => {
      const [mark] = [...document.querySelectorAll<HTMLElement>(".finding-mark")].filter(
        (dom) => styles.shown(dom) === "shown",
      );
      mark?.focus();
      expect(document.activeElement?.matches(".finding-mark")).toBe(true);
    };
    await settled();
    pressKey(F8, view.dom);
    expect(view.state.selection.$head.parent.textContent).toBe("INT. BOAT - NIGHT");
    desk.set({ focus: false });
    focusTheMarkShown();
    desk.set({ focus: true });
    expect(document.activeElement).toBe(view.dom);
    select(textStart(view.state.doc, 0));
    pressKey(F8, view.dom);
    focusTheMarkShown();
    desk.set({ focus: false });
    expect(document.activeElement).toBe(view.dom);
  });

  it("return from Reading mode as they were, though the selection moved while reading", async () => {
    const { view, read, routes, select } = deskOverAReadableScript(
      { ...DEFAULT_SETTINGS, focus: true },
      AIDED,
    );
    await settled();
    for (const [key, landed] of [
      [F7, { ...UNDISTURBED, misspellings: [MISSPELLED] }],
      [F8, { ...UNDISTURBED, findings: 1 }],
    ] as const) {
      pressKey(key, view.dom);
      await settled();
      const { selection } = view.state;
      read();
      expect(aids()).toEqual({ misspellings: [], findings: 0, breaks: 0 });
      select(textStart(view.state.doc, 0));
      routes.leaveReading();
      expect(view.state.selection.eq(selection)).toBe(true);
      expect(aids()).toEqual(landed);
      select(textStart(view.state.doc, 0));
      expect(aids()).toEqual(UNDISTURBED);
    }
  });
});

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
