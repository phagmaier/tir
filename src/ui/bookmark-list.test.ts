// @vitest-environment happy-dom

import { undo } from "prosemirror-history";
import { TextSelection } from "prosemirror-state";
import { describe, expect, it, vi } from "vitest";
import { action, cue, dialogue, heading } from "../core/fixtures/scripts.ts";
import type { Element } from "../core/model.ts";
import { annotationsIn } from "./annotation-list.ts";
import { excerpt } from "./bookmark-list.ts";
import { textStart } from "./editor-harness.ts";
import { pressEscape, pressKey } from "./fixtures/keys.ts";
import { inMountedEditors, laidOutEditor } from "./fixtures/mounted-editor.ts";
import { painted } from "./fixtures/waits.ts";
import { sceneSidebar } from "./sidebar.ts";

inMountedEditors();

const SCRIPT: readonly Element[] = [
  action("Before any scene."),
  heading("INT. HARBOUR OFFICE - NIGHT"),
  action("Rain hammers the window."),
  cue("MARA"),
  dialogue("We should go."),
];

const CTRL_SHIFT_B: KeyboardEventInit = {
  key: "B",
  code: "KeyB",
  keyCode: 66,
  ctrlKey: true,
  shiftKey: true,
};

function bookmarkPane(elements: readonly Element[] = SCRIPT) {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
    },
  );
  const sidebar = document.createElement("nav");
  document.body.append(sidebar);
  const toasts: string[] = [];
  const heard: string[] = [];
  const m = laidOutEditor(elements, {
    plugins: ({ projection, jump, inView }) => [
      sceneSidebar(
        sidebar,
        projection,
        jump,
        () => heard.push("script"),
        (text) => toasts.push(text),
        inView,
      ).plugin,
    ],
  });
  const { view } = m;
  const control = (selector: string) => sidebar.querySelector(selector) as HTMLButtonElement;
  return {
    ...m,
    sidebar,
    toasts,
    heard,
    control,
    caretIn(element: number, offset: number, to = offset) {
      const start = textStart(view.state.doc, element);
      view.dispatch(
        view.state.tr.setSelection(
          TextSelection.create(view.state.doc, start + offset, start + to),
        ),
      );
    },
    bookmark: () => pressKey(CTRL_SHIFT_B, view.dom),
    showBookmarks: () => control(".show-bookmarks").click(),
    rows: () =>
      [...sidebar.querySelectorAll<HTMLElement>(".bookmark")].map((row) => ({
        place: row.querySelector(".bookmark-place")?.textContent,
        text: row.querySelector(".bookmark-text")?.textContent,
        marked: row.querySelector(".bookmark-text strong")?.textContent,
        jumps: !!row.querySelector(".bookmark-jump"),
      })),
    note: () => sidebar.querySelector(".bookmarks-note")?.textContent,
    none: () => sidebar.querySelector<HTMLElement>(".bookmarks .scenes-none"),
  };
}

describe("excerpt", () => {
  it("shows a long element from a word shortly before the bookmark", () => {
    const text = `${"Gulls wheel over the harbour wall ".repeat(3)}and the rain hammers the window.`;
    const from = text.indexOf("hammers");
    expect(excerpt(action(text), from, from + 7)).toEqual({
      before: "…over the harbour wall and the rain ",
      marked: "hammers",
      after: " the window.",
    });
  });

  it("starts shortly before the bookmark in text without spaces", () => {
    const text = `${"雨".repeat(300)}目印です`;
    expect(excerpt(action(text), 300, 302)).toEqual({
      before: `…${"雨".repeat(40)}`,
      marked: "目印",
      after: "です",
    });
  });

  it("shows elements that print in capitals in capitals", () => {
    expect(excerpt(heading("int. harbour - night"), 5, 12)).toEqual({
      before: "INT. ",
      marked: "HARBOUR",
      after: " - NIGHT",
    });
  });
});

describe("bookmarking from the script", () => {
  it("bookmarks the caret's word by key and says the backup and other computers get it", () => {
    const pane = bookmarkPane();
    pane.caretIn(2, 7);
    const pressed = pane.bookmark();
    expect(pressed.defaultPrevented).toBe(true);
    expect(pane.toasts).toEqual([
      "Bookmark added. Your backup and your other computers get it with the draft.",
    ]);
    pane.showBookmarks();
    expect(pane.rows()).toEqual([
      { place: "Scene 1p. 1", text: "Rain hammers the window.", marked: "hammers", jumps: true },
    ]);
    expect(pane.note()).toBe(
      "Bookmarks and notes never print or export. Your backup and your other computers get them with the draft.",
    );
  });

  it("refuses an empty element and adds nothing", () => {
    const pane = bookmarkPane([action("Rain."), action("")]);
    pane.caretIn(1, 0);
    pane.bookmark();
    expect(pane.toasts).toEqual([
      "There’s no text here to bookmark. Put the caret on a word or select some text.",
    ]);
    pane.showBookmarks();
    expect(pane.rows()).toEqual([]);
    expect(pane.none()?.hidden).toBe(false);
  });

  it("adds nothing while the script is held", () => {
    const pane = bookmarkPane();
    pane.caretIn(2, 7);
    pane.editor.setWritable(false);
    pane.bookmark();
    expect(pane.toasts).toEqual([]);
    pane.showBookmarks();
    expect(pane.rows()).toEqual([]);
  });

  it("lists a bookmark before the first heading with its page alone", () => {
    const pane = bookmarkPane();
    pane.caretIn(0, 0, 6);
    pane.bookmark();
    pane.showBookmarks();
    expect(pane.rows()[0]?.place).toBe("p. 1");
  });
});

describe("private notes from the script and pane", () => {
  const openNote = (target: HTMLElement) =>
    pressKey({ key: "M", code: "KeyM", keyCode: 77, ctrlKey: true, shiftKey: true }, target);
  const field = () => document.querySelector(".note-dialog[open] textarea") as HTMLTextAreaElement;
  const save = (text: string) => {
    field().value = text;
    field().dispatchEvent(new Event("input"));
    document.querySelector<HTMLButtonElement>(".note-dialog[open] .primary")?.click();
  };
  const quoted = () => ({
    detached: document.querySelector(".note-dialog[open] .note-detached")?.textContent ?? null,
    quote: document.querySelector(".note-dialog[open] blockquote")?.textContent ?? null,
  });
  const edit = (sidebar: HTMLElement, note: string) =>
    [...sidebar.querySelectorAll(".bookmark")]
      .find((row) => row.querySelector(".note-text")?.textContent === note)
      ?.querySelector<HTMLButtonElement>(".note-edit")
      ?.click();

  it("quotes the selection on adding and each note's own passage on editing from elsewhere", () => {
    const pane = bookmarkPane();
    pane.caretIn(2, 5, 16);
    openNote(pane.view.dom);
    expect(quoted()).toEqual({ detached: null, quote: "hammers the" });
    expect(document.activeElement).toBe(field());
    const described = field().getAttribute("aria-describedby") ?? "";
    expect(document.getElementById(described)?.textContent).toBe("hammers the");
    save("Outer");
    pane.caretIn(2, 13, 23);
    openNote(pane.view.dom);
    expect(quoted().quote).toBe("the window");
    save("Inner");
    expect(annotationsIn(pane.view.state.doc)).toEqual([
      { id: expect.any(String), kind: "note", text: "Outer" },
      { id: expect.any(String), kind: "note", text: "Inner" },
    ]);
    pane.caretIn(4, 3);
    pane.showBookmarks();
    edit(pane.sidebar, "Inner");
    expect(quoted()).toEqual({ detached: null, quote: "the window" });
    pressEscape();
    edit(pane.sidebar, "Outer");
    expect(quoted()).toEqual({ detached: null, quote: "hammers the" });
    pressEscape();
  });

  it("shows a detached note's last text under its label, or the label alone", () => {
    const pane = bookmarkPane();
    pane.editor.open(SCRIPT, null, {
      list: [
        { id: "gone", kind: "note", text: "Gone", detached: "hammers\nthe" },
        { id: "blank", kind: "note", text: "Blank", detached: "" },
      ],
      anchors: [[], [], [], [], []],
    });
    pane.showBookmarks();
    edit(pane.sidebar, "Gone");
    expect(quoted()).toEqual({ detached: "Detached: its text was deleted", quote: "hammers\nthe" });
    pressEscape();
    edit(pane.sidebar, "Blank");
    expect(quoted()).toEqual({ detached: "Detached: its text was deleted", quote: null });
    pressEscape();
  });

  it("quotes a long selection by its opening and ending", () => {
    const long = `${"a".repeat(70)} ${"b".repeat(30)} ${"c".repeat(30)} ${"d".repeat(30)}`;
    const pane = bookmarkPane([action(long)]);
    pane.caretIn(0, 0, long.length);
    openNote(pane.view.dom);
    expect(quoted().quote).toBe(`${"a".repeat(70)} […] ${"d".repeat(30)}`);
    pressEscape();
  });

  it("adds from the selection, edits at a caret, cancels from the row and removes", async () => {
    const pane = bookmarkPane();
    pane.caretIn(2, 5, 12);
    openNote(pane.view.dom);
    expect(document.activeElement).toBe(field());
    expect(document.querySelector(".note-dialog p")?.textContent).toContain("backup");
    save("Quartz private");
    pane.showBookmarks();
    expect(pane.rows()[0]?.marked).toBe("hammers");
    expect(pane.control(".note-text").textContent).toBe("Quartz private");
    pane.caretIn(2, 6);
    openNote(pane.view.dom);
    expect(field().value).toBe("Quartz private");
    save("Louder");
    await painted();
    pane.control(".note-edit").click();
    expect(field().value).toBe("Louder");
    field().value = "Discard";
    pressEscape();
    expect(pane.control(".note-text").textContent).toBe("Louder");
    pane.control(".bookmark-remove").click();
    await painted();
    expect(pane.rows()).toEqual([]);
  });

  it("undoes note text before saving and starts fresh when editing the saved note", () => {
    const pane = bookmarkPane();
    pane.caretIn(2, 5, 12);
    openNote(pane.view.dom);
    const confirm = document.querySelector(".note-dialog .primary") as HTMLButtonElement;
    field().value = "Quiet";
    field().dispatchEvent(new Event("input"));
    pressKey({ key: "z", ctrlKey: true });
    expect(field().value).toBe("");
    expect(confirm.disabled).toBe(true);
    expect(annotationsIn(pane.view.state.doc)).toEqual([]);
    pressKey({ key: "y", ctrlKey: true });
    expect(confirm.disabled).toBe(false);
    confirm.click();
    pane.caretIn(2, 6);
    openNote(pane.view.dom);
    pressKey({ key: "z", ctrlKey: true });
    expect(field().value).toBe("Quiet");
    pressEscape();
    undo(pane.view.state, pane.view.dispatch);
    expect(annotationsIn(pane.view.state.doc)).toEqual([]);
  });

  it("never applies a pending note to another draft or opens one while held", () => {
    const pane = bookmarkPane();
    pane.caretIn(2, 5, 12);
    pane.showBookmarks();
    pane.control(".passage-note").click();
    pane.editor.open(SCRIPT);
    pane.caretIn(2, 5, 12);
    save("Wrong draft");
    expect(field().value).toBe("Wrong draft");
    pressEscape();
    pane.editor.setWritable(false);
    openNote(pane.view.dom);
    expect(field()).toBeNull();
    expect(pane.rows()).toEqual([]);
  });
});

describe("the bookmarks pane", () => {
  it("jumps to a bookmark as a scene row does, keeping a Go back stop", () => {
    const pane = bookmarkPane();
    pane.caretIn(4, 3);
    pane.bookmark();
    pane.caretIn(2, 7);
    const before = pane.view.state.selection.head;
    pane.showBookmarks();
    pane.control(".bookmark-jump").click();
    expect(pane.heard).toEqual(["script"]);
    expect(pane.view.state.selection.head).toBe(textStart(pane.view.state.doc, 4) + 3);
    pane.editor.goBack();
    expect(pane.view.state.selection.head).toBe(before);
  });

  it("removes a bookmark, which Undo brings back", async () => {
    const pane = bookmarkPane();
    pane.caretIn(2, 7);
    pane.bookmark();
    pane.showBookmarks();
    pane.control(".bookmark-remove").click();
    await painted();
    expect(pane.rows()).toEqual([]);
    undo(pane.view.state, pane.view.dispatch);
    await painted();
    expect(pane.rows().map(({ marked }) => marked)).toEqual(["hammers"]);
  });

  it("follows edits, listing a deleted bookmark as detached with its text", async () => {
    const pane = bookmarkPane();
    pane.caretIn(2, 7);
    pane.bookmark();
    pane.showBookmarks();
    const start = textStart(pane.view.state.doc, 2);
    pane.view.dispatch(pane.view.state.tr.delete(start + 5, start + 12));
    await painted();
    expect(pane.rows()).toEqual([
      { place: "Detached: its text was deleted", text: "hammers", marked: undefined, jumps: false },
    ]);
    pane.control(".bookmark-remove").focus();
    pane.control(".bookmark-remove").click();
    await painted();
    expect(pane.rows()).toEqual([]);
    expect(document.activeElement).toBe(pane.control(".show-bookmarks"));
  });

  it("moves focus to the next bookmark's control when one is removed by keyboard", async () => {
    const pane = bookmarkPane();
    pane.caretIn(2, 7);
    pane.bookmark();
    pane.caretIn(4, 3);
    pane.bookmark();
    pane.showBookmarks();
    const [first] = pane.sidebar.querySelectorAll<HTMLButtonElement>(".bookmark-remove");
    first?.focus();
    first?.click();
    await painted();
    expect(pane.rows().map(({ marked }) => marked)).toEqual(["should"]);
    expect(document.activeElement).toBe(pane.control(".bookmark-remove"));
  });

  it("lists the annotations of a draft opened without a kept place, not the last draft's", async () => {
    const pane = bookmarkPane();
    pane.caretIn(2, 7);
    pane.bookmark();
    pane.showBookmarks();
    pane.editor.open(SCRIPT, null, {
      list: [{ id: "other", kind: "note", text: "The other draft's note" }],
      anchors: [[], [], [], [[0, 4, "other"]], []],
    });
    await painted();
    expect(pane.rows().map(({ marked }) => marked)).toEqual(["MARA"]);
    expect(pane.control(".note-text").textContent).toBe("The other draft's note");
    pane.control(".bookmark-remove").click();
    await painted();
    expect(pane.rows()).toEqual([]);
  });

  it("leaves a hidden scene filter alone on Escape", () => {
    const pane = bookmarkPane();
    pane.caretIn(2, 7);
    pane.bookmark();
    const field = pane.sidebar.querySelector(".scenes-filter input") as HTMLInputElement;
    field.focus();
    field.value = "harbour";
    field.dispatchEvent(new InputEvent("input", { bubbles: true }));
    pane.showBookmarks();
    pane.control(".bookmark-jump").focus();
    pressEscape();
    expect(field.value).toBe("harbour");
  });
});
