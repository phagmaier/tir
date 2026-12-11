// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from "vitest";
import { button, el } from "./dom.ts";
import { focusDialogsAsWebKitDoes } from "./fixtures/dialogs.ts";
import { pressEscape, recordEscapesPassedOn } from "./fixtures/keys.ts";
import { ShortcutsSheet } from "./shortcuts.ts";

focusDialogsAsWebKitDoes();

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
      ["Change an empty element", ["Tab"]],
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

  it("names the undo and redo keys", () => {
    const rowsUnder = sheetRows();
    expect(rowsUnder("Editing").slice(0, 2)).toEqual([
      ["Undo", ["Ctrl+Z"]],
      ["Redo", ["Ctrl+Shift+Z", "Ctrl+Y"]],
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
    const script = el("div", "script-editor");
    const line = button("", "In the script");
    script.append(line);
    document.body.append(script);
    const { dialog, toScript } = sheet(line);
    pressEscape();
    expect(dialog.open).toBe(false);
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
