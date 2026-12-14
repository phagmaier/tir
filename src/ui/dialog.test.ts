// @vitest-environment happy-dom
import { afterEach, expect, it } from "vitest";
import { Dialog } from "./dialog.ts";
import { button, el } from "./dom.ts";
import { pressKey } from "./fixtures/keys.ts";

function openDialog(...controls: HTMLElement[]) {
  const dialog = new Dialog("dialog", "title");
  dialog.element.append(...controls);
  document.body.append(dialog.element);
  dialog.showModal(controls[0]);
  return dialog;
}

afterEach(() => {
  for (const dialog of document.querySelectorAll("dialog")) dialog.close();
  document.body.replaceChildren();
});

it("keeps navigation and edits on a dialog button away from the script", () => {
  openDialog(button());
  expect(pressKey({ key: "ArrowLeft", shiftKey: true }).defaultPrevented).toBe(true);
  expect(pressKey({ key: "ArrowRight", ctrlKey: true }).defaultPrevented).toBe(true);
  expect(pressKey({ key: "End" }).defaultPrevented).toBe(true);
  expect(pressKey({ key: "a" }).defaultPrevented).toBe(true);
  expect(pressKey({ key: "Delete" }).defaultPrevented).toBe(true);
  expect(pressKey({ key: "v", ctrlKey: true }).defaultPrevented).toBe(true);
  expect(pressKey({ key: " " }).defaultPrevented).toBe(false);
  expect(pressKey({ key: "Enter" }).defaultPrevented).toBe(false);
  expect(pressKey({ key: "Tab" }).defaultPrevented).toBe(false);
});

it("scrolls only the dialog, even when Tab leaves focus on the body, until close", () => {
  const dialog = openDialog(button());
  Object.defineProperty(dialog.element, "scrollHeight", { value: 700 });
  Object.defineProperty(dialog.element, "clientHeight", { value: 300 });
  expect(pressKey({ key: "PageDown" }).defaultPrevented).toBe(true);
  expect(dialog.element.scrollTop).toBe(150);
  expect(pressKey({ key: "Home" }, document.body).defaultPrevented).toBe(true);
  expect(dialog.element.scrollTop).toBe(0);
  dialog.close();
  expect(pressKey({ key: "PageDown" }, document.body).defaultPrevented).toBe(false);
});

it("scrolls only the front dialog until it closes", () => {
  const sheet = openDialog(button());
  const confirmation = openDialog(button());
  pressKey({ key: "ArrowDown" });
  pressKey({ key: "ArrowDown" }, document.body);
  expect(confirmation.element.scrollTop).toBe(80);
  expect(sheet.element.scrollTop).toBe(0);
  confirmation.close();
  pressKey({ key: "ArrowDown" }, document.body);
  expect(sheet.element.scrollTop).toBe(40);
});

it("keeps native field and import navigation but not window scrolling", () => {
  const field = el("input");
  const radio = el("input");
  radio.type = "radio";
  const target = el("select");
  const toggle = el("input");
  toggle.type = "checkbox";
  openDialog(field, radio, target, toggle);
  expect(pressKey({ key: "ArrowDown", shiftKey: true }, field).defaultPrevented).toBe(false);
  expect(pressKey({ key: "v", ctrlKey: true }, field).defaultPrevented).toBe(false);
  expect(pressKey({ key: "PageUp" }, field).defaultPrevented).toBe(true);
  expect(pressKey({ key: "ArrowUp", ctrlKey: true }, field).defaultPrevented).toBe(true);
  expect(pressKey({ key: "ArrowDown" }, radio).defaultPrevented).toBe(false);
  expect(pressKey({ key: "PageDown" }, target).defaultPrevented).toBe(false);
  expect(pressKey({ key: "ArrowDown" }, toggle).defaultPrevented).toBe(true);
  expect(pressKey({ key: " " }, toggle).defaultPrevented).toBe(false);
});
