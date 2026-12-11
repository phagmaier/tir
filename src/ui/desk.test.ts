// @vitest-environment happy-dom
import { EditorState } from "prosemirror-state";
import { afterEach, describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS } from "../core/settings.ts";
import { Desk, type DeskParts, deskKey, revealsTopBar } from "./desk.ts";
import { button, el } from "./dom.ts";
import type { Editor } from "./editor.ts";
import { schema } from "./editor-model.ts";

/** A key press as WebKitGTK reports it, such as "Ctrl-Shift-F". */
function keys(combo: string) {
  const parts = combo.split("-");
  // "Ctrl--" is Ctrl with the minus key.
  const key = combo.endsWith("--") ? "-" : (parts.pop() as string);
  return {
    key,
    ctrlKey: parts.includes("Ctrl"),
    shiftKey: parts.includes("Shift"),
    altKey: parts.includes("Alt"),
    metaKey: false,
  };
}

const writing = { focus: false, escTaken: false, inBar: false };
const focused = { focus: true, escTaken: false, inBar: false };

describe("the window's keys (brief, Elements and keys)", () => {
  it("zoom with Ctrl+= or Ctrl++ and Ctrl+−", () => {
    expect(deskKey(keys("Ctrl-="), writing)).toBe("zoomIn");
    // Ctrl+Shift+= types "+", as does the keypad's plus.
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

  it("show the keyboard shortcuts with Ctrl+/, or GNOME's Ctrl+?", () => {
    expect(deskKey(keys("Ctrl-/"), writing)).toBe("shortcuts");
    expect(deskKey(keys("Ctrl-Shift-?"), focused)).toBe("shortcuts");
    expect(deskKey(keys("/"), writing)).toBeNull();
  });

  it("leave Esc to the autocomplete popup or a field that is open, in focus mode too", () => {
    expect(deskKey(keys("Escape"), { ...focused, escTaken: true })).toBeNull();
    expect(deskKey(keys("Escape"), { ...focused, escTaken: true, inBar: true })).toBeNull();
    // The other keys still work there.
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

  it("leave other keys to the script: Ctrl+0 is General, Ctrl+F is find", () => {
    for (const combo of ["Ctrl-0", "Ctrl-f", "Ctrl-Alt-=", "Ctrl-Alt--", "F7", "F8", "Tab", "="]) {
      expect(deskKey(keys(combo), focused), combo).toBeNull();
    }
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

describe("the desk's keys in the window", () => {
  afterEach(() => {
    document.body.replaceChildren();
    document.body.className = "";
  });

  function desk(): { parts: DeskParts; focusedScript: string[]; toasts: string[] } {
    const part = (tag: "header" | "aside" | "section" | "div" | "main", id: string) => {
      const dom = el(tag);
      dom.id = id;
      return dom;
    };
    const topbar = part("header", "topbar");
    const barLeft = part("div", "bar-left");
    const barRight = part("div", "bar-right");
    topbar.append(barLeft, barRight);
    const banner = part("div", "sync-banner");
    banner.hidden = true;
    const sidebar = part("aside", "sidebar");
    sidebar.append(button("scene", "INT. HARBOUR - NIGHT"));
    const statusBar = part("section", "statusbar");
    const statusLeft = part("div", "status-left");
    statusBar.append(statusLeft);
    const canvas = part("main", "canvas");
    const pages = part("div", "pages");
    canvas.append(pages);
    document.body.append(topbar, banner, sidebar, canvas, statusBar);
    document.body.style.visibility = "visible";
    const editor = {
      view: { state: EditorState.create({ schema }), focus: () => {} },
      setCovered: () => {},
      setZoom: () => {},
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
    };
    const focusedScript: string[] = [];
    const toasts: string[] = [];
    new Desk(editor, DEFAULT_SETTINGS, parts, {
      save: () => {},
      focusScript: () => focusedScript.push("script"),
      enteredFocusMode: () => {},
      find: () => {},
      shortcuts: () => {},
      toast: (text) => toasts.push(text),
    });
    return { parts, focusedScript, toasts };
  }

  function press(key: string, shiftKey = false): KeyboardEvent {
    const event = new KeyboardEvent("keydown", { key, shiftKey, bubbles: true, cancelable: true });
    (document.activeElement ?? document.body).dispatchEvent(event);
    return event;
  }

  it("Esc in a bar goes back to the script", () => {
    const { parts, focusedScript } = desk();
    (parts.sidebar.querySelector("button") as HTMLButtonElement).focus();
    expect(press("Escape").defaultPrevented).toBe(true);
    expect(focusedScript).toEqual(["script"]);
  });

  it("F6 from the script reaches a bar, and says once how to go round them", () => {
    const { parts, toasts } = desk();
    expect(press("F6").defaultPrevented).toBe(true);
    expect(parts.topbar.contains(document.activeElement)).toBe(true);
    expect(toasts).toEqual([
      "F6 goes on round the bars and the script · Esc goes back to the script",
    ]);
    press("F6");
    expect(document.activeElement?.textContent).toBe("INT. HARBOUR - NIGHT");
    press("F6");
    expect(parts.statusBar.contains(document.activeElement)).toBe(true);
    expect(toasts).toHaveLength(1);
  });
});
