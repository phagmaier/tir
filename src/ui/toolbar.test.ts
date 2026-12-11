// @vitest-environment happy-dom
import { EditorState } from "prosemirror-state";
import { EditorView } from "prosemirror-view";
import { afterEach, describe, expect, it } from "vitest";
import { schema } from "./editor-model.ts";
import { SHIFT_TAB_AS_WEBKITGTK_REPORTS_IT, TAB } from "./fixtures/keys.ts";
import { elementToolbar, formatToolbar } from "./toolbar.ts";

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
    const escapesPassedOn: KeyboardEvent[] = [];
    document.addEventListener(
      "keydown",
      (event) => {
        if (event.key === "Escape") escapesPassedOn.push(event);
      },
      true,
    );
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
