// @vitest-environment happy-dom
import { undoDepth } from "prosemirror-history";
import { AllSelection, EditorState, TextSelection } from "prosemirror-state";
import { EditorView } from "prosemirror-view";
import { afterEach, describe, expect, it, vi } from "vitest";
import { action, cue, dialogue } from "../core/fixtures/scripts.ts";
import { belowTheLastElement, show, stateOf } from "./editor-harness.ts";
import { schema } from "./editor-model.ts";
import { recordEscapesPassedOn, SHIFT_TAB_AS_WEBKITGTK_REPORTS_IT, TAB } from "./fixtures/keys.ts";
import { flush } from "./fixtures/waits.ts";
import { elementToolbar, formatToolbar, historyToolbar } from "./toolbar.ts";

afterEach(() => document.body.replaceChildren());

function elementMenuOpenedByKey(): { trigger: HTMLButtonElement; menu: HTMLElement } {
  const group = document.createElement("div");
  document.body.append(group);
  elementToolbar(group, () => {});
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
  const press = new KeyboardEvent("keydown", { ...init, bubbles: true, cancelable: true });
  row.dispatchEvent(press);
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
    const plugin = elementToolbar(group, () => {});
    const view = new EditorView(mount, {
      state: EditorState.create({ schema, plugins: [plugin] }),
    });
    const trigger = group.querySelector(".fold") as HTMLButtonElement;
    const menu = document.getElementById("element-menu") as HTMLElement;
    const escapesPassedOn = recordEscapesPassedOn();
    return { view, trigger, menu, outside, escapesPassedOn };
  }

  function press(key: string): KeyboardEvent {
    const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true });
    (document.activeElement ?? document.body).dispatchEvent(event);
    return event;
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
    const escaped = press("Escape");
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
    const escaped = press("Escape");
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
    press("Escape");
    expect(document.activeElement).toBe(view.dom);
    view.destroy();
  });

  it("opens under its button, inside the window", () => {
    const { view, trigger, menu } = inEditor();
    Object.defineProperty(document.documentElement, "clientWidth", {
      value: 1000,
      configurable: true,
    });
    Object.defineProperty(menu, "offsetWidth", { value: 200 });
    const at = (left: number, bottom: number) => {
      trigger.getBoundingClientRect = () => ({ left, bottom }) as DOMRect;
    };
    at(300, 40);
    byPointer(trigger);
    expect([menu.style.left, menu.style.top]).toEqual(["300px", "46px"]);
    byPointer(trigger);
    at(2, 40);
    byPointer(trigger);
    expect(menu.style.left).toBe("8px");
    byPointer(trigger);
    at(990, 40);
    byPointer(trigger);
    expect(menu.style.left).toBe("792px");
    Reflect.deleteProperty(document.documentElement, "clientWidth");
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
    expect(press("ArrowUp").defaultPrevented).toBe(true);
    expect(document.activeElement?.textContent).toMatch(/^Keyboard shortcuts/);
    press("ArrowDown");
    expect(document.activeElement).toBe(rows[0]);
    press("ArrowDown");
    expect(document.activeElement).toBe(rows[1]);
    press("End");
    expect(document.activeElement).toBe(rows.at(-1));
    press("Home");
    expect(document.activeElement).toBe(rows[0]);
    expect(press("x").defaultPrevented).toBe(false);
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

describe("the top bar names each key", () => {
  const keysOf = (dom: Element) => dom.getAttribute("aria-keyshortcuts");

  function mounted(toolbar: (group: HTMLElement) => ReturnType<typeof elementToolbar>) {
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

  it("on the element buttons, in full and in short, and in their menu", () => {
    const { view, buttons, fold, rowsOf } = mounted((group) => elementToolbar(group, () => {}));
    expect(
      buttons.map((button) => [
        button.querySelector(".full")?.textContent,
        button.querySelector(".short")?.textContent,
        button.title,
        keysOf(button),
      ]),
    ).toEqual([
      ["Scene Heading", "Scene", "Scene Heading · Ctrl+1", "Control+1"],
      ["Action", "Action", "Action · Ctrl+2", "Control+2"],
      ["Character", "Character", "Character · Ctrl+3", "Control+3"],
      ["Parenthetical", "Paren", "Parenthetical · Ctrl+4", "Control+4"],
      ["Dialogue", "Dialogue", "Dialogue · Ctrl+5", "Control+5"],
      ["Transition", "Transition", "Transition · Ctrl+6", "Control+6"],
      ["Shot", "Shot", "Shot · Ctrl+7", "Control+7"],
      ["General", "General", "General · Ctrl+0", "Control+0"],
    ]);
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
    const { view, buttons, rowsOf } = mounted((group) => formatToolbar(group, () => {}));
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
  function opened(toolbar: typeof elementToolbar, state = EditorState.create({ schema })) {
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
    const { view, trigger, menu } = opened(elementToolbar);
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
    ["Element", elementToolbar],
    ["Format", formatToolbar],
  ])(
    "of the %s menu follow a button naming the group and showing it folds, its menu closed until pressed",
    (name, toolbar) => {
      const group = document.createElement("div");
      document.body.append(group);
      toolbar(group, () => {});
      const trigger = group.querySelector(".fold") as HTMLButtonElement;
      expect(trigger.getAttribute("aria-expanded")).toBe("false");
      expect([...trigger.children].map((part) => part.localName)).toEqual(["span", "svg"]);
      expect(trigger.querySelector(".fold-name")?.textContent).toBe(name);
    },
  );

  it("opened by a key with no row checked, give focus to the first", () => {
    const { view, menu } = opened(formatToolbar);
    expect(document.activeElement).toBe(menu.querySelector("button"));
    view.destroy();
  });

  it("end with the keyboard shortcuts, which close the menu and open them", () => {
    const { view, menu, shortcuts } = opened(elementToolbar);
    (menu.lastElementChild as HTMLButtonElement).click();
    expect(menu.hidden).toBe(true);
    expect(shortcuts).toHaveBeenCalledOnce();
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
    const { view, menu } = opened(elementToolbar);
    const row = document.activeElement as HTMLElement;
    for (const key of ["Tab", "ArrowDown"]) {
      const event = new KeyboardEvent("keydown", {
        key,
        code: key,
        isComposing: true,
        bubbles: true,
        cancelable: true,
      });
      row.dispatchEvent(event);
      expect(event.defaultPrevented).toBe(false);
    }
    expect(menu.hidden).toBe(false);
    expect(document.activeElement).toBe(row);
    view.destroy();
  });

  it("and their button leave focus in the script when pressed", () => {
    const { view, trigger, menu } = opened(elementToolbar);
    for (const target of [trigger, menu.querySelector("button") as HTMLButtonElement, menu]) {
      const pressed = new MouseEvent("mousedown", { bubbles: true, cancelable: true });
      target.dispatchEvent(pressed);
      expect(pressed.defaultPrevented).toBe(true);
    }
    view.destroy();
  });

  it.each([
    ["Element", elementToolbar],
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

describe("the top bar", () => {
  function mountedOn(
    toolbar: (group: HTMLElement) => ReturnType<typeof elementToolbar>,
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
    for (const toolbar of [historyToolbar, elementToolbar, formatToolbar]) {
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

  it("changes the element where a button is clicked, and gives focus to the script", () => {
    const { view, buttons } = mountedOn(
      (group) => elementToolbar(group, () => {}),
      stateOf([action("Rain.|")]),
    );
    (buttons[2] as HTMLButtonElement).click();
    expect(show(view.state)).toEqual([cue("Rain.|")]);
    expect(document.activeElement).toBe(view.dom);
    view.destroy();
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
    for (const toolbar of [historyToolbar, elementToolbar, formatToolbar]) {
      const { view, buttons } = mountedOn((group) => toolbar(group, () => {}), state, false);
      for (const button of buttons) button.click();
      expect(view.state.doc).toBe(state.doc);
      view.destroy();
    }
  });

  it("presses no element with the whole script selected, and its fold names none", () => {
    const { view, group, buttons } = mountedOn(
      (group) => elementToolbar(group, () => {}),
      stateOf([action("Rain.|"), cue("MARA")]),
    );
    view.dispatch(view.state.tr.setSelection(new AllSelection(view.state.doc)));
    expect(buttons.filter((button) => button.getAttribute("aria-pressed") === "true")).toEqual([]);
    const fold = group.querySelector(".fold") as HTMLButtonElement;
    expect(fold.getAttribute("aria-label")).toBe("Element");
    expect(fold.querySelector(".fold-name")?.textContent).toBe("Element");
    view.destroy();
  });

  it("presses the element the selection starts in", () => {
    const { view, buttons } = mountedOn(
      (group) => elementToolbar(group, () => {}),
      stateOf([cue("MA{RA"), action("Ra}in.")]),
    );
    expect(
      buttons
        .filter((button) => button.getAttribute("aria-pressed") === "true")
        .map((button) => button.querySelector(".full")?.textContent),
    ).toEqual(["Character"]);
    view.destroy();
  });

  it("sets the speech's format apart from the three styles", () => {
    const { view, group } = mountedOn(
      (group) => formatToolbar(group, () => {}),
      EditorState.create({ schema }),
    );
    const rule = group.querySelector(".tool-buttons .tool-rule") as HTMLElement;
    expect(rule.previousElementSibling?.getAttribute("aria-label")).toBe("Underline");
    expect(rule.nextElementSibling?.getAttribute("aria-label")).toBe("Dual dialogue");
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
    ["element", elementToolbar],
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
