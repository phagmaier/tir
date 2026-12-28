// @vitest-environment happy-dom

import { EditorState, TextSelection, type Transaction } from "prosemirror-state";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { action, cue, dialogue, heading } from "../core/fixtures/scripts.ts";
import type { Element } from "../core/model.ts";
import type { Word } from "../core/spelling.ts";
import { setElementType } from "./commands.ts";
import { show, stateOf } from "./editor-harness.ts";
import { schema } from "./editor-model.ts";
import { pressKey } from "./fixtures/keys.ts";
import { inLaidOutFrames, laidOutFrame, press } from "./fixtures/popups.ts";
import { readNoSelectionBack } from "./fixtures/selection.ts";
import { appStyles } from "./fixtures/stylesheets.ts";
import { forgetLanding } from "./landing.ts";
import { SPELL_CHECK_DELAY_MS, spellCheck } from "./spell-check.ts";
import type { Checker } from "./spell-checker.ts";
import { spellingMenu } from "./spelling.ts";
import type { Checked } from "./spelling-requests.ts";

inLaidOutFrames();

let readSelectionBack = () => {};

beforeEach(() => {
  vi.useFakeTimers();
  readSelectionBack = readNoSelectionBack();
});

afterEach(() => {
  vi.useRealTimers();
  readSelectionBack();
});

const pass = (ms = 0) => vi.advanceTimersByTimeAsync(ms);

const MISSPELLED = new Set(["Teh", "teh", "wrnog", "Halcyn", "Halcyn’s"]);

const SPELLINGS: Readonly<Record<string, readonly string[]>> = {
  Teh: ["The", "Tea"],
  teh: ["the", "tea"],
  wrnog: ["wrong"],
  Halcyn: ["Halcyon"],
};

function misspelledIn(text: string): Word[] {
  return [...text.matchAll(/[\p{L}’]+/gu)]
    .filter(([word]) => MISSPELLED.has(word))
    .map(({ 0: word, index }) => ({ start: index, end: index + word.length, text: word }));
}

type Answering = "at once" | "when told";

interface CheckingOptions {
  readonly dictionary?: readonly string[];
  readonly checks?: Answering;
  readonly suggestions?: Answering;
  readonly failing?: Partial<Record<"check" | "suggest" | "read" | "add", Error>>;
}

interface Asked {
  readonly word: string;
  readonly names: readonly string[];
  readonly words: readonly string[];
}

function posOf(state: EditorState, text: string, offset = 0): number {
  let found = -1;
  state.doc.descendants((node, pos) => {
    if (found >= 0 || !node.isText) return;
    const at = (node.text ?? "").indexOf(text);
    if (at >= 0) found = pos + at + offset;
  });
  if (found < 0) throw new Error(`No “${text}” in the script`);
  return found;
}

function checking(elements: readonly Element[], options: CheckingOptions = {}) {
  const { failing = {} } = options;
  const heard: string[] = [];
  const sent: Checked[][] = [];
  const asked: Asked[] = [];
  const added: string[] = [];
  const unanswered: (() => void)[] = [];
  const unsuggested: (() => void)[] = [];
  let canNavigate = true;
  let editable = true;
  let onDisk = [...(options.dictionary ?? [])];
  const answer = <T>(
    answers: Answering | undefined,
    queue: (() => void)[],
    made: T,
  ): Promise<T> => {
    if (answers !== "when told") return Promise.resolve(made);
    const { promise, resolve } = Promise.withResolvers<T>();
    queue.push(() => resolve(made));
    return promise;
  };
  const checker: Checker = {
    check(checked) {
      sent.push([...checked]);
      if (failing.check) return Promise.reject(failing.check);
      return answer(
        options.checks,
        unanswered,
        checked.map(({ text }) => misspelledIn(text)),
      );
    },
    suggest(word, names, words) {
      asked.push({ word, names: [...names], words: [...words] });
      if (failing.suggest) return Promise.reject(failing.suggest);
      return answer(options.suggestions, unsuggested, [...(SPELLINGS[word] ?? [])]);
    },
  };
  const { plugin, refreshDictionary } = spellCheck({
    checker,
    dictionary: {
      read: async () => {
        if (failing.read) throw failing.read;
        return onDisk;
      },
      add: async (word) => {
        added.push(word);
        if (failing.add) throw failing.add;
        onDisk = [...onDisk, word];
      },
    },
    canNavigate: () => canNavigate,
    showScript: () => heard.push("script shown"),
    toast: (text) => heard.push(`toast: ${text}`),
    report: (title, message) => heard.push(`report: ${title}: ${message}`),
    announce: (text) => heard.push(`announce: ${text}`),
  });
  const initial = stateOf(elements);
  const { view, frame } = laidOutFrame(
    {
      state: initial.reconfigure({ plugins: [...initial.plugins, plugin] }),
      editable: () => editable,
    },
    "spelling-menu",
  );
  return {
    view,
    frame,
    plugin,
    heard,
    sent,
    asked,
    added,
    refreshDictionary,
    set canNavigate(can: boolean) {
      canNavigate = can;
    },
    set editable(can: boolean) {
      editable = can;
      view.setProps({});
    },
    set onDisk(words: readonly string[]) {
      onDisk = [...words];
    },
    answerChecks() {
      for (const each of unanswered.splice(0)) each();
    },
    answerLatestCheck() {
      unanswered.pop()?.();
    },
    answerSuggestions() {
      for (const each of unsuggested.splice(0)) each();
    },
    squiggled: () =>
      [...view.dom.querySelectorAll(".misspelled")].map((squiggle) => squiggle.textContent),
    status: () => frame.querySelector(".spelling-status"),
    type(text: string) {
      view.dispatch(view.state.tr.insertText(text));
    },
    caretIn(text: string, offset = 1) {
      const at = posOf(view.state, text, offset);
      view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, at)));
    },
    select(text: string) {
      const from = posOf(view.state, text);
      view.dispatch(
        view.state.tr.setSelection(TextSelection.create(view.state.doc, from, from + text.length)),
      );
    },
    pressF7: (init: KeyboardEventInit = {}) => pressKey({ key: "F7", ...init }, window),
    rightClick(target: globalThis.Element, pos: number | null) {
      view.posAtCoords = () => (pos === null ? null : { pos, inside: -1, affinity: 0 });
      const event = new MouseEvent("contextmenu", {
        bubbles: true,
        cancelable: true,
        clientX: 300,
        clientY: 210,
      });
      target.dispatchEvent(event);
      return event;
    },
    squiggleOf(word: string) {
      const found = [...view.dom.querySelectorAll(".misspelled")].find(
        (squiggle) => squiggle.textContent === word,
      );
      if (!found) throw new Error(`No squiggle under “${word}”`);
      return found;
    },
    menu: () => {
      const menu = spellingMenu(view.state);
      return menu && { word: menu.word, options: menu.options, chosen: menu.chosen };
    },
  };
}

const quietly = () => vi.spyOn(console, "error").mockImplementation(() => {});

const BOLD = schema.marks.bold.create();

function showAgain(check: ReturnType<typeof checking>, other: Element[]) {
  const shown = check.view.state;
  const otherState = stateOf(other);
  check.view.updateState(
    otherState.reconfigure({ plugins: [...otherState.plugins, check.plugin] }),
  );
  check.view.updateState(shown);
}

describe("checking the script", () => {
  it("checks every element as the script opens, and marks what the dictionary lacks once it answers", async () => {
    const check = checking([
      heading("INT. HARBOUR - NIGHT"),
      action("|Teh tide turns."),
      cue("MARA"),
      dialogue("It is wrnog."),
    ]);
    expect(check.sent).toEqual([]);
    await pass();
    expect(check.sent).toEqual([
      [
        { type: "sceneHeading", text: "INT. HARBOUR - NIGHT" },
        { type: "action", text: "Teh tide turns." },
        { type: "character", text: "MARA" },
        { type: "dialogue", text: "It is wrnog." },
      ],
    ]);
    expect(check.squiggled()).toEqual(["Teh", "wrnog"]);
  });

  it("checks again once typing pauses, only the elements typed in", async () => {
    const check = checking([action("Teh tide turns.|"), dialogue("It is wrnog.")]);
    await pass();
    check.type(" Halcyn");
    await pass(SPELL_CHECK_DELAY_MS - 100);
    check.type(" sails.");
    await pass(SPELL_CHECK_DELAY_MS - 1);
    expect(check.sent).toHaveLength(1);
    await pass(1);
    expect(check.sent[1]).toEqual([{ type: "action", text: "Teh tide turns. Halcyn sails." }]);
    expect(check.squiggled()).toEqual(["Teh", "Halcyn", "wrnog"]);
  });

  it("sends an element once while it waits for the answer", async () => {
    const check = checking([action("|Teh tide."), dialogue("It is wrnog.")], {
      checks: "when told",
    });
    await pass();
    check.type("Now ");
    await pass(SPELL_CHECK_DELAY_MS);
    expect(check.sent[1]).toEqual([{ type: "action", text: "Now Teh tide." }]);
    expect(check.squiggled()).toEqual([]);
    check.answerChecks();
    await pass();
    expect(check.squiggled()).toEqual(["Teh", "wrnog"]);
  });

  it("marks the word the caret ends only once the caret leaves it", async () => {
    const check = checking([action("The tide is wrnog|")]);
    await pass();
    expect(check.squiggled()).toEqual([]);
    check.caretIn("The", 0);
    expect(check.squiggled()).toEqual([]);
    await pass();
    expect(check.squiggled()).toEqual(["wrnog"]);
  });

  it("knows the elements of a script shown again, as when the writer goes back to it, without asking again", async () => {
    const check = checking([action("|Teh tide turns.")]);
    await pass();
    const first = check.view.state;
    const other = stateOf([action("|It is wrnog.")]);
    check.view.updateState(other.reconfigure({ plugins: [...other.plugins, check.plugin] }));
    await pass();
    expect(check.sent).toEqual([
      [{ type: "action", text: "Teh tide turns." }],
      [{ type: "action", text: "It is wrnog." }],
    ]);
    expect(check.squiggled()).toEqual(["wrnog"]);
    check.view.updateState(EditorState.create({ doc: first.doc, plugins: first.plugins }));
    await pass();
    expect(check.sent).toHaveLength(2);
    expect(check.squiggled()).toEqual(["Teh"]);
  });

  it("sends nothing for a view gone during the pause", async () => {
    const check = checking([action("Teh tide.|")]);
    await pass();
    check.type(" Halcyn");
    check.view.destroy();
    await pass(SPELL_CHECK_DELAY_MS);
    expect(check.sent).toHaveLength(1);
  });

  it("draws nothing for a view gone before its check answered", async () => {
    const check = checking([action("|Teh tide.")], { checks: "when told" });
    await pass();
    check.view.destroy();
    check.answerChecks();
    await pass();
    expect(check.heard).toEqual([]);
  });

  it("turns itself off when a check fails, saying so, and F7 then says it is off", async () => {
    const error = quietly();
    const failure = new Error("The worker stopped.");
    const check = checking([action("|Teh tide.")], { failing: { check: failure } });
    await pass();
    expect(check.heard).toEqual(["toast: Spell check is off: it could not check the script"]);
    expect(error).toHaveBeenCalledWith("Tir's spell check failed:", failure);
    check.type("Now ");
    await pass(SPELL_CHECK_DELAY_MS);
    expect(check.sent).toHaveLength(1);
    check.pressF7();
    await pass();
    expect(check.heard.at(-1)).toBe("toast: Spell check is off");
  });
});

describe("F7", () => {
  const SCRIPT = [
    heading("INT. HARBOUR - NIGHT"),
    action("Teh tide."),
    cue("MARA"),
    dialogue("It |is wrnog, and teh rest."),
  ];

  it("selects the next misspelling, shows and focuses the script, and opens its spellings", async () => {
    const check = checking(SCRIPT, { dictionary: ["Halcyon"] });
    await pass();
    const pressed = check.pressF7();
    expect(pressed.defaultPrevented).toBe(true);
    await pass();
    expect(check.heard).toEqual(["script shown"]);
    expect(check.view.hasFocus()).toBe(true);
    expect(show(check.view.state).at(-1)).toEqual(dialogue("It is {wrnog}, and teh rest."));
    expect(check.asked).toEqual([
      { word: "wrnog", names: ["mara", "harbour"], words: ["Halcyon"] },
    ]);
    expect(check.menu()).toEqual({ word: "wrnog", options: ["wrong"], chosen: 0 });
  });

  it("opens a menu that closes when the script loses focus, leaving the rest of the blur to the editor", async () => {
    const check = checking(SCRIPT);
    await pass();
    check.pressF7();
    await pass();
    expect(check.menu()).not.toBeNull();
    expect(check.view.dom.classList.contains("ProseMirror-focused")).toBe(true);
    check.view.dom.blur();
    expect(check.menu()).toBeNull();
    expect(check.view.dom.classList.contains("ProseMirror-focused")).toBe(false);
  });

  it("says when nothing is misspelled", async () => {
    const check = checking([action("|The tide turns.")]);
    await pass();
    expect(check.pressF7().defaultPrevented).toBe(true);
    await pass();
    expect(check.heard).toEqual(["toast: No misspellings"]);
    expect(check.menu()).toBeNull();
  });

  it.each([
    ["Ctrl", { ctrlKey: true }],
    ["Alt", { altKey: true }],
    ["Super", { metaKey: true }],
    ["Shift", { shiftKey: true }],
    ["composing", { isComposing: true }],
  ])("leaves F7 with %s alone", async (_, init) => {
    const check = checking(SCRIPT);
    await pass();
    expect(check.pressF7(init).defaultPrevented).toBe(false);
    await pass();
    expect(check.heard).toEqual([]);
    expect(check.menu()).toBeNull();
  });

  it("leaves an F7 already taken alone", async () => {
    const check = checking(SCRIPT);
    await pass();
    document.addEventListener("keydown", (event) => event.preventDefault(), { once: true });
    pressKey({ key: "F7" }, document.body);
    await pass();
    expect(check.heard).toEqual([]);
    expect(check.menu()).toBeNull();
  });

  it.each([
    ["the window cannot go to the script", { canNavigate: false }],
    ["the script cannot be edited", { editable: false }],
  ])("does nothing while %s", async (_, set) => {
    const check = checking(SCRIPT);
    await pass();
    Object.assign(check, set);
    expect(check.pressF7().defaultPrevented).toBe(false);
    await pass();
    expect(check.heard).toEqual([]);
    expect(check.menu()).toBeNull();
  });

  it("waits for the check of what was just typed, and goes to it", async () => {
    const check = checking([action("The tide turns.|")]);
    await pass();
    check.type(" Teh rest.");
    check.pressF7();
    await pass();
    expect(check.sent).toHaveLength(2);
    expect(check.menu()).toEqual({ word: "Teh", options: ["The", "Tea"], chosen: 0 });
  });

  it("waits for every check sent, not just the latest", async () => {
    const check = checking([action("The tide.|"), dialogue("It is fine.")], {
      checks: "when told",
    });
    await pass();
    check.answerChecks();
    await pass();
    check.type(" Teh rest.");
    await pass(SPELL_CHECK_DELAY_MS);
    check.caretIn("It", 0);
    check.type("wrnog ");
    await pass(SPELL_CHECK_DELAY_MS);
    expect(check.sent).toHaveLength(3);
    check.answerLatestCheck();
    await pass();
    check.pressF7();
    await pass();
    expect(check.menu()).toBeNull();
    check.answerChecks();
    await pass();
    expect(check.menu()?.word).toBe("Teh");
  });

  it("goes to the word the caret ends, which has no squiggle yet", async () => {
    const check = checking([action("The tide is wrnog|")]);
    await pass();
    check.pressF7();
    await pass();
    expect(check.menu()).toEqual({ word: "wrnog", options: ["wrong"], chosen: 0 });
  });

  it.each<[string, (check: ReturnType<typeof checking>) => void]>([
    ["the caret moved", (check) => check.caretIn("The", 0)],
    ["the script changed", (check) => check.view.dispatch(check.view.state.tr.insertText("x", 1))],
    [
      "a format changed in the script",
      (check) => check.view.dispatch(check.view.state.tr.addMark(1, 4, BOLD)),
    ],
    [
      "focus moved",
      () => {
        const elsewhere = document.createElement("button");
        document.body.append(elsewhere);
        elsewhere.focus();
      },
    ],
    ["the window cannot go to the script", (check) => Object.assign(check, { canNavigate: false })],
    ["the script cannot be edited", (check) => Object.assign(check, { editable: false })],
    [
      "another script is shown",
      (check) => {
        const other = stateOf([action("|Teh tide rises.")]);
        check.view.updateState(other.reconfigure({ plugins: [...other.plugins, check.plugin] }));
      },
    ],
    ["the script was shown again", (check) => showAgain(check, [action("|Teh tide rises.")])],
  ])("goes nowhere when %s while it waited for the check", async (_, change) => {
    const check = checking([action("The tide turns.|")], { checks: "when told" });
    await pass();
    check.answerChecks();
    await pass();
    check.view.focus();
    check.type(" Teh rest.");
    check.pressF7();
    change(check);
    check.answerChecks();
    await pass();
    expect(check.heard).toEqual([]);
    expect(check.menu()).toBeNull();
  });
});

describe("the spellings found for a word", () => {
  const SCRIPT = [action("It |is wrnog, and teh rest.")];

  it.each<[string, (check: ReturnType<typeof checking>) => unknown]>([
    [
      "the writer's dictionary changed",
      (check) => {
        check.onDisk = ["Halcyon"];
        return check.refreshDictionary();
      },
    ],
    ["focus left the script", (check) => check.view.dom.blur()],
    [
      "focus left the script and came back",
      (check) => {
        check.view.dom.blur();
        check.view.focus();
      },
    ],
    ["the script cannot be edited", (check) => Object.assign(check, { editable: false })],
    ["the window cannot go to the script", (check) => Object.assign(check, { canNavigate: false })],
    ["the script changed", (check) => check.view.dispatch(check.view.state.tr.insertText("x", 1))],
    [
      "a format changed in the script",
      (check) => check.view.dispatch(check.view.state.tr.addMark(1, 3, BOLD)),
    ],
    ["the selection moved", (check) => check.caretIn("rest")],
    [
      "the selection grew",
      (check) => {
        const { state } = check.view;
        const { from, to } = state.selection;
        check.view.dispatch(state.tr.setSelection(TextSelection.create(state.doc, from, to + 1)));
      },
    ],
    [
      "the selection's start moved",
      (check) => {
        const { state } = check.view;
        const { from, to } = state.selection;
        check.view.dispatch(state.tr.setSelection(TextSelection.create(state.doc, from - 1, to)));
      },
    ],
    ["the script was shown again", (check) => showAgain(check, [action("|The tide turns.")])],
    [
      "another script is shown",
      (check) => {
        const other = stateOf([action("|It is wrnog, and teh rest.")]);
        check.view.updateState(other.reconfigure({ plugins: [...other.plugins, check.plugin] }));
      },
    ],
  ])("open no menu when %s meanwhile", async (_, change) => {
    const check = checking(SCRIPT, { suggestions: "when told" });
    await pass();
    check.pressF7();
    await pass();
    expect(check.asked).toHaveLength(1);
    await change(check);
    check.answerSuggestions();
    await pass();
    expect(check.menu()).toBeNull();
  });

  it("scroll to the word before they arrive", async () => {
    const check = checking(SCRIPT, { suggestions: "when told" });
    await pass();
    const dispatch = vi.spyOn(check.view, "dispatch");
    check.pressF7();
    await pass();
    expect(check.menu()).toBeNull();
    const selecting = dispatch.mock.calls
      .map(([tr]) => tr)
      .filter((tr) => !tr.selection.empty)
      .map((tr) => [tr.doc.textBetween(tr.selection.from, tr.selection.to), tr.scrolledIntoView]);
    expect(selecting).toEqual([["wrnog", true]]);
  });

  it("opens the menu of the latest F7", async () => {
    const check = checking(SCRIPT, { suggestions: "when told" });
    await pass();
    check.pressF7();
    await pass();
    check.pressF7();
    await pass();
    check.answerSuggestions();
    await pass();
    expect(check.asked.map(({ word }) => word)).toEqual(["wrnog", "teh"]);
    expect(check.menu()).toEqual({ word: "teh", options: ["the", "tea"], chosen: 0 });
  });

  it("are logged when none can be found", async () => {
    const error = quietly();
    const failure = new Error("The dictionary is not loaded.");
    const check = checking(SCRIPT, { failing: { suggest: failure } });
    await pass();
    check.pressF7();
    await pass();
    expect(error).toHaveBeenCalledWith("Tir found no spellings:", failure);
    expect(check.menu()).toBeNull();
    expect(show(check.view.state)).toEqual([action("It is {wrnog}, and teh rest.")]);
  });
});

describe("a right click", () => {
  const SCRIPT = [action("|The tide is wrnog, Halcyn says.")];

  it.each([
    ["inside", 3],
    ["at the start of", 0],
    ["at the end of", 5],
  ])(
    "%s a squiggle selects its word and opens its spellings, instead of the window's menu",
    async (_, offset) => {
      const check = checking(SCRIPT);
      await pass();
      const clicked = check.rightClick(
        check.squiggleOf("wrnog"),
        posOf(check.view.state, "wrnog", offset),
      );
      expect(clicked.defaultPrevented).toBe(true);
      expect(check.view.hasFocus()).toBe(true);
      await pass();
      expect(show(check.view.state)).toEqual([action("The tide is {wrnog}, Halcyn says.")]);
      expect(check.menu()).toEqual({ word: "wrnog", options: ["wrong"], chosen: 0 });
    },
  );

  it("off a squiggle is the window's, even where the nearest place is in one", async () => {
    const check = checking(SCRIPT);
    await pass();
    const paragraph = check.view.dom.querySelector("p") as HTMLElement;
    const clicked = check.rightClick(paragraph, posOf(check.view.state, "wrnog", 2));
    expect(clicked.defaultPrevented).toBe(false);
    await pass();
    expect(check.menu()).toBeNull();
  });

  it("is the window's where the squiggle has no place, or in a script that cannot be edited", async () => {
    const check = checking(SCRIPT);
    await pass();
    expect(check.rightClick(check.squiggleOf("wrnog"), null).defaultPrevented).toBe(false);
    expect(
      check.rightClick(check.squiggleOf("wrnog"), posOf(check.view.state, "says", 1))
        .defaultPrevented,
    ).toBe(false);
    check.editable = false;
    expect(
      check.rightClick(check.squiggleOf("wrnog"), posOf(check.view.state, "wrnog", 2))
        .defaultPrevented,
    ).toBe(false);
    await pass();
    expect(check.menu()).toBeNull();
  });
});

describe("the underlines in Focus mode", () => {
  const SCRIPT = [action("|Teh tide is wrnog, and teh rest.")];
  const styles = appStyles("script.css");

  afterEach(() => document.body.classList.remove("focus"));

  async function inFocusMode(elements: readonly Element[]) {
    const check = checking(elements);
    check.view.setProps({ attributes: { class: "script-editor" } });
    document.body.classList.add("focus");
    await pass();
    return Object.assign(check, {
      underlined: () =>
        [...check.view.dom.querySelectorAll(".misspelled")]
          .filter((squiggle) => styles.declared(squiggle, "text-decoration").length > 0)
          .map((squiggle) => squiggle.textContent),
      async land() {
        check.pressF7();
        await pass();
      },
    });
  }

  it("hide until F7 lands on one, which shows alone until the caret leaves the word", async () => {
    const check = await inFocusMode(SCRIPT);
    expect(check.squiggled()).toEqual(["Teh", "wrnog", "teh"]);
    expect(check.underlined()).toEqual([]);
    await check.land();
    expect(check.underlined()).toEqual(["Teh"]);
    await check.land();
    expect(check.underlined()).toEqual(["wrnog"]);
    pressKey({ key: "Escape" }, check.view.dom);
    expect(check.menu()).toBeNull();
    for (const offset of [5, 0, 2]) {
      check.caretIn("wrnog", offset);
      expect(check.underlined()).toEqual(["wrnog"]);
    }
    check.caretIn("wrnog", 6);
    expect(check.underlined()).toEqual([]);
    check.caretIn("wrnog", 2);
    expect(check.underlined()).toEqual([]);
    expect(check.squiggled()).toEqual(["Teh", "wrnog", "teh"]);
  });

  it("show the word a right click offers corrections for, though it was hidden", async () => {
    const check = await inFocusMode(SCRIPT);
    check.rightClick(check.squiggleOf("wrnog"), posOf(check.view.state, "wrnog", 2));
    await pass();
    expect(check.menu()?.options).toEqual(["wrong"]);
    expect(check.underlined()).toEqual(["wrnog"]);
  });

  it("show the word the caret ends, which has no underline before F7", async () => {
    const check = await inFocusMode([action("The | tide.")]);
    check.type("teh");
    await pass(SPELL_CHECK_DELAY_MS);
    expect(check.squiggled()).toEqual([]);
    await check.land();
    expect(check.underlined()).toEqual(["teh"]);
  });

  it("keep the landed word shown through an edit elsewhere, and hide it for an edit in it", async () => {
    const check = await inFocusMode(SCRIPT);
    await check.land();
    await check.land();
    check.view.dispatch(check.view.state.tr.insertText("So. ", 1));
    await pass(SPELL_CHECK_DELAY_MS);
    expect(show(check.view.state)).toEqual([action("So. Teh tide is {wrnog}, and teh rest.")]);
    expect(check.underlined()).toEqual(["wrnog"]);
    check.caretIn("wrnog", 5);
    check.type("teh");
    expect(check.underlined()).toEqual([]);
    check.view.dispatch(
      check.view.state.tr.delete(
        posOf(check.view.state, "wrnog", 5),
        posOf(check.view.state, "wrnog", 8),
      ),
    );
    await pass(SPELL_CHECK_DELAY_MS);
    check.caretIn("wrnog", 2);
    await pass();
    expect(check.squiggled()).toContain("wrnog");
    expect(check.underlined()).toEqual([]);
  });

  const at = (state: EditorState, offset: number) => posOf(state, "wrnog", offset);
  const TOUCHING: readonly [string, number, (state: EditorState) => Transaction][] = [
    ["a letter typed at its start", 0, (state) => state.tr.insertText("s")],
    [
      "Backspace over the space before it",
      0,
      (state) => state.tr.delete(at(state, -1), at(state, 0)),
    ],
    ["Delete over the space after it", 5, (state) => state.tr.delete(at(state, 5), at(state, 6))],
    ["Enter at its start", 0, (state) => state.tr.split(at(state, 0))],
    ["a letter typed inside it", 2, (state) => state.tr.insertText("s")],
  ];

  it.each(TOUCHING)("hide the landed word for %s", async (_, offset, edit) => {
    const check = await inFocusMode([action("|A tide is wrnog now.")]);
    await check.land();
    check.caretIn("wrnog", offset);
    expect(check.underlined()).toEqual(["wrnog"]);
    check.view.dispatch(edit(check.view.state));
    expect(check.underlined()).toEqual([]);
    await pass(SPELL_CHECK_DELAY_MS);
    expect(check.underlined()).toEqual([]);
  });

  it("hide the landed word when Backspace joins its element to the one above", async () => {
    const check = await inFocusMode([action("|Rain"), action("wrnog now.")]);
    await check.land();
    check.caretIn("wrnog", 0);
    const start = posOf(check.view.state, "wrnog");
    check.view.dispatch(check.view.state.tr.delete(start - 2, start));
    expect(show(check.view.state)).toEqual([action("Rain|wrnog now.")]);
    expect(check.underlined()).toEqual([]);
  });

  it("keep the landed word shown through one change that edits both sides of it", async () => {
    const check = await inFocusMode([action("|A tide is wrnog now.")]);
    await check.land();
    const { state, dispatch } = check.view;
    const whereTheWordWas = at(state, 2);
    dispatch(
      state.tr
        .insertText("!", at(state, 9))
        .insertText("Slowly, ", 1)
        .insertText("e", whereTheWordWas),
    );
    expect(show(check.view.state)).toEqual([action("Slowly, A tiede is {wrnog} now!.")]);
    expect(check.underlined()).toEqual(["wrnog"]);
  });

  it("keep the landed word that starts its element shown when the element becomes Dialogue", async () => {
    const check = await inFocusMode([cue("MARA"), action("|wrnog now.")]);
    await check.land();
    setElementType("dialogue")(check.view.state, check.view.dispatch);
    expect(show(check.view.state)).toEqual([cue("MARA"), dialogue("{wrnog} now.")]);
    expect(check.underlined()).toEqual(["wrnog"]);
  });

  it("hide the landed word once an edit inside it leaves another misspelling", async () => {
    const check = await inFocusMode([action("|Halcyn’s tide.")]);
    await check.land();
    expect(check.underlined()).toEqual(["Halcyn’s"]);
    const possessive = posOf(check.view.state, "’s");
    check.caretIn("Halcyn", 3);
    check.view.dispatch(check.view.state.tr.delete(possessive, possessive + 2));
    await pass(SPELL_CHECK_DELAY_MS);
    expect(check.squiggled()).toEqual(["Halcyn"]);
    expect(check.underlined()).toEqual([]);
  });

  it("stay hidden for a word typed wrongly", async () => {
    const check = await inFocusMode([action("The tide.|")]);
    check.type(" teh rest");
    await pass(SPELL_CHECK_DELAY_MS);
    expect(check.squiggled()).toEqual(["teh"]);
    expect(check.underlined()).toEqual([]);
  });

  it("hide the landed word again on entering Focus mode with it still selected", async () => {
    const check = await inFocusMode(SCRIPT);
    await check.land();
    forgetLanding(check.view);
    expect(show(check.view.state)).toEqual([action("{Teh} tide is wrnog, and teh rest.")]);
    expect(check.underlined()).toEqual([]);
    document.body.classList.remove("focus");
    expect(check.underlined()).toEqual(["Teh", "wrnog", "teh"]);
  });
});

describe("the misspelling at the caret", () => {
  const SCRIPT = [action("|Teh tide is wrnog, teh rest.")];
  const said = (word: string) => `Misspelling: ${word}. Press F7 for suggestions.`;

  it("is in the accessibility tree beside the script, and not a live region", async () => {
    const check = checking(SCRIPT);
    await pass();
    const status = check.status() as HTMLElement;
    expect(status.parentElement).toBe(check.frame);
    expect(status.className).toBe("spelling-status");
    expect(status.getAttribute("role")).toBe("status");
    expect(status.getAttribute("aria-live")).toBe("off");
    expect(status.textContent).toBe("");
  });

  it("is spoken once while the caret stays in its word, and cleared when it leaves", async () => {
    const check = checking(SCRIPT);
    await pass();
    check.view.focus();
    await pass();
    expect(check.heard).toEqual([`announce: ${said("Teh")}`]);
    check.caretIn("Teh", 2);
    check.caretIn("Teh", 3);
    expect(check.heard).toHaveLength(1);
    expect(check.status()?.textContent).toBe(said("Teh"));
    check.caretIn("tide");
    expect(check.status()?.textContent).toBe("");
    check.caretIn("wrnog");
    check.caretIn("teh");
    check.caretIn("Teh");
    expect(check.heard).toEqual([
      `announce: ${said("Teh")}`,
      `announce: ${said("wrnog")}`,
      `announce: ${said("teh")}`,
      `announce: ${said("Teh")}`,
    ]);
  });

  it("is spoken again at another place with the same spelling", async () => {
    const check = checking([action("|teh tide, teh rest.")]);
    await pass();
    check.view.focus();
    await pass();
    check.view.dispatch(
      check.view.state.tr.setSelection(TextSelection.create(check.view.state.doc, 13)),
    );
    expect(check.heard).toEqual([`announce: ${said("teh")}`, `announce: ${said("teh")}`]);
  });

  it("is not spoken while the script does not have focus, and is cleared when focus leaves", async () => {
    const check = checking(SCRIPT);
    await pass();
    check.caretIn("wrnog");
    expect(check.status()?.textContent).toBe("");
    check.view.focus();
    await pass();
    expect(check.heard).toEqual([`announce: ${said("wrnog")}`]);
    check.view.dom.blur();
    expect(check.status()?.textContent).toBe("");
    check.view.focus();
    await pass();
    expect(check.heard).toEqual([`announce: ${said("wrnog")}`, `announce: ${said("wrnog")}`]);
  });

  it("is the one a jump lands on, which focuses the script before moving the caret", async () => {
    const check = checking(SCRIPT);
    await pass();
    check.view.focus();
    check.caretIn("wrnog");
    await pass();
    expect(check.heard).toEqual([`announce: ${said("wrnog")}`]);
  });

  it("is spoken when its squiggle is drawn under the caret", async () => {
    const check = checking(SCRIPT, { checks: "when told" });
    await pass();
    check.view.focus();
    check.caretIn("wrnog");
    await pass();
    expect(check.heard).toEqual([]);
    check.answerChecks();
    await pass();
    expect(check.heard).toEqual([`announce: ${said("wrnog")}`]);
  });

  it("is spoken again by a script shown again with the caret in it", async () => {
    const check = checking(SCRIPT);
    await pass();
    check.view.focus();
    check.caretIn("wrnog");
    await pass();
    showAgain(check, [action("|The tide.")]);
    await pass();
    expect(check.heard).toEqual([`announce: ${said("wrnog")}`, `announce: ${said("wrnog")}`]);
    expect(check.status()?.textContent).toBe(said("wrnog"));
  });

  it("is spoken once when focus comes as the script is shown again", async () => {
    const check = checking(SCRIPT);
    await pass();
    check.view.focus();
    check.caretIn("wrnog");
    await pass();
    check.view.dom.blur();
    check.view.focus();
    showAgain(check, [action("|The tide.")]);
    await pass();
    expect(check.heard).toEqual([`announce: ${said("wrnog")}`, `announce: ${said("wrnog")}`]);
  });

  it("is not spoken for a selection", async () => {
    const check = checking(SCRIPT);
    await pass();
    check.view.focus();
    check.select("wrnog");
    await pass();
    expect(check.heard).toEqual([]);
    expect(check.status()?.textContent).toBe("");
  });

  it("goes with the script's view", async () => {
    const check = checking(SCRIPT);
    await pass();
    check.view.focus();
    await pass();
    check.view.destroy();
    expect(check.status()).toBeNull();
    check.pressF7();
    await pass();
    expect(check.heard).toEqual([`announce: ${said("Teh")}`]);
  });
});

describe("the writer's dictionary", () => {
  it("and the script's names and locations, in any capitals, are not marked", async () => {
    const check = checking([cue("HALCYN"), dialogue("|Teh wrnog, Halcyn.")], {
      dictionary: ["WRNOG"],
    });
    await pass();
    expect(check.squiggled()).toEqual(["Teh"]);
  });

  it("learns a name as soon as a cue writes it", async () => {
    const check = checking([action("Halcyn waits."), cue("|")]);
    await pass();
    expect(check.squiggled()).toEqual(["Halcyn"]);
    check.type("HALCYN");
    await pass(SPELL_CHECK_DELAY_MS);
    expect(check.squiggled()).toEqual([]);
  });

  it("takes a word added from the menu without its possessive, unmarking it everywhere", async () => {
    const check = checking([action("|Halcyn’s log. Halcyn waits.")]);
    await pass();
    check.pressF7();
    await pass();
    expect(check.menu()?.word).toBe("Halcyn’s");
    press(check.view, "ArrowUp");
    press(check.view, "Enter");
    await pass();
    expect(check.added).toEqual(["Halcyn"]);
    expect(check.squiggled()).toEqual([]);
  });

  it("says why a word could not be added", async () => {
    const check = checking([action("|Halcyn waits.")], {
      failing: { add: new Error("The library is read-only.") },
    });
    await pass();
    check.pressF7();
    await pass();
    press(check.view, "ArrowUp");
    press(check.view, "Enter");
    await pass();
    expect(check.heard.at(-1)).toBe(
      "report: Not added to the dictionary: Tir could not add “Halcyn” to the dictionary: The library is read-only.",
    );
    expect(check.squiggled()).toEqual(["Halcyn"]);
  });

  it("is read again when asked, and the script redrawn for it", async () => {
    const check = checking([action("|Teh tide is wrnog.")], { dictionary: ["teh"] });
    await pass();
    expect(check.squiggled()).toEqual(["wrnog"]);
    check.onDisk = ["wrnog"];
    await check.refreshDictionary();
    expect(check.squiggled()).toEqual(["Teh"]);
  });

  it("is logged when it cannot be read", async () => {
    const error = quietly();
    const failure = new Error("Permission denied.");
    const check = checking([action("|Teh tide.")], { failing: { read: failure } });
    await pass();
    expect(error).toHaveBeenCalledWith("Tir could not read the writer's dictionary:", failure);
    expect(check.squiggled()).toEqual(["Teh"]);
  });
});
