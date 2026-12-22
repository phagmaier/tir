// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import type { LengthChange, SceneLength } from "../core/overview.ts";
import { LengthChanges, WHAT_LENGTH_CHANGES_ARE } from "./length-changes.ts";

const EARLY = { name: "Early Pages", file: "Early Pages.tir" };
const LATE = { name: "Late Pages", file: "Late Pages.tir" };

const scene = (number: number, lines: number, heading = `INT. ROOM ${number}`): SceneLength => ({
  number,
  heading,
  page: 1,
  lines,
});

const EVERY_KIND: readonly LengthChange[] = [
  { kind: "kept", from: scene(1, 1200), to: scene(1, 1212) },
  { kind: "kept", from: scene(2, 9), to: scene(2, 5) },
  { kind: "removed", from: scene(3, 7, "") },
  { kind: "added", to: scene(3, 20) },
  { kind: "moved", from: scene(9, 6), to: scene(4, 6) },
  { kind: "moved", from: scene(8, 6), to: scene(5, 7) },
  { kind: "ambiguous", from: [scene(4, 3)], to: [scene(6, 3), scene(7, 3)] },
];

function lengthChanges(drafts = [EARLY, LATE]) {
  const chosen = vi.fn();
  const changes = new LengthChanges(drafts, chosen);
  document.body.append(changes.section);
  const choices = () => [...changes.section.querySelectorAll("button")];
  return {
    changes,
    chosen,
    choices,
    pressed: () => choices().map((choice) => choice.getAttribute("aria-pressed")),
    status: () => changes.section.querySelector('[role="status"]')?.textContent,
    rows: () =>
      [...changes.section.querySelectorAll("tr")].map((row) =>
        [...row.cells].map((cell) => cell.textContent),
      ),
  };
}

afterEach(() => document.body.replaceChildren());

describe("length changes", () => {
  it("offers the project's other drafts, comparing none until one is chosen", () => {
    const { changes, chosen, choices, pressed, status, rows } = lengthChanges();
    expect(changes.section.textContent).toBe(
      `Length changes${WHAT_LENGTH_CHANGES_ARE}Early PagesLate Pages`,
    );
    expect(pressed()).toEqual(["false", "false"]);
    expect([status(), rows()]).toEqual(["", []]);
    expect(chosen).not.toHaveBeenCalled();
    choices()[1]?.click();
    expect(chosen.mock.calls).toEqual([[LATE.file]]);
    expect(pressed()).toEqual(["false", "false"]);
  });

  it("says when there is no other draft", () => {
    const { changes, choices } = lengthChanges([]);
    expect(changes.section.textContent).toBe("Length changesNo other draft to compare with");
    expect(choices()).toEqual([]);
  });

  it("shows both lengths and a signed change for matched scenes alone, naming what the rest are", () => {
    const { changes, rows, status } = lengthChanges();
    changes.show(EARLY.file, EVERY_KIND);
    expect(status()).toBe(
      "Scenes compared with “Early Pages”: 2 longer, 1 shorter, 1 the same length, 1 new, 1 removed, 1 ambiguous match.",
    );
    expect(rows()).toEqual([
      ["Scene", "Was", "Now", "Change"],
      ["1", "INT. ROOM 1", "1,200", "1,212", "+12"],
      ["2", "INT. ROOM 2", "9", "5", "−4"],
      ["", "Empty heading Scene 3 in “Early Pages”", "7", "", "Removed"],
      ["3", "INT. ROOM 3", "", "20", "New"],
      ["4", "INT. ROOM 4 Moved from scene 9", "6", "6", "0"],
      ["5", "INT. ROOM 5 Moved from scene 8", "6", "7", "+1"],
      ["", "INT. ROOM 4 Scene 4 in “Early Pages”", "3", "", "Ambiguous"],
      ["6", "INT. ROOM 6", "", "3"],
      ["7", "INT. ROOM 7", "", "3"],
    ]);
    expect(changes.section.querySelector<HTMLTableCellElement>("[rowspan]")?.rowSpan).toBe(3);
  });

  it("says when neither draft has a scene, without a table", () => {
    const { changes, rows, status } = lengthChanges();
    changes.show(EARLY.file, []);
    expect(status()).toBe("No scenes in this draft or in “Early Pages”.");
    expect(rows()).toEqual([]);
  });

  it("replaces one draft's changes with another's, and doesn't ask again for the one shown", () => {
    const { changes, chosen, choices, pressed, rows, status } = lengthChanges();
    changes.show(EARLY.file, EVERY_KIND);
    changes.show(LATE.file, EVERY_KIND.slice(0, 1));
    expect([changes.baseline, pressed()]).toEqual([LATE.file, ["false", "true"]]);
    expect(status()).toBe("Scenes compared with “Late Pages”: 1 longer.");
    expect(rows()).toHaveLength(2);
    choices()[1]?.click();
    expect(chosen).not.toHaveBeenCalled();
    changes.clear();
    expect([changes.baseline, pressed()]).toEqual([null, ["false", "false"]]);
    expect([status(), rows()]).toEqual(["", []]);
    choices()[1]?.click();
    expect(chosen).toHaveBeenCalledExactlyOnceWith(LATE.file);
  });

  it("offers the drafts there are now, dropping changes from one it can no longer name", () => {
    const { changes, choices, rows } = lengthChanges();
    changes.show(EARLY.file, EVERY_KIND);
    changes.offer([{ ...EARLY, name: "First Pages" }]);
    expect(choices().map((choice) => choice.textContent)).toEqual(["First Pages"]);
    expect([changes.baseline, rows()]).toEqual([null, []]);
    changes.show(LATE.file, EVERY_KIND);
    expect([changes.baseline, rows()]).toEqual([null, []]);
  });

  it("gives focus to a draft only while it is offered on screen", () => {
    const { changes, choices } = lengthChanges();
    expect(changes.focus(LATE.file)).toBe(true);
    expect(document.activeElement).toBe(choices()[1]);
    expect(changes.focus("Gone.tir")).toBe(false);
    changes.section.remove();
    expect(changes.focus(EARLY.file)).toBe(false);
  });
});
