// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from "vitest";
import { NOT_CONNECTED } from "./backup.ts";
import { BackupPanel, type BackupSide } from "./backup-panel.ts";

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

function connectDialog() {
  const statusBar = document.createElement("div");
  const indicator = document.createElement("button");
  statusBar.append(indicator);
  document.body.append(statusBar);
  const checks: string[] = [];
  const opens: { address: string; answer: PromiseWithResolvers<boolean> }[] = [];
  const side: BackupSide = {
    status: () => NOT_CONNECTED,
    saved: () => ({ state: "saved", problem: null }),
    place: async () => "~/Screenplays",
    backUpNow: async () => null,
    resume: async () => null,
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
