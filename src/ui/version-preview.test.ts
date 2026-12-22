// @vitest-environment happy-dom
import { TextSelection } from "prosemirror-state";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { readClipping } from "../core/clipping.ts";
import { compareScripts } from "../core/comparison.ts";
import { readDraft, writeDraft } from "../core/draft-file.ts";
import {
  action,
  cue,
  dialogue,
  everyFormat,
  featureScript,
  heading,
} from "../core/fixtures/scripts.ts";
import { newTitlePage, type Script, type Element as ScriptElement } from "../core/model.ts";
import type { Overview } from "../core/overview.ts";
import { DEFAULT_SETTINGS } from "../core/settings.ts";
import { Desk } from "./desk.ts";
import { button, el } from "./dom.ts";
import {
  BEFORE_THE_FIRST_SCENE,
  NO_CHANGES,
  NOT_IN_THIS_DRAFT,
  type ShownComparison,
} from "./draft-comparison.ts";
import { releaseEscape, takeEscape } from "./escape.ts";
import { fromIndex } from "./fixtures/index-markup.ts";
import { pressEscape, pressKey, recordEscapesPassedOn } from "./fixtures/keys.ts";
import { inMountedEditors, laidOutEditor } from "./fixtures/mounted-editor.ts";
import { listedProject } from "./fixtures/projects.ts";
import { HEADER_CHANGES, movedDown, scriptBehind } from "./fixtures/script-behind.ts";
import { focusableOnlyWithATabIndexAsInWebKit, readNoSelectionBack } from "./fixtures/selection.ts";
import { readOnlyScript } from "./paper.ts";
import type { Place } from "./saving.ts";
import { SCREENPLAY_OVERVIEW, WHAT_COUNTS } from "./screenplay-overview.ts";
import { VersionPreview, versionScript } from "./version-preview.ts";

const LABEL = "Dec 14, 3:42\u202fPM";
const DATE = new Date(new Date().getFullYear(), 11, 14, 15, 42).getTime();
const LATER = new Date(new Date().getFullYear(), 11, 15, 9, 41).getTime();
const FIRST_DRAFT = "First Draft.tir";
const ON_FIRST_DRAFT: Place = {
  project: listedProject("Salt Line", { files: [FIRST_DRAFT, "Second Draft.tir"] }),
  file: FIRST_DRAFT,
};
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
  readonly restored: { readonly name: string; readonly script: Script }[];
}

let shown: Shown;
let draftPlace: Place | null = ON_FIRST_DRAFT;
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
  const restored: Shown["restored"] = [];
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
    {
      place: () => draftPlace,
      compare: vi.fn(),
      restore: (name, version) => restored.push({ name, script: version }),
    },
  );
  const escapesPassedOn = recordEscapesPassedOn();
  shown = { root, toScript, pages, preview, scriptFocused, placesKept, escapesPassedOn, restored };
});

afterEach(() => {
  shown.preview.close();
  focusingTheScriptScrollsTo = null;
  script = null;
  draftPlace = ON_FIRST_DRAFT;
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
        { listing: 3, index: 1, label: LABEL, date: DATE },
      );
      const opened = readDraft(bytes);
      if (!read.ok || !opened.ok) throw new Error("The bytes did not read");
      expect(asked).toEqual([[3, 1]]);
      const { frame, script: paper } = laidOutEditor(opened.script.elements);
      shown.preview.open({ label: LABEL, date: DATE, script: read.script });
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

  it("shows no forced-break mark, which only the editor draws", () => {
    const editing = laidOutEditor(everyFormat.elements);
    shown.preview.open({ label: LABEL, date: DATE, script: everyFormat });
    expect(editing.script.querySelectorAll(".break-mark")).toHaveLength(1);
    const shownFrame = shown.root.querySelector(".version-pages > .script-frame") as HTMLElement;
    expect(shownFrame.querySelectorAll(".sheet").length).toBeGreaterThan(1);
    expect(shownFrame.querySelector(".break-marks, .break-mark")).toBeNull();
  });

  it("leaves nothing half-open when a version can't be built, keeping one already shown", () => {
    const { root, pages, preview, placesKept, escapesPassedOn } = shown;
    const unbuildable: Script = {
      titlePage: SHORT.titlePage,
      elements: [{ type: "montage", text: "" } as unknown as ScriptElement],
    };
    expect(() => preview.open({ label: LABEL, date: DATE, script: unbuildable })).toThrow();
    expect(root.hidden).toBe(true);
    expect(pages.inert).toBe(false);
    expect(document.documentElement.classList.contains("version-shown")).toBe(false);
    expect(placesKept).toEqual([]);
    const passedOn = pressEscape(document.body);
    expect(escapesPassedOn).toEqual([passedOn]);
    preview.open({ label: LABEL, date: DATE, script: SHORT });
    const text = shownScript().innerHTML;
    expect(() =>
      preview.open({ label: "Dec 15, 9:41\u202fAM", date: LATER, script: unbuildable }),
    ).toThrow();
    expect(root.querySelector("#version-heading")?.textContent).toBe(LABEL);
    expect(shownScript().innerHTML).toBe(text);
    expect(root.querySelectorAll(".script-editor")).toHaveLength(1);
  });

  it("prints the version's title page above its script, as the title page shows it", () => {
    shown.preview.open({ label: LABEL, date: DATE, script: everyFormat });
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
    shown.preview.open({ label: LABEL, date: DATE, script: SHORT });
    expect(printed()).toEqual(["SALT LINE", "Written by"]);
  });

  it("opens over the script with focus on itself, named by its version, the script beneath out of reach", () => {
    const { root, pages, preview } = shown;
    preview.open({ label: LABEL, date: DATE, script: SHORT });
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
    preview.open({ label: LABEL, date: DATE, script: SHORT });
    const first = shownScript();
    root.scrollTop = 500;
    preview.open({ label: "Dec 15, 9:41\u202fAM", date: LATER, script: everyFormat });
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
      shown.preview.open({ label: LABEL, date: DATE, script: SHORT });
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
        shown.preview.open({ label: LABEL, date: DATE, script: SHORT });
        script.headerBecomes(change.to);
        scrollTo(0, 0);
        focusingTheScriptScrollsTo = [0, 40];
        leave();
        expect(script.place()).toEqual(movedDown(left, change.moved));
      },
    );
  });

  it("leaves an Esc elsewhere, or in a dialog over it while held, to whatever has it", () => {
    const { root, preview, escapesPassedOn } = shown;
    const field = el("input");
    const dialog = el("dialog");
    const inDialog = button("", "Cancel");
    dialog.append(inDialog);
    document.body.append(field, dialog);
    const form = openStep();
    nameField().value = "Night Shoot";
    const fromField = pressEscape(field);
    dialog.showModal();
    onTestFinished(() => dialog.close());
    (root.parentElement as HTMLElement).inert = true;
    inDialog.focus();
    const whileActing = pressEscape(inDialog);
    preview.setEditable(false);
    const whileHeld = pressEscape(inDialog);
    expect(escapesPassedOn).toEqual([fromField, whileActing, whileHeld]);
    expect(root.hidden).toBe(false);
    expect(step()).toBe(form);
    expect(nameField().value).toBe("Night Shoot");
  });

  it.each([
    ["Esc on it", () => shown.root],
    ["Esc on Back to script", () => shown.toScript],
    ["Esc in blank space", () => document.body],
  ])("holds an Esc while a draft action runs, taking it but staying: %s", (_, at) => {
    const { root, preview, escapesPassedOn } = shown;
    preview.open({ label: LABEL, date: DATE, script: SHORT });
    (root.parentElement as HTMLElement).inert = true;
    pressEscape(at());
    expect(root.hidden).toBe(false);
    expect(escapesPassedOn).toEqual([]);
    (root.parentElement as HTMLElement).inert = false;
    pressEscape(at());
    expect(root.hidden).toBe(true);
  });

  it("takes an Esc only after anything that took it later, as a menu opened over it", () => {
    const { root, preview } = shown;
    preview.open({ label: LABEL, date: DATE, script: SHORT });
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
    preview.open({ label: LABEL, date: DATE, script: SHORT });
    preview.close();
    scrollTo(0, 0);
    toScript.click();
    expect(scriptFocused).toEqual([]);
    expect([scrollX, scrollY]).toEqual([0, 0]);
  });
});

const restoreButton = () => shown.root.querySelector("#version-restore") as HTMLButtonElement;
const step = () => shown.root.querySelector<HTMLFormElement>("form.version-restore");
const nameField = () => step()?.querySelector("input") as HTMLInputElement;
const stepButton = (label: string) =>
  [...(step()?.querySelectorAll("button") ?? [])].find(
    (dom) => dom.textContent === label,
  ) as HTMLButtonElement;

function openStep(): HTMLFormElement {
  shown.preview.open({ label: LABEL, date: DATE, script: SHORT });
  restoreButton().click();
  return step() as HTMLFormElement;
}

describe("restoring a version as a new draft (brief, Earlier versions)", () => {
  it("offers to restore from the caption and asks for a name ready to type over", () => {
    shown.preview.open({ label: LABEL, date: DATE, script: SHORT });
    const caption = shown.root.querySelector(".version-caption") as HTMLElement;
    expect(caption.contains(restoreButton())).toBe(true);
    expect(restoreButton().textContent?.trim()).toBe("Restore as new draft…");
    expect(restoreButton().className).toBe("btn");
    expect(step()).toBeNull();
    restoreButton().click();
    const form = step() as HTMLFormElement;
    expect(form.parentElement).toBe(caption);
    expect(form.previousElementSibling?.id).toBe("version-note");
    expect(restoreButton().hidden).toBe(true);
    const field = nameField();
    expect(document.activeElement).toBe(field);
    expect(field.value).toBe("First Draft (from Dec 14)");
    expect([field.selectionStart, field.selectionEnd]).toEqual([0, field.value.length]);
    expect(field.getAttribute("aria-label")).toBe("Name for the new draft");
    expect(field.placeholder).toBe("New draft’s name");
    const note = form.querySelector(`#${field.getAttribute("aria-describedby")}`);
    expect(note?.textContent).toBe(
      "Copies this version into a new draft and opens it. “First Draft” stays as you left it.",
    );
    expect(note?.querySelector("[data-title-draft]")?.textContent).toBe("First Draft");
    expect(
      [...form.querySelectorAll("input, button")].map((dom) =>
        dom instanceof HTMLButtonElement
          ? `${dom.type} ${dom.className}: ${dom.textContent}`
          : "field",
      ),
    ).toEqual(["field", "button btn quiet: Cancel", "submit btn primary: Restore"]);
  });

  it("restores under the name given, and asks for one when none is", () => {
    const form = openStep();
    const field = nameField();
    field.value = "  ";
    form.requestSubmit();
    expect(field.validationMessage).toBe("Enter a draft name.");
    expect(shown.restored).toEqual([]);
    field.value = " Night Shoot ";
    field.dispatchEvent(new Event("input"));
    expect(field.validationMessage).toBe("");
    form.requestSubmit();
    expect(shown.restored).toEqual([{ name: "Night Shoot", script: SHORT }]);
    expect(step()).toBe(form);
  });

  it("closes the step on Esc, back to its button, and leaves on the next Esc", () => {
    openStep();
    pressEscape(nameField());
    expect(step()).toBeNull();
    expect(restoreButton().hidden).toBe(false);
    expect(document.activeElement).toBe(restoreButton());
    expect(shown.root.hidden).toBe(false);
    pressEscape(restoreButton());
    expect(shown.root.hidden).toBe(true);
    expect(shown.escapesPassedOn).toEqual([]);
    expect(shown.restored).toEqual([]);
  });

  it("closes the step by Cancel, back to its button", () => {
    openStep();
    stepButton("Cancel").focus();
    stepButton("Cancel").click();
    expect(step()).toBeNull();
    expect(document.activeElement).toBe(restoreButton());
    expect(shown.root.hidden).toBe(false);
  });

  it("closes only the step on an Esc from Back to script, leaving focus there", () => {
    openStep();
    shown.toScript.focus();
    pressEscape(shown.toScript);
    expect(step()).toBeNull();
    expect(document.activeElement).toBe(shown.toScript);
    expect(shown.root.hidden).toBe(false);
  });

  it("leaves Ctrl+A in the name to the field", () => {
    onTestFinished(readNoSelectionBack());
    openStep();
    getSelection()?.removeAllRanges();
    expect(pressKey({ key: "a", ctrlKey: true }, nameField()).defaultPrevented).toBe(false);
    expect(getSelection()?.anchorNode ?? null).toBeNull();
  });

  it("names a version from another year by its year", () => {
    shown.preview.open({
      label: LABEL,
      date: new Date(2019, 11, 14, 15, 42).getTime(),
      script: SHORT,
    });
    restoreButton().click();
    expect(nameField().value).toBe("First Draft (from Dec 14, 2019)");
  });

  it("names a version by its time too when the project already has a draft of that day", () => {
    draftPlace = {
      project: listedProject("Salt Line", {
        files: [FIRST_DRAFT, "First Draft (from Dec 14).tir"],
      }),
      file: FIRST_DRAFT,
    };
    openStep();
    expect(nameField().value).toBe("First Draft (from Dec 14, 3:42 PM)");
  });

  it("opens no step, and restores from none, while the draft can't be changed", () => {
    const form = openStep();
    draftPlace = null;
    form.requestSubmit();
    expect(shown.restored).toEqual([]);
    stepButton("Cancel").click();
    restoreButton().click();
    expect(step()).toBeNull();
    expect(restoreButton().hidden).toBe(false);
  });

  it("drops an open step when another version takes its place, or when it closes", () => {
    openStep();
    shown.preview.open({ label: "Dec 15, 9:41\u202fAM", date: LATER, script: everyFormat });
    expect(step()).toBeNull();
    expect(restoreButton().hidden).toBe(false);
    restoreButton().click();
    shown.preview.close();
    expect(step()).toBeNull();
    shown.preview.open({ label: LABEL, date: DATE, script: SHORT });
    expect(step()).toBeNull();
    expect(restoreButton().hidden).toBe(false);
  });

  it("withdraws the step, putting focus on the preview if the step had it", () => {
    openStep();
    shown.preview.withdraw();
    expect(step()).toBeNull();
    expect(restoreButton().hidden).toBe(false);
    expect(document.activeElement).toBe(shown.root);
    expect(shown.root.hidden).toBe(false);
    shown.preview.withdraw();
    expect(shown.root.hidden).toBe(false);
  });

  it("puts focus back in an open step", () => {
    openStep();
    shown.toScript.focus();
    expect(shown.preview.focus()).toBe(true);
    expect(document.activeElement).toBe(nameField());
  });

  it("locks the step and its button while Tir holds the window, holding an Esc there", () => {
    const form = openStep();
    shown.preview.setEditable(false);
    expect(form.inert).toBe(true);
    expect(restoreButton().disabled).toBe(true);
    expect(shown.root.querySelector<HTMLButtonElement>("#version-compare")?.disabled).toBe(true);
    pressEscape(shown.root);
    expect(step()).toBe(form);
    expect(shown.root.hidden).toBe(false);
    expect(shown.escapesPassedOn).toEqual([]);
    form.requestSubmit();
    expect(shown.restored).toEqual([]);
    shown.preview.setEditable(true);
    expect(form.inert).toBe(false);
    expect(restoreButton().disabled).toBe(false);
    pressEscape(nameField());
    expect(step()).toBeNull();
    shown.preview.setEditable(false);
    restoreButton().click();
    expect(step()).toBeNull();
    pressEscape(shown.root);
    expect(shown.root.hidden).toBe(false);
    shown.preview.setEditable(true);
    restoreButton().click();
    expect(step()).not.toBeNull();
  });

  it("holds an Esc in the step while a draft action runs", () => {
    const form = openStep();
    (shown.root.parentElement as HTMLElement).inert = true;
    pressEscape(nameField());
    expect(step()).toBe(form);
    expect(shown.escapesPassedOn).toEqual([]);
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

const EARLY: ScriptElement[] = [
  action("FADE IN:"),
  heading("int. kitchen - day"),
  cue("Maya"),
  dialogue("We should go now."),
  action("She waits."),
];
const LATE: ScriptElement[] = [
  heading("int. kitchen - day"),
  cue("Maya"),
  dialogue("We should leave now."),
  action("She waits."),
  heading("ext. yard - day"),
  action("Wind."),
];
const COMPARISON: ShownComparison = {
  other: "Early Pages",
  onScreen: "First Draft",
  changes: compareScripts(EARLY, LATE),
  goTo: vi.fn(),
};

const yard = [heading("EXT. YARD"), action("Wind.")];
const stair = [heading("INT. STAIR"), action("Steps.")];
const MOVED_AND_AMBIGUOUS = compareScripts(
  [...EARLY.slice(1), ...stair, ...yard],
  [...stair, ...LATE.slice(0, 4), ...yard, ...yard],
);

function filterChanges(name: string) {
  const filters = shown.root.querySelector('[aria-label="Filter changes"]') as HTMLElement;
  const control = [...filters.querySelectorAll("button")].find(
    (button) => button.textContent === name,
  ) as HTMLButtonElement;
  control.focus();
  control.click();
  expect(document.activeElement).toBe(control);
  expect([...filters.querySelectorAll('[aria-pressed="true"]')]).toEqual([control]);
  return [...shown.root.querySelectorAll(".comparison-change:not([hidden])")];
}

const MARKS: Readonly<Record<string, readonly [string, string]>> = {
  DEL: ["[-", "-]"],
  INS: ["{+", "+}"],
};

function markedText(line: Element): string {
  return [...line.childNodes]
    .map((node) => {
      const [open, close] = MARKS[node.nodeName] ?? ["", ""];
      return `${open}${node.textContent}${close}`;
    })
    .join("");
}

const comparedChanges = () =>
  [...shown.root.querySelectorAll(".comparison-change")].map((change) =>
    [...change.children].map((part) =>
      part.matches(".comparison-kind")
        ? part.textContent
        : [
            [...(part.querySelector(".comparison-where")?.children ?? [])].map(
              (label) => label.textContent,
            ),
            ...[...part.querySelectorAll(".comparison-line, .comparison-absent")].map((line) =>
              line.matches(".comparison-absent")
                ? line.textContent
                : `${(line as HTMLElement).dataset.type}: ${markedText(line)}`,
            ),
          ],
    ),
  );

describe("a comparison over the script (brief, Comparing drafts)", () => {
  it("offers only actual current passages, including separate destinations for identical candidates", () => {
    const { preview, root } = shown;
    const goTo = vi.fn<ShownComparison["goTo"]>();
    preview.compare({ ...COMPARISON, goTo });
    expect(filterChanges("Removed")[0]?.querySelector("button")).toBeNull();
    const jump = (filter: string, at = 0) => {
      const control = filterChanges(filter)[0]?.querySelectorAll("button")[at] as HTMLButtonElement;
      expect(control.getAttribute("aria-label")).toMatch(/^Go to change:/);
      control.click();
      return control.getAttribute("aria-label");
    };
    jump("Changed");
    jump("Added");
    preview.compare({ ...COMPARISON, changes: MOVED_AND_AMBIGUOUS, goTo });
    jump("Moved");
    expect(jump("Ambiguous")).toContain("Scene 3");
    expect(jump("Ambiguous", 1)).toContain("Scene 4");
    expect(goTo.mock.calls.map(([element, { filter }]) => [element, filter])).toEqual([
      [2, "changed"],
      [4, "added"],
      [2, "moved"],
      [6, "ambiguous"],
      [8, "ambiguous"],
    ]);
    preview.compare(
      { ...COMPARISON, changes: MOVED_AND_AMBIGUOUS, goTo },
      {
        element: 8,
        filter: "ambiguous",
        top: 0,
      },
    );
    expect(document.activeElement?.getAttribute("aria-label")).toContain("Scene 4");
    expect(root.querySelector('[aria-pressed="true"]')?.textContent).toBe("Ambiguous");
    expect(root.querySelector(".comparison-count")?.textContent).toBe("1 of 2 changes");
  });

  it("returns focus when incoming work ends a comparison but leaves a dated preview alone", () => {
    const { preview, root } = shown;
    preview.compare(COMPARISON);
    filterChanges("Changed");
    preview.dismissComparison();
    expect(root.hidden).toBe(true);
    expect(shown.scriptFocused).toEqual(["script"]);
    preview.open({ label: LABEL, date: DATE, script: SHORT });
    preview.dismissComparison();
    expect(root.hidden).toBe(false);
  });

  it("explains a missing change instead of landing on a neighbouring row", () => {
    const { preview, root } = shown;
    for (const changes of [COMPARISON.changes, []]) {
      preview.compare({ ...COMPARISON, changes }, { element: 1, filter: "changed", top: 100 });
      expect(root.querySelector(".comparison-count")?.textContent).toContain("no longer");
      expect(document.activeElement).toBe(root);
    }
  });

  it("opens over the script with focus on itself, named by the other draft, offering no restore", () => {
    const { root, pages, preview } = shown;
    preview.compare(COMPARISON);
    expect(root.hidden).toBe(false);
    expect(pages.inert).toBe(true);
    expect(document.documentElement.classList.contains("version-shown")).toBe(true);
    expect(root.querySelector("#version-heading")?.textContent).toBe("Compared with “Early Pages”");
    const note = root.querySelector("#comparison-note") as HTMLElement;
    expect(root.getAttribute("aria-describedby")).toBe(note.id);
    expect([note.hidden, root.querySelector<HTMLElement>("#version-note")?.hidden]).toEqual([
      false,
      true,
    ]);
    expect(note.querySelector("#comparison-other")?.textContent).toBe("Early Pages");
    expect(root.dataset.shows).toBe("comparison");
    expect(root.querySelector(".script-editor")).toBeNull();
    expect(preview.focus()).toBe(true);
    expect(document.activeElement).toBe(root);
    restoreButton().click();
    expect(step()).toBeNull();
  });

  it("lists each change in script order with each draft's scene and page, and the changed words marked", () => {
    shown.preview.compare(COMPARISON);
    expect(shown.root.querySelector(".comparison-count")?.textContent).toBe("3 of 3 changes");
    expect(comparedChanges()).toEqual([
      [
        "Removed",
        [[`“Early Pages” · ${BEFORE_THE_FIRST_SCENE}`, "p. 1"], "action: FADE IN:"],
        [[`“First Draft” · ${BEFORE_THE_FIRST_SCENE}`, "p. 1"], NOT_IN_THIS_DRAFT],
      ],
      [
        "Changed",
        [
          ["“Early Pages” · Scene 1 · INT. KITCHEN - DAY", "p. 1"],
          "dialogue: We should [-go-] now.",
        ],
        [
          ["“First Draft” · Scene 1 · INT. KITCHEN - DAY", "p. 1"],
          "dialogue: We should {+leave+} now.",
        ],
      ],
      [
        "Added",
        [["“Early Pages” · Scene 1 · INT. KITCHEN - DAY", "p. 1"], NOT_IN_THIS_DRAFT],
        [
          ["“First Draft” · Scene 2 · EXT. YARD - DAY", "p. 1"],
          "sceneHeading: EXT. YARD - DAY",
          "action: Wind.",
        ],
      ],
    ]);
    const onScreen = [...shown.root.querySelectorAll(".comparison-where [data-title-draft]")];
    expect(onScreen.map((name) => name.textContent)).toEqual([
      "First Draft",
      "First Draft",
      "First Draft",
    ]);
  });

  it("labels a move with its edits and lists every ambiguous candidate without pairing them", () => {
    shown.preview.compare({ ...COMPARISON, changes: MOVED_AND_AMBIGUOUS });
    expect(shown.root.querySelector(".comparison-count")?.textContent).toBe("2 of 2 changes");
    expect(comparedChanges()).toEqual([
      [
        "Moved and changed",
        [
          ["“Early Pages” · Scene 1 · INT. KITCHEN - DAY", "p. 1"],
          "sceneHeading: INT. KITCHEN - DAY",
          "character: MAYA",
          "dialogue: We should [-go-] now.",
          "action: She waits.",
        ],
        [
          ["“First Draft” · Scene 2 · INT. KITCHEN - DAY", "p. 1"],
          "sceneHeading: INT. KITCHEN - DAY",
          "character: MAYA",
          "dialogue: We should {+leave+} now.",
          "action: She waits.",
        ],
      ],
      [
        "Ambiguous match",
        [
          ["“Early Pages” · Scene 3 · EXT. YARD", "p. 1"],
          "sceneHeading: EXT. YARD",
          "action: Wind.",
        ],
        [
          ["“First Draft” · Scene 3 · EXT. YARD", "p. 1"],
          "sceneHeading: EXT. YARD",
          "action: Wind.",
        ],
        [
          ["“First Draft” · Scene 4 · EXT. YARD", "p. 1"],
          "sceneHeading: EXT. YARD",
          "action: Wind.",
        ],
      ],
    ]);
  });

  it("filters in place, counting an edited move in both views and all candidates as one match", () => {
    shown.preview.compare({ ...COMPARISON, changes: MOVED_AND_AMBIGUOUS });
    const rows = [...shown.root.querySelectorAll(".comparison-change")];
    const choose = (name: string, expected: string[]) => {
      const visible = filterChanges(name);
      expect(visible.map((row) => row.querySelector("h3")?.textContent)).toEqual(expected);
      expect(shown.root.querySelector('[role="status"]')?.textContent).toBe(
        `${expected.length} of 2 changes`,
      );
      return visible;
    };
    choose("Changed", ["Moved and changed"]);
    choose("Moved", ["Moved and changed"]);
    const ambiguous = choose("Ambiguous", ["Ambiguous match"]);
    expect(ambiguous[0]?.querySelectorAll(".comparison-side")).toHaveLength(3);
    const all = choose("All", ["Moved and changed", "Ambiguous match"]);
    expect(all[0]).toBe(rows[0]);
    expect(all[1]).toBe(rows[1]);
  });

  it("distinguishes an empty category from identical scripts and leaves by Esc from the filter", () => {
    const { preview, root } = shown;
    preview.compare(COMPARISON);
    const choose = (name: string) =>
      filterChanges(name).flatMap((row) =>
        [...row.querySelectorAll(".comparison-line")].map((line) => line.textContent),
      );
    expect(choose("Added")).toEqual(["EXT. YARD - DAY", "Wind."]);
    expect(choose("Removed")).toEqual(["FADE IN:"]);
    expect(choose("Changed")).toEqual(["We should go now.", "We should leave now."]);
    expect(choose("Moved")).toEqual([]);
    expect(root.querySelector(".comparison-count")?.textContent).toBe(
      "0 of 3 changes. No changes match this filter.",
    );
    pressEscape(document.activeElement as Element);
    expect(root.hidden).toBe(true);
    expect(shown.scriptFocused).toEqual(["script"]);
    preview.compare(COMPARISON);
    expect(comparedChanges().map(([kind]) => kind)).toEqual(["Removed", "Changed", "Added"]);
    expect(root.querySelector('[aria-pressed="true"]')?.textContent).toBe("All");
  });

  it("says when the two scripts have the same words and elements", () => {
    shown.preview.compare({ ...COMPARISON, changes: [] });
    expect(shown.root.querySelector(".comparison")?.textContent).toBe(NO_CHANGES);
  });

  it.each([
    ["Esc", () => pressEscape(document.activeElement as Element)],
    ["Back to script in the header", () => shown.toScript.click()],
  ])("goes back to the script as it was left, by %s", (_, goBack) => {
    script = scriptBehind({ from: 52, caret: 300 });
    const left = script.place();
    const { state } = script.editor.view;
    shown.preview.compare(COMPARISON);
    shown.preview.focus();
    scrollTo(0, 0);
    goBack();
    expect(shown.root.hidden).toBe(true);
    expect(shown.scriptFocused).toEqual(["script"]);
    expect(script.place()).toEqual(left);
    expect(script.editor.view.state).toBe(state);
    expect(shown.escapesPassedOn).toEqual([]);
  });

  it("takes the place of a version, and a version takes its place, keeping the place in the script", () => {
    const { root, preview, placesKept } = shown;
    preview.open({ label: LABEL, date: DATE, script: SHORT });
    preview.compare(COMPARISON);
    expect(root.querySelector(".script-editor")).toBeNull();
    preview.open({ label: LABEL, date: DATE, script: SHORT });
    expect(placesKept).toEqual(["kept"]);
    expect(root.dataset.shows).toBe("version");
    expect(root.querySelector(".comparison")).toBeNull();
    expect(root.getAttribute("aria-describedby")).toBe("version-note");
    expect(root.querySelector<HTMLElement>("#comparison-note")?.hidden).toBe(true);
    expect(root.querySelector("#version-heading")?.textContent).toBe(LABEL);
  });

  it("selects the comparison alone by Ctrl+A", () => {
    onTestFinished(readNoSelectionBack());
    shown.preview.compare(COMPARISON);
    shown.preview.focus();
    expect(pressKey({ key: "a", ctrlKey: true }).defaultPrevented).toBe(true);
    const selection = getSelection() as Selection;
    const list = shown.root.querySelector(".comparison");
    expect([selection.anchorNode, selection.focusNode]).toEqual([list, list]);
    expect(selection.toString()).not.toContain("Go to change");
  });
});

describe("the screenplay overview (brief, Screenplay overview)", () => {
  const OVERVIEW: Overview = {
    totals: { pages: 3, scenes: 0, words: 8, dialogue: 2, action: 3 },
    lengths: { scenes: [], average: 0, longest: [] },
    characters: { ranked: [], unnamedWords: 0 },
    locations: { ranked: [], empty: [], unread: [] },
  };

  it("opens over the script under its own name and note, offering neither restore nor compare", () => {
    const { root, pages, preview } = shown;
    preview.overview(OVERVIEW, el("section", "", "Length changes"));
    expect([root.hidden, pages.inert]).toEqual([false, true]);
    expect(root.querySelector("#version-heading")?.textContent).toBe(SCREENPLAY_OVERVIEW);
    const notes = [...root.querySelectorAll<HTMLElement>(".version-note")];
    expect(notes.filter((note) => !note.hidden).map((note) => note.id)).toEqual(["overview-note"]);
    expect(root.getAttribute("aria-describedby")).toBe("overview-note");
    expect(root.querySelector(".overview")?.textContent).toContain(WHAT_COUNTS);
    expect(root.querySelector(".overview")?.lastElementChild?.textContent).toBe("Length changes");
    restoreButton().click();
    expect(step()).toBeNull();
    expect(root.querySelector<HTMLElement>("#back-to-version")?.hidden).toBe(true);
  });

  it.each([
    ["Esc", () => pressEscape(document.activeElement as Element)],
    ["Back to script in the header", () => shown.toScript.click()],
  ])("goes back to the script as it was left, by %s", (_, goBack) => {
    script = scriptBehind({ from: 52, caret: 300 });
    const left = script.place();
    const { state } = script.editor.view;
    shown.preview.overview(OVERVIEW, el("section", "", "Length changes"));
    shown.preview.focus();
    expect(document.activeElement).toBe(shown.root);
    scrollTo(0, 0);
    goBack();
    expect(shown.root.hidden).toBe(true);
    expect(shown.scriptFocused).toEqual(["script"]);
    expect(script.place()).toEqual(left);
    expect(script.editor.view.state).toBe(state);
  });

  it("stays when incoming work ends the comparison it took the place of", () => {
    const { preview, root, placesKept } = shown;
    preview.compare(COMPARISON);
    preview.overview(OVERVIEW, el("section", "", "Length changes"));
    preview.dismissComparison();
    expect(root.hidden).toBe(false);
    expect(root.querySelector(".comparison")).toBeNull();
    expect(placesKept).toEqual(["kept"]);
  });

  it("selects its figures alone by Ctrl+A", () => {
    onTestFinished(readNoSelectionBack());
    shown.preview.overview(OVERVIEW, el("section", "", "Length changes"));
    shown.preview.focus();
    expect(pressKey({ key: "a", ctrlKey: true }).defaultPrevented).toBe(true);
    const selection = getSelection() as Selection;
    const figures = shown.root.querySelector(".overview");
    expect([selection.anchorNode, selection.focusNode]).toEqual([figures, figures]);
  });
});

describe("a version preview's text", () => {
  it("is selected alone by Ctrl+A", () => {
    onTestFinished(readNoSelectionBack());
    const { preview } = shown;
    preview.open({ label: LABEL, date: DATE, script: SHORT });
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
    const scroller = el("div");
    const { frame, view } = readOnlyScript(SHORT.elements, scroller);
    scroller.append(frame);
    document.body.append(scroller);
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

  it("takes a press from the page's selection elsewhere, focusing itself and showing the selection at the press", () => {
    onTestFinished(readNoSelectionBack());
    const { view, dom } = selectedInReadOnly(8, 8);
    focusableOnlyWithATabIndexAsInWebKit(dom);
    const elsewhere = button("btn", "Elsewhere");
    document.body.append(elsewhere);
    elsewhere.focus();
    getSelection()?.selectAllChildren(elsewhere);
    view.posAtCoords = () => ({ pos: 8, inside: -1, affinity: 0 });
    const press = new MouseEvent("mousedown", {
      bubbles: true,
      cancelable: true,
      button: 0,
      clientX: 40,
      clientY: 8,
    });
    dom.firstElementChild?.dispatchEvent(press);
    dom.dispatchEvent(new MouseEvent("mouseup", { bubbles: true, button: 0 }));
    expect(press.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(dom);
    expect(view.state.selection.from).toBe(8);
    const { anchorNode, anchorOffset, isCollapsed } = getSelection() as Selection;
    expect(isCollapsed).toBe(true);
    expect(anchorNode && view.posAtDOM(anchorNode, anchorOffset)).toBe(8);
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
      backToWriting: part("div", "back-to-writing"),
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
      toggleReading: () => {},
      leaveReading: () => {},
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
    preview.open({ label: LABEL, date: DATE, script: SHORT });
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
    shown.preview.open({ label: LABEL, date: DATE, script: SHORT });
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

  it("leaves its naming field the keys a field keeps, reaching neither the script nor a jump", () => {
    const { view, asked } = deskOverAMountedScript();
    shown.preview.open({ label: LABEL, date: DATE, script: SHORT });
    restoreButton().click();
    const before = view.state;
    for (const init of [
      { key: "f", ctrlKey: true },
      { key: "g", ctrlKey: true },
      { key: "G", ctrlKey: true, shiftKey: true },
      { key: "ArrowUp", altKey: true },
      { key: "ArrowDown", altKey: true },
      { key: "ArrowLeft", altKey: true },
      ...KEYS_THAT_WOULD_EDIT.map(([, key]) => key),
    ]) {
      nameField().focus();
      pressKey(init, nameField());
    }
    expect(asked).toEqual([]);
    expect(view.state).toBe(before);
    expect(shown.root.hidden).toBe(false);
    expect(step()).not.toBeNull();
  });

  it("lets the same keys from a bar reach the script once it has gone", () => {
    const { view, barButton } = deskOverAMountedScript();
    shown.preview.open({ label: LABEL, date: DATE, script: SHORT });
    shown.preview.close();
    const before = view.state;
    barButton.focus();
    pressKey({ key: "z", ctrlKey: true }, barButton);
    expect(view.state).not.toBe(before);
    expect(view.state.doc.child(0).textContent).toBe("Rain on the glass.");
  });
});
