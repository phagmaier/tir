// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from "vitest";
import type { Coverage } from "./backup.ts";
import { button } from "./dom.ts";
import { DraftMenu } from "./draft-menu.ts";
import type { DraftChange, DraftExport } from "./drafts.ts";
import { focusDialogsAsWebKitDoes } from "./fixtures/dialogs.ts";
import type { Library, Project } from "./library.ts";
import type { Place } from "./saving.ts";

focusDialogsAsWebKitDoes();

const FIRST = "First Draft.tir";
const SECOND = "Second Draft.tir";

function project(drafts: readonly string[]): Project {
  const info = {
    name: "Salt Line",
    drafts: drafts.map((file) => ({ name: file.replace(".tir", ""), file })),
    activeDraft: FIRST,
  };
  return { folder: "Salt Line", info, text: "", files: [...drafts], edited: {}, version: "v1" };
}

interface Opened {
  readonly trigger: HTMLButtonElement;
  readonly menu: HTMLElement;
  readonly draftMenu: DraftMenu;
  readonly runs: (DraftChange | DraftExport)[];
  readonly escapesPassedOn: KeyboardEvent[];
  readonly coverage: PromiseWithResolvers<Coverage>;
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
  const runs: (DraftChange | DraftExport)[] = [];
  const coverage = Promise.withResolvers<Coverage>();
  const shown = project(drafts);
  let place: Place | null = { project: shown, file: FIRST };
  const draftMenu = new DraftMenu(trigger, {
    place: () => place,
    list,
    changeDraft: (action) => runs.push(action),
    exportDraft: (action) => runs.push(action),
    backupOf: () => coverage.promise,
  });
  draftMenu.setPlace(place);
  const escapesPassedOn: KeyboardEvent[] = [];
  document.addEventListener(
    "keydown",
    (event) => {
      if (event.key === "Escape") escapesPassedOn.push(event);
    },
    true,
  );
  return {
    trigger,
    menu: document.getElementById("draft-menu") as HTMLElement,
    draftMenu,
    runs,
    escapesPassedOn,
    coverage,
    movePlace(next) {
      place = next;
    },
  };
}

function press(key: string, target: Element | null = document.activeElement): KeyboardEvent {
  const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true });
  (target ?? document.body).dispatchEvent(event);
  return event;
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

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

afterEach(() => {
  for (const dialog of document.querySelectorAll("dialog")) dialog.close();
  document.body.replaceChildren();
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
    const escaped = press("Escape");
    expect(menu.hidden).toBe(true);
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
    expect(document.activeElement).toBe(trigger);
    expect(escaped.defaultPrevented).toBe(true);
    expect(escapesPassedOn).toEqual([]);
    const after = press("Escape");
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
    expect(press("ArrowDown").defaultPrevented).toBe(true);
    expect(document.activeElement?.textContent).toMatch(/^Fork this draft…/);
    press("ArrowUp");
    press("ArrowUp");
    expect(document.activeElement?.textContent).toBe("Export Final Draft…");
    press("ArrowDown");
    expect(document.activeElement?.textContent).toContain("First Draft");
  });

  it("is a group, not an ARIA menu, so its fork form takes Tab and typing", () => {
    const { trigger, menu } = draftMenu();
    trigger.click();
    expect(menu.getAttribute("role")).toBe("group");
    item(menu, "Fork this draft…").click();
    const tab = press("Tab");
    expect(tab.defaultPrevented).toBe(false);
    expect(press("a").defaultPrevented).toBe(false);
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

  it("leaves Down to the fork form's name field", () => {
    const { trigger, menu } = draftMenu();
    trigger.click();
    item(menu, "Fork this draft…").click();
    const field = document.activeElement as HTMLInputElement;
    expect(field.getAttribute("aria-label")).toBe("Name for the new draft");
    const down = press("ArrowDown");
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

  it("forks under the name given, and asks for one when none is", () => {
    const { trigger, menu, runs } = draftMenu();
    trigger.click();
    item(menu, "Fork this draft…").click();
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
    expect(runs).toEqual([{ kind: "fork", name: "Night Shoot" }]);
  });

  it("exports Fountain and Final Draft files at once", () => {
    const { trigger, menu, runs } = draftMenu();
    trigger.click();
    item(menu, "Export Fountain…").click();
    expect(menu.hidden).toBe(true);
    trigger.click();
    item(menu, "Export Final Draft…").click();
    expect(runs).toEqual([{ kind: "exportFountain" }, { kind: "exportFdx" }]);
  });

  it("takes no Esc while a composition is under way", () => {
    const { trigger, menu } = draftMenu();
    trigger.click();
    const composing = new KeyboardEvent("keydown", {
      key: "Escape",
      isComposing: true,
      bubbles: true,
      cancelable: true,
    });
    document.activeElement?.dispatchEvent(composing);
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
    Reflect.deleteProperty(document.documentElement, "clientWidth");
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
    const pressed = press("Escape");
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
    const escaped = press("Escape", field);
    expect(dialog.open).toBe(false);
    expect(escaped.defaultPrevented).toBe(true);
    expect(escapesPassedOn).toEqual([]);
    expect(runs).toEqual([]);
    expect(document.activeElement).toBe(trigger);
    const after = press("Escape", trigger);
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

  it.each([
    ["Rename…", "rename"],
    ["Export PDF…", "PDF"],
  ])("%s: Esc closes the dialog, which the menu leaves for", (label) => {
    const { trigger, menu, escapesPassedOn } = draftMenu();
    trigger.click();
    item(menu, label).click();
    expect(menu.hidden).toBe(true);
    expect(
      document.activeElement === trigger || openDialog().contains(document.activeElement),
    ).toBe(true);
    const escaped = press("Escape", openDialog().querySelector("button"));
    expect(openDialog().open).toBe(false);
    expect(escaped.defaultPrevented).toBe(true);
    expect(escapesPassedOn).toEqual([]);
  });

  it("delete: Esc closes the dialog", async () => {
    const { trigger, menu, coverage, escapesPassedOn } = draftMenu();
    trigger.click();
    item(menu, "Delete…").click();
    coverage.resolve("all");
    await flush();
    press("Escape", openDialog().querySelector("button"));
    expect(openDialog().open).toBe(false);
    expect(escapesPassedOn).toEqual([]);
  });

  it("rename after delete is described by nothing", async () => {
    const { trigger, menu, coverage } = draftMenu();
    trigger.click();
    item(menu, "Delete…").click();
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
    item(menu, "Delete…").click();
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
    item(menu, "Delete…").click();
    movePlace({ project: project([FIRST, SECOND]), file: SECOND });
    coverage.resolve("none");
    await flush();
    expect(openDialog().open).toBe(false);
  });

  it("delete: asks nothing once the menu has opened again meanwhile", async () => {
    const { trigger, menu, coverage } = draftMenu();
    trigger.click();
    item(menu, "Delete…").click();
    trigger.click();
    coverage.resolve("none");
    await flush();
    expect(openDialog().open).toBe(false);
  });

  it("export PDF: includes the title page unless the writer unticks it", () => {
    const { trigger, menu, runs } = draftMenu();
    trigger.click();
    item(menu, "Export PDF…").click();
    const dialog = openDialog();
    expect(dialog.getAttribute("aria-describedby")).toBe("draft-pdf-note");
    const titlePage = dialog.querySelector("input[type=checkbox]") as HTMLInputElement;
    expect(titlePage.checked).toBe(true);
    titlePage.checked = false;
    (dialog.querySelector("form") as HTMLFormElement).requestSubmit();
    expect(dialog.open).toBe(false);
    trigger.click();
    item(menu, "Export PDF…").click();
    (openDialog().querySelector("form") as HTMLFormElement).requestSubmit();
    expect(runs).toEqual([
      { kind: "exportPdf", titlePage: false },
      { kind: "exportPdf", titlePage: true },
    ]);
  });

  it("closes, with the menu, when the draft on screen changes", () => {
    const { trigger, menu, draftMenu: drafts } = draftMenu();
    trigger.click();
    item(menu, "Rename…").click();
    drafts.setPlace(null);
    expect(openDialog().open).toBe(false);
  });
});
