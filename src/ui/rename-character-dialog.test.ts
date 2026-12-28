// @vitest-environment happy-dom

import { redo, undo } from "prosemirror-history";
import { describe, expect, it, vi } from "vitest";
import { action, cue, dialogue, heading, paren } from "../core/fixtures/scripts.ts";
import type { Element } from "../core/model.ts";
import { textStart } from "./editor-harness.ts";
import { fromDocument, toNode } from "./editor-model.ts";
import { focusDialogsAsWebKitDoes } from "./fixtures/dialogs.ts";
import { pressEscape, pressKey } from "./fixtures/keys.ts";
import { inMountedEditors, laidOutEditor } from "./fixtures/mounted-editor.ts";
import { painted } from "./fixtures/waits.ts";
import { CHARACTER_CUES_ONLY, NOT_NOW, SCRIPT_CHANGED } from "./rename-character-dialog.ts";
import { sceneSidebar } from "./sidebar.ts";

inMountedEditors();
focusDialogsAsWebKitDoes();

const SIGNAL: readonly Element[] = [
  action("signal"),
  heading("INT. SIGNAL HOUSE - DUSK"),
  action("A signal flashes."),
  cue("SIGNAL (V.O.)"),
  paren("(on signal)"),
  dialogue("That was the signal."),
  cue("SIGNALMAN"),
  dialogue("Signal received."),
  cue("Signal", { dual: true }),
  dialogue("Received."),
  heading("EXT. TRACKS - NIGHT"),
  cue("signal"),
  dialogue("Signal again."),
];

const RENAMED_TEXTS = SIGNAL.map(({ text }, i) =>
  i === 3 ? "Lamp (V.O.)" : i === 8 || i === 11 ? "Lamp" : text,
);

function reviewing(elements: readonly Element[] = SIGNAL) {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
    },
  );
  const sidebar = document.createElement("nav");
  document.body.append(sidebar);
  const toasts: string[] = [];
  const m = laidOutEditor(elements, {
    plugins: ({ projection, jump, inView }) => [
      sceneSidebar(
        sidebar,
        projection,
        jump,
        () => {},
        (text) => toasts.push(text),
        inView,
      ).plugin,
    ],
  });
  const control = (selector: string) => sidebar.querySelector(selector) as HTMLButtonElement;
  const dialog = () => document.querySelector<HTMLDialogElement>(".rename-character-dialog[open]");
  const inDialog = <T extends HTMLElement>(selector: string) =>
    dialog()?.querySelector<T>(selector) as T;
  const choose = (name: string) =>
    [...sidebar.querySelectorAll<HTMLButtonElement>(".speaker")]
      .find((row) => row.firstChild?.textContent === name)
      ?.click();
  control(".show-dialogue").click();
  choose("SIGNAL");
  const rename = control(".rename-character");
  return {
    ...m,
    sidebar,
    toasts,
    control,
    choose,
    rename,
    dialog,
    field: () => inDialog<HTMLInputElement>("input"),
    confirm: () => inDialog<HTMLButtonElement>(".primary"),
    problem: () => inDialog<HTMLElement>(".name-problem").textContent,
    facts: () =>
      [...inDialog<HTMLElement>("dl").children].map((part) => part.textContent).join(" | "),
    typeName(text: string) {
      const field = inDialog<HTMLInputElement>("input");
      field.value = text;
      field.dispatchEvent(new Event("input"));
    },
    texts: () => fromDocument(m.view.state.doc).map(({ text }) => text),
    speaker: () => control(".back-to-speakers span")?.textContent,
    striped: () => sidebar.querySelector(".speech[aria-current] .speech-text")?.textContent,
    speakers: () =>
      [...sidebar.querySelectorAll(".speaker")].map((row) => row.firstChild?.textContent),
  };
}

describe("Rename character… in a speaker's review (brief, Dialogue review)", () => {
  it("offers Rename character… only in a speaker's review, then shows what it changes", () => {
    const pane = reviewing();
    expect(pane.rename.hidden).toBe(false);
    expect(pane.rename.textContent).toBe("Rename character…");
    pane.control(".back-to-speakers").click();
    expect(pane.rename.hidden).toBe(true);
    pane.choose("SIGNAL");
    pane.rename.click();
    expect(pane.dialog()?.querySelector("h2")?.textContent).toBe("Rename character");
    const field = pane.field();
    expect(document.activeElement).toBe(field);
    expect([field.value, field.selectionStart, field.selectionEnd]).toEqual(["SIGNAL", 0, 6]);
    expect(pane.facts()).toBe("From | SIGNAL | To | — | Changes | 3 cues");
    expect(pane.problem()).toBe("");
    expect(field.getAttribute("aria-invalid")).toBe("false");
    expect(pane.confirm().disabled).toBe(true);
    const described = pane.dialog()?.getAttribute("aria-describedby") ?? "";
    expect(document.getElementById(described)?.textContent).toBe(CHARACTER_CUES_ONLY);
    pane.typeName(" Lamp ");
    expect(pane.facts()).toBe("From | SIGNAL | To | LAMP | Changes | 3 cues");
    expect(pane.confirm().disabled).toBe(false);
  });

  it("rechecks the name on undo and redo without renaming the speaker", () => {
    const pane = reviewing();
    pane.rename.click();
    pane.typeName("Lamp");
    pane.typeName("Lamp (V.O.)");
    pressKey({ key: "z", ctrlKey: true });
    expect(pane.problem()).toBe("");
    expect(pane.confirm().disabled).toBe(false);
    expect(pane.facts()).toBe("From | SIGNAL | To | LAMP | Changes | 3 cues");
    pressKey({ key: "y", ctrlKey: true });
    expect(pane.problem()).toContain("Leave out parentheses");
    expect(pane.confirm().disabled).toBe(true);
    expect(pane.texts()).toEqual(SIGNAL.map(({ text }) => text));
    pressEscape();
  });

  it("renames only the speaker's cues in one undo step, keeping the review on the renamed speaker", async () => {
    const pane = reviewing();
    [...pane.sidebar.querySelectorAll<HTMLButtonElement>(".speech")][1]?.click();
    expect(pane.striped()).toBe("SIGNAL\nReceived.");
    pane.rename.focus();
    pane.rename.click();
    pane.typeName("Lamp");
    pane.confirm().click();
    expect(pane.dialog()).toBeNull();
    expect(pane.texts()).toEqual(RENAMED_TEXTS);
    expect(pane.toasts).toEqual(["Renamed SIGNAL to LAMP in 3 cues."]);
    expect(document.activeElement).toBe(pane.rename);
    await painted();
    expect([pane.speaker(), pane.striped()]).toEqual(["LAMP", "LAMP\nReceived."]);

    undo(pane.view.state, pane.view.dispatch);
    await painted();
    expect(pane.texts()).toEqual(SIGNAL.map(({ text }) => text));
    expect([pane.speaker(), pane.striped()]).toEqual(["SIGNAL", "SIGNAL\nReceived."]);
    expect(undo(pane.view.state)).toBe(false);

    redo(pane.view.state, pane.view.dispatch);
    await painted();
    expect(pane.texts()).toEqual(RENAMED_TEXTS);
    expect([pane.speaker(), pane.striped()]).toEqual(["LAMP", "LAMP\nReceived."]);
    pane.control(".back-to-speakers").click();
    expect(pane.speakers()).toEqual(["LAMP", "SIGNALMAN"]);
    pane.choose("SIGNALMAN");
    expect(pane.control(".speech-dual").textContent).toBe("dual with LAMP");
  });

  it("follows the speaker back through two renames by Undo and forward again by Redo", async () => {
    const pane = reviewing();
    [...pane.sidebar.querySelectorAll<HTMLButtonElement>(".speech")][1]?.click();
    for (const name of ["Lamp", "Beacon"]) {
      pane.rename.click();
      pane.typeName(name);
      pane.confirm().click();
      await painted();
    }
    const shown = () => [pane.speaker(), pane.striped()];
    expect(shown()).toEqual(["BEACON", "BEACON\nReceived."]);
    for (const expected of ["LAMP", "SIGNAL"]) {
      undo(pane.view.state, pane.view.dispatch);
      await painted();
      expect(shown()).toEqual([expected, `${expected}\nReceived.`]);
    }
    for (const expected of ["LAMP", "BEACON"]) {
      redo(pane.view.state, pane.view.dispatch);
      await painted();
      expect(shown()).toEqual([expected, `${expected}\nReceived.`]);
    }
  });

  it("leaves the renamed speaker in view when ordinary edits remove their cues", async () => {
    const pane = reviewing();
    pane.rename.click();
    pane.typeName("Lamp");
    pane.confirm().click();
    const end = pane.view.state.doc.content.size;
    pane.view.dispatch(
      pane.view.state.tr.insert(end, [toNode(cue("SIGNAL")), toNode(dialogue("Again."))]),
    );
    const { tr } = pane.view.state;
    for (const index of [11, 8, 3]) {
      const start = textStart(tr.doc, index);
      tr.insertText("Bell", start, start + 4);
    }
    pane.view.dispatch(tr);
    await painted();
    expect(pane.speaker()).toBe("LAMP");
    expect(pane.sidebar.textContent).toContain("No speeches for this speaker");
  });

  it("stays on a new speaker given the old name when Undo or Redo removes their only cue", async () => {
    const pane = reviewing();
    pane.rename.click();
    pane.typeName("Lamp");
    pane.confirm().click();
    const end = pane.view.state.doc.content.size;
    pane.view.dispatch(
      pane.view.state.tr.insert(end, [toNode(cue("SIGNAL")), toNode(dialogue("Again."))]),
    );
    await painted();
    pane.control(".back-to-speakers").click();
    pane.choose("SIGNAL");
    expect(pane.striped()).toBe("SIGNAL\nAgain.");
    undo(pane.view.state, pane.view.dispatch);
    await painted();
    expect(pane.speaker()).toBe("SIGNAL");
    expect(pane.sidebar.textContent).toContain("No speeches for this speaker");
    redo(pane.view.state, pane.view.dispatch);
    await painted();
    expect([pane.speaker(), pane.striped()]).toEqual(["SIGNAL", "SIGNAL\nAgain."]);
    pane.view.dispatch(pane.view.state.tr.delete(end, pane.view.state.doc.content.size));
    await painted();
    undo(pane.view.state, pane.view.dispatch);
    await painted();
    expect([pane.speaker(), pane.striped()]).toEqual(["SIGNAL", "SIGNAL\nAgain."]);
    redo(pane.view.state, pane.view.dispatch);
    await painted();
    expect(pane.speaker()).toBe("SIGNAL");
    expect(pane.sidebar.textContent).toContain("No speeches for this speaker");
  });

  it.each([
    ["an empty name", "  ", "Type the character’s new name."],
    [
      "an extension",
      "Lamp (V.O.)",
      "Leave out parentheses: each cue keeps its own extension, such as (V.O.).",
    ],
    [
      "another speaker's name",
      "signalman",
      "SIGNALMAN already speaks in this draft. Renaming can’t merge two characters.",
    ],
    [
      "the same name typed differently",
      "signal",
      "That’s already SIGNAL’s name. Cues print in capitals.",
    ],
  ])("refuses %s, saying why", (_, typed, reason) => {
    const pane = reviewing();
    pane.rename.click();
    pane.typeName(typed);
    expect(pane.problem()).toBe(reason);
    expect(pane.field().getAttribute("aria-invalid")).toBe("true");
    expect(pane.facts()).toBe("From | SIGNAL | To | — | Changes | 3 cues");
    expect(pane.confirm().disabled).toBe(true);
    pane.dialog()?.querySelector("form")?.requestSubmit();
    expect(pane.dialog()).not.toBeNull();
    expect(pane.texts()).toEqual(SIGNAL.map(({ text }) => text));
  });

  it("closes by Escape or Cancel without changing anything, giving focus back", () => {
    const pane = reviewing();
    const before = pane.view.state.doc;
    for (const close of [
      () => pressEscape(),
      () => pane.dialog()?.querySelector<HTMLButtonElement>(".quiet")?.click(),
    ]) {
      pane.rename.focus();
      pane.rename.click();
      pane.typeName("Lamp");
      close();
      expect(pane.dialog()).toBeNull();
      expect(document.activeElement).toBe(pane.rename);
    }
    expect(pane.view.state.doc).toBe(before);
    expect(undo(pane.view.state)).toBe(false);
    expect(pane.toasts).toEqual([]);
  });

  it("asks again with the real count after the script changes under it", () => {
    const pane = reviewing();
    pane.rename.click();
    pane.typeName("Lamp");
    const end = pane.view.state.doc.content.size;
    pane.view.dispatch(
      pane.view.state.tr.insert(end, [toNode(cue("SIGNAL")), toNode(dialogue("Late."))]),
    );
    pane.confirm().click();
    expect(pane.problem()).toBe(SCRIPT_CHANGED);
    expect(pane.facts()).toBe("From | SIGNAL | To | LAMP | Changes | 4 cues");
    expect(pane.texts().at(-2)).toBe("SIGNAL");
    pane.confirm().click();
    expect(pane.dialog()).toBeNull();
    expect(pane.texts().at(-2)).toBe("Lamp");
    expect(pane.toasts).toEqual(["Renamed SIGNAL to LAMP in 4 cues."]);
  });

  it("closes without renaming when another script opens, and hides for a speaker it lacks", async () => {
    const pane = reviewing();
    pane.rename.click();
    pane.typeName("Lamp");
    const other = [heading("EXT. SEA"), cue("JONAH"), dialogue("Alone.")];
    pane.editor.open(other);
    expect(pane.dialog()).toBeNull();
    expect(fromDocument(pane.view.state.doc)).toEqual(other);
    expect(undo(pane.view.state)).toBe(false);
    await painted();
    expect(pane.rename.hidden).toBe(true);
    pane.rename.click();
    expect(pane.dialog()).toBeNull();
  });

  it("renames nothing while the script is held, and opens nothing while reading", () => {
    const pane = reviewing();
    pane.rename.click();
    pane.typeName("Lamp");
    pane.editor.setWritable(false);
    pane.confirm().click();
    expect(pane.problem()).toBe(NOT_NOW);
    expect(pane.texts()).toEqual(SIGNAL.map(({ text }) => text));
    pane.editor.setWritable(true);
    pane.confirm().click();
    expect(pane.texts()).toEqual(RENAMED_TEXTS);
    undo(pane.view.state, pane.view.dispatch);

    pane.editor.startReading(() => {});
    pane.rename.click();
    expect(pane.dialog()).toBeNull();
    expect(pane.texts()).toEqual(SIGNAL.map(({ text }) => text));
  });
});
