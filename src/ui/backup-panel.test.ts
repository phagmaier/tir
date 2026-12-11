// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from "vitest";
import { type BackupStatus, type Checked, NOT_CONNECTED } from "./backup.ts";
import { BackupPanel, type BackupSide } from "./backup-panel.ts";
import { focusDialogsAsWebKitDoes } from "./fixtures/dialogs.ts";

focusDialogsAsWebKitDoes();

const ADDRESS = "git@github.com:you/screenplays.git";

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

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

function escapeOn(target: Element | null): KeyboardEvent {
  const event = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });
  (target ?? document.body).dispatchEvent(event);
  return event;
}

function panelBy(status: BackupStatus = NOT_CONNECTED) {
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
  const side: BackupSide = {
    status: () => status,
    saved: () => ({ state: "saved" }),
    place: async () => "~/Screenplays",
    backUpNow: () => backUp.promise,
    connect: (address) => {
      checks.push(address);
      return connect.promise;
    },
    openBackup: async () => false,
    library: async () => ({ projects: 0, drafts: 0 }),
    toast: (text) => toasts.push(text),
    focusScript: () => focusedScript.push("script"),
  };
  const panel = new BackupPanel(statusBar, side);
  const escapesPassedOn: KeyboardEvent[] = [];
  document.addEventListener(
    "keydown",
    (event) => {
      if (event.key === "Escape") escapesPassedOn.push(event);
    },
    true,
  );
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

async function reviewOffered() {
  const dialog = connectDialog();
  dialog.type(ADDRESS);
  press(dialog.go);
  await flush();
  return dialog;
}

afterEach(() => {
  for (const dialog of document.querySelectorAll("dialog")) dialog.close();
  document.body.replaceChildren();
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
    const escaped = escapeOn(find(pop, "button"));
    expect(pop.hidden).toBe(true);
    expect(indicator.getAttribute("aria-expanded")).toBe("false");
    expect(document.activeElement).toBe(indicator);
    expect(escaped.defaultPrevented).toBe(true);
    expect(escapesPassedOn).toEqual([]);
    expect(escapeOn(indicator).defaultPrevented).toBe(false);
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

  it("opens above an indicator in the window's lower half, below one in its upper half, inside the window", () => {
    const { panel, indicator, pop } = panelBy();
    Object.defineProperty(document.documentElement, "clientWidth", {
      value: 1000,
      configurable: true,
    });
    Object.defineProperty(document.documentElement, "clientHeight", {
      value: 800,
      configurable: true,
    });
    Object.defineProperty(pop, "offsetWidth", { value: 300 });
    const at = (box: { right: number; top: number; bottom: number }) => {
      indicator.getBoundingClientRect = () => ({ ...box, left: 0, width: 0, height: 0 }) as DOMRect;
    };
    at({ right: 900, top: 770, bottom: 790 });
    panel.toggle(indicator);
    expect([pop.style.top, pop.style.bottom, pop.style.left]).toEqual(["", "38px", "600px"]);
    panel.close(false);
    at({ right: 100, top: 10, bottom: 30 });
    panel.toggle(indicator);
    expect([pop.style.top, pop.style.bottom, pop.style.left]).toEqual(["38px", "", "12px"]);
    at({ right: 5000, top: 10, bottom: 50 });
    window.dispatchEvent(new Event("resize"));
    expect([pop.style.top, pop.style.left]).toEqual(["58px", "688px"]);
    Reflect.deleteProperty(document.documentElement, "clientWidth");
    Reflect.deleteProperty(document.documentElement, "clientHeight");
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
    const backedUp: BackupStatus = {
      ...NOT_CONNECTED,
      state: "backedUp",
      remote: ADDRESS,
      backedUp: Date.now(),
      private: true,
    };
    const { panel, indicator, pop, backUp } = panelBy(backedUp);
    panel.toggle(indicator);
    const now = [...pop.querySelectorAll("button")].find(
      (dom) => dom.textContent === "Back up now",
    ) as HTMLButtonElement;
    now.focus();
    now.click();
    expect(document.activeElement).toBe(pop);
    backUp.resolve(null);
    await flush();
    expect(document.activeElement?.textContent).toBe("Back up now");
    expect((document.activeElement as HTMLButtonElement).disabled).toBe(false);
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

describe("the connect dialog's Esc", () => {
  function opened() {
    const parts = panelBy();
    parts.panel.toggle(parts.indicator);
    const connect = [...parts.pop.querySelectorAll("button")].find(
      (button) => button.textContent === "Connect a repository…",
    ) as HTMLButtonElement;
    connect.click();
    return parts;
  }

  it("closes the dialog, with focus back on the indicator that opened the panel", () => {
    const { dialog, indicator, pop, panel, escapesPassedOn } = opened();
    expect(pop.hidden).toBe(true);
    expect(dialog.open).toBe(true);
    expect(panel.dialogOpen).toBe(true);
    expect(document.activeElement?.id).toBe("connect-address");
    const escaped = escapeOn(document.activeElement);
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
    find<HTMLFormElement>(dialog, "form").requestSubmit();
    const escaped = escapeOn(address);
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
