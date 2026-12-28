// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from "vitest";
import { type BackupStatus, type Checked, NOT_CONNECTED } from "./backup.ts";
import { BackupPanel, type BackupSide, MOVE_OR_RENAME } from "./backup-panel.ts";
import { focusDialogsAsWebKitDoes } from "./fixtures/dialogs.ts";
import { pressEscape, pressKey, recordEscapesPassedOn } from "./fixtures/keys.ts";
import { flush } from "./fixtures/waits.ts";
import { clearWindow, stubWindow } from "./fixtures/window.ts";
import type { LibraryPlace } from "./library-move-dialog.ts";
import type { SaveStatus } from "./saving.ts";

focusDialogsAsWebKitDoes();

const ADDRESS = "git@github.com:you/screenplays.git";

function find<T extends Element>(within: ParentNode, selector: string): T {
  const found = within.querySelector<T>(selector);
  if (!found) throw new Error(`Nothing matches ${selector}`);
  return found;
}

function press(button: HTMLButtonElement) {
  button.focus();
  button.click();
  if (button.disabled) document.body.focus();
}

function panelBy(
  status: BackupStatus = NOT_CONNECTED,
  saved: SaveStatus = { state: "saved" },
  place: () => Promise<string> = async () => "~/Documents/Tir",
  movePlace: () => Promise<LibraryPlace> = async () => ({ location: "~/Documents", name: "Tir" }),
) {
  const statusBar = document.createElement("div");
  const indicator = document.createElement("button");
  const elsewhere = document.createElement("button");
  statusBar.append(indicator);
  document.body.append(statusBar, elsewhere);
  const focusedScript: string[] = [];
  const toasts: string[] = [];
  const connect = Promise.withResolvers<Checked>();
  const backUp = Promise.withResolvers<BackupStatus | null>();
  const checks: string[] = [];
  const librariesShown: string[] = [];
  const moves: string[] = [];
  const side: BackupSide = {
    status: () => status,
    saved: () => saved,
    place,
    showLibrary: () => librariesShown.push("library"),
    backUpNow: () => backUp.promise,
    connect: (address) => {
      checks.push(address);
      return connect.promise;
    },
    openBackup: async () => false,
    libraryMovePlace: () => movePlace(),
    chooseLibraryLocation: async () => null,
    moveLibrary: async (name) => {
      moves.push(name);
      return true;
    },
    library: async () => ({ projects: 0, drafts: 0 }),
    toast: (text) => toasts.push(text),
    focusScript: () => focusedScript.push("script"),
  };
  const panel = new BackupPanel(statusBar, side);
  const escapesPassedOn = recordEscapesPassedOn();
  return {
    panel,
    indicator,
    elsewhere,
    pop: find<HTMLElement>(statusBar, "#backup"),
    dialog: find<HTMLDialogElement>(document, ".connect-dialog"),
    focusedScript,
    escapesPassedOn,
    connect,
    backUp,
    checks,
    toasts,
    librariesShown,
    moves,
  };
}

function connectDialog() {
  const statusBar = document.createElement("div");
  const indicator = document.createElement("button");
  statusBar.append(indicator);
  document.body.append(statusBar);
  const checks: string[] = [];
  const opens: { address: string; answer: PromiseWithResolvers<boolean> }[] = [];
  const side: BackupSide = {
    status: () => NOT_CONNECTED,
    saved: () => ({ state: "saved" }),
    place: async () => "~/Screenplays",
    showLibrary: () => {},
    backUpNow: async () => null,
    connect: async (address) => {
      checks.push(address);
      return { result: "holds" };
    },
    openBackup: (address) => {
      const answer = Promise.withResolvers<boolean>();
      opens.push({ address, answer });
      return answer.promise;
    },
    libraryMovePlace: async () => ({ location: "~", name: "Screenplays" }),
    chooseLibraryLocation: async () => null,
    moveLibrary: async () => false,
    library: async () => ({ projects: 0, drafts: 0 }),
    toast: () => {},
    focusScript: () => {},
  };
  new BackupPanel(statusBar, side).toggle(indicator);
  const connect = [...statusBar.querySelectorAll("button")].find(
    (button) => button.textContent === "Connect a repository…",
  );
  connect?.click();
  const dialog = find<HTMLDialogElement>(document, ".connect-dialog");
  const address = find<HTMLInputElement>(dialog, "#connect-address");
  return {
    dialog,
    address,
    form: find<HTMLFormElement>(dialog, "form"),
    go: find<HTMLButtonElement>(dialog, "button[type=submit]"),
    cancel: find<HTMLButtonElement>(dialog, "button[type=button]"),
    result: find<HTMLElement>(dialog, ".connect-result"),
    checks,
    opens,
    type(text: string) {
      address.value = text;
      address.dispatchEvent(new Event("input", { bubbles: true }));
    },
  };
}

function opened() {
  const parts = panelBy();
  parts.panel.toggle(parts.indicator);
  const connect = [...parts.pop.querySelectorAll("button")].find(
    (button) => button.textContent === "Connect a repository…",
  ) as HTMLButtonElement;
  connect.click();
  return parts;
}

async function reviewOffered() {
  const dialog = connectDialog();
  dialog.type(ADDRESS);
  press(dialog.go);
  await flush();
  return dialog;
}

const UP_TO_DATE: BackupStatus = {
  ...NOT_CONNECTED,
  state: "backedUp",
  remote: ADDRESS,
  backedUp: Date.now(),
  private: true,
};

function actionButton(pop: HTMLElement, label: string): HTMLButtonElement {
  const found = [...pop.querySelectorAll("button")].find((dom) => dom.textContent === label);
  if (!found) throw new Error(`No ${label} button`);
  return found;
}

afterEach(() => {
  for (const dialog of document.querySelectorAll("dialog")) dialog.close();
  clearWindow();
});

describe("reviewing a backup that already holds work", () => {
  it("offers Review backup… after the check and opens nothing until the writer asks", async () => {
    const dialog = await reviewOffered();
    expect(dialog.checks).toEqual([ADDRESS]);
    expect(dialog.result.textContent).toContain("This repository already holds work.");
    expect(dialog.go.textContent).toBe("Review backup…");
    expect(document.activeElement).toBe(dialog.go);
    expect(dialog.opens).toEqual([]);
  });

  it("shows progress and takes no second submission while the backup is prepared", async () => {
    const dialog = await reviewOffered();
    press(dialog.go);
    expect(dialog.opens.map(({ address }) => address)).toEqual([ADDRESS]);
    expect(dialog.result.textContent).toBe("Preparing the backup for review…");
    expect(dialog.go.disabled).toBe(true);
    expect(dialog.cancel.disabled).toBe(true);
    expect(dialog.address.readOnly).toBe(true);
    press(dialog.go);
    dialog.form.requestSubmit();
    await flush();
    expect(dialog.opens).toHaveLength(1);
  });

  it("gives the focused Review backup… button back when the writer cancels", async () => {
    const dialog = await reviewOffered();
    press(dialog.go);
    dialog.opens[0]?.answer.resolve(false);
    await flush();
    expect(dialog.dialog.open).toBe(true);
    expect(dialog.result.textContent).toContain("This repository already holds work.");
    expect(dialog.go.textContent).toBe("Review backup…");
    expect(dialog.go.disabled).toBe(false);
    expect(dialog.cancel.disabled).toBe(false);
    expect(dialog.address.readOnly).toBe(false);
    expect(document.activeElement).toBe(dialog.go);
  });

  it("shows why the backup could not be opened and lets the writer try again", async () => {
    const dialog = await reviewOffered();
    press(dialog.go);
    dialog.opens[0]?.answer.reject(new Error("No space left on device."));
    await flush();
    expect(dialog.result.textContent).toBe("No space left on device.");
    expect(dialog.go.textContent).toBe("Review backup…");
    expect(document.activeElement).toBe(dialog.go);
    press(dialog.go);
    expect(dialog.opens).toHaveLength(2);
    expect(dialog.checks).toEqual([ADDRESS]);
  });

  it("requires a fresh check even after redoing the checked address", async () => {
    const dialog = await reviewOffered();
    dialog.address.focus();
    pressKey({ key: "z", ctrlKey: true });
    expect(dialog.address.value).toBe("");
    expect(dialog.result.textContent).toBe("");
    pressKey({ key: "y", ctrlKey: true });
    expect(dialog.address.value).toBe(ADDRESS);
    expect(dialog.go.textContent).toBe("Check and connect");
    press(dialog.go);
    expect(dialog.checks).toEqual([ADDRESS, ADDRESS]);
    expect(dialog.opens).toEqual([]);
  });

  it("checks an edited address afresh instead of opening it", async () => {
    const dialog = await reviewOffered();
    const other = "git@github.com:you/other.git";
    dialog.type(other);
    expect(dialog.go.textContent).toBe("Check and connect");
    expect(dialog.result.textContent).toBe("");
    press(dialog.go);
    await flush();
    expect(dialog.checks).toEqual([ADDRESS, other]);
    expect(dialog.opens).toEqual([]);
  });
});

describe("the backup panel", () => {
  it("opens by its indicator, and closes on Esc with focus back there", () => {
    const { panel, indicator, pop, escapesPassedOn } = panelBy();
    panel.toggle(indicator);
    expect(pop.hidden).toBe(false);
    expect(indicator.getAttribute("aria-expanded")).toBe("true");
    const escaped = pressEscape(find(pop, "button"));
    expect(pop.hidden).toBe(true);
    expect(indicator.getAttribute("aria-expanded")).toBe("false");
    expect(document.activeElement).toBe(indicator);
    expect(escaped.defaultPrevented).toBe(true);
    expect(escapesPassedOn).toEqual([]);
    expect(pressEscape(indicator).defaultPrevented).toBe(false);
  });

  it("colours its heading icon for a backup problem and for a failed save, and not otherwise", () => {
    const headingIcon = (status: BackupStatus, saved?: SaveStatus) => {
      const { panel, indicator, pop } = panelBy(status, saved);
      panel.toggle(indicator);
      return find<HTMLElement>(pop, ".bp-ic").className;
    };
    const problem = { ...NOT_CONNECTED, problem: "Tir could not find git." };
    expect(headingIcon(NOT_CONNECTED)).toBe("bp-ic");
    expect(headingIcon(problem)).toBe("bp-ic warn");
    expect(headingIcon(problem, { state: "failed", problem: "No space left." })).toBe(
      "bp-ic danger",
    );
  });

  it("closes when its indicator is pressed again, with focus on the indicator", () => {
    const { panel, indicator, pop } = panelBy();
    indicator.addEventListener("click", () => panel.toggle(indicator));
    indicator.click();
    expect(pop.hidden).toBe(false);
    indicator.click();
    expect(pop.hidden).toBe(true);
    expect(document.activeElement).toBe(indicator);
  });

  it("opens above an indicator in the window's lower half, below one in its upper half, no taller than the room there", () => {
    stubWindow(() => ({ width: 1000, height: 800 }));
    const { panel, indicator, pop } = panelBy();
    Object.defineProperty(pop, "offsetWidth", { value: 300 });
    const at = (left: number, top: number) => {
      indicator.getBoundingClientRect = () => new DOMRect(left, top, 80, 32);
    };
    const placed = () => {
      const { top, bottom, left, maxHeight } = pop.style;
      return { top, bottom, left, maxHeight };
    };
    at(900, 763);
    panel.toggle(indicator);
    expect(placed()).toEqual({ top: "", bottom: "43px", left: "692px", maxHeight: "749px" });
    panel.close(false);
    at(600, 10);
    panel.toggle(indicator);
    expect(placed()).toEqual({ top: "48px", bottom: "", left: "600px", maxHeight: "744px" });
    at(-5, 10);
    window.dispatchEvent(new Event("resize"));
    expect(placed()).toEqual({ top: "48px", bottom: "", left: "8px", maxHeight: "744px" });
  });

  describe("its rows", () => {
    function rows(status: BackupStatus, saved?: SaveStatus) {
      const { panel, indicator, pop } = panelBy(status, saved);
      panel.toggle(indicator);
      return [...pop.querySelectorAll("dt")].map((name) => [
        name.textContent,
        name.nextElementSibling?.textContent,
      ]);
    }

    it("shows the actual library folder only once it is known", async () => {
      const { panel, indicator, pop } = panelBy();
      panel.toggle(indicator);
      expect(pop.textContent).not.toContain("Library");
      await flush();
      expect(pop.textContent).toContain("Library~/Documents/Tir");
    });

    it("show both states, with the last backup even while backing up fails", () => {
      const failing: BackupStatus = { ...UP_TO_DATE, state: "failing", reason: "No access." };
      for (const status of [UP_TO_DATE, failing]) {
        expect(rows(status)).toEqual([
          ["On this machine", "Saved"],
          ["Last backup", "just now"],
          ["Repository", "github.com/you/screenplays ·\u00a0private"],
          ["Saving", "Automatic, a moment after you stop typing"],
        ]);
      }
    });

    it("name a save under way and one that failed, whatever the backup's state", () => {
      expect(rows(UP_TO_DATE, { state: "saving" })).toContainEqual(["On this machine", "Saving…"]);
      expect(rows(UP_TO_DATE, { state: "failed", problem: "No space left." })).toContainEqual([
        "On this machine",
        "Not saved",
      ]);
    });

    it("leave out what is not there: a repository, a first backup, a checked privacy", () => {
      expect(rows(NOT_CONNECTED).map(([name]) => name)).toEqual(["On this machine", "Saving"]);
      const unchecked = rows({ ...UP_TO_DATE, backedUp: null, private: false });
      expect(unchecked.map(([name]) => name)).not.toContain("Last backup");
      expect(unchecked).toContainEqual(["Repository", "github.com/you/screenplays"]);
    });
  });

  it("closes on a click outside it, giving the script focus when the click left none", () => {
    const { panel, indicator, pop, focusedScript } = panelBy();
    panel.toggle(indicator);
    pop.click();
    expect(pop.hidden).toBe(false);
    (document.activeElement as HTMLElement).blur();
    document.body.click();
    expect(pop.hidden).toBe(true);
    expect(focusedScript).toEqual(["script"]);
  });

  it("closes when focus moves out of it, leaving focus there", () => {
    const { panel, indicator, pop, elsewhere, focusedScript } = panelBy();
    panel.toggle(indicator);
    elsewhere.focus();
    expect(pop.hidden).toBe(true);
    expect(document.activeElement).toBe(elsewhere);
    expect(focusedScript).toEqual([]);
  });

  it("closes for focus mode, giving the script focus", () => {
    const { panel, indicator, pop, focusedScript } = panelBy();
    panel.dismissForFocusMode();
    expect(focusedScript).toEqual([]);
    panel.toggle(indicator);
    panel.dismissForFocusMode();
    expect(pop.hidden).toBe(true);
    expect(focusedScript).toEqual(["script"]);
  });

  it("keeps focus while Back up now waits, and gives it back to the button after", async () => {
    const { panel, indicator, pop, backUp } = panelBy(UP_TO_DATE);
    panel.toggle(indicator);
    const now = actionButton(pop, "Back up now");
    now.focus();
    now.click();
    expect(document.activeElement).toBe(pop);
    backUp.resolve(null);
    await flush();
    expect(document.activeElement?.textContent).toBe("Back up now");
    expect((document.activeElement as HTMLButtonElement).disabled).toBe(false);
  });

  it("scrolls by key, keeping the keys from the script, and opens at its top again", () => {
    const { panel, indicator, pop } = panelBy();
    Object.defineProperty(pop, "scrollHeight", { value: 600 });
    Object.defineProperty(pop, "clientHeight", { value: 300 });
    panel.toggle(indicator);
    const pressed = (key: string) => {
      const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true });
      find(pop, ".actions button").dispatchEvent(event);
      return { top: pop.scrollTop, kept: event.defaultPrevented };
    };

    expect(pressed("PageDown")).toEqual({ top: 150, kept: true });
    expect(pressed("PageUp")).toEqual({ top: 0, kept: true });
    expect(pressed("ArrowDown")).toEqual({ top: 40, kept: true });
    expect(pressed("ArrowUp")).toEqual({ top: 0, kept: true });
    expect(pressed("End")).toEqual({ top: 600, kept: true });
    expect(pressed("Enter")).toEqual({ top: 600, kept: false });
    expect(pressed("Home")).toEqual({ top: 0, kept: true });

    pressed("End");
    panel.close(true);
    panel.toggle(indicator);
    expect(pop.scrollTop).toBe(0);
  });

  it("goes in the host given, by another bar's indicator", () => {
    const { panel, pop } = panelBy();
    const host = document.createElement("section");
    const anchor = document.createElement("button");
    host.append(anchor);
    document.body.append(host);
    panel.toggle(anchor, host);
    expect(pop.parentElement).toBe(host);
  });
});

describe("the library's Show in folder", () => {
  const SHOW = "Show in folder";
  const labels = (pop: HTMLElement) =>
    [...pop.querySelectorAll("button")].map((dom) => dom.textContent);

  it("sits under the library's location once it is known, and asks to show the library", async () => {
    const { panel, indicator, pop, librariesShown } = panelBy();
    panel.toggle(indicator);
    expect(labels(pop)).not.toContain(SHOW);
    await flush();
    const show = actionButton(pop, SHOW);
    const name = [...pop.querySelectorAll("dt")].find((dt) => dt.textContent === "Library");
    const value = name?.nextElementSibling;
    expect(value?.textContent).toBe("~/Documents/Tir");
    expect(value?.nextElementSibling).toBe(show.closest("dd"));
    expect(show.getAttribute("aria-describedby")).toBe(value?.id);
    show.click();
    expect(librariesShown).toEqual(["library"]);
  });

  it("is left out with the row when Tir cannot say where the library is", async () => {
    for (const place of [async () => "", () => Promise.reject(new Error("No home folder."))]) {
      const { panel, indicator, pop } = panelBy(NOT_CONNECTED, { state: "saved" }, place);
      await flush();
      panel.toggle(indicator);
      expect(pop.textContent).not.toContain("Library");
      expect(labels(pop)).not.toContain(SHOW);
      panel.close(false);
    }
  });

  it("comes before the actions in Tab order, outside the actions opening focuses", async () => {
    const { panel, indicator, pop } = panelBy(UP_TO_DATE);
    await flush();
    panel.toggle(indicator);
    expect(labels(pop)).toEqual([SHOW, MOVE_OR_RENAME, "Back up now", "Change repository…"]);
    expect(actionButton(pop, SHOW).closest(".actions")).toBe(null);
  });

  it("keeps focus as the panel redraws, and gives Esc's focus back to the indicator", async () => {
    const { panel, indicator, pop } = panelBy(UP_TO_DATE);
    await flush();
    panel.toggle(indicator);
    actionButton(pop, SHOW).focus();
    panel.update();
    expect(document.activeElement?.textContent).toBe(SHOW);
    pressEscape(document.activeElement as HTMLElement);
    expect(pop.hidden).toBe(true);
    expect(document.activeElement).toBe(indicator);
  });
});

describe("the library's Move or rename…", () => {
  async function shown(
    movePlace: () => Promise<LibraryPlace> = async () => ({
      location: "~/Documents",
      name: "Tir",
    }),
  ) {
    const parts = panelBy(UP_TO_DATE, { state: "saved" }, undefined, movePlace);
    await flush();
    parts.panel.toggle(parts.indicator);
    return parts;
  }

  async function openDialog(pop: HTMLElement): Promise<HTMLDialogElement> {
    actionButton(pop, MOVE_OR_RENAME).click();
    await flush();
    return find<HTMLDialogElement>(document, ".library-move-dialog");
  }

  it("follows Show in folder under the library's location, described by it", async () => {
    const { pop } = await shown();
    const move = actionButton(pop, MOVE_OR_RENAME);
    const show = actionButton(pop, "Show in folder");
    expect(show.nextElementSibling).toBe(move);
    expect(move.className).toBe("btn quiet");
    expect(move.getAttribute("aria-describedby")).toBe(show.getAttribute("aria-describedby"));
  });

  it("closes the panel and opens the dialog on the library's name, counted as the panel's dialog", async () => {
    const { panel, pop } = await shown();
    const dialog = await openDialog(pop);
    expect(pop.hidden).toBe(true);
    expect(dialog.open).toBe(true);
    expect(panel.dialogOpen).toBe(true);
    expect(find<HTMLInputElement>(dialog, "#library-move-name").value).toBe("Tir");
    expect(find<HTMLElement>(dialog, ".library-move-location").textContent).toBe("~/Documents");
  });

  it("counts the dialog as open while Tir says where the library is, and closing then keeps it shut", async () => {
    const asked = Promise.withResolvers<LibraryPlace>();
    const { panel, pop } = await shown(() => asked.promise);
    actionButton(pop, MOVE_OR_RENAME).click();
    expect(panel.dialogOpen).toBe(true);
    panel.close(false);
    asked.resolve({ location: "~/Documents", name: "Tir" });
    await flush();
    expect(panel.dialogOpen).toBe(false);
    expect(find<HTMLDialogElement>(document, ".library-move-dialog").open).toBe(false);
  });

  it("says why and gives focus back to the indicator when Tir can't say where the library is", async () => {
    const { panel, pop, indicator, toasts } = await shown(async () => {
      throw new Error("The library folder is missing.");
    });
    await openDialog(pop);
    expect(panel.dialogOpen).toBe(false);
    expect(toasts).toEqual(["The library folder is missing."]);
    expect(document.activeElement).toBe(indicator);
  });

  it("gives focus back to the indicator on Escape or Cancel, as closing the panel does, moving nothing", async () => {
    const { panel, pop, indicator, moves } = await shown();
    await openDialog(pop);
    pressEscape(document.activeElement);
    expect(panel.dialogOpen).toBe(false);
    expect(document.activeElement).toBe(indicator);
    panel.toggle(indicator);
    const dialog = await openDialog(pop);
    actionButton(dialog, "Cancel").click();
    expect(document.activeElement).toBe(indicator);
    expect(moves).toEqual([]);
  });

  it("asks Tir to move the library under the typed name", async () => {
    const { pop, moves } = await shown();
    const dialog = await openDialog(pop);
    const name = find<HTMLInputElement>(dialog, "#library-move-name");
    name.value = "Scripts";
    name.dispatchEvent(new Event("input", { bubbles: true }));
    find<HTMLFormElement>(dialog, "form").requestSubmit();
    expect(moves).toEqual(["Scripts"]);
  });

  it("closes with the panel, except once Tir is moving the library", async () => {
    const { panel, pop, indicator } = await shown();
    await openDialog(pop);
    panel.close(false);
    expect(panel.dialogOpen).toBe(false);
    panel.toggle(indicator);
    const dialog = await openDialog(pop);
    const name = find<HTMLInputElement>(dialog, "#library-move-name");
    name.value = "Scripts";
    name.dispatchEvent(new Event("input", { bubbles: true }));
    find<HTMLFormElement>(dialog, "form").requestSubmit();
    await flush();
    panel.close(false);
    expect(panel.dialogOpen).toBe(true);
  });
});

describe("Back up now and Resume", () => {
  const REFUSED = "GitHub has changes this machine doesn’t have.";

  async function answered(label: string, shown: BackupStatus, answer: BackupStatus | null) {
    const parts = panelBy(shown);
    parts.panel.toggle(parts.indicator);
    press(actionButton(parts.pop, label));
    parts.backUp.resolve(answer);
    await flush();
    return parts;
  }

  const PAUSED: BackupStatus = { ...UP_TO_DATE, state: "paused", refused: REFUSED };

  it("says it is up to date when Back up now leaves everything on GitHub", async () => {
    const { toasts } = await answered("Back up now", UP_TO_DATE, UP_TO_DATE);
    expect(toasts).toEqual(["Up to date on GitHub."]);
  });

  it("says the backup resumed when Resume leaves everything on GitHub", async () => {
    const { toasts } = await answered("Resume backup", PAUSED, UP_TO_DATE);
    expect(toasts).toEqual(["Backup resumed. Up to date on GitHub."]);
  });

  it("says nothing when Back up now ends with changes not yet on GitHub", async () => {
    const answers: BackupStatus[] = [
      { ...UP_TO_DATE, backedUp: null },
      { ...UP_TO_DATE, pending: true },
      { ...UP_TO_DATE, waiting: 2 },
    ];
    for (const answer of answers) {
      const { toasts } = await answered("Back up now", UP_TO_DATE, answer);
      expect(toasts).toEqual([]);
    }
  });

  it("says it is still offline when Back up now cannot reach GitHub", async () => {
    const { toasts } = await answered("Back up now", UP_TO_DATE, {
      ...UP_TO_DATE,
      state: "offline",
    });
    expect(toasts).toEqual(["Still offline. Tir will back up as soon as GitHub is reachable."]);
  });

  it("says the backup paused when Back up now finds changes on GitHub this machine doesn’t have", async () => {
    const { toasts } = await answered("Back up now", UP_TO_DATE, {
      ...PAUSED,
      reason: "Could not read from remote repository.",
    });
    expect(toasts).toEqual(["Backup paused: GitHub has changes this machine doesn’t have."]);
  });

  it("gives the reason when Resume finds the backup still paused", async () => {
    const { toasts } = await answered("Resume backup", PAUSED, {
      ...PAUSED,
      reason: "Could not read from remote repository.",
    });
    expect(toasts).toEqual(["Could not read from remote repository."]);
  });

  it("says GitHub still has changes when Resume finds the backup still paused for no stated reason", async () => {
    const { toasts } = await answered("Resume backup", PAUSED, PAUSED);
    expect(toasts).toEqual(["GitHub still has changes this machine doesn’t have."]);
  });

  it("says the backup did not finish when Back up now fails", async () => {
    const { toasts } = await answered("Back up now", UP_TO_DATE, {
      ...UP_TO_DATE,
      state: "failing",
      reason: "The remote end hung up unexpectedly.",
    });
    expect(toasts).toEqual(["The backup did not finish. Tir keeps trying."]);
  });

  it("leaves an update waiting from the other computer to the panel, without a toast", async () => {
    const { toasts } = await answered("Back up now", UP_TO_DATE, {
      ...UP_TO_DATE,
      state: "behind",
    });
    expect(toasts).toEqual([]);
  });

  it("leaves a problem to the panel, without a toast", async () => {
    const { toasts } = await answered("Back up now", UP_TO_DATE, {
      ...UP_TO_DATE,
      problem: "Repository not found.",
    });
    expect(toasts).toEqual([]);
  });

  it("takes a Back up now that fails outright as nothing, and offers it again", async () => {
    const { panel, indicator, pop, backUp, toasts } = panelBy(UP_TO_DATE);
    panel.toggle(indicator);
    press(actionButton(pop, "Back up now"));
    backUp.reject(new Error("git could not start."));
    await flush();
    expect(toasts).toEqual([]);
    expect(actionButton(pop, "Back up now").disabled).toBe(false);
  });

  it("offers no Back up now while a backup is already under way", () => {
    const { panel, indicator, pop } = panelBy({ ...UP_TO_DATE, state: "pushing" });
    panel.toggle(indicator);
    expect(actionButton(pop, "Back up now").disabled).toBe(true);
  });
});

describe("the connect dialog's Esc", () => {
  it("closes the dialog, with focus back on the indicator that opened the panel", () => {
    const { dialog, indicator, pop, panel, escapesPassedOn } = opened();
    expect(pop.hidden).toBe(true);
    expect(dialog.open).toBe(true);
    expect(panel.dialogOpen).toBe(true);
    expect(document.activeElement?.id).toBe("connect-address");
    const escaped = pressEscape(document.activeElement);
    expect(dialog.open).toBe(false);
    expect(panel.dialogOpen).toBe(false);
    expect(document.activeElement).toBe(indicator);
    expect(escaped.defaultPrevented).toBe(true);
    expect(escapesPassedOn).toEqual([]);
  });

  it("keeps the dialog open while a check waits, and the window's keys never see it", () => {
    const { dialog, escapesPassedOn, connect } = opened();
    const address = find<HTMLInputElement>(dialog, "#connect-address");
    address.value = ADDRESS;
    address.dispatchEvent(new Event("input"));
    find<HTMLFormElement>(dialog, "form").requestSubmit();
    pressKey({ key: "z", ctrlKey: true }, address);
    expect(address.value).toBe(ADDRESS);
    const escaped = pressEscape(address);
    expect(dialog.open).toBe(true);
    expect(escaped.defaultPrevented).toBe(true);
    expect(escapesPassedOn).toEqual([]);
    dialog.dispatchEvent(new MouseEvent("click", { clientX: 5, clientY: 5 }));
    expect(dialog.open).toBe(true);
    connect.resolve({ result: "problem", reason: "No such repository." });
  });

  it("closes on a click on the dimmed window around it, not on a click in it", () => {
    const { dialog } = opened();
    find<HTMLElement>(dialog, "h2").dispatchEvent(
      new MouseEvent("click", { bubbles: true, clientX: 5, clientY: 5 }),
    );
    expect(dialog.open).toBe(true);
    dialog.dispatchEvent(new MouseEvent("click", { clientX: 5, clientY: 5 }));
    expect(dialog.open).toBe(false);
  });

  it("stays open as focus mode closes the panel", () => {
    const { dialog, panel } = opened();
    panel.dismissForFocusMode();
    expect(dialog.open).toBe(true);
  });

  it("checks one address at a time, and says it connected when it ends after the dialog closed", async () => {
    const { dialog, checks, connect, toasts, panel } = opened();
    const address = find<HTMLInputElement>(dialog, "#connect-address");
    address.value = ADDRESS;
    const form = find<HTMLFormElement>(dialog, "form");
    form.requestSubmit();
    address.readOnly = false;
    form.requestSubmit();
    expect(checks).toEqual([ADDRESS]);
    panel.close(false);
    connect.resolve({ result: "connected" });
    await flush();
    expect(toasts).toEqual(["Connected. Backups now go to GitHub."]);
  });

  it("closes with the panel", () => {
    const { dialog, panel } = opened();
    panel.close(false);
    expect(dialog.open).toBe(false);
  });
});

describe("the connect dialog", () => {
  it("starts with an empty address field, its example in the help the field names", () => {
    const { dialog } = opened();
    const address = find<HTMLInputElement>(dialog, "#connect-address");
    expect([address.value, address.placeholder]).toEqual(["", ""]);
    const help = find(dialog, `#${address.getAttribute("aria-describedby")}`);
    expect(help.textContent).toContain("such as git@github.com:you/screenplays.git");
  });

  it("asks for the address when the writer checks without one, with focus back in its field", () => {
    const { dialog, checks } = opened();
    const address = find<HTMLInputElement>(dialog, "#connect-address");
    address.value = "   ";
    press(find<HTMLButtonElement>(dialog, "button[type=submit]"));
    expect(find(dialog, ".connect-result").textContent).toBe(
      "Paste the repository’s address first.",
    );
    expect(document.activeElement).toBe(address);
    expect(dialog.open).toBe(true);
    expect(checks).toEqual([]);
  });

  it("closes on Done after connecting, saying backups now go to GitHub", async () => {
    const { dialog, indicator, checks, connect, toasts } = opened();
    find<HTMLInputElement>(dialog, "#connect-address").value = ADDRESS;
    const go = find<HTMLButtonElement>(dialog, "button[type=submit]");
    press(go);
    connect.resolve({ result: "connected" });
    await flush();
    expect(go.textContent).toBe("Done");
    expect(document.activeElement).toBe(go);
    expect(dialog.open).toBe(true);
    expect(toasts).toEqual([]);
    press(go);
    expect(dialog.open).toBe(false);
    expect(document.activeElement).toBe(indicator);
    expect(toasts).toEqual(["Connected. Backups now go to GitHub."]);
    expect(checks).toEqual([ADDRESS]);
  });
});
