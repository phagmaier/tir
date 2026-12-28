// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from "vitest";
import { focusDialogsAsWebKitDoes } from "./fixtures/dialogs.ts";
import { pressEscape, pressKey, recordEscapesPassedOn } from "./fixtures/keys.ts";
import { flush } from "./fixtures/waits.ts";
import {
  CHOOSE,
  HOW_IT_MOVES,
  LibraryMoveDialog,
  type LibraryPlace,
  MOVE,
  MOVING,
  RENAME,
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

function labelled(within: ParentNode, label: string): HTMLButtonElement {
  const found = [...within.querySelectorAll("button")].find(
    (button) => button.textContent === label,
  );
  if (!found) throw new Error(`No button reads ${label}`);
  return found;
}

const DOCUMENTS: LibraryPlace = { location: "~/Documents", name: "Tir" };
const ANOTHER_DRIVE =
  "That location is on another drive or partition. Tir only renames the library folder; it never copies it.";

async function opened(place: LibraryPlace = DOCUMENTS) {
  const moves: { name: string; answer: PromiseWithResolvers<boolean> }[] = [];
  const picks: PromiseWithResolvers<string | null>[] = [];
  const places: string[] = [];
  const closed: string[] = [];
  const opener = document.createElement("button");
  document.body.append(opener);
  opener.focus();
  const mover = new LibraryMoveDialog({
    place: async () => {
      places.push(place.location);
      return place;
    },
    choose: () => {
      const pick = Promise.withResolvers<string | null>();
      picks.push(pick);
      return pick.promise;
    },
    move: (name) => {
      const answer = Promise.withResolvers<boolean>();
      moves.push({ name, answer });
      return answer.promise;
    },
    closed: () => closed.push("closed"),
  });
  await mover.show();
  const dialog = find<HTMLDialogElement>(document, ".library-move-dialog");
  const name = find<HTMLInputElement>(dialog, "#library-move-name");
  const choose = labelled(dialog, CHOOSE);
  return {
    mover,
    dialog,
    name,
    moves,
    picks,
    places,
    closed,
    choose,
    form: find<HTMLFormElement>(dialog, "form"),
    confirm: find<HTMLButtonElement>(dialog, "button[type=submit]"),
    cancel: labelled(dialog, "Cancel"),
    problem: find<HTMLElement>(dialog, "#library-move-problem"),
    progress: find<HTMLElement>(dialog, "[role=status]"),
    location: find<HTMLElement>(dialog, ".library-move-location"),
    path: find<HTMLElement>(dialog, "dd:last-of-type"),
    type(text: string) {
      name.value = text;
      name.dispatchEvent(new Event("input", { bubbles: true }));
    },
    async pick(answer: string | null) {
      choose.click();
      picks.at(-1)?.resolve(answer);
      await flush();
    },
  };
}

describe("the Move or rename library dialog", () => {
  it("opens on the folder's name, selected, with where Tir says it is and how moving works", async () => {
    const { dialog, name, location, path, confirm, choose } = await opened();
    expect(dialog.open).toBe(true);
    expect(find<HTMLElement>(dialog, "h2").textContent).toBe("Move or rename library");
    expect(document.activeElement).toBe(name);
    expect(name.value).toBe("Tir");
    expect([name.selectionStart, name.selectionEnd]).toEqual([0, 3]);
    expect(location.textContent).toBe("~/Documents");
    expect(location.parentElement).toBe(choose.parentElement);
    expect(choose.getAttribute("aria-describedby")).toBe(location.id);
    expect(path.textContent).toBe("~/Documents/Tir");
    expect(dialog.textContent).toContain(HOW_IT_MOVES);
    expect(confirm.textContent).toBe(RENAME);
  });

  it("disables the confirm while the result is the library's current path, spaces around the name aside", async () => {
    const { confirm, type, path } = await opened();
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

  it("names each refused name's reason under the field and disables the confirm", async () => {
    const { confirm, type, problem, name, path } = await opened();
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

  it("rechecks the restored name in the chosen location and forgets it after Cancel", async () => {
    const { name, path, problem, type, pick, mover, cancel, confirm } = await opened();
    type("Scripts");
    type(".Scripts");
    await pick("~/Work");
    name.focus();
    pressKey({ key: "z", ctrlKey: true });
    expect(path.textContent).toBe("~/Work/Scripts");
    expect(problem.textContent).toBe("");
    expect(confirm.disabled).toBe(false);
    pressKey({ key: "y", ctrlKey: true });
    expect(problem.textContent).toContain("would hide the folder");
    expect(confirm.disabled).toBe(true);
    cancel.click();
    await mover.show();
    pressKey({ key: "z", ctrlKey: true });
    expect(name.value).toBe("Tir");
    expect(path.textContent).toBe("~/Documents/Tir");
  });

  it("shows a chosen location and the new path in it, and offers to move rather than rename", async () => {
    const { confirm, location, path, type, pick } = await opened();
    await pick("~/Work in progress");
    expect(location.textContent).toBe("~/Work in progress");
    expect(path.textContent).toBe("~/Work in progress/Tir");
    expect(confirm.textContent).toBe(MOVE);
    expect(confirm.disabled).toBe(false);
    type("Scripts");
    expect(path.textContent).toBe("~/Work in progress/Scripts");
    expect(confirm.textContent).toBe(MOVE);
    await pick("~/Documents");
    expect(confirm.textContent).toBe(RENAME);
    expect(confirm.disabled).toBe(false);
    type("Tir");
    expect(confirm.disabled).toBe(true);
  });

  it("keeps the previous location when the picker is cancelled", async () => {
    const { confirm, location, path, pick } = await opened();
    await pick(null);
    expect([location.textContent, path.textContent]).toEqual(["~/Documents", "~/Documents/Tir"]);
    expect([confirm.textContent, confirm.disabled]).toEqual([RENAME, true]);
    await pick("/srv/Shared");
    await pick(null);
    expect([location.textContent, path.textContent]).toEqual(["/srv/Shared", "/srv/Shared/Tir"]);
    expect([confirm.textContent, confirm.disabled]).toEqual([MOVE, false]);
  });

  it("does nothing while the picker is open, then gives focus back to Choose…", async () => {
    const { dialog, mover, name, form, confirm, cancel, choose, picks, moves, type } =
      await opened();
    type("Scripts");
    choose.click();
    expect([confirm.disabled, cancel.disabled, choose.disabled, name.readOnly]).toEqual([
      true,
      true,
      true,
      true,
    ]);
    choose.click();
    form.requestSubmit();
    pressEscape(name);
    mover.close();
    expect(dialog.open).toBe(true);
    expect(picks).toHaveLength(1);
    expect(moves).toEqual([]);
    picks[0]?.resolve(null);
    await flush();
    expect([confirm.disabled, cancel.disabled, choose.disabled, name.readOnly]).toEqual([
      false,
      false,
      false,
      false,
    ]);
    expect(document.activeElement).toBe(choose);
  });

  it("says why when the picker fails, keeping the location", async () => {
    const { choose, picks, progress, location } = await opened();
    choose.click();
    picks[0]?.reject(new Error("Tir could not open a folder picker."));
    await flush();
    expect(progress.textContent).toBe("Tir could not open a folder picker.");
    expect(location.textContent).toBe("~/Documents");
    expect(choose.disabled).toBe(false);
  });

  it("confirms on Enter with the trimmed name, then holds everything while Tir moves and restarts", async () => {
    const { dialog, name, form, confirm, cancel, choose, moves, progress, type, mover } =
      await opened();
    type(" Scripts ");
    form.requestSubmit();
    expect(moves.map((move) => move.name)).toEqual(["Scripts"]);
    expect(progress.textContent).toBe(MOVING);
    expect([confirm.disabled, cancel.disabled, choose.disabled, name.readOnly]).toEqual([
      true,
      true,
      true,
      true,
    ]);
    form.requestSubmit();
    choose.click();
    pressEscape(name);
    mover.close();
    expect(dialog.open).toBe(true);
    expect(moves).toHaveLength(1);
    mover.waiting();
    expect(progress.textContent).toBe(WAITING_FOR_BACKUP);
  });

  it("stays held once the move is under way, as Tir restarts", async () => {
    const { dialog, name, form, moves, type } = await opened();
    type("Scripts");
    form.requestSubmit();
    moves[0]?.answer.resolve(true);
    await flush();
    pressEscape(name);
    expect(dialog.open).toBe(true);
    expect(name.readOnly).toBe(true);
  });

  it("keeps the dialog open with Tir's reason when the move is refused, ready to try again", async () => {
    const { dialog, name, form, confirm, cancel, moves, progress, type } = await opened();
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

  it("keeps a refused location with Tir's reason until another is chosen", async () => {
    const { dialog, form, confirm, choose, moves, progress, location, pick } = await opened();
    await pick("/run/media/writer/Stick");
    form.requestSubmit();
    moves[0]?.answer.reject(new Error(ANOTHER_DRIVE));
    await flush();
    expect(dialog.open).toBe(true);
    expect(progress.textContent).toBe(ANOTHER_DRIVE);
    expect(location.textContent).toBe("/run/media/writer/Stick");
    expect([confirm.textContent, confirm.disabled, choose.disabled]).toEqual([MOVE, false, false]);
    await pick("~/Work");
    expect(progress.textContent).toBe("");
  });

  it("gives the dialog back as it was when Tir declines to move, as it does when closing begins", async () => {
    const { form, moves, progress, type, confirm, cancel } = await opened();
    type("Scripts");
    form.requestSubmit();
    moves[0]?.answer.resolve(false);
    await flush();
    expect(progress.textContent).toBe("");
    expect([confirm.disabled, cancel.disabled]).toEqual([false, false]);
  });

  it("moves nothing on Enter while the name is refused or unchanged", async () => {
    const { form, moves, type } = await opened();
    form.requestSubmit();
    type(".Scripts");
    form.requestSubmit();
    expect(moves).toEqual([]);
  });

  it("closes on Escape or Cancel without moving, keeping Escape from the window", async () => {
    const escapesPassedOn = recordEscapesPassedOn();
    const { dialog, name, cancel, moves, closed, type, mover } = await opened();
    type("Scripts");
    const escaped = pressEscape(name);
    expect(dialog.open).toBe(false);
    expect(escaped.defaultPrevented).toBe(true);
    expect(escapesPassedOn).toEqual([]);
    expect(closed).toEqual(["closed"]);
    await mover.show();
    expect(find<HTMLInputElement>(dialog, "#library-move-name").value).toBe("Tir");
    cancel.click();
    expect(dialog.open).toBe(false);
    expect(closed).toEqual(["closed", "closed"]);
    expect(moves).toEqual([]);
  });

  it("asks Tir where the library is each time it opens, so a cancelled choice is forgotten", async () => {
    const { mover, cancel, location, places, pick } = await opened();
    await pick("~/Work");
    cancel.click();
    await mover.show();
    expect(places).toEqual(["~/Documents", "~/Documents"]);
    expect(location.textContent).toBe("~/Documents");
  });

  it("opens once however often it is asked while Tir answers", async () => {
    const { mover, places, dialog } = await opened();
    mover.close();
    await Promise.all([mover.show(), mover.show()]);
    expect(places).toHaveLength(2);
    expect(dialog.open).toBe(true);
  });

  it("stays shut when closed while Tir says where the library is, counting as open meanwhile", async () => {
    for (const answer of ["place", "failure"] as const) {
      document.body.replaceChildren();
      const asked = Promise.withResolvers<LibraryPlace>();
      const mover = new LibraryMoveDialog({
        place: () => asked.promise,
        choose: async () => null,
        move: async () => true,
        closed: () => {},
      });
      const showing = mover.show();
      expect(mover.open).toBe(true);
      mover.close();
      expect(mover.open).toBe(false);
      if (answer === "place") asked.resolve(DOCUMENTS);
      else asked.reject(new Error("The library folder is missing."));
      await showing;
      expect(mover.open).toBe(false);
      expect(find<HTMLDialogElement>(document, ".library-move-dialog").open).toBe(false);
    }
  });

  it("says why it can't open when Tir can't say where the library is", async () => {
    const mover = new LibraryMoveDialog({
      place: async () => {
        throw new Error("The library folder is missing.");
      },
      choose: async () => null,
      move: async () => true,
      closed: () => {},
    });
    await expect(mover.show()).rejects.toThrow("The library folder is missing.");
    expect(mover.open).toBe(false);
  });

  it("joins the name to a location at the top of the home folder or the drive", async () => {
    const home = await opened({ location: "~", name: "Screenplays" });
    home.type("Scripts");
    expect(home.path.textContent).toBe("~/Scripts");
    document.body.replaceChildren();
    const root = await opened({ location: "/", name: "Screenplays" });
    root.type("Scripts");
    expect(root.path.textContent).toBe("/Scripts");
  });
});
