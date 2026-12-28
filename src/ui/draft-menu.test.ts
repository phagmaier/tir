// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { Coverage } from "./backup.ts";
import { button } from "./dom.ts";
import {
  type ChosenVersion,
  COMPARE_WITH,
  DraftMenu,
  EARLIER_VERSIONS,
  type HistoryLimit,
  LIMIT_LINE,
  LOOKING_UP,
  NO_OTHER_DRAFT,
  NONE_LISTED,
  NONE_YET,
  NOT_ATTRIBUTED,
  NOT_READ,
  OLDER_NOT_SEARCHED,
  type VersionList,
  WHEN_TIR_RECORDS,
} from "./draft-menu.ts";
import type { DraftChange } from "./drafts.ts";
import { focusDialogsAsWebKitDoes } from "./fixtures/dialogs.ts";
import { pressEscape, pressKey, recordEscapesPassedOn } from "./fixtures/keys.ts";
import { listedProject } from "./fixtures/projects.ts";
import { flush, settled } from "./fixtures/waits.ts";
import { clearWindow } from "./fixtures/window.ts";
import { CommandError } from "./ipc.ts";
import type { Library } from "./library.ts";
import { DATE_UNKNOWN } from "./messages.ts";
import type { Place } from "./saving.ts";
import { SCREENPLAY_OVERVIEW } from "./screenplay-overview.ts";

focusDialogsAsWebKitDoes();

const FIRST = "First Draft.tir";
const SECOND = "Second Draft.tir";
const THIRD = "Third Draft.tir";

const project = (drafts: readonly string[]) => listedProject("Salt Line", { files: drafts });

interface Lookup {
  readonly folder: string;
  readonly file: string;
  readonly answer: PromiseWithResolvers<VersionList>;
}

interface Opened {
  readonly trigger: HTMLButtonElement;
  readonly menu: HTMLElement;
  readonly draftMenu: DraftMenu;
  readonly runs: DraftChange[];
  readonly escapesPassedOn: KeyboardEvent[];
  readonly coverage: PromiseWithResolvers<Coverage>;
  readonly lookups: Lookup[];
  readonly previewed: ChosenVersion[];
  readonly compared: string[];
  readonly focusedForOverview: (Element | null)[];
  movePlace(place: Place | null): void;
}

function draftMenu(
  drafts: readonly string[] = [FIRST, SECOND],
  list: () => Promise<Library> = async () => ({
    names: ["Salt Line"],
    projects: [{ ...project(drafts), edited: { [FIRST]: Date.now() } }],
    unreadable: [],
  }),
): Opened {
  const trigger = button();
  const elsewhere = button("elsewhere", "Elsewhere");
  document.body.append(trigger, elsewhere);
  const runs: DraftChange[] = [];
  const coverage = Promise.withResolvers<Coverage>();
  const lookups: Lookup[] = [];
  const previewed: ChosenVersion[] = [];
  const compared: string[] = [];
  const focusedForOverview: (Element | null)[] = [];
  const shown = project(drafts);
  let place: Place | null = { project: shown, file: FIRST };
  const draftMenu = new DraftMenu(trigger, {
    place: () => place,
    list,
    versions: (folder, file) => {
      const answer = Promise.withResolvers<VersionList>();
      lookups.push({ folder, file, answer });
      return answer.promise;
    },
    preview: (chosen) => previewed.push(chosen),
    overview: () => focusedForOverview.push(document.activeElement),
    compare: (file) => compared.push(file),
    changeDraft: (action) => runs.push(action),
    backupOf: () => coverage.promise,
  });
  draftMenu.setPlace(place);
  const escapesPassedOn = recordEscapesPassedOn();
  return {
    trigger,
    menu: document.getElementById("draft-menu") as HTMLElement,
    draftMenu,
    runs,
    escapesPassedOn,
    coverage,
    lookups,
    previewed,
    compared,
    focusedForOverview,
    movePlace(next) {
      place = next;
    },
  };
}

function item(within: ParentNode, label: string): HTMLButtonElement {
  const found = [...within.querySelectorAll("button")].find((dom) =>
    dom.textContent?.startsWith(label),
  );
  if (!found) throw new Error(`No ${label}`);
  return found;
}

function placeAt(dom: Element, box: Partial<DOMRect>): void {
  const rect = { left: 0, right: 0, top: 0, bottom: 0, width: 0, height: 0, ...box };
  dom.getBoundingClientRect = () => rect as DOMRect;
}

function openDialog(): HTMLDialogElement {
  return document.querySelector(".draft-dialog") as HTMLDialogElement;
}

afterEach(() => {
  for (const dialog of document.querySelectorAll("dialog")) dialog.close();
  clearWindow();
});

describe("the draft menu", () => {
  it("opens on its button with focus on the draft on screen", () => {
    const { trigger, menu } = draftMenu();
    trigger.click();
    expect(menu.hidden).toBe(false);
    expect(trigger.getAttribute("aria-expanded")).toBe("true");
    expect(document.activeElement?.getAttribute("aria-current")).toBe("true");
    expect(document.activeElement?.textContent).toContain("First Draft");
  });

  it("closes on Esc with focus back on its button, and the window's keys never see that Esc", () => {
    const { trigger, menu, escapesPassedOn } = draftMenu();
    trigger.click();
    const escaped = pressEscape();
    expect(menu.hidden).toBe(true);
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
    expect(document.activeElement).toBe(trigger);
    expect(escaped.defaultPrevented).toBe(true);
    expect(escapesPassedOn).toEqual([]);
    const after = pressEscape();
    expect(after.defaultPrevented).toBe(false);
    expect(escapesPassedOn).toEqual([after]);
  });

  it("closes when its button is pressed again, with focus on the button", () => {
    const { trigger, menu } = draftMenu();
    trigger.click();
    trigger.click();
    expect(menu.hidden).toBe(true);
    expect(document.activeElement).toBe(trigger);
  });

  it("closes on a click outside it, leaving focus where the click put it", () => {
    const { trigger, menu } = draftMenu();
    trigger.click();
    const elsewhere = document.querySelector(".elsewhere") as HTMLButtonElement;
    elsewhere.click();
    expect(menu.hidden).toBe(true);
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
    expect(document.activeElement).not.toBe(trigger);
  });

  it("stays open for a click inside it", () => {
    const { trigger, menu } = draftMenu();
    trigger.click();
    menu.click();
    expect(menu.hidden).toBe(false);
  });

  it("closes when focus moves out of it", () => {
    const { trigger, menu } = draftMenu();
    trigger.click();
    (document.querySelector(".elsewhere") as HTMLButtonElement).focus();
    expect(menu.hidden).toBe(true);
    expect(document.activeElement?.className).toBe("elsewhere");
  });

  it("goes round its enabled items with Down and Up, past a Delete it cannot do", () => {
    const { trigger } = draftMenu([FIRST]);
    trigger.click();
    expect(pressKey({ key: "ArrowDown" }).defaultPrevented).toBe(true);
    expect(document.activeElement?.textContent).toMatch(/^Duplicate draft…/);
    pressKey({ key: "ArrowUp" });
    pressKey({ key: "ArrowUp" });
    expect(document.activeElement?.textContent).toBe(EARLIER_VERSIONS);
    pressKey({ key: "ArrowUp" });
    expect(document.activeElement?.textContent).toBe(SCREENPLAY_OVERVIEW);
    pressKey({ key: "ArrowUp" });
    expect(document.activeElement?.textContent).toBe("Rename…");
    pressKey({ key: "ArrowDown" });
    pressKey({ key: "ArrowDown" });
    pressKey({ key: "ArrowDown" });
    expect(document.activeElement?.textContent).toContain("First Draft");
  });

  it("is a group, not an ARIA menu, so its Duplicate draft form takes Tab and typing", () => {
    const { trigger, menu } = draftMenu();
    trigger.click();
    expect(menu.getAttribute("role")).toBe("group");
    item(menu, "Duplicate draft…").click();
    const tab = pressKey({ key: "Tab" });
    expect(tab.defaultPrevented).toBe(false);
    expect(pressKey({ key: "a" }).defaultPrevented).toBe(false);
    expect(menu.hidden).toBe(false);
  });

  it("dates each draft by its last edit, and leaves the dates blank when the library cannot be listed", async () => {
    const shown = draftMenu();
    shown.trigger.click();
    await flush();
    expect(shown.menu.querySelector("[aria-current] small")?.textContent).toBe("Now");
    document.body.replaceChildren();
    const unlisted = draftMenu([FIRST, SECOND], () => Promise.reject(new Error("Unreadable")));
    unlisted.trigger.click();
    await flush();
    expect(unlisted.menu.hidden).toBe(false);
    expect(unlisted.menu.querySelector("[aria-current] small")?.textContent).toBe("");
  });

  it("leaves Down to the Duplicate draft form's name field", () => {
    const { trigger, menu } = draftMenu();
    trigger.click();
    item(menu, "Duplicate draft…").click();
    const field = document.activeElement as HTMLInputElement;
    expect(field.getAttribute("aria-label")).toBe("Name for the new draft");
    const down = pressKey({ key: "ArrowDown" });
    expect(down.defaultPrevented).toBe(false);
    expect(document.activeElement).toBe(field);
  });

  it("switches to another draft, and only closes for the draft on screen", () => {
    const { trigger, menu, runs } = draftMenu();
    trigger.click();
    item(menu, "First Draft").click();
    expect(menu.hidden).toBe(true);
    expect(document.activeElement).toBe(trigger);
    expect(runs).toEqual([]);
    trigger.click();
    item(menu, "Second Draft").click();
    expect(runs).toEqual([{ kind: "switch", file: SECOND }]);
  });

  it("closes before it asks for the screenplay overview, for a project's only draft too", () => {
    const { trigger, menu, focusedForOverview } = draftMenu([FIRST]);
    trigger.click();
    item(menu, SCREENPLAY_OVERVIEW).click();
    expect(menu.hidden).toBe(true);
    expect(focusedForOverview).toEqual([trigger]);
  });

  it("duplicates under the name given, and asks for one when none is", () => {
    const { trigger, menu, runs } = draftMenu();
    trigger.click();
    item(menu, "Duplicate draft…").click();
    const form = menu.querySelector("form") as HTMLFormElement;
    const field = form.querySelector("input") as HTMLInputElement;
    field.value = "  ";
    form.requestSubmit();
    expect(field.validationMessage).toBe("Enter a draft name.");
    expect(menu.hidden).toBe(false);
    field.value = " Night Shoot ";
    field.dispatchEvent(new Event("input"));
    expect(field.validationMessage).toBe("");
    form.requestSubmit();
    expect(menu.hidden).toBe(true);
    expect(runs).toEqual([{ kind: "duplicate", name: "Night Shoot" }]);
  });

  it("takes no Esc while a composition is under way", () => {
    const { trigger, menu } = draftMenu();
    trigger.click();
    const composing = pressKey({ key: "Escape", isComposing: true });
    expect(menu.hidden).toBe(false);
    expect(composing.defaultPrevented).toBe(false);
  });

  it("opens under its button, inside the window, and follows it as the window resizes", () => {
    const { trigger, menu } = draftMenu();
    Object.defineProperty(document.documentElement, "clientWidth", {
      value: 1000,
      configurable: true,
    });
    Object.defineProperty(menu, "offsetWidth", { value: 200 });
    placeAt(trigger, { left: 120, bottom: 40 });
    trigger.click();
    expect(menu.style.left).toBe("120px");
    expect(menu.style.getPropertyValue("--draft-menu-top")).toBe("48px");
    placeAt(trigger, { left: 2, bottom: 30 });
    window.dispatchEvent(new Event("resize"));
    expect(menu.style.left).toBe("8px");
    expect(menu.style.getPropertyValue("--draft-menu-top")).toBe("38px");
    placeAt(trigger, { left: 5000, bottom: 30 });
    window.dispatchEvent(new Event("resize"));
    expect(menu.style.left).toBe("792px");
  });

  it("leaves focus where it is when the draft on screen changes with the menu closed", () => {
    const { draftMenu: drafts } = draftMenu();
    const elsewhere = document.querySelector(".elsewhere") as HTMLButtonElement;
    elsewhere.focus();
    drafts.setPlace({ project: project([FIRST, SECOND]), file: SECOND });
    expect(document.activeElement).toBe(elsewhere);
  });

  it("names the draft on screen on its button, which hides for a draft its project does not list", () => {
    const { trigger, draftMenu: drafts } = draftMenu();
    drafts.setPlace({ project: project([FIRST, SECOND]), file: SECOND });
    expect(trigger.hidden).toBe(false);
    expect(trigger.title).toBe("Second Draft");
    expect(trigger.querySelector(".draft-label")?.textContent).toBe("Second Draft");
    drafts.setPlace({ project: project([FIRST]), file: SECOND });
    expect(trigger.hidden).toBe(true);
  });

  it("closes when the draft on screen changes", () => {
    const { trigger, menu, draftMenu: drafts } = draftMenu();
    trigger.click();
    drafts.setPlace(null);
    expect(menu.hidden).toBe(true);
    expect(trigger.hidden).toBe(true);
  });
});

describe("the draft menu's dialogs", () => {
  it("keeps its Esc through the close event of a dialog it replaced", () => {
    const { trigger, menu } = draftMenu();
    trigger.click();
    item(menu, "Rename…").click();
    const dialog = openDialog();
    dialog.dispatchEvent(new Event("close"));
    const pressed = pressEscape();
    expect(pressed.defaultPrevented).toBe(true);
    expect(dialog.open).toBe(false);
  });

  it("rename: Esc closes the dialog alone, and the window's keys never see that Esc", () => {
    const { trigger, menu, runs, escapesPassedOn, draftMenu: drafts } = draftMenu();
    trigger.click();
    item(menu, "Rename…").click();
    const dialog = openDialog();
    expect(dialog.open).toBe(true);
    expect(drafts.dialogOpen).toBe(true);
    expect(menu.hidden).toBe(true);
    const field = dialog.querySelector("input") as HTMLInputElement;
    expect(field.value).toBe("First Draft");
    const escaped = pressEscape(field);
    expect(dialog.open).toBe(false);
    expect(escaped.defaultPrevented).toBe(true);
    expect(escapesPassedOn).toEqual([]);
    expect(runs).toEqual([]);
    expect(document.activeElement).toBe(trigger);
    const after = pressEscape(trigger);
    expect(after.defaultPrevented).toBe(false);
  });

  it("rename: asks for a name, closes without a change for the same one, and renames to a new one", () => {
    const { trigger, menu, runs } = draftMenu();
    trigger.click();
    item(menu, "Rename…").click();
    const dialog = openDialog();
    const field = dialog.querySelector("input") as HTMLInputElement;
    const form = dialog.querySelector("form") as HTMLFormElement;
    field.value = " ";
    form.requestSubmit();
    expect(field.validationMessage).toBe("Enter a draft name.");
    expect(dialog.open).toBe(true);
    field.value = " First Draft ";
    field.dispatchEvent(new Event("input"));
    form.requestSubmit();
    expect(dialog.open).toBe(false);
    expect(runs).toEqual([]);
    trigger.click();
    item(menu, "Rename…").click();
    const renamed = openDialog().querySelector("input") as HTMLInputElement;
    renamed.value = "Night Shoot";
    (openDialog().querySelector("form") as HTMLFormElement).requestSubmit();
    expect(runs).toEqual([{ kind: "rename", name: "Night Shoot" }]);
  });

  it("rename: undo clears a rejected name and redo still cannot submit it", () => {
    const { trigger, menu, runs } = draftMenu();
    trigger.click();
    item(menu, "Rename…").click();
    const field = document.activeElement as HTMLInputElement;
    const form = openDialog().querySelector("form") as HTMLFormElement;
    field.value = " ";
    field.dispatchEvent(new Event("input"));
    form.requestSubmit();
    expect(field.validationMessage).toBe("Enter a draft name.");
    pressKey({ key: "z", ctrlKey: true });
    expect(field.value).toBe("First Draft");
    expect(field.validationMessage).toBe("");
    pressKey({ key: "y", ctrlKey: true });
    form.requestSubmit();
    expect(field.validationMessage).toBe("Enter a draft name.");
    expect(runs).toEqual([]);
    pressEscape();
  });

  it("rename: Cancel closes it", () => {
    const { trigger, menu, runs } = draftMenu();
    trigger.click();
    item(menu, "Rename…").click();
    item(openDialog(), "Cancel").click();
    expect(openDialog().open).toBe(false);
    expect(runs).toEqual([]);
  });

  it("closes on a click on the dimmed window around it, not on a click in it", () => {
    const { trigger, menu } = draftMenu();
    const at = (target: Element, clientX: number, clientY: number) =>
      target.dispatchEvent(new MouseEvent("click", { bubbles: true, clientX, clientY }));
    for (const [x, y] of [
      [-1, 20],
      [301, 20],
      [150, -1],
      [150, 201],
    ] as const) {
      trigger.click();
      item(menu, "Rename…").click();
      const dialog = openDialog();
      placeAt(dialog, { left: 0, right: 300, top: 0, bottom: 200 });
      at(dialog.querySelector("h2") as HTMLElement, x, y);
      expect(dialog.open).toBe(true);
      at(dialog, 150, 100);
      expect(dialog.open).toBe(true);
      at(dialog, x, y);
      expect(dialog.open, `${x}, ${y}`).toBe(false);
    }
  });

  it("delete: Esc closes the dialog", async () => {
    const { trigger, menu, coverage, escapesPassedOn } = draftMenu();
    trigger.click();
    item(menu, "Delete draft…").click();
    coverage.resolve("all");
    await flush();
    pressEscape(openDialog().querySelector("button"));
    expect(openDialog().open).toBe(false);
    expect(escapesPassedOn).toEqual([]);
  });

  it("rename after delete is described by nothing", async () => {
    const { trigger, menu, coverage } = draftMenu();
    trigger.click();
    item(menu, "Delete draft…").click();
    coverage.resolve("none");
    await flush();
    item(openDialog(), "Cancel").click();
    trigger.click();
    item(menu, "Rename…").click();
    expect(openDialog().hasAttribute("aria-describedby")).toBe(false);
  });

  it("delete: says how much GitHub holds, and deletes once confirmed", async () => {
    const { trigger, menu, runs, coverage } = draftMenu();
    trigger.click();
    item(menu, "Delete draft…").click();
    expect(menu.hidden).toBe(true);
    expect(openDialog().open).toBe(false);
    coverage.resolve("none");
    await flush();
    const dialog = openDialog();
    expect(dialog.open).toBe(true);
    expect(dialog.querySelector("h2")?.textContent).toBe("Delete “First Draft”?");
    expect(dialog.getAttribute("aria-describedby")).toBe("draft-delete-warning");
    expect(dialog.querySelector("#draft-delete-warning")?.textContent).toMatch(
      /^This draft will be deleted from this machine\. /,
    );
    (dialog.querySelector("form") as HTMLFormElement).requestSubmit();
    expect(dialog.open).toBe(false);
    expect(runs).toEqual([{ kind: "delete" }]);
  });

  it("delete: asks nothing once another draft has taken the screen", async () => {
    const { trigger, menu, coverage, movePlace } = draftMenu();
    trigger.click();
    item(menu, "Delete draft…").click();
    movePlace({ project: project([FIRST, SECOND]), file: SECOND });
    coverage.resolve("none");
    await flush();
    expect(openDialog().open).toBe(false);
  });

  it("delete: asks nothing once the menu has opened again meanwhile", async () => {
    const { trigger, menu, coverage } = draftMenu();
    trigger.click();
    item(menu, "Delete draft…").click();
    trigger.click();
    coverage.resolve("none");
    await flush();
    expect(openDialog().open).toBe(false);
  });

  it("delete: asks nothing once the menu is dismissed meanwhile, as when Export opens", async () => {
    const { trigger, menu, coverage, draftMenu: drafts } = draftMenu();
    trigger.click();
    item(menu, "Delete draft…").click();
    drafts.dismiss();
    coverage.resolve("none");
    await flush();
    expect(openDialog().open).toBe(false);
  });

  it("closes, with the menu, when the draft on screen changes", () => {
    const { trigger, menu, draftMenu: drafts } = draftMenu();
    trigger.click();
    item(menu, "Rename…").click();
    drafts.setPlace(null);
    expect(openDialog().open).toBe(false);
  });
});

const THIS_YEAR = new Date().getFullYear();
const at = (year: number, month: number, day: number, hour: number, minute: number, second = 0) =>
  new Date(year, month, day, hour, minute, second).getTime();
const listed = (dates: readonly number[], limits: readonly HistoryLimit[] = []): VersionList => ({
  listing: 1,
  versions: dates.map((date) => ({ date })),
  limits,
});
const TWO = [at(THIS_YEAR, 0, 15, 9, 41), at(THIS_YEAR, 0, 14, 18, 2)];
const COULD_NOT_READ =
  "Tir could not read the library's history, so it can't look up this draft's versions. Could not read.";

function expandVersions({ trigger, menu }: Opened): HTMLButtonElement {
  if (menu.hidden) trigger.click();
  const toggle = item(menu, EARLIER_VERSIONS);
  toggle.focus();
  toggle.click();
  return toggle;
}

function shownLine(line: Element): string {
  if (line instanceof HTMLOListElement) return `list of ${line.children.length}`;
  if (line.querySelector(".spin")) return `spinning ${line.textContent}`;
  if (line.classList.contains("warned") && line.querySelector("svg")) {
    return `warned ${line.textContent}`;
  }
  return line.textContent ?? "";
}

function versionsShown(menu: HTMLElement): string[] {
  const section = menu.querySelector("#draft-versions");
  if (!section) return [];
  return [...section.children]
    .flatMap((child) => (child.getAttribute("role") === "status" ? [...child.children] : [child]))
    .map(shownLine);
}

function announced(menu: HTMLElement): string[] {
  const status = menu.querySelector("#draft-versions > [role=status]");
  return status ? [...status.children].map(shownLine) : [];
}

const rowLabels = (menu: HTMLElement) =>
  [...menu.querySelectorAll(".version")].map((row) => row.textContent);

const versionList = (menu: HTMLElement) => menu.querySelector(".version-list") as HTMLOListElement;

const versionRows = (menu: HTMLElement) => [
  ...menu.querySelectorAll<HTMLButtonElement>(".version-list .version"),
];

const asked = ({ lookups }: Opened) => lookups.map(({ folder, file }) => `${folder}/${file}`);

describe("the draft menu's comparisons (brief, Comparing drafts)", () => {
  const counterparts = (menu: HTMLElement) =>
    [...menu.querySelectorAll(".draft-counterpart")].map((row) => row.textContent);

  it("lists the project's other drafts under Compare with, and compares the one chosen, closing the menu", () => {
    const { trigger, menu, compared, runs } = draftMenu([FIRST, SECOND, THIRD]);
    trigger.click();
    const toggle = item(menu, COMPARE_WITH);
    expect(counterparts(menu)).toEqual([]);
    toggle.focus();
    toggle.click();
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(document.getElementById(toggle.getAttribute("aria-controls") ?? "")).not.toBeNull();
    expect(counterparts(menu)).toEqual(["Second Draft", "Third Draft"]);
    expect(document.activeElement).toBe(toggle);
    pressKey({ key: "ArrowDown" });
    pressKey({ key: "ArrowDown" });
    expect(document.activeElement?.textContent).toBe("Third Draft");
    (document.activeElement as HTMLButtonElement).click();
    expect(menu.hidden).toBe(true);
    expect(compared).toEqual([THIRD]);
    expect(runs).toEqual([]);
  });

  it("compares nothing when the menu closes or Compare with collapses, and opens collapsed again", () => {
    const { trigger, menu, compared } = draftMenu();
    trigger.click();
    const toggle = item(menu, COMPARE_WITH);
    toggle.click();
    toggle.click();
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(toggle.hasAttribute("aria-controls")).toBe(false);
    expect(counterparts(menu)).toEqual([]);
    toggle.click();
    pressEscape();
    expect(menu.hidden).toBe(true);
    trigger.click();
    expect(item(menu, COMPARE_WITH).getAttribute("aria-expanded")).toBe("false");
    expect(counterparts(menu)).toEqual([]);
    expect(compared).toEqual([]);
  });

  it("can't compare a project's only draft, and says why", () => {
    const { trigger, menu } = draftMenu([FIRST]);
    trigger.click();
    const toggle = item(menu, COMPARE_WITH);
    expect(toggle.disabled).toBe(true);
    expect(toggle.textContent).toBe(`${COMPARE_WITH}${NO_OTHER_DRAFT}`);
  });
});

describe("the draft menu's earlier versions", () => {
  it("looks up the draft on screen with a spinner, and keeps focus on Earlier versions", () => {
    const opened = draftMenu();
    opened.trigger.click();
    expect(item(opened.menu, EARLIER_VERSIONS).hasAttribute("aria-controls")).toBe(false);
    const toggle = expandVersions(opened);
    expect(asked(opened)).toEqual(["Salt Line/First Draft.tir"]);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(toggle.getAttribute("aria-controls")).toBe("draft-versions");
    expect(versionsShown(opened.menu)).toEqual([`spinning ${LOOKING_UP}`]);
    expect(announced(opened.menu)).toEqual([`spinning ${LOOKING_UP}`]);
    expect(document.activeElement).toBe(toggle);
    toggle.click();
    expect(toggle.hasAttribute("aria-controls")).toBe(false);
  });

  it("lists recorded versions by date and time under a count, in the order Tir found them", async () => {
    const opened = draftMenu();
    const toggle = expandVersions(opened);
    const dates = [
      at(THIS_YEAR, 0, 15, 9, 41),
      at(THIS_YEAR, 0, 16, 8, 0),
      at(THIS_YEAR - 1, 11, 14, 11, 5),
    ];
    opened.lookups[0]?.answer.resolve(listed(dates));
    await flush();
    expect(versionsShown(opened.menu)).toEqual([
      "3 recorded versions",
      "list of 3",
      WHEN_TIR_RECORDS,
    ]);
    expect(rowLabels(opened.menu)).toEqual([
      expect.stringMatching(/^Jan 15, 9:41\sAM$/),
      expect.stringMatching(/^Jan 16, 8:00\sAM$/),
      expect.stringMatching(new RegExp(`^Dec 14, ${THIS_YEAR - 1}, 11:05\\sAM$`)),
    ]);
    expect([...opened.menu.querySelectorAll("time")].map((time) => time.dateTime)).toEqual(
      dates.map((date) => new Date(date).toISOString()),
    );
    expect(document.activeElement).toBe(toggle);
  });

  it("keeps a version whose date is out of range in its place, as Date unknown", async () => {
    const opened = draftMenu();
    expandVersions(opened);
    const dates = [at(THIS_YEAR, 0, 15, 9, 41), 1e13 * 1000, at(THIS_YEAR, 0, 15, 9, 41, 30)];
    opened.lookups[0]?.answer.resolve(listed(dates));
    await flush();
    expect(versionsShown(opened.menu)).toEqual([
      "3 recorded versions",
      "list of 3",
      WHEN_TIR_RECORDS,
    ]);
    expect(rowLabels(opened.menu)).toEqual([
      expect.stringMatching(/^Jan 15, 9:41\sAM$/),
      DATE_UNKNOWN,
      expect.stringMatching(/^Jan 15, 9:41\sAM$/),
    ]);
    const rows = [...opened.menu.querySelectorAll(".version")];
    expect(rows.map((row) => row.querySelector("time")?.dateTime ?? null)).toEqual([
      new Date(dates[0] as number).toISOString(),
      null,
      new Date(dates[2] as number).toISOString(),
    ]);
  });

  it("shows a result it can't list as a failure, not a spinner", async () => {
    const opened = draftMenu();
    expandVersions(opened);
    opened.lookups[0]?.answer.resolve({ listing: 1 } as VersionList);
    await flush();
    expect(versionsShown(opened.menu)).toEqual([expect.stringMatching(/^warned \S.*\.$/)]);
    expect(announced(opened.menu)).toHaveLength(1);
  });

  it("counts one version as one", async () => {
    const opened = draftMenu();
    expandVersions(opened);
    opened.lookups[0]?.answer.resolve(listed(TWO.slice(0, 1)));
    await flush();
    expect(versionsShown(opened.menu)).toEqual([
      "1 recorded version",
      "list of 1",
      WHEN_TIR_RECORDS,
    ]);
  });

  it("adds seconds only to neighbouring versions that would read the same", async () => {
    const opened = draftMenu();
    expandVersions(opened);
    opened.lookups[0]?.answer.resolve(
      listed([
        at(THIS_YEAR, 0, 14, 15, 42, 59),
        at(THIS_YEAR, 0, 14, 15, 42, 7),
        at(THIS_YEAR, 0, 14, 15, 40, 30),
      ]),
    );
    await flush();
    expect(rowLabels(opened.menu)).toEqual([
      expect.stringMatching(/^Jan 14, 3:42:59\sPM$/),
      expect.stringMatching(/^Jan 14, 3:42:07\sPM$/),
      expect.stringMatching(/^Jan 14, 3:40\sPM$/),
    ]);
  });

  it("holds 10,000 versions, which Home, End and the Page keys move among, not round the menu", async () => {
    const opened = draftMenu();
    expandVersions(opened);
    const start = at(THIS_YEAR, 0, 1, 9, 0);
    opened.lookups[0]?.answer.resolve(
      listed(Array.from({ length: 10_000 }, (_, older) => start - older * 180_000)),
    );
    await flush();
    expect(versionsShown(opened.menu)).toEqual([
      "10,000 recorded versions",
      "list of 10000",
      WHEN_TIR_RECORDS,
    ]);
    const list = versionList(opened.menu);
    const rows = versionRows(opened.menu);
    Object.defineProperty(list, "clientHeight", { value: 224 });
    Object.defineProperty(rows[0], "offsetHeight", { value: 28 });
    const focusedRow = () => rows.indexOf(document.activeElement as HTMLButtonElement);
    rows[0]?.focus();
    expect(pressKey({ key: "PageDown" }).defaultPrevented).toBe(true);
    expect(focusedRow()).toBe(8);
    expect(pressKey({ key: "ArrowDown" }).defaultPrevented).toBe(true);
    expect(focusedRow()).toBe(9);
    pressKey({ key: "PageUp" });
    expect(focusedRow()).toBe(1);
    pressKey({ key: "PageUp" });
    expect(focusedRow()).toBe(0);
    pressKey({ key: "End" });
    expect(focusedRow()).toBe(9_999);
    pressKey({ key: "PageDown" });
    expect(focusedRow()).toBe(9_999);
    pressKey({ key: "Home" });
    expect(focusedRow()).toBe(0);
  });

  it("says when none are recorded yet, and when Tir records", async () => {
    const opened = draftMenu();
    expandVersions(opened);
    opened.lookups[0]?.answer.resolve(listed([]));
    await flush();
    expect(versionsShown(opened.menu)).toEqual([NONE_YET, WHEN_TIR_RECORDS]);
  });

  it("shows why history could not be read, with nothing that looks like an empty list", async () => {
    const opened = draftMenu();
    expandVersions(opened);
    opened.lookups[0]?.answer.reject(new CommandError("other", COULD_NOT_READ));
    await flush();
    expect(versionsShown(opened.menu)).toEqual([`warned ${COULD_NOT_READ}`]);
    expect(announced(opened.menu)).toEqual([`warned ${COULD_NOT_READ}`]);
  });

  it("looks again when expanded after a failure, and lists what it finds", async () => {
    const opened = draftMenu();
    const toggle = expandVersions(opened);
    opened.lookups[0]?.answer.reject(new CommandError("other", COULD_NOT_READ));
    await flush();
    toggle.click();
    toggle.click();
    expect(opened.lookups).toHaveLength(2);
    expect(versionsShown(opened.menu)).toEqual([`spinning ${LOOKING_UP}`]);
    opened.lookups[1]?.answer.resolve(listed(TWO));
    await flush();
    expect(versionsShown(opened.menu)).toEqual([
      "2 recorded versions",
      "list of 2",
      WHEN_TIR_RECORDS,
    ]);
  });

  it.each<[readonly HistoryLimit[], readonly string[]]>([
    [["olderNotSearched"], [OLDER_NOT_SEARCHED]],
    [["unreadable"], [NOT_READ]],
    [["shallowBoundary"], [NOT_READ]],
    [["missingDraftBytes"], [NOT_READ]],
    [["uncertain"], [NOT_ATTRIBUTED]],
    [["uncertainStart"], [NOT_ATTRIBUTED]],
    [
      [
        "uncertainStart",
        "olderNotSearched",
        "uncertain",
        "unreadable",
        "shallowBoundary",
        "missingDraftBytes",
      ],
      [OLDER_NOT_SEARCHED, NOT_READ, NOT_ATTRIBUTED],
    ],
  ])("notes %j between the count and the list", async (limits, noted) => {
    const opened = draftMenu();
    expandVersions(opened);
    opened.lookups[0]?.answer.resolve(listed(TWO, limits));
    await flush();
    expect(versionsShown(opened.menu)).toEqual([
      "2 recorded versions",
      ...noted.map((line) => `warned ${line}`),
      "list of 2",
      WHEN_TIR_RECORDS,
    ]);
    expect(announced(opened.menu)).toEqual([
      "2 recorded versions",
      ...noted.map((line) => `warned ${line}`),
    ]);
  });

  it.each<[readonly HistoryLimit[], string]>([
    [["uncertainStart"], NOT_ATTRIBUTED],
    [["unreadable"], NOT_READ],
  ])("never says none are recorded yet when %j leaves nothing to list", async (limits, noted) => {
    const opened = draftMenu();
    expandVersions(opened);
    opened.lookups[0]?.answer.resolve(listed([], limits));
    await flush();
    expect(versionsShown(opened.menu)).toEqual([NONE_LISTED, `warned ${noted}`]);
    expect(announced(opened.menu)).toEqual([NONE_LISTED, `warned ${noted}`]);
  });

  it("has a line for each incomplete history the Rust side can report", () => {
    const rust = readFileSync(
      join(import.meta.dirname, "..", "..", "src-tauri", "src", "git", "versions.rs"),
      "utf8",
    );
    const variants = rust.match(/pub\(crate\) enum Limit \{([^}]*)\}/)?.[1] ?? "";
    const limits = [...variants.matchAll(/^\s*(\w+),$/gm)].map(
      ([, variant = ""]) => variant.charAt(0).toLowerCase() + variant.slice(1),
    );
    expect(limits).toHaveLength(6);
    expect(Object.keys(LIMIT_LINE).sort()).toEqual(limits.sort());
  });

  it("looks up once at a time: collapsing, reopening and expanding again wait for the same lookup", async () => {
    const opened = draftMenu();
    const toggle = expandVersions(opened);
    toggle.click();
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(versionsShown(opened.menu)).toEqual([]);
    toggle.click();
    pressEscape();
    expandVersions(opened);
    expect(opened.lookups).toHaveLength(1);
    opened.lookups[0]?.answer.resolve(listed(TWO));
    await flush();
    expect(versionsShown(opened.menu)).toEqual([
      "2 recorded versions",
      "list of 2",
      WHEN_TIR_RECORDS,
    ]);
  });

  it("looks again for the same draft after a catch-up, once the earlier lookup ends, and never shows its result", async () => {
    const opened = draftMenu();
    expandVersions(opened);
    opened.draftMenu.withdraw();
    expect(opened.menu.hidden).toBe(true);
    expandVersions(opened);
    expect(opened.lookups).toHaveLength(1);
    opened.lookups[0]?.answer.resolve(listed(TWO.slice(0, 1)));
    await settled();
    expect(asked(opened)).toEqual(["Salt Line/First Draft.tir", "Salt Line/First Draft.tir"]);
    expect(versionsShown(opened.menu)).toEqual([`spinning ${LOOKING_UP}`]);
    opened.lookups[1]?.answer.resolve(listed(TWO));
    await flush();
    expect(versionsShown(opened.menu)[0]).toBe("2 recorded versions");
  });

  it("skips a waiting lookup that a later catch-up left behind", async () => {
    const opened = draftMenu();
    expandVersions(opened);
    opened.draftMenu.withdraw();
    expandVersions(opened);
    opened.draftMenu.withdraw();
    opened.lookups[0]?.answer.resolve(listed(TWO));
    await settled();
    expect(opened.lookups).toHaveLength(1);
    expandVersions(opened);
    expect(opened.lookups).toHaveLength(2);
    opened.lookups[1]?.answer.resolve(listed(TWO.slice(0, 1)));
    await flush();
    expect(versionsShown(opened.menu)[0]).toBe("1 recorded version");
  });

  it("drops a result that arrives after a switch, and asks for the new draft once that lookup ends", async () => {
    const opened = draftMenu();
    expandVersions(opened);
    const second = { project: project([FIRST, SECOND]), file: SECOND };
    opened.movePlace(second);
    opened.draftMenu.setPlace(second);
    expect(opened.menu.hidden).toBe(true);
    expandVersions(opened);
    expect(opened.lookups).toHaveLength(1);
    opened.lookups[0]?.answer.resolve(listed(TWO.slice(0, 1)));
    await settled();
    expect(asked(opened)).toEqual(["Salt Line/First Draft.tir", "Salt Line/Second Draft.tir"]);
    expect(versionsShown(opened.menu)).toEqual([`spinning ${LOOKING_UP}`]);
    opened.lookups[1]?.answer.resolve(listed(TWO));
    await flush();
    expect(versionsShown(opened.menu)[0]).toBe("2 recorded versions");
  });

  it("drops a result that arrives once the menu has closed, which leaves nothing expanded", async () => {
    const opened = draftMenu();
    expandVersions(opened);
    pressEscape();
    expect(opened.menu.hidden).toBe(true);
    expect(document.querySelector('[aria-expanded="true"]')).toBeNull();
    opened.lookups[0]?.answer.resolve(listed(TWO));
    await flush();
    opened.trigger.click();
    expect(item(opened.menu, EARLIER_VERSIONS).getAttribute("aria-expanded")).toBe("false");
    expect(versionsShown(opened.menu)).toEqual([]);
    expandVersions(opened);
    (document.querySelector(".elsewhere") as HTMLButtonElement).click();
    expect(opened.menu.hidden).toBe(true);
    expect(document.querySelector('[aria-expanded="true"]')).toBeNull();
    expect(opened.lookups).toHaveLength(2);
  });

  it("is one Tab stop between Earlier versions and Delete draft, on the row focused last", async () => {
    const opened = draftMenu();
    const toggle = expandVersions(opened);
    opened.lookups[0]?.answer.resolve(listed(TWO));
    await flush();
    const rows = versionRows(opened.menu);
    const lastStops = () =>
      [...opened.menu.querySelectorAll<HTMLElement>("button:not(:disabled), [tabindex]")]
        .filter((stop) => stop.tabIndex >= 0)
        .slice(-3)
        .map((stop) => (stop === rows[1] ? "second row" : stop.textContent));
    expect(versionList(opened.menu).hasAttribute("tabindex")).toBe(false);
    expect(lastStops()).toEqual([EARLIER_VERSIONS, rowLabels(opened.menu)[0], "Delete draft…"]);
    toggle.focus();
    pressKey({ key: "ArrowDown" });
    expect(document.activeElement).toBe(rows[0]);
    pressKey({ key: "ArrowDown" });
    expect(document.activeElement).toBe(rows[1]);
    expect(lastStops()).toEqual([EARLIER_VERSIONS, "second row", "Delete draft…"]);
    pressKey({ key: "ArrowDown" });
    expect(document.activeElement?.textContent).toBe("Delete draft…");
    pressKey({ key: "ArrowUp" });
    expect(document.activeElement).toBe(rows[1]);
  });

  it("keeps the menu's Esc: from a row it closes the menu onto its button, then passes on", async () => {
    const opened = draftMenu();
    expandVersions(opened);
    opened.lookups[0]?.answer.resolve(listed(TWO));
    await flush();
    const row = versionRows(opened.menu)[1] as HTMLButtonElement;
    row.focus();
    const escaped = pressEscape(row);
    expect(opened.menu.hidden).toBe(true);
    expect(document.activeElement).toBe(opened.trigger);
    expect(escaped.defaultPrevented).toBe(true);
    expect(opened.escapesPassedOn).toEqual([]);
    const after = pressEscape();
    expect(opened.escapesPassedOn).toEqual([after]);
  });

  it("stays open for a click in the list between its rows", async () => {
    const opened = draftMenu();
    expandVersions(opened);
    opened.lookups[0]?.answer.resolve(listed(TWO));
    await flush();
    versionList(opened.menu).click();
    expect(opened.menu.hidden).toBe(false);
    expect(versionsShown(opened.menu)[1]).toBe("list of 2");
    expect(opened.previewed).toEqual([]);
  });

  it("previews the version clicked, by its listing, place, label and date, closing the menu", async () => {
    const opened = draftMenu();
    expandVersions(opened);
    opened.lookups[0]?.answer.resolve({ ...listed([...TWO, 1e13 * 1000]), listing: 4 });
    await flush();
    const labels = rowLabels(opened.menu);
    const rows = versionRows(opened.menu);
    rows[1]?.querySelector("time")?.click();
    expect(opened.menu.hidden).toBe(true);
    expect(opened.previewed).toEqual([{ listing: 4, index: 1, label: labels[1], date: TWO[1] }]);
    opened.trigger.click();
    expandVersions(opened);
    opened.lookups[1]?.answer.resolve({ ...listed([...TWO, 1e13 * 1000]), listing: 5 });
    await flush();
    versionRows(opened.menu)[2]?.click();
    expect(opened.previewed.at(-1)).toEqual({
      listing: 5,
      index: 2,
      label: DATE_UNKNOWN,
      date: 1e13 * 1000,
    });
  });
});
