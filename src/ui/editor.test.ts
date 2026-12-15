// @vitest-environment happy-dom

import { undo } from "prosemirror-history";
import { AllSelection, TextSelection } from "prosemirror-state";
import { afterEach, describe, expect, it, test, vi } from "vitest";
import { action, cue, dialogue, featureScript, heading } from "../core/fixtures/scripts.ts";
import { PAGE } from "../core/format.ts";
import type { View } from "../core/places.ts";
import type { Scene, Spot } from "../core/script-map.ts";
import { popupOf } from "./autocomplete.ts";
import { setElementType } from "./commands.ts";
import { type Editor, mountEditor } from "./editor.ts";
import {
  belowTheLastElement,
  betweenElementsBefore,
  elementStart,
  show,
  textStart,
} from "./editor-harness.ts";
import { fromDocument, toNode } from "./editor-model.ts";
import { pressKey } from "./fixtures/keys.ts";
import {
  caretAt,
  IN_SIGHT,
  inMountedEditors,
  type LaidOutEditor,
  laidOutEditor,
  type MountedOptions,
} from "./fixtures/mounted-editor.ts";
import { pagePosition } from "./page-position.ts";
import { PX_PER_INCH, spotTop } from "./projection.ts";
import { sceneSidebar } from "./sidebar.ts";
import { openSpellingMenu, spellingMenu } from "./spelling.ts";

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
  { viewRestored, plugins }: Pick<MountedOptions, "viewRestored" | "plugins"> = {},
) {
  const m = laidOutEditor(SCRIPT, {
    zoom: 1.5,
    bars: { top: BAR, left: sidebar },
    clientWidth: () => across.width,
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

describe("going back after a jump (brief, Page position)", () => {
  function jumping() {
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
        plugins: ({ projection, zoom, jump }) => {
          pages = pagePosition(
            status,
            projection,
            zoom,
            jump,
            () => {},
            (text) => toasts.push(text),
          );
          return [sceneSidebar(sidebar, projection, jump, () => {}).plugin, pages.plugin];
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
