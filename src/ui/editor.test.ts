// @vitest-environment happy-dom

import { undo } from "prosemirror-history";
import { Plugin, TextSelection } from "prosemirror-state";
import { afterEach, describe, expect, it, test, vi } from "vitest";
import { action, cue, dialogue, featureScript, heading } from "../core/fixtures/scripts.ts";
import { popupOf } from "./autocomplete.ts";
import { setElementType, togglePageBreak } from "./commands.ts";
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
  FLOOR,
  IN_SIGHT,
  inMountedEditors,
  type LaidOutEditor,
  laidOutEditor,
} from "./fixtures/mounted-editor.ts";
import { placeOf } from "./fixtures/popups.ts";
import { PITCH_PX } from "./projection.ts";
import { sceneRange, toggleSceneFocus } from "./scene-focus.ts";
import { openSpellingMenu, spellingMenu } from "./spelling.ts";
import { SpellingMenuView } from "./spelling-menu.ts";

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

function caretInto(m: LaidOutEditor, index: number, offset = 0): void {
  const pos = textStart(m.view.state.doc, index) + offset;
  m.view.dispatch(m.view.state.tr.setSelection(TextSelection.create(m.view.state.doc, pos)));
}

function focusScene(m: LaidOutEditor, headingIndex: number): void {
  caretInto(m, headingIndex);
  toggleSceneFocus(m.view.state, m.view.dispatch);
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
  const fresh = laidOutEditor(fromDocument(m.view.state.doc), { zoom: m.zoom() });
  const scene = sceneRange(m.view.state);
  if (scene) {
    fresh.view.dispatch(
      fresh.view.state.tr.setSelection(TextSelection.create(fresh.view.state.doc, scene.from + 1)),
    );
    toggleSceneFocus(fresh.view.state, fresh.view.dispatch);
  }
  return shown(fresh);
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
    const whole = m.projection.displayHeightPx;
    expect(m.view.dom.style.minHeight).toBe(`${whole}px`);
    focusScene(m, 0);
    expect(m.projection.displayHeightPx).toBeLessThan(whole);
    expect(shown(m)).toEqual(freshlyShown(m));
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

  it.each([
    ["with the whole script shown", false],
    ["in a focused scene", true],
  ])(
    "turning a cue into action restyles the speech after it, before the caret is measured, %s",
    (_, focused) => {
      const m = laidOutEditor(SPEECH);
      if (focused) focusScene(m, 0);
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
    },
  );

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

  it("focusing a scene hides the paragraphs outside it, and ending focus shows them again", () => {
    const m = laidOutEditor(SPEECH);
    focusScene(m, 5);
    expect(m.paragraphs().map(([, hidden]) => hidden)).toEqual([
      ...Array(5).fill(true),
      ...Array(4).fill(false),
    ]);
    expect(shown(m)).toEqual(freshlyShown(m));
    toggleSceneFocus(m.view.state, m.view.dispatch);
    expect(shown(m)).toEqual(shown(laidOutEditor(SPEECH)));
  });

  it("a break before the focused scene's heading moves the scene to its own page", () => {
    const m = laidOutEditor(SPEECH);
    focusScene(m, 5);
    caretInto(m, 5);
    togglePageBreak(m.view.state, m.view.dispatch);
    expect(shown(m)).toEqual(freshlyShown(m));
  });
});

describe("a scene coming into focus or leaving it", () => {
  const LATE = 11;
  const lateScene = () => {
    const elements = featureScript(LATE + 1);
    return { elements, heading: elements.findLastIndex((e) => e.type === "sceneHeading") };
  };

  it.each([1, 1.5])(
    "keeps the script where it was, less the pages above the scene, at %s×",
    (zoom) => {
      const { elements, heading: at } = lateScene();
      const m = laidOutEditor(elements, { zoom });
      scrollTo(0, 9000);
      focusScene(m, at);
      const above = m.projection.firstPage - 1;
      expect(above).toBeGreaterThan(1);
      expect(scrollY).toBe(9000 - above * PITCH_PX * zoom);
      toggleSceneFocus(m.view.state, m.view.dispatch);
      expect(scrollY).toBe(9000);
      expect(m.scrolls).toEqual([]);
    },
  );

  it("moves the script by the page a break before the heading adds above it", () => {
    const m = laidOutEditor(SPEECH);
    focusScene(m, 5);
    scrollTo(0, 500);
    caretInto(m, 5);
    m.view.dispatch(
      m.view.state.tr.setNodeMarkup(elementStart(m.view.state.doc, 5), undefined, {
        ...m.view.state.doc.child(5).attrs,
        pageBreakBefore: true,
      }),
    );
    expect(m.projection.firstPage).toBe(2);
    expect(scrollY).toBe(500 - PITCH_PX);
  });

  it("then brings the caret into view", () => {
    const { elements, heading: at } = lateScene();
    const m = laidOutEditor(elements);
    scrollTo(0, 9000);
    m.caretAt(caretAt(400, 790));
    focusScene(m, at);
    const above = m.projection.firstPage - 1;
    expect(m.scrolls).toEqual([[0, 806 - FLOOR + 5]]);
    expect(scrollY).toBe(9000 - above * PITCH_PX + 806 - FLOOR + 5);
  });

  it("then moves the spelling menu to the caret", () => {
    const spellingMenu = new Plugin({ view: (view) => new SpellingMenuView(view, () => {}) });
    const m = laidOutEditor(SPEECH, { plugins: [spellingMenu] });
    const menu = document.getElementById("spelling-menu") as HTMLElement;
    caretInto(m, 6);
    m.view.focus();
    const rain = textStart(m.view.state.doc, 6);
    openSpellingMenu(rain, rain + 4, ["Rains"])(m.view.state, m.view.dispatch);
    expect(menu.hidden).toBe(false);
    const was = placeOf(menu);
    m.caretAt(caretAt(500, 400));
    toggleSceneFocus(m.view.state, m.view.dispatch);
    expect(sceneRange(m.view.state)).not.toBeNull();
    expect(menu.hidden).toBe(false);
    expect(placeOf(menu)).not.toEqual(was);
  });

  it("then moves the autocomplete popup to the caret", () => {
    const m = laidOutEditor([...SPEECH, cue("")]);
    const list = document.getElementById("completion") as HTMLElement;
    caretInto(m, SPEECH.length);
    m.view.focus();
    m.view.dispatch(m.view.state.tr.insertText("ma"));
    expect(list.hidden).toBe(false);
    const was = placeOf(list);
    m.caretAt(caretAt(500, 400));
    toggleSceneFocus(m.view.state, m.view.dispatch);
    expect(placeOf(list)).not.toEqual(was);
  });

  it("refocuses the script, which writes its selection back, after a scene switch or a selection the scene holds in, and only while it has focus", () => {
    const m = laidOutEditor(SPEECH);
    const focus = vi.spyOn(m.view, "focus");
    focusScene(m, 5);
    expect(focus).not.toHaveBeenCalled();
    toggleSceneFocus(m.view.state, m.view.dispatch);
    m.view.focus();
    focus.mockClear();
    focusScene(m, 5);
    expect(focus).toHaveBeenCalledTimes(1);
    caretInto(m, 1);
    expect(focus).toHaveBeenCalledTimes(2);
    caretInto(m, 6);
    expect(focus).toHaveBeenCalledTimes(2);
    const edit = m.view.state.tr.insertText("x", textStart(m.view.state.doc, 6));
    m.view.dispatch(edit.setSelection(TextSelection.create(edit.doc, 1)));
    expect(focus).toHaveBeenCalledTimes(2);
  });

  it("treats Enter at the start of the focused scene's heading as a switch to the empty scene it adds above", () => {
    const m = laidOutEditor(SPEECH);
    m.view.focus();
    focusScene(m, 5);
    const focus = vi.spyOn(m.view, "focus");
    caretInto(m, 5);
    const heading = elementStart(m.view.state.doc, 5);
    pressKey({ key: "Enter" }, m.view.dom);
    expect(m.view.state.doc.childCount).toBe(SPEECH.length + 1);
    expect(sceneRange(m.view.state)).toEqual({ from: heading, to: heading + 2 });
    expect(focus).toHaveBeenCalledTimes(1);
  });

  it("takes no refocus for a caret moved into text outside a focused scene", () => {
    const m = laidOutEditor(SPEECH);
    m.view.focus();
    const focus = vi.spyOn(m.view, "focus");
    m.view.dispatch(m.view.state.tr.setSelection(betweenElementsBefore(m.view.state.doc, 1)));
    expect(m.view.state.selection.$head.depth).toBe(1);
    expect(focus).not.toHaveBeenCalled();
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
    focusScene(m, 0);
    scrollTo(0, 3000);
    m.editor.open(SPEECH);
    expect(scrollY).toBe(0);
    expect(document.activeElement).toBe(m.view.dom);
    expect(sceneRange(m.view.state)).toBeNull();
    expect(m.projection.focusedScene).toBeUndefined();
    expect(shown(m)).toEqual(shown(laidOutEditor(SPEECH, { zoom: 1.5 })));
  });
});
