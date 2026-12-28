// @vitest-environment happy-dom

import { toggleMark } from "prosemirror-commands";
import { redo, undo } from "prosemirror-history";
import { TextSelection } from "prosemirror-state";
import { EditorView } from "prosemirror-view";
import { afterEach, describe, expect, it, vi } from "vitest";
import { action, cue, dialogue, heading, paren } from "../core/fixtures/scripts.ts";
import { type Element, newTitlePage } from "../core/model.ts";
import { popupOf } from "./autocomplete.ts";
import { button } from "./dom.ts";
import { belowTheLastElement, elementStart, stateOf, textStart } from "./editor-harness.ts";
import { fromDocument, schema } from "./editor-model.ts";
import { ExportMenu } from "./export-menu.ts";
import { findNext, replaceAll, replaceMatch, setFindQuery } from "./find.ts";
import { pressKey } from "./fixtures/keys.ts";
import { listedProject } from "./fixtures/projects.ts";
import { appStyles } from "./fixtures/stylesheets.ts";
import { formattingCheck } from "./formatting-check.ts";
import { forgetLanding } from "./landing.ts";
import { moveScene } from "./move-scene.ts";
import { Projection } from "./projection.ts";
import { newStep } from "./undo.ts";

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
  document.body.classList.remove("focus");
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
    projection,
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
    press: (key: string) => pressKey({ key }, view.dom),
    typeIn: (text: string) => view.dispatch(newStep(view.state.tr.insertText(text))),
    explained: () =>
      [...layer.querySelectorAll(".finding-mark")].map((mark) => mark.getAttribute("aria-label")),
    explainedAtCaret: () =>
      layer.querySelector(".finding-mark.at-caret")?.getAttribute("aria-label"),
    texts: () => fromDocument(view.state.doc).map(({ type, text }) => `${type}: ${text}`),
    suggested: () => popupOf(view.state)?.options.map(({ text }) => text),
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

const ROWE_HAS_SPOKEN: readonly Element[] = [
  heading("INT. LAMP ROOM - NIGHT"),
  action("The lamp turns."),
  cue("ROWE"),
  dialogue("Hello.|"),
];

const NEAR_MARAS = "“MARA” appears in one cue. Did you mean “MARAS”?";

const MARAS_TWICE: readonly Element[] = [
  heading("INT. LAMP ROOM - NIGHT"),
  cue("MARAS"),
  dialogue("Go."),
  cue("MARAS"),
  dialogue("Now."),
];

const PREFIX =
  "Start a scene heading with INT., EXT., INT./EXT., EXT./INT., I/E. or EST., then a space.";

const PREFIX_AND_EMPTY_SCENE =
  "Start a scene heading with INT., EXT., INT./EXT., EXT./INT., I/E. or EST., then a space. This scene has nothing under its heading.";

function startingACue(elements: readonly Element[], typed: string) {
  vi.useFakeTimers();
  const check = checking(elements);
  check.press("Enter");
  check.press("Tab");
  check.typeIn(typed);
  vi.advanceTimersByTime(150);
  return check;
}

describe("the marks in Focus mode", () => {
  const styles = appStyles("script.css");

  function inFocusMode(elements: readonly Element[]) {
    vi.useFakeTimers();
    const check = checking(elements);
    document.body.classList.add("focus");
    return {
      ...check,
      shown: () =>
        [...check.layer.querySelectorAll(".finding-mark")]
          .filter((mark) => styles.shown(mark) === "shown")
          .map((mark) => mark.getAttribute("aria-label")),
      checkAfterTyping: () => vi.advanceTimersByTime(150),
    };
  }

  const SPEECH_ALONE = "This element has no character cue above it.";
  const FLAGGED_BESIDE_EACH_OTHER = [
    heading("|INT. LAMP ROOM - NIGHT"),
    action("The lamp turns."),
    dialogue("Who's there?"),
    action("Wind."),
    action(""),
    dialogue("Nobody."),
  ];

  it("hide until F8 lands on one, which shows alone until the caret leaves its element", () => {
    const check = inFocusMode(FINDINGS_ON_TWO_PAGES);
    expect(check.explained()).toEqual([EMPTY, CUE_ALONE]);
    expect(check.shown()).toEqual([]);
    check.pressF8();
    expect(check.shown()).toEqual([EMPTY]);
    check.pressF8();
    expect(check.shown()).toEqual([CUE_ALONE]);
    expect(check.explainedAtCaret()).toBe(CUE_ALONE);
    check.caretIn(4, 3);
    expect(check.shown()).toEqual([CUE_ALONE]);
    check.caretIn(5);
    expect(check.shown()).toEqual([]);
    check.caretIn(4);
    expect(check.shown()).toEqual([]);
  });

  it("show the one that the count and the PDF options land on too", () => {
    const check = inFocusMode(FINDINGS_ON_TWO_PAGES);
    check.counter.click();
    expect(check.shown()).toEqual([EMPTY]);
    check.goTo(4);
    expect(check.shown()).toEqual([CUE_ALONE]);
  });

  it("keep the landed one shown while typing there leaves its finding, and through an edit above", () => {
    const check = inFocusMode(FLAGGED_BESIDE_EACH_OTHER);
    check.pressF8();
    check.typeIn("Well. ");
    expect(check.shown()).toEqual([SPEECH_ALONE]);
    check.checkAfterTyping();
    expect(check.shown()).toEqual([SPEECH_ALONE]);
    check.view.dispatch(check.view.state.tr.insert(0, schema.nodes.element.create()));
    check.checkAfterTyping();
    expect(check.elementAtCaret()).toBe(3);
    expect(check.shown()).toEqual([SPEECH_ALONE]);
  });

  it("hide the landed one at once when Enter takes the caret out of it", () => {
    const check = inFocusMode(FLAGGED_BESIDE_EACH_OTHER);
    check.pressF8();
    check.caretIn(2, 12);
    check.press("Enter");
    expect(check.elementAtCaret()).toBe(3);
    expect(check.shown()).toEqual([]);
    check.checkAfterTyping();
    expect(check.shown()).toEqual([]);
  });

  it("keep the landed one shown when a double click below the last element brings the caret back into it", () => {
    const check = inFocusMode(FINDINGS_ON_TWO_PAGES.slice(0, 5));
    check.pressF8();
    check.pressF8();
    const { state, dispatch } = check.view;
    dispatch(state.tr.setSelection(belowTheLastElement(state.doc)));
    expect(check.elementAtCaret()).toBe(4);
    expect(check.shown()).toEqual([CUE_ALONE]);
  });

  it("don't pass from a landed element that is deleted to the flagged one after it", () => {
    const check = inFocusMode(FLAGGED_BESIDE_EACH_OTHER);
    check.caretIn(3);
    check.pressF8();
    expect(check.shown()).toEqual([EMPTY]);
    const { doc, tr } = check.view.state;
    const blank = elementStart(doc, 4);
    const without = tr.delete(blank, blank + 2);
    check.view.dispatch(without.setSelection(TextSelection.create(without.doc, blank + 1)));
    check.checkAfterTyping();
    expect(check.texts().at(-1)).toBe("dialogue: Nobody.");
    expect(check.elementAtCaret()).toBe(4);
    expect(check.explainedAtCaret()).toBe(SPEECH_ALONE);
    expect(check.shown()).toEqual([]);
  });

  it("stay hidden for a finding that typing makes", () => {
    const check = inFocusMode(NO_FINDINGS);
    check.caretIn(3, 3);
    check.press("Enter");
    check.view.dispatch(
      newStep(
        check.view.state.tr.setNodeAttribute(
          elementStart(check.view.state.doc, 4),
          "type",
          "dialogue",
        ),
      ),
    );
    check.caretIn(0);
    check.checkAfterTyping();
    expect(check.explained()).toEqual([EMPTY]);
    expect(check.shown()).toEqual([]);
  });

  it("show an empty scene's finding where F8 lands on it, until the writer edits, and never outside Focus mode", () => {
    const NOTHING_UNDER = "This scene has nothing under its heading.";
    const check = inFocusMode([
      heading("|INT. LAMP ROOM - NIGHT"),
      action("The lamp turns."),
      heading("EXT. CLIFF - DAY"),
      heading("EXT. SHORE - DAY"),
      action("Wind."),
    ]);
    check.pressF8();
    expect(check.elementAtCaret()).toBe(2);
    expect(check.shown()).toEqual([NOTHING_UNDER]);
    expect(check.explainedAtCaret()).toBe(NOTHING_UNDER);
    expect(check.counter.hidden).toBe(true);
    document.body.classList.remove("focus");
    expect(check.shown()).toEqual([]);
    document.body.classList.add("focus");
    check.caretIn(0);
    expect(check.shown()).toEqual([]);
    expect(check.count()).toBe("1");
    document.body.classList.remove("focus");
    expect(check.shown()).toEqual([NOTHING_UNDER]);
    document.body.classList.add("focus");
    check.pressF8();
    expect(check.shown()).toEqual([NOTHING_UNDER]);
    check.typeIn("NEW ");
    check.checkAfterTyping();
    expect(check.elementAtCaret()).toBe(2);
    expect(check.shown()).toEqual([]);
  });

  it("show both findings of a heading where F8 lands on it, and outside Focus mode only its prefix's while the caret is there", () => {
    const check = inFocusMode([
      heading("|INT. LAMP ROOM - NIGHT"),
      action("The lamp turns."),
      heading("KITCHEN - DAY"),
      heading("EXT. SHORE - DAY"),
      action("Wind."),
    ]);
    const explaining = () =>
      [...check.layer.querySelectorAll(".finding-mark.at-caret .finding-tip")]
        .filter((tip) => styles.shown(tip.parentElement as HTMLElement) === "shown")
        .map((tip) => tip.textContent);
    check.pressF8();
    expect(check.elementAtCaret()).toBe(2);
    expect(check.shown()).toEqual([PREFIX_AND_EMPTY_SCENE]);
    expect(explaining()).toEqual([PREFIX_AND_EMPTY_SCENE.replace(". This", ".\nThis")]);
    expect(check.count()).toBe("1");
    document.body.classList.remove("focus");
    expect(check.shown()).toEqual([PREFIX]);
    expect(explaining()).toEqual([PREFIX]);
    document.body.classList.add("focus");
    check.caretIn(2, 3);
    expect(check.shown()).toEqual([PREFIX_AND_EMPTY_SCENE]);
    check.caretIn(0);
    expect(check.shown()).toEqual([]);
    document.body.classList.remove("focus");
    expect(check.shown()).toEqual([PREFIX_AND_EMPTY_SCENE]);
    expect(explaining()).toEqual([]);
  });

  it("hide the landed one again on entering Focus mode with the caret still there", () => {
    const check = inFocusMode(FINDINGS_ON_TWO_PAGES);
    check.pressF8();
    forgetLanding(check.view);
    expect(check.elementAtCaret()).toBe(2);
    expect(check.shown()).toEqual([]);
    document.body.classList.remove("focus");
    expect(check.shown()).toEqual([EMPTY, CUE_ALONE]);
  });
});

describe("a cue or scene heading still being entered", () => {
  it("has no mark, count or explanation for its missing dialogue while the name is suggested and chosen", () => {
    const check = startingACue(ROWE_HAS_SPOKEN, "ro");
    expect(check.texts().at(-1)).toBe("character: ro");
    expect(check.suggested()).toEqual(["ROWE"]);
    expect(check.explained()).toEqual([]);
    expect(check.counter.hidden).toBe(true);
    check.press("Escape");
    vi.advanceTimersByTime(150);
    expect(check.suggested()).toBeUndefined();
    expect(check.explained()).toEqual([]);
    check.typeIn("w");
    check.press("Enter");
    vi.advanceTimersByTime(150);
    expect(check.texts().at(-1)).toBe("character: ROWE");
    expect(check.explained()).toEqual([]);
    expect(check.count()).toBe("0");
  });

  it("has none while the next speaker is suggested in the empty cue, nor in the Dialogue that accepting starts", () => {
    vi.useFakeTimers();
    const check = checking(ROWE_HAS_SPOKEN);
    const pressThenPause = (key: string) => {
      check.press(key);
      vi.advanceTimersByTime(150);
    };
    pressThenPause("Enter");
    pressThenPause("Tab");
    expect(check.suggested()).toEqual(["ROWE"]);
    expect(check.explained()).toEqual([]);
    pressThenPause("Enter");
    expect(check.texts().slice(-2)).toEqual(["character: ROWE", "dialogue: "]);
    expect(check.explained()).toEqual([]);
    expect(check.count()).toBe("0");
    check.caretIn(0);
    expect(check.explained()).toEqual([CUE_ALONE, EMPTY]);
  });

  it("stays unmarked through the cue's parenthetical and empty Dialogue, and the speech clears it", () => {
    const check = startingACue(ROWE_HAS_SPOKEN, "ROWE");
    const unmarkedAfter = (step: () => void) => {
      step();
      vi.advanceTimersByTime(150);
      return check.explained();
    };
    expect(unmarkedAfter(() => check.press("Enter"))).toEqual([]);
    expect(unmarkedAfter(() => check.press("Tab"))).toEqual([]);
    expect(unmarkedAfter(() => check.typeIn("beat"))).toEqual([]);
    expect(unmarkedAfter(() => check.press("Enter"))).toEqual([]);
    expect(check.texts().slice(4)).toEqual([
      "character: ROWE",
      "parenthetical: (beat)",
      "dialogue: ",
    ]);
    expect(unmarkedAfter(() => check.typeIn("Yes."))).toEqual([]);
    check.caretIn(1);
    expect(check.explained()).toEqual([]);
  });

  it("marks the unfinished speech once the caret leaves it, and still when the caret only comes back", () => {
    const check = startingACue(ROWE_HAS_SPOKEN, "ROWE");
    check.press("Enter");
    vi.advanceTimersByTime(150);
    expect(check.explained()).toEqual([]);
    check.caretIn(1);
    expect(check.explained()).toEqual([CUE_ALONE, EMPTY]);
    expect(check.count()).toBe("2");
    check.caretIn(5);
    expect(check.explained()).toEqual([CUE_ALONE, EMPTY]);
    check.caretIn(4);
    expect(check.explained()).toEqual([CUE_ALONE, EMPTY]);
    expect(check.explainedAtCaret()).toBe(CUE_ALONE);
  });

  it("adds no stray blank, mark or count for Enter pressed again in the empty Dialogue", () => {
    const check = startingACue(ROWE_HAS_SPOKEN, "ROWE");
    check.press("Enter");
    check.press("Enter");
    vi.advanceTimersByTime(150);
    expect(check.texts().slice(4)).toEqual(["character: ROWE", "dialogue: "]);
    expect(check.explained()).toEqual([]);
    expect(check.count()).toBe("0");
  });

  it("marks a cue abandoned by making its empty Dialogue Action", () => {
    const check = startingACue(ROWE_HAS_SPOKEN, "ROWE");
    check.press("Enter");
    check.press("Ctrl-2");
    vi.advanceTimersByTime(150);
    expect(check.texts().slice(4)).toEqual(["character: ROWE", "action: "]);
    expect(check.explained()).toEqual([CUE_ALONE]);
  });

  it("treats Undo and Redo in the speech as editing it, and marks it once the caret leaves", () => {
    const check = startingACue(ROWE_HAS_SPOKEN, "ROWE");
    check.press("Enter");
    check.typeIn("Yes.");
    check.caretIn(1);
    vi.advanceTimersByTime(150);
    expect(check.explained()).toEqual([]);
    undo(check.view.state, check.view.dispatch);
    vi.advanceTimersByTime(150);
    expect(check.texts().slice(4)).toEqual(["character: ROWE", "dialogue: "]);
    expect(check.elementAtCaret()).toBe(5);
    expect(check.explained()).toEqual([]);
    redo(check.view.state, check.view.dispatch);
    vi.advanceTimersByTime(150);
    expect(check.explained()).toEqual([]);
    undo(check.view.state, check.view.dispatch);
    check.caretIn(1);
    vi.advanceTimersByTime(150);
    expect(check.explained()).toEqual([CUE_ALONE, EMPTY]);
  });

  it("holds back a near-duplicate name only while the name is typed, and the missing dialogue until the speech is left", () => {
    const check = startingACue(
      [
        heading("INT. LAMP ROOM - NIGHT"),
        cue("MARAS"),
        dialogue("Go."),
        cue("MARAS"),
        dialogue("Now.|"),
      ],
      "MARA",
    );
    expect(check.suggested()).toEqual(["MARAS"]);
    expect(check.explained()).toEqual([]);
    check.press("Escape");
    check.press("Enter");
    vi.advanceTimersByTime(150);
    expect(check.explained()).toEqual([NEAR_MARAS]);
    check.caretIn(0);
    expect(check.explained()).toEqual([`${CUE_ALONE} ${NEAR_MARAS}`, EMPTY]);
  });

  it("keeps a finished cue's near-duplicate name marked while its dialogue is edited", () => {
    vi.useFakeTimers();
    const check = checking([...MARAS_TWICE, cue("MARA"), dialogue("Hi.|")]);
    expect(check.explained()).toEqual([NEAR_MARAS]);
    check.typeIn(" Again.");
    vi.advanceTimersByTime(150);
    expect(check.explained()).toEqual([NEAR_MARAS]);
  });

  it("keeps an unrelated finding marked and counted", () => {
    const check = startingACue(
      [heading("INT. LAMP ROOM - NIGHT"), action(""), ...ROWE_HAS_SPOKEN.slice(1)],
      "ro",
    );
    expect(check.explained()).toEqual([EMPTY]);
    expect(check.count()).toBe("1");
  });

  it("holds back an unfinished scene prefix while the heading is composed, then marks it", () => {
    vi.useFakeTimers();
    const check = checking([
      heading("INT. LAMP ROOM - NIGHT"),
      action("The lamp turns."),
      heading("|"),
    ]);
    check.typeIn("IN");
    vi.advanceTimersByTime(150);
    expect(check.suggested()?.[0]).toBe("INT.");
    expect(check.explained()).toEqual([]);
    check.caretIn(1);
    expect(check.explained()).toEqual([PREFIX_AND_EMPTY_SCENE]);
  });

  it("marks a finding the caret merely visits, without an edit there", () => {
    const check = checking([
      heading("|INT. LAMP ROOM - NIGHT"),
      action("The lamp turns."),
      cue("ROWE"),
      heading("CLIFF"),
      action("Wind."),
    ]);
    check.caretIn(2, 4);
    expect(check.explained()).toEqual([CUE_ALONE, PREFIX]);
    check.caretIn(3, 5);
    expect(check.explainedAtCaret()).toBe(PREFIX);
  });

  it("explains the cue being entered when F8 is pressed, and then marks it", () => {
    const check = startingACue(ROWE_HAS_SPOKEN, "ro");
    expect(check.pressF8().defaultPrevented).toBe(true);
    expect(check.elementAtCaret()).toBe(4);
    expect(check.spoken).toEqual([`Formatting finding: ${CUE_ALONE}`]);
    expect(check.explained()).toEqual([CUE_ALONE]);
    expect(check.explainedAtCaret()).toBe(CUE_ALONE);
    expect(check.count()).toBe("1");
    check.typeIn("x");
    vi.advanceTimersByTime(150);
    expect(check.explained()).toEqual([]);
  });

  it("keeps holding back a cue being entered while an earlier element changes", () => {
    const check = startingACue(ROWE_HAS_SPOKEN, "ro");
    check.view.dispatch(
      check.view.state.tr.insertText("Again. ", textStart(check.view.state.doc, 1)),
    );
    vi.advanceTimersByTime(150);
    expect(check.texts()[1]).toBe("action: Again. The lamp turns.");
    expect(check.elementAtCaret()).toBe(4);
    expect(check.explained()).toEqual([]);
  });

  it("doesn't pass the hold-back to the next speech's cue when Delete removes an empty cue", () => {
    const check = startingACue(
      [...MARAS_TWICE.slice(0, 4), dialogue("Now.|"), cue("MARA"), action("Wind.")],
      "",
    );
    expect(check.explained()).toEqual([`${CUE_ALONE} ${NEAR_MARAS}`]);
    check.press("Delete");
    vi.advanceTimersByTime(150);
    expect(check.texts().slice(4)).toEqual(["dialogue: Now.", "character: MARA", "action: Wind."]);
    expect(check.elementAtCaret()).toBe(5);
    expect(check.explained()).toEqual([`${CUE_ALONE} ${NEAR_MARAS}`]);
  });

  it("holds nothing back for a scene moved, a Find replacement or a format at the caret", () => {
    vi.useFakeTimers();
    const check = checking([
      heading("INT. LAMP ROOM - NIGHT"),
      action("The lamp turns."),
      heading("CLIFF|"),
      cue("ROWE"),
      action("Wind."),
    ]);
    expect(check.explained()).toEqual([PREFIX, CUE_ALONE]);
    moveScene(check.projection, 1, 0)(check.view.state, check.view.dispatch);
    vi.advanceTimersByTime(150);
    expect(check.texts()[0]).toBe("sceneHeading: CLIFF");
    expect(check.elementAtCaret()).toBe(0);
    expect(check.explained()).toEqual([PREFIX, CUE_ALONE]);
    check.caretIn(1, 4);
    const query = { text: "ROWE", matchCase: false, wholeWord: false };
    setFindQuery(query)(check.view.state, check.view.dispatch);
    findNext(check.view.state, check.view.dispatch);
    replaceMatch("ROWAN")(check.view.state, check.view.dispatch);
    vi.advanceTimersByTime(150);
    expect(check.texts()[1]).toBe("character: ROWAN");
    expect(check.elementAtCaret()).toBe(1);
    expect(check.explained()).toEqual([PREFIX, CUE_ALONE]);
    setFindQuery({ ...query, text: "ROWAN" })(check.view.state, check.view.dispatch);
    replaceAll("ROWE")(check.view.state, check.view.dispatch);
    vi.advanceTimersByTime(150);
    expect(check.texts()[1]).toBe("character: ROWE");
    expect(check.elementAtCaret()).toBe(1);
    expect(check.explained()).toEqual([PREFIX, CUE_ALONE]);
    const cueAt = textStart(check.view.state.doc, 1);
    check.view.dispatch(
      check.view.state.tr.setSelection(
        TextSelection.create(check.view.state.doc, cueAt, cueAt + 4),
      ),
    );
    toggleMark(schema.marks.bold)(check.view.state, check.view.dispatch);
    check.caretIn(1, 4);
    vi.advanceTimersByTime(150);
    expect(check.explained()).toEqual([PREFIX, CUE_ALONE]);
  });

  it("counts the held-back finding in the PDF options", () => {
    const check = startingACue(ROWE_HAS_SPOKEN, "ro");
    expect(pdfOptionsOn(check.view).warnings()).toEqual([
      "The script has 1 formatting finding, including any hidden where you are writing.",
    ]);
  });
});
