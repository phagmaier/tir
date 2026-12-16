import { onTestFinished } from "vitest";

export const TAB: KeyboardEventInit = { key: "Tab", code: "Tab", keyCode: 9 };

export const SHIFT_TAB_AS_WEBKITGTK_REPORTS_IT: KeyboardEventInit = {
  key: "Unidentified",
  code: "Tab",
  keyCode: 9,
  shiftKey: true,
};

export function pressKey(
  init: KeyboardEventInit,
  target: EventTarget | null = document.activeElement,
): KeyboardEvent {
  const event = new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init });
  (target ?? document.body).dispatchEvent(event);
  return event;
}

export function pressOnAButton(button: HTMLButtonElement, key: "Enter" | " "): void {
  button.focus();
  const down = pressKey({ key }, button);
  const up =
    key === " " ? new KeyboardEvent("keyup", { bubbles: true, cancelable: true, key }) : null;
  if (up) button.dispatchEvent(up);
  if (!down.defaultPrevented && !up?.defaultPrevented) button.click();
}

export const pressEscape = (target: EventTarget | null = document.activeElement): KeyboardEvent =>
  pressKey({ key: "Escape" }, target);

export function recordEscapesPassedOn(): KeyboardEvent[] {
  const passedOn: KeyboardEvent[] = [];
  const record = (event: KeyboardEvent) => {
    if (event.key === "Escape") passedOn.push(event);
  };
  document.addEventListener("keydown", record, true);
  onTestFinished(() => document.removeEventListener("keydown", record, true));
  return passedOn;
}
