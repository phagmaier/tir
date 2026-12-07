import { describe, expect, it } from "vitest";
import { deskKey, revealsTopBar } from "./desk.ts";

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
  ) => ({ y, pressed: false, overBar: false, overDialog: false, ...more });

  it("shows at the window's top edge, not while a drag extends a selection there", () => {
    expect(revealsTopBar(pointer(0))).toBe(true);
    expect(revealsTopBar(pointer(5))).toBe(true);
    expect(revealsTopBar(pointer(0, { pressed: true }))).toBe(false);
  });

  it("stays out of the way below the edge and behind a dialog", () => {
    expect(revealsTopBar(pointer(30))).toBe(false);
    expect(revealsTopBar(pointer(0, { overDialog: true }))).toBe(false);
  });

  it("stays while the pointer is in the bar or one of its menus", () => {
    expect(revealsTopBar(pointer(30, { overBar: true }))).toBe(true);
    expect(revealsTopBar(pointer(240, { overBar: true, pressed: true }))).toBe(true);
  });
});
