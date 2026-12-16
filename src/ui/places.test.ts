import { describe, expect, it } from "vitest";
import type { ProjectInfo } from "../core/model.ts";
import { withDraftRenamed, withNewDraft, withProjectIdentities } from "../core/project-file.ts";
import { DEFAULT_SETTINGS, readSettings, type Settings, writeSettings } from "../core/settings.ts";
import { listedProject } from "./fixtures/projects.ts";
import type { Library, Project } from "./library.ts";
import { Places } from "./places.ts";
import type { Place } from "./saving.ts";

const FIRST = "First Draft.tir";
const SECOND = "Second Draft.tir";
const SALT_LINE: ProjectInfo = {
  name: "Salt Line",
  id: "salt",
  activeDraft: FIRST,
  drafts: [
    { name: "First Draft", file: FIRST, id: "salt-first" },
    { name: "Second Draft", file: SECOND, id: "salt-second" },
  ],
};
const TIDE_LINE: ProjectInfo = {
  name: "Tide Line",
  activeDraft: FIRST,
  drafts: [{ name: "First Draft", file: FIRST }],
};
const FIRST_TEXT = ["INT. HARBOUR OFFICE - NIGHT", "The bell rings.", "MARA", "Tonight."];
const SECOND_TEXT = ["EXT. PLATFORM - DAY", "Rain on the rails.", "MARA", "Late again."];

const saltLine = listedProject("Salt Line", { info: SALT_LINE, files: [FIRST, SECOND] });
const tideLine = listedProject("Tide Line", { info: TIDE_LINE });
const listing = (...projects: Project[]): Library => ({
  names: projects.map(({ folder }) => folder),
  projects,
  unreadable: [],
});

function placesWith(settings: Settings = DEFAULT_SETTINGS, listed: Library | null = null) {
  const machine = { settings, listed, saves: 0 };
  const places = new Places({
    settings: () => machine.settings,
    save: (change) => {
      machine.settings = { ...machine.settings, ...change };
      machine.saves++;
    },
    listed: () => machine.listed,
  });
  return { places, machine };
}

const at = (project: Project, file: string): Place => ({ project, file });
const caretIn = (places: Places, place: Place, texts: readonly string[]) =>
  places.restoredFor(place, texts)?.caret ?? null;

describe("the place kept for each draft", () => {
  it("brings each of two drafts back to where it was left", () => {
    const { places } = placesWith();
    places.keep(at(saltLine, FIRST), { texts: FIRST_TEXT, caret: { element: 1, offset: 4 } });
    places.keep(at(saltLine, SECOND), { texts: SECOND_TEXT, caret: { element: 3, offset: 2 } });
    expect(caretIn(places, at(saltLine, FIRST), FIRST_TEXT)).toEqual({ element: 1, offset: 4 });
    expect(caretIn(places, at(saltLine, SECOND), SECOND_TEXT)).toEqual({ element: 3, offset: 2 });
  });

  it("brings back the view each was left at with its caret, after a restart too", () => {
    const { places, machine } = placesWith();
    const first = { line: { element: 2, offset: 0 }, below: 120, pan: 0.5 };
    const second = { line: { element: 1, offset: 6 }, below: 0, pan: 0 };
    places.keep(at(saltLine, FIRST), {
      texts: FIRST_TEXT,
      caret: { element: 0, offset: 4 },
      view: first,
    });
    places.keep(at(saltLine, SECOND), {
      texts: SECOND_TEXT,
      caret: { element: 3, offset: 2 },
      view: second,
    });
    const restarted = placesWith(readSettings(writeSettings(machine.settings))).places;
    expect(restarted.restoredFor(at(saltLine, FIRST), FIRST_TEXT)).toEqual({
      caret: { element: 0, offset: 4 },
      view: first,
    });
    expect(restarted.restoredFor(at(saltLine, SECOND), SECOND_TEXT)).toEqual({
      caret: { element: 3, offset: 2 },
      view: second,
    });
  });

  it("writes settings only when the place changes", () => {
    const { places, machine } = placesWith();
    const left = { texts: FIRST_TEXT, caret: { element: 1, offset: 4 } };
    places.keep(at(saltLine, FIRST), left);
    places.keep(at(saltLine, FIRST), left);
    expect(machine.saves).toBe(1);
    places.keep(at(saltLine, FIRST), { ...left, caret: { element: 2, offset: 0 } });
    expect(machine.saves).toBe(2);
  });

  it("finds them again after a restart", () => {
    const { places, machine } = placesWith();
    places.keep(at(saltLine, FIRST), { texts: FIRST_TEXT, caret: { element: 1, offset: 4 } });
    places.keep(at(saltLine, SECOND), { texts: SECOND_TEXT, caret: { element: 3, offset: 2 } });
    const restarted = placesWith(readSettings(writeSettings(machine.settings))).places;
    expect(caretIn(restarted, at(saltLine, FIRST), FIRST_TEXT)).toEqual({ element: 1, offset: 4 });
    expect(caretIn(restarted, at(saltLine, SECOND), SECOND_TEXT)).toEqual({
      element: 3,
      offset: 2,
    });
  });

  it("brings both drafts back after one is renamed, its project too, and Tir restarts", () => {
    const { places, machine } = placesWith();
    places.keep(at(saltLine, FIRST), { texts: FIRST_TEXT, caret: { element: 1, offset: 4 } });
    places.keep(at(saltLine, SECOND), { texts: SECOND_TEXT, caret: { element: 3, offset: 2 } });
    const polish = withDraftRenamed(SALT_LINE, SECOND, "Polish", []);
    const renamed = listedProject("Salt Coast", { info: polish.project });
    machine.listed = listing(renamed);
    const restarted = placesWith(readSettings(writeSettings(machine.settings)), machine.listed);
    expect(caretIn(restarted.places, at(renamed, polish.file), SECOND_TEXT)).toEqual({
      element: 3,
      offset: 2,
    });
    expect(caretIn(restarted.places, at(renamed, FIRST), FIRST_TEXT)).toEqual({
      element: 1,
      offset: 4,
    });
  });

  it("follows legacy Tide Line through its rename to version 2", () => {
    const { places, machine } = placesWith();
    places.keep(at(tideLine, FIRST), { texts: FIRST_TEXT, caret: { element: 2, offset: 1 } });
    const upgraded = withProjectIdentities(TIDE_LINE, "Tide Line");
    const renamed = listedProject("Ebb Line", { info: { ...upgraded, name: "Ebb Line" } });
    machine.listed = listing(renamed);
    expect(caretIn(places, at(renamed, FIRST), FIRST_TEXT)).toEqual({ element: 2, offset: 1 });
  });

  it("keeps the original's place out of a duplicate draft, copied folder or other library", () => {
    const { places, machine } = placesWith(DEFAULT_SETTINGS);
    places.keep(at(saltLine, FIRST), { texts: FIRST_TEXT, caret: { element: 1, offset: 4 } });
    const duplicated = withNewDraft(SALT_LINE, { name: "Copy", id: "salt-copy" }, []);
    const withDuplicate = listedProject("Salt Line", { info: duplicated.project });
    const copy = listedProject("Salt Line copy", { info: SALT_LINE, files: [FIRST, SECOND] });
    machine.listed = listing(withDuplicate, copy);
    expect(caretIn(places, at(withDuplicate, duplicated.file), FIRST_TEXT)).toBeNull();
    expect(caretIn(places, at(copy, FIRST), FIRST_TEXT)).toBeNull();
    expect(caretIn(places, at(saltLine, FIRST), FIRST_TEXT)).toEqual({ element: 1, offset: 4 });
    machine.settings = { ...machine.settings, library: "~/Other Scripts" };
    expect(caretIn(places, at(saltLine, FIRST), FIRST_TEXT)).toBeNull();
  });

  it("follows no moved draft until the library has been listed", () => {
    const { places } = placesWith();
    places.keep(at(saltLine, FIRST), { texts: FIRST_TEXT, caret: { element: 1, offset: 4 } });
    const renamed = listedProject("Salt Coast", { info: SALT_LINE, files: [FIRST, SECOND] });
    expect(caretIn(places, at(renamed, FIRST), FIRST_TEXT)).toBeNull();
  });

  it("follows a replaced file's text where it still says where the caret was", () => {
    const { places } = placesWith();
    places.keep(at(saltLine, FIRST), { texts: FIRST_TEXT, caret: { element: 1, offset: 4 } });
    const replaced = ["FADE IN:", ...FIRST_TEXT];
    expect(caretIn(places, at(saltLine, FIRST), replaced)).toEqual({ element: 2, offset: 4 });
    const rewritten = FIRST_TEXT.with(1, "The bell stops.");
    expect(caretIn(places, at(saltLine, FIRST), rewritten)).toBeNull();
  });
});
