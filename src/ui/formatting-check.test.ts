// @vitest-environment happy-dom

import { TextSelection } from "prosemirror-state";
import { EditorView } from "prosemirror-view";
import { afterEach, describe, expect, it, vi } from "vitest";
import { action, cue, dialogue, heading, paren } from "../core/fixtures/scripts.ts";
import { type Element, newTitlePage } from "../core/model.ts";
import { button } from "./dom.ts";
import { elementStart, stateOf, textStart } from "./editor-harness.ts";
import { fromDocument, schema } from "./editor-model.ts";
import { ExportMenu } from "./export-menu.ts";
import { pressKey } from "./fixtures/keys.ts";
import { listedProject } from "./fixtures/projects.ts";
import { formattingCheck } from "./formatting-check.ts";
import { Projection } from "./projection.ts";

const FINDINGS_ON_TWO_PAGES: readonly Element[] = [
  heading("|INT. LAMP ROOM - NIGHT"),
  action("The lamp turns."),
  action(""),
  heading("EXT. CLIFF - DAY", { pageBreakBefore: true }),
  cue("MARA"),
  action("Wind."),
];

const NO_FINDINGS: readonly Element[] = [
  heading("|INT. LAMP ROOM - NIGHT"),
  action("The lamp turns."),
  cue("MARA"),
  dialogue("Hi."),
];

let views: EditorView[] = [];

afterEach(() => {
  for (const view of views) view.destroy();
  views = [];
  document.body.replaceChildren();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

function checking(elements: readonly Element[], { zoom = 1, canNavigate = true } = {}) {
  const bar = document.createElement("div");
  const script = document.createElement("div");
  const mount = document.createElement("div");
  script.append(mount);
  document.body.append(script, bar);
  const initial = stateOf(elements);
  const projection = new Projection(initial.doc);
  const heard: string[] = [];
  const spoken: string[] = [];
  const { plugin, goTo } = formattingCheck({
    bar,
    script,
    projection,
    zoom: () => zoom,
    showScript: () => heard.push("script"),
    canNavigate: () => canNavigate,
    toast: (text) => heard.push(`toast: ${text}`),
    announce: (text) => spoken.push(text),
  });
  const view: EditorView = new EditorView(mount, {
    state: initial.reconfigure({ plugins: [...initial.plugins, plugin] }),
    dispatchTransaction(tr) {
      const { state: after, transactions } = view.state.applyTransaction(tr);
      for (const each of transactions) if (each.docChanged) projection.apply(each);
      view.updateState(after);
    },
  });
  views.push(view);
  const scrolled = vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  const counter = bar.querySelector("button.formatting-count") as HTMLButtonElement;
  const layer = script.querySelector(".formatting-marks") as HTMLElement;
  return {
    view,
    goTo,
    heard,
    spoken,
    scrolled,
    counter,
    layer,
    count: () => counter.textContent,
    marks: () =>
      [...layer.querySelectorAll<HTMLElement>(".finding-mark")].map((mark) => ({
        top: mark.style.top,
        explained: mark.getAttribute("aria-label"),
        ...(mark.classList.contains("right") ? { column: "right" } : {}),
      })),
    caretIn(index: number, offset = 0) {
      view.dispatch(
        view.state.tr.setSelection(
          TextSelection.create(view.state.doc, textStart(view.state.doc, index) + offset),
        ),
      );
    },
    elementAtCaret: () => view.state.selection.$head.index(0),
    pressF8: (init: KeyboardEventInit = {}) => pressKey({ key: "F8", ...init }, window),
  };
}

function pdfOptionsOn(
  view: EditorView,
  goToFinding: (index: number) => boolean = () => false,
): { warnings(): (string | null)[]; goFromFormatting(): void } {
  const trigger = button();
  document.body.append(trigger);
  const file = "First Draft.tir";
  const place = { project: listedProject("Salt Line", { files: [file] }), file };
  const titlePage = { ...newTitlePage(), title: "Salt Line", authors: "Mara Ellison" };
  new ExportMenu(trigger, {
    place: () => place,
    snapshot: () => ({ titlePage, elements: fromDocument(view.state.doc) }),
    exportDraft: () => {},
    goTo: (warned) => "finding" in warned && goToFinding(warned.finding),
    dismissDraftMenu: () => {},
    leavePreview: () => {},
    showExport: async () => {},
    toast: () => {},
    tell: async () => {},
  }).setPlace(place);
  const press = (within: ParentNode, label: string) =>
    [...within.querySelectorAll("button")].find((dom) => dom.textContent === label)?.click();
  const ask = () => {
    trigger.click();
    press(document, "Export PDF…");
    const dialog = document.querySelector(".export-dialog") as HTMLDialogElement;
    return { dialog, lines: [...dialog.querySelectorAll<HTMLElement>("#export-pdf-warnings > *")] };
  };
  return {
    warnings() {
      const { dialog, lines } = ask();
      press(dialog, "Cancel");
      return lines.map((line) => line.textContent);
    },
    goFromFormatting() {
      ask().lines.at(-1)?.click();
    },
  };
}

const EMPTY = "This empty element prints as a stray blank line.";
const CUE_ALONE = "This character cue has no dialogue under it.";

describe("the formatting check's marks", () => {
  it("marks each finding on its element's first row, in pixels from the first sheet's top", () => {
    const check = checking(FINDINGS_ON_TWO_PAGES);
    expect(check.count()).toBe("2");
    expect(check.counter.getAttribute("aria-label")).toBe("2 formatting findings · Next finding");
    expect(check.counter.hidden).toBe(false);
    expect(check.marks()).toEqual([
      { top: "160px", explained: EMPTY },
      { top: "1214px", explained: CUE_ALONE },
    ]);
  });

  it("marks a finding in dual dialogue's right column on that side", () => {
    const check = checking([
      heading("|INT. LAMP ROOM - NIGHT"),
      cue("MARA"),
      dialogue("Hi."),
      cue("TEO", { dual: true }),
      dialogue(""),
      action("Rain."),
    ]);
    expect(check.marks()).toEqual([
      { top: "128px", explained: CUE_ALONE, column: "right" },
      { top: "144px", explained: EMPTY, column: "right" },
    ]);
  });

  it("explains an empty parenthetical as holding nothing between its parentheses", () => {
    const check = checking([
      heading("|INT. LAMP ROOM - NIGHT"),
      cue("MARA"),
      paren("()"),
      dialogue("Hi."),
    ]);
    expect(check.marks()).toEqual([
      { top: "144px", explained: "This parenthetical holds nothing between its parentheses." },
    ]);
  });

  it("draws the marks beside the editable root, so the script and what is copied from it hold none", () => {
    const check = checking(FINDINGS_ON_TWO_PAGES);
    expect(check.layer.querySelectorAll(".finding-mark")).toHaveLength(2);
    expect(check.view.dom.contains(check.layer)).toBe(false);
  });

  it("keeps focus and the caret in the script when the count or a mark is pressed", () => {
    const check = checking(FINDINGS_ON_TWO_PAGES);
    const press = (target: EventTarget | null) => {
      const down = new MouseEvent("mousedown", { bubbles: true, cancelable: true });
      target?.dispatchEvent(down);
      return down.defaultPrevented;
    };
    expect(press(check.counter)).toBe(true);
    expect(press(check.layer.querySelector(".finding-mark"))).toBe(true);
  });

  it("shows a blank new draft no finding while it waits for its first heading", () => {
    const check = checking([heading("|")]);
    expect(check.count()).toBe("0");
    expect(check.marks()).toEqual([]);
  });

  it("hides the count while there is no finding, and shows it again with the first", () => {
    vi.useFakeTimers();
    const check = checking([heading("INT. LAMP ROOM - NIGHT"), action("The lamp turns.|")]);
    expect(check.counter.hidden).toBe(true);
    const end = check.view.state.doc.content.size;
    check.view.dispatch(
      check.view.state.tr.insert(end, schema.node("element", { type: "action" })),
    );
    vi.advanceTimersByTime(150);
    expect(check.count()).toBe("1");
    expect(check.counter.hidden).toBe(false);
  });

  it("marks neither the empty scene nor the empty element being written until the caret leaves it", () => {
    vi.useFakeTimers();
    const EMPTY_SCENE = "This scene has nothing under its heading.";
    const check = checking([
      heading("INT. LAMP ROOM - NIGHT"),
      action("The lamp turns."),
      heading("EXT. CLIFF - DAY|"),
    ]);
    expect(check.marks()).toEqual([]);
    check.caretIn(1);
    expect(check.marks()).toEqual([{ top: "176px", explained: EMPTY_SCENE }]);
    const end = elementStart(check.view.state.doc, 2);
    const { tr } = check.view.state;
    tr.insert(end, schema.node("element", { type: "action" }));
    check.view.dispatch(tr.setSelection(TextSelection.create(tr.doc, end + 1)));
    vi.advanceTimersByTime(150);
    expect(check.marks()).toEqual([{ top: "208px", explained: EMPTY_SCENE }]);
    check.caretIn(1);
    expect(check.marks()).toEqual([
      { top: "160px", explained: EMPTY },
      { top: "208px", explained: EMPTY_SCENE },
    ]);
  });

  it("checks the draft again only once typing pauses", () => {
    vi.useFakeTimers();
    const check = checking(FINDINGS_ON_TWO_PAGES);
    check.caretIn(1, 15);
    check.view.dispatch(check.view.state.tr.insertText("x", textStart(check.view.state.doc, 2)));
    vi.advanceTimersByTime(149);
    expect(check.marks()).toHaveLength(2);
    vi.advanceTimersByTime(1);
    expect(check.marks()).toEqual([{ top: "1214px", explained: CUE_ALONE }]);
  });
});

describe("the PDF options", () => {
  it("count the blank and the empty scene hidden at the caret, wherever the caret goes", () => {
    vi.useFakeTimers();
    const check = checking([
      heading("INT. LAMP ROOM - NIGHT"),
      action("The lamp turns."),
      cue("MARA"),
      heading("EXT. CLIFF - DAY|"),
    ]);
    const end = elementStart(check.view.state.doc, 4);
    const { tr } = check.view.state;
    tr.insert(end, schema.node("element", { type: "action" }));
    check.view.dispatch(tr.setSelection(TextSelection.create(tr.doc, end + 1)));
    vi.advanceTimersByTime(150);
    const pdfWarnings = pdfOptionsOn(check.view).warnings;
    const everyFinding = [
      "The script has 3 formatting findings, including any hidden where you are writing.",
    ];
    expect(check.count()).toBe("1");
    expect(pdfWarnings()).toEqual(everyFinding);
    check.caretIn(1);
    expect(check.count()).toBe("3");
    expect(pdfWarnings()).toEqual(everyFinding);
    check.caretIn(4);
    expect(check.count()).toBe("2");
    expect(pdfWarnings()).toEqual(everyFinding);
  });

  it("say nothing of a clean script", () => {
    expect(pdfOptionsOn(checking(NO_FINDINGS).view).warnings()).toEqual([]);
  });

  it("go to the script's first finding, speaking it even where the caret hides it", () => {
    const check = checking([
      heading("INT. LAMP ROOM - NIGHT|"),
      heading("EXT. CLIFF - DAY"),
      action("Wind."),
      cue("MARA"),
    ]);
    const options = pdfOptionsOn(check.view, check.goTo);
    expect(check.count()).toBe("1");
    options.goFromFormatting();
    expect(document.querySelector<HTMLDialogElement>(".export-dialog")?.open).toBe(false);
    expect(check.view.state.selection.head).toBe(textStart(check.view.state.doc, 0));
    expect(check.view.hasFocus()).toBe(true);
    expect(check.heard).toEqual(["script"]);
    expect(check.spoken).toEqual(["Formatting finding: This scene has nothing under its heading."]);
    expect(check.count()).toBe("1");
  });

  it("go to a finding that typing made just before, and speak every finding there", () => {
    const check = checking([...NO_FINDINGS, heading("EXT. CLIFF - DAY|")]);
    const start = textStart(check.view.state.doc, 4);
    check.view.dispatch(check.view.state.tr.delete(start, start + 4));
    expect(check.goTo(4)).toBe(true);
    expect(check.elementAtCaret()).toBe(4);
    expect(check.spoken).toEqual([
      "Formatting finding: Start a scene heading with INT., EXT., INT./EXT., EXT./INT., I/E. or EST., then a space. This scene has nothing under its heading.",
    ]);
  });

  it("go nowhere for an element with no finding", () => {
    const check = checking(FINDINGS_ON_TWO_PAGES);
    expect(check.goTo(1)).toBe(false);
    expect(check.view.state.selection.head).toBe(1);
    expect(check.heard).toEqual([]);
    expect(check.spoken).toEqual([]);
  });
});

describe("F8", () => {
  it("puts the caret on the next finding after it, with focus in the script, and scrolls there, round to the first", () => {
    const check = checking(FINDINGS_ON_TWO_PAGES, { zoom: 2 });
    expect(check.pressF8().defaultPrevented).toBe(true);
    expect(check.view.state.selection.head).toBe(textStart(check.view.state.doc, 2));
    expect(check.scrolled).toHaveBeenLastCalledWith(0, 2 * 4 * 16);
    check.pressF8();
    expect(check.elementAtCaret()).toBe(4);
    expect(check.scrolled).toHaveBeenLastCalledWith(0, 2 * (1086 + 2 * 16));
    check.pressF8();
    expect(check.elementAtCaret()).toBe(2);
    expect(check.heard).toEqual(["script", "script", "script"]);
  });

  it("goes to a finding that typing made just before it, without waiting for the marks", () => {
    const check = checking(NO_FINDINGS);
    const dialogueAt = textStart(check.view.state.doc, 3);
    check.view.dispatch(check.view.state.tr.delete(dialogueAt, dialogueAt + 3));
    check.pressF8();
    expect(check.elementAtCaret()).toBe(2);
    expect(check.heard).toEqual(["script"]);
  });

  it("speaks the explanation of the finding it lands on, once a press, and again when round at it", () => {
    const check = checking(FINDINGS_ON_TWO_PAGES);
    check.pressF8();
    expect(check.spoken).toEqual([`Formatting finding: ${EMPTY}`]);
    check.pressF8();
    check.pressF8();
    expect(check.spoken).toEqual([
      `Formatting finding: ${EMPTY}`,
      `Formatting finding: ${CUE_ALONE}`,
      `Formatting finding: ${EMPTY}`,
    ]);
  });

  it("speaks every explanation of an element with two findings", () => {
    const check = checking([
      heading("|INT. LAMP ROOM - NIGHT"),
      action("The lamp turns."),
      heading("CLIFF"),
      heading("EXT. SHORE - DAY"),
      action("Wind."),
    ]);
    check.pressF8();
    expect(check.spoken).toEqual([
      "Formatting finding: Start a scene heading with INT., EXT., INT./EXT., EXT./INT., I/E. or EST., then a space. This scene has nothing under its heading.",
    ]);
  });

  it("speaks why it stopped in an empty scene, whose mark hides once the caret is there", () => {
    const check = checking([
      heading("|INT. LAMP ROOM - NIGHT"),
      action("The lamp turns."),
      heading("EXT. CLIFF - DAY"),
      heading("EXT. SHORE - DAY"),
      action("Wind."),
    ]);
    check.pressF8();
    expect(check.elementAtCaret()).toBe(2);
    expect(check.marks()).toEqual([]);
    expect(check.spoken).toEqual(["Formatting finding: This scene has nothing under its heading."]);
  });

  it("speaks the finding the count goes to when pressed", () => {
    const check = checking(FINDINGS_ON_TWO_PAGES);
    check.counter.click();
    expect(check.elementAtCaret()).toBe(2);
    expect(check.spoken).toEqual([`Formatting finding: ${EMPTY}`]);
  });

  it("leaves the key alone while the script can't be navigated", () => {
    const check = checking(FINDINGS_ON_TWO_PAGES, { canNavigate: false });
    expect(check.pressF8().defaultPrevented).toBe(false);
    expect(check.view.state.selection.head).toBe(1);
    expect(check.heard).toEqual([]);
    expect(check.spoken).toEqual([]);
  });

  it.each([
    ["Ctrl", { ctrlKey: true }],
    ["Alt", { altKey: true }],
    ["Super", { metaKey: true }],
    ["Shift", { shiftKey: true }],
    ["composing", { isComposing: true }],
  ])("leaves F8 with %s alone", (_, init) => {
    const check = checking(FINDINGS_ON_TWO_PAGES);
    expect(check.pressF8(init).defaultPrevented).toBe(false);
    expect(check.view.state.selection.head).toBe(1);
    expect(check.heard).toEqual([]);
  });

  it("leaves an F8 already taken alone", () => {
    const check = checking(FINDINGS_ON_TWO_PAGES);
    window.addEventListener("keydown", (event) => event.preventDefault(), {
      once: true,
      capture: true,
    });
    check.pressF8();
    expect(check.view.state.selection.head).toBe(1);
    expect(check.heard).toEqual([]);
  });

  it("names F8 in the counter's tooltip and to assistive technology", () => {
    const check = checking(NO_FINDINGS);
    expect(check.counter.title).toBe("Formatting findings · F8 next");
    expect(check.counter.getAttribute("aria-keyshortcuts")).toBe("F8");
  });

  it("says so when there is no finding", () => {
    const check = checking(NO_FINDINGS);
    expect(check.pressF8().defaultPrevented).toBe(true);
    expect(check.heard).toEqual(["toast: No formatting findings"]);
    expect(check.spoken).toEqual([]);
  });
});
