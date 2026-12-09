// @vitest-environment happy-dom
import { afterEach, expect, it } from "vitest";
import { elementToolbar } from "./toolbar.ts";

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
  ["Tab", { key: "Tab", code: "Tab", keyCode: 9 }],
  [
    "Shift+Tab as WebKitGTK reports it",
    { key: "Unidentified", code: "Tab", keyCode: 9, shiftKey: true },
  ],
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
