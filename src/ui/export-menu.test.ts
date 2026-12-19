// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from "vitest";
import { newTitlePage, type Script } from "../core/model.ts";
import { REFUSAL_REASON, type Refusal } from "../core/pdf-preflight.ts";
import { button } from "./dom.ts";
import type { DraftExport } from "./drafts.ts";
import { ExportMenu, type WarnedPlace } from "./export-menu.ts";
import { focusDialogsAsWebKitDoes } from "./fixtures/dialogs.ts";
import {
  pressEscape,
  pressKey,
  recordEscapesPassedOn,
  SHIFT_TAB_AS_WEBKITGTK_REPORTS_IT,
  TAB,
} from "./fixtures/keys.ts";
import { listedProject } from "./fixtures/projects.ts";
import { settled } from "./fixtures/waits.ts";
import { clearWindow } from "./fixtures/window.ts";
import { CommandError } from "./ipc.ts";
import { SHOW_IN_FOLDER } from "./messages.ts";
import type { Place } from "./saving.ts";
import type { ToastAction } from "./toast.ts";

focusDialogsAsWebKitDoes();

const FIRST = "First Draft.tir";
const ON_SCREEN: Place = { project: listedProject("Salt Line", { files: [FIRST] }), file: FIRST };
const FINISHED: Script = {
  titlePage: { ...newTitlePage(), title: "Salt Line", authors: "Mara Ellison" },
  elements: [
    { type: "sceneHeading", text: "EXT. HARBOUR - DAY" },
    { type: "action", text: "Gulls wheel over the boats." },
  ],
};
const UNTOUCHED: Script = {
  titlePage: newTitlePage(),
  elements: [{ type: "sceneHeading", text: "" }],
};
const BLANK_TITLE = /^Title is blank/;
const NO_AUTHOR = /^Author\(s\) is blank/;
const ONE_FINDING =
  "The script has 1 formatting finding, including any hidden where you are writing.";

function exportMenu(opened = FINISHED) {
  const trigger = button();
  const elsewhere = button("elsewhere", "Elsewhere");
  document.body.append(trigger, elsewhere);
  const runs: DraftExport[] = [];
  const went: { place: WarnedPlace; checked: Script }[] = [];
  let place: Place | null = ON_SCREEN;
  let onScreen = opened;
  let draftMenuDismissals = 0;
  let previewsLeft = 0;
  const toasts: { text: string; action: ToastAction | undefined }[] = [];
  const shownInFolder: number[] = [];
  const told: string[] = [];
  const desktop = { refusal: "" };
  const exports = new ExportMenu(trigger, {
    place: () => place,
    snapshot: () => onScreen,
    exportDraft: (action) => runs.push(action),
    goTo: (place, checked) => went.push({ place, checked }),
    dismissDraftMenu: () => draftMenuDismissals++,
    leavePreview: () => previewsLeft++,
    showExport: async (id) => {
      shownInFolder.push(id);
      if (desktop.refusal) throw new CommandError("other", desktop.refusal);
    },
    toast: (text, action) => toasts.push({ text, action }),
    tell: async (title, message) => {
      told.push(`${title}: ${message}`);
    },
  });
  exports.setPlace(place);
  return {
    trigger,
    elsewhere,
    menu: document.getElementById("export-menu") as HTMLElement,
    exports,
    runs,
    went,
    toasts,
    shownInFolder,
    told,
    desktop,
    escapesPassedOn: recordEscapesPassedOn(),
    draftMenuDismissals: () => draftMenuDismissals,
    previewsLeft: () => previewsLeft,
    holdTheDraft() {
      place = null;
    },
    change(script: Script) {
      onScreen = script;
    },
  };
}

function item(within: ParentNode, label: string): HTMLButtonElement {
  const found = [...within.querySelectorAll("button")].find((dom) => dom.textContent === label);
  if (!found) throw new Error(`No ${label}`);
  return found;
}

const dialog = () => document.querySelector(".export-dialog") as HTMLDialogElement;
const submit = () => (dialog().querySelector("form") as HTMLFormElement).requestSubmit();
const focused = () => document.activeElement?.textContent;
const describing = (dom: HTMLElement) =>
  (dom.getAttribute("aria-describedby") ?? "")
    .split(" ")
    .map((id) => document.getElementById(id)?.textContent)
    .join("");
const warningLines = () => [
  ...dialog().querySelectorAll<HTMLElement>("#export-pdf-warnings[role=status] > *"),
];
const warnings = () => warningLines().map((dom) => dom.textContent);
const choices = () => [...dialog().querySelectorAll<HTMLInputElement>("input[type=radio]")];
const labelOf = (choice?: HTMLInputElement) =>
  choice?.closest("label")?.querySelector("b")?.textContent;
const chosen = () => labelOf(choices().find((choice) => choice.checked));
const choose = (label: string) =>
  choices()
    .find((choice) => labelOf(choice) === label)
    ?.click();

afterEach(() => {
  for (const open of document.querySelectorAll("dialog")) open.close();
  clearWindow();
});

describe("the Export menu", () => {
  it("opens on its button with focus on the first of its three formats", () => {
    const { trigger, menu } = exportMenu();
    expect(menu.hidden).toBe(true);
    trigger.click();
    expect(menu.hidden).toBe(false);
    expect(trigger.getAttribute("aria-expanded")).toBe("true");
    expect([...menu.querySelectorAll("[role=menuitem]")].map((dom) => dom.textContent)).toEqual([
      "Export PDF…",
      "Export Final Draft",
      "Export Fountain",
    ]);
    expect(focused()).toBe("Export PDF…");
  });

  it("goes round its formats with Down, Up, Home and End", () => {
    const { trigger } = exportMenu();
    trigger.click();
    expect(pressKey({ key: "ArrowDown" }).defaultPrevented).toBe(true);
    expect(focused()).toBe("Export Final Draft");
    pressKey({ key: "End" });
    expect(focused()).toBe("Export Fountain");
    pressKey({ key: "ArrowDown" });
    expect(focused()).toBe("Export PDF…");
    pressKey({ key: "ArrowUp" });
    expect(focused()).toBe("Export Fountain");
    pressKey({ key: "Home" });
    expect(focused()).toBe("Export PDF…");
  });

  it("exports Final Draft and Fountain files at once", () => {
    const { trigger, menu, runs } = exportMenu();
    trigger.click();
    item(menu, "Export Final Draft").click();
    expect(menu.hidden).toBe(true);
    trigger.click();
    item(menu, "Export Fountain").click();
    expect(menu.hidden).toBe(true);
    expect(runs).toEqual([{ kind: "exportFdx" }, { kind: "exportFountain" }]);
  });

  it("closes on Esc with focus back on its button, and the window's keys never see that Esc", () => {
    const { trigger, menu, escapesPassedOn } = exportMenu();
    trigger.click();
    expect(pressEscape().defaultPrevented).toBe(true);
    expect(menu.hidden).toBe(true);
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
    expect(document.activeElement).toBe(trigger);
    expect(escapesPassedOn).toEqual([]);
  });

  it("closes when its button is pressed again", () => {
    const { trigger, menu } = exportMenu();
    trigger.click();
    trigger.click();
    expect(menu.hidden).toBe(true);
    expect(document.activeElement).toBe(trigger);
  });

  it("closes on a click or focus outside it, leaving focus there", () => {
    const { trigger, elsewhere, menu } = exportMenu();
    trigger.click();
    elsewhere.click();
    expect(menu.hidden).toBe(true);
    expect(document.activeElement).not.toBe(trigger);
    trigger.click();
    elsewhere.focus();
    expect(menu.hidden).toBe(true);
    expect(document.activeElement).toBe(elsewhere);
  });

  it("closes on Tab, which goes on from its button, and on Shift+Tab, which stays there", () => {
    const { trigger, menu } = exportMenu();
    trigger.click();
    expect(pressKey(TAB).defaultPrevented).toBe(false);
    expect(menu.hidden).toBe(true);
    expect(document.activeElement).toBe(trigger);
    trigger.click();
    expect(pressKey(SHIFT_TAB_AS_WEBKITGTK_REPORTS_IT).defaultPrevented).toBe(true);
    expect(menu.hidden).toBe(true);
    expect(document.activeElement).toBe(trigger);
  });

  it("dismisses the draft menu as it opens, so a delete still being checked asks nothing over it", () => {
    const { trigger, draftMenuDismissals } = exportMenu();
    expect(draftMenuDismissals()).toBe(0);
    trigger.click();
    expect(draftMenuDismissals()).toBe(1);
    expect(focused()).toBe("Export PDF…");
  });

  it("leaves a version preview as it opens, so what it exports is the draft on screen", () => {
    const { trigger, previewsLeft } = exportMenu();
    expect(previewsLeft()).toBe(0);
    trigger.click();
    expect(previewsLeft()).toBe(1);
    expect(focused()).toBe("Export PDF…");
  });

  it("stays closed while the window holds the draft, as during another draft action", () => {
    const { trigger, menu, holdTheDraft, previewsLeft } = exportMenu();
    holdTheDraft();
    trigger.click();
    expect(menu.hidden).toBe(true);
    expect(previewsLeft()).toBe(0);
  });

  it("shows its button only with a draft to export, and closes when the draft changes", () => {
    const { trigger, menu, exports } = exportMenu();
    expect(trigger.hidden).toBe(false);
    trigger.click();
    exports.setPlace(null);
    expect(menu.hidden).toBe(true);
    expect(trigger.hidden).toBe(true);
  });
});

describe("an export's Show in folder", () => {
  const PDF = { shown: "~/Downloads/Salt-Line_2.pdf", id: 4 };
  const FDX = { shown: "~/Downloads/Salt-Line_3.fdx", id: 5 };
  const rows = (menu: HTMLElement) =>
    [...menu.querySelectorAll("[role=menuitem]")].map((dom) => dom.textContent);

  it("comes with the toast that names the file written, and shows that file", async () => {
    const { exports, toasts, shownInFolder } = exportMenu();
    exports.exported(PDF);
    exports.exported(FDX);
    expect(toasts.map(({ text, action }) => [text, action?.label])).toEqual([
      ["Exported to ~/Downloads/Salt-Line_2.pdf", SHOW_IN_FOLDER],
      ["Exported to ~/Downloads/Salt-Line_3.fdx", SHOW_IN_FOLDER],
    ]);
    toasts[0]?.action?.run();
    toasts[1]?.action?.run();
    await settled();
    expect(shownInFolder).toEqual([PDF.id, FDX.id]);
  });

  it("stays in the menu after the formats once there is an export, for the latest one", async () => {
    const { trigger, menu, exports, shownInFolder } = exportMenu();
    exports.exported(PDF);
    exports.exported(FDX);
    trigger.click();
    expect(rows(menu)).toEqual([
      "Export PDF…",
      "Export Final Draft",
      "Export Fountain",
      SHOW_IN_FOLDER,
    ]);
    expect(menu.querySelectorAll("hr")).toHaveLength(1);
    expect(item(menu, SHOW_IN_FOLDER).title).toBe(FDX.shown);
    expect(item(menu, SHOW_IN_FOLDER).getAttribute("aria-label")).toBe(
      "Show in folder, Salt-Line_3.fdx",
    );
    pressKey({ key: "End" });
    expect(focused()).toBe(SHOW_IN_FOLDER);
    (document.activeElement as HTMLElement).click();
    expect(menu.hidden).toBe(true);
    await settled();
    expect(shownInFolder).toEqual([FDX.id]);
  });

  it("explains a file it cannot show without calling the export failed", async () => {
    const { exports, toasts, told, desktop } = exportMenu();
    exports.exported(PDF);
    desktop.refusal =
      "“Salt-Line_2.pdf” is no longer in ~/Downloads. Tir exported it, but it has since been moved, renamed or deleted.";
    toasts[0]?.action?.run();
    await settled();
    expect(told).toEqual([`${SHOW_IN_FOLDER}: ${desktop.refusal}`]);
  });
});

describe("the PDF options", () => {
  it("offer three title pages, say what the last two leave in, and open on Export", () => {
    const { trigger, menu, exports } = exportMenu();
    trigger.click();
    item(menu, "Export PDF…").click();
    expect(menu.hidden).toBe(true);
    expect(exports.dialogOpen).toBe(true);
    expect(describing(dialog())).toBe(
      "“First Draft”, page for page as Tir shows it, on white paper.",
    );
    const group = dialog().querySelector("[role=radiogroup]") as HTMLElement;
    expect(group.getAttribute("aria-label")).toBe("Title page");
    expect([...group.querySelectorAll("label b")].map((dom) => dom.textContent)).toEqual([
      "Standard",
      "Title only",
      "No title page",
    ]);
    expect(describing(group)).toMatch(
      /not out of the script, its scene bookmarks or the file name/,
    );
    expect(focused()).toBe("Export");
  });

  it("export the title page chosen, and start on Standard each time", () => {
    const { trigger, menu, runs, exports } = exportMenu();
    const ask = () => {
      trigger.click();
      item(menu, "Export PDF…").click();
      expect(chosen()).toBe("Standard");
    };
    for (const label of ["Title only", "No title page"]) {
      ask();
      choose(label);
      expect(chosen()).toBe(label);
      submit();
      expect(exports.dialogOpen).toBe(false);
    }
    ask();
    choose("Title only");
    item(dialog(), "Cancel").click();
    ask();
    submit();
    expect(runs).toEqual([
      { kind: "exportPdf", script: FINISHED, titlePage: "titleOnly" },
      { kind: "exportPdf", script: FINISHED, titlePage: "none" },
      { kind: "exportPdf", script: FINISHED, titlePage: "standard" },
    ]);
  });

  it("warn of what the chosen title page lacks as the choice changes, then of formatting for any choice", () => {
    const { trigger, menu } = exportMenu(UNTOUCHED);
    trigger.click();
    item(menu, "Export PDF…").click();
    const standard = [
      expect.stringMatching(BLANK_TITLE),
      expect.stringMatching(NO_AUTHOR),
      ONE_FINDING,
    ];
    expect(warnings()).toEqual(standard);
    expect(describing(dialog())).toContain(warnings().join(""));
    expect(focused()).toBe("Export");
    choose("Title only");
    expect(warnings()).toEqual([expect.stringMatching(BLANK_TITLE), ONE_FINDING]);
    choose("No title page");
    expect(warnings()).toEqual([ONE_FINDING]);
    choose("Standard");
    expect(warnings()).toEqual(standard);
  });

  it("export once despite warnings, and nothing when cancelled", () => {
    const { trigger, menu, runs, exports } = exportMenu(UNTOUCHED);
    trigger.click();
    item(menu, "Export PDF…").click();
    item(dialog(), "Cancel").click();
    expect(runs).toEqual([]);
    trigger.click();
    item(menu, "Export PDF…").click();
    submit();
    expect(exports.dialogOpen).toBe(false);
    expect(runs).toEqual([{ kind: "exportPdf", script: UNTOUCHED, titlePage: "standard" }]);
  });

  it("export the script they checked, and check the one on screen each time they open", () => {
    const { trigger, menu, runs, change } = exportMenu(FINISHED);
    trigger.click();
    item(menu, "Export PDF…").click();
    expect(warnings()).toEqual([]);
    change(UNTOUCHED);
    submit();
    expect(runs).toEqual([{ kind: "exportPdf", script: FINISHED, titlePage: "standard" }]);
    trigger.click();
    item(menu, "Export PDF…").click();
    expect(warnings()).toHaveLength(3);
  });

  it("close on Esc alone, exporting nothing, with focus back on the Export button", () => {
    const { trigger, menu, runs, escapesPassedOn } = exportMenu();
    trigger.click();
    item(menu, "Export PDF…").click();
    expect(pressEscape(dialog().querySelector("button")).defaultPrevented).toBe(true);
    expect(dialog().open).toBe(false);
    expect(document.activeElement).toBe(trigger);
    expect(escapesPassedOn).toEqual([]);
    expect(runs).toEqual([]);
  });

  it("close when the draft on screen changes", () => {
    const { trigger, menu, exports } = exportMenu();
    trigger.click();
    item(menu, "Export PDF…").click();
    exports.setPlace(ON_SCREEN);
    expect(dialog().open).toBe(false);
  });
});

describe("the PDF options' warnings", () => {
  const BLANK_TITLE_FIELD = { field: "title", from: 0, to: 0 } as const;
  const BLANK_AUTHORS = { field: "authors", from: 0, to: 0 } as const;
  const FIRST_FINDING = { finding: 0 };
  const askPdf = (opened = UNTOUCHED) => {
    const menu = exportMenu(opened);
    menu.trigger.click();
    item(menu.menu, "Export PDF…").click();
    return menu;
  };

  it("are buttons that keep the line and leave the region announcing only what changes", () => {
    askPdf();
    const region = dialog().querySelector("#export-pdf-warnings") as HTMLElement;
    expect(region.getAttribute("aria-atomic")).toBe("false");
    expect(warningLines().map((dom) => [dom.tagName, dom.getAttribute("type")])).toEqual([
      ["BUTTON", "button"],
      ["BUTTON", "button"],
      ["BUTTON", "button"],
    ]);
    expect(focused()).toBe("Export");
  });

  it.each([
    ["the blank title", 0, BLANK_TITLE_FIELD],
    ["the missing author", 1, BLANK_AUTHORS],
    ["the formatting findings", 2, FIRST_FINDING],
  ])("go from %s to its place, closing without exporting", (_, line, place) => {
    const { runs, went, exports } = askPdf();
    warningLines()[line]?.click();
    expect(exports.dialogOpen).toBe(false);
    expect(runs).toEqual([]);
    expect(went).toEqual([{ place, checked: UNTOUCHED }]);
  });

  it("go from the title page chosen, with the script they checked", () => {
    const { went, change } = askPdf();
    choose("Title only");
    change(FINISHED);
    warningLines()[0]?.click();
    expect(went).toEqual([{ place: BLANK_TITLE_FIELD, checked: UNTOUCHED }]);
  });

  it("keep the lines a change of title page leaves, adding and removing only the others", () => {
    askPdf();
    const region = dialog().querySelector("#export-pdf-warnings") as HTMLElement;
    const [title, author, formatting] = warningLines();
    const changes = new MutationObserver(() => {});
    changes.observe(region, { childList: true, subtree: true, characterData: true });
    const changed = () =>
      changes
        .takeRecords()
        .flatMap((record) => [
          ...[...record.removedNodes].map((node) => `- ${node.textContent}`),
          ...[...record.addedNodes].map((node) => `+ ${node.textContent}`),
        ]);
    choose("Title only");
    expect(changed()).toEqual([`- ${author?.textContent}`]);
    expect(warningLines()).toEqual([title, formatting]);
    choose("No title page");
    expect(changed()).toEqual([`- ${title?.textContent}`]);
    choose("Standard");
    expect(changed().sort()).toEqual([`+ ${author?.textContent}`, `+ ${title?.textContent}`]);
    expect(warningLines()[2]).toBe(formatting);
    expect(warnings()).toEqual([
      expect.stringMatching(BLANK_TITLE),
      expect.stringMatching(NO_AUTHOR),
      ONE_FINDING,
    ]);
    changes.disconnect();
  });

  it("go once from the line chosen, and nowhere when the next options close", () => {
    const { trigger, menu, went } = askPdf();
    warningLines()[0]?.click();
    trigger.click();
    item(menu, "Export PDF…").click();
    pressEscape(dialog().querySelector("button"));
    trigger.click();
    item(menu, "Export PDF…").click();
    item(dialog(), "Cancel").click();
    expect(went).toEqual([{ place: BLANK_TITLE_FIELD, checked: UNTOUCHED }]);
  });

  it("go nowhere when the options close by Esc, Cancel, Export or a change of draft", () => {
    const { trigger, menu, went, exports } = askPdf();
    pressEscape(dialog().querySelector("button"));
    trigger.click();
    item(menu, "Export PDF…").click();
    item(dialog(), "Cancel").click();
    trigger.click();
    item(menu, "Export PDF…").click();
    submit();
    trigger.click();
    item(menu, "Export PDF…").click();
    exports.setPlace(ON_SCREEN);
    expect(went).toEqual([]);
  });
});

describe("a refused PDF", () => {
  const SIGN = { element: 1, from: 13, to: 16 };
  const HYPHEN = { element: 3, from: 7, to: 8 };
  const CONTACT_MARK = { field: "contact", from: 4, to: 5 } as const;
  const REFUSAL: Refusal = {
    listed: [
      { text: "Title page, Contact, in “mara✓”: Courier Prime has no “✓”.", place: CONTACT_MARK },
      { text: "Page 1, in “Ζωή.”: Courier Prime has no “Ζ”. It is in 1 more place.", place: SIGN },
      { text: "Page 2, in “hos­pital”: The invisible character U+00AD…", place: HYPHEN },
    ],
    unlisted: 2,
  };
  const rows = () => [...dialog().querySelectorAll(".export-refusal > *")];
  const row = (index: number) => rows()[index] as HTMLElement;

  it("lists what the PDF can't print as the message does, with focus on the first it can go to", () => {
    const { exports } = exportMenu();
    void exports.showRefusal("First Draft", REFUSAL);
    expect(dialog().open).toBe(true);
    expect(dialog().querySelector("h2")?.textContent).toBe("Tir could not export “First Draft”");
    expect(describing(dialog())).toBe(`${REFUSAL_REASON}:`);
    expect(rows().map((dom) => dom.textContent)).toEqual([
      ...REFUSAL.listed.map(({ text }) => text),
      "…and 2 more.",
    ]);
    expect(rows().map((dom) => dom.tagName)).toEqual(["BUTTON", "BUTTON", "BUTTON", "P"]);
    expect(document.activeElement).toBe(row(0));
    expect([...dialog().querySelectorAll(".actions button")].map((dom) => dom.textContent)).toEqual(
      ["Close"],
    );
  });

  it.each([
    [0, CONTACT_MARK],
    [1, SIGN],
    [2, HYPHEN],
  ])("goes to the place of the one chosen, closing", async (index, place) => {
    const { exports } = exportMenu();
    const chosen = exports.showRefusal("First Draft", REFUSAL);
    row(index).click();
    expect(dialog().open).toBe(false);
    expect(await chosen).toEqual(place);
  });

  it("goes nowhere when closed by Esc or Close, or when the draft on screen changes", async () => {
    const { exports } = exportMenu();
    const escaped = exports.showRefusal("First Draft", REFUSAL);
    expect(pressEscape(row(1)).defaultPrevented).toBe(true);
    expect(await escaped).toBeNull();
    const closed = exports.showRefusal("First Draft", REFUSAL);
    item(dialog(), "Close").click();
    expect(await closed).toBeNull();
    const replaced = exports.showRefusal("First Draft", REFUSAL);
    exports.setPlace(ON_SCREEN);
    expect(await replaced).toBeNull();
  });

  it("offers Close alone when nothing it lists has a place to go to", () => {
    const { exports } = exportMenu();
    void exports.showRefusal("First Draft", {
      listed: [{ text: "Page 3: …", place: null }],
      unlisted: 0,
    });
    expect(rows().map((dom) => dom.tagName)).toEqual(["DIV"]);
    expect(focused()).toBe("Close");
  });
});
