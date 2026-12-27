// @vitest-environment happy-dom

import { redo, undo } from "prosemirror-history";
import type { Node } from "prosemirror-model";
import { AllSelection, type Plugin, type Selection, TextSelection } from "prosemirror-state";
import { afterEach, describe, expect, it, test, vi } from "vitest";
import {
  action,
  cue,
  dialogue,
  featureScript,
  heading,
  textPiece,
} from "../core/fixtures/scripts.ts";
import { PAGE } from "../core/format.ts";
import type { Element, ElementType } from "../core/model.ts";
import type { View } from "../core/places.ts";
import type { Scene, Spot } from "../core/script-map.ts";
import { popupOf } from "./autocomplete.ts";
import { paste } from "./clipping-edits.ts";
import { setElementType } from "./commands.ts";
import { type Editor, mountEditor } from "./editor.ts";
import {
  belowTheLastElement,
  betweenElementsBefore,
  elementStart,
  show,
  textStart,
} from "./editor-harness.ts";
import { fromDocument, schema, toNode } from "./editor-model.ts";
import { findBar } from "./find-bar.ts";
import { pressKey, TAB } from "./fixtures/keys.ts";
import {
  type Box,
  caretAt,
  FLOOR,
  IN_SIGHT,
  inMountedEditors,
  type LaidOutEditor,
  laidOutEditor,
  type MountedOptions,
} from "./fixtures/mounted-editor.ts";
import { painted } from "./fixtures/waits.ts";
import { STATUS_BAR_HEIGHT, WINDOW } from "./fixtures/window.ts";
import { pagePosition } from "./page-position.ts";
import type { PageTurn } from "./paging.ts";
import { PITCH_PX, PX_PER_INCH, ROW_PX, SHEET_PX, spotTop } from "./projection.ts";
import { sceneSidebar } from "./sidebar.ts";
import { openSpellingMenu, spellingMenu } from "./spelling.ts";
import { elementPicker, formatToolbar } from "./toolbar.ts";
import type { Covered } from "./viewport.ts";

let mounted: Editor | undefined;

afterEach(() => {
  mounted?.view.destroy();
  mounted = undefined;
  document.body.replaceChildren();
});

function typeAsWebKitGtkAims(editor: Editor, text: string, aimedAt: () => number): void {
  const { view } = editor;
  for (const data of text) {
    const { node, offset } = view.domAtPos(aimedAt());
    const event = Object.assign(new Event("beforeinput", { bubbles: true, cancelable: true }), {
      inputType: "insertText",
      data,
      isComposing: false,
      getTargetRanges: () => [
        { startContainer: node, startOffset: offset, endContainer: node, endOffset: offset },
      ],
    });
    view.dom.dispatchEvent(event);
    if (!event.defaultPrevented) throw new Error(`WebKit would have typed ${data} itself`);
  }
}

const atTheCaret = (editor: Editor) => () => editor.view.state.selection.head;

test("a word typed where a double-click leaves the caret between two elements continues the element above", () => {
  mounted = mountEditor(document.body, [action("The bell rings."), cue("MARA")]);
  const { view } = mounted;
  view.dispatch(view.state.tr.setSelection(betweenElementsBefore(view.state.doc, 1)));
  typeAsWebKitGtkAims(mounted, "Gust", atTheCaret(mounted));
  expect(show(view.state)).toEqual([action("The bell rings.Gust|"), cue("MARA")]);
});

test("a word typed where a double-click leaves the caret below the last element continues it", () => {
  mounted = mountEditor(document.body, [action("The bell rings."), cue("MARA")]);
  const { view } = mounted;
  view.dispatch(view.state.tr.setSelection(belowTheLastElement(view.state.doc)));
  typeAsWebKitGtkAims(mounted, "Gust", atTheCaret(mounted));
  expect(show(view.state)).toEqual([action("The bell rings."), cue("MARAGust|")]);
});

test("Shift+Delete at a caret, which WebKitGTK sends as typed U+007F, is cancelled and leaves the script and its undo steps alone", () => {
  mounted = mountEditor(document.body, [action("The bell rings.")]);
  const { view } = mounted;
  const before = view.state;
  typeAsWebKitGtkAims(mounted, "\u007f", atTheCaret(mounted));
  expect(view.state).toBe(before);
});

test("the script tells assistive technology that F6 and Shift+F6 leave it for the bars", () => {
  mounted = mountEditor(document.body, [action("The bell rings.")]);
  expect(mounted.view.dom.getAttribute("aria-keyshortcuts")).toBe("F6 Shift+F6");
});

describe("a hold during a dead-key or Compose sequence in the script (findings, Holds and interrupted composition)", () => {
  afterEach(() => vi.useRealTimers());

  function composingInTheScript(): Editor {
    mounted = mountEditor(document.body, [action("She waits by the lamp.")]);
    mounted.view.focus();
    mounted.view.dom.dispatchEvent(new CompositionEvent("compositionstart"));
    return mounted;
  }

  it("leaves the script editable until the sequence ends, refusing edits meanwhile, then takes it", () => {
    const editor = composingInTheScript();
    const { view } = editor;
    editor.setWritable(false);
    expect(view.dom.getAttribute("contenteditable")).toBe("true");
    expect(document.activeElement).toBe(view.dom);
    expect(document.querySelector(".script")?.hasAttribute("tabindex")).toBe(false);
    const { doc } = view.state;
    view.dispatch(view.state.tr.insertText("x"));
    expect(view.state.doc).toBe(doc);
    view.dom.dispatchEvent(new CompositionEvent("compositionend", { data: "--" }));
    expect(view.dom.getAttribute("contenteditable")).toBe("false");
  });

  it("takes the script anyway when the sequence never reports its end", () => {
    vi.useFakeTimers();
    const editor = composingInTheScript();
    const { view } = editor;
    editor.setWritable(false);
    vi.advanceTimersByTime(250);
    expect(view.dom.getAttribute("contenteditable")).toBe("false");
  });

  it("leaves the script writable when the hold ends before the sequence does", () => {
    const editor = composingInTheScript();
    const { view } = editor;
    editor.setWritable(false);
    editor.setWritable(true);
    view.dom.dispatchEvent(new CompositionEvent("compositionend", { data: "--" }));
    expect(view.dom.getAttribute("contenteditable")).toBe("true");
    view.dispatch(view.state.tr.insertText("x"));
    expect(view.state.doc.textContent).toBe("xShe waits by the lamp.");
  });
});

inMountedEditors();

const SPEECH = [
  heading("INT. LAMP ROOM - NIGHT"),
  action("The lamp is out."),
  cue("MARA"),
  dialogue("Light it."),
  action("She waits."),
  heading("EXT. DOCK - NIGHT"),
  action("Rain."),
  cue("TEO"),
  dialogue("Late again."),
];

const TOP_LINE: View = { line: { element: 0, offset: 0 }, below: 56, pan: 0 };

function caretInto(m: LaidOutEditor, index: number, offset = 0): void {
  const pos = textStart(m.view.state.doc, index) + offset;
  m.view.dispatch(m.view.state.tr.setSelection(TextSelection.create(m.view.state.doc, pos)));
}

function shown(m: LaidOutEditor) {
  return {
    paragraphs: m.paragraphs(),
    sheets: m.script.querySelector(".sheets")?.innerHTML,
    frame: m.frame.getAttribute("style"),
    rootHeight: m.view.dom.style.minHeight,
  };
}

function freshlyShown(m: LaidOutEditor) {
  return shown(laidOutEditor(fromDocument(m.view.state.doc), { zoom: m.zoom() }));
}

describe("Up at the start of a new page", () => {
  const page = "Rain.\n".repeat(54);

  it("extends the spelling selection only with Shift, otherwise changing the suggestion", () => {
    const { view } = laidOutEditor([action(`${page}raim\nAgain.`)]);
    const from = page.length + 1;
    view.posAtCoords = () => ({ pos: from - 2, inside: 0, affinity: 0 });
    openSpellingMenu(from, from + 4, ["rain"])(view.state, view.dispatch);
    pressKey({ key: "ArrowUp" }, view.dom);
    expect(spellingMenu(view.state)?.chosen).toBe(1);
    pressKey({ key: "ArrowUp", shiftKey: true }, view.dom);
    expect(view.state.selection.anchor).toBe(from);
    expect(view.state.selection.head).toBe(from - 2);
    expect(spellingMenu(view.state)).toBeNull();
  });

  it("moves the autocomplete choice across a page gap without moving the caret", () => {
    const text = `${page}PIER - `;
    const m = laidOutEditor([heading(text)]);
    caretInto(m, 0, text.length);
    m.view.dispatch(m.view.state.tr.insertText("M"));
    const { selection } = m.view.state;
    m.view.posAtCoords = () => ({ pos: page.length - 1, inside: 0, affinity: 0 });
    pressKey({ key: "ArrowUp" }, m.view.dom);
    expect(m.view.state.selection.eq(selection)).toBe(true);
    expect(popupOf(m.view.state)?.chosen).toBe(1);
  });
});

describe("the mounted script", () => {
  it("sits in a frame, its sheets before the editable root so that the root's text paints over them", () => {
    const m = laidOutEditor([action("Rain.")]);
    expect(m.frame.className).toBe("script-frame");
    expect(m.frame.parentElement).toBe(document.body);
    expect(m.frame.firstElementChild).toBe(m.script);
    expect(m.script.className).toBe("script");
    expect([...m.script.children].slice(0, 2)).toEqual([
      m.script.querySelector(".sheets"),
      m.view.dom,
    ]);
    expect(m.script.getAttribute("style")).toBe(
      "--paper-width: 8.5in; --paper-height: 1056px; --row-height: 16px; --font-size: 12pt; --dual-divider: 4.5in;",
    );
  });

  it("refuses touch listeners on the editable root, for which WebKitGTK would walk the whole script after each keystroke", () => {
    let listening = Object.getPrototypeOf(document.createElement("div"));
    while (!Object.hasOwn(listening, "addEventListener"))
      listening = Object.getPrototypeOf(listening);
    const listened = vi.spyOn(listening as EventTarget, "addEventListener");
    const m = laidOutEditor([action("Rain.")]);
    const onRoot = listened.mock.contexts
      .map((target, call) => [target, listened.mock.calls[call]?.[0]])
      .filter(([target]) => target === m.view.dom)
      .map(([, type]) => type);
    expect(onRoot).toContain("keydown");
    expect(onRoot).not.toContain("touchstart");
    expect(onRoot).not.toContain("touchmove");
  });

  it("is as tall as the pages it shows, and so is its frame", () => {
    const m = laidOutEditor(featureScript(12), { zoom: 1.5 });
    const { heightPx } = m.projection;
    expect(m.view.dom.style.minHeight).toBe(`${heightPx}px`);
    expect(m.frame.style.height).toBe(`${heightPx * 1.5}px`);
  });
});

describe("after a change, the script shows as a freshly mounted one shows the same script", () => {
  it("adding pages redraws the sheets and resizes the frame and the root", () => {
    const m = laidOutEditor(SPEECH, { zoom: 1.5 });
    const sheets = m.script.querySelectorAll(".sheet").length;
    caretInto(m, 1);
    m.view.dispatch(m.view.state.tr.insertText("Wait.\n".repeat(80)));
    expect(m.script.querySelectorAll(".sheet").length).toBeGreaterThan(sheets);
    expect(shown(m)).toEqual(freshlyShown(m));
  });

  it("turning a cue into action restyles the speech after it, before the caret is measured", () => {
    const m = laidOutEditor(SPEECH);
    caretInto(m, 2);
    m.view.focus();
    const speech = () => m.view.dom.children[3]?.getAttribute("style");
    const measured: (string | null | undefined)[] = [];
    m.view.coordsAtPos = () => {
      measured.push(speech());
      return IN_SIGHT;
    };
    setElementType("action")(m.view.state, m.view.dispatch);
    expect(shown(m)).toEqual(freshlyShown(m));
    expect(measured.length).toBeGreaterThan(0);
    expect(new Set(measured)).toEqual(new Set([speech()]));
  });

  it("restyles a paragraph ProseMirror keeps for an equal element elsewhere", () => {
    const m = laidOutEditor([action("Rain."), action("Rain.")]);
    m.view.dispatch(m.view.state.tr.insert(0, toNode(action("Rain."))));
    expect(shown(m)).toEqual(freshlyShown(m));
  });

  it("restyles such a paragraph before the caret is measured", () => {
    const m = laidOutEditor([action("Rain."), action("Rain.")]);
    m.view.focus();
    const first = () => m.view.dom.firstElementChild?.getAttribute("style");
    const measured: (string | null | undefined)[] = [];
    m.view.coordsAtPos = () => {
      measured.push(first());
      return IN_SIGHT;
    };
    m.view.dispatch(m.view.state.tr.delete(0, elementStart(m.view.state.doc, 1)).scrollIntoView());
    expect(shown(m)).toEqual(freshlyShown(m));
    expect(measured.length).toBeGreaterThan(0);
    expect(new Set(measured)).toEqual(new Set([first()]));
  });
});

describe("the caret when its element moves to another margin (brief, Elements and keys)", () => {
  function withCaretIn(elements: readonly Element[], index: number, offset = 0): LaidOutEditor {
    const m = laidOutEditor(elements);
    m.view.focus();
    caretInto(m, index, offset);
    return m;
  }

  function caretsGivenToWebKit(act: () => void): string[] {
    const given: string[] = [];
    const selection = document.getSelection() as globalThis.Selection;
    const clear = selection.removeAllRanges.bind(selection);
    const collapse = selection.collapse.bind(selection);
    const cleared = vi.spyOn(selection, "removeAllRanges").mockImplementation(() => {
      given.push("none");
      clear();
    });
    const collapsed = vi.spyOn(selection, "collapse").mockImplementation((node, offset) => {
      given.push(`${node?.nodeName} ${offset}`);
      collapse(node, offset);
    });
    act();
    cleared.mockRestore();
    collapsed.mockRestore();
    return given;
  }

  const retype = ({ view }: LaidOutEditor, type: ElementType) =>
    setElementType(type)(view.state, view.dispatch);

  it("is given to WebKit again where it was, which paints it at the new margin before its next blink", () => {
    const m = withCaretIn([...SPEECH, action("")], 9);
    expect(caretsGivenToWebKit(() => retype(m, "character"))).toEqual(["none", "P 0"]);
    expect(document.activeElement).toBe(m.view.dom);
  });

  it("is given again in text, and when Undo returns the margin", () => {
    const m = withCaretIn(SPEECH, 4, 3);
    expect(caretsGivenToWebKit(() => retype(m, "dialogue"))).toEqual(["none", "#text 3"]);
    expect(caretsGivenToWebKit(() => undo(m.view.state, m.view.dispatch))).toEqual([
      "none",
      "#text 3",
    ]);
  });

  it("is given only once the element has its new margin", () => {
    const m = withCaretIn([...SPEECH, action("")], 9);
    const selection = document.getSelection() as globalThis.Selection;
    let margin: string | undefined;
    const clear = selection.removeAllRanges.bind(selection);
    vi.spyOn(selection, "removeAllRanges").mockImplementation(() => {
      margin = (m.view.dom.lastElementChild as HTMLElement).style.paddingLeft;
      clear();
    });
    retype(m, "character");
    expect(margin).toBe("3.5in");
  });

  it("is left alone by a type at the same place, by typing and by a caret move", () => {
    const m = withCaretIn(SPEECH, 0, 3);
    expect(caretsGivenToWebKit(() => retype(m, "shot"))).toEqual([]);
    const typed = caretsGivenToWebKit(() =>
      typeAsWebKitGtkAims(m.editor, "x", atTheCaret(m.editor)),
    );
    expect(typed).not.toContain("none");
    expect(caretsGivenToWebKit(() => caretInto(m, 3, 2))).not.toContain("none");
  });

  it("is left alone during a dead-key or Compose sequence, which clearing it would end", () => {
    const m = withCaretIn(SPEECH, 4, 3);
    m.view.dom.dispatchEvent(new CompositionEvent("compositionstart"));
    expect(caretsGivenToWebKit(() => retype(m, "dialogue"))).not.toContain("none");
  });

  it("is left alone while a range is selected or another control has focus", () => {
    const m = withCaretIn(SPEECH, 4, 3);
    const { doc } = m.view.state;
    const start = textStart(doc, 4);
    m.view.dispatch(m.view.state.tr.setSelection(TextSelection.create(doc, start, start + 3)));
    expect(caretsGivenToWebKit(() => retype(m, "dialogue"))).not.toContain("none");
    caretInto(m, 4, 3);
    const field = document.createElement("input");
    document.body.append(field);
    field.focus();
    expect(caretsGivenToWebKit(() => retype(m, "action"))).not.toContain("none");
    expect(document.activeElement).toBe(field);
  });
});

describe("opening a script", () => {
  it("gives it the caret at its start and an undo history of its own, which never reaches the script it replaced", () => {
    const m = laidOutEditor([action("Rain.")]);
    caretInto(m, 0, 5);
    m.view.dispatch(m.view.state.tr.insertText(" Wind."));
    m.editor.open([action("Tide.")]);
    expect(show(m.view.state)).toEqual([action("|Tide.")]);
    expect(undo(m.view.state, m.view.dispatch)).toBe(false);
    expect(show(m.view.state)).toEqual([action("|Tide.")]);
  });

  it("restyles a paragraph ProseMirror keeps for an equal element elsewhere", () => {
    const m = laidOutEditor([action("Wind."), action("Rain.")]);
    m.editor.open([action("Rain.")]);
    expect(shown(m)).toEqual(shown(laidOutEditor([action("Rain.")])));
  });

  it("shows it whole from its top, as a freshly mounted editor would, and focuses it", () => {
    const m = laidOutEditor(featureScript(12), { zoom: 1.5 });
    scrollTo(0, 3000);
    m.editor.open(SPEECH);
    expect(scrollY).toBe(0);
    expect(document.activeElement).toBe(m.view.dom);
    expect(shown(m)).toEqual(shown(laidOutEditor(SPEECH, { zoom: 1.5 })));
  });

  it("can place a collapsed caret where the writer left it, scrolled to that element, with no undo step", () => {
    const m = laidOutEditor(featureScript(12));
    const script = featureScript(40);
    const element = script.length - 2;
    m.editor.open(script, { caret: { element, offset: 3 } });
    expect(m.view.state.selection.empty).toBe(true);
    expect(m.view.state.selection.head).toBe(textStart(m.view.state.doc, element) + 3);
    expect(scrollY).toBeGreaterThan(0);
    expect(document.activeElement).toBe(m.view.dom);
    expect(undo(m.view.state, m.view.dispatch)).toBe(false);
    const opened = m.view.state.doc;
    m.editor.restore({ caret: { element: 1, offset: 0 } });
    expect(m.view.state.doc).toBe(opened);
    expect(m.view.state.selection.head).toBe(textStart(opened, 1));
  });

  it("starts at the top when the caret names text the script does not hold", () => {
    const m = laidOutEditor(featureScript(12));
    m.editor.open(SPEECH, { caret: { element: SPEECH.length, offset: 0 } });
    expect(show(m.view.state)[0]).toEqual(heading("|INT. LAMP ROOM - NIGHT"));
    m.editor.open(SPEECH, { caret: { element: 1, offset: 17 }, view: TOP_LINE });
    expect(show(m.view.state)[0]).toEqual(heading("|INT. LAMP ROOM - NIGHT"));
    expect(scrollY).toBe(0);
  });
});

describe("the place in the script", () => {
  it("gives each element's text and the caret's element and offset, not a selection", () => {
    const m = laidOutEditor(SPEECH);
    const start = textStart(m.view.state.doc, 3);
    const { doc } = m.view.state;
    m.view.dispatch(m.view.state.tr.setSelection(TextSelection.create(doc, start + 6, start + 2)));
    expect(m.editor.place()).toEqual({
      texts: SPEECH.map((element) => element.text),
      caret: { element: 3, offset: 2 },
      view: TOP_LINE,
    });
  });

  it("puts the caret of a whole-script selection at the end of the last element", () => {
    const m = laidOutEditor(SPEECH);
    m.view.dispatch(m.view.state.tr.setSelection(new AllSelection(m.view.state.doc)));
    expect(m.editor.place().caret).toEqual({ element: SPEECH.length - 1, offset: 11 });
  });
});

const SCRIPT = featureScript(40);
const BAR = 40;
const PAGES_TOP = BAR + 24;
const PAPER = PAGE.widthIn * PX_PER_INCH;

interface Across {
  width: number;
}

function laidOutAcross(
  sidebar: number,
  across: Across,
  {
    viewRestored,
    plugins,
    zoom = 1.5,
    clientHeight,
    topOverlay,
  }: Pick<MountedOptions, "viewRestored" | "plugins" | "zoom" | "clientHeight" | "topOverlay"> = {},
) {
  const m = laidOutEditor(SCRIPT, {
    zoom,
    bars: { top: BAR, left: sidebar },
    clientWidth: () => across.width,
    ...(clientHeight ? { clientHeight } : {}),
    ...(topOverlay ? { topOverlay } : {}),
    ...(viewRestored ? { viewRestored } : {}),
    ...(plugins ? { plugins } : {}),
  });
  m.scrollsAsLaidOut(PAGES_TOP, () => sidebar + 32 + PAPER * m.zoom());
  return m;
}

const overflow = () => document.documentElement.scrollWidth - document.documentElement.clientWidth;
const showAtTheTop = (m: LaidOutEditor, spot: Spot, pan: number) =>
  scrollTo(pan * overflow(), PAGES_TOP + m.zoom() * spotTop(spot) - BAR);

describe("returning to a view", () => {
  const BELOW = { element: SCRIPT.length - 3, box: caretAt(400, 5000) };
  const ABOVE = { element: 2, box: caretAt(400, -5000) };

  const lineTop = (m: LaidOutEditor, spot: Spot) =>
    m.frame.getBoundingClientRect().top + m.zoom() * spotTop(spot);
  const middleLine = (m: LaidOutEditor) => m.projection.map.lineFrom(8, 10) as Spot;
  const lineOf = ({ element, offset }: Spot) => ({ element, offset });

  function leave(m: LaidOutEditor, caret: typeof BELOW, line: Spot) {
    caretInto(m, caret.element, 2);
    m.caretAt(caret.box);
    showAtTheTop(m, line, 0.25);
    const left = m.editor.place();
    m.editor.open([action("Rain.")]);
    return left;
  }

  describe.each([
    ["docked", 240],
    ["closed", 0],
  ])("with the sidebar %s", (_, sidebar) => {
    it.each([
      { caret: "below", at: BELOW, change: "after a zoom change", zoom: 2, width: 1000 },
      { caret: "above", at: ABOVE, change: "after a zoom change", zoom: 2, width: 1000 },
      { caret: "below", at: BELOW, change: "in a narrower window", zoom: 1.5, width: 800 },
      { caret: "above", at: ABOVE, change: "in a narrower window", zoom: 1.5, width: 800 },
    ])(
      "puts the first line seen back under the bars with its pan, the caret offscreen $caret, $change",
      ({ at, zoom, width }) => {
        const across = { width: 1000 };
        const m = laidOutAcross(sidebar, across);
        const line = middleLine(m);
        const left = leave(m, at, line);
        expect(left.view).toEqual({ line: lineOf(line), below: 0, pan: 0.25 });
        m.editor.setZoom(zoom);
        across.width = width;
        m.scrolls.length = 0;
        m.editor.open(SCRIPT, left);
        expect(m.view.state.selection.empty).toBe(true);
        expect(m.view.state.selection.head).toBe(textStart(m.view.state.doc, at.element) + 2);
        expect(lineTop(m, line)).toBeCloseTo(BAR);
        expect(scrollX).toBeCloseTo(0.25 * overflow());
        expect(overflow()).toBeGreaterThan(0);
        expect(m.scrolls).toEqual([]);
        expect(m.editor.place().view).toEqual(left.view);
      },
    );
  });

  it("returns a draft left at its top to its top", () => {
    const m = laidOutAcross(0, { width: 1000 });
    const first = m.projection.map.lineFrom(1, 0) as Spot;
    const left = m.editor.place();
    expect(left.view).toEqual({ line: lineOf(first), below: 96 + 24 / 1.5, pan: 0 });
    m.editor.open([action("Rain.")]);
    scrollTo(0, 900);
    m.editor.open(SCRIPT, left);
    expect([scrollX, scrollY]).toEqual([0, 0]);
  });

  it("keeps the space between the bars and a page's first line, at the zoom it returns to", () => {
    const m = laidOutAcross(0, { width: 1000 });
    const top = m.projection.map.lineFrom(4, 0) as Spot;
    expect(top.row).toBe(0);
    showAtTheTop(m, top, 0);
    scrollTo(0, scrollY - 150 * m.zoom());
    const left = m.editor.place();
    expect(left.view).toEqual({ line: lineOf(top), below: 150, pan: 0 });
    m.editor.open([action("Rain.")]);
    m.editor.setZoom(2);
    m.editor.open(SCRIPT, left);
    expect(lineTop(m, top)).toBeCloseTo(BAR + 300);
  });

  it("counts a line within a pixel above the bars as seen, as whole-pixel scrolling leaves it", () => {
    const m = laidOutAcross(0, { width: 1000 });
    const line = middleLine(m);
    showAtTheTop(m, line, 0);
    scrollTo(0, scrollY + 0.6);
    expect(m.editor.place().view?.line).toEqual(lineOf(line));
    scrollTo(0, scrollY + 1);
    expect(m.editor.place().view?.line).not.toEqual(lineOf(line));
  });

  it("reveals the caret as before where the view's line is gone", () => {
    const m = laidOutAcross(0, { width: 1000 });
    const caret = { element: BELOW.element, offset: 2 };
    m.caretAt(BELOW.box);
    m.editor.open(SCRIPT, { caret });
    const revealed = [scrollX, scrollY];
    m.editor.open([action("Rain.")]);
    const gone: View = { line: { element: SCRIPT.length, offset: 0 }, below: 0, pan: 0.5 };
    m.editor.open(SCRIPT, { caret, view: gone });
    expect([scrollX, scrollY]).toEqual(revealed);
    expect(m.view.state.selection.head).toBe(textStart(m.view.state.doc, BELOW.element) + 2);
  });

  it("tells the page position when it put a view back, not when it only revealed the caret", () => {
    const restored: string[] = [];
    const m = laidOutAcross(0, { width: 1000 }, { viewRestored: () => restored.push("view") });
    const left = leave(m, BELOW, middleLine(m));
    m.editor.open(SCRIPT, { caret: left.caret });
    expect(restored).toEqual([]);
    m.editor.open(SCRIPT, left);
    expect(restored).toEqual(["view"]);
  });

  it("keeps the view behind a title page or Projects, which the draft returns to after a switch", () => {
    const m = laidOutAcross(240, { width: 1000 });
    const line = middleLine(m);
    showAtTheTop(m, line, 0.25);
    const behind = m.editor.place().view;
    const returnToPlace = m.editor.rememberPlace();
    scrollTo(0, 0);
    const left = m.editor.place();
    expect(left.view).toEqual(behind);
    m.editor.open([action("Rain.")]);
    m.editor.open(SCRIPT, left);
    expect(lineTop(m, line)).toBeCloseTo(BAR);
    expect(m.editor.place().view).toEqual(behind);
    returnToPlace();
    expect(lineTop(m, line)).toBeCloseTo(BAR);
  });

  it("leaves the view of a script opened behind Projects where it put it, not where the last script was", () => {
    const m = laidOutAcross(0, { width: 1000 });
    const line = middleLine(m);
    showAtTheTop(m, line, 0);
    const returnToPlace = m.editor.rememberPlace();
    const later = m.projection.map.lineFrom(line.page + 2, 0) as Spot;
    const view: View = { line: lineOf(later), below: 0, pan: 0 };
    m.editor.open(SCRIPT, { caret: { element: 1, offset: 0 }, view });
    returnToPlace();
    expect(lineTop(m, later)).toBeCloseTo(BAR);
    expect(m.editor.place().view).toEqual(view);
  });

  it("measures the view again once the title page or Projects goes", () => {
    const m = laidOutAcross(0, { width: 1000 });
    const line = middleLine(m);
    showAtTheTop(m, line, 0);
    m.editor.rememberPlace()();
    const below = m.projection.map.lineFrom(line.page + 1, 0) as Spot;
    showAtTheTop(m, below, 0);
    expect(m.editor.place().view?.line).toEqual(lineOf(below));
  });
});

const ALT_UP: KeyboardEventInit = { key: "ArrowUp", code: "ArrowUp", keyCode: 38, altKey: true };
const ALT_DOWN: KeyboardEventInit = {
  key: "ArrowDown",
  code: "ArrowDown",
  keyCode: 40,
  altKey: true,
};
const ALT_LEFT: KeyboardEventInit = {
  key: "ArrowLeft",
  code: "ArrowLeft",
  keyCode: 37,
  altKey: true,
};

function jumping(sized: Pick<MountedOptions, "zoom" | "clientHeight" | "topOverlay"> = {}) {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
    },
  );
  const status = document.createElement("div");
  const sidebar = document.createElement("nav");
  const toasts: string[] = [];
  let pages: ReturnType<typeof pagePosition> | undefined;
  const m = laidOutAcross(
    0,
    { width: 1000 },
    {
      ...sized,
      plugins: ({ projection, zoom, jump, inView }) => {
        pages = pagePosition(
          status,
          projection,
          zoom,
          jump,
          () => {},
          (text) => toasts.push(text),
        );
        return [
          sceneSidebar(
            sidebar,
            projection,
            jump,
            () => {},
            () => {},
            inView,
          ).plugin,
          pages.plugin,
        ];
      },
    },
  );
  document.body.append(status, sidebar);
  if (!pages) throw new Error("no page position");
  const asked = pages;
  const field = status.querySelector("input.pg-field") as HTMLInputElement;
  const enter = (typed: string) => {
    field.value = typed;
    pressKey({ key: "Enter" }, field);
  };
  return {
    m,
    toasts,
    scene: (number: number) => m.projection.map.scenes[number - 1] as Scene,
    at() {
      const { caret, view } = m.editor.place();
      return { caret, view };
    },
    goToPage(typed: string) {
      asked.open();
      enter(typed);
    },
    askForPage: () => asked.open(),
    askForScene: () => asked.openScene(),
    enter,
    escape: () => pressKey({ key: "Escape" }, field),
    nextPage: () =>
      (status.querySelector('button[aria-label="Next page"]') as HTMLButtonElement).click(),
    previousPage: () =>
      (status.querySelector('button[aria-label="Previous page"]') as HTMLButtonElement).click(),
    row: (number: number) =>
      (sidebar.querySelectorAll("ol button")[number - 1] as HTMLButtonElement).click(),
    filter(text: string) {
      const filterField = sidebar.querySelector(".scenes-filter input") as HTMLInputElement;
      filterField.value = text;
      filterField.dispatchEvent(new InputEvent("input", { bubbles: true }));
    },
    rowsShown: () =>
      Array.from(sidebar.querySelectorAll("ol li"), (item, i) =>
        (item as HTMLElement).hidden ? [] : [i + 1],
      ).flat(),
    press: (init: KeyboardEventInit) => pressKey(init, m.view.dom),
    wentBack() {
      let went = false;
      m.editor.goBack(() => {
        went = true;
      });
      return went;
    },
  };
}

describe("moving scenes in the sidebar", () => {
  const open = () => document.querySelector<HTMLDialogElement>(".move-scene[open]");
  const submit = () => open()?.querySelector<HTMLButtonElement>(".primary") as HTMLButtonElement;
  const destinations = () => [
    ...document.querySelectorAll<HTMLInputElement>(".move-scene[open] input"),
  ];
  const row = (number: number) =>
    document.querySelector<HTMLButtonElement>(
      `.scenes li:nth-child(${number}) button`,
    ) as HTMLButtonElement;

  it("offers every destination even with a filter, and cancels before clearing the filter", () => {
    const j = jumping();
    const { view } = j.m;
    const before = view.state;
    j.filter(j.scene(4).heading);
    row(4).focus();
    pressKey({ key: "F10", shiftKey: true });
    expect(destinations()).toHaveLength(40);
    expect(destinations()[3]?.checked).toBe(true);
    expect(submit().disabled).toBe(true);
    destinations().at(-1)?.click();
    expect(submit().disabled).toBe(false);
    pressKey({ key: "Escape" });
    expect(open()).toBeNull();
    expect(j.rowsShown()).not.toHaveLength(40);
    j.filter("");
    expect(view.state.selection.eq(before.selection)).toBe(true);
    expect(undo(view.state)).toBe(false);
  });

  it("keeps a Go back stop inside the moved scene through undo and redo", () => {
    const j = jumping();
    const { m } = j;
    const firstText = m.view.state.doc.child(j.scene(1).element + 1).textContent;
    caretInto(m, j.scene(1).element + 1, 3);
    j.row(3);
    row(1).dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
    destinations().at(-1)?.click();
    submit().click();
    expect(j.at().caret).toEqual({ element: j.scene(40).element, offset: 0 });
    expect(m.view.hasFocus()).toBe(true);
    expect(shown(m)).toEqual(freshlyShown(m));
    undo(m.view.state, m.view.dispatch);
    redo(m.view.state, m.view.dispatch);
    expect(j.wentBack()).toBe(true);
    expect(j.at().caret).toEqual({ element: j.scene(40).element + 1, offset: 3 });
    expect(m.view.state.selection.$head.parent.textContent).toBe(firstText);
  });

  it("opens nothing and leaves focus in the script while reading or covered", () => {
    const { m } = jumping();
    const before = m.view.state.doc;
    const tryToMove = () => {
      m.view.focus();
      row(2).dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
      pressKey({ key: "F10", shiftKey: true }, row(2));
      expect(open()).toBeNull();
    };
    m.editor.startReading(() => {});
    tryToMove();
    expect(document.activeElement).toBe(m.view.dom);
    m.editor.stopReading();
    m.view.dom.parentElement?.setAttribute("inert", "");
    tryToMove();
    m.view.dom.parentElement?.removeAttribute("inert");
    expect(m.view.state.doc).toBe(before);
  });

  it("drops a row's preview as Move scene opens by key or pointer, and after the move", async () => {
    const j = jumping();
    const preview = () => document.querySelector(".scene-preview");
    const tabTo = async (target: HTMLElement) => {
      pressKey(TAB);
      target.focus();
      await painted();
    };
    await tabTo(row(2));
    expect(preview()?.textContent).toContain(j.scene(2).heading);
    pressKey({ key: "F10", shiftKey: true });
    expect([open() !== null, preview()]).toEqual([true, null]);
    pressKey({ key: "Escape" });
    row(2).focus();
    await painted();
    expect([open(), preview()]).toEqual([null, null]);

    const second = j.scene(2).heading;
    await tabTo(row(1));
    expect(preview()?.textContent).toContain("Scene 1");
    row(1).dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 2 }));
    expect(preview()).toBeNull();
    row(1).dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
    expect(destinations()).toHaveLength(40);
    destinations().at(-1)?.click();
    submit().click();
    await painted();
    expect(j.at().caret).toEqual({ element: j.scene(40).element, offset: 0 });
    expect(preview()).toBeNull();
    await tabTo(row(1));
    expect(preview()?.textContent).toContain(`Scene 1p. 1${second}`);
  });

  it("never applies old scene numbers after a new script opens", () => {
    const { m } = jumping();
    pressKey({ key: "F10", shiftKey: true }, row(1));
    destinations()[1]?.click();
    const other = [heading("EXT. SEA"), heading("INT. SHIP")];
    m.editor.open(other);
    submit().click();
    expect(fromDocument(m.view.state.doc)).toEqual(other);
    expect(undo(m.view.state)).toBe(false);
  });
});

describe("going back after a jump (brief, Page position)", () => {
  it("goes back through scene and page jumps in reverse, each time to the caret and view the jump left", () => {
    const j = jumping();
    const { m } = j;
    caretInto(m, j.scene(4).element + 2, 2);
    showAtTheTop(m, m.projection.map.lineFrom(6, 4) as Spot, 0.25);
    const left = [j.at()];
    j.press(ALT_DOWN);
    expect(j.at().caret).toEqual({ element: j.scene(5).element, offset: 0 });
    scrollTo(scrollX, scrollY + 90);
    caretInto(m, j.scene(5).element + 1, 3);
    left.push(j.at());
    j.goToPage("12");
    left.push(j.at());
    j.nextPage();
    left.push(j.at());
    j.row(30);
    expect(j.at().caret).toEqual({ element: j.scene(30).element, offset: 0 });
    left.push(j.at());
    j.askForScene();
    j.enter("33");
    expect(j.at().caret).toEqual({ element: j.scene(33).element, offset: 0 });
    left.push(j.at());
    j.press(ALT_UP);
    expect(j.at().caret).toEqual({ element: j.scene(32).element, offset: 0 });
    left.push(j.at());
    j.filter(m.view.state.doc.child(j.scene(8).element).textContent);
    expect(j.rowsShown()).toContain(8);
    expect(j.rowsShown()).not.toContain(32);
    j.row(8);
    j.filter("");
    expect(j.at().caret).toEqual({ element: j.scene(8).element, offset: 0 });
    expect(new Set([...left, j.at()].map((place) => JSON.stringify(place))).size).toBe(8);
    expect(left[0]?.view?.pan).toBe(0.25);
    for (const expected of left.reverse()) {
      expect(j.press(ALT_LEFT).defaultPrevented).toBe(true);
      expect(j.at()).toEqual(expected);
      expect(m.view.state.selection.empty).toBe(true);
    }
    expect(j.press(ALT_LEFT).defaultPrevented).toBe(true);
    expect(j.at()).toEqual(left.at(-1));
  });

  it("returns to the very pixel the jump left, not only to the line seen first", () => {
    const j = jumping();
    const { m } = j;
    showAtTheTop(m, m.projection.map.lineFrom(6, 4) as Spot, 0);
    scrollTo(0, scrollY + 1);
    const left = scrollY;
    j.row(20);
    j.press(ALT_LEFT);
    expect(scrollY).toBe(left);
  });

  it("shows the script first, and only when there is a jump to go back from", () => {
    const j = jumping();
    const { m } = j;
    const shown: unknown[] = [];
    m.editor.goBack(() => shown.push(j.at()));
    expect(shown).toEqual([]);
    const before = j.at();
    j.row(3);
    const landed = j.at();
    m.editor.goBack(() => shown.push(j.at()));
    expect(shown).toEqual([landed]);
    expect(j.at()).toEqual(before);
  });

  it("follows the script's text through an edit before a stop, and drops a stop whose text is deleted", () => {
    const j = jumping();
    const { m } = j;
    const kept = j.scene(10).element + 1;
    const keptText = m.view.state.doc.child(kept).textContent;
    caretInto(m, kept, 3);
    j.press(ALT_DOWN);
    const gone = j.scene(20).element + 1;
    caretInto(m, gone, 3);
    j.press(ALT_DOWN);
    m.view.dispatch(
      m.view.state.tr.insert(elementStart(m.view.state.doc, 1), toNode(action("Wind."))),
    );
    const { doc } = m.view.state;
    m.view.dispatch(
      m.view.state.tr.delete(elementStart(doc, gone + 1), elementStart(doc, gone + 2)),
    );
    j.press(ALT_LEFT);
    expect(j.at().caret).toEqual({ element: kept + 1, offset: 3 });
    expect(m.view.state.doc.child(kept + 1).textContent).toBe(keptText);
    expect(j.wentBack()).toBe(false);
  });

  it("adds no stop for Escape from Go to page or Go to scene, or a refused scene number", () => {
    const j = jumping();
    j.askForPage();
    j.escape();
    j.askForScene();
    j.escape();
    j.askForScene();
    j.enter("0");
    j.enter("41");
    j.escape();
    expect(j.toasts).toEqual(["This draft has 40 scenes", "This draft has 40 scenes"]);
    expect(j.wentBack()).toBe(false);
  });

  it("adds no stop for Alt+↑ or Alt+↓ with nowhere to go, or a jump that lands where it started", () => {
    const j = jumping();
    const { m } = j;
    j.press(ALT_UP);
    const top = j.at();
    j.askForScene();
    j.enter("1");
    expect(j.at()).toEqual(top);
    caretInto(m, j.scene(40).element + 1, 0);
    j.press(ALT_DOWN);
    expect(j.wentBack()).toBe(false);
  });

  it("adds no stop for scrolling, caret moves or going back, and records a page arrow back as well as forward", () => {
    const j = jumping();
    const { m } = j;
    scrollTo(0, 3000);
    caretInto(m, j.scene(12).element, 4);
    expect(j.wentBack()).toBe(false);
    j.row(14);
    const landed = j.at();
    j.previousPage();
    expect(j.at()).not.toEqual(landed);
    expect(j.wentBack()).toBe(true);
    expect(j.at()).toEqual(landed);
    expect(j.wentBack()).toBe(true);
    expect(j.at().caret).toEqual({ element: j.scene(12).element, offset: 4 });
    expect(j.wentBack()).toBe(false);
  });

  it("goes back to the place a draft reopened at, after a jump from it", () => {
    const j = jumping();
    const { m } = j;
    caretInto(m, j.scene(12).element + 1, 2);
    showAtTheTop(m, m.projection.map.lineFrom(8, 10) as Spot, 0.25);
    const left = m.editor.place();
    const seen = j.at();
    m.editor.open([action("Rain.")]);
    m.editor.open(SCRIPT, left);
    expect(j.at()).toEqual(seen);
    j.row(30);
    expect(j.wentBack()).toBe(true);
    expect(j.at()).toEqual(seen);
    expect(j.wentBack()).toBe(false);
  });

  it("leaves no stop after a draft switch or Load opens a script", () => {
    const j = jumping();
    const { m } = j;
    j.row(5);
    const left = m.editor.place();
    m.editor.open(SCRIPT);
    expect(j.wentBack()).toBe(false);
    j.row(7);
    m.editor.open(SCRIPT, left);
    expect(j.wentBack()).toBe(false);
  });

  it("leaves Undo to the edits: undo after going back undoes the last edit", () => {
    const j = jumping();
    const { m } = j;
    const original = m.view.state.doc;
    caretInto(m, j.scene(2).element + 1, 0);
    m.view.dispatch(m.view.state.tr.insertText("Gust. "));
    j.row(9);
    j.press(ALT_LEFT);
    expect(undo(m.view.state, m.view.dispatch)).toBe(true);
    expect(m.view.state.doc.eq(original)).toBe(true);
    expect(undo(m.view.state, m.view.dispatch)).toBe(false);
  });
});

describe("reading mode (brief, Look)", () => {
  const bold = () => schema.marks.bold.create();

  function writeThenRead(j: ReturnType<typeof jumping>) {
    const { m } = j;
    caretInto(m, j.scene(3).element + 1, 0);
    m.view.dispatch(m.view.state.tr.insertText("Gust. "));
    m.view.dispatch(m.view.state.tr.addStoredMark(bold()));
    showAtTheTop(m, m.projection.map.lineFrom(3, 2) as Spot, 0.25);
    const { selection, storedMarks } = m.view.state;
    const entered = { selection, storedMarks, place: m.editor.place() };
    m.editor.startReading(() => {});
    m.view.focus();
    return entered;
  }

  it("is read-only yet focusable, so a jump can select in it, and editable again once left", () => {
    const { m } = jumping();
    const { dom } = m.view;
    m.editor.startReading(() => {});
    expect(m.view.editable).toBe(false);
    expect(dom.getAttribute("contenteditable")).toBe("false");
    expect(dom.getAttribute("tabindex")).toBe("0");
    expect(dom.getAttribute("aria-readonly")).toBe("true");
    m.view.focus();
    expect(document.activeElement).toBe(dom);
    expect(m.view.hasFocus()).toBe(true);
    m.editor.stopReading();
    expect(m.view.editable).toBe(true);
    expect(dom.getAttribute("contenteditable")).toBe("true");
    expect(dom.hasAttribute("tabindex")).toBe(false);
    expect(dom.hasAttribute("aria-readonly")).toBe(false);
  });

  it("returns the caret, stored format, view and undo steps it entered with, then Go back shows the place read last", () => {
    const j = jumping();
    const { m } = j;
    const original = m.view.state.doc;
    const entered = writeThenRead(j);
    j.row(20);
    scrollTo(scrollX, scrollY + 120);
    const head = textStart(m.view.state.doc, j.scene(20).element + 2) + 3;
    m.view.dispatch(
      m.view.state.tr.setSelection(TextSelection.create(m.view.state.doc, head - 3, head)),
    );
    const readAt = [scrollX, scrollY];
    expect(m.editor.place()).toEqual(entered.place);
    m.editor.stopReading();
    expect(m.view.state.selection.eq(entered.selection)).toBe(true);
    expect(m.view.state.storedMarks).toEqual(entered.storedMarks);
    expect(m.editor.place()).toEqual(entered.place);
    expect(j.wentBack()).toBe(true);
    expect(m.view.state.selection.empty).toBe(true);
    expect(m.view.state.selection.head).toBe(head);
    expect([scrollX, scrollY]).toEqual(readAt);
    expect(j.wentBack()).toBe(true);
    expect(j.at()).toEqual({ caret: entered.place.caret, view: entered.place.view });
    expect(undo(m.view.state, m.view.dispatch)).toBe(true);
    expect(m.view.state.doc.eq(original)).toBe(true);
  });

  function readOver(
    j: ReturnType<typeof jumping>,
    choose: (doc: Node) => Selection,
    headSeenAt: Box,
  ): Selection {
    const { m } = j;
    writeThenRead(j);
    scrollTo(scrollX, scrollY + 120);
    const chosen = choose(m.view.state.doc);
    m.view.dispatch(m.view.state.tr.setSelection(chosen));
    const coords = m.view.coordsAtPos;
    m.view.coordsAtPos = (pos) => (pos === chosen.head ? headSeenAt : IN_SIGHT);
    m.editor.stopReading();
    m.view.coordsAtPos = coords;
    expect(j.wentBack()).toBe(true);
    return chosen;
  }

  it("goes back to the first line in view when a range's head is out of sight, though its anchor shows", () => {
    const j = jumping();
    readOver(
      j,
      (doc) =>
        TextSelection.create(
          doc,
          textStart(doc, j.scene(4).element + 1),
          textStart(doc, j.scene(20).element),
        ),
      caretAt(400, 5000),
    );
    const { caret, view } = j.at();
    expect(caret).toEqual(view?.line);
  });

  it("goes back to the first line in view after select all, never to the script's end", () => {
    const j = jumping();
    readOver(j, (doc) => new AllSelection(doc), IN_SIGHT);
    const { caret, view } = j.at();
    expect(caret).toEqual(view?.line);
  });

  it("goes back to the selection's head when its line shows only partly above the status bar", () => {
    const j = jumping();
    const { head } = readOver(
      j,
      (doc) =>
        TextSelection.create(
          doc,
          textStart(doc, j.scene(4).element + 1),
          textStart(doc, j.scene(4).element + 2) + 3,
        ),
      caretAt(400, FLOOR - 4),
    );
    expect(j.m.view.state.selection.empty).toBe(true);
    expect(j.m.view.state.selection.head).toBe(head);
  });

  it("ends itself when another script opens, which opens editable at its start with nothing to go back to", () => {
    const j = jumping();
    const { m } = j;
    const shown: boolean[] = [];
    m.editor.startReading((reading) => shown.push(reading));
    m.view.focus();
    j.row(20);
    m.editor.open([heading("INT. FERRY - DAY"), action("Gulls over the wake.")]);
    expect(shown).toEqual([true, false]);
    expect(m.editor.reading).toBe(false);
    expect(m.view.editable).toBe(true);
    expect(m.view.dom.hasAttribute("tabindex")).toBe(false);
    expect(m.view.state.selection.head).toBe(1);
    expect(j.wentBack()).toBe(false);
    m.view.dispatch(m.view.state.tr.insertText("x"));
    expect(m.view.state.doc.child(0).textContent).toBe("xINT. FERRY - DAY");
  });

  it.each([
    ["neither time", 0, 0],
    ["on entering", BAR, 0],
    ["on leaving", 0, BAR],
  ])(
    "adds no stop and leaves the page in place when nothing moved, though the bars came back over Focus mode and the header showed %s",
    (_, entering, leaving) => {
      let overlay = entering;
      const j = jumping({ topOverlay: () => overlay });
      const { m } = j;
      const focusMode = { top: 0, left: 0 };
      m.editor.setCovered(focusMode);
      showAtTheTop(m, m.projection.map.lineFrom(5, 3) as Spot, 0);
      const before = [scrollX, scrollY];
      m.editor.startReading((reading) =>
        m.editor.setCovered(reading ? { top: BAR, left: 0 } : focusMode),
      );
      overlay = leaving;
      m.view.focus();
      m.editor.stopReading();
      expect([scrollX, scrollY]).toEqual(before);
      expect(j.wentBack()).toBe(false);
    },
  );

  it("puts back the caret and stored format when left during a hold, which still refuses edits until it ends", () => {
    const j = jumping();
    const { m } = j;
    const entered = writeThenRead(j);
    m.editor.setWritable(false);
    j.row(20);
    expect(m.view.state.selection.eq(entered.selection)).toBe(false);
    m.editor.stopReading();
    expect(m.view.state.selection.eq(entered.selection)).toBe(true);
    expect(m.view.state.storedMarks).toEqual(entered.storedMarks);
    const { doc } = m.view.state;
    m.view.dispatch(m.view.state.tr.insertText("x"));
    m.view.dispatch(m.view.state.tr.setStoredMarks([]));
    expect(m.view.state.doc).toBe(doc);
    expect(m.view.state.storedMarks).toEqual(entered.storedMarks);
    m.editor.setWritable(true);
    m.view.dispatch(m.view.state.tr.insertText("x"));
    const typed = m.view.state.doc.nodeAt(entered.selection.head);
    expect(typed?.text?.startsWith("x")).toBe(true);
    expect(bold().isInSet(typed?.marks ?? [])).toBe(true);
  });

  it("opens another script during a hold, which still refuses edits to it until the hold ends", () => {
    const { m } = jumping();
    m.editor.setWritable(false);
    m.editor.open([heading("INT. FERRY - DAY"), action("Gulls over the wake.")]);
    const { doc } = m.view.state;
    expect(doc.child(1).textContent).toBe("Gulls over the wake.");
    m.view.dispatch(m.view.state.tr.insertText("x"));
    expect(m.view.state.doc).toBe(doc);
    m.editor.setWritable(true);
    m.view.dispatch(m.view.state.tr.insertText("x"));
    expect(m.view.state.doc.child(0).textContent).toBe("xINT. FERRY - DAY");
  });

  it("stays read-only as holds come and go, and unwritable when left during one until it ends", () => {
    const { m } = jumping();
    m.editor.setWritable(false);
    m.editor.startReading(() => {});
    m.editor.setWritable(true);
    expect(m.view.editable).toBe(false);
    m.editor.setWritable(false);
    m.editor.stopReading();
    expect(m.view.editable).toBe(false);
    m.editor.setWritable(true);
    expect(m.view.editable).toBe(true);
  });
});

describe("paging while reading (brief, Look)", () => {
  const sheetTop = (m: LaidOutEditor, page: number) =>
    m.frame.getBoundingClientRect().top + m.zoom() * (page - 1) * PITCH_PX;
  const sheetFoot = (m: LaidOutEditor, page: number) => sheetTop(m, page) + m.zoom() * SHEET_PX;
  const counting = (from: number, to: number) =>
    Array.from({ length: Math.abs(to - from) + 1 }, (_, i) => (from < to ? from + i : from - i));

  function reading(sized: Pick<MountedOptions, "zoom" | "clientHeight">) {
    const j = jumping(sized);
    const { m } = j;
    m.editor.startReading(() => {});
    m.view.focus();
    const count = m.projection.map.pageCount;
    const landed = () => counting(1, count).find((page) => sheetTop(m, page) === PAGES_TOP);
    const turn = (to: PageTurn) => {
      const before = scrollY;
      m.editor.turnPage(to);
      return scrollY - before;
    };
    const turnUntilStill = (to: PageTurn) => {
      const landings: number[] = [];
      for (let presses = 0; turn(to) !== 0; presses++) {
        if (presses > 4 * count) throw new Error(`${to} never stopped`);
        const page = landed();
        if (page !== undefined && page !== landings.at(-1)) landings.push(page);
      }
      return landings;
    };
    const pressNextUntil = (page: number, seeing: () => void = () => {}) => {
      for (let presses = 0; landed() !== page; presses++) {
        if (presses > 10) throw new Error(`page ${page} never landed`);
        seeing();
        turn("nextPage");
      }
    };
    const where = () => ({ head: m.view.state.selection.head, scroll: scrollY });
    return { ...j, count, landed, turn, turnUntilStill, pressNextUntil, where };
  }

  it.each([
    ["50%", 0.5],
    ["100%", 1],
    ["200%", 2],
  ])(
    "at %s lands each page's top where page 1's sits at the start, stops at the last page's foot and at page 1's top, and adds no Go back stop",
    (_, zoom) => {
      const r = reading({ zoom });
      expect(r.count).toBeGreaterThan(20);
      expect(r.landed()).toBe(1);
      expect(r.turnUntilStill("nextPage")).toEqual(counting(2, r.count));
      expect(sheetFoot(r.m, r.count)).toBeLessThanOrEqual(FLOOR);
      expect(r.turn("nextPage")).toBe(0);
      const wholePageShows = SHEET_PX * zoom <= FLOOR - PAGES_TOP;
      expect(r.turnUntilStill("previousPage")).toEqual(
        counting(wholePageShows ? r.count - 1 : r.count, 1),
      );
      expect(scrollY).toBe(0);
      expect(r.turn("previousPage")).toBe(0);
      r.turn("lastPage");
      expect(r.landed()).toBe(r.count);
      r.turn("firstPage");
      expect(scrollY).toBe(0);
      expect(r.wentBack()).toBe(false);
    },
  );

  it("at 200% in a 720 px high window shows every row of a page, a screen less a row at a time, before the next page's top", () => {
    const height = 720;
    const r = reading({ zoom: 2, clientHeight: () => height });
    const floor = height - STATUS_BAR_HEIGHT;
    const row = ROW_PX * 2;
    expect(r.turn("nextPage")).toBe(floor - BAR - row);
    r.turn("firstPage");
    const rowsOnASheet = SHEET_PX / ROW_PX;
    for (const page of [1, 2, 3]) {
      const seen = new Set<number>();
      r.pressNextUntil(page + 1, () => {
        for (let at = 0; at < rowsOnASheet; at++) {
          const top = sheetTop(r.m, page) + at * row;
          if (top >= BAR && top + row <= floor) seen.add(at);
        }
      });
      expect(seen.size, `page ${page}`).toBe(rowsOnASheet);
    }
  });

  it("goes on from where a scene jump lands, through the rest of its page, and Go back returns to before the jump", () => {
    const r = reading({ zoom: 1.5 });
    r.turn("nextPage");
    const before = r.where();
    r.row(12);
    const { page } = r.scene(12);
    expect(r.m.view.state.selection.head).toBe(textStart(r.m.view.state.doc, r.scene(12).element));
    let footShown = false;
    r.pressNextUntil(page + 1, () => {
      footShown ||= sheetFoot(r.m, page) <= FLOOR;
    });
    expect(footShown).toBe(true);
    r.turn("nextPage");
    r.turn("previousPage");
    r.turn("previousPage");
    expect(r.wentBack()).toBe(true);
    expect(r.where().head).toBe(before.head);
    expect(r.where().scroll).toBeCloseTo(before.scroll);
    expect(r.wentBack()).toBe(false);
  });

  it("goes on from where Go to Page lands, a screen less a row first, and Go back returns to before it", () => {
    const r = reading({ zoom: 1.5 });
    r.turn("nextPage");
    r.turn("nextPage");
    const before = r.where();
    r.goToPage("12");
    expect(r.landed()).toBe(12);
    expect(r.turn("nextPage")).toBe(FLOOR - BAR - ROW_PX * 1.5);
    r.pressNextUntil(13);
    r.turn("previousPage");
    expect(r.landed()).toBe(12);
    expect(r.wentBack()).toBe(true);
    expect(r.where().head).toBe(before.head);
    expect(r.where().scroll).toBeCloseTo(before.scroll);
    expect(r.wentBack()).toBe(false);
  });
});

describe("typewriter scrolling (brief, Look)", () => {
  const sceneStarts = SCRIPT.flatMap((element, i) => (element.type === "sceneHeading" ? [i] : []));
  const PAIR_AT = (sceneStarts[20] as number) + 1;
  const PAIRED = [
    ...SCRIPT.slice(0, PAIR_AT),
    cue("MARA"),
    dialogue("The lamp is out again, and the boats are still beyond the wall."),
    cue("TEO", { dual: true }),
    dialogue("Then light it."),
    ...SCRIPT.slice(PAIR_AT),
  ];
  const LEFT_SPEECH = PAIR_AT + 1;
  const RIGHT_SPEECH = PAIR_AT + 3;
  const UNDO: KeyboardEventInit = { key: "z", code: "KeyZ", keyCode: 90, ctrlKey: true };
  const REDO: KeyboardEventInit = { ...UNDO, key: "Z", shiftKey: true };

  type Mode = "normal" | "Focus mode";

  const MODES: Readonly<Record<Mode, { bars: Covered; pagesTop: number; middle: number }>> = {
    normal: { bars: { top: BAR, left: 0 }, pagesTop: PAGES_TOP, middle: (BAR + FLOOR) / 2 },
    "Focus mode": { bars: { top: 0, left: 0 }, pagesTop: 24, middle: WINDOW.height / 2 },
  };

  function lineBox(m: LaidOutEditor, pos: number) {
    const $pos = m.view.state.doc.resolve(pos);
    const line = m.projection.map.lineAt($pos.index(0), $pos.parentOffset) as Spot;
    const frame = m.frame.getBoundingClientRect();
    const top = frame.top + m.zoom() * spotTop(line);
    const left = frame.left + m.zoom() * 2 * PX_PER_INCH;
    return { left, right: left + 1, top, bottom: top + m.zoom() * ROW_PX };
  }

  interface Typewriting {
    readonly mode?: Mode;
    readonly zoom?: number;
    readonly on?: boolean;
    readonly height?: number;
  }

  function typewriting(
    { mode = "normal", zoom = 1, on = true, height = WINDOW.height }: Typewriting = {},
    plugins: MountedOptions["plugins"] = [],
  ) {
    if (mode === "Focus mode") document.body.classList.add("focus");
    const { bars, pagesTop, middle } = MODES[mode];
    const m = laidOutEditor(PAIRED, { zoom, bars, plugins, clientHeight: () => height });
    m.scrollsAsLaidOut(pagesTop, () => 32 + PAPER * m.zoom());
    m.view.coordsAtPos = (pos) => lineBox(m, pos);
    m.editor.setTypewriter(on);
    m.view.focus();
    const caretTo = (pos: number) =>
      m.view.dispatch(m.view.state.tr.setSelection(TextSelection.create(m.view.state.doc, pos)));
    const lineAtTheTop = () => {
      const { top } = lineBox(m, m.view.state.selection.head);
      scrollTo(scrollX, scrollY + top - bars.top - 10);
      m.scrolls.length = 0;
    };
    const offTheMiddle = () => {
      const { top, bottom } = lineBox(m, m.view.state.selection.head);
      return Math.abs((top + bottom) / 2 - middle);
    };
    return { m, caretTo, lineAtTheTop, offTheMiddle };
  }

  const typeX = (m: LaidOutEditor) => typeAsWebKitGtkAims(m.editor, "x", atTheCaret(m.editor));

  function deleteBack({ view }: LaidOutEditor): void {
    const { head } = view.state.selection;
    const start = view.domAtPos(head - 1);
    const end = view.domAtPos(head);
    const event = Object.assign(new Event("beforeinput", { bubbles: true, cancelable: true }), {
      inputType: "deleteContentBackward",
      data: null,
      isComposing: false,
      getTargetRanges: () => [
        {
          startContainer: start.node,
          startOffset: start.offset,
          endContainer: end.node,
          endOffset: end.offset,
        },
      ],
    });
    view.dom.dispatchEvent(event);
    if (!event.defaultPrevented) throw new Error("WebKit would have deleted the letter itself");
  }

  const elementEnd = (m: LaidOutEditor, index: number) =>
    textStart(m.view.state.doc, index) + m.view.state.doc.child(index).content.size;

  describe.each(["normal", "Focus mode"] as const)("in %s", (mode) => {
    it.each<[string, (m: LaidOutEditor) => number]>([
      ["the right column of a dual pair", (m) => elementEnd(m, RIGHT_SPEECH)],
      ["the end of the script", (m) => elementEnd(m, m.view.state.doc.childCount - 1)],
    ])(
      "brings the caret's line to the middle of the usable height after typing in %s",
      (_, place) => {
        const t = typewriting({ mode });
        t.caretTo(place(t.m));
        t.lineAtTheTop();
        expect(t.offTheMiddle()).toBeGreaterThan(ROW_PX);
        typeX(t.m);
        expect(t.offTheMiddle()).toBeLessThanOrEqual(0.5);
      },
    );

    it("leaves the first line where it is, scrolling no higher than the script's top", () => {
      const t = typewriting({ mode });
      const { m } = t;
      const { top } = lineBox(m, m.view.state.selection.head);
      typeX(m);
      expect(m.scrolls).toEqual([]);
      expect(lineBox(m, m.view.state.selection.head).top).toBe(top);
      scrollTo(0, 100);
      typeX(m);
      expect(m.scrolls).toEqual([[0, -100]]);
      expect(scrollY).toBe(0);
    });
  });

  it("scrolls in whole pixels, and not at all while typing goes on along the middle line", () => {
    const t = typewriting({ zoom: 1.75 });
    const { m } = t;
    t.caretTo(elementEnd(m, RIGHT_SPEECH));
    t.lineAtTheTop();
    scrollTo(0, scrollY + 0.3);
    typeX(m);
    expect(m.scrolls).toHaveLength(1);
    expect(Number.isInteger(m.scrolls[0]?.[1])).toBe(true);
    typeX(m);
    deleteBack(m);
    expect(m.scrolls).toHaveLength(1);
  });

  const EDITS: [string, (m: LaidOutEditor) => void, number?][] = [
    ["deleting", deleteBack],
    ["Enter", (m) => pressKey({ key: "Enter" }, m.view.dom)],
    ["Tab", (m) => pressKey(TAB, m.view.dom)],
    ["paste", (m) => paste(textPiece(action("Wind")))(m.view.state, m.view.dispatch)],
    ["an element key", (m) => pressKey({ key: "2", ctrlKey: true }, m.view.dom)],
    ["Bold at a caret", (m) => pressKey({ key: "b", ctrlKey: true }, m.view.dom)],
    ["Centre", (m) => pressKey({ key: "e", ctrlKey: true }, m.view.dom)],
    ["Dual dialogue", (m) => pressKey({ key: "d", ctrlKey: true, altKey: true }, m.view.dom)],
    ["Page break", (m) => pressKey({ key: "Enter", ctrlKey: true }, m.view.dom), PAIR_AT - 1],
  ];

  it.each(EDITS)("centres the caret's line after %s", (_, edit, element = LEFT_SPEECH) => {
    const t = typewriting();
    const { m } = t;
    const { doc } = m.view.state;
    t.caretTo(elementEnd(m, element));
    t.lineAtTheTop();
    edit(m);
    const changedNothing = m.view.state.doc.eq(doc) && m.view.state.storedMarks === null;
    expect(changedNothing).toBe(false);
    expect(t.offTheMiddle()).toBeLessThanOrEqual(0.5);
  });

  it.each([
    ["Undo", false],
    ["Redo", true],
  ] as const)("centres the caret's line after %s", (_, redoing) => {
    const t = typewriting();
    const { m } = t;
    t.caretTo(elementEnd(m, LEFT_SPEECH));
    const before = m.view.state.doc;
    typeX(m);
    const typed = m.view.state.doc;
    if (redoing) pressKey(UNDO, m.view.dom);
    t.lineAtTheTop();
    pressKey(redoing ? REDO : UNDO, m.view.dom);
    expect(m.view.state.doc.eq(redoing ? typed : before)).toBe(true);
    expect(t.offTheMiddle()).toBeLessThanOrEqual(0.5);
  });

  it("places an open suggestion list again once the line is in the middle, below it where it has room now", () => {
    const t = typewriting();
    const { m } = t;
    t.caretTo(elementEnd(m, LEFT_SPEECH));
    pressKey({ key: "Enter" }, m.view.dom);
    pressKey(TAB, m.view.dom);
    expect(m.view.state.selection.$head.parent.attrs.type).toBe("character");
    const list = document.getElementById("completion") as HTMLElement;
    Object.defineProperty(list, "offsetHeight", { configurable: true, get: () => 200 });
    const { bottom } = lineBox(m, m.view.state.selection.head);
    scrollTo(0, scrollY + bottom - (FLOOR - 40));
    typeAsWebKitGtkAims(m.editor, "m", atTheCaret(m.editor));
    expect(list.hidden).toBe(false);
    expect(t.offTheMiddle()).toBeLessThanOrEqual(0.5);
    const line = lineBox(m, m.view.state.selection.head);
    const listTop = m.frame.getBoundingClientRect().top + Number.parseFloat(list.style.top);
    expect(listTop).toBeGreaterThan(line.bottom);
    expect(listTop - line.bottom).toBeLessThan(ROW_PX);
  });

  it.each<[string, (m: LaidOutEditor) => void]>([
    ["the script is blurred", (m) => m.view.dom.blur()],
    ["the script is read-only", (m) => m.view.setProps({ editable: () => false })],
  ])("leaves the view where it is for an edit made while %s", (_, away) => {
    const t = typewriting();
    const { m } = t;
    t.caretTo(elementEnd(m, LEFT_SPEECH));
    t.lineAtTheTop();
    const { doc } = m.view.state;
    away(m);
    m.view.dispatch(m.view.state.tr.insertText("x").scrollIntoView());
    expect(m.view.state.doc.eq(doc)).toBe(false);
    expect(m.scrolls).toEqual([]);
  });

  it.each<[string, (header: HTMLElement) => Plugin, (header: HTMLElement) => void]>([
    [
      "its Bold button",
      (header) => formatToolbar(header, () => {}),
      (header) => header.querySelector<HTMLButtonElement>('button[aria-label="Bold"]')?.click(),
    ],
    [
      "its Dual dialogue button",
      (header) => formatToolbar(header, () => {}),
      (header) =>
        header.querySelector<HTMLButtonElement>('button[aria-label="Dual dialogue"]')?.click(),
    ],
    [
      "a row of its element picker",
      (header) => elementPicker(header, () => {}),
      (header) => {
        header.querySelector<HTMLButtonElement>('[aria-controls="element-menu"]')?.click();
        const row = [...document.querySelectorAll<HTMLButtonElement>("#element-menu button")].find(
          (candidate) => candidate.textContent?.startsWith("Transition"),
        ) as HTMLButtonElement;
        row.focus();
        row.click();
      },
    ],
  ])(
    "centres the caret's line after %s in the header is chosen from the keyboard",
    (_, tool, choose) => {
      const header = document.createElement("header");
      document.body.append(header);
      const t = typewriting({}, [tool(header)]);
      const { m } = t;
      t.caretTo(elementEnd(m, LEFT_SPEECH));
      t.lineAtTheTop();
      const { doc } = m.view.state;
      (header.querySelector("button") as HTMLButtonElement).focus();
      choose(header);
      expect(m.view.state.doc.eq(doc) && m.view.state.storedMarks === null).toBe(false);
      expect(m.view.hasFocus()).toBe(true);
      expect(t.offTheMiddle()).toBeLessThanOrEqual(0.5);
    },
  );

  it("with it off, an edit reveals the caret as before, leaving a line in sight where it is", () => {
    const t = typewriting({ on: false });
    const { m } = t;
    t.caretTo(elementEnd(m, LEFT_SPEECH));
    t.lineAtTheTop();
    typeX(m);
    expect(m.scrolls).toEqual([]);
    scrollTo(0, scrollY + 2000);
    typeX(m);
    expect(m.scrolls).toHaveLength(1);
    expect(lineBox(m, m.view.state.selection.head).top).toBeCloseTo(BAR + 5);
  });

  describe("with it off, an edit keeps room below the caret's line", () => {
    const FOUR_LINES = 4 * ROW_PX;

    function atTheFoot(options: Omit<Typewriting, "on"> = {}, element = LEFT_SPEECH) {
      const { mode = "normal", height = WINDOW.height } = options;
      const t = typewriting({ ...options, on: false });
      const { m } = t;
      const floor = mode === "Focus mode" ? height : height - STATUS_BAR_HEIGHT;
      const room = () => floor - lineBox(m, m.view.state.selection.head).bottom;
      const lineToTheFoot = () => {
        scrollTo(scrollX, scrollY + 1 - room());
        m.scrolls.length = 0;
      };
      t.caretTo(elementEnd(m, element));
      lineToTheFoot();
      return { ...t, room, lineToTheFoot };
    }

    it.each<[string, Omit<Typewriting, "on">, number]>([
      ["at 100%", {}, FOUR_LINES],
      ["at 175%", { zoom: 1.75 }, FOUR_LINES * 1.75],
      ["in Focus mode", { mode: "Focus mode" }, FOUR_LINES],
      ["in a short window, a quarter of the height between the bars", { height: 300 }, 230 / 4],
      ["in a short window in Focus mode at 100%", { mode: "Focus mode", height: 300 }, FOUR_LINES],
      [
        "in a short window in Focus mode at 200%, a quarter of the window",
        { mode: "Focus mode", height: 300, zoom: 2 },
        300 / 4,
      ],
    ])("four lines %s", (_, options, room) => {
      const t = atTheFoot(options);
      typeX(t.m);
      expect(t.room()).toBeLessThanOrEqual(room);
      expect(t.room()).toBeGreaterThan(room - 1);
      typeX(t.m);
      expect(t.m.scrolls).toHaveLength(1);
    });

    it.each(EDITS)("after %s", (_, edit, element) => {
      const t = atTheFoot({}, element);
      edit(t.m);
      expect(t.room()).toBeCloseTo(FOUR_LINES);
    });

    it.each([
      ["Undo", false],
      ["Redo", true],
    ] as const)("after %s", (_, redoing) => {
      const t = atTheFoot();
      typeX(t.m);
      if (redoing) pressKey(UNDO, t.m.view.dom);
      t.lineToTheFoot();
      pressKey(redoing ? REDO : UNDO, t.m.view.dom);
      expect(t.room()).toBeCloseTo(FOUR_LINES);
    });

    it("moving nothing for a line that has it, nor for the caret going to a lower line", () => {
      const t = atTheFoot();
      const { m } = t;
      const { head } = m.view.state.selection;
      m.view.dispatch(m.view.state.tr.setSelection(m.view.state.selection).scrollIntoView());
      expect(m.scrolls).toEqual([]);
      scrollTo(0, scrollY + FOUR_LINES - 1);
      typeX(m);
      expect(m.view.state.selection.head).toBe(head + 1);
      expect(m.scrolls).toEqual([]);
    });

    it.each([
      ["below the line once it fits in that room", 50, "below"],
      ["above the line while it doesn't", 200, "above"],
    ] as const)("placing a suggestion list %s", (_, listHeight, side) => {
      const t = atTheFoot();
      const { m } = t;
      pressKey({ key: "Enter" }, m.view.dom);
      pressKey(TAB, m.view.dom);
      expect(m.view.state.selection.$head.parent.attrs.type).toBe("character");
      const list = document.getElementById("completion") as HTMLElement;
      Object.defineProperty(list, "offsetHeight", { configurable: true, get: () => listHeight });
      t.lineToTheFoot();
      typeAsWebKitGtkAims(m.editor, "m", atTheCaret(m.editor));
      expect(list.hidden).toBe(false);
      expect(t.room()).toBeCloseTo(FOUR_LINES);
      const line = lineBox(m, m.view.state.selection.head);
      const listTop = m.frame.getBoundingClientRect().top + Number.parseFloat(list.style.top);
      const gap = side === "below" ? listTop - line.bottom : line.top - (listTop + listHeight);
      expect(gap).toBeGreaterThan(0);
      expect(gap).toBeLessThan(ROW_PX);
    });
  });

  it("turned on or off, leaves the view where it is and has room below the pages only while on", () => {
    const { m } = typewriting({ on: false });
    scrollTo(0, 3000);
    expect(m.frame.classList.contains("typewriter")).toBe(false);
    m.editor.setTypewriter(true);
    expect(m.frame.classList.contains("typewriter")).toBe(true);
    m.editor.setTypewriter(false);
    expect(m.frame.classList.contains("typewriter")).toBe(false);
    expect([scrollX, scrollY, m.scrolls]).toEqual([0, 3000, []]);
  });

  describe("leaves the view as it would be with it off, until the next edit", () => {
    function viewing(on: boolean) {
      vi.stubGlobal(
        "ResizeObserver",
        class {
          observe() {}
          unobserve() {}
          disconnect() {}
        },
      );
      const topbar = document.createElement("header");
      const sidebar = document.createElement("nav");
      const status = document.createElement("div");
      document.body.append(topbar, sidebar, status);
      let openFind: () => void;
      const t = typewriting({ on }, ({ projection, zoom, jump, inView }) => {
        const found = findBar(topbar, () => {}, projection, inView);
        openFind = found.open;
        return [
          sceneSidebar(
            sidebar,
            projection,
            jump,
            () => {},
            () => {},
            inView,
          ).plugin,
          pagePosition(
            status,
            projection,
            zoom,
            jump,
            () => {},
            () => {},
          ).plugin,
          found.plugin,
        ];
      });
      t.caretTo(textStart(t.m.view.state.doc, (sceneStarts[12] as number) + 1) + 3);
      t.lineAtTheTop();
      const field = (name: string) =>
        topbar.querySelector(`input[aria-label="${name}"]`) as HTMLInputElement;
      const finding = (text: string) => {
        openFind();
        const query = field("Find");
        query.value = text;
        query.dispatchEvent(new Event("input"));
        return query;
      };
      const button = (text: string) =>
        [...topbar.querySelectorAll("button")].find(
          (candidate) => candidate.textContent === text,
        ) as HTMLButtonElement;
      return { ...t, field, finding, button };
    }

    type Viewing = ReturnType<typeof viewing>;

    const farBelow = (m: LaidOutEditor) => elementEnd(m, RIGHT_SPEECH + 40);

    it.each<[string, (v: Viewing) => void]>([
      ["a manual scroll", () => scrollTo(0, scrollY + 1234)],
      [
        "a selection by key",
        ({ m }) =>
          m.view.dispatch(
            m.view.state.tr
              .setSelection(TextSelection.create(m.view.state.doc, farBelow(m)))
              .scrollIntoView(),
          ),
      ],
      [
        "a drag selection",
        ({ m }) => {
          const { doc, selection } = m.view.state;
          const range = TextSelection.create(doc, selection.anchor, farBelow(m));
          m.view.dispatch(
            m.view.state.tr.setSelection(range).setMeta("pointer", true).scrollIntoView(),
          );
        },
      ],
      [
        "Find next",
        ({ finding }) => {
          const query = finding("lamp");
          pressKey({ key: "Enter" }, query);
          pressKey({ key: "Enter" }, query);
        },
      ],
      [
        "Replace, with the script focused",
        ({ m, field, finding, button }) => {
          finding("lamp");
          field("Replace with").value = "lantern";
          m.view.focus();
          button("Replace").click();
        },
      ],
      [
        "Undo and Redo on a Find button",
        ({ m, field, finding, button }) => {
          finding("lamp");
          field("Replace with").value = "lantern";
          const replace = button("Replace");
          replace.click();
          const replaced = m.view.state.doc;
          replace.focus();
          scrollTo(0, scrollY + 900);
          expect(pressKey(UNDO, replace).defaultPrevented).toBe(true);
          expect(m.view.state.doc.eq(replaced)).toBe(false);
          expect(pressKey(REDO, replace).defaultPrevented).toBe(true);
          expect(m.view.state.doc.eq(replaced)).toBe(true);
        },
      ],
      ["a scene jump", ({ m }) => pressKey(ALT_DOWN, m.view.dom)],
      [
        "Go back",
        ({ m }) => {
          pressKey(ALT_DOWN, m.view.dom);
          scrollTo(0, scrollY + 700);
          pressKey(ALT_LEFT, m.view.dom);
        },
      ],
      [
        "a reopened draft",
        ({ m }) => {
          const left = m.editor.place();
          m.editor.open([action("Rain.")]);
          m.editor.open(PAIRED, left);
        },
      ],
    ])("after %s", (_, act) => {
      const seen = (v: Viewing) => {
        act(v);
        const { doc, selection } = v.m.view.state;
        return { x: scrollX, y: scrollY, scrolls: [...v.m.scrolls], doc, selection };
      };
      const off = seen(viewing(false));
      const v = viewing(true);
      const on = seen(v);
      expect({ ...on, doc: on.doc.toJSON(), selection: on.selection.toJSON() }).toEqual({
        ...off,
        doc: off.doc.toJSON(),
        selection: off.selection.toJSON(),
      });
      v.m.view.focus();
      typeX(v.m);
      expect(v.offTheMiddle()).toBeLessThanOrEqual(0.5);
    });
  });
});
