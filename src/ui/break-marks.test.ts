// @vitest-environment happy-dom

import { redo, undo } from "prosemirror-history";
import { AllSelection, TextSelection } from "prosemirror-state";
import { describe, expect, it } from "vitest";
import { readFdx } from "../core/fdx/read.ts";
import { action, cue, dialogue, heading } from "../core/fixtures/scripts.ts";
import { readFountain } from "../core/fountain/read.ts";
import type { Element } from "../core/model.ts";
import { textStart } from "./editor-harness.ts";
import { fromDocument, toNode } from "./editor-model.ts";
import { pressKey } from "./fixtures/keys.ts";
import { inMountedEditors, type LaidOutEditor, laidOutEditor } from "./fixtures/mounted-editor.ts";
import { formattingCheck } from "./formatting-check.ts";
import { PITCH_PX } from "./projection.ts";

inMountedEditors();

const EXPLAINED = "Forced page break. Ctrl+Enter at the start of this page removes it.";

const A_PAGE_OF_RAIN = "Rain.\n".repeat(60);

const layerOf = (m: LaidOutEditor) => m.script.querySelector(".break-marks") as HTMLElement;

const marksOf = (m: LaidOutEditor) => [...layerOf(m).children] as HTMLElement[];

const pagesMarked = (m: LaidOutEditor) =>
  marksOf(m).map((mark) => Number.parseFloat(mark.style.top) / PITCH_PX + 1);

const explainedAtTheCaret = (m: LaidOutEditor) =>
  marksOf(m).map((mark) => mark.classList.contains("at-caret"));

function caretInto(m: LaidOutEditor, index: number, offset = 0): void {
  const pos = textStart(m.view.state.doc, index) + offset;
  m.view.dispatch(m.view.state.tr.setSelection(TextSelection.create(m.view.state.doc, pos)));
}

const pressCtrlEnter = (m: LaidOutEditor) => pressKey({ key: "Enter", ctrlKey: true }, m.view.dom);

const finalDraft = (content: string) =>
  readFdx(
    `<FinalDraft DocumentType="Script" Version="6"><Content>${content}</Content></FinalDraft>`,
  ).script.elements;

describe("a forced break's mark", () => {
  it.each<[string, readonly Element[], number]>([
    [
      "a break imported from Final Draft",
      finalDraft(
        '<Paragraph Type="Action"><Text>Rain.</Text></Paragraph><Paragraph Type="Scene Heading" StartsNewPage="Yes"><Text>INT. LAMP ROOM - NIGHT</Text></Paragraph>',
      ),
      2,
    ],
    [
      "Fountain's ===",
      readFountain(`${A_PAGE_OF_RAIN}\n===\n\nINT. LAMP ROOM - NIGHT\n\nWind.`).script.elements,
      3,
    ],
    [
      "a break inside a speech",
      [cue("MAYA"), dialogue("Left."), dialogue("Right.", { pageBreakBefore: true })],
      2,
    ],
    [
      "a break before a dual pair",
      [
        action("One."),
        cue("MAYA", { pageBreakBefore: true }),
        dialogue("Left."),
        cue("TOMÁS", { dual: true }),
        dialogue("Right."),
      ],
      2,
    ],
  ])("is one, on the page that %s starts", (_name, elements, page) => {
    expect(pagesMarked(laidOutEditor(elements))).toEqual([page]);
  });

  it("is none for a natural page turn or a break on the first element, which page 1 starts anyway", () => {
    const m = laidOutEditor([action("One.", { pageBreakBefore: true }), action(A_PAGE_OF_RAIN)]);
    expect(m.projection.map.pageCount).toBe(2);
    expect(marksOf(m)).toEqual([]);
  });

  it("comes and goes with the break as Ctrl+Enter, Undo and Redo add and remove it, explained at the caret", () => {
    const m = laidOutEditor([action("One."), heading("INT. LAMP ROOM - NIGHT")]);
    caretInto(m, 1, 4);
    pressCtrlEnter(m);
    expect(pagesMarked(m)).toEqual([2]);
    expect(explainedAtTheCaret(m)).toEqual([true]);
    undo(m.view.state, m.view.dispatch);
    expect(pagesMarked(m)).toEqual([]);
    redo(m.view.state, m.view.dispatch);
    expect(pagesMarked(m)).toEqual([2]);
    expect(explainedAtTheCaret(m)).toEqual([true]);
    pressCtrlEnter(m);
    expect(pagesMarked(m)).toEqual([]);
  });

  it("is drawn outside the editable root, after it, from the editor alone", () => {
    const m = laidOutEditor([action("One."), action("Two.", { pageBreakBefore: true })]);
    const layer = layerOf(m);
    expect([...m.script.children].indexOf(layer)).toBeGreaterThan(
      [...m.script.children].indexOf(m.view.dom),
    );
    expect(m.view.dom.contains(layer)).toBe(false);
    expect(m.script.querySelector(".sheets .break-mark")).toBeNull();
  });

  it("shows for a break on an element a full page turns to anyway, in page order among the others", () => {
    const lines = Array.from({ length: 40 }, (_, i) => action(`Line ${i + 1}.`));
    const m = laidOutEditor([
      ...lines,
      heading("INT. LAMP ROOM - NIGHT", { pageBreakBefore: true }),
    ]);
    const turnedTo = lines.findIndex((_, i) => m.projection.map.firstSpot(i)?.page === 2);
    expect(m.projection.map.firstSpot(turnedTo)?.row).toBe(0);
    expect(pagesMarked(m)).toEqual([3]);
    const placed = m.paragraphs();
    caretInto(m, turnedTo);
    pressCtrlEnter(m);
    expect(m.paragraphs()).toEqual(placed);
    expect(pagesMarked(m)).toEqual([2, 3]);
  });

  it("names the key that removes the break, as an image no Tab reaches, its visible explanation hidden from assistive technology", () => {
    const [mark] = marksOf(
      laidOutEditor([action("One."), action("Two.", { pageBreakBefore: true })]),
    );
    expect(mark?.getAttribute("role")).toBe("img");
    expect(mark?.getAttribute("aria-label")).toBe(EXPLAINED);
    expect(mark?.hasAttribute("tabindex")).toBe(false);
    expect(mark?.hasAttribute("aria-keyshortcuts")).toBe(false);
    const tip = mark?.querySelector(".break-tip");
    expect(tip?.textContent).toBe(EXPLAINED);
    expect(tip?.getAttribute("aria-hidden")).toBe("true");
  });
});

describe("a forced break's explanation at the caret", () => {
  const twoBreaks = () =>
    laidOutEditor([
      action("One."),
      heading("INT. LAMP ROOM - NIGHT", { pageBreakBefore: true }),
      action("Two."),
      action("Three.", { pageBreakBefore: true }),
    ]);

  it("shows with a collapsed caret anywhere in the element that starts the page", () => {
    const m = twoBreaks();
    caretInto(m, 1, 6);
    expect(explainedAtTheCaret(m)).toEqual([true, false]);
    caretInto(m, 3);
    expect(explainedAtTheCaret(m)).toEqual([false, true]);
  });

  it("hides with the caret elsewhere or a selection in that element", () => {
    const m = twoBreaks();
    caretInto(m, 1);
    caretInto(m, 2, 2);
    expect(explainedAtTheCaret(m)).toEqual([false, false]);
    const start = textStart(m.view.state.doc, 1);
    m.view.dispatch(
      m.view.state.tr.setSelection(TextSelection.create(m.view.state.doc, start, start + 3)),
    );
    expect(explainedAtTheCaret(m)).toEqual([false, false]);
  });

  it("follows the element that starts the page when an edit before it renumbers the elements", () => {
    const m = twoBreaks();
    caretInto(m, 3, 2);
    m.view.dispatch(m.view.state.tr.insert(0, toNode(action("Zero."))));
    expect(m.view.state.selection.$head.index(0)).toBe(4);
    expect(explainedAtTheCaret(m)).toEqual([false, true]);
    caretInto(m, 3);
    expect(explainedAtTheCaret(m)).toEqual([false, false]);
  });
});

describe("redrawing the marks", () => {
  const observed = (layer: HTMLElement) => {
    const observer = new MutationObserver(() => {});
    observer.observe(layer, { subtree: true, childList: true, attributes: true });
    return observer;
  };

  it("touches nothing while the pages forced breaks start stay the same", () => {
    const m = laidOutEditor([
      action("One."),
      heading("INT. LAMP ROOM - NIGHT", { pageBreakBefore: true }),
      action("Two."),
    ]);
    caretInto(m, 2, 4);
    const observer = observed(layerOf(m));
    m.view.dispatch(m.view.state.tr.insertText(" More."));
    caretInto(m, 0, 1);
    expect(observer.takeRecords()).toEqual([]);
  });

  it("changes one mark at each end when an edit adds a page before many forced pages, keeping the rest as a fresh editor draws them", () => {
    const forcedPages = (first: number) => Array.from({ length: 30 }, (_, i) => first + i);
    const scenes = forcedPages(1).map((scene) =>
      heading(`INT. ROOM ${scene} - NIGHT`, { pageBreakBefore: true }),
    );
    const m = laidOutEditor([action("One."), ...scenes]);
    expect(pagesMarked(m)).toEqual(forcedPages(2));
    const stillForced = marksOf(m).slice(1);
    caretInto(m, 0, 4);
    const observer = observed(layerOf(m));
    m.view.dispatch(m.view.state.tr.insertText(A_PAGE_OF_RAIN));
    const records = observer.takeRecords();
    expect(pagesMarked(m)).toEqual(forcedPages(3));
    expect(records.flatMap(({ removedNodes }) => [...removedNodes])).toHaveLength(1);
    expect(records.flatMap(({ addedNodes }) => [...addedNodes])).toEqual([marksOf(m).at(-1)]);
    expect(records.filter(({ type }) => type === "attributes")).toEqual([]);
    expect(
      marksOf(m)
        .slice(0, -1)
        .every((mark, i) => mark === stillForced[i]),
    ).toBe(true);
    const fresh = laidOutEditor(fromDocument(m.view.state.doc));
    expect(layerOf(m).innerHTML).toBe(layerOf(fresh).innerHTML);
  });

  it("keeps one layer for the script opened, drawn as a fresh editor draws it and explained at the restored caret, and leaves none once the view is gone", () => {
    const m = laidOutEditor([
      action("One."),
      heading("INT. LAMP ROOM - NIGHT", { pageBreakBefore: true }),
    ]);
    caretInto(m, 1, 2);
    expect(explainedAtTheCaret(m)).toEqual([true]);
    const opened = [
      action(A_PAGE_OF_RAIN),
      heading("EXT. CLIFF - DAY", { pageBreakBefore: true }),
      action("Wind."),
      action("Gulls.", { pageBreakBefore: true }),
    ];
    m.editor.open(opened, { caret: { element: 3, offset: 2 } });
    expect(m.script.querySelectorAll(".break-marks")).toHaveLength(1);
    expect(pagesMarked(m)).toEqual([3, 4]);
    expect(explainedAtTheCaret(m)).toEqual([false, true]);
    const fresh = laidOutEditor(opened);
    caretInto(fresh, 3, 2);
    expect(layerOf(m).innerHTML).toBe(layerOf(fresh).innerHTML);
    m.view.destroy();
    expect(m.script.querySelector(".break-marks")).toBeNull();
  });
});

describe("a forced break's mark, being no part of the script", () => {
  function transfer() {
    const data = new Map<string, string>();
    return {
      data,
      clearData: () => data.clear(),
      getData: (type: string) => data.get(type) ?? "",
      setData: (type: string, value: string) => data.set(type, value),
    };
  }

  it("is never copied: Fountain marks the break alone with ===, not a natural page turn", () => {
    const m = laidOutEditor([
      action(A_PAGE_OF_RAIN),
      heading("INT. LAMP ROOM - NIGHT", { pageBreakBefore: true }),
    ]);
    expect(m.projection.map.pageCount).toBe(3);
    expect(pagesMarked(m)).toEqual([3]);
    m.view.dispatch(m.view.state.tr.setSelection(new AllSelection(m.view.state.doc)));
    const copied = transfer();
    const copy = Object.assign(new Event("copy", { bubbles: true, cancelable: true }), {
      clipboardData: copied,
    });
    m.view.dom.dispatchEvent(copy);
    const text = copied.data.get("text/plain") ?? "";
    expect(text.match(/===/g)).toEqual(["==="]);
    expect(text).not.toContain("Forced page break");
  });

  it("is no formatting finding: the count stays hidden and F8 finds nothing", () => {
    const bar = document.createElement("div");
    document.body.append(bar);
    const heard: string[] = [];
    const m = laidOutEditor(
      [
        heading("INT. LAMP ROOM - NIGHT"),
        action("The lamp turns."),
        heading("EXT. CLIFF - DAY", { pageBreakBefore: true }),
        action("Wind."),
      ],
      {
        plugins: ({ projection, zoom, script }) => [
          formattingCheck({
            bar,
            script,
            projection,
            zoom,
            showScript: () => {},
            canNavigate: () => true,
            toast: (text) => heard.push(text),
            announce: (text) => heard.push(text),
          }).plugin,
        ],
      },
    );
    expect(pagesMarked(m)).toEqual([2]);
    expect(bar.querySelector<HTMLElement>(".formatting-count")?.hidden).toBe(true);
    caretInto(m, 0);
    m.view.focus();
    pressKey({ key: "F8" }, window);
    expect(heard).toEqual(["No formatting findings"]);
    expect(m.view.state.selection.$head.index(0)).toBe(0);
  });
});
