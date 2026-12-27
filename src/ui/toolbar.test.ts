// @vitest-environment happy-dom
import { undoDepth } from "prosemirror-history";
import { AllSelection, EditorState, TextSelection } from "prosemirror-state";
import { EditorView } from "prosemirror-view";
import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";
import {
  action,
  cue,
  dialogue,
  general,
  heading,
  paren,
  shot,
  transition,
} from "../core/fixtures/scripts.ts";
import type { Element as ScriptElement } from "../core/model.ts";
import { popupOf } from "./autocomplete.ts";
import { belowTheLastElement, show, stateOf } from "./editor-harness.ts";
import { schema } from "./editor-model.ts";
import {
  pressEscape,
  pressKey,
  pressOnAButton,
  recordEscapesPassedOn,
  SHIFT_TAB_AS_WEBKITGTK_REPORTS_IT,
  TAB,
} from "./fixtures/keys.ts";
import { flush } from "./fixtures/waits.ts";
import { clearWindow, stubWindow } from "./fixtures/window.ts";
import { elementPicker, formatToolbar, historyToolbar } from "./toolbar.ts";

afterEach(clearWindow);

function elementMenuOpenedByKey(): { trigger: HTMLButtonElement; menu: HTMLElement } {
  const group = document.createElement("div");
  document.body.append(group);
  elementPicker(group, () => {});
  const trigger = group.querySelector(".fold") as HTMLButtonElement;
  trigger.focus();
  trigger.dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 0 }));
  return { trigger, menu: document.getElementById("element-menu") as HTMLElement };
}

it.each([
  ["Tab", TAB],
  ["Shift+Tab as WebKitGTK reports it", SHIFT_TAB_AS_WEBKITGTK_REPORTS_IT],
])("%s from a fold menu's row closes the menu and leaves focus to move on", (_, init) => {
  const { trigger, menu } = elementMenuOpenedByKey();
  const row = document.activeElement as HTMLElement;
  expect(menu.contains(row)).toBe(true);
  const press = pressKey(init, row);
  expect(menu.hidden).toBe(true);
  expect(trigger.getAttribute("aria-expanded")).toBe("false");
  expect(press.defaultPrevented).toBe(false);
});

describe("a fold menu", () => {
  function inEditor() {
    const group = document.createElement("div");
    const mount = document.createElement("div");
    const outside = document.createElement("button");
    document.body.append(group, mount, outside);
    const plugin = elementPicker(group, () => {});
    const view = new EditorView(mount, {
      state: EditorState.create({ schema, plugins: [plugin] }),
    });
    const trigger = group.querySelector(".fold") as HTMLButtonElement;
    const menu = document.getElementById("element-menu") as HTMLElement;
    const escapesPassedOn = recordEscapesPassedOn();
    return { view, trigger, menu, outside, escapesPassedOn };
  }

  const byKey = (trigger: HTMLButtonElement) => {
    trigger.focus();
    trigger.dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 0 }));
  };
  const byPointer = (trigger: HTMLButtonElement) =>
    trigger.dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 1 }));

  it("opened by a key, gives focus to its checked row, and Esc gives it back to its button", () => {
    const { view, trigger, menu, escapesPassedOn } = inEditor();
    byKey(trigger);
    expect(menu.hidden).toBe(false);
    expect(trigger.getAttribute("aria-expanded")).toBe("true");
    expect(document.activeElement?.getAttribute("aria-checked")).toBe("true");
    const escaped = pressEscape();
    expect(menu.hidden).toBe(true);
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
    expect(document.activeElement).toBe(trigger);
    expect(escaped.defaultPrevented).toBe(true);
    expect(escapesPassedOn).toEqual([]);
    view.destroy();
  });

  it("opened by the pointer, leaves focus in the script, and Esc closes it there", () => {
    const { view, trigger, menu, escapesPassedOn } = inEditor();
    view.focus();
    byPointer(trigger);
    expect(menu.hidden).toBe(false);
    expect(document.activeElement).toBe(view.dom);
    const escaped = pressEscape();
    expect(menu.hidden).toBe(true);
    expect(document.activeElement).toBe(view.dom);
    expect(escaped.defaultPrevented).toBe(true);
    expect(escapesPassedOn).toEqual([]);
    view.destroy();
  });

  it("closes when its button is pressed again", () => {
    const { view, trigger, menu } = inEditor();
    byPointer(trigger);
    trigger.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
    expect(menu.hidden).toBe(false);
    byPointer(trigger);
    expect(menu.hidden).toBe(true);
    view.destroy();
  });

  it("opened by the pointer while focus is out of the script, Esc gives the script focus", () => {
    const { view, trigger, outside } = inEditor();
    outside.focus();
    byPointer(trigger);
    pressEscape();
    expect(document.activeElement).toBe(view.dom);
    view.destroy();
  });

  it("opens under its button in the header and above it in the status bar, inside the window", () => {
    const { view, trigger, menu } = inEditor();
    stubWindow(() => ({ width: 1000, height: 600 }));
    Object.defineProperty(menu, "offsetWidth", { value: 200 });
    const openedAt = (left: number, top: number) => {
      trigger.getBoundingClientRect = () => new DOMRect(left, top, 100, 32);
      byPointer(trigger);
      const { left: menuLeft, top: menuTop, bottom } = menu.style;
      byPointer(trigger);
      return [menuLeft, menuTop, bottom];
    };
    expect(openedAt(300, 8)).toEqual(["300px", "46px", ""]);
    expect(openedAt(300, 563)).toEqual(["300px", "", "43px"]);
    expect(openedAt(2, 8)).toEqual(["8px", "46px", ""]);
    expect(openedAt(990, 563)).toEqual(["792px", "", "43px"]);
    view.destroy();
  });

  it("is no taller than the window leaves on its side of the button, so a short window scrolls it", () => {
    const { view, trigger, menu } = inEditor();
    let height = 300;
    stubWindow(() => ({ width: 1000, height }));
    const tallestAt = (top: number) => {
      trigger.getBoundingClientRect = () => new DOMRect(300, top, 100, 32);
      byPointer(trigger);
      const { maxHeight } = menu.style;
      byPointer(trigger);
      return maxHeight;
    };
    expect(tallestAt(8)).toBe("246px");
    expect(tallestAt(263)).toBe("249px");
    height = 44;
    expect(tallestAt(8)).toBe("0px");
    view.destroy();
  });

  it("closes as the selection moves", () => {
    const { view, trigger, menu } = inEditor();
    byPointer(trigger);
    view.dispatch(view.state.tr.insertText("x"));
    expect(menu.hidden).toBe(true);
    view.destroy();
  });

  it("goes round its rows with Down, Up, Home and End", () => {
    const { view, trigger, menu } = inEditor();
    byKey(trigger);
    const rows = [...menu.querySelectorAll("button")];
    (rows[0] as HTMLButtonElement).focus();
    expect(pressKey({ key: "ArrowUp" }).defaultPrevented).toBe(true);
    expect(document.activeElement?.textContent).toMatch(/^Keyboard shortcuts/);
    pressKey({ key: "ArrowDown" });
    expect(document.activeElement).toBe(rows[0]);
    pressKey({ key: "ArrowDown" });
    expect(document.activeElement).toBe(rows[1]);
    pressKey({ key: "End" });
    expect(document.activeElement).toBe(rows.at(-1));
    pressKey({ key: "Home" });
    expect(document.activeElement).toBe(rows[0]);
    expect(pressKey({ key: "x" }).defaultPrevented).toBe(false);
    view.destroy();
  });

  it("closes on a press outside it, not on one inside it", () => {
    const { view, trigger, menu, outside } = inEditor();
    byPointer(trigger);
    menu.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
    expect(menu.hidden).toBe(false);
    outside.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
    expect(menu.hidden).toBe(true);
    view.destroy();
  });

  it("closes when focus moves out of it, and when the window resizes", () => {
    const { view, trigger, menu, outside } = inEditor();
    byKey(trigger);
    outside.focus();
    expect(menu.hidden).toBe(true);
    byPointer(trigger);
    window.dispatchEvent(new Event("resize"));
    expect(menu.hidden).toBe(true);
    view.destroy();
  });

  it("returns keyboard focus to the picker when resizing closes the menu", () => {
    const { view, trigger, menu } = inEditor();
    byKey(trigger);
    window.dispatchEvent(new Event("resize"));
    expect(menu.hidden).toBe(true);
    expect(document.activeElement).toBe(trigger);
    view.destroy();
  });

  it("changes the element and gives focus to the script when a row is chosen", () => {
    const { view, trigger, menu } = inEditor();
    byKey(trigger);
    const dialogue = [...menu.querySelectorAll("button")].find((row) =>
      row.textContent?.startsWith("Dialogue"),
    ) as HTMLButtonElement;
    dialogue.click();
    expect(menu.hidden).toBe(true);
    expect(view.state.selection.$from.parent.attrs.type).toBe("dialogue");
    expect(document.activeElement).toBe(view.dom);
    view.destroy();
  });
});

it("the Format menu does nothing for a format that cannot apply where the caret is", () => {
  const group = document.createElement("div");
  const mount = document.createElement("div");
  document.body.append(group, mount);
  const plugin = formatToolbar(group, () => {});
  const view = new EditorView(mount, { state: EditorState.create({ schema, plugins: [plugin] }) });
  const before = view.state;
  (group.querySelector(".fold") as HTMLButtonElement).dispatchEvent(
    new MouseEvent("click", { bubbles: true, detail: 1 }),
  );
  const menu = document.getElementById("format-menu") as HTMLElement;
  const dual = [...menu.querySelectorAll("button")].find((row) =>
    row.textContent?.startsWith("Dual dialogue"),
  ) as HTMLButtonElement;
  expect(dual.getAttribute("aria-disabled")).toBe("true");
  dual.click();
  expect(menu.hidden).toBe(false);
  expect(view.state).toBe(before);
  view.destroy();
});

describe("the bars name each key", () => {
  const keysOf = (dom: Element) => dom.getAttribute("aria-keyshortcuts");

  function mounted(toolbar: (group: HTMLElement) => ReturnType<typeof elementPicker>) {
    const group = document.createElement("div");
    const mount = document.createElement("div");
    document.body.append(group, mount);
    const view = new EditorView(mount, {
      state: EditorState.create({ schema, plugins: [toolbar(group)] }),
    });
    const buttons = [...group.querySelectorAll(".tool-buttons button")] as HTMLButtonElement[];
    const fold = group.querySelector(".fold") as HTMLButtonElement | null;
    const rowsOf = (menu: string) => {
      fold?.dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 1 }));
      return [...document.querySelectorAll(`#${menu} button`)].map((row) => [
        row.querySelector(".fold-label")?.textContent,
        row.querySelector("kbd")?.textContent,
        keysOf(row),
      ]);
    };
    return { view, buttons, fold, rowsOf };
  }

  it("on the element picker and in its menu", () => {
    const { view, fold, rowsOf } = mounted((group) => elementPicker(group, () => {}));
    expect(fold?.title).toBe("Element · Ctrl+1 to Ctrl+7, Ctrl+0");
    expect(fold?.getAttribute("aria-label")).toBe("Element: Action");
    expect(fold?.querySelector(".fold-name")?.textContent).toBe("Action");
    expect(rowsOf("element-menu")).toEqual([
      ["Scene Heading", "Ctrl+1", "Control+1"],
      ["Action", "Ctrl+2", "Control+2"],
      ["Character", "Ctrl+3", "Control+3"],
      ["Parenthetical", "Ctrl+4", "Control+4"],
      ["Dialogue", "Ctrl+5", "Control+5"],
      ["Transition", "Ctrl+6", "Control+6"],
      ["Shot", "Ctrl+7", "Control+7"],
      ["General", "Ctrl+0", "Control+0"],
      ["Keyboard shortcuts", "Ctrl+/", "Control+/"],
    ]);
    view.destroy();
  });

  it("on the format buttons and in their menu, saying why Dual dialogue cannot apply", () => {
    const { view, buttons, fold, rowsOf } = mounted((group) => formatToolbar(group, () => {}));
    expect(fold?.title).toBe("Bold, italic, underline, dual dialogue");
    expect(
      buttons.map((button) => [button.getAttribute("aria-label"), button.title, keysOf(button)]),
    ).toEqual([
      ["Bold", "Bold · Ctrl+B", "Control+B"],
      ["Italic", "Italic · Ctrl+I", "Control+I"],
      ["Underline", "Underline · Ctrl+U", "Control+U"],
      [
        "Dual dialogue",
        "Dual dialogue: put the caret in a speech next to another · Ctrl+Alt+D",
        "Control+Alt+D",
      ],
    ]);
    expect(rowsOf("format-menu")).toEqual([
      ["Bold", "Ctrl+B", "Control+B"],
      ["Italic", "Ctrl+I", "Control+I"],
      ["Underline", "Ctrl+U", "Control+U"],
      ["Dual dialogueput the caret in a speech next to another", "Ctrl+Alt+D", "Control+Alt+D"],
      ["Keyboard shortcuts", "Ctrl+/", "Control+/"],
    ]);
    view.destroy();
  });

  it("on Undo and Redo, each with nothing to take back yet", () => {
    const { view, buttons } = mounted(historyToolbar);
    expect(
      buttons.map((button) => [button.getAttribute("aria-label"), button.title, keysOf(button)]),
    ).toEqual([
      ["Undo", "Nothing to undo · Ctrl+Z", "Control+Z"],
      ["Redo", "Nothing to redo · Ctrl+Shift+Z, Ctrl+Y", "Control+Shift+Z Control+Y"],
    ]);
    view.destroy();
  });
});

describe("a fold menu's rows", () => {
  function opened(toolbar: typeof elementPicker, state = EditorState.create({ schema })) {
    const group = document.createElement("div");
    const mount = document.createElement("div");
    document.body.append(group, mount);
    const shortcuts = vi.fn();
    const plugin = toolbar(group, shortcuts);
    const view = new EditorView(mount, {
      state: state.reconfigure({ plugins: [...state.plugins, plugin] }),
    });
    const trigger = group.querySelector(".fold") as HTMLButtonElement;
    trigger.focus();
    trigger.dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 0 }));
    const menu = group.nextElementSibling as HTMLElement;
    return { view, trigger, menu, shortcuts, group };
  }

  const rowsOf = (menu: HTMLElement) =>
    [...menu.children].map((row) => [
      row.localName,
      row.getAttribute("role"),
      row.getAttribute("aria-checked"),
      row.querySelector(".fold-check svg") ? "✓" : "",
    ]);

  it("are radio items for the elements, the current one checked, then the shortcuts after a separator", () => {
    const { view, trigger, menu } = opened(elementPicker);
    expect(trigger.getAttribute("aria-haspopup")).toBe("menu");
    expect(trigger.getAttribute("aria-controls")).toBe("element-menu");
    expect(menu.getAttribute("role")).toBe("menu");
    expect(menu.getAttribute("aria-label")).toBe("Element");
    expect(rowsOf(menu)).toEqual([
      ["button", "menuitemradio", "false", ""],
      ["button", "menuitemradio", "true", "✓"],
      ...Array.from({ length: 6 }, () => ["button", "menuitemradio", "false", ""]),
      ["hr", "separator", null, ""],
      ["button", "menuitem", null, ""],
    ]);
    view.destroy();
  });

  it("are check items for the formats, the ones the selection has checked", () => {
    const bolded = stateOf([action("Ra|in", { bold: [[0, 4]] })]);
    const { view, menu } = opened(formatToolbar, bolded);
    expect(menu.getAttribute("aria-label")).toBe("Format");
    expect(rowsOf(menu)).toEqual([
      ["button", "menuitemcheckbox", "true", "✓"],
      ["button", "menuitemcheckbox", "false", ""],
      ["button", "menuitemcheckbox", "false", ""],
      ["button", "menuitemcheckbox", "false", ""],
      ["hr", "separator", null, ""],
      ["button", "menuitem", null, ""],
    ]);
    view.destroy();
  });

  it("scroll to the checked one where a short window cuts the menu off", () => {
    const rowHeight = 34;
    const menuHeight = 100;
    const laidOut = [
      vi.spyOn(HTMLElement.prototype, "offsetTop", "get").mockImplementation(function (
        this: HTMLElement,
      ) {
        return [...(this.parentElement?.children ?? [])].indexOf(this) * rowHeight;
      }),
      vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(rowHeight),
      vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(menuHeight),
    ];
    onTestFinished(() => {
      for (const measure of laidOut) measure.mockRestore();
    });
    const { view, menu } = opened(elementPicker, stateOf([cue("MARA"), dialogue("Go|")]));
    const rowsAboveDialogue = 4;
    expect(menu.scrollTop).toBe((rowsAboveDialogue + 1) * rowHeight - menuHeight);
    view.destroy();
  });

  it("show each format's face, as on its button", () => {
    const { view, menu } = opened(formatToolbar);
    expect(
      [...menu.querySelectorAll(".fold-face")].map((face) =>
        face.firstElementChild?.localName === "svg" ? "icon" : face.textContent,
      ),
    ).toEqual(["B", "I", "U", "icon", "icon"]);
    view.destroy();
  });

  it.each([
    ["Element", elementPicker, ["fold-name"]],
    ["Format", formatToolbar, ["fold-letter", "fold-name"]],
  ])(
    "of the %s menu follow a button naming the group and showing it folds, its menu closed until pressed",
    (name, toolbar, shown) => {
      const group = document.createElement("div");
      document.body.append(group);
      toolbar(group, () => {});
      const trigger = group.querySelector(".fold") as HTMLButtonElement;
      expect(trigger.getAttribute("aria-expanded")).toBe("false");
      expect(
        [...trigger.children].map((part) => part.getAttribute("class") ?? part.localName),
      ).toEqual([...shown, "svg"]);
      expect(trigger.querySelector(".fold-name")?.textContent).toBe(name);
    },
  );

  it("of the Format menu keep their name where the button shows the bold letter instead", () => {
    const group = document.createElement("div");
    document.body.append(group);
    formatToolbar(group, () => {});
    const trigger = group.querySelector(".fold") as HTMLButtonElement;
    expect(trigger.querySelector(".fold-letter")?.textContent).toBe("B");
    expect(trigger.getAttribute("aria-label")).toBe("Format");
  });

  it("opened by a key with no row checked, give focus to the first", () => {
    const { view, menu } = opened(formatToolbar);
    expect(document.activeElement).toBe(menu.querySelector("button"));
    view.destroy();
  });

  it("end with the keyboard shortcuts, which close the menu and open from its button, to give focus back there", () => {
    const { view, trigger, menu, shortcuts } = opened(elementPicker);
    const focusedAsTheyOpen: (Element | null)[] = [];
    shortcuts.mockImplementation(() => focusedAsTheyOpen.push(document.activeElement));
    (menu.lastElementChild as HTMLButtonElement).click();
    expect(menu.hidden).toBe(true);
    expect(focusedAsTheyOpen).toEqual([trigger]);
    view.destroy();
  });

  it("apply a format and give focus to the script", () => {
    const state = stateOf([action("{Rain}")]);
    const { view, menu } = opened(formatToolbar, state);
    (menu.querySelector("button") as HTMLButtonElement).click();
    expect(menu.hidden).toBe(true);
    expect(show(view.state)).toEqual([action("{Rain}", { bold: [[0, 4]] })]);
    expect(document.activeElement).toBe(view.dom);
    view.destroy();
  });

  it("take no key while a composition is under way", () => {
    const { view, menu } = opened(elementPicker);
    const row = document.activeElement as HTMLElement;
    for (const key of ["Tab", "ArrowDown"]) {
      const event = pressKey({ key, code: key, isComposing: true }, row);
      expect(event.defaultPrevented).toBe(false);
    }
    expect(menu.hidden).toBe(false);
    expect(document.activeElement).toBe(row);
    view.destroy();
  });

  it("and their button leave focus in the script when pressed", () => {
    const { view, trigger, menu } = opened(elementPicker);
    for (const target of [trigger, menu.querySelector("button") as HTMLButtonElement, menu]) {
      const pressed = new MouseEvent("mousedown", { bubbles: true, cancelable: true });
      target.dispatchEvent(pressed);
      expect(pressed.defaultPrevented).toBe(true);
    }
    view.destroy();
  });

  it.each([
    ["Element", elementPicker],
    ["Format", formatToolbar],
  ])(
    "of the %s menu close as the selection moves, as the script changes, and when a new state takes over",
    (_, toolbar) => {
      const { view, trigger, menu } = opened(toolbar, stateOf([action("Rain|"), action("Wind.")]));
      const reopen = () =>
        trigger.dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 1 }));
      view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, 2)));
      expect(menu.hidden).toBe(true);
      reopen();
      const selection = view.state.selection;
      view.dispatch(view.state.tr.insertText("!", view.state.doc.content.size - 1));
      expect(view.state.selection.eq(selection)).toBe(true);
      expect(menu.hidden).toBe(true);
      reopen();
      expect(menu.hidden).toBe(false);
      view.updateState(EditorState.create({ schema, plugins: view.state.plugins }));
      expect(menu.hidden).toBe(true);
      view.destroy();
    },
  );
});

describe("the element picker", () => {
  function pickerOn(state: EditorState, editable = true) {
    const group = document.createElement("div");
    const mount = document.createElement("div");
    document.body.append(group, mount);
    const view = new EditorView(mount, {
      state: state.reconfigure({ plugins: [...state.plugins, elementPicker(group, () => {})] }),
      editable: () => editable,
    });
    const trigger = group.querySelector("button") as HTMLButtonElement;
    const menu = document.getElementById("element-menu") as HTMLElement;
    const rows = () => {
      trigger.dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 1 }));
      return [...menu.querySelectorAll<HTMLButtonElement>("[role=menuitemradio]")];
    };
    const named = () => [trigger.textContent, trigger.getAttribute("aria-label")];
    return { view, group, rows, named };
  }

  const checked = (rows: readonly HTMLButtonElement[]) =>
    rows
      .filter((row) => row.getAttribute("aria-checked") === "true")
      .map((row) => row.querySelector(".fold-label")?.textContent);

  it("is one button, naming the element the selection starts in as the caret moves", () => {
    const { view, group, rows, named } = pickerOn(stateOf([cue("MA{RA"), action("Ra}in.")]));
    expect(group.querySelectorAll("button")).toHaveLength(1);
    expect(named()).toEqual(["Character", "Element: Character"]);
    expect(checked(rows())).toEqual(["Character"]);
    view.dispatch(view.state.tr.setSelection(TextSelection.atEnd(view.state.doc)));
    expect(named()).toEqual(["Action", "Element: Action"]);
    view.destroy();
  });

  it("names and checks no element with the whole script selected", () => {
    const { view, rows, named } = pickerOn(stateOf([action("Rain.|"), cue("MARA")]));
    view.dispatch(view.state.tr.setSelection(new AllSelection(view.state.doc)));
    expect(named()).toEqual(["Element", "Element"]);
    expect(checked(rows())).toEqual([]);
    view.destroy();
  });

  it("converts every element the selection touches, keeping it and giving focus to the script", () => {
    const { view, rows } = pickerOn(stateOf([action("Ra{in."), action("Wi}nd.")]));
    (rows()[2] as HTMLButtonElement).click();
    expect(show(view.state)).toEqual([cue("Ra{in."), cue("Wi}nd.")]);
    expect(document.activeElement).toBe(view.dom);
    view.destroy();
  });

  it("does nothing while the script cannot be edited, as while Tir closes", () => {
    const state = stateOf([action("Rain|")]);
    const { view, rows } = pickerOn(state, false);
    for (let at = 0; at < 8; at++) (rows()[at] as HTMLButtonElement).click();
    expect(view.state.doc).toBe(state.doc);
    view.destroy();
  });
});

describe("Enter in an empty element", () => {
  const ENTER: KeyboardEventInit = { key: "Enter", code: "Enter", keyCode: 13 };
  const HELD_ENTER: KeyboardEventInit = { ...ENTER, repeat: true };

  function writingIn(elements: readonly ScriptElement[], shortcuts = () => {}) {
    const group = document.createElement("div");
    const pages = document.createElement("div");
    const mount = document.createElement("div");
    pages.append(mount);
    document.body.append(group, pages);
    const view = new EditorView(mount, {
      state: stateOf(elements),
      plugins: [elementPicker(group, shortcuts)],
    });
    onTestFinished(() => view.destroy());
    view.focus();
    const trigger = group.querySelector("button") as HTMLButtonElement;
    const menu = document.getElementById("element-menu") as HTMLElement;
    const row = (name: string) =>
      [...menu.querySelectorAll("button")].find(
        (each) => each.querySelector(".fold-label")?.textContent === name,
      ) as HTMLButtonElement;
    return { view, trigger, menu, row };
  }

  const EXCHANGE = [cue("MARA"), dialogue("Go."), cue("ROWE"), dialogue("No.")];

  it.each([
    ["Scene Heading", heading("|")],
    ["Action", action("|")],
    ["Character", cue("|")],
    ["Parenthetical", paren("(|)")],
    ["Dialogue", dialogue("|")],
    ["Transition", transition("|")],
    ["Shot", shot("|")],
    ["General", general("|")],
  ])("opens the picker at %s, changing neither the script nor its history", (name, blank) => {
    const { view, trigger, menu, row } = writingIn([action("Rain."), blank]);
    const before = view.state;
    expect(pressKey(ENTER).defaultPrevented).toBe(true);
    expect(menu.hidden).toBe(false);
    expect(trigger.getAttribute("aria-expanded")).toBe("true");
    expect(document.activeElement).toBe(row(name));
    expect(row(name).getAttribute("aria-checked")).toBe("true");
    expect(view.state).toBe(before);
  });

  it("opens it in a new draft's only element", () => {
    const { menu } = writingIn([heading("|")]);
    pressKey(ENTER);
    expect(menu.hidden).toBe(false);
  });

  it.each([
    ["by keyboard", (row: HTMLButtonElement) => pressOnAButton(row, "Enter")],
    [
      "by pointer",
      (row: HTMLButtonElement) =>
        row.dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 1 })),
    ],
  ])("changes the element chosen %s in one undoable step, back at the caret", (_, choose) => {
    const { view, menu, row } = writingIn([action("Rain."), action("|")]);
    pressKey(ENTER);
    choose(row("Shot"));
    expect(menu.hidden).toBe(true);
    expect(show(view.state)).toEqual([action("Rain."), shot("|")]);
    expect(document.activeElement).toBe(view.dom);
    expect(undoDepth(view.state)).toBe(1);
  });

  it("changes nothing when the checked type is chosen again", () => {
    const { view, row } = writingIn([action("|")]);
    const { doc } = view.state;
    pressKey(ENTER);
    pressOnAButton(row("Action"), "Enter");
    expect(view.state.doc).toBe(doc);
    expect(undoDepth(view.state)).toBe(0);
    expect(document.activeElement).toBe(view.dom);
  });

  it.each([
    ["Escape", () => pressEscape()],
    ["Tab", () => pressKey(TAB)],
    ["Shift+Tab", () => pressKey(SHIFT_TAB_AS_WEBKITGTK_REPORTS_IT)],
  ])("%s gives the script focus again without a change", (_, leave) => {
    const { view, menu } = writingIn([action("Rain."), action("|")]);
    const before = view.state;
    pressKey(ENTER);
    expect(leave().defaultPrevented).toBe(true);
    expect(menu.hidden).toBe(true);
    expect(document.activeElement).toBe(view.dom);
    expect(view.state).toBe(before);
  });

  it("gives the script focus when the window resizes or the picker's button is clicked", () => {
    const { view, trigger, menu } = writingIn([action("|")]);
    for (const close of [
      () => window.dispatchEvent(new Event("resize")),
      () => trigger.dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 1 })),
    ]) {
      pressKey(ENTER, view.dom);
      expect(menu.hidden).toBe(false);
      close();
      expect(menu.hidden).toBe(true);
      expect(document.activeElement).toBe(view.dom);
    }
  });

  it("opens the keyboard shortcuts from the script, to give focus back there", () => {
    const focusedAsTheyOpen: (Element | null)[] = [];
    const { view, row } = writingIn([action("|")], () =>
      focusedAsTheyOpen.push(document.activeElement),
    );
    pressKey(ENTER);
    row("Keyboard shortcuts").click();
    expect(focusedAsTheyOpen).toEqual([view.dom]);
  });

  it("leaves a menu opened next from its own button to give focus back there", () => {
    const { trigger } = writingIn([action("|")]);
    pressKey(ENTER);
    pressEscape();
    pressOnAButton(trigger, "Enter");
    pressEscape();
    expect(document.activeElement).toBe(trigger);
  });

  it("gives the script focus when a press on a bar's button closes the picker", () => {
    const { view, menu } = writingIn([action("|")]);
    const outside = document.createElement("button");
    document.body.append(outside);
    pressKey(ENTER);
    outside.dispatchEvent(new Event("pointerdown", { bubbles: true }));
    expect(menu.hidden).toBe(true);
    expect(document.activeElement).toBe(view.dom);
  });

  it("leaves focus where it went when that closes the picker", () => {
    const { menu } = writingIn([action("|")]);
    const field = document.createElement("input");
    document.body.append(field);
    pressKey(ENTER);
    field.focus();
    expect(menu.hidden).toBe(true);
    expect(document.activeElement).toBe(field);
  });

  it.each([
    ["before text", [action("|Rain.")], [action(""), action("|Rain.")]],
    ["in the middle of text", [action("Rain| falls.")], [action("Rain"), action("| falls.")]],
    ["over a selection", [action("{Rain} falls.")], [action(""), action("| falls.")]],
    ["at the end of text", [action("Rain.|")], [action("Rain."), action("|")]],
  ])("held %s, acts once", (_, before, after) => {
    const { view, menu } = writingIn(before);
    pressKey(ENTER);
    pressKey(HELD_ENTER);
    pressKey(HELD_ENTER);
    expect(show(view.state)).toEqual(after);
    expect(menu.hidden).toBe(true);
  });

  it("neither opens the picker nor chooses in it while held", () => {
    const { view, menu } = writingIn([action("Rain.|")]);
    pressKey(ENTER);
    expect(show(view.state)).toEqual([action("Rain."), action("|")]);
    pressKey(HELD_ENTER);
    expect(show(view.state)).toEqual([action("Rain."), action("|")]);
    expect(menu.hidden).toBe(true);
    pressKey(ENTER);
    expect(menu.hidden).toBe(false);
    expect(pressKey(HELD_ENTER).defaultPrevented).toBe(true);
    expect(menu.hidden).toBe(false);
  });

  it("accepts an open suggestion instead, though not the one that opened as the same press chose", () => {
    const { view, menu, row } = writingIn([...EXCHANGE, action("|")]);
    pressKey(ENTER);
    pressOnAButton(row("Character"), "Enter");
    expect(popupOf(view.state)?.options.map(({ text }) => text)).toEqual(["MARA", "ROWE"]);
    expect(pressKey(HELD_ENTER).defaultPrevented).toBe(true);
    expect(show(view.state)).toEqual([...EXCHANGE, cue("|")]);
    pressKey(ENTER);
    expect(show(view.state)).toEqual([...EXCHANGE, cue("MARA"), dialogue("|")]);
    expect(menu.hidden).toBe(true);
  });

  it("does nothing with Shift", () => {
    const { view, menu } = writingIn([action("|")]);
    const before = view.state;
    pressKey({ ...ENTER, shiftKey: true });
    expect(menu.hidden).toBe(true);
    expect(view.state).toBe(before);
  });

  it.each([
    ["after text", [action("Rain.|")], [action("Rain."), action("|")]],
    ["before text", [action("|Rain.")], [action(""), action("|Rain.")]],
  ])("still adds an element %s", (_, before, after) => {
    const { view, menu } = writingIn(before);
    pressKey(ENTER);
    expect(show(view.state)).toEqual(after);
    expect(menu.hidden).toBe(true);
  });
});

describe("the top bar", () => {
  function mountedOn(
    toolbar: (group: HTMLElement) => ReturnType<typeof elementPicker>,
    state: EditorState,
    editable = true,
  ) {
    const group = document.createElement("div");
    const mount = document.createElement("div");
    document.body.append(group, mount);
    const view = new EditorView(mount, {
      state: state.reconfigure({ plugins: [...state.plugins, toolbar(group)] }),
      editable: () => editable,
    });
    const buttons = [...group.querySelectorAll(".tool-buttons button")] as HTMLButtonElement[];
    return { view, group, buttons };
  }

  it("leaves focus in the script when a button is pressed", () => {
    for (const toolbar of [historyToolbar, formatToolbar]) {
      const { view, buttons } = mountedOn(
        (group) => toolbar(group, () => {}),
        EditorState.create({ schema }),
      );
      for (const button of buttons) {
        const pressed = new MouseEvent("mousedown", { bubbles: true, cancelable: true });
        button.dispatchEvent(pressed);
        expect(pressed.defaultPrevented).toBe(true);
      }
      view.destroy();
    }
  });

  it("applies a format where a button is clicked, and gives focus to the script", () => {
    const { view, buttons } = mountedOn(
      (group) => formatToolbar(group, () => {}),
      stateOf([action("{Rain}")]),
    );
    (buttons[1] as HTMLButtonElement).click();
    expect(show(view.state)).toEqual([action("{Rain}", { italic: [[0, 4]] })]);
    expect(document.activeElement).toBe(view.dom);
    view.destroy();
  });

  it.each([
    ["sets it beside the next", [cue("MA|YA"), dialogue("Six."), cue("TOMÁS"), dialogue("Nine.")]],
    ["sets it beside the one before", [cue("MAYA"), dialogue("Six."), cue("TO|MÁS")]],
    ["clears its mark", [cue("MAYA"), dialogue("Six."), cue("TO|MÁS", { dual: true })]],
  ])("calls Dual dialogue this speech beside another where it %s", (_name, elements) => {
    const { view, buttons } = mountedOn(
      (group) => formatToolbar(group, () => {}),
      stateOf(elements),
    );
    expect([buttons[3]?.title, buttons[3]?.getAttribute("aria-disabled")]).toEqual([
      "Dual dialogue: this speech beside another · Ctrl+Alt+D",
      null,
    ]);
    view.destroy();
  });

  it("undoes and redoes where Undo and Redo are clicked, naming what they take back", () => {
    const { view, buttons } = mountedOn(historyToolbar, stateOf([action("Rain|")]));
    const [undo, redo] = buttons as [HTMLButtonElement, HTMLButtonElement];
    view.dispatch(view.state.tr.insertText("."));
    expect([undo.title, undo.getAttribute("aria-disabled")]).toEqual(["Undo · Ctrl+Z", null]);
    undo.click();
    expect(show(view.state)).toEqual([action("Rain|")]);
    expect(document.activeElement).toBe(view.dom);
    expect(undo.getAttribute("aria-disabled")).toBe("true");
    expect([redo.title, redo.getAttribute("aria-disabled")]).toEqual([
      "Redo · Ctrl+Shift+Z, Ctrl+Y",
      null,
    ]);
    redo.click();
    expect(show(view.state)).toEqual([action("Rain.|")]);
    undo.click();
    undo.click();
    expect(show(view.state)).toEqual([action("Rain|")]);
    view.destroy();
  });

  it("leaves focus where it is when a button that cannot act is clicked", () => {
    for (const toolbar of [historyToolbar, formatToolbar]) {
      const state = stateOf([action("Rain|")]);
      const { view, buttons } = mountedOn((group) => toolbar(group, () => {}), state);
      const unavailable = buttons.find((button) => button.getAttribute("aria-disabled") === "true");
      unavailable?.focus();
      unavailable?.click();
      expect(document.activeElement).toBe(unavailable);
      expect(view.state.doc).toBe(state.doc);
      view.destroy();
    }
  });

  it("does nothing while the script cannot be edited, as while Tir closes", () => {
    const typed = stateOf([action("Rain|")]);
    const undoable = typed.apply(typed.tr.insertText("."));
    const state = undoable.apply(
      undoable.tr.setSelection(TextSelection.create(undoable.doc, 1, 6)),
    );
    for (const toolbar of [historyToolbar, formatToolbar]) {
      const { view, buttons } = mountedOn((group) => toolbar(group, () => {}), state, false);
      for (const button of buttons) button.click();
      expect(view.state.doc).toBe(state.doc);
      view.destroy();
    }
  });

  it("shows the four formats as one row of buttons, with no rule among them", () => {
    const { view, group } = mountedOn(
      (group) => formatToolbar(group, () => {}),
      EditorState.create({ schema }),
    );
    const row = group.querySelector(".tool-buttons") as HTMLElement;
    expect([...row.children].map((dom) => [dom.localName, dom.getAttribute("aria-label")])).toEqual(
      [
        ["button", "Bold"],
        ["button", "Italic"],
        ["button", "Underline"],
        ["button", "Dual dialogue"],
      ],
    );
    view.destroy();
  });

  it("dismisses the pointer menu when Ctrl+B changes the format for the next letter", () => {
    const { view, group } = mountedOn(
      (group) => formatToolbar(group, () => {}),
      stateOf([action("Rain|")]),
    );
    view.focus();
    const trigger = group.querySelector(".fold") as HTMLButtonElement;
    const open = () => trigger.dispatchEvent(new MouseEvent("click", { detail: 1 }));
    open();
    const menu = group.nextElementSibling as HTMLElement;
    expect(menu.hidden).toBe(false);
    const bold = schema.marks.bold as NonNullable<typeof schema.marks.bold>;
    view.dispatch(view.state.tr.addStoredMark(bold.create()));
    expect(menu.hidden).toBe(true);
    expect(document.activeElement).toBe(view.dom);
    open();
    expect(menu.querySelector("[aria-checked=true] .fold-label")?.textContent).toBe("Bold");
    pressEscape();
    view.destroy();
  });

  it("presses a format where the selection has it, and Bold at the caret after Ctrl+B", () => {
    const { view, buttons } = mountedOn(
      (group) => formatToolbar(group, () => {}),
      stateOf([action("Rain |", { italic: [[0, 4]] })]),
    );
    const pressed = () => buttons.map((button) => button.getAttribute("aria-pressed"));
    expect(pressed()).toEqual(["false", "false", "false", "false"]);
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, 3)));
    expect(pressed()).toEqual(["false", "true", "false", "false"]);
    const bold = schema.marks.bold as NonNullable<typeof schema.marks.bold>;
    view.dispatch(view.state.tr.addStoredMark(bold.create()));
    expect(pressed()).toEqual(["true", "true", "false", "false"]);
    view.destroy();
  });

  it("offers every format below the last element, where a double-click there leaves the caret, as at its end", () => {
    const { view, buttons } = mountedOn(
      (group) => formatToolbar(group, () => {}),
      stateOf([cue("MAYA"), dialogue("Six."), cue("TOMÁS"), dialogue("Seven.|")]),
    );
    const shown = () =>
      buttons.map((button) => [
        button.getAttribute("aria-pressed"),
        button.getAttribute("aria-disabled"),
      ]);
    expect(shown()).toEqual(Array(4).fill(["false", null]));
    view.dispatch(view.state.tr.setSelection(belowTheLastElement(view.state.doc)));
    expect(shown()).toEqual(Array(4).fill(["false", null]));
    view.destroy();
  });

  it.each([
    ["history", historyToolbar],
    ["element", elementPicker],
    ["format", formatToolbar],
  ])(
    "writes nothing to the %s buttons for a keystroke that changes none of them",
    async (_, toolbar) => {
      const { view, group } = mountedOn(
        (group) => toolbar(group, () => {}),
        stateOf([action("Rain|")]),
      );
      view.dispatch(view.state.tr.insertText("."));
      const changes: MutationRecord[] = [];
      const observer = new MutationObserver((records) => changes.push(...records));
      observer.observe(group, {
        attributes: true,
        subtree: true,
        childList: true,
        characterData: true,
      });
      view.dispatch(view.state.tr.insertText("."));
      await flush();
      observer.disconnect();
      expect(changes).toEqual([]);
      view.destroy();
    },
  );

  it("acts once for a click after new states, which make its plugin's view again", () => {
    const state = stateOf([action("{Rain}")]);
    const { view, buttons } = mountedOn((group) => formatToolbar(group, () => {}), state);
    for (let made = 0; made < 3; made++) {
      view.updateState(
        EditorState.create({
          doc: view.state.doc,
          selection: view.state.selection,
          plugins: view.state.plugins,
        }),
      );
    }
    (buttons[0] as HTMLButtonElement).click();
    expect(show(view.state)).toEqual([action("{Rain}", { bold: [[0, 4]] })]);
    expect(undoDepth(view.state)).toBe(1);
    view.destroy();
  });
});
