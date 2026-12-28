// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { newTitlePage, type TitlePage } from "../core/model.ts";
import { button } from "./dom.ts";
import { fromIndex } from "./fixtures/index-markup.ts";
import { pressEscape, pressKey, recordEscapesPassedOn } from "./fixtures/keys.ts";
import { inMountedEditors } from "./fixtures/mounted-editor.ts";
import { HEADER_CHANGES, movedDown, scriptBehind } from "./fixtures/script-behind.ts";
import { flush } from "./fixtures/waits.ts";
import { TitlePageView } from "./title-page.ts";

interface Shown {
  readonly root: HTMLElement;
  readonly trigger: HTMLButtonElement;
  readonly toScript: HTMLButtonElement;
  readonly pages: HTMLElement;
  readonly bar: HTMLButtonElement;
  readonly view: TitlePageView;
  readonly changes: TitlePage[];
  readonly scriptFocused: string[];
  readonly othersLeft: string[];
  readonly escapesPassedOn: KeyboardEvent[];
}

let shown: Shown;
let focusingTheScriptScrollsTo: readonly [number, number] | null = null;
let script: ReturnType<typeof scriptBehind> | null = null;
const resizeSeenBy = new Map<Element, () => void>();

inMountedEditors();

function clientHeightOf(element: HTMLElement, height: () => number): void {
  Object.defineProperty(element, "clientHeight", { configurable: true, get: height });
}

beforeEach(() => {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      private readonly changed: () => void;
      constructor(changed: () => void) {
        this.changed = changed;
      }
      observe(element: Element) {
        resizeSeenBy.set(element, this.changed);
      }
      unobserve() {}
      disconnect() {}
    },
  );
  const trigger = fromIndex("#title-page-row") as HTMLButtonElement;
  const toScript = fromIndex("#back-to-script") as HTMLButtonElement;
  const root = fromIndex("#title-page");
  const pages = document.createElement("div");
  const bar = button("bar-button", "In a bar");
  document.body.append(bar, toScript, trigger, pages, root);
  const changes: TitlePage[] = [];
  const scriptFocused: string[] = [];
  const othersLeft: string[] = [];
  const view = new TitlePageView(
    root,
    pages,
    (page) => changes.push(page),
    () => {
      scriptFocused.push("script");
      if (focusingTheScriptScrollsTo) scrollTo(...focusingTheScriptScrollsTo);
    },
    () => script?.editor.rememberPlace() ?? (() => {}),
    () => othersLeft.push(root.hidden ? "while hidden" : "while shown"),
  );
  const escapesPassedOn = recordEscapesPassedOn();
  shown = {
    root,
    trigger,
    toScript,
    pages,
    bar,
    view,
    changes,
    scriptFocused,
    othersLeft,
    escapesPassedOn,
  };
});

afterEach(() => {
  shown.view.close();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  resizeSeenBy.clear();
  document.body.replaceChildren();
  focusingTheScriptScrollsTo = null;
  script = null;
  scrollTo(0, 0);
});

describe("the title page", () => {
  it.each([
    ["Esc", () => pressEscape(document.activeElement as Element)],
    ["its button", () => shown.trigger.click()],
    ["Back to script in the header", () => shown.toScript.click()],
    ["Esc on Back to script", () => pressEscape(shown.toScript)],
  ])(
    "goes back to where the script was scrolled by %s, even when focusing the script scrolls",
    (_, goBack) => {
      script = scriptBehind({ from: 52, caret: 300 });
      const left = script.place();
      shown.trigger.click();
      scrollTo(0, 0);
      focusingTheScriptScrollsTo = [0, 40];
      goBack();
      expect(shown.scriptFocused).toEqual(["script"]);
      expect(script.place()).toEqual(left);
    },
  );

  describe.each([
    ["closed", () => shown.view.close()],
    ["left for the script", () => shown.toScript.click()],
  ])("%s", (_, leave) => {
    it.each(HEADER_CHANGES)(
      "leaves the script where it was on screen, its caret clear, with $name",
      (change) => {
        script = scriptBehind(change);
        const left = script.place();
        shown.trigger.click();
        script.headerBecomes(change.to);
        scrollTo(0, 0);
        focusingTheScriptScrollsTo = [0, 40];
        leave();
        expect(script.place()).toEqual(movedDown(left, change.moved));
      },
    );
  });

  it("opens from its button with focus in the title, the script beneath out of reach", () => {
    const { root, trigger, pages } = shown;
    trigger.click();
    expect(root.hidden).toBe(false);
    expect(trigger.getAttribute("aria-pressed")).toBe("true");
    expect(pages.inert).toBe(true);
    expect(document.activeElement?.id).toBe("tp-title");
  });

  it("reveals each focused field inside a short title page, clear of its horizontal scrollbar, without scrolling the script", () => {
    const { root, trigger, view } = shown;
    const title = root.querySelector("#tp-title") as HTMLTextAreaElement;
    const contact = root.querySelector("#tp-contact") as HTMLTextAreaElement;
    root.getBoundingClientRect = () => new DOMRect(0, 84, 390, 186);
    clientHeightOf(root, () => 174);
    title.getBoundingClientRect = () => new DOMRect(16, 252 - root.scrollTop, 358, 36);
    contact.getBoundingClientRect = () => new DOMRect(16, 596 - root.scrollTop, 358, 75);
    for (const group of root.querySelectorAll<HTMLElement>(".field")) {
      const field = group.querySelector("textarea") as HTMLTextAreaElement;
      group.getBoundingClientRect = () =>
        new DOMRect(16, field.getBoundingClientRect().top - 24, 358, 100);
    }
    scrollTo(142, 60);

    trigger.click();
    expect(title.getBoundingClientRect().bottom).toBeLessThan(258);
    contact.focus();
    expect(contact.getBoundingClientRect().bottom).toBeLessThan(258);
    expect(contact.getBoundingClientRect().top).toBeGreaterThan(84);
    root.scrollTo(442, 1370);
    view.focus();
    expect(root.scrollLeft).toBe(0);
    expect(title.parentElement?.getBoundingClientRect().top).toBeGreaterThan(84);
    expect(title.getBoundingClientRect().bottom).toBeLessThan(258);
    expect([scrollX, scrollY]).toEqual([142, 60]);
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
    const composing = pressKey({ key: "Escape", isComposing: true });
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

  it("opens stacked where the page has wrapped under the fields, and side by side where it starts past them", () => {
    const { root, trigger } = shown;
    const layout = root.querySelector(".title-layout") as HTMLElement;
    let pageStartsAt = 32 + 260;
    vi.spyOn(HTMLElement.prototype, "offsetLeft", "get").mockImplementation(function (
      this: HTMLElement,
    ) {
      return this.matches(".title-preview") ? pageStartsAt : 32;
    });
    vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockImplementation(function (
      this: HTMLElement,
    ) {
      return this.matches("form") ? 260 : 0;
    });
    trigger.click();
    expect(layout.classList.contains("stacked")).toBe(false);
    trigger.click();
    pageStartsAt -= 1;
    trigger.click();
    expect(layout.classList.contains("stacked")).toBe(true);
    trigger.click();
    pageStartsAt += 1;
    trigger.click();
    expect(layout.classList.contains("stacked")).toBe(false);
  });

  it("pins the fields beside the page only while they fit the title page's height", () => {
    const { root, trigger } = shown;
    const layout = root.querySelector(".title-layout") as HTMLElement;
    const form = root.querySelector("form") as HTMLFormElement;
    const page = root.querySelector(".title-preview") as HTMLElement;
    let pageStartsAt = 32 + 260;
    let formHeight = 500 - 32;
    vi.spyOn(HTMLElement.prototype, "offsetLeft", "get").mockImplementation(function (
      this: HTMLElement,
    ) {
      return this.matches(".title-preview") ? pageStartsAt : 32;
    });
    vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockImplementation(function (
      this: HTMLElement,
    ) {
      return this.matches("form") ? 260 : 0;
    });
    clientHeightOf(root, () => 500);
    layout.getBoundingClientRect = () => new DOMRect(0, 84, 1200, 1200);
    page.getBoundingClientRect = () => new DOMRect(324, 84 + 32, 816, 1056);
    form.getBoundingClientRect = () => new DOMRect(32, 84 + 32, 260, formHeight);
    const pinned = () => layout.classList.contains("pinned");
    trigger.click();
    expect(pinned()).toBe(true);
    trigger.click();
    formHeight += 1;
    trigger.click();
    expect(pinned()).toBe(false);
    trigger.click();
    formHeight -= 1;
    pageStartsAt -= 1;
    trigger.click();
    expect(layout.classList.contains("stacked")).toBe(true);
    expect(pinned()).toBe(false);
  });

  it("keeps the focused field in view as the title page shrinks, unless the writer scrolled past it", () => {
    vi.stubGlobal("requestAnimationFrame", (frame: FrameRequestCallback) => frame(0));
    const { root, trigger } = shown;
    const contact = root.querySelector("#tp-contact") as HTMLTextAreaElement;
    let height = 400;
    root.getBoundingClientRect = () => new DOMRect(0, 84, 390, height);
    clientHeightOf(root, () => height);
    contact.getBoundingClientRect = () => new DOMRect(16, 596 - root.scrollTop, 358, 75);
    (contact.parentElement as HTMLElement).getBoundingClientRect = () =>
      new DOMRect(16, 596 - 24 - root.scrollTop, 358, 100);
    const resized = () => resizeSeenBy.get(root)?.();
    trigger.click();
    contact.focus();
    expect(contact.getBoundingClientRect().bottom).toBeLessThan(84 + 400);
    height = 174;
    resized();
    expect(contact.getBoundingClientRect().bottom).toBeLessThan(84 + 174);
    expect(contact.getBoundingClientRect().top).toBeGreaterThan(84);
    root.scrollTo(0, root.scrollTop + 300);
    const scrolledPast = root.scrollTop;
    height = 150;
    resized();
    expect(root.scrollTop).toBe(scrolledPast);
  });

  it("gives focus back to the field it held, caret where the writer left it, not to Title", () => {
    const { root, trigger, view } = shown;
    const credit = root.querySelector("#tp-credit") as HTMLTextAreaElement;
    trigger.click();
    credit.focus();
    credit.value = "Written by--";
    credit.setSelectionRange(12, 12);
    view.setEditable(false);
    credit.blur();
    credit.setSelectionRange(10, 10);
    view.setEditable(false);
    view.setEditable(true);
    expect(document.activeElement).toBe(credit);
    expect([credit.selectionStart, credit.selectionEnd]).toEqual([12, 12]);
  });

  it.each([
    ["had it before", () => {}],
    [
      "took it meanwhile from a field",
      () => (shown.root.querySelector("#tp-credit") as HTMLTextAreaElement).focus(),
    ],
  ])("leaves focus in a control outside it that %s, once it is given back", (_, focusFirst) => {
    const { trigger, view, bar } = shown;
    trigger.click();
    bar.focus();
    focusFirst();
    view.setEditable(false);
    bar.focus();
    view.setEditable(true);
    expect(document.activeElement).toBe(bar);
  });

  it("gives focus back to the field it held when work brought in reopened it meanwhile", () => {
    const { root, trigger, view } = shown;
    const credit = root.querySelector("#tp-credit") as HTMLTextAreaElement;
    trigger.click();
    credit.focus();
    view.setEditable(false);
    credit.blur();
    view.close();
    view.open();
    view.setEditable(true);
    expect(document.activeElement).toBe(credit);
  });

  it("leaves any other view over the script before it opens, from its button or a refused field", () => {
    const { trigger, view, othersLeft } = shown;
    trigger.click();
    expect(othersLeft).toEqual(["while hidden"]);
    view.close();
    view.select({ field: "title", from: 0, to: 0 });
    expect(othersLeft).toEqual(["while hidden", "while hidden"]);
  });

  it("leaves Back to script, which it shares, alone while it is closed", () => {
    const { toScript, scriptFocused } = shown;
    script = scriptBehind({ from: 52, caret: 300 });
    shown.trigger.click();
    shown.view.close();
    scrollTo(0, 0);
    toScript.click();
    expect(scriptFocused).toEqual([]);
    expect([scrollX, scrollY]).toEqual([0, 0]);
  });

  it("goes back to the script when its button is pressed again", () => {
    const { root, trigger, scriptFocused } = shown;
    trigger.click();
    trigger.click();
    expect(root.hidden).toBe(true);
    expect(scriptFocused).toEqual(["script"]);
  });
});

describe("undo in title fields", () => {
  const undo = () => pressKey({ ctrlKey: true, key: "z" });
  const redo = () => pressKey({ ctrlKey: true, shiftKey: true, key: "Z" });
  const field = (id: string) => shown.root.querySelector(`#tp-${id}`) as HTMLTextAreaElement;

  function edit(value: string, inputType = "insertText", caret = value.length) {
    const input = document.activeElement as HTMLTextAreaElement;
    const init = { inputType, bubbles: true, isComposing: inputType.endsWith("CompositionText") };
    input.dispatchEvent(new InputEvent("beforeinput", init));
    input.value = value;
    input.setSelectionRange(caret, caret);
    input.dispatchEvent(new InputEvent("input", init));
  }

  it("takes back a run of typing only in the focused field, leaving the script's own undo next", () => {
    script = scriptBehind({ from: 52, caret: 300 });
    const { view } = script.editor;
    view.dispatch(view.state.tr.insertText("Now "));
    shown.trigger.click();
    edit("Fog");
    field("contact").focus();
    edit("M");
    edit("Ma");
    field("title").focus();
    edit("Fog Bank", "insertFromPaste");
    field("contact").focus();
    expect(undo().defaultPrevented).toBe(true);
    expect(field("contact").value).toBe("");
    expect(field("title").value).toBe("Fog Bank");
    expect(shown.changes.at(-1)).toMatchObject({ title: "Fog Bank", contact: "" });
    const count = shown.changes.length;
    expect(undo().defaultPrevented).toBe(true);
    expect(shown.changes).toHaveLength(count);
    expect(view.state.doc.textContent).toBe("Now The bell rings.");
    redo();
    expect(field("contact").value).toBe("Ma");
    expect(shown.root.querySelector('[data-print="contact"]')?.textContent).toBe("Ma");
    expect(redo().defaultPrevented).toBe(true);
    expect(shown.changes).toHaveLength(count + 1);
    shown.toScript.click();
    view.focus();
    undo();
    expect(view.state.doc.textContent).toBe("The bell rings.");
    expect(shown.changes.at(-1)?.contact).toBe("Ma");
  });

  it("restores the selection before a cut and the caret after a paste, and drops redo on typing", () => {
    shown.trigger.click();
    edit("High tide");
    const title = field("title");
    title.setSelectionRange(0, 4, "backward");
    edit(" tide", "deleteByCut", 0);
    edit("Low tide", "insertFromPaste", 3);
    title.setSelectionRange(8, 8);
    undo();
    expect([title.value, title.selectionStart]).toEqual([" tide", 0]);
    undo();
    expect([
      title.value,
      title.selectionStart,
      title.selectionEnd,
      title.selectionDirection,
    ]).toEqual(["High tide", 0, 4, "backward"]);
    redo();
    pressKey({ ctrlKey: true, key: "y" });
    expect([title.value, title.selectionStart, title.selectionEnd]).toEqual(["Low tide", 3, 3]);
    undo();
    edit("Spring tide", "insertText", 6);
    redo();
    expect(title.value).toBe("Spring tide");
  });

  it("separates pauses, caret moves, drops and closing the page", () => {
    let now = 1;
    vi.spyOn(performance, "now").mockImplementation(() => now);
    shown.trigger.click();
    const title = field("title");
    edit("Sea");
    now += 1000;
    edit("Sea.");
    title.setSelectionRange(0, 0);
    edit("A Sea.", "insertText", 2);
    edit("A Red Sea.", "insertFromDrop", 6);
    undo();
    expect(title.value).toBe("A Sea.");
    undo();
    expect(title.value).toBe("Sea.");
    undo();
    expect(title.value).toBe("Sea");
    shown.view.close();
    shown.view.open();
    undo();
    expect(title.value).toBe("Sea");
    redo();
    expect(title.value).toBe("Sea");
  });

  it("undoes both halves of a native move in a field and reselects the drop on redo", async () => {
    shown.trigger.click();
    const title = field("title");
    edit("Low tide");
    title.setSelectionRange(0, 3);
    title.dispatchEvent(new Event("dragstart"));
    title.dispatchEvent(new InputEvent("beforeinput", { inputType: "deleteByDrag" }));
    title.value = " tide";
    title.setSelectionRange(0, 0);
    title.dispatchEvent(new InputEvent("beforeinput", { inputType: "insertFromDrop" }));
    title.value = " tideLow";
    title.setSelectionRange(0, 0);
    title.dispatchEvent(new InputEvent("input", { inputType: "deleteByDrag" }));
    title.dispatchEvent(new InputEvent("input", { inputType: "insertFromDrop" }));
    title.setSelectionRange(5, 8);
    title.dispatchEvent(new Event("dragend"));
    await flush();
    undo();
    expect([title.value, title.selectionStart, title.selectionEnd]).toEqual(["Low tide", 0, 3]);
    redo();
    expect([title.value, title.selectionStart, title.selectionEnd]).toEqual([" tideLow", 5, 8]);
  });

  it("joins lines typed without a pause, and words and letters deleted the same way", () => {
    shown.trigger.click();
    const title = field("title");
    edit("Salt");
    edit("Salt\n", "insertLineBreak");
    edit("Salt\nLine");
    edit("Salt\nLin", "deleteContentBackward");
    edit("Salt\n", "deleteWordBackward");
    undo();
    expect(title.value).toBe("Salt\nLine");
    undo();
    expect(title.value).toBe("");
    redo();
    redo();
    expect(title.value).toBe("Salt\n");
  });

  it("ends a Compose sequence cut short by leaving the field as one step", () => {
    shown.trigger.click();
    const title = field("title");
    edit("Rue");
    title.dispatchEvent(new Event("compositionstart"));
    edit("Rue·", "insertCompositionText");
    edit('Rue"', "insertCompositionText");
    field("contact").focus();
    title.focus();
    undo();
    expect(title.value).toBe("Rue");
    undo();
    expect(title.value).toBe("");
  });

  it("focuses a field too small for its text again after moving the selection, which makes WebKit scroll to it", () => {
    shown.trigger.click();
    const title = field("title");
    edit("Salt\nLine", "insertFromPaste");
    title.setSelectionRange(0, 0);
    vi.spyOn(title, "scrollHeight", "get").mockReturnValue(40);
    vi.spyOn(title, "clientHeight", "get").mockReturnValue(20);
    const carets: number[] = [];
    title.addEventListener("focus", () => carets.push(title.selectionStart));
    undo();
    redo();
    expect(carets).toEqual([0, 9]);
    expect(document.activeElement).toBe(title);
  });

  it("drops the oldest edit when the field's history fills up", () => {
    shown.trigger.click();
    for (let i = 1; i <= 101; i++) edit(String(i), "insertFromPaste");
    for (let i = 0; i < 101; i++) undo();
    expect(field("title").value).toBe("1");
    redo();
    expect(field("title").value).toBe("2");
  });

  it("undoes a WebKit Compose replacement without stopping on the preedit or its deletion", () => {
    shown.trigger.click();
    const title = field("title");
    edit("Rue");
    title.setSelectionRange(1, 2);
    title.dispatchEvent(new Event("compositionstart"));
    edit("R·e", "insertCompositionText", 2);
    edit('R"e', "insertCompositionText", 2);
    edit("Re", "deleteCompositionText", 1);
    title.dispatchEvent(new Event("compositionend"));
    pressKey({ key: "Unidentified" });
    edit("Rüe", "insertText", 2);
    undo();
    expect([title.value, title.selectionStart, title.selectionEnd]).toEqual(["Rue", 1, 2]);
    redo();
    expect([title.value, title.selectionStart]).toEqual(["Rüe", 2]);
  });
});

describe("Use project title", () => {
  const offer = () => shown.root.querySelector("#tp-use-project") as HTMLButtonElement;
  const title = () => shown.root.querySelector("#tp-title") as HTMLTextAreaElement;
  const typeTitle = (text: string) => {
    title().value = text;
    title().dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertText" }));
  };

  it("copies the project's name into a blank Title once, which saves and prints it, leaving the caret after it", () => {
    const { view, trigger, changes } = shown;
    view.nameProject("Salt Line");
    trigger.click();
    expect([title().value, offer().hidden, changes]).toEqual(["", false, []]);
    offer().focus();
    offer().click();
    expect(title().value).toBe("Salt Line");
    expect(changes.map((page) => page.title)).toEqual(["Salt Line"]);
    expect(shown.root.querySelector('[data-print="title"]')?.textContent).toBe("SALT LINE");
    expect(offer().hidden).toBe(true);
    expect(document.activeElement).toBe(title());
    expect([title().selectionStart, title().selectionEnd]).toEqual([9, 9]);
  });

  it("replaces a Title of nothing but whitespace, keeping the other fields", () => {
    const { view, trigger, changes } = shown;
    const page = { ...newTitlePage(), title: " \n\t ", authors: "Mara Ellison" };
    view.load(page);
    view.nameProject("Salt Line");
    trigger.click();
    expect(offer().hidden).toBe(false);
    offer().click();
    expect(changes).toEqual([{ ...page, title: "Salt Line" }]);
  });

  it("undoes and redoes copying as one change, including the whitespace it replaced", () => {
    shown.view.nameProject("Salt Line");
    shown.trigger.click();
    typeTitle(" \n ");
    title().setSelectionRange(1, 1);
    offer().click();
    pressKey({ ctrlKey: true, key: "z" });
    expect([title().value, title().selectionStart, offer().hidden]).toEqual([" \n ", 1, false]);
    expect(shown.root.querySelector('[data-print="title"]')?.textContent).toBe("TITLE");
    pressKey({ ctrlKey: true, key: "y" });
    expect([title().value, title().selectionStart, offer().hidden]).toEqual(["Salt Line", 9, true]);
    expect(shown.changes.map((page) => page.title)).toEqual([
      " \n ",
      "Salt Line",
      " \n ",
      "Salt Line",
    ]);
  });

  it("is not offered beside a Title with text, or without a project", () => {
    const { view, trigger } = shown;
    view.load({ ...newTitlePage(), title: "The Harbour" });
    view.nameProject("Salt Line");
    trigger.click();
    expect(offer().hidden).toBe(true);
    view.close();
    view.load(newTitlePage());
    view.nameProject("");
    view.open();
    expect(offer().hidden).toBe(true);
  });

  it("goes as the writer types a title and comes back when they clear it", () => {
    const { view, trigger } = shown;
    view.nameProject("Salt Line");
    trigger.click();
    typeTitle("S");
    expect(offer().hidden).toBe(true);
    typeTitle(" ");
    expect(offer().hidden).toBe(false);
  });

  it("copies the name the project has when chosen, and a later rename leaves the title alone", () => {
    const { view, trigger, changes } = shown;
    view.nameProject("Salt Line");
    trigger.click();
    view.nameProject("Harbour Lights");
    expect(offer().title).toBe("Copy “Harbour Lights” into Title");
    offer().click();
    view.nameProject("Low Water");
    expect(title().value).toBe("Harbour Lights");
    expect(changes.map((page) => page.title)).toEqual(["Harbour Lights"]);
    expect(offer().hidden).toBe(true);
  });
});

describe("going to a refused title page line or character", () => {
  const CONTACT = "Mara Ellison\n\tmara\u2713@example.test";
  const MARK = {
    field: "contact",
    from: CONTACT.indexOf("\u2713"),
    to: CONTACT.indexOf("\u2713") + 1,
  } as const;
  const selected = () => {
    const field = document.activeElement as HTMLTextAreaElement;
    return { id: field.id, text: field.value.slice(field.selectionStart, field.selectionEnd) };
  };

  beforeEach(() => shown.view.load({ ...newTitlePage(), title: "Salt Line", contact: CONTACT }));

  it("opens with the field focused and the occurrence selected, and Esc goes back to the script as before", () => {
    const { root, view, scriptFocused } = shown;
    script = scriptBehind({ from: 52, caret: 300 });
    const left = script.place();
    expect(view.select(MARK)).toBe(true);
    expect(root.hidden).toBe(false);
    expect(selected()).toEqual({ id: "tp-contact", text: "\u2713" });
    scrollTo(0, 0);
    focusingTheScriptScrollsTo = [0, 40];
    pressEscape(document.activeElement as Element);
    expect(root.hidden).toBe(true);
    expect(scriptFocused).toEqual(["script"]);
    expect(script.place()).toEqual(left);
  });

  it("selects in the title page already open, and still goes back to where the script was", () => {
    const { root, trigger, view } = shown;
    script = scriptBehind({ from: 52, caret: 300 });
    const left = script.place();
    trigger.click();
    expect(view.select({ field: "title", from: 5, to: 9 })).toBe(true);
    expect(selected()).toEqual({ id: "tp-title", text: "Line" });
    scrollTo(0, 0);
    focusingTheScriptScrollsTo = [0, 40];
    trigger.click();
    expect(root.hidden).toBe(true);
    expect(script.place()).toEqual(left);
  });

  it("focuses a blank field an export warning names, with the caret in it", () => {
    const { root, view } = shown;
    expect(view.select({ field: "authors", from: 0, to: 0 })).toBe(true);
    expect(root.hidden).toBe(false);
    const field = document.activeElement as HTMLTextAreaElement;
    expect([field.id, field.selectionStart, field.selectionEnd]).toEqual(["tp-authors", 0, 0]);
  });

  it("goes nowhere when the field no longer holds the range", () => {
    const { root, view } = shown;
    expect(view.select({ field: "title", from: 5, to: 10 })).toBe(false);
    expect(view.select({ field: "credit", from: 3, to: 2 })).toBe(false);
    expect(root.hidden).toBe(true);
  });
});
