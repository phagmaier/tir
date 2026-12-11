// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from "vitest";
import { button, el } from "./dom.ts";
import { focusDialogsAsWebKitDoes } from "./fixtures/dialogs.ts";
import { SHORTCUTS, ShortcutsSheet } from "./shortcuts.ts";

focusDialogsAsWebKitDoes();

/** The rows of the sheet's group `heading`. */
const group = (heading: string) => SHORTCUTS.flat().find(([named]) => named === heading)?.[1];

describe("the keyboard shortcuts sheet", () => {
  it("names the element and format keys as the brief gives them", () => {
    expect(group("Elements")?.slice(0, 8)).toEqual([
      ["Scene Heading", ["Ctrl+1"]],
      ["Action", ["Ctrl+2"]],
      ["Character", ["Ctrl+3"]],
      ["Parenthetical", ["Ctrl+4"]],
      ["Dialogue", ["Ctrl+5"]],
      ["Transition", ["Ctrl+6"]],
      ["Shot", ["Ctrl+7"]],
      ["General", ["Ctrl+0"]],
    ]);
    expect(group("Format")).toEqual([
      ["Bold", ["Ctrl+B"]],
      ["Italic", ["Ctrl+I"]],
      ["Underline", ["Ctrl+U"]],
      ["Centre", ["Ctrl+E"]],
      ["Dual dialogue", ["Ctrl+Alt+D"]],
      ["Page break", ["Ctrl+Enter"]],
    ]);
  });

  it("names the undo and redo keys", () => {
    expect(group("Editing")?.slice(0, 2)).toEqual([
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
    const escapesPassedOn: KeyboardEvent[] = [];
    document.addEventListener(
      "keydown",
      (event) => {
        if (event.key === "Escape") escapesPassedOn.push(event);
      },
      true,
    );
    shortcuts.toggle();
    const dialog = document.querySelector(".shortcuts") as HTMLDialogElement;
    return { shortcuts, dialog, toScript, escapesPassedOn };
  }

  function pressEscape(): KeyboardEvent {
    const event = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });
    (document.activeElement ?? document.body).dispatchEvent(event);
    return event;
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
