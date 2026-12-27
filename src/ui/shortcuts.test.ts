// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from "vitest";
import * as commandRecords from "./command-records.ts";
import { button, el } from "./dom.ts";
import { focusDialogsAsWebKitDoes } from "./fixtures/dialogs.ts";
import { pressEscape, recordEscapesPassedOn } from "./fixtures/keys.ts";
import * as keyRecords from "./key-records.ts";
import { ShortcutsSheet } from "./shortcuts.ts";

focusDialogsAsWebKitDoes();

function keysOf(value: object): string[] | undefined {
  if ("key" in value && typeof value.key === "string") return [value.key];
  if ("keys" in value && Array.isArray(value.keys)) return value.keys;
  return undefined;
}

function recordsIn(value: unknown, found = new Set<object>()): Set<object> {
  if (Array.isArray(value)) {
    for (const each of value) recordsIn(each, found);
  } else if (typeof value === "object" && value !== null) {
    if (keysOf(value)) found.add(value);
    else for (const each of Object.values(value)) recordsIn(each, found);
  }
  return found;
}

describe("the keyboard shortcuts sheet", () => {
  afterEach(() => document.body.replaceChildren());

  function sheetRows() {
    new ShortcutsSheet(() => {});
    const headings = [...document.querySelectorAll(".shortcuts h3")];
    return (heading: string) => {
      const list = headings.find((each) => each.textContent === heading)?.nextElementSibling;
      return [...(list?.querySelectorAll(".shortcut") ?? [])].map((row) => [
        row.querySelector("dt")?.textContent,
        [...row.querySelectorAll("kbd")].map((key) => key.textContent),
      ]);
    };
  }

  it("names the element and format keys as the brief gives them", () => {
    const rowsUnder = sheetRows();
    expect(rowsUnder("Elements")).toEqual([
      ["Scene Heading", ["Ctrl+1"]],
      ["Action", ["Ctrl+2"]],
      ["Character", ["Ctrl+3"]],
      ["Parenthetical", ["Ctrl+4"]],
      ["Dialogue", ["Ctrl+5"]],
      ["Transition", ["Ctrl+6"]],
      ["Shot", ["Ctrl+7"]],
      ["General", ["Ctrl+0"]],
      ["New element after this one", ["Enter"]],
      ["Change an empty element", ["Tab", "Enter"]],
    ]);
    expect(rowsUnder("Format")).toEqual([
      ["Bold", ["Ctrl+B"]],
      ["Italic", ["Ctrl+I"]],
      ["Underline", ["Ctrl+U"]],
      ["Centre", ["Ctrl+E"]],
      ["Dual dialogue", ["Ctrl+Alt+D"]],
      ["Page break", ["Ctrl+Enter"]],
    ]);
  });

  it("reads through the writing keys before the finding keys and then the window's", () => {
    new ShortcutsSheet(() => {});
    const headings = [...document.querySelectorAll(".shortcuts h3")].map(
      (each) => each.textContent,
    );
    expect(headings).toEqual(["Elements", "Format", "Editing", "Finding", "Window"]);
  });

  it("shows every key of every shared record once", () => {
    new ShortcutsSheet(() => {});
    const shown = [...document.querySelectorAll(".shortcuts kbd")].map((key) => key.textContent);
    const recorded = [
      ...recordsIn([...Object.values(keyRecords), ...Object.values(commandRecords)]),
    ]
      .flatMap((record) => keysOf(record) ?? [])
      .map(keyRecords.keyLabel);
    expect(shown.sort()).toEqual(recorded.sort());
  });

  it("names the undo and redo keys", () => {
    const rowsUnder = sheetRows();
    expect(rowsUnder("Editing").slice(0, 2)).toEqual([
      ["Undo", ["Ctrl+Z"]],
      ["Redo", ["Ctrl+Shift+Z", "Ctrl+Y"]],
    ]);
  });

  it("names the other editing keys, the finding keys and the window's keys", () => {
    const rowsUnder = sheetRows();
    expect(rowsUnder("Editing").slice(2)).toEqual([
      ["Cut, copy, paste", ["Ctrl+X", "Ctrl+C", "Ctrl+V"]],
      ["Select the whole script", ["Ctrl+A"]],
      ["Accept a suggestion", ["Enter", "Tab"]],
      ["Accept with Shift", ["Shift+Enter", "Shift+Tab"]],
      ["Close suggestions", ["Esc"]],
    ]);
    expect(rowsUnder("Finding")).toEqual([
      ["Find and replace", ["Ctrl+F"]],
      ["Next, previous match", ["Enter", "Shift+Enter"]],
      ["Replace this match", ["Enter"]],
      ["Go to page", ["Ctrl+G"]],
      ["Go to scene", ["Ctrl+Shift+G"]],
      ["Previous, next scene", ["Alt+↑", "Alt+↓"]],
      ["Move a scene in Scenes", ["Shift+F10"]],
      ["Go back", ["Alt+←"]],
      ["Bookmark the word or selection", ["Ctrl+Shift+B"]],
      ["Add or edit a note", ["Ctrl+Shift+M"]],
      ["Next misspelling and its spellings", ["F7"]],
      ["Next formatting finding", ["F8"]],
    ]);
    expect(rowsUnder("Window")).toEqual([
      ["Projects", ["Ctrl+O"]],
      ["Save now", ["Ctrl+S"]],
      ["Zoom in, zoom out", ["Ctrl+=", "Ctrl+−"]],
      ["Focus mode", ["Ctrl+Shift+F"]],
      ["Reading mode", ["Ctrl+Shift+R"]],
      ["Typewriter scrolling", ["Ctrl+Shift+T"]],
      ["Round the bars and the script", ["F6", "Shift+F6"]],
      ["Back to the script", ["Esc"]],
      ["Keyboard shortcuts", ["Ctrl+/"]],
    ]);
  });
});

describe("the keyboard shortcuts sheet's window", () => {
  afterEach(() => {
    for (const dialog of document.querySelectorAll("dialog")) dialog.close();
    document.body.replaceChildren();
  });

  function sheet(from: HTMLElement) {
    if (!from.isConnected) document.body.append(from);
    from.focus();
    const toScript: string[] = [];
    const shortcuts = new ShortcutsSheet(() => toScript.push("script"));
    const escapesPassedOn = recordEscapesPassedOn();
    shortcuts.toggle();
    const dialog = document.querySelector(".shortcuts") as HTMLDialogElement;
    return { shortcuts, dialog, toScript, escapesPassedOn };
  }

  it("closes on Esc with focus back where it was, and the window's keys never see that Esc", () => {
    const from = button("", "Keyboard shortcuts");
    const { shortcuts, dialog, toScript, escapesPassedOn } = sheet(from);
    expect(dialog.open).toBe(true);
    expect(shortcuts.open).toBe(true);
    const pressed = pressEscape();
    expect(dialog.open).toBe(false);
    expect(document.activeElement).toBe(from);
    expect(toScript).toEqual([]);
    expect(pressed.defaultPrevented).toBe(true);
    expect(escapesPassedOn).toEqual([]);
    expect(pressEscape().defaultPrevented).toBe(false);
  });

  it("gives focus back to the script when opened from it", () => {
    const pages = el("div");
    pages.id = "pages";
    const script = el("div", "script-editor");
    const line = button("", "In the script");
    script.append(line);
    pages.append(script);
    document.body.append(pages);
    const { dialog, toScript } = sheet(line);
    pressEscape();
    expect(dialog.open).toBe(false);
    expect(toScript).toEqual(["script"]);
  });

  it("gives focus back to an earlier version's script, which isn't the draft's", () => {
    const preview = el("section");
    preview.id = "version-preview";
    const recorded = el("div", "script-editor");
    recorded.tabIndex = -1;
    preview.append(recorded);
    const { toScript } = sheet(recorded);
    pressEscape();
    expect(document.activeElement).toBe(recorded);
    expect(toScript).toEqual([]);
  });

  it("returns to the script when the scene that opened it can no longer take focus", () => {
    const from = button("scene", "INT. STATION - NIGHT");
    const { toScript } = sheet(from);
    from.focus = () => {};
    pressEscape();
    expect(toScript).toEqual(["script"]);
  });

  it("gives focus back to the script when what had it has gone", () => {
    const from = button("", "Gone");
    const { toScript } = sheet(from);
    from.remove();
    pressEscape();
    expect(toScript).toEqual(["script"]);
  });

  it("closes by its Close button, by toggling, and by a click on the dimmed window around it", () => {
    const { shortcuts, dialog } = sheet(button());
    (dialog.querySelector(".shortcuts-close") as HTMLButtonElement).click();
    expect(dialog.open).toBe(false);
    shortcuts.toggle();
    shortcuts.toggle();
    expect(dialog.open).toBe(false);
    shortcuts.toggle();
    (dialog.querySelector("h2") as HTMLElement).dispatchEvent(
      new MouseEvent("click", { bubbles: true, clientX: 5, clientY: 5 }),
    );
    expect(dialog.open).toBe(true);
    dialog.dispatchEvent(new MouseEvent("click", { clientX: 5, clientY: 5 }));
    expect(dialog.open).toBe(false);
  });
});
