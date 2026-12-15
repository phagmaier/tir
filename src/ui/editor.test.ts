// @vitest-environment happy-dom

import { undo } from "prosemirror-history";
import { AllSelection, TextSelection } from "prosemirror-state";
import { afterEach, describe, expect, it, test, vi } from "vitest";
import { action, cue, dialogue, featureScript, heading } from "../core/fixtures/scripts.ts";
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
  IN_SIGHT,
  inMountedEditors,
  type LaidOutEditor,
  laidOutEditor,
} from "./fixtures/mounted-editor.ts";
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
    m.editor.open(script, { element, offset: 3 });
    expect(m.view.state.selection.empty).toBe(true);
    expect(m.view.state.selection.head).toBe(textStart(m.view.state.doc, element) + 3);
    expect(scrollY).toBeGreaterThan(0);
    expect(document.activeElement).toBe(m.view.dom);
    expect(undo(m.view.state, m.view.dispatch)).toBe(false);
    const opened = m.view.state.doc;
    expect(m.editor.showCaret({ element: 1, offset: 0 })).toBe(true);
    expect(m.view.state.doc).toBe(opened);
    expect(m.view.state.selection.head).toBe(textStart(opened, 1));
  });

  it("starts at the top when the caret names text the script does not hold", () => {
    const m = laidOutEditor(featureScript(12));
    m.editor.open(SPEECH, { element: SPEECH.length, offset: 0 });
    expect(show(m.view.state)[0]).toEqual(heading("|INT. LAMP ROOM - NIGHT"));
    m.editor.open(SPEECH, { element: 1, offset: 17 });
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
    });
  });

  it("puts the caret of a whole-script selection at the end of the last element", () => {
    const m = laidOutEditor(SPEECH);
    m.view.dispatch(m.view.state.tr.setSelection(new AllSelection(m.view.state.doc)));
    expect(m.editor.place().caret).toEqual({ element: SPEECH.length - 1, offset: 11 });
  });
});
