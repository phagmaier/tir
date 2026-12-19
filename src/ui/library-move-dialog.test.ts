// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from "vitest";
import { focusDialogsAsWebKitDoes } from "./fixtures/dialogs.ts";
import { pressEscape, recordEscapesPassedOn } from "./fixtures/keys.ts";
import { flush } from "./fixtures/waits.ts";
import {
  HOW_IT_MOVES,
  LibraryMoveDialog,
  MOVING,
  WAITING_FOR_BACKUP,
} from "./library-move-dialog.ts";

focusDialogsAsWebKitDoes();

afterEach(() => {
  document.body.replaceChildren();
});

function find<T extends Element>(within: ParentNode, selector: string): T {
  const found = within.querySelector<T>(selector);
  if (!found) throw new Error(`Nothing matches ${selector}`);
  return found;
}

function opened(shown = "~/Documents/Tir") {
  const moves: { name: string; answer: PromiseWithResolvers<boolean> }[] = [];
  const closed: string[] = [];
  const opener = document.createElement("button");
  document.body.append(opener);
  opener.focus();
  const mover = new LibraryMoveDialog({
    move: (name) => {
      const answer = Promise.withResolvers<boolean>();
      moves.push({ name, answer });
      return answer.promise;
    },
    closed: () => closed.push("closed"),
  });
  mover.show(shown);
  const dialog = find<HTMLDialogElement>(document, ".library-move-dialog");
  const name = find<HTMLInputElement>(dialog, "#library-move-name");
  const values = [...dialog.querySelectorAll("dd")].map((dd) => dd);
  return {
    mover,
    dialog,
    name,
    moves,
    closed,
    form: find<HTMLFormElement>(dialog, "form"),
    confirm: find<HTMLButtonElement>(dialog, "button[type=submit]"),
    cancel: find<HTMLButtonElement>(dialog, "button[type=button]"),
    problem: find<HTMLElement>(dialog, "#library-move-problem"),
    progress: find<HTMLElement>(dialog, "[role=status]"),
    location: values[0] as HTMLElement,
    path: values[1] as HTMLElement,
    type(text: string) {
      name.value = text;
      name.dispatchEvent(new Event("input", { bubbles: true }));
    },
  };
}

describe("the Move or rename library dialog", () => {
  it("opens on the folder's name, selected, with where it is and how moving works", () => {
    const { dialog, name, location, path, confirm } = opened();
    expect(dialog.open).toBe(true);
    expect(find<HTMLElement>(dialog, "h2").textContent).toBe("Move or rename library");
    expect(document.activeElement).toBe(name);
    expect(name.value).toBe("Tir");
    expect([name.selectionStart, name.selectionEnd]).toEqual([0, 3]);
    expect(location.textContent).toBe("~/Documents");
    expect(path.textContent).toBe("~/Documents/Tir");
    expect(dialog.textContent).toContain(HOW_IT_MOVES);
    expect(confirm.textContent).toBe("Rename and restart");
  });

  it("disables the confirm while the result is the library's current path, spaces around the name aside", () => {
    const { confirm, type, path } = opened();
    expect(confirm.disabled).toBe(true);
    type("Scripts");
    expect(confirm.disabled).toBe(false);
    expect(path.textContent).toBe("~/Documents/Scripts");
    type("  Tir ");
    expect(confirm.disabled).toBe(true);
    type("  Scripts  ");
    expect(confirm.disabled).toBe(false);
    expect(path.textContent).toBe("~/Documents/Scripts");
  });

  it("names each refused name's reason under the field and disables the confirm", () => {
    const { confirm, type, problem, name, path } = opened();
    for (const [typed, reason] of [
      ["", "Type a name for the library folder."],
      ["   ", "Type a name for the library folder."],
      [".Scripts", "A name starting with “.” would hide the folder."],
      ["Old/Scripts", "A folder name can't contain “/” or “\\”."],
      ["Old\\Scripts", "A folder name can't contain “/” or “\\”."],
      ["Sc\0ripts", "A folder name can't contain control characters or direction marks."],
      ["Sc\u202Eripts", "A folder name can't contain control characters or direction marks."],
      ["x".repeat(256), "That name is too long for a folder."],
    ]) {
      type(typed as string);
      expect([typed, problem.textContent]).toEqual([typed, reason]);
      expect(confirm.disabled).toBe(true);
      expect(name.getAttribute("aria-invalid")).toBe("true");
      expect(path.textContent).toBe("—");
    }
    type("Scripts");
    expect(problem.textContent).toBe("");
    expect(name.getAttribute("aria-invalid")).toBe("false");
    expect(name.getAttribute("aria-describedby")).toBe(problem.id);
  });

  it("confirms on Enter with the trimmed name, then holds everything while Tir moves and restarts", () => {
    const { dialog, name, form, confirm, cancel, moves, progress, type, mover } = opened();
    type(" Scripts ");
    form.requestSubmit();
    expect(moves.map((move) => move.name)).toEqual(["Scripts"]);
    expect(progress.textContent).toBe(MOVING);
    expect([confirm.disabled, cancel.disabled, name.readOnly]).toEqual([true, true, true]);
    form.requestSubmit();
    pressEscape(name);
    mover.close();
    expect(dialog.open).toBe(true);
    expect(moves).toHaveLength(1);
    mover.waiting();
    expect(progress.textContent).toBe(WAITING_FOR_BACKUP);
  });

  it("stays held once the move is under way, as Tir restarts", async () => {
    const { dialog, name, form, moves, type } = opened();
    type("Scripts");
    form.requestSubmit();
    moves[0]?.answer.resolve(true);
    await flush();
    pressEscape(name);
    expect(dialog.open).toBe(true);
    expect(name.readOnly).toBe(true);
  });

  it("keeps the dialog open with Tir's reason when the move is refused, ready to try again", async () => {
    const { dialog, name, form, confirm, cancel, moves, progress, type } = opened();
    type("Scripts");
    form.requestSubmit();
    moves[0]?.answer.reject(new Error("Something in that folder is already called “Scripts”."));
    await flush();
    expect(dialog.open).toBe(true);
    expect(progress.textContent).toBe("Something in that folder is already called “Scripts”.");
    expect([confirm.disabled, cancel.disabled, name.readOnly]).toEqual([false, false, false]);
    expect(document.activeElement).toBe(name);
    type("Scripts 2");
    expect(progress.textContent).toBe("");
  });

  it("gives the dialog back as it was when Tir declines to move, as it does when closing begins", async () => {
    const { form, moves, progress, type, confirm, cancel } = opened();
    type("Scripts");
    form.requestSubmit();
    moves[0]?.answer.resolve(false);
    await flush();
    expect(progress.textContent).toBe("");
    expect([confirm.disabled, cancel.disabled]).toEqual([false, false]);
  });

  it("moves nothing on Enter while the name is refused or unchanged", () => {
    const { form, moves, type } = opened();
    form.requestSubmit();
    type(".Scripts");
    form.requestSubmit();
    expect(moves).toEqual([]);
  });

  it("closes on Escape or Cancel without moving, keeping Escape from the window", () => {
    const escapesPassedOn = recordEscapesPassedOn();
    const { dialog, name, cancel, moves, closed, type, mover } = opened();
    type("Scripts");
    const escaped = pressEscape(name);
    expect(dialog.open).toBe(false);
    expect(escaped.defaultPrevented).toBe(true);
    expect(escapesPassedOn).toEqual([]);
    expect(closed).toEqual(["closed"]);
    mover.show("~/Documents/Tir");
    expect(find<HTMLInputElement>(dialog, "#library-move-name").value).toBe("Tir");
    cancel.click();
    expect(dialog.open).toBe(false);
    expect(closed).toEqual(["closed", "closed"]);
    expect(moves).toEqual([]);
  });

  it("splits a library at the top of the home folder or the drive", () => {
    const home = opened("~/Screenplays");
    expect([home.location.textContent, home.name.value]).toEqual(["~", "Screenplays"]);
    home.type("Scripts");
    expect(home.path.textContent).toBe("~/Scripts");
    document.body.replaceChildren();
    const root = opened("/Screenplays");
    expect([root.location.textContent, root.name.value]).toEqual(["/", "Screenplays"]);
    root.type("Scripts");
    expect(root.path.textContent).toBe("/Scripts");
  });

  it("ignores slashes after a library path set by hand", () => {
    const slashed = opened("/srv/Screenplays//");
    expect([slashed.location.textContent, slashed.name.value]).toEqual(["/srv", "Screenplays"]);
    slashed.type("Scripts");
    expect(slashed.path.textContent).toBe("/srv/Scripts");
    expect(slashed.confirm.disabled).toBe(false);
  });
});
