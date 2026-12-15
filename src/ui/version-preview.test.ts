// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { TextSelection } from "prosemirror-state";
import { afterEach, beforeEach, describe, expect, it, onTestFinished } from "vitest";
import { readClipping } from "../core/clipping.ts";
import { readDraft, writeDraft } from "../core/draft-file.ts";
import { action, cue, dialogue, everyFormat, featureScript } from "../core/fixtures/scripts.ts";
import { newTitlePage, type Script, type Element as ScriptElement } from "../core/model.ts";
import { DEFAULT_SETTINGS } from "../core/settings.ts";
import { Desk } from "./desk.ts";
import { button, el } from "./dom.ts";
import { releaseEscape, takeEscape } from "./escape.ts";
import { pressEscape, pressKey, recordEscapesPassedOn } from "./fixtures/keys.ts";
import { inMountedEditors, laidOutEditor } from "./fixtures/mounted-editor.ts";
import { HEADER_CHANGES, movedDown, scriptBehind } from "./fixtures/script-behind.ts";
import { readNoSelectionBack } from "./fixtures/selection.ts";
import { readOnlyScript } from "./paper.ts";
import { VersionPreview, versionScript } from "./version-preview.ts";

const INDEX = readFileSync(join(import.meta.dirname, "..", "..", "index.html"), "utf8");

function fromIndex(selector: string): HTMLElement {
  const markup = document.createElement("template");
  markup.innerHTML = INDEX.slice(INDEX.indexOf("<body"), INDEX.indexOf("</body>"));
  const found = markup.content.querySelector(selector);
  if (!found) throw new Error(`index.html has no ${selector}`);
  return document.importNode(found, true) as HTMLElement;
}

const LABEL = "Dec 14, 3:42\u202fPM";
const SHORT_END = 18;
const SHORT: Script = {
  titlePage: { ...newTitlePage(), title: "Salt Line" },
  elements: [cue("maya"), dialogue("Six."), action("Rain.")],
};

interface Shown {
  readonly root: HTMLElement;
  readonly toScript: HTMLButtonElement;
  readonly pages: HTMLElement;
  readonly preview: VersionPreview;
  readonly scriptFocused: string[];
  readonly placesKept: string[];
  readonly escapesPassedOn: KeyboardEvent[];
}

let shown: Shown;
let focusingTheScriptScrollsTo: readonly [number, number] | null = null;
let script: ReturnType<typeof scriptBehind> | null = null;

inMountedEditors();

beforeEach(() => {
  const toScript = fromIndex("#back-to-script") as HTMLButtonElement;
  const root = fromIndex("#version-preview");
  const pages = el("div");
  pages.id = "pages";
  const canvas = el("main");
  canvas.append(pages, root);
  document.body.append(toScript, canvas);
  const scriptFocused: string[] = [];
  const placesKept: string[] = [];
  const preview = new VersionPreview(
    root,
    pages,
    () => {
      scriptFocused.push("script");
      if (focusingTheScriptScrollsTo) scrollTo(...focusingTheScriptScrollsTo);
    },
    () => {
      placesKept.push("kept");
      return script?.editor.rememberPlace() ?? (() => {});
    },
  );
  const escapesPassedOn = recordEscapesPassedOn();
  shown = { root, toScript, pages, preview, scriptFocused, placesKept, escapesPassedOn };
});

afterEach(() => {
  shown.preview.close();
  focusingTheScriptScrollsTo = null;
  script = null;
});

const shownScript = () => shown.root.querySelector(".version-pages .script-editor") as HTMLElement;

const printed = () =>
  [...shown.root.querySelectorAll<HTMLElement>(".title-preview [data-print]")]
    .filter((line) => !line.hidden)
    .map((line) => line.textContent);

describe("a version preview", () => {
  it.each([
    ["every format", everyFormat],
    ["a long script", { titlePage: SHORT.titlePage, elements: featureScript(30) }],
  ])(
    "lays out %s page for page as the editor lays out a normal open of the same bytes",
    async (_, version) => {
      const bytes = writeDraft(version);
      const asked: number[][] = [];
      const read = await versionScript(
        async (listing, index) => {
          asked.push([listing, index]);
          return bytes;
        },
        { listing: 3, index: 1, label: LABEL },
      );
      const opened = readDraft(bytes);
      if (!read.ok || !opened.ok) throw new Error("The bytes did not read");
      expect(asked).toEqual([[3, 1]]);
      const { frame, script: paper } = laidOutEditor(opened.script.elements);
      shown.preview.open({ label: LABEL, script: read.script });
      const shownFrame = shown.root.querySelector(".version-pages > .script-frame") as HTMLElement;
      const shownPaper = shownFrame.querySelector(".script") as HTMLElement;
      expect(shownPaper.getAttribute("style")).toBe(paper.getAttribute("style"));
      expect(shownPaper.querySelector(".sheets")?.innerHTML).toBe(
        paper.querySelector(".sheets")?.innerHTML,
      );
      expect(shownPaper.querySelectorAll(".sheet").length).toBeGreaterThan(1);
      const editing = frame.querySelector(".script-editor") as HTMLElement;
      expect(shownScript().innerHTML).toBe(editing.innerHTML);
      expect(shownScript().style.minHeight).toBe(editing.style.minHeight);
      expect(shownScript().contentEditable).toBe("false");
    },
  );

  it("leaves nothing half-open when a version can't be built, keeping one already shown", () => {
    const { root, pages, preview, placesKept, escapesPassedOn } = shown;
    const unbuildable: Script = {
      titlePage: SHORT.titlePage,
      elements: [{ type: "montage", text: "" } as unknown as ScriptElement],
    };
    expect(() => preview.open({ label: LABEL, script: unbuildable })).toThrow();
    expect(root.hidden).toBe(true);
    expect(pages.inert).toBe(false);
    expect(document.documentElement.classList.contains("version-shown")).toBe(false);
    expect(placesKept).toEqual([]);
    const passedOn = pressEscape(document.body);
    expect(escapesPassedOn).toEqual([passedOn]);
    preview.open({ label: LABEL, script: SHORT });
    const text = shownScript().innerHTML;
    expect(() => preview.open({ label: "Dec 15, 9:41\u202fAM", script: unbuildable })).toThrow();
    expect(root.querySelector("#version-heading")?.textContent).toBe(LABEL);
    expect(shownScript().innerHTML).toBe(text);
    expect(root.querySelectorAll(".script-editor")).toHaveLength(1);
  });

  it("prints the version's title page above its script, as the title page shows it", () => {
    shown.preview.open({ label: LABEL, script: everyFormat });
    expect(printed()).toEqual([
      "SALT LINE",
      "Written by",
      "Mara Ellison",
      "Based on the short story by Tomás Ruiz",
      "Mara Ellison\n12 Harbour Row\nPortsmouth\nmara@example.com",
      "Second draft\n26 November 2026",
    ]);
    const sheets = shown.root.querySelector(".version-pages")?.children ?? [];
    expect([...sheets].map((sheet) => sheet.className)).toEqual(["title-preview", "script-frame"]);
    shown.preview.open({ label: LABEL, script: SHORT });
    expect(printed()).toEqual(["SALT LINE", "Written by"]);
  });

  it("opens over the script with focus on itself, named by its version, the script beneath out of reach", () => {
    const { root, pages, preview } = shown;
    preview.open({ label: LABEL, script: SHORT });
    expect(root.hidden).toBe(false);
    expect(pages.inert).toBe(true);
    expect(document.documentElement.classList.contains("version-shown")).toBe(true);
    expect(root.querySelector("#version-heading")?.textContent).toBe(LABEL);
    expect(preview.focus()).toBe(true);
    expect(document.activeElement).toBe(root);
    preview.close();
    expect(root.hidden).toBe(true);
    expect(pages.inert).toBe(false);
    expect(document.documentElement.classList.contains("version-shown")).toBe(false);
    expect(root.querySelector(".version-pages")?.children).toHaveLength(0);
    expect(preview.focus()).toBe(false);
    expect(preview.close()).toBe(false);
  });

  it("shows another version in its place, keeping the place in the script to go back to", () => {
    const { root, preview, placesKept } = shown;
    preview.open({ label: LABEL, script: SHORT });
    const first = shownScript();
    root.scrollTop = 500;
    preview.open({ label: "Dec 15, 9:41\u202fAM", script: everyFormat });
    expect(placesKept).toEqual(["kept"]);
    expect(first.isConnected).toBe(false);
    expect(root.querySelectorAll(".script-editor")).toHaveLength(1);
    expect(root.querySelector("#version-heading")?.textContent).toBe("Dec 15, 9:41\u202fAM");
    expect(root.scrollTop).toBe(0);
    expect(printed()[0]).toBe("SALT LINE");
  });

  it.each([
    ["Esc", () => pressEscape(document.activeElement as Element)],
    ["Esc in its text", () => pressEscape(shownScript().firstElementChild)],
    ["Back to script in the header", () => shown.toScript.click()],
    ["Esc on Back to script", () => pressEscape(shown.toScript)],
  ])(
    "goes back to where the script was scrolled, as it was, by %s, even when focusing the script scrolls",
    (_, goBack) => {
      script = scriptBehind({ from: 52, caret: 300 });
      const left = script.place();
      const { state } = script.editor.view;
      shown.preview.open({ label: LABEL, script: SHORT });
      shown.preview.focus();
      scrollTo(0, 0);
      focusingTheScriptScrollsTo = [0, 40];
      goBack();
      expect(shown.root.hidden).toBe(true);
      expect(shown.scriptFocused).toEqual(["script"]);
      expect(script.place()).toEqual(left);
      expect(script.editor.view.state).toBe(state);
      expect(shown.escapesPassedOn).toEqual([]);
    },
  );

  describe.each([
    ["closed", () => shown.preview.close()],
    ["left for the script", () => shown.toScript.click()],
  ])("%s", (_, leave) => {
    it.each(HEADER_CHANGES)(
      "leaves the script where it was on screen, its caret clear, with $name",
      (change) => {
        script = scriptBehind(change);
        const left = script.place();
        shown.preview.open({ label: LABEL, script: SHORT });
        script.headerBecomes(change.to);
        scrollTo(0, 0);
        focusingTheScriptScrollsTo = [0, 40];
        leave();
        expect(script.place()).toEqual(movedDown(left, change.moved));
      },
    );
  });

  it("leaves an Esc elsewhere, or under a dialog, to whatever has it", () => {
    const { root, preview, escapesPassedOn } = shown;
    const field = el("input");
    document.body.append(field);
    preview.open({ label: LABEL, script: SHORT });
    const fromField = pressEscape(field);
    expect(root.hidden).toBe(false);
    expect(escapesPassedOn).toEqual([fromField]);
    (root.parentElement as HTMLElement).inert = true;
    const underDialog = pressEscape(root);
    expect(root.hidden).toBe(false);
    expect(escapesPassedOn).toEqual([fromField, underDialog]);
  });

  it("takes an Esc only after anything that took it later, as a menu opened over it", () => {
    const { root, preview } = shown;
    preview.open({ label: LABEL, script: SHORT });
    const menu = () => true;
    takeEscape(menu);
    pressEscape(root);
    expect(root.hidden).toBe(false);
    releaseEscape(menu);
    pressEscape(root);
    expect(root.hidden).toBe(true);
  });

  it("leaves Back to script, which the title page shares, alone while it is closed", () => {
    const { toScript, scriptFocused, preview } = shown;
    script = scriptBehind({ from: 52, caret: 300 });
    preview.open({ label: LABEL, script: SHORT });
    preview.close();
    scrollTo(0, 0);
    toScript.click();
    expect(scriptFocused).toEqual([]);
    expect([scrollX, scrollY]).toEqual([0, 0]);
  });
});

function transfer() {
  const data = new Map<string, string>();
  return {
    data,
    clearData: () => data.clear(),
    getData: (type: string) => data.get(type) ?? "",
    setData: (type: string, value: string) => data.set(type, value),
  };
}

const clipboardEvent = (type: string, clipboardData: ReturnType<typeof transfer>) =>
  Object.assign(new Event(type, { bubbles: true, cancelable: true }), { clipboardData });

describe("a version preview's text", () => {
  it("is selected alone by Ctrl+A", () => {
    onTestFinished(readNoSelectionBack());
    const { preview } = shown;
    preview.open({ label: LABEL, script: SHORT });
    preview.focus();
    expect(pressKey({ key: "a", ctrlKey: true }).defaultPrevented).toBe(true);
    const selection = getSelection() as Selection;
    expect(selection.anchorNode).toBe(shownScript());
    expect(selection.anchorOffset).toBe(0);
    expect(selection.focusNode).toBe(shownScript());
    expect(selection.focusOffset).toBe(SHORT.elements.length);
  });
});

describe("a read-only script", () => {
  function selectedInReadOnly(from: number, to: number) {
    const { frame, view } = readOnlyScript(SHORT.elements);
    document.body.append(frame);
    onTestFinished(() => view.destroy());
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, from, to)));
    return { view, dom: view.dom as HTMLElement };
  }

  it("copies as the script copies, in printed Fountain and as a clipping", () => {
    const { dom } = selectedInReadOnly(1, SHORT_END);
    const copied = transfer();
    const copy = clipboardEvent("copy", copied);
    dom.dispatchEvent(copy);
    expect(copy.defaultPrevented).toBe(true);
    expect(copied.data.get("text/plain")).toBe("MAYA\nSix.\n\nRain.");
    const clipping = readClipping(copied.data.get("application/x-tir-clipping") ?? "");
    expect(clipping?.elements).toEqual(SHORT.elements);
  });

  it("leaves selecting by pointer to WebKit, since ProseMirror's own would stop it in a read-only view", () => {
    const { view, dom } = selectedInReadOnly(3, 3);
    view.posAtCoords = () => ({ pos: 3, inside: -1, affinity: 0 });
    const press = new MouseEvent("mousedown", {
      bubbles: true,
      cancelable: true,
      button: 0,
      clientX: 40,
      clientY: 8,
    });
    dom.firstElementChild?.dispatchEvent(press);
    expect(press.defaultPrevented).toBe(false);
    expect(view.state.selection.from).toBe(3);
  });

  it("copies nothing without a selection, leaving the clipboard as it was", () => {
    const { dom } = selectedInReadOnly(3, 3);
    const copied = transfer();
    copied.data.set("text/plain", "Before");
    const copy = clipboardEvent("copy", copied);
    dom.dispatchEvent(copy);
    expect(copy.defaultPrevented).toBe(false);
    expect(Object.fromEntries(copied.data)).toEqual({ "text/plain": "Before" });
  });

  it("offers a drag of its text only as a copy, in the same forms", () => {
    const { dom } = selectedInReadOnly(1, 5);
    const dragged = { ...transfer(), effectAllowed: "all" };
    const drag = Object.assign(new Event("dragstart", { bubbles: true, cancelable: true }), {
      dataTransfer: dragged,
    });
    dom.dispatchEvent(drag);
    expect(drag.defaultPrevented).toBe(false);
    expect(dragged.effectAllowed).toBe("copy");
    expect(dragged.data.get("text/plain")).toBe("MAYA");
    expect(readClipping(dragged.data.get("application/x-tir-clipping") ?? "")?.elements).toEqual([
      cue("maya"),
    ]);
  });

  it("takes no typing, paste, cut or drop", () => {
    const { view, dom } = selectedInReadOnly(1, 5);
    const before = view.state;
    const text = dom.innerHTML;
    for (const key of ["x", "Enter", "Backspace", "Delete", "Tab"]) pressKey({ key }, dom);
    pressKey({ key: "z", ctrlKey: true }, dom);
    pressKey({ key: "1", ctrlKey: true }, dom);
    const pasted = transfer();
    pasted.setData("text/plain", "Pasted.");
    for (const type of ["paste", "cut", "drop"]) {
      dom.dispatchEvent(
        Object.assign(clipboardEvent(type, pasted), {
          dataTransfer: pasted,
          clientX: 0,
          clientY: 0,
        }),
      );
    }
    expect(view.state).toBe(before);
    expect(dom.innerHTML).toBe(text);
    expect(view.editable).toBe(false);
  });
});

const KEYS_THAT_WOULD_EDIT: readonly [string, KeyboardEventInit][] = [
  ["Ctrl+Z", { key: "z", ctrlKey: true }],
  ["Ctrl+Shift+Z", { key: "Z", ctrlKey: true, shiftKey: true }],
  ["Ctrl+Y", { key: "y", ctrlKey: true }],
  ["Ctrl+B", { key: "b", ctrlKey: true }],
  ["Ctrl+1", { key: "1", ctrlKey: true }],
  ["Enter", { key: "Enter" }],
  ["Tab", { key: "Tab" }],
  ["Backspace", { key: "Backspace" }],
  ["Delete", { key: "Delete" }],
  ["a typed letter", { key: "x" }],
  ["Ctrl+V", { key: "v", ctrlKey: true }],
  ["Ctrl+X", { key: "x", ctrlKey: true }],
];

function deskOverAMountedScript() {
  const mounted = laidOutEditor([action("Rain on the glass."), action("The bell rings.")]);
  const { editor, view, frame } = mounted;
  const { pages, root, preview } = shown;
  pages.append(frame);
  const part = (tag: "header" | "aside" | "div" | "section", id: string) => {
    const dom = el(tag);
    dom.id = id;
    return dom;
  };
  const topbar = part("header", "topbar");
  const barLeft = part("div", "bar-left");
  const barRight = part("div", "bar-right");
  topbar.append(barLeft, barRight, shown.toScript);
  const banner = part("div", "sync-banner");
  banner.hidden = true;
  const sidebar = part("aside", "sidebar");
  sidebar.append(button("scene", "INT. HARBOUR - NIGHT"));
  const statusBar = document.getElementById("statusbar") as HTMLElement;
  const statusLeft = part("div", "status-left");
  statusBar.append(statusLeft);
  const canvas = root.parentElement as HTMLElement;
  document.body.prepend(topbar, banner, sidebar);
  const asked: string[] = [];
  new Desk(
    editor,
    DEFAULT_SETTINGS,
    {
      topbar,
      sidebar,
      statusBar,
      statusLeft,
      barLeft,
      barRight,
      pages,
      canvas,
      banner,
      preview: root,
    },
    {
      save: () => {},
      focusScript: () => {
        if (!preview.focus()) view.focus();
      },
      enteredFocusMode: () => {},
      find: () => asked.push("find"),
      goToPage: () => asked.push("goToPage"),
      goToScene: () => asked.push("goToScene"),
      previousScene: () => asked.push("previousScene"),
      nextScene: () => asked.push("nextScene"),
      goBack: () => asked.push("goBack"),
      shortcuts: () => {},
      toast: () => {},
    },
  );
  const end = view.state.doc.child(0).nodeSize - 1;
  view.dispatch(view.state.tr.insertText(" Again.", end));
  view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, 2, 6)));
  return { view, asked, barButton: barRight.querySelector("button") as HTMLButtonElement };
}

describe("a version preview, over the script", () => {
  it("lets no key, paste or cut reach either the script or the version, from the version or from a bar", () => {
    const { view, barButton } = deskOverAMountedScript();
    const { root, preview } = shown;
    preview.open({ label: LABEL, script: SHORT });
    const before = view.state;
    const versionText = shownScript().innerHTML;
    const tryEverything = (focus: () => void, at: () => EventTarget) => {
      for (const [name, init] of KEYS_THAT_WOULD_EDIT) {
        focus();
        pressKey(init, at());
        expect(view.state, name).toBe(before);
      }
      focus();
      const pasted = transfer();
      pasted.setData("text/plain", "Pasted.");
      at().dispatchEvent(clipboardEvent("paste", pasted));
      shownScript().dispatchEvent(clipboardEvent("paste", pasted));
      for (const type of ["mousedown", "mouseup"]) {
        shownScript().dispatchEvent(new MouseEvent(type, { bubbles: true, button: 1 }));
      }
      shownScript().dispatchEvent(clipboardEvent("paste", pasted));
      at().dispatchEvent(clipboardEvent("cut", transfer()));
      shownScript().dispatchEvent(clipboardEvent("cut", transfer()));
      expect(view.state).toBe(before);
      expect(shownScript().innerHTML).toBe(versionText);
    };
    tryEverything(
      () => preview.focus(),
      () => document.activeElement as Element,
    );
    expect(document.activeElement).toBe(root);
    tryEverything(
      () => barButton.focus(),
      () => barButton,
    );
    expect(root.hidden).toBe(false);
  });

  it("sends Find, Go to page, Go to scene, scene jumps and Go back from it to the script", () => {
    const { asked } = deskOverAMountedScript();
    shown.preview.open({ label: LABEL, script: SHORT });
    for (const init of [
      { key: "f", ctrlKey: true },
      { key: "g", ctrlKey: true },
      { key: "G", ctrlKey: true, shiftKey: true },
      { key: "ArrowUp", altKey: true },
      { key: "ArrowDown", altKey: true },
      { key: "ArrowLeft", altKey: true },
    ]) {
      shown.preview.focus();
      expect(pressKey(init).defaultPrevented).toBe(true);
    }
    expect(asked).toEqual([
      "find",
      "goToPage",
      "goToScene",
      "previousScene",
      "nextScene",
      "goBack",
    ]);
  });

  it("lets the same keys from a bar reach the script once it has gone", () => {
    const { view, barButton } = deskOverAMountedScript();
    shown.preview.open({ label: LABEL, script: SHORT });
    shown.preview.close();
    const before = view.state;
    barButton.focus();
    pressKey({ key: "z", ctrlKey: true }, barButton);
    expect(view.state).not.toBe(before);
    expect(view.state.doc.child(0).textContent).toBe("Rain on the glass.");
  });
});
