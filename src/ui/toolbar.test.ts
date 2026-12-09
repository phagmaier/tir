// @vitest-environment happy-dom
import { afterEach, expect, it } from "vitest";
import { SHIFT_TAB_AS_WEBKITGTK_REPORTS_IT, TAB } from "./fixtures/keys.ts";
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
