// @vitest-environment happy-dom
import { EditorState } from "prosemirror-state";
import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { action, cue, dialogue, heading } from "../core/fixtures/scripts.ts";
import { keptPlace } from "../core/places.ts";
import { DEFAULT_SETTINGS, readSettings, type Settings, writeSettings } from "../core/settings.ts";
import { NOT_CONNECTED } from "./backup.ts";
import { BackupPanel } from "./backup-panel.ts";
import { screenplayKeys, undoKeys } from "./command-records.ts";
import { Desk, type DeskParts, deskKey, revealsTopBar } from "./desk.ts";
import { Dialog } from "./dialog.ts";
import { button, el } from "./dom.ts";
import { DraftMenu, EARLIER_VERSIONS } from "./draft-menu.ts";
import type { Editor } from "./editor.ts";
import { run, stateOf, type } from "./editor-harness.ts";
import { schema } from "./editor-model.ts";
import { releaseEscape, takeEscape } from "./escape.ts";
import { ExportMenu } from "./export-menu.ts";
import { fieldHistory } from "./field-history.ts";
import {
  pressEscape,
  pressKey,
  pressOnAButton,
  recordEscapesPassedOn,
  SHIFT_TAB_AS_WEBKITGTK_REPORTS_IT,
  TAB,
} from "./fixtures/keys.ts";
import { listedProject } from "./fixtures/projects.ts";
import { pluginViewHost } from "./fixtures/views.ts";
import { flush } from "./fixtures/waits.ts";
import { emptyScript } from "./opening.ts";
import { Projection } from "./projection.ts";
import { sceneSidebar } from "./sidebar.ts";
import { openSpellingMenu } from "./spelling.ts";
import { statusIndicator } from "./status-indicator.ts";
import { SyncBanner } from "./sync-banner.ts";
import type { Covered } from "./viewport.ts";

function keys(combo: string) {
  const parts = combo.split(/-(?!$)/);
  const key = parts.pop() as string;
  return {
    key,
    ctrlKey: parts.includes("Ctrl"),
    shiftKey: parts.includes("Shift"),
    altKey: parts.includes("Alt"),
    metaKey: parts.includes("Super"),
  };
}

const writing = {
  focus: false,
  reading: false,
  inScript: false,
  onTheDesk: false,
  onBackToWriting: false,
  escTaken: false,
  inBar: false,
  inField: false,
  inPopup: false,
  inPreview: false,
};
const focused = { ...writing, focus: true };
const inAPreview = { ...writing, inPreview: true };
const onABar = { ...writing, inBar: true };
const inAPopup = { ...onABar, inPopup: true };

const KEYS_THAT_EDIT_THE_SCRIPT = [
  "x",
  "Shift-X",
  "é",
  "(",
  "Dead",
  "Compose",
  "Backspace",
  "Delete",
  "Shift-Backspace",
  "Ctrl-Backspace",
  "Ctrl-Delete",
  "Shift-Delete",
  "Ctrl-a",
  "Ctrl-v",
  "Shift-Insert",
  "Ctrl-Shift-V",
  "Ctrl-x",
  "Ctrl-z",
  "Ctrl-Shift-Z",
  "Ctrl-y",
  "Ctrl-b",
  "Ctrl-i",
  "Ctrl-u",
  "Ctrl-e",
  "Ctrl-Alt-d",
  "Ctrl-Enter",
  "Ctrl-Shift-B",
  "Ctrl-1",
  "Ctrl-7",
  "Ctrl-0",
];

const KEYS_A_BUTTON_KEEPS = [
  "Enter",
  " ",
  "Shift- ",
  "Tab",
  "Shift-Unidentified",
  "Ctrl-c",
  "Ctrl-Insert",
  "Insert",
  "Shift",
  "Control",
  "CapsLock",
  "F7",
  "F8",
  "Ctrl-s",
  "Ctrl-o",
  "Alt-x",
  "Super-x",
  "Ctrl-Super-z",
  "Alt-Backspace",
];

const ARROW_KEYS = ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"];

const CARET_AND_SCROLL_KEYS = [...ARROW_KEYS, "PageUp", "PageDown", "Home", "End"];

describe("the window's keys (brief, Elements and keys)", () => {
  it("zoom with Ctrl+= or Ctrl++, which Ctrl+Shift+= and the keypad's plus type, and Ctrl+−", () => {
    expect(deskKey(keys("Ctrl-="), writing)).toBe("zoomIn");
    expect(deskKey(keys("Ctrl-Shift-+"), writing)).toBe("zoomIn");
    expect(deskKey(keys("Ctrl-+"), focused)).toBe("zoomIn");
    expect(deskKey(keys("Ctrl--"), writing)).toBe("zoomOut");
  });

  it("turn focus mode on and off with Ctrl+Shift+F, and leave it with Esc", () => {
    expect(deskKey(keys("Ctrl-Shift-F"), writing)).toBe("focus");
    expect(deskKey(keys("Ctrl-Shift-F"), focused)).toBe("focus");
    expect(deskKey(keys("Escape"), focused)).toBe("leaveFocus");
    expect(deskKey(keys("Escape"), writing)).toBeNull();
  });

  it("turn typewriter scrolling on and off with Ctrl+Shift+T wherever Ctrl+Shift+F works", () => {
    const inAField = { ...onABar, inField: true };
    for (const state of [writing, focused, onABar, inAPopup, inAField, inAPreview]) {
      expect(deskKey(keys("Ctrl-Shift-T"), state)).toBe("typewriter");
      expect(deskKey(keys("Ctrl-Shift-F"), state)).toBe("focus");
    }
    expect(deskKey(keys("Ctrl-Shift-t"), writing)).toBe("typewriter");
    expect(deskKey(keys("Ctrl-t"), writing)).toBeNull();
    expect(deskKey(keys("Ctrl-Alt-T"), writing)).toBeNull();
  });

  it("enter and leave reading mode with Ctrl+Shift+R wherever Ctrl+Shift+F works, and from the script being read", () => {
    const inAField = { ...onABar, inField: true };
    const readingTheScript = { ...writing, reading: true, inScript: true };
    for (const state of [
      writing,
      focused,
      onABar,
      inAPopup,
      inAField,
      inAPreview,
      readingTheScript,
    ]) {
      expect(deskKey(keys("Ctrl-Shift-R"), state)).toBe("reading");
    }
    expect(deskKey(keys("Ctrl-Shift-r"), writing)).toBe("reading");
    expect(deskKey(keys("Ctrl-r"), writing)).toBeNull();
    expect(deskKey(keys("Ctrl-Alt-R"), writing)).toBeNull();
  });

  it("leave reading mode with Esc from the script, nowhere or Back to writing, but from elsewhere in a bar go to the script", () => {
    const reading = { ...writing, reading: true };
    expect(deskKey(keys("Escape"), { ...reading, inScript: true })).toBe("leaveReading");
    expect(deskKey(keys("Escape"), reading)).toBe("leaveReading");
    expect(
      deskKey(keys("Escape"), { ...reading, focus: false, inBar: true, onBackToWriting: true }),
    ).toBe("leaveReading");
    expect(deskKey(keys("Escape"), { ...reading, inBar: true })).toBe("toScript");
    expect(deskKey(keys("Escape"), { ...reading, inScript: true, escTaken: true })).toBeNull();
    expect(deskKey(keys("Escape"), { ...reading, inBar: true, escTaken: true })).toBeNull();
  });

  it("send scene, page, Find and Go back keys and Ctrl+A on from the script being read, which hears no keys itself", () => {
    const readingTheScript = { ...writing, reading: true, inScript: true };
    const writingInTheScript = { ...writing, inScript: true };
    const moves = {
      "Alt-ArrowUp": "previousScene",
      "Alt-ArrowDown": "nextScene",
      "Alt-ArrowLeft": "goBack",
      "Ctrl-f": "find",
      "Ctrl-g": "goToPage",
      "Ctrl-Shift-G": "goToScene",
      "Ctrl-a": "selectAll",
    };
    for (const [combo, action] of Object.entries(moves)) {
      expect(deskKey(keys(combo), readingTheScript), combo).toBe(action);
      expect(deskKey(keys(combo), writingInTheScript), combo).toBeNull();
    }
    for (const combo of [...ARROW_KEYS, "x", "Backspace", "Enter", "Tab", "Ctrl-z"]) {
      expect(deskKey(keys(combo), readingTheScript), combo).toBeNull();
    }
  });

  it("turn the page being read with Page Down and Space, Page Up and Shift+Space, Home and End with or without Ctrl, from the script or nowhere, and leave arrows and Shift to the window", () => {
    const turns = {
      PageDown: "nextPage",
      " ": "nextPage",
      PageUp: "previousPage",
      "Shift- ": "previousPage",
      Home: "firstPage",
      "Ctrl-Home": "firstPage",
      End: "lastPage",
      "Ctrl-End": "lastPage",
    };
    const reading = { ...writing, reading: true };
    for (const [combo, turn] of Object.entries(turns)) {
      expect(deskKey(keys(combo), { ...reading, inScript: true }), combo).toBe(turn);
      expect(deskKey(keys(combo), { ...reading, onTheDesk: true }), combo).toBe(turn);
      expect(deskKey(keys(combo), reading), combo).toBeNull();
      expect(deskKey(keys(combo), { ...writing, inScript: true }), combo).toBeNull();
      expect(deskKey(keys(combo), { ...writing, onTheDesk: true }), combo).toBeNull();
      expect(deskKey(keys(combo), { ...reading, inBar: true, inField: true }), combo).toBeNull();
    }
    for (const combo of [
      ...ARROW_KEYS,
      "Shift-PageDown",
      "Shift-PageUp",
      "Shift-Home",
      "Ctrl-Shift-End",
      "Alt-PageDown",
      "Ctrl- ",
      "Alt- ",
    ]) {
      expect(deskKey(keys(combo), { ...reading, inScript: true }), combo).toBeNull();
      expect(deskKey(keys(combo), { ...reading, onTheDesk: true }), combo).toBeNull();
    }
  });

  it("leave Space and Shift+Space to a bar's button while reading, and keep the Page keys there in the bar", () => {
    const onABarWhileReading = { ...onABar, reading: true };
    expect(deskKey(keys(" "), onABarWhileReading)).toBeNull();
    expect(deskKey(keys("Shift- "), onABarWhileReading)).toBeNull();
    for (const combo of ["PageDown", "PageUp", "Home", "End", "Ctrl-End"]) {
      expect(deskKey(keys(combo), onABarWhileReading), combo).toBe("keepInBar");
      expect(deskKey(keys(combo), { ...onABarWhileReading, inPopup: true }), combo).toBe(
        "keepInBar",
      );
    }
  });

  it("show the keyboard shortcuts with Ctrl+/, or GNOME's Ctrl+?", () => {
    expect(deskKey(keys("Ctrl-/"), writing)).toBe("shortcuts");
    expect(deskKey(keys("Ctrl-Shift-?"), focused)).toBe("shortcuts");
    expect(deskKey(keys("/"), writing)).toBeNull();
  });

  it("leave Esc to the autocomplete popup or a field that is open, in focus mode too, and take the other keys there", () => {
    expect(deskKey(keys("Escape"), { ...focused, escTaken: true })).toBeNull();
    expect(deskKey(keys("Escape"), { ...focused, escTaken: true, inBar: true })).toBeNull();
    expect(deskKey(keys("Ctrl-="), { ...focused, escTaken: true })).toBe("zoomIn");
  });

  it("go round the script, the top bar and the sidebar with F6 and Shift+F6", () => {
    expect(deskKey(keys("F6"), writing)).toBe("nextRegion");
    expect(deskKey(keys("Shift-F6"), { ...focused, inBar: true })).toBe("previousRegion");
    expect(deskKey(keys("Ctrl-F6"), writing)).toBeNull();
  });

  it("go back to the script with Esc from a bar, before leaving focus mode", () => {
    expect(deskKey(keys("Escape"), { ...writing, inBar: true })).toBe("toScript");
    expect(deskKey(keys("Escape"), { ...focused, inBar: true })).toBe("toScript");
    expect(deskKey(keys("Shift-Escape"), { ...writing, inBar: true })).toBeNull();
  });

  it("keep arrow, Page, Home and End keys on a bar's control in the bar, with any modifier", () => {
    const combos = [
      ...CARET_AND_SCROLL_KEYS,
      "Ctrl-End",
      "Ctrl-Shift-Home",
      "Shift-ArrowDown",
      "Alt-ArrowRight",
      "Alt-Shift-ArrowLeft",
      "Alt-Shift-ArrowDown",
      "Ctrl-Alt-ArrowUp",
      "Ctrl-ArrowRight",
    ];
    for (const combo of combos) {
      expect(deskKey(keys(combo), { ...writing, inBar: true }), combo).toBe("keepInBar");
      expect(deskKey(keys(combo), { ...focused, inBar: true }), combo).toBe("keepInBar");
    }
  });

  it("leave those keys to the script and to a field in a bar, and Enter, Space and Tab to a bar's control", () => {
    for (const combo of CARET_AND_SCROLL_KEYS) {
      expect(deskKey(keys(combo), writing), combo).toBeNull();
      expect(deskKey(keys(combo), { ...writing, inBar: true, inField: true }), combo).toBeNull();
    }
    for (const combo of ["Enter", " ", "Tab", "Shift-Tab"]) {
      expect(deskKey(keys(combo), { ...writing, inBar: true }), combo).toBeNull();
    }
  });

  it("send typing and the keys that edit the script from a bar's button to the script", () => {
    for (const combo of KEYS_THAT_EDIT_THE_SCRIPT) {
      expect(deskKey(keys(combo), onABar), combo).toBe("typeInScript");
      expect(deskKey(keys(combo), { ...focused, inBar: true }), combo).toBe("typeInScript");
    }
  });

  it("send every key the script binds, bar the Enter and Tab a button keeps", () => {
    const bound = [...Object.keys(screenplayKeys), ...Object.keys(undoKeys)];
    const kept = bound.filter(
      (key) => deskKey(keys(key.replace("Mod", "Ctrl")), onABar) !== "typeInScript",
    );
    expect(kept).toEqual(["Enter", "Tab", "Shift-Tab"]);
  });

  it("keep those keys from the script while a menu, the backup panel or Find has them", () => {
    for (const combo of KEYS_THAT_EDIT_THE_SCRIPT) {
      expect(deskKey(keys(combo), inAPopup), combo).toBe("keepInBar");
    }
  });

  it("leave those keys to a field in a bar or a popup, and to the script", () => {
    for (const combo of KEYS_THAT_EDIT_THE_SCRIPT) {
      expect(deskKey(keys(combo), { ...onABar, inField: true }), combo).toBeNull();
      expect(deskKey(keys(combo), { ...inAPopup, inField: true }), combo).toBeNull();
      expect(deskKey(keys(combo), writing), combo).toBeNull();
    }
  });

  it("leave a button its Enter, Space and Tab, and Ctrl+C and the keys that edit nothing alone", () => {
    for (const combo of KEYS_A_BUTTON_KEEPS) {
      expect(deskKey(keys(combo), onABar), combo).toBeNull();
      expect(deskKey(keys(combo), inAPopup), combo).toBeNull();
    }
  });

  it("open Find, Go to page and Go to scene from a bar's button, in focus mode and with Caps Lock on too", () => {
    for (const on of [onABar, { ...focused, inBar: true }]) {
      expect(deskKey(keys("Ctrl-f"), on)).toBe("find");
      expect(deskKey(keys("Ctrl-F"), on)).toBe("find");
      expect(deskKey(keys("Ctrl-g"), on)).toBe("goToPage");
      expect(deskKey(keys("Ctrl-G"), on)).toBe("goToPage");
      expect(deskKey(keys("Ctrl-Shift-G"), on)).toBe("goToScene");
      expect(deskKey(keys("Ctrl-Shift-g"), on)).toBe("goToScene");
    }
  });

  it("leave those three to the script, a field, and a menu, the backup panel or Find while open", () => {
    for (const combo of ["Ctrl-f", "Ctrl-g", "Ctrl-Shift-G"]) {
      expect(deskKey(keys(combo), writing), combo).toBeNull();
      expect(deskKey(keys(combo), { ...onABar, inField: true }), combo).toBeNull();
      expect(deskKey(keys(combo), inAPopup), combo).toBeNull();
      expect(deskKey(keys(combo), { ...inAPopup, inField: true }), combo).toBeNull();
    }
  });

  it("go to the previous and next scene with Alt+↑ and Alt+↓ on a bar's button, and back with Alt+←, in focus mode too", () => {
    for (const on of [onABar, { ...focused, inBar: true }]) {
      expect(deskKey(keys("Alt-ArrowUp"), on)).toBe("previousScene");
      expect(deskKey(keys("Alt-ArrowDown"), on)).toBe("nextScene");
      expect(deskKey(keys("Alt-ArrowLeft"), on)).toBe("goBack");
    }
  });

  it("send Find, Go to page, Go to scene, scene jumps and Go back from a version preview to the script, in focus mode too", () => {
    for (const on of [inAPreview, { ...inAPreview, focus: true }]) {
      expect(deskKey(keys("Ctrl-f"), on)).toBe("find");
      expect(deskKey(keys("Ctrl-g"), on)).toBe("goToPage");
      expect(deskKey(keys("Ctrl-Shift-G"), on)).toBe("goToScene");
      expect(deskKey(keys("Alt-ArrowUp"), on)).toBe("previousScene");
      expect(deskKey(keys("Alt-ArrowDown"), on)).toBe("nextScene");
      expect(deskKey(keys("Alt-ArrowLeft"), on)).toBe("goBack");
    }
  });

  it("leave the keys that leave a version preview to a field inside it, as to any field", () => {
    for (const on of [inAPreview, { ...inAPreview, focus: true }]) {
      for (const combo of [
        "Ctrl-f",
        "Ctrl-g",
        "Ctrl-Shift-G",
        "Alt-ArrowUp",
        "Alt-ArrowDown",
        "Alt-ArrowLeft",
      ]) {
        expect(deskKey(keys(combo), { ...on, inField: true }), combo).toBeNull();
      }
    }
  });

  it("leave a version preview its own caret, scroll and editing keys, which edit nothing there", () => {
    for (const combo of [...CARET_AND_SCROLL_KEYS, ...KEYS_THAT_EDIT_THE_SCRIPT, "Escape"]) {
      expect(deskKey(keys(combo), inAPreview), combo).toBeNull();
    }
  });

  it("leave Alt+↑, Alt+↓ and Alt+← to the script and a field, and keep them in a menu, the backup panel or Find", () => {
    for (const combo of ["Alt-ArrowUp", "Alt-ArrowDown", "Alt-ArrowLeft"]) {
      expect(deskKey(keys(combo), writing), combo).toBeNull();
      expect(deskKey(keys(combo), focused), combo).toBeNull();
      expect(deskKey(keys(combo), { ...onABar, inField: true }), combo).toBeNull();
      expect(deskKey(keys(combo), { ...inAPopup, inField: true }), combo).toBeNull();
      expect(deskKey(keys(combo), inAPopup), combo).toBe("keepInBar");
    }
  });

  it("open none with Alt or Super", () => {
    for (const combo of [
      "Ctrl-Alt-f",
      "Ctrl-Super-f",
      "Alt-g",
      "Ctrl-Super-g",
      "Ctrl-Alt-Shift-G",
      "Ctrl-Super-Shift-G",
    ]) {
      expect(deskKey(keys(combo), onABar), combo).toBeNull();
    }
  });

  it("take no key with Super, no Esc with Ctrl, no Ctrl+− with Shift, and no typed F or −", () => {
    for (const combo of [
      "Super-F6",
      "Ctrl-Super-=",
      "Ctrl-Super-Shift-F",
      "Ctrl-Escape",
      "Ctrl-Shift--",
      "Shift-F",
      "-",
    ]) {
      expect(deskKey(keys(combo), focused), combo).toBeNull();
    }
    expect(deskKey(keys("Super-Escape"), { ...writing, inBar: true })).toBeNull();
  });

  it("turn focus mode on and off with Caps Lock on too", () => {
    expect(deskKey(keys("Ctrl-Shift-f"), writing)).toBe("focus");
  });

  it("leave other keys to the script: Ctrl+0 is General, Ctrl+F is find", () => {
    for (const combo of ["Ctrl-0", "Ctrl-f", "Ctrl-Alt-=", "Ctrl-Alt--", "F7", "F8", "Tab", "="]) {
      expect(deskKey(keys(combo), focused), combo).toBeNull();
    }
  });
});

describe("the desk's controls", () => {
  it("name their keys in their tooltips and to assistive technology", () => {
    desk();
    const keyed = [...document.querySelectorAll<HTMLElement>("[aria-keyshortcuts]")].map((dom) => [
      dom.getAttribute("aria-label"),
      dom.title,
      dom.getAttribute("aria-keyshortcuts"),
    ]);
    expect(keyed).toEqual([
      ["Find and replace", "Find and replace · Ctrl+F", "Control+F"],
      ["Reading mode", "Reading mode · Ctrl+Shift+R", "Control+Shift+R"],
      ["Focus mode", "Focus mode · Ctrl+Shift+F", "Control+Shift+F"],
      ["Keyboard shortcuts", "Keyboard shortcuts · Ctrl+/", "Control+/"],
      ["Zoom out", "Zoom out · Ctrl+−", "Control+-"],
      ["Zoom in", "Zoom in · Ctrl+=", "Control+="],
    ]);
  });
});

describe("the top bar in focus mode (brief, Look)", () => {
  const pointer = (
    y: number,
    more: { pressed?: boolean; overBar?: boolean; overDialog?: boolean } = {},
  ) => ({
    y,
    pressed: false,
    overBar: false,
    overDialog: false,
    ...more,
  });

  it("shows at the window's top edge, not while a drag extends a selection there", () => {
    expect(revealsTopBar(pointer(0))).toBe(true);
    expect(revealsTopBar(pointer(5))).toBe(true);
    expect(revealsTopBar(pointer(0, { pressed: true }))).toBe(false);
  });

  it("stays out of the way below the edge and behind a dialog", () => {
    expect(revealsTopBar(pointer(30))).toBe(false);
    expect(revealsTopBar(pointer(0, { overDialog: true }))).toBe(false);
  });

  it("stays visible below the reveal edge while the pointer is in the bar", () => {
    expect(revealsTopBar(pointer(30, { overBar: true }))).toBe(true);
  });
});

interface DeskInWindow {
  resize(width: number): void;
  readonly desk: Desk;
  readonly parts: DeskParts;
  readonly focusedScript: string[];
  readonly toasts: string[];
  readonly saved: Settings[];
  readonly calls: string[];
  readonly covered: Covered[];
  readonly zooms: number[];
  readonly typewriters: boolean[];
  readonly script: ScriptHearingKeys;
}

interface ScriptHearingKeys {
  readonly dom: HTMLElement;
  readonly heard: KeyboardEvent[];
  readonly takes: Set<string>;
  editable: boolean;
}

const inTwoRows = () => document.body.classList.contains("two-row-bar");

const BARS_AT_EACH_SIZE = {
  standard: { header: 52, twoRows: 84, footer: 42 },
  large: { header: 54, twoRows: 88, footer: 44 },
  larger: { header: 56, twoRows: 92, footer: 46 },
};

function barsShown(): (typeof BARS_AT_EACH_SIZE)["standard"] {
  const size = document.documentElement.dataset.interfaceText;
  return size === "large" || size === "larger"
    ? BARS_AT_EACH_SIZE[size]
    : BARS_AT_EACH_SIZE.standard;
}

function desk(
  settings: Settings = DEFAULT_SETTINGS,
  state = EditorState.create({ schema }),
  width = 1440,
  banner = el("div"),
): DeskInWindow {
  const part = (tag: "header" | "aside" | "section" | "div" | "main", id: string) => {
    const dom = el(tag);
    dom.id = id;
    return dom;
  };
  const topbar = part("header", "topbar");
  const barLeft = part("div", "bar-left");
  const barRight = part("div", "bar-right");
  topbar.append(barLeft, barRight);
  banner.id = "sync-banner";
  banner.hidden = true;
  const sidebar = part("aside", "sidebar");
  sidebar.append(button("scene", "INT. HARBOUR - NIGHT"));
  const statusBar = part("section", "statusbar");
  const statusLeft = part("div", "status-left");
  statusBar.append(statusLeft);
  const canvas = part("main", "canvas");
  const pages = part("div", "pages");
  const preview = part("section", "version-preview");
  preview.hidden = true;
  canvas.append(pages, preview);
  const backToWriting = button("bar-button", "Back to writing");
  backToWriting.id = "back-to-writing";
  topbar.append(backToWriting);
  document.body.append(topbar, banner, sidebar, canvas, statusBar);
  document.body.style.visibility = "visible";
  Object.defineProperty(topbar, "offsetHeight", {
    get: () => (inTwoRows() ? barsShown().twoRows : barsShown().header),
  });
  Object.defineProperty(statusBar, "offsetHeight", { get: () => barsShown().footer });
  pages.getBoundingClientRect = () => {
    const bar = document.body.classList.contains("focus") ? 0 : topbar.offsetHeight;
    return new DOMRect(0, 40 + bar, 816, 1056);
  };
  const covered: Covered[] = [];
  const zooms: number[] = [];
  const typewriters: boolean[] = [];
  const script: ScriptHearingKeys = {
    dom: el("div", "script"),
    heard: [],
    takes: new Set(),
    editable: true,
  };
  pages.append(script.dom);
  script.dom.addEventListener("keydown", (event) => {
    script.heard.push(event);
    if (script.takes.has(event.key)) event.preventDefault();
  });
  const calls: string[] = [];
  const editor = {
    view: {
      state,
      focus: () => {},
      dom: script.dom,
      get editable() {
        return script.editable;
      },
    },
    setCovered: (box: Covered) => covered.push(box),
    setZoom: (zoom: number) => zooms.push(zoom),
    setTypewriter: (on: boolean) => typewriters.push(on),
    turnPage: (turn: string) => calls.push(turn),
  } as unknown as Editor;
  const parts: DeskParts = {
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
  };
  const focusedScript: string[] = [];
  const toasts: string[] = [];
  const saved: Settings[] = [];
  vi.stubGlobal("innerWidth", width);
  const shown = new Desk(editor, settings, parts, {
    save: (next) => saved.push(next),
    focusScript: () => {
      focusedScript.push("script");
      calls.push("focusScript");
    },
    enteredFocusMode: () => calls.push("enteredFocusMode"),
    find: () => calls.push("find"),
    goToPage: () => calls.push("goToPage"),
    goToScene: () => calls.push("goToScene"),
    previousScene: () => calls.push("previousScene"),
    nextScene: () => calls.push("nextScene"),
    goBack: () => calls.push("goBack"),
    shortcuts: () => {},
    toggleReading: () => calls.push("toggleReading"),
    leaveReading: () => calls.push("leaveReading"),
    toast: (text) => toasts.push(text),
  });
  onTestFinished(() => shown.showReading(false));
  return {
    desk: shown,
    parts,
    focusedScript,
    toasts,
    saved,
    calls,
    covered,
    zooms,
    typewriters,
    script,
    resize(width: number) {
      vi.stubGlobal("innerWidth", width);
      window.dispatchEvent(new Event("resize"));
    },
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
  document.body.replaceChildren();
  document.body.className = "";
  document.documentElement.classList.remove("reading");
  delete document.documentElement.dataset.interfaceText;
  scrollTo(0, 0);
});

describe("the desk's keys in the window", () => {
  it.each([
    ["autocomplete", type(stateOf([cue("MARA"), dialogue("Go."), cue("|")]), "ma")],
    ["spelling", run(stateOf([action("|Rian.")]), openSpellingMenu(1, 5, ["Rain"]))],
  ] as const)("Esc leaves focus mode on for %s to close first", (_, state) => {
    const { desk: shown } = desk({ ...DEFAULT_SETTINGS, focus: true }, state);
    pressEscape();
    expect(shown.settings.focus).toBe(true);
  });

  it("Esc in a bar goes back to the script", () => {
    const { parts, focusedScript } = desk();
    (parts.sidebar.querySelector("button") as HTMLButtonElement).focus();
    expect(pressEscape().defaultPrevented).toBe(true);
    expect(focusedScript).toEqual(["script"]);
  });

  it("Esc in the sidebar's field goes back to the script, as from its buttons", () => {
    const { parts, focusedScript } = desk();
    const field = el("input");
    parts.sidebar.append(field);
    field.focus();
    expect(pressEscape().defaultPrevented).toBe(true);
    expect(focusedScript).toEqual(["script"]);
  });

  it("Esc in a field elsewhere in a bar stays with the field", () => {
    const { parts, focusedScript } = desk();
    const field = el("input");
    parts.statusBar.append(field);
    field.focus();
    expect(pressEscape().defaultPrevented).toBe(false);
    expect(focusedScript).toEqual([]);
  });

  it("F6 from the script reaches a bar, and says once how to go round them", () => {
    const { parts, toasts } = desk();
    expect(pressKey({ key: "F6" }).defaultPrevented).toBe(true);
    expect(parts.topbar.contains(document.activeElement)).toBe(true);
    expect(toasts).toEqual([
      "F6 goes on round the bars and the script · Esc goes back to the script",
    ]);
    pressKey({ key: "F6" });
    expect(document.activeElement?.textContent).toBe("INT. HARBOUR - NIGHT");
    pressKey({ key: "F6" });
    expect(parts.statusBar.contains(document.activeElement)).toBe(true);
    expect(toasts).toHaveLength(1);
  });

  it("lands on Load with F6 and scrolls only the clipped message until Escape", () => {
    const banner = new SyncBanner({ load: () => {}, hiddenWithFocus: () => {} });
    const { desk: shown, calls, script } = desk(DEFAULT_SETTINGS, undefined, 390, banner.element);
    const message = banner.element.querySelector("p") as HTMLElement;
    const load = banner.element.querySelector("button");
    let top = 0;
    Object.defineProperties(message, {
      clientHeight: { value: 60 },
      scrollHeight: { value: 180 },
      scrollTop: {
        get: () => top,
        set: (value: number) => {
          top = Math.max(0, Math.min(120, value));
        },
      },
    });
    banner.show("Your other computer changed “The long way home”.");
    shown.showReading(true);
    scrollTo(0, 400);

    pressKey({ key: "F6" });
    pressKey({ key: "F6" });
    expect(document.activeElement).toBe(load);
    pressKey({ key: "F6" });
    pressKey({ key: "F6", shiftKey: true });
    expect(document.activeElement).toBe(load);
    message.focus();
    const scroll = (key: string) => {
      expect(pressKey({ key }).defaultPrevented, key).toBe(true);
      return message.scrollTop;
    };
    expect(scroll("ArrowDown")).toBe(40);
    expect(scroll("PageDown")).toBe(70);
    expect(scroll("ArrowUp")).toBe(30);
    expect(scroll("PageUp")).toBe(0);
    expect(scroll("End")).toBe(120);
    expect(scroll("Home")).toBe(0);
    expect(document.activeElement).toBe(message);
    expect(scrollY).toBe(400);
    expect(script.heard).toEqual([]);
    pressEscape();
    expect(calls).toEqual(["focusScript"]);
  });

  it("reviews a speaker by keyboard, keeping F6 order and going back before Esc leaves the sidebar", () => {
    const state = stateOf([cue("|MARA"), dialogue("Still here."), cue("MARA"), dialogue("Wait.")]);
    const { parts, focusedScript, resize } = desk(DEFAULT_SETTINGS, state);
    const { sidebar } = parts;
    const title = button("", "Title page");
    sidebar.replaceChildren(title);
    const { plugin } = sceneSidebar(
      sidebar,
      new Projection(state.doc),
      () => {},
      () => {},
      () => {},
      () => undefined,
    );
    pluginViewHost(state, plugin, { focus: () => {} });
    const row = (selector: string) => sidebar.querySelector(selector) as HTMLButtonElement;
    pressKey({ key: "F6" });
    pressKey({ key: "F6" });
    expect(document.activeElement).toBe(title);
    pressOnAButton(row(".show-dialogue"), "Enter");
    pressOnAButton(row(".speaker"), " ");
    expect(sidebar.querySelector(".speech")?.textContent).toContain("Still here.");
    expect(document.activeElement).toBe(row(".back-to-speakers"));
    const last = row("li:last-child .speech");
    pressOnAButton(last, "Enter");
    pressKey({ key: "F6" });
    expect(parts.statusBar.contains(document.activeElement)).toBe(true);
    pressKey({ key: "F6", shiftKey: true });
    expect(document.activeElement).toBe(last);
    resize(1100);
    const toggle = parts.barLeft.querySelector(".side-toggle") as HTMLButtonElement;
    toggle.click();
    expect(document.activeElement).toBe(last);
    row(".speech").click();
    expect(toggle.getAttribute("aria-pressed")).toBe("false");
    toggle.click();
    expect(document.activeElement).toBe(row(".speech"));
    focusedScript.length = 0;
    pressEscape();
    expect(document.activeElement).toBe(row(".speaker"));
    expect(focusedScript).toEqual([]);
    pressEscape();
    expect(focusedScript).toEqual(["script"]);
  });

  it("returns F6 and a reopened overlay to the speech Current scene found, and keeps the overlay open for it", () => {
    const state = stateOf([
      heading("INT. ONE"),
      cue("MARA"),
      dialogue("Still here."),
      heading("INT. TWO"),
      cue("MARA"),
      dialogue("|Wait."),
    ]);
    const { parts, focusedScript, resize } = desk(DEFAULT_SETTINGS, state);
    const { sidebar } = parts;
    sidebar.replaceChildren(button("", "Title page"));
    const { plugin } = sceneSidebar(
      sidebar,
      new Projection(state.doc),
      () => {},
      () => {},
      () => {},
      () => undefined,
    );
    pluginViewHost(state, plugin, { focus: () => {} });
    const row = (selector: string) => sidebar.querySelector(selector) as HTMLButtonElement;
    row(".show-dialogue").click();
    row(".speaker").click();
    pressOnAButton(row(".locate-speech"), "Enter");
    const located = row(".speech[aria-current]");
    expect(located.textContent).toContain("Wait.");
    expect(document.activeElement).toBe(located);
    pressKey({ key: "F6" });
    expect(parts.statusBar.contains(document.activeElement)).toBe(true);
    pressKey({ key: "F6", shiftKey: true });
    expect(document.activeElement).toBe(located);
    resize(1100);
    const toggle = parts.barLeft.querySelector(".side-toggle") as HTMLButtonElement;
    toggle.click();
    expect(document.activeElement).toBe(located);
    focusedScript.length = 0;
    pressOnAButton(row(".locate-speech"), "Enter");
    expect(document.activeElement).toBe(located);
    expect(toggle.getAttribute("aria-pressed")).toBe("true");
    expect(focusedScript).toEqual([]);
    toggle.click();
    expect(toggle.getAttribute("aria-pressed")).toBe("false");
    toggle.click();
    expect(document.activeElement).toBe(located);
  });

  it("keeps the scene overlay open while Rename character is open and after Escape closes it", () => {
    const state = stateOf([heading("INT. ONE"), cue("MARA"), dialogue("|Still here.")]);
    const { parts, resize } = desk(DEFAULT_SETTINGS, state);
    const { sidebar } = parts;
    sidebar.replaceChildren(button("", "Title page"));
    const { plugin } = sceneSidebar(
      sidebar,
      new Projection(state.doc),
      () => {},
      () => {},
      () => {},
      () => undefined,
    );
    Object.assign(pluginViewHost(state, plugin, { focus: () => {} }).view, { editable: true });
    const row = (selector: string) => sidebar.querySelector(selector) as HTMLButtonElement;
    resize(1100);
    const toggle = parts.barLeft.querySelector(".side-toggle") as HTMLButtonElement;
    toggle.click();
    row(".show-dialogue").click();
    row(".speaker").click();
    row(".rename-character").focus();
    row(".rename-character").click();
    const field = document.querySelector(".rename-character-dialog[open] input");
    expect(document.activeElement).toBe(field);
    expect(toggle.getAttribute("aria-pressed")).toBe("true");
    pressEscape();
    expect(document.querySelector(".rename-character-dialog")).toBeNull();
    expect(toggle.getAttribute("aria-pressed")).toBe("true");
  });

  it("F6 from the draft menu's list of versions closes the menu and goes on to the sidebar", async () => {
    const { parts } = desk();
    const menu = await focusInListOfVersions(parts);
    expect(pressKey({ key: "F6" }).defaultPrevented).toBe(true);
    expect(document.activeElement?.textContent).toBe("INT. HARBOUR - NIGHT");
    expect(menu.hidden).toBe(true);
    expect(document.querySelector('[aria-expanded="true"]')).toBeNull();
  });

  it("Shift+F6 from the draft menu's list of versions goes back to the script", async () => {
    const { parts, focusedScript } = desk();
    await focusInListOfVersions(parts);
    expect(pressKey({ key: "F6", shiftKey: true }).defaultPrevented).toBe(true);
    expect(focusedScript).toEqual(["script"]);
  });
});

async function focusInListOfVersions({ barLeft }: DeskParts): Promise<HTMLElement> {
  const trigger = button();
  barLeft.append(trigger);
  const file = "First Draft.tir";
  const project = listedProject("Salt Line", { files: [file] });
  const date = new Date(2026, 0, 15, 9, 41).getTime();
  const draftMenu = new DraftMenu(trigger, {
    place: () => ({ project, file }),
    list: async () => ({ names: ["Salt Line"], projects: [project], unreadable: [] }),
    versions: async () => ({ listing: 1, versions: [{ date }], limits: [] }),
    preview: () => {},
    overview: () => {},
    compare: () => {},
    changeDraft: () => {},
    backupOf: async () => "none",
  });
  draftMenu.setPlace({ project, file });
  onTestFinished(() => draftMenu.dismiss());
  trigger.click();
  const menu = document.getElementById("draft-menu") as HTMLElement;
  const toggle = [...menu.querySelectorAll("button")].find(
    (dom) => dom.textContent === EARLIER_VERSIONS,
  ) as HTMLButtonElement;
  toggle.click();
  await flush();
  (menu.querySelector(".version-list .version") as HTMLElement).focus();
  return menu;
}

describe("arrow, Page, Home and End keys on a bar (brief, Elements and keys)", () => {
  it.each([
    ["a header button", ({ barRight }: DeskParts) => barRight.querySelector("button")],
    ["a scene row", ({ sidebar }: DeskParts) => sidebar.querySelector(".scene")],
    ["a zoom button", ({ statusLeft }: DeskParts) => statusLeft.querySelector("button")],
    ["the save status", ({ statusBar }: DeskParts) => statusIndicator(statusBar, () => {}).element],
  ] as const)("stay on %s instead of reaching the script", (_, control) => {
    const { parts, focusedScript } = desk();
    const dom = control(parts) as HTMLButtonElement;
    dom.focus();
    for (const key of CARET_AND_SCROLL_KEYS) {
      expect(pressKey({ key }).defaultPrevented, key).toBe(true);
    }
    expect(pressKey({ key: "End", ctrlKey: true }).defaultPrevented).toBe(true);
    expect(pressKey({ key: "ArrowDown", shiftKey: true }).defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(dom);
    expect(focusedScript).toEqual([]);
  });

  it("still reach a menu or panel in the bar, which hears them after the desk", () => {
    const { parts } = desk();
    const heard: string[] = [];
    parts.topbar.addEventListener("keydown", (event) => heard.push(event.key));
    (parts.barRight.querySelector("button") as HTMLButtonElement).focus();
    pressKey({ key: "ArrowDown" });
    pressKey({ key: "End" });
    expect(heard).toEqual(["ArrowDown", "End"]);
  });

  it("stay with a field in a bar and with the script", () => {
    const { parts } = desk();
    const field = el("input");
    parts.statusBar.append(field);
    field.focus();
    for (const key of CARET_AND_SCROLL_KEYS) {
      expect(pressKey({ key }).defaultPrevented, key).toBe(false);
      expect(pressKey({ key }, parts.pages).defaultPrevented, key).toBe(false);
    }
  });

  it("leave Enter, Space and Tab to a bar's button", () => {
    const { parts } = desk();
    (parts.statusLeft.querySelector("button") as HTMLButtonElement).focus();
    for (const key of ["Enter", " ", "Tab"]) {
      expect(pressKey({ key }).defaultPrevented, key).toBe(false);
    }
  });
});

const BAR_BUTTONS = [
  ["a header button", ({ barRight }: DeskParts) => barRight.querySelector("button")],
  ["a scene row", ({ sidebar }: DeskParts) => sidebar.querySelector(".scene")],
  ["a zoom button", ({ statusLeft }: DeskParts) => statusLeft.querySelector("button")],
  ["the save status", ({ statusBar }: DeskParts) => statusIndicator(statusBar, () => {}).element],
] as const;

function openExportMenu({ barRight }: DeskParts): HTMLButtonElement {
  const trigger = button();
  barRight.append(trigger);
  const file = "First Draft.tir";
  const place = { project: listedProject("Salt Line", { files: [file] }), file };
  new ExportMenu(trigger, {
    place: () => place,
    snapshot: emptyScript,
    exportDraft: () => {},
    goTo: () => {},
    dismissDraftMenu: () => {},
    leavePreview: () => {},
    showExport: async () => {},
    toast: () => {},
    tell: async () => {},
  }).setPlace(place);
  trigger.click();
  return trigger;
}

function focusInOpenBackupPanel({ statusBar }: DeskParts): HTMLButtonElement {
  const indicator = button();
  statusBar.append(indicator);
  new BackupPanel(statusBar, {
    status: () => NOT_CONNECTED,
    saved: () => ({ state: "saved" }),
    place: async () => "~/Screenplays",
    showLibrary: () => {},
    backUpNow: async () => null,
    connect: async () => ({ result: "holds" }),
    openBackup: async () => false,
    libraryMovePlace: async () => ({ location: "~", name: "Screenplays" }),
    chooseLibraryLocation: async () => null,
    moveLibrary: async () => false,
    library: async () => ({ projects: 0, drafts: 0 }),
    toast: () => {},
    focusScript: () => {},
  }).toggle(indicator);
  const inPanel = statusBar.querySelector("#backup button") as HTMLButtonElement;
  inPanel.focus();
  return inPanel;
}

const CTRL_Z: KeyboardEventInit = { key: "z", code: "KeyZ", keyCode: 90, ctrlKey: true };

describe("typing and editing keys on a bar's button (brief, Elements and keys)", () => {
  it.each(BAR_BUTTONS)(
    "go from %s to the script, which hears each once and leaves a letter to be typed",
    (_, control) => {
      const { parts, focusedScript, script } = desk();
      (control(parts) as HTMLButtonElement).focus();
      const typed = pressKey({ key: "x", code: "KeyX", keyCode: 88 });
      expect(focusedScript).toEqual(["script"]);
      expect(script.heard.map(({ key, code, keyCode }) => [key, code, keyCode])).toEqual([
        ["x", "KeyX", 88],
      ]);
      expect(typed.defaultPrevented).toBe(false);
    },
  );

  it("are cancelled on the button when the script's own bindings take them, so they act once", () => {
    const { parts, focusedScript, script } = desk();
    script.takes.add("z");
    (parts.barRight.querySelector("button") as HTMLButtonElement).focus();
    const undo = pressKey(CTRL_Z);
    expect(undo.defaultPrevented).toBe(true);
    expect(focusedScript).toEqual(["script"]);
    expect(script.heard).toHaveLength(1);
    expect(script.heard[0]).toMatchObject({ ...CTRL_Z, shiftKey: false, altKey: false });
  });

  it("reach the script once from the script itself", () => {
    const { focusedScript, script } = desk();
    pressKey(CTRL_Z, script.dom);
    expect(focusedScript).toEqual([]);
    expect(script.heard).toHaveLength(1);
  });

  it("stay out of the script on an Export menu row and on its button while the menu is open", () => {
    const { parts, focusedScript, script } = desk();
    const trigger = openExportMenu(parts);
    expect(document.activeElement?.textContent).toBe("Export PDF…");
    for (const target of [document.activeElement, trigger]) {
      for (const init of [
        { key: "x" },
        { key: "Backspace" },
        { key: "v", ctrlKey: true },
        CTRL_Z,
      ]) {
        expect(pressKey(init, target).defaultPrevented, init.key).toBe(true);
      }
      expect(pressKey({ key: "c", ctrlKey: true }, target).defaultPrevented).toBe(false);
    }
    expect(focusedScript).toEqual([]);
    expect(script.heard).toEqual([]);
    expect(document.activeElement?.textContent).toBe("Export PDF…");
  });

  it("still reach Find's buttons, which undo the script themselves", () => {
    const { parts, focusedScript, script } = desk();
    const find = el("div", "pop find-bar");
    const matchCase = button("", "Aa");
    find.append(matchCase);
    parts.topbar.append(find);
    const heard: string[] = [];
    find.addEventListener("keydown", (event) => heard.push(event.key));
    matchCase.focus();
    expect(pressKey(CTRL_Z).defaultPrevented).toBe(true);
    expect(pressKey({ key: "x" }).defaultPrevented).toBe(true);
    expect(heard).toEqual(["z", "x"]);
    expect(focusedScript).toEqual([]);
    expect(script.heard).toEqual([]);
  });

  it("go to the script from the Export button again once its menu has closed", () => {
    const { parts, script } = desk();
    const trigger = openExportMenu(parts);
    pressEscape();
    expect(document.activeElement).toBe(trigger);
    pressKey({ key: "x" });
    expect(script.heard.map(({ key }) => key)).toEqual(["x"]);
  });

  it("stay out of the script on a backup panel button", () => {
    const { parts, focusedScript, script } = desk();
    const inPanel = focusInOpenBackupPanel(parts);
    expect(inPanel.textContent).toBe("Connect a repository…");
    for (const init of [{ key: "x" }, { key: "Delete" }, { key: "a", ctrlKey: true }, CTRL_Z]) {
      expect(pressKey(init).defaultPrevented, init.key).toBe(true);
    }
    expect(focusedScript).toEqual([]);
    expect(script.heard).toEqual([]);
    expect(document.activeElement).toBe(inPanel);
  });

  it("stay on the button while the script cannot be edited or lies under the title page", () => {
    const { parts, focusedScript, script } = desk();
    (parts.barRight.querySelector("button") as HTMLButtonElement).focus();
    script.editable = false;
    expect(pressKey({ key: "x" }).defaultPrevented).toBe(false);
    script.editable = true;
    parts.pages.inert = true;
    expect(pressKey(CTRL_Z).defaultPrevented).toBe(false);
    expect(focusedScript).toEqual([]);
    expect(script.heard).toEqual([]);
  });

  it("leave a composition under way to finish where it began", () => {
    const { parts, focusedScript, script } = desk();
    (parts.barRight.querySelector("button") as HTMLButtonElement).focus();
    expect(pressKey({ key: "e", isComposing: true }).defaultPrevented).toBe(false);
    expect(focusedScript).toEqual([]);
    expect(script.heard).toEqual([]);
  });
});

const CTRL_F: KeyboardEventInit = { key: "f", code: "KeyF", keyCode: 70, ctrlKey: true };
const CTRL_G: KeyboardEventInit = { key: "g", code: "KeyG", keyCode: 71, ctrlKey: true };
const CTRL_SHIFT_G: KeyboardEventInit = { ...CTRL_G, key: "G", shiftKey: true };

describe("Ctrl+F, Ctrl+G and Ctrl+Shift+G on a bar's button (brief, Elements and keys)", () => {
  it.each(BAR_BUTTONS)(
    "open Find, Go to page and Go to scene from %s, once each, without a key reaching the script",
    (_, control) => {
      const { parts, calls, script } = desk();
      (control(parts) as HTMLButtonElement).focus();
      expect(pressKey(CTRL_F).defaultPrevented).toBe(true);
      expect(calls).toEqual(["find"]);
      expect(pressKey(CTRL_G).defaultPrevented).toBe(true);
      expect(calls).toEqual(["find", "goToPage"]);
      expect(pressKey(CTRL_SHIFT_G).defaultPrevented).toBe(true);
      expect(calls).toEqual(["find", "goToPage", "goToScene"]);
      expect(script.heard).toEqual([]);
    },
  );

  it("open them from a bar in focus mode, which stays on", () => {
    const { desk: shown, parts, calls } = desk({ ...DEFAULT_SETTINGS, focus: true });
    (parts.barRight.querySelector("button") as HTMLButtonElement).focus();
    pressKey(CTRL_F);
    pressKey(CTRL_G);
    pressKey(CTRL_SHIFT_G);
    expect(calls).toEqual(["find", "goToPage", "goToScene"]);
    expect(shown.settings.focus).toBe(true);
  });

  it("are the script's own from the script, and a field's in a bar", () => {
    const { parts, calls, script } = desk();
    const field = el("input");
    parts.statusBar.append(field);
    for (const target of [script.dom, field]) {
      expect(pressKey(CTRL_F, target).defaultPrevented).toBe(false);
      expect(pressKey(CTRL_G, target).defaultPrevented).toBe(false);
      expect(pressKey(CTRL_SHIFT_G, target).defaultPrevented).toBe(false);
    }
    expect(calls).toEqual([]);
    expect(script.heard.map(({ key }) => key)).toEqual(["f", "g", "G"]);
  });

  it("open nothing from an Export menu row, its button while the menu is open, or the backup panel", () => {
    const { parts, calls } = desk();
    const trigger = openExportMenu(parts);
    const row = document.activeElement;
    const pressBothOn = (target: EventTarget | null) => {
      expect(pressKey(CTRL_F, target).defaultPrevented).toBe(false);
      expect(pressKey(CTRL_G, target).defaultPrevented).toBe(false);
      expect(pressKey(CTRL_SHIFT_G, target).defaultPrevented).toBe(false);
    };
    pressBothOn(row);
    pressBothOn(trigger);
    expect(trigger.getAttribute("aria-expanded")).toBe("true");
    pressBothOn(focusInOpenBackupPanel(parts));
    expect(calls).toEqual([]);
  });

  it("leave Ctrl+F on Find's buttons to Find, which takes it back to its field", () => {
    const { parts, calls } = desk();
    const find = el("div", "pop find-bar");
    const matchCase = button("", "Aa");
    find.append(matchCase);
    parts.topbar.append(find);
    const heard: string[] = [];
    find.addEventListener("keydown", (event) => heard.push(event.key));
    matchCase.focus();
    pressKey(CTRL_F);
    pressKey(CTRL_G);
    pressKey(CTRL_SHIFT_G);
    expect(heard).toEqual(["f", "g", "G"]);
    expect(calls).toEqual([]);
  });

  it("open them from the Export button again once its menu has closed", () => {
    const { parts, calls } = desk();
    openExportMenu(parts);
    pressEscape();
    pressKey(CTRL_F);
    expect(calls).toEqual(["find"]);
  });
});

const ALT_UP: KeyboardEventInit = { key: "ArrowUp", code: "ArrowUp", keyCode: 38, altKey: true };
const ALT_DOWN: KeyboardEventInit = {
  key: "ArrowDown",
  code: "ArrowDown",
  keyCode: 40,
  altKey: true,
};
const ALT_LEFT: KeyboardEventInit = {
  key: "ArrowLeft",
  code: "ArrowLeft",
  keyCode: 37,
  altKey: true,
};

describe("Alt+↑, Alt+↓ and Alt+← on a bar's button (brief, Elements and keys)", () => {
  it.each(BAR_BUTTONS)(
    "go to the previous and next scene and back from %s, once each, without the key reaching the script or the bar",
    (_, control) => {
      const { parts, calls, script } = desk();
      (control(parts) as HTMLButtonElement).focus();
      const heardInBars: string[] = [];
      for (const bar of [parts.topbar, parts.sidebar, parts.statusBar]) {
        bar.addEventListener("keydown", (event) => heardInBars.push(event.key));
      }
      expect(pressKey(ALT_UP).defaultPrevented).toBe(true);
      expect(pressKey(ALT_DOWN).defaultPrevented).toBe(true);
      expect(pressKey(ALT_LEFT).defaultPrevented).toBe(true);
      expect(calls).toEqual(["previousScene", "nextScene", "goBack"]);
      expect(script.heard).toEqual([]);
      expect(heardInBars).toEqual([]);
    },
  );

  it("go from a bar in focus mode, which stays on", () => {
    const { desk: shown, parts, calls } = desk({ ...DEFAULT_SETTINGS, focus: true });
    (parts.barRight.querySelector("button") as HTMLButtonElement).focus();
    pressKey(ALT_DOWN);
    expect(calls).toEqual(["nextScene"]);
    expect(shown.settings.focus).toBe(true);
  });

  it("are the script's own from the script, and a field's in a bar", () => {
    const { parts, calls, script } = desk();
    const field = el("input");
    parts.statusBar.append(field);
    for (const target of [script.dom, field]) {
      expect(pressKey(ALT_UP, target).defaultPrevented).toBe(false);
      expect(pressKey(ALT_DOWN, target).defaultPrevented).toBe(false);
      expect(pressKey(ALT_LEFT, target).defaultPrevented).toBe(false);
    }
    expect(calls).toEqual([]);
    expect(script.heard.map(({ key }) => key)).toEqual(["ArrowUp", "ArrowDown", "ArrowLeft"]);
  });

  it("stay out of the script on an Export menu row, its button while the menu is open, and the backup panel", () => {
    const { parts, calls, script } = desk();
    const trigger = openExportMenu(parts);
    const keepsAll = (target: EventTarget | null) => {
      expect(pressKey(ALT_UP, target).defaultPrevented).toBe(true);
      expect(pressKey(ALT_DOWN, target).defaultPrevented).toBe(true);
      expect(pressKey(ALT_LEFT, target).defaultPrevented).toBe(true);
    };
    keepsAll(document.activeElement);
    keepsAll(trigger);
    expect(trigger.getAttribute("aria-expanded")).toBe("true");
    keepsAll(focusInOpenBackupPanel(parts));
    expect(calls).toEqual([]);
    expect(script.heard).toEqual([]);
  });
});

function refusesInput(target: HTMLElement, inputType: string, data: string | null): boolean {
  const event = new InputEvent("beforeinput", {
    inputType,
    data,
    bubbles: true,
    cancelable: true,
  });
  target.dispatchEvent(event);
  return event.defaultPrevented;
}

describe("a key whose text is a control character types nothing in a field (brief, Elements and keys)", () => {
  function fields(parts: DeskParts) {
    const inABar = el("input");
    parts.topbar.append(inABar);
    const onTheTitlePage = el("textarea");
    document.body.append(onTheTitlePage);
    const inADialog = el("input");
    const dialog = el("dialog");
    dialog.append(inADialog);
    document.body.append(dialog);
    return [
      ["a bar's field", inABar],
      ["a title page field", onTheTitlePage],
      ["a dialog's field", inADialog],
    ] as const;
  }

  it("refuses Shift+Delete at a caret, typed by WebKitGTK as U+007F, wherever the field is", () => {
    for (const [where, field] of fields(desk().parts)) {
      expect(refusesInput(field, "insertText", "\u007f"), where).toBe(true);
      expect(refusesInput(field, "insertText", "a\u000bb"), where).toBe(true);
    }
  });

  it("types letters, a tab and a line break, and leaves deleting, cutting and pasting alone", () => {
    for (const [where, field] of fields(desk().parts)) {
      expect(refusesInput(field, "insertText", "é"), where).toBe(false);
      expect(refusesInput(field, "insertText", "\t"), where).toBe(false);
      expect(refusesInput(field, "insertText", "\n"), where).toBe(false);
      expect(refusesInput(field, "insertLineBreak", null), where).toBe(false);
      expect(refusesInput(field, "deleteByCut", null), where).toBe(false);
      expect(refusesInput(field, "deleteContentForward", null), where).toBe(false);
      expect(refusesInput(field, "insertFromPaste", "a\tb\nc"), where).toBe(false);
    }
  });

  it("leaves the script to its own rule", () => {
    const { script } = desk();
    expect(refusesInput(script.dom, "insertText", "\u007f")).toBe(false);
    expect(refusesInput(script.dom, "insertFromPaste", "a\u007fb")).toBe(false);
  });
});

describe("a paste into a field loses its control characters (brief, Storage)", () => {
  function pasting(field: HTMLInputElement | HTMLTextAreaElement, held: string, pasted: string) {
    const from = held.search(/[|{]/);
    const to = held.includes("}") ? held.indexOf("}") - 1 : from;
    field.value = held.replace(/[|{}]/g, "");
    field.setSelectionRange(from, to);
    const inputs: string[] = [];
    const hear = (event: Event) => {
      const { inputType, data } = event as InputEvent;
      inputs.push(`${inputType} ${JSON.stringify(data)} bubbles ${event.bubbles}`);
    };
    document.addEventListener("input", hear);
    onTestFinished(() => document.removeEventListener("input", hear));
    const refused = refusesInput(field, "insertFromPaste", pasted);
    return {
      refused,
      value: field.value,
      caret: [field.selectionStart, field.selectionEnd],
      inputs,
    };
  }

  function fields(parts: DeskParts) {
    const inABar = el("input");
    parts.topbar.append(inABar);
    const onTheTitlePage = el("textarea");
    const inADialog = el("input");
    const dialog = el("dialog");
    dialog.append(inADialog);
    document.body.append(onTheTitlePage, dialog);
    return { inABar, onTheTitlePage, inADialog };
  }

  it("puts the rest in at the caret, tells the field's listeners once, wherever the field is", () => {
    for (const [where, field] of Object.entries(fields(desk().parts))) {
      expect(pasting(field, "ab|cd", "P\u007fS\u0000"), where).toEqual({
        refused: true,
        value: "abPScd",
        caret: [4, 4],
        inputs: ['insertFromPaste "PS" bubbles true'],
      });
    }
  });

  it("puts it over a selection", () => {
    const { inABar } = fields(desk().parts);
    expect(pasting(inABar, "a{bc}d", "X\u001bY")).toMatchObject({ value: "aXYd", caret: [3, 3] });
  });

  it("undoes a filtered paste in a title field back to the selected text", () => {
    const { onTheTitlePage: field } = fields(desk().parts);
    fieldHistory(field);
    field.focus();
    pasting(field, "Low {water}", "t\u007fide");
    expect(field.value).toBe("Low tide");
    pressKey(CTRL_Z);
    expect([field.value, field.selectionStart, field.selectionEnd]).toEqual(["Low water", 4, 9]);
    pressKey(keys("Ctrl-y"));
    expect([field.value, field.selectionStart, field.selectionEnd]).toEqual(["Low tide", 8, 8]);
  });

  it("keeps tabs and line breaks where the field has lines", () => {
    const { onTheTitlePage } = fields(desk().parts);
    expect(pasting(onTheTitlePage, "x|y", "L1\u007f\nL2\tT\r\nL3\rL4\n")).toMatchObject({
      value: "xL1\nL2\tT\nL3\nL4\ny",
      caret: [15, 15],
    });
  });

  it("drops the line breaks at the end and makes each other one a space in a one-line field, as WebKitGTK's own paste does", () => {
    const { inABar } = fields(desk().parts);
    expect(pasting(inABar, "x|y", "\nL1\u007f\nL2\tT\r\nL3\rL4\r\n\n")).toMatchObject({
      value: "x L1 L2\tT L3 L4y",
      caret: [15, 15],
      inputs: ['insertFromPaste " L1 L2\\tT L3 L4" bubbles true'],
    });
  });

  it("leaves the field as it was when nothing else was pasted, selection and all", () => {
    const { inABar, onTheTitlePage } = fields(desk().parts);
    const untouched = { refused: true, value: "abcd", caret: [1, 3], inputs: [] };
    expect(pasting(inABar, "a{bc}d", "\u007f\u0000")).toEqual(untouched);
    expect(pasting(inABar, "a{bc}d", "\u007f\r\n")).toEqual(untouched);
    expect(pasting(onTheTitlePage, "a{bc}d", "\u001b")).toEqual(untouched);
  });

  it("gives a field without a caret none of such a paste", () => {
    const { inADialog } = fields(desk().parts);
    inADialog.type = "number";
    inADialog.value = "12";
    expect(refusesInput(inADialog, "insertFromPaste", "3\u007f4")).toBe(true);
    expect(inADialog.value).toBe("12");
  });

  it("leaves a paste without one to the field", () => {
    for (const [where, field] of Object.entries(fields(desk().parts))) {
      expect(pasting(field, "ab|", "plain\ttext\n"), where).toEqual({
        refused: false,
        value: "ab",
        caret: [2, 2],
        inputs: [],
      });
    }
  });
});

describe("a dead or Compose key on a bar's button, which WebKitGTK does not compose there (findings, Selection and input)", () => {
  function compositionLostOnAButton(key: string) {
    const shown = desk();
    (shown.parts.barRight.querySelector("button") as HTMLButtonElement).focus();
    expect(pressKey({ key }).defaultPrevented).toBe(true);
    expect(shown.focusedScript).toEqual(["script"]);
    expect(shown.script.heard).toEqual([]);
    return shown.script;
  }
  const heardBy = (script: ScriptHearingKeys) => script.heard.map(({ key }) => key);

  it("returns to the script and drops the letter a dead key's accent was for, with Shift held or not", () => {
    const script = compositionLostOnAButton("Dead");
    expect(pressKey({ key: "Shift" }, script.dom).defaultPrevented).toBe(false);
    expect(pressKey({ key: "E", shiftKey: true }, script.dom).defaultPrevented).toBe(true);
    expect(heardBy(script)).toEqual(["Shift"]);
    expect(pressKey({ key: "e" }, script.dom).defaultPrevented).toBe(false);
    expect(heardBy(script)).toEqual(["Shift", "e"]);
  });

  it("drops the two keys a Compose sequence usually takes, then types the next key, a hyphen included", () => {
    for (const [first, second, next] of [
      ["'", "e", "e"],
      ['"', "u", "-"],
      ["-", ">", "-"],
      ["(", "c", ")"],
    ] as const) {
      const script = compositionLostOnAButton("Compose");
      expect(pressKey({ key: first }, script.dom).defaultPrevented).toBe(true);
      expect(pressKey({ key: second }, script.dom).defaultPrevented).toBe(true);
      expect(pressKey({ key: next }, script.dom).defaultPrevented).toBe(false);
      expect(heardBy(script)).toEqual([next]);
      document.body.replaceChildren();
    }
  });

  it("drops every key of a sequence GTK goes on composing past two, then types the next key", () => {
    for (const sequence of [
      ["-", "-", "-"],
      ["-", "-", "."],
      ["'", '"', "u"],
      ["(", "1", "0", ")"],
      ["(", "5", "0"],
    ]) {
      const script = compositionLostOnAButton("Compose");
      for (const key of sequence) {
        expect(pressKey({ key }, script.dom).defaultPrevented, sequence.join("")).toBe(true);
      }
      expect(pressKey({ key: "-" }, script.dom).defaultPrevented, sequence.join("")).toBe(false);
      expect(heardBy(script)).toEqual(["-"]);
      document.body.replaceChildren();
    }
  });

  it("does not count Shift held for a key of the sequence", () => {
    const script = compositionLostOnAButton("Compose");
    for (const key of ["'", "Shift", '"', "u", "x"]) {
      pressKey({ key, shiftKey: key === '"' }, script.dom);
    }
    expect(heardBy(script)).toEqual(["Shift", "x"]);
  });

  it("takes Backspace inside a sequence to remove its last key, so the sequence goes on", () => {
    for (const [sequence, next] of [
      [["-", "-", "Backspace", "-", "-"], "x"],
      [["-", "Backspace", "x", "-"], "y"],
      [["(", "1", "0", "Backspace", "Backspace", "2", "0", ")"], "y"],
    ] as const) {
      const script = compositionLostOnAButton("Compose");
      for (const key of sequence) {
        expect(pressKey({ key }, script.dom).defaultPrevented, sequence.join(" ")).toBe(true);
      }
      expect(pressKey({ key: next }, script.dom).defaultPrevented, sequence.join(" ")).toBe(false);
      expect(heardBy(script)).toEqual([next]);
      document.body.replaceChildren();
    }
  });

  it("takes Backspace with Shift held as it takes Backspace", () => {
    const script = compositionLostOnAButton("Compose");
    for (const key of ["-", "-", "Shift", "Backspace", "-", "-", "x"]) {
      pressKey({ key, shiftKey: key === "Backspace" }, script.dom);
    }
    expect(heardBy(script)).toEqual(["Shift", "x"]);
  });

  it.each([
    ["Compose", []],
    ["Compose", ["-", "Backspace"]],
    ["Dead", []],
  ] as const)(
    "drops a Backspace straight after %s %j and ends the sequence, deleting nothing",
    (begunBy, taken) => {
      const script = compositionLostOnAButton(begunBy);
      for (const key of taken) pressKey({ key }, script.dom);
      expect(pressKey({ key: "Backspace" }, script.dom).defaultPrevented).toBe(true);
      expect(pressKey({ key: "Backspace" }, script.dom).defaultPrevented).toBe(false);
      expect(pressKey({ key: "e" }, script.dom).defaultPrevented).toBe(false);
      expect(heardBy(script)).toEqual(["Backspace", "e"]);
    },
  );

  it.each([
    ["Escape", { key: "Escape" }],
    ["Enter", { key: "Enter" }],
    ["Shift+Enter", { key: "Enter", shiftKey: true }],
    ["Tab", TAB],
    ["Shift+Tab", SHIFT_TAB_AS_WEBKITGTK_REPORTS_IT],
    ["Delete", { key: "Delete" }],
    ["Left", { key: "ArrowLeft" }],
    ["Shift+Right", { key: "ArrowRight", shiftKey: true }],
    ["Up", { key: "ArrowUp" }],
    ["Down", { key: "ArrowDown" }],
    ["Home", { key: "Home" }],
    ["End", { key: "End" }],
    ["Page Up", { key: "PageUp" }],
    ["Page Down", { key: "PageDown" }],
  ])("drops %s once, as the key that cancels the sequence", (_, cancelling) => {
    for (const [begunBy, taken] of [
      ["Compose", ["-", "-"]],
      ["Compose", []],
      ["Dead", []],
    ] as const) {
      const escapes = recordEscapesPassedOn();
      const script = compositionLostOnAButton(begunBy);
      for (const key of taken) pressKey({ key }, script.dom);
      expect(pressKey(cancelling, script.dom).defaultPrevented, begunBy).toBe(true);
      expect(heardBy(script)).toEqual([]);
      expect(escapes).toEqual([]);
      pressKey(cancelling, script.dom);
      pressKey({ key: "-" }, script.dom);
      expect(heardBy(script)).toEqual([cancelling.key, "-"]);
      document.body.replaceChildren();
    }
  });

  it.each(["F6", "Shift-F6", "F7", "Ctrl-z", "Ctrl-Backspace", "Ctrl-ArrowLeft", "Alt-x"])(
    "lets %s act where GTK would not, and drops nothing after it",
    (combo) => {
      const script = compositionLostOnAButton("Compose");
      pressKey({ key: "'" }, script.dom);
      pressKey(keys(combo), script.dom);
      expect(pressKey({ key: "e" }, script.dom).defaultPrevented).toBe(false);
      expect(heardBy(script)).toEqual([keys(combo).key, "e"]);
    },
  );

  function escapesTakenByWhatWasOpenBeforeTheSequence(): KeyboardEvent[] {
    const taken: KeyboardEvent[] = [];
    const openBeforeTheSequence = (event: KeyboardEvent) => {
      taken.push(event);
      return true;
    };
    takeEscape(openBeforeTheSequence);
    onTestFinished(() => releaseEscape(openBeforeTheSequence));
    return taken;
  }

  it("cancels the sequence with Escape before Find or anything else open takes that Escape", () => {
    const taken = escapesTakenByWhatWasOpenBeforeTheSequence();
    const cancelled = compositionLostOnAButton("Compose");
    pressKey({ key: "-" }, cancelled.dom);
    expect(pressEscape(cancelled.dom).defaultPrevented).toBe(true);
    expect(heardBy(cancelled)).toEqual([]);
    expect(taken).toEqual([]);
    pressEscape(cancelled.dom);
    expect(taken).toHaveLength(1);
    document.body.replaceChildren();
    const finished = compositionLostOnAButton("Compose");
    for (const key of ["'", "e"]) pressKey({ key }, finished.dom);
    pressEscape(finished.dom);
    expect(taken).toHaveLength(2);
  });

  it.each(["Ctrl-Escape", "Alt-Escape"])(
    "lets %s close what is open at once, as any held key acts, and drops nothing after it",
    (combo) => {
      const taken = escapesTakenByWhatWasOpenBeforeTheSequence();
      const script = compositionLostOnAButton("Compose");
      pressKey({ key: "-" }, script.dom);
      pressKey(keys(combo), script.dom);
      expect(taken).toHaveLength(1);
      expect(pressKey({ key: "e" }, script.dom).defaultPrevented).toBe(false);
      pressEscape(script.dom);
      expect(taken).toHaveLength(2);
    },
  );

  it.each([
    ["a key that still acts", (script: ScriptHearingKeys) => pressKey({ key: "F6" }, script.dom)],
    [
      "a Backspace with no key to take back",
      (script: ScriptHearingKeys) => pressKey({ key: "Backspace" }, script.dom),
    ],
    [
      "a cancelling key other than Escape",
      (script: ScriptHearingKeys) => pressKey({ key: "Enter" }, script.dom),
    ],
    [
      "a click",
      (script: ScriptHearingKeys) =>
        script.dom.dispatchEvent(new Event("pointerdown", { bubbles: true })),
    ],
  ])("gives the next Escape to what is open once the sequence has ended at %s", (_, end) => {
    const taken = escapesTakenByWhatWasOpenBeforeTheSequence();
    const script = compositionLostOnAButton("Compose");
    end(script);
    expect(taken).toEqual([]);
    pressEscape(script.dom);
    expect(taken).toHaveLength(1);
  });

  it("leaves alone a second Compose, which arrives unidentified and composes in the script", () => {
    const script = compositionLostOnAButton("Compose");
    pressKey({ key: "-" }, script.dom);
    expect(pressKey({ key: "Unidentified", keyCode: 229 }, script.dom).defaultPrevented).toBe(
      false,
    );
    expect(pressKey({ key: "-" }, script.dom).defaultPrevented).toBe(false);
    expect(heardBy(script)).toEqual(["Unidentified", "-"]);
  });

  it("drops nothing once a click comes first", () => {
    const afterAClick = compositionLostOnAButton("Dead");
    afterAClick.dom.dispatchEvent(new Event("pointerdown", { bubbles: true }));
    pressKey({ key: "e" }, afterAClick.dom);
    expect(heardBy(afterAClick)).toEqual(["e"]);
    document.body.replaceChildren();
    const afterAClickInALongerSequence = compositionLostOnAButton("Compose");
    pressKey({ key: "-" }, afterAClickInALongerSequence.dom);
    pressKey({ key: "-" }, afterAClickInALongerSequence.dom);
    afterAClickInALongerSequence.dom.dispatchEvent(new Event("pointerdown", { bubbles: true }));
    pressKey({ key: "-" }, afterAClickInALongerSequence.dom);
    expect(heardBy(afterAClickInALongerSequence)).toEqual(["-"]);
  });

  it("stays out of the script in an open menu, letter and all", () => {
    const { parts, focusedScript, script } = desk();
    openExportMenu(parts);
    for (const key of ["Dead", "e", "Compose", "'", "e"]) {
      expect(pressKey({ key }).defaultPrevented, key).toBe(true);
    }
    expect(focusedScript).toEqual([]);
    expect(script.heard).toEqual([]);
  });
});

describe("resizing the docked scene list", () => {
  const handle = ({ sidebar }: DeskParts) => sidebar.querySelector<HTMLElement>("[role=separator]");
  const pointer = (edge: HTMLElement, type: string, clientX: number) =>
    edge.dispatchEvent(new PointerEvent(type, { clientX, pointerId: 7, cancelable: true }));

  it("previews both limits, refits as it moves and saves only the released width", () => {
    const { parts, saved, covered, zooms } = desk({ ...DEFAULT_SETTINGS, fit: "width" });
    const edge = handle(parts) as HTMLElement;
    expect(pointer(edge, "pointerdown", 282)).toBe(false);
    pointer(edge, "pointermove", 15);
    expect(covered.at(-1)?.left).toBe(220);
    expect(zooms.at(-1)).toBe(1.44);
    pointer(edge, "pointermove", 900);
    expect(covered.at(-1)?.left).toBe(480);
    expect(zooms.at(-1)).toBe(1.12);
    expect(saved).toEqual([]);
    pointer(edge, "pointerup", 402);
    expect(covered.at(-1)?.left).toBe(400);
    expect(zooms.at(-1)).toBe(1.22);
    expect(saved.map((s) => s.sidebarWidth)).toEqual([400]);
    const reopened = desk(readSettings(writeSettings(saved[0] as Settings)));
    expect(reopened.covered.at(-1)?.left).toBe(400);
    expect(reopened.zooms.at(-1)).toBe(1.22);
  });

  it.each(["Escape", "pointercancel", "lostpointercapture"])(
    "restores the starting width on %s before release",
    (cancel) => {
      const { parts, saved, covered, focusedScript } = desk({
        ...DEFAULT_SETTINGS,
        sidebarWidth: 350,
      });
      const edge = handle(parts) as HTMLElement;
      edge.focus();
      pointer(edge, "pointerdown", 350);
      pointer(edge, "pointermove", 230);
      expect(covered.at(-1)?.left).toBe(230);
      pressKey({ key: "End" });
      if (cancel === "Escape") expect(pressEscape().defaultPrevented).toBe(true);
      else pointer(edge, cancel, 230);
      pointer(edge, "pointerup", 230);
      expect(covered.at(-1)?.left).toBe(350);
      expect(focusedScript).toEqual([]);
      expect(saved).toEqual([]);
    },
  );

  it("drops an unfinished drag when the window can no longer dock the saved pane", () => {
    const { parts, saved, resize, covered } = desk();
    const edge = handle(parts) as HTMLElement;
    pointer(edge, "pointerdown", 280);
    pointer(edge, "pointermove", 470);
    resize(1200);
    expect(covered.at(-1)?.left).toBe(340);
    resize(1139);
    pointer(edge, "pointerup", 470);
    expect(covered.at(-1)?.left).toBe(0);
    resize(1140);
    expect(covered.at(-1)?.left).toBe(280);
    expect(saved).toEqual([]);
  });

  it("steps, stops, and resets by key or double click without sending keys to the script", () => {
    const { parts, saved, script, covered } = desk();
    const edge = handle(parts) as HTMLElement;
    edge.focus();
    for (const [key, width] of [
      ["Home", 220],
      ["ArrowLeft", 220],
      ["ArrowRight", 236],
      ["End", 480],
      ["ArrowRight", 480],
      ["ArrowLeft", 464],
      ["Enter", 280],
      ["End", 480],
    ] as const) {
      expect(pressKey({ key }).defaultPrevented).toBe(true);
      expect(edge.getAttribute("aria-valuenow")).toBe(String(width));
      expect(covered.at(-1)?.left).toBe(width);
    }
    edge.dispatchEvent(new MouseEvent("dblclick"));
    expect(saved.map((s) => s.sidebarWidth)).toEqual([220, 236, 480, 464, 280, 480, 280]);
    expect(script.heard).toEqual([]);
  });

  it.each([0, 12])(
    "reserves the paper with a %i px scrollbar and caps only the overlay",
    (gutter) => {
      const { parts, resize, saved, covered, focusedScript } = desk({
        ...DEFAULT_SETTINGS,
        sidebarWidth: 400,
      });
      const edge = handle(parts) as HTMLElement;
      const toggle = parts.barLeft.querySelector("button") as HTMLButtonElement;
      Object.defineProperty(document.documentElement, "clientWidth", {
        configurable: true,
        get: () => innerWidth - gutter,
      });
      onTestFinished(() => {
        Reflect.deleteProperty(document.documentElement, "clientWidth");
      });
      resize(1260);
      edge.focus();
      pressKey({ key: "End" });
      expect(edge.getAttribute("aria-valuemax")).toBe("400");
      pointer(edge, "pointerdown", 400);
      pointer(edge, "pointerup", 700);
      expect(covered.at(-1)?.left).toBe(400);
      resize(1259);
      expect(focusedScript).toEqual(["script"]);
      expect(covered.at(-1)?.left).toBe(0);
      resize(1100);
      toggle.click();
      expect(handle(parts)).toBeNull();
      expect(covered.at(-1)?.left).toBe(400);
      resize(390);
      expect(covered.at(-1)?.left).toBe(342);
      resize(420);
      expect(covered.at(-1)?.left).toBe(372);
      resize(1260);
      expect(covered.at(-1)?.left).toBe(400);
      expect(handle(parts)).not.toBeNull();
      expect(saved).toEqual([]);
    },
  );
});

describe("the desk's settings on screen (brief, Look)", () => {
  const ENTERED = "Focus mode · Ctrl+Shift+F or Esc to leave";
  const TYPEWRITER_ON = "Typewriter scrolling is on · Ctrl+Shift+T turns it off";
  const BARS_SHOWN = { top: 52, left: 280 };
  const NOTHING_COVERED = { top: 0, left: 0 };

  function control(root: HTMLElement, selector: string): HTMLButtonElement {
    return root.querySelector(selector) as HTMLButtonElement;
  }

  function revealTopBarAtTheEdge(): void {
    document.dispatchEvent(new PointerEvent("pointermove", { clientY: 0 }));
  }

  it.each([
    ["width", 136, 171, 100, 134, 82],
    ["page", 71, 80, 71, 71, 71],
  ] as const)(
    "refits %s to the desk, never the overlay or scrollbar",
    (fit, wide, focus, docked, collapsed, narrow) => {
      vi.stubGlobal("innerHeight", 900);
      const { desk: shown, parts, resize, zooms, saved } = desk({ ...DEFAULT_SETTINGS, fit });
      const scale = () => control(parts.statusLeft, ".zoom-shown").textContent;
      expect(scale()).toBe(`${wide}%`);
      shown.set({ focus: true });
      expect(scale()).toBe(`${focus}%`);
      shown.showReading(true);
      expect(scale()).toBe(`${wide}%`);
      shown.showReading(false);
      expect(scale()).toBe(`${focus}%`);
      shown.set({ focus: false });
      resize(1140);
      expect(scale()).toBe(`${docked}%`);
      control(parts.barLeft, ".side-toggle").click();
      expect(scale()).toBe(`${collapsed}%`);
      resize(720);
      control(parts.barLeft, ".side-toggle").click();
      expect(scale()).toBe(`${narrow}%`);
      const applied = [...zooms];
      for (const width of [708, 720, 708]) {
        Object.defineProperty(document.documentElement, "clientWidth", {
          configurable: true,
          value: width,
        });
        resize(720);
      }
      Reflect.deleteProperty(document.documentElement, "clientWidth");
      expect(zooms).toEqual(applied);
      expect(saved).toHaveLength(3);
      resize(390);
      expect(scale()).toBe("50%");
      control(parts.statusLeft, "[aria-label='Zoom out']").click();
      expect(shown.settings.fit).toBe(fit);
      vi.stubGlobal("innerHeight", 3000);
      resize(2400);
      expect(scale()).toBe("200%");
    },
  );

  it("fits a page under the second header row even without another width change", () => {
    vi.stubGlobal("innerHeight", 800);
    const { resize, zooms } = desk({ ...DEFAULT_SETTINGS, fit: "page" }, undefined, 587);
    resize(586);
    vi.stubGlobal("innerHeight", 740);
    resize(586);
    expect(zooms).toEqual([0.62, 0.59, 0.53]);
  });

  it("checks the fit even at 100%, returns to fixed 100% and steps from the displayed scale", () => {
    vi.stubGlobal("innerHeight", 900);
    const { parts, desk: shown, resize, saved } = desk(DEFAULT_SETTINGS, undefined, 1140);
    const value = control(parts.statusLeft, ".zoom-shown");
    const choose = (choice: string) => {
      pressOnAButton(value, "Enter");
      const rows = parts.statusLeft.querySelectorAll<HTMLButtonElement>("[role=menuitemradio]");
      const row = [...rows].find((item) => item.textContent === choice);
      expect(row).toBeDefined();
      row?.click();
    };
    choose("Fit width");
    expect(value.title).toBe("Zoom 100% · Fit width");
    pressOnAButton(value, "Enter");
    expect(document.activeElement?.textContent).toBe("Fit width");
    pressEscape();
    expect(document.activeElement).toBe(value);
    choose("100%");
    resize(1440);
    expect(value.title).toBe("Zoom 100%");
    choose("Fit width");
    expect(value.getAttribute("aria-label")).toBe("Zoom 136% · Fit width");
    control(parts.statusLeft, "[aria-label='Zoom in']").click();
    expect(shown.settings).toMatchObject({ zoom: 1.5, fit: null });
    choose("Fit page");
    expect(saved.at(-1)).toMatchObject({ zoom: 1.5, fit: "page" });
    pressKey(keys("Ctrl--"));
    expect(shown.settings).toMatchObject({ zoom: 0.7, fit: null });
    resize(720);
    expect(value.title).toBe("Zoom 70%");
  });

  it("zooms in and out a step at a time, saving each zoom and showing it as a percentage", () => {
    const { parts, saved, zooms } = desk();
    const zoomIn = control(parts.statusLeft, "[aria-label='Zoom in']");
    const zoomOut = control(parts.statusLeft, "[aria-label='Zoom out']");
    const shown = parts.statusLeft.querySelector(".zoom-shown") as HTMLElement;
    expect(shown.textContent).toBe("100%");
    zoomIn.click();
    expect(shown.textContent).toBe("110%");
    expect(document.body.style.getPropertyValue("--desk-zoom")).toBe("1.1");
    zoomOut.click();
    zoomOut.click();
    expect(shown.textContent).toBe("90%");
    expect(document.body.style.getPropertyValue("--desk-zoom")).toBe("0.9");
    expect(zooms).toEqual([1, 1.1, 1, 0.9]);
    expect(saved).toEqual([
      { ...DEFAULT_SETTINGS, zoom: 1.1 },
      { ...DEFAULT_SETTINGS, zoom: 1 },
      { ...DEFAULT_SETTINGS, zoom: 0.9 },
    ]);
  });

  it("marks the zoom step that can go no further without disabling it, and clears the mark one step in", () => {
    const { parts, saved } = desk({ ...DEFAULT_SETTINGS, zoom: 0.6 });
    const zoomIn = control(parts.statusLeft, "[aria-label='Zoom in']");
    const zoomOut = control(parts.statusLeft, "[aria-label='Zoom out']");
    const shown = parts.statusLeft.querySelector(".zoom-shown") as HTMLElement;
    const marked = () => [zoomOut, zoomIn].map((step) => step.getAttribute("aria-disabled"));
    expect(marked()).toEqual([null, null]);
    zoomOut.focus();
    zoomOut.click();
    expect([shown.textContent, marked()]).toEqual(["50%", ["true", null]]);
    expect([zoomOut.disabled, document.activeElement]).toEqual([false, zoomOut]);
    zoomOut.click();
    expect([shown.textContent, saved]).toEqual(["50%", [{ ...DEFAULT_SETTINGS, zoom: 0.5 }]]);
    pressKey({ key: "=", ctrlKey: true });
    expect([shown.textContent, marked()]).toEqual(["60%", [null, null]]);

    for (let step = 0; step < 8; step++) zoomIn.click();
    expect([shown.textContent, marked()]).toEqual(["175%", [null, null]]);
    pressKey({ key: "=", ctrlKey: true });
    expect([shown.textContent, marked()]).toEqual(["200%", [null, "true"]]);
    expect(zoomIn.disabled).toBe(false);
    const savedAtTheLimit = saved.length;
    zoomIn.click();
    expect([shown.textContent, saved.length]).toEqual(["200%", savedAtTheLimit]);
    zoomOut.click();
    expect([shown.textContent, marked()]).toEqual(["175%", [null, null]]);
  });

  it("marks a zoom step when the window opens at its limit", () => {
    const { parts } = desk({ ...DEFAULT_SETTINGS, zoom: 2 });
    const steps = [...parts.statusLeft.querySelectorAll(".zoom-step")];
    expect(steps.map((step) => step.getAttribute("aria-disabled"))).toEqual([null, "true"]);
  });

  it("switches the window from dark to light to E-ink and round again, saving the theme and naming the one it switches to", () => {
    const { parts, saved } = desk();
    const root = document.documentElement;
    const themeSwitch = control(parts.barRight, ".theme-switch");
    expect(root.dataset.theme).toBe("dark");
    expect(themeSwitch.getAttribute("aria-label")).toBe("Switch to light theme");
    expect(themeSwitch.title).toBe("Switch to light theme");
    themeSwitch.click();
    expect(root.dataset.theme).toBe("light");
    expect(themeSwitch.getAttribute("aria-label")).toBe("Switch to E-ink theme");
    expect(themeSwitch.title).toBe("Switch to E-ink theme");
    themeSwitch.click();
    expect(root.dataset.theme).toBe("eink");
    expect(themeSwitch.getAttribute("aria-label")).toBe("Switch to dark theme");
    expect(themeSwitch.title).toBe("Switch to dark theme");
    themeSwitch.click();
    expect(root.dataset.theme).toBe("dark");
    expect(themeSwitch.getAttribute("aria-label")).toBe("Switch to light theme");
    expect(saved).toEqual([
      { ...DEFAULT_SETTINGS, theme: "light" },
      { ...DEFAULT_SETTINGS, theme: "eink" },
      DEFAULT_SETTINGS,
    ]);
  });

  it("gives out a second theme switch that always agrees with its own", () => {
    const { desk: shown, parts, saved } = desk({ ...DEFAULT_SETTINGS, theme: "eink" });
    const own = control(parts.barRight, ".theme-switch");
    const other = shown.newThemeSwitch();
    const names = () => [own, other].map((dom) => [dom.title, dom.getAttribute("aria-label")]);
    const both = (name: string) => [
      [name, name],
      [name, name],
    ];
    expect(names()).toEqual(both("Switch to dark theme"));
    other.click();
    expect(document.documentElement.dataset.theme).toBe("dark");
    expect(names()).toEqual(both("Switch to light theme"));
    expect(other.innerHTML).toBe(own.innerHTML);
    own.click();
    expect(names()).toEqual(both("Switch to E-ink theme"));
    expect(other.innerHTML).toBe(own.innerHTML);
    expect(saved.map(({ theme }) => theme)).toEqual(["dark", "light"]);
  });

  it("hides and shows the sidebar, uncovering its width for the script, without focus mode", () => {
    const { parts, saved, calls, covered, toasts } = desk();
    const toggle = control(parts.barLeft, "[aria-label='Scenes']");
    expect(toggle.getAttribute("aria-pressed")).toBe("true");
    expect(toggle.title).toBe("Hide the sidebar");
    toggle.click();
    expect(document.body.classList.contains("sidebar-collapsed")).toBe(true);
    expect(document.body.classList.contains("focus")).toBe(false);
    expect(toggle.getAttribute("aria-pressed")).toBe("false");
    expect(toggle.title).toBe("Show the sidebar");
    toggle.click();
    expect(document.body.classList.contains("sidebar-collapsed")).toBe(false);
    expect(toggle.getAttribute("aria-pressed")).toBe("true");
    expect(covered).toEqual([BARS_SHOWN, { ...BARS_SHOWN, left: 0 }, BARS_SHOWN]);
    expect(saved).toEqual([{ ...DEFAULT_SETTINGS, sidebarCollapsed: true }, DEFAULT_SETTINGS]);
    expect(calls).toEqual([]);
    expect(toasts).toEqual([]);
  });

  it.each([false, true])(
    "keeps the docked preference (collapsed: %s) through overlay navigation",
    (sidebarCollapsed) => {
      const { parts, saved, covered, focusedScript, resize } = desk({
        ...DEFAULT_SETTINGS,
        sidebarCollapsed,
      });
      resize(1134);
      const toggle = control(parts.barLeft, ".side-toggle");
      expect(toggle.getAttribute("aria-pressed")).toBe("false");
      expect(covered.at(-1)?.left).toBe(0);
      toggle.click();
      expect(parts.sidebar.contains(document.activeElement)).toBe(true);
      expect(covered.at(-1)).toEqual(BARS_SHOWN);
      expect(pressEscape().defaultPrevented).toBe(true);
      expect(focusedScript).toEqual(["script"]);
      expect(covered.at(-1)?.left).toBe(0);
      toggle.click();
      const clear = button("scenes-filter-clear");
      parts.sidebar.append(clear);
      clear.click();
      expect(toggle.getAttribute("aria-pressed")).toBe("true");
      control(parts.sidebar, ".scene").click();
      expect(toggle.getAttribute("aria-pressed")).toBe("false");
      expect(covered.at(-1)?.left).toBe(0);
      resize(1140);
      expect(toggle.getAttribute("aria-pressed")).toBe(String(!sidebarCollapsed));
      expect(covered.at(-1)?.left).toBe(sidebarCollapsed ? 0 : BARS_SHOWN.left);
      expect(saved).toEqual([]);
    },
  );

  it("saves nothing when a change leaves every setting as it was", () => {
    const { desk: shown, saved } = desk();
    shown.set({});
    shown.set({
      zoom: 1,
      theme: "dark",
      focus: false,
      sidebarCollapsed: false,
      typewriter: false,
      project: null,
    });
    expect(saved).toEqual([]);
  });

  it("saves a change of project, for Tir to reopen it", () => {
    const { desk: shown, saved } = desk();
    shown.set({ project: "Harbour" });
    expect(saved).toEqual([{ ...DEFAULT_SETTINGS, project: "Harbour" }]);
  });

  it("saves the places kept in drafts at once, and not again for the same list", () => {
    const { desk: shown, saved } = desk();
    const at = { project: "salt", draft: "first", folder: "Salt Line", file: "First Draft.tir" };
    const places = [keptPlace(null, at, { texts: ["Rain."], caret: { element: 0, offset: 2 } })];
    shown.set({ places });
    shown.set({ places });
    expect(saved).toEqual([{ ...DEFAULT_SETTINGS, places }]);
  });

  it("entering focus mode from a bar tells the side, then sends the keys back to the script", () => {
    const { desk: shown, parts, saved, calls, covered, toasts } = desk();
    (parts.sidebar.querySelector("button") as HTMLButtonElement).focus();
    shown.set({ focus: true });
    expect(calls).toEqual(["enteredFocusMode", "focusScript"]);
    expect(document.body.classList.contains("focus")).toBe(true);
    expect(control(parts.barRight, "[aria-label='Focus mode']").getAttribute("aria-pressed")).toBe(
      "true",
    );
    expect(covered.at(-1)).toEqual(NOTHING_COVERED);
    expect(toasts).toEqual([ENTERED]);
    expect(saved).toEqual([{ ...DEFAULT_SETTINGS, focus: true }]);
  });

  it("entering focus mode from the script tells the side and leaves the keys where they are", () => {
    const { desk: shown, calls } = desk();
    shown.set({ focus: true });
    expect(calls).toEqual(["enteredFocusMode"]);
  });

  it("returns the keys to the script when leaving focus mode closes the scene overlay", () => {
    const {
      desk: shown,
      parts,
      resize,
      focusedScript,
    } = desk({ ...DEFAULT_SETTINGS, focus: true });
    resize(720);
    control(parts.barLeft, ".side-toggle").click();
    expect(parts.sidebar.contains(document.activeElement)).toBe(true);
    shown.set({ focus: false });
    expect(focusedScript).toEqual(["script"]);
    expect(control(parts.barLeft, ".side-toggle").getAttribute("aria-pressed")).toBe("false");
  });

  it("leaving focus mode brings the bars back and hides the revealed top bar", () => {
    const { desk: shown, parts, calls, covered, toasts } = desk();
    shown.set({ focus: true });
    revealTopBarAtTheEdge();
    expect(parts.topbar.classList.contains("revealed")).toBe(true);
    shown.set({ focus: false });
    expect(parts.topbar.classList.contains("revealed")).toBe(false);
    expect(document.body.classList.contains("focus")).toBe(false);
    expect(control(parts.barRight, "[aria-label='Focus mode']").getAttribute("aria-pressed")).toBe(
      "false",
    );
    expect(covered.at(-1)).toEqual(BARS_SHOWN);
    expect(calls).toEqual(["enteredFocusMode"]);
    expect(toasts).toEqual([ENTERED]);
  });

  it("hiding the sidebar in focus mode keeps the top bar revealed and doesn't enter focus mode again", () => {
    const { parts, saved, calls, covered, toasts, desk: shown } = desk();
    shown.set({ focus: true });
    revealTopBarAtTheEdge();
    control(parts.barLeft, "[aria-label='Scenes']").click();
    expect(document.body.classList.contains("sidebar-collapsed")).toBe(true);
    expect(parts.topbar.classList.contains("revealed")).toBe(true);
    expect(covered.at(-1)).toEqual(NOTHING_COVERED);
    expect(calls).toEqual(["enteredFocusMode"]);
    expect(toasts).toEqual([ENTERED]);
    expect(saved.at(-1)).toEqual({ ...DEFAULT_SETTINGS, focus: true, sidebarCollapsed: true });
  });

  it("keeps the revealed top bar while the pointer crosses the gap to a Find bar moved below it, but not beside the bar", () => {
    const { desk: shown, parts } = desk();
    shown.set({ focus: true });
    const find = document.createElement("div");
    find.className = "find-bar displaced";
    find.getBoundingClientRect = () => new DOMRect(500, 120, 480, 48);
    parts.topbar.append(find);
    revealTopBarAtTheEdge();
    document.dispatchEvent(new PointerEvent("pointermove", { clientX: 500, clientY: 100 }));
    expect(parts.topbar.classList.contains("revealed")).toBe(true);
    document.dispatchEvent(new PointerEvent("pointermove", { clientX: 979, clientY: 119 }));
    expect(parts.topbar.classList.contains("revealed")).toBe(true);
    document.dispatchEvent(new PointerEvent("pointermove", { clientX: 499, clientY: 100 }));
    expect(parts.topbar.classList.contains("revealed")).toBe(false);
  });

  it("keeps the script where it was on screen as the bars go and come back", () => {
    scrollTo(0, 500);
    const { desk: shown } = desk();
    shown.set({ focus: true });
    expect(scrollY).toBe(448);
    shown.set({ focus: false });
    expect(scrollY).toBe(500);
  });

  it("shows both bars over Focus mode while reading, keeping the script in place and Focus mode's setting", () => {
    scrollTo(0, 500);
    const { desk: shown, parts, saved, covered } = desk({ ...DEFAULT_SETTINGS, focus: true });
    const focusButton = control(parts.barRight, "[aria-label='Focus mode']");
    revealTopBarAtTheEdge();
    shown.showReading(true);
    expect(document.documentElement.classList.contains("reading")).toBe(true);
    expect(document.body.classList.contains("focus")).toBe(false);
    expect(parts.topbar.classList.contains("revealed")).toBe(false);
    expect(covered.at(-1)).toEqual(BARS_SHOWN);
    expect(scrollY).toBe(552);
    expect(focusButton.getAttribute("aria-disabled")).toBe("true");
    expect(focusButton.getAttribute("aria-pressed")).toBe("true");
    revealTopBarAtTheEdge();
    expect(parts.topbar.classList.contains("revealed")).toBe(false);
    focusButton.click();
    expect(shown.settings.focus).toBe(true);
    shown.showReading(false);
    expect(document.documentElement.classList.contains("reading")).toBe(false);
    expect(document.body.classList.contains("focus")).toBe(true);
    expect(covered.at(-1)).toEqual(NOTHING_COVERED);
    expect(scrollY).toBe(500);
    expect(focusButton.hasAttribute("aria-disabled")).toBe(false);
    expect(saved).toEqual([]);
  });

  it("refuses Focus mode by key while reading, and gives the bars a stay without moving the script outside it", () => {
    scrollTo(0, 500);
    const { desk: shown, saved, script, covered } = desk();
    shown.showReading(true);
    expect(pressKey(keys("Ctrl-Shift-F"), script.dom).defaultPrevented).toBe(true);
    expect(shown.settings.focus).toBe(false);
    expect(document.body.classList.contains("focus")).toBe(false);
    expect(covered).toEqual([BARS_SHOWN]);
    expect(scrollY).toBe(500);
    expect(saved).toEqual([]);
    shown.showReading(false);
    pressKey(keys("Ctrl-Shift-F"), script.dom);
    expect(shown.settings.focus).toBe(true);
  });

  it("leaves reading by Back to writing, and sends a key from a bar's button to the script being read once, typing nothing", () => {
    const { desk: shown, parts, calls, focusedScript, script } = desk();
    script.editable = false;
    shown.showReading(true);
    (parts.barRight.querySelector("button") as HTMLButtonElement).focus();
    const typed = pressKey({ key: "x", code: "KeyX", keyCode: 88 });
    expect(focusedScript).toEqual(["script"]);
    expect(script.heard.map(({ key }) => key)).toEqual(["x"]);
    expect(typed.defaultPrevented).toBe(true);
    parts.backToWriting.click();
    expect(calls).toEqual(["focusScript", "leaveReading"]);
  });

  it("turns the page being read from the script and from nowhere, but not with a dialog in front or the window held, nor while writing", () => {
    const { desk: shown, parts, calls, script } = desk();
    const nowhere = document.body;
    expect(pressKey({ key: "PageDown" }, nowhere).defaultPrevented).toBe(false);
    expect(pressKey({ key: "PageDown" }, script.dom).defaultPrevented).toBe(false);
    shown.showReading(true);
    expect(pressKey({ key: "PageDown" }, script.dom).defaultPrevented).toBe(true);
    expect(pressKey({ key: " " }, nowhere).defaultPrevented).toBe(true);
    expect(pressKey({ key: "End", ctrlKey: true }, nowhere).defaultPrevented).toBe(true);
    expect(script.heard.map(({ key }) => key)).toEqual(["PageDown", "PageDown"]);
    const dialog = new Dialog("dialog", "dialog-title");
    dialog.element.append(button());
    document.body.append(dialog.element);
    dialog.showModal();
    Object.defineProperty(dialog.element, "scrollHeight", { value: 700 });
    Object.defineProperty(dialog.element, "clientHeight", { value: 300 });
    expect(pressKey({ key: "PageDown" }, nowhere).defaultPrevented).toBe(true);
    expect(dialog.element.scrollTop).toBe(150);
    dialog.close();
    parts.canvas.setAttribute("inert", "");
    expect(pressKey({ key: "Home" }, nowhere).defaultPrevented).toBe(false);
    parts.canvas.removeAttribute("inert");
    pressKey({ key: "PageUp" }, nowhere);
    expect(calls).toEqual(["nextPage", "nextPage", "lastPage", "previousPage"]);
  });

  it("turns typewriter scrolling on and off by Ctrl+Shift+T in the script, saying which and saving it", () => {
    const { saved, toasts, typewriters, script } = desk();
    expect(pressKey(keys("Ctrl-Shift-T"), script.dom).defaultPrevented).toBe(true);
    expect(typewriters).toEqual([false, true]);
    expect(toasts).toEqual([TYPEWRITER_ON]);
    expect(saved).toEqual([{ ...DEFAULT_SETTINGS, typewriter: true }]);
    pressKey(keys("Ctrl-Shift-t"), script.dom);
    expect(typewriters).toEqual([false, true, false]);
    expect(toasts).toEqual([TYPEWRITER_ON, "Typewriter scrolling is off"]);
    expect(saved.at(-1)).toEqual(DEFAULT_SETTINGS);
  });

  it("turns typewriter scrolling on from a bar's button, leaving the keys on the button", () => {
    const { parts, typewriters, focusedScript, toasts } = desk({
      ...DEFAULT_SETTINGS,
      focus: true,
    });
    const scene = parts.sidebar.querySelector("button") as HTMLButtonElement;
    scene.focus();
    expect(pressKey(keys("Ctrl-Shift-T")).defaultPrevented).toBe(true);
    expect(typewriters.at(-1)).toBe(true);
    expect(document.activeElement).toBe(scene);
    expect(focusedScript).toEqual([]);
    expect(toasts.at(-1)).toBe(TYPEWRITER_ON);
  });

  it("opens with typewriter scrolling as the settings left it, saying nothing", () => {
    const { saved, toasts, typewriters } = desk({ ...DEFAULT_SETTINGS, typewriter: true });
    expect(typewriters).toEqual([true]);
    expect(toasts).toEqual([]);
    expect(saved).toEqual([]);
  });

  it("opens in focus mode with the sidebar hidden, showing how to leave, without scrolling or telling the side it entered", () => {
    scrollTo(0, 500);
    const { parts, calls, covered, saved, toasts } = desk({
      ...DEFAULT_SETTINGS,
      focus: true,
      sidebarCollapsed: true,
    });
    expect(document.body.classList.contains("focus")).toBe(true);
    expect(document.body.classList.contains("sidebar-collapsed")).toBe(true);
    expect(scrollY).toBe(500);
    expect(control(parts.barRight, "[aria-label='Focus mode']").getAttribute("aria-pressed")).toBe(
      "true",
    );
    expect(covered).toEqual([NOTHING_COVERED]);
    expect(calls).toEqual([]);
    expect(saved).toEqual([]);
    expect(toasts).toEqual([ENTERED]);
  });
});

describe("the header's Reading mode button (brief, Look)", () => {
  const readingButton = ({ barRight }: DeskParts) =>
    barRight.querySelector("[aria-label='Reading mode']") as HTMLButtonElement;

  it("sits between Find and Focus, not pressed, and keeps the caret where it is when pressed", () => {
    const { parts } = desk();
    expect([...parts.barRight.children].map((dom) => dom.getAttribute("aria-label"))).toEqual([
      "Find and replace",
      "Reading mode",
      "Focus mode",
      "Keyboard shortcuts",
      "Switch to light theme",
    ]);
    const reading = readingButton(parts);
    expect(reading.getAttribute("aria-pressed")).toBe("false");
    const press = new MouseEvent("mousedown", { bubbles: true, cancelable: true });
    reading.dispatchEvent(press);
    expect(press.defaultPrevented).toBe(true);
  });

  it.each([
    ["a click", (reading: HTMLButtonElement) => reading.click()],
    ["Enter", (reading: HTMLButtonElement) => pressOnAButton(reading, "Enter")],
    ["Space", (reading: HTMLButtonElement) => pressOnAButton(reading, " ")],
    ["Ctrl+Shift+R", (reading: HTMLButtonElement) => pressKey(keys("Ctrl-Shift-R"), reading)],
  ])(
    "asks the window to enter and to leave by %s, showing pressed while reading",
    (_, activate) => {
      const { desk: shown, parts, calls, script } = desk();
      const reading = readingButton(parts);
      reading.focus();
      activate(reading);
      expect(calls).toEqual(["toggleReading"]);
      shown.showReading(true);
      expect(reading.getAttribute("aria-pressed")).toBe("true");
      expect(reading.hasAttribute("aria-disabled")).toBe(false);
      activate(reading);
      expect(calls).toEqual(["toggleReading", "toggleReading"]);
      shown.showReading(false);
      expect(reading.getAttribute("aria-pressed")).toBe("false");
      expect(script.heard).toEqual([]);
    },
  );
});

describe("the header's two rows (design system, Two rows)", () => {
  const TWO_ROWS_COVER = { top: 84, left: 0 };

  it("come at 586 px of window, scrollbar included, and go at 587", () => {
    const { covered, resize } = desk();
    resize(587);
    expect(inTwoRows()).toBe(false);
    resize(586);
    expect(inTwoRows()).toBe(true);
    expect(covered.at(-1)).toEqual(TWO_ROWS_COVER);
    resize(587);
    expect(inTwoRows()).toBe(false);
    expect(covered.at(-1)).toEqual({ top: 52, left: 0 });
  });

  it("show from the start in a window that narrow", () => {
    const { covered } = desk(DEFAULT_SETTINGS, undefined, 586);
    expect(inTwoRows()).toBe(true);
    expect(covered).toEqual([TWO_ROWS_COVER]);
  });

  it("leave the script where it was on screen as they come and go", () => {
    scrollTo(0, 500);
    const { resize } = desk(DEFAULT_SETTINGS, undefined, 587);
    resize(586);
    expect(scrollY).toBe(532);
    resize(585);
    expect(scrollY).toBe(532);
    resize(587);
    expect(scrollY).toBe(500);
  });

  it("leave the script alone in focus mode, which hides them", () => {
    scrollTo(0, 500);
    const { covered, resize } = desk({ ...DEFAULT_SETTINGS, focus: true }, undefined, 587);
    resize(586);
    expect(inTwoRows()).toBe(true);
    expect(scrollY).toBe(500);
    expect(covered.at(-1)).toEqual({ top: 0, left: 0 });
  });

  it("keep Scenes open over the script, with its focus", () => {
    const { parts, covered, focusedScript, resize } = desk(DEFAULT_SETTINGS, undefined, 587);
    (parts.barLeft.querySelector(".side-toggle") as HTMLButtonElement).click();
    const focused = document.activeElement;
    expect(parts.sidebar.contains(focused)).toBe(true);
    for (const [width, top] of [
      [586, 84],
      [587, 52],
    ] as const) {
      resize(width);
      expect(document.body.classList.contains("sidebar-overlay")).toBe(true);
      expect(document.activeElement).toBe(focused);
      expect(covered.at(-1)).toEqual({ top, left: 280 });
    }
    expect(focusedScript).toEqual([]);
  });

  it("leave the status label until 520 px of window, scrollbar included, and keep it from 521", () => {
    const glyphAlone = () => document.body.classList.contains("status-glyph-alone");
    const { resize } = desk(DEFAULT_SETTINGS, undefined, 586);
    expect(inTwoRows()).toBe(true);
    expect(glyphAlone()).toBe(false);
    resize(521);
    expect(glyphAlone()).toBe(false);
    resize(520);
    expect(glyphAlone()).toBe(true);
    expect(inTwoRows()).toBe(true);
    resize(521);
    expect(glyphAlone()).toBe(false);
  });

  it("hide the status label from the start in a window 520 px wide", () => {
    desk(DEFAULT_SETTINGS, undefined, 520);
    expect(document.body.classList.contains("status-glyph-alone")).toBe(true);
  });
});

describe("interface text in the zoom menu (design system, Interface text)", () => {
  const zoomValue = (parts: DeskParts) =>
    parts.statusLeft.querySelector(".zoom-shown") as HTMLButtonElement;
  const zoomMenu = () => document.getElementById("zoom-menu") as HTMLElement;
  const point = (target: HTMLElement) =>
    target.dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 1 }));
  const rowNamed = (name: string) =>
    [...zoomMenu().querySelectorAll<HTMLButtonElement>("[role=menuitemradio]")].find(
      (row) => row.textContent === name,
    ) as HTMLButtonElement;
  const shownSize = () => document.documentElement.dataset.interfaceText ?? "standard";
  const has = (className: string) => document.body.classList.contains(className);

  it("follows paper zoom's choices below a rule, as a group named for it with the current size checked", () => {
    const { parts } = desk({ ...DEFAULT_SETTINGS, zoom: 1.1, interfaceText: "large" });
    point(zoomValue(parts));
    expect([...zoomMenu().children].map((child) => child.localName)).toEqual([
      "button",
      "button",
      "button",
      "hr",
      "div",
    ]);
    const group = zoomMenu().querySelector("[role=group]") as HTMLElement;
    expect(group.getAttribute("aria-label")).toBe("Interface text");
    expect(group.querySelector(".fold-heading")?.textContent).toBe("Interface text");
    expect(
      [...zoomMenu().querySelectorAll("[role=menuitemradio]")].map((row) => [
        row.textContent,
        row.getAttribute("aria-checked"),
      ]),
    ).toEqual([
      ["100%", "false"],
      ["Fit width", "false"],
      ["Fit page", "false"],
      ["Standard", "false"],
      ["Large", "true"],
      ["Larger", "false"],
    ]);
  });

  it("chosen by pointer, sizes the whole window at once and keeps the size, leaving paper zoom and the script where they were", () => {
    scrollTo(0, 500);
    const { parts, saved, zooms, covered } = desk({ ...DEFAULT_SETTINGS, zoom: 1.25 });
    point(zoomValue(parts));
    point(rowNamed("Larger"));
    expect(zoomMenu().hidden).toBe(true);
    expect(shownSize()).toBe("larger");
    expect(saved).toEqual([{ ...DEFAULT_SETTINGS, zoom: 1.25, interfaceText: "larger" }]);
    expect(covered.at(-1)).toEqual({ top: 56, left: 280 });
    expect(scrollY).toBe(504);
    point(zoomValue(parts));
    point(rowNamed("Standard"));
    expect("interfaceText" in document.documentElement.dataset).toBe(false);
    expect(saved.at(-1)).toEqual({ ...DEFAULT_SETTINGS, zoom: 1.25 });
    expect(covered.at(-1)).toEqual({ top: 52, left: 280 });
    expect(scrollY).toBe(500);
    expect(zooms).toEqual([1.25]);
  });

  it("chosen by keyboard, lies past the rule from paper zoom's checked row, and gives focus back to the zoom value", () => {
    const { parts, saved } = desk();
    pressOnAButton(zoomValue(parts), "Enter");
    expect(document.activeElement?.textContent).toBe("100%");
    for (let row = 0; row < 4; row++) pressKey({ key: "ArrowDown" });
    expect(document.activeElement?.textContent).toBe("Large");
    pressOnAButton(document.activeElement as HTMLButtonElement, "Enter");
    expect(shownSize()).toBe("large");
    expect(document.activeElement).toBe(zoomValue(parts));
    pressOnAButton(zoomValue(parts), "Enter");
    expect(document.activeElement?.textContent).toBe("100%");
    pressKey({ key: "End" });
    expect(document.activeElement?.textContent).toBe("Larger");
    pressOnAButton(document.activeElement as HTMLButtonElement, " ");
    expect(shownSize()).toBe("larger");
    expect(saved.map(({ interfaceText }) => interfaceText)).toEqual(["large", "larger"]);
  });

  it("opens again at the size chosen before a restart", () => {
    const { parts, saved } = desk();
    point(zoomValue(parts));
    point(rowNamed("Larger"));
    const reopened = readSettings(writeSettings(saved.at(-1) as Settings));
    document.body.replaceChildren();
    delete document.documentElement.dataset.interfaceText;
    const { parts: again, covered } = desk(reopened);
    expect(shownSize()).toBe("larger");
    expect(covered).toEqual([{ top: 56, left: 280 }]);
    point(zoomValue(again));
    expect(rowNamed("Larger").getAttribute("aria-checked")).toBe("true");
  });

  it.each([
    ["standard", 586, 520, null],
    ["large", 629, 540, 399],
    ["larger", 660, 559, 419],
  ] as const)(
    "at %s, takes two rows from %i px of window, hides the status label from %i px and tightens the second row from %s px",
    (size, twoRowsFrom, labelHiddenFrom, letterFrom) => {
      const { header, twoRows } = BARS_AT_EACH_SIZE[size];
      const { resize, covered } = desk(
        { ...DEFAULT_SETTINGS, interfaceText: size },
        undefined,
        twoRowsFrom + 1,
      );
      expect([inTwoRows(), covered.at(-1)?.top]).toEqual([false, header]);
      resize(twoRowsFrom);
      expect([inTwoRows(), covered.at(-1)?.top]).toEqual([true, twoRows]);
      resize(labelHiddenFrom + 1);
      expect(has("status-glyph-alone")).toBe(false);
      resize(labelHiddenFrom);
      expect(has("status-glyph-alone")).toBe(true);
      const narrowest = letterFrom ?? 300;
      resize(narrowest + 1);
      expect(has("tight-second-row")).toBe(false);
      resize(narrowest);
      expect(has("tight-second-row")).toBe(letterFrom !== null);
      expect(inTwoRows()).toBe(true);
    },
  );

  it.each(["large", "larger"] as const)(
    "docks Scenes from its width plus 860 px of window at %s, as at Standard",
    (size) => {
      const { resize, covered } = desk(
        { ...DEFAULT_SETTINGS, interfaceText: size },
        undefined,
        1140,
      );
      expect(covered.at(-1)?.left).toBe(280);
      resize(1139);
      expect(covered.at(-1)?.left).toBe(0);
    },
  );

  it("refits a fit page to the bars' heights as they change, and the rows with them", () => {
    vi.stubGlobal("innerHeight", 800);
    const {
      desk: shown,
      zooms,
      covered,
    } = desk({ ...DEFAULT_SETTINGS, fit: "page" }, undefined, 640);
    scrollTo(0, 500);
    shown.set({ interfaceText: "larger" });
    expect([inTwoRows(), covered.at(-1)?.top, scrollY]).toEqual([true, 92, 540]);
    shown.set({ interfaceText: "standard" });
    expect([inTwoRows(), covered.at(-1)?.top, scrollY]).toEqual([false, 52, 500]);
    expect(zooms).toEqual([0.62, 0.58, 0.62]);
  });

  it("keeps the script clear of a taller header in a window too narrow to dock Scenes", () => {
    const { desk: shown, covered } = desk(DEFAULT_SETTINGS, undefined, 700);
    shown.set({ interfaceText: "large" });
    expect([inTwoRows(), covered.at(-1)]).toEqual([false, { top: 54, left: 0 }]);
  });
});
