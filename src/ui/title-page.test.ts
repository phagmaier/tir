// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { button } from "./dom.ts";
import { TitlePageView } from "./title-page.ts";

const INDEX = readFileSync(join(import.meta.dirname, "..", "..", "index.html"), "utf8");

function fromIndex(selector: string): Element {
  const markup = document.createElement("template");
  markup.innerHTML = INDEX.slice(INDEX.indexOf("<body"), INDEX.indexOf("</body>"));
  const found = markup.content.querySelector(selector);
  if (!found) throw new Error(`index.html has no ${selector}`);
  return document.importNode(found, true);
}

interface Shown {
  readonly root: HTMLElement;
  readonly trigger: HTMLButtonElement;
  readonly pages: HTMLElement;
  readonly bar: HTMLButtonElement;
  readonly view: TitlePageView;
  readonly scriptFocused: string[];
  readonly escapesPassedOn: KeyboardEvent[];
}

let shown: Shown;
let focusingTheScriptScrollsTo: readonly [number, number] | null = null;

beforeEach(() => {
  const trigger = fromIndex("#title-page-row") as HTMLButtonElement;
  const root = fromIndex("#title-page") as HTMLElement;
  const pages = document.createElement("div");
  const bar = button("bar-button", "In a bar");
  document.body.append(bar, trigger, pages, root);
  const scriptFocused: string[] = [];
  const view = new TitlePageView(
    root,
    pages,
    () => {},
    () => {
      scriptFocused.push("script");
      if (focusingTheScriptScrollsTo) scrollTo(...focusingTheScriptScrollsTo);
    },
  );
  const escapesPassedOn: KeyboardEvent[] = [];
  document.addEventListener(
    "keydown",
    (event) => {
      if (event.key === "Escape") escapesPassedOn.push(event);
    },
    true,
  );
  shown = { root, trigger, pages, bar, view, scriptFocused, escapesPassedOn };
});

afterEach(() => {
  shown.view.close();
  document.body.replaceChildren();
  focusingTheScriptScrollsTo = null;
  scrollTo(0, 0);
});

function pressEscape(target: EventTarget): KeyboardEvent {
  const event = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });
  target.dispatchEvent(event);
  return event;
}

describe("the title page", () => {
  it.each([
    ["Esc", () => pressEscape(document.activeElement as Element)],
    ["its button", () => shown.trigger.click()],
  ])(
    "goes back to where the script was scrolled by %s, even when focusing the script scrolls",
    (_, goBack) => {
      scrollTo(0, 700);
      shown.trigger.click();
      scrollTo(0, 0);
      focusingTheScriptScrollsTo = [0, 40];
      goBack();
      expect(shown.scriptFocused).toEqual(["script"]);
      expect(scrollY).toBe(700);
    },
  );

  it("opens from its button with focus in the title, the script beneath out of reach", () => {
    const { root, trigger, pages } = shown;
    trigger.click();
    expect(root.hidden).toBe(false);
    expect(trigger.getAttribute("aria-pressed")).toBe("true");
    expect(pages.inert).toBe(true);
    expect(document.activeElement?.id).toBe("tp-title");
  });

  it("goes back to the script on Esc in a field, and the window's keys never see that Esc", () => {
    const { root, trigger, pages, scriptFocused, escapesPassedOn } = shown;
    trigger.click();
    const pressed = pressEscape(document.activeElement as Element);
    expect(root.hidden).toBe(true);
    expect(trigger.getAttribute("aria-pressed")).toBe("false");
    expect(pages.inert).toBe(false);
    expect(scriptFocused).toEqual(["script"]);
    expect(pressed.defaultPrevented).toBe(true);
    expect(escapesPassedOn).toEqual([]);
  });

  it("goes back to the script on Esc with nothing focused", () => {
    const { root, trigger, scriptFocused } = shown;
    trigger.click();
    (document.activeElement as HTMLElement).blur();
    pressEscape(document.body);
    expect(root.hidden).toBe(true);
    expect(scriptFocused).toEqual(["script"]);
  });

  it("leaves an Esc in a bar to the window's keys", () => {
    const { root, trigger, bar, scriptFocused, escapesPassedOn } = shown;
    trigger.click();
    const pressed = pressEscape(bar);
    expect(root.hidden).toBe(false);
    expect(scriptFocused).toEqual([]);
    expect(pressed.defaultPrevented).toBe(false);
    expect(escapesPassedOn).toEqual([pressed]);
  });

  it("takes no Esc while it cannot be edited, as while Tir closes", () => {
    const { root, trigger, view, escapesPassedOn } = shown;
    trigger.click();
    view.setEditable(false);
    const pressed = pressEscape(root.querySelector("#tp-title") as Element);
    expect(root.hidden).toBe(false);
    expect(escapesPassedOn).toEqual([pressed]);
  });

  it("takes no Esc while a composition is under way", () => {
    const { root, trigger } = shown;
    trigger.click();
    const composing = new KeyboardEvent("keydown", {
      key: "Escape",
      isComposing: true,
      bubbles: true,
      cancelable: true,
    });
    document.activeElement?.dispatchEvent(composing);
    expect(root.hidden).toBe(false);
    expect(composing.defaultPrevented).toBe(false);
  });

  it("takes no Esc once closed", () => {
    const { trigger, view, scriptFocused, escapesPassedOn } = shown;
    trigger.click();
    view.close();
    const pressed = pressEscape(document.body);
    expect(pressed.defaultPrevented).toBe(false);
    expect(escapesPassedOn).toEqual([pressed]);
    expect(scriptFocused).toEqual([]);
  });

  it("goes back to the script when its button is pressed again", () => {
    const { root, trigger, scriptFocused } = shown;
    trigger.click();
    trigger.click();
    expect(root.hidden).toBe(true);
    expect(scriptFocused).toEqual(["script"]);
  });
});
