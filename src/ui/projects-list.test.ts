import { describe, expect, it } from "vitest";
import { writeDraft } from "../core/draft-file.ts";
import { newTitlePage, type ProjectInfo } from "../core/model.ts";
import { newProject } from "../core/project-file.ts";
import { devScript } from "./development.ts";
import { listedProject as project } from "./fixtures/projects.ts";
import type { Library, Project } from "./library.ts";
import { FIRST_DRAFT } from "./opening.ts";
import { importTarget, PageCounter, rows, whenEdited } from "./projects-list.ts";

const localTime = (day: number, hour: number, minute = 0) =>
  new Date(2026, 10, day, hour, minute).getTime();

describe("the list", () => {
  const twoDrafts: ProjectInfo = {
    name: "Tide Line",
    drafts: [
      { name: "First Draft", file: "First Draft.tir" },
      { name: "Rewrite", file: "Rewrite.tir" },
    ],
    activeDraft: "First Draft.tir",
  };

  it("takes a project's last edit from the newest of its drafts, not from a file it does not name", () => {
    const edited = (listed: Project) =>
      rows({ names: [], projects: [listed], unreadable: [] }, null)[0]?.edited;
    const tide = project("Tide Line", {
      edited: {
        "First Draft.tir": localTime(20, 9),
        "Rewrite.tir": localTime(25, 9),
        "Orphan.tir": localTime(27, 9),
      },
      info: twoDrafts,
    });
    expect(edited(tide)).toBe(localTime(25, 9));
    expect(edited(project("New"))).toBeNull();
  });

  it("puts the project edited last first, those edited at once by name, then folders Tir cannot read, each as listed", () => {
    const library: Library = {
      names: [],
      projects: [
        project("Low Tide", { edited: { "First Draft.tir": localTime(14, 9) } }),
        project("Untimed"),
        project("Salt Line", { edited: { "First Draft.tir": localTime(27, 15) } }),
        project("Bright Water", { edited: { "First Draft.tir": localTime(14, 9) } }),
      ],
      unreadable: [
        { folder: "Zebra", error: "The project file is missing.", version: "Zebra as listed" },
        { folder: "Ashes", error: "The project file is damaged: …", version: "Ashes as listed" },
      ],
    };
    const shown = rows(library, "Low Tide").map((row) => [row.folder, row.open, row.problem]);
    expect(shown).toEqual([
      ["Salt Line", false, null],
      ["Bright Water", false, null],
      ["Low Tide", true, null],
      ["Untimed", false, null],
      ["Ashes", false, "The project file is damaged: …"],
      ["Zebra", false, "The project file is missing."],
    ]);
    for (const row of rows(library, null)) expect(row.version).toBe(`${row.folder} as listed`);
  });

  it("shows the folder, which no two share, of each project whose name another has", () => {
    const named = (folder: string, name: string) =>
      project(folder, { info: newProject(name, FIRST_DRAFT) });
    const cafeWithItsAccentTypedApart = "Cafe\u0301";
    const unreadableNamedByItsFolder = {
      folder: "Low Tide",
      error: "The project file is missing.",
      version: "Low Tide as listed",
    };
    const library: Library = {
      names: [],
      projects: [
        named("Salt Line", "Salt Line"),
        named("Salt Line 2", "Salt Line"),
        named("Cafe", "Café"),
        named("Cafe 2", cafeWithItsAccentTypedApart),
        named("Bright Water", "Bright Water"),
        named("Low Tide 2", "Low Tide"),
      ],
      unreadable: [unreadableNamedByItsFolder],
    };
    const shown = rows(library, null).map((row) => [row.folder, row.showFolder]);
    expect(shown).toEqual([
      ["Bright Water", false],
      ["Cafe", true],
      ["Cafe 2", true],
      ["Low Tide 2", true],
      ["Salt Line", true],
      ["Salt Line 2", true],
      ["Low Tide", false],
    ]);
  });

  it("says when a project was edited, relative to now for two days and then by date", () => {
    const now = localTime(27, 15, 30);
    const aheadOfThisClock = now + 5_000;
    expect(whenEdited(now - 30_000, now)).toBe("Just now");
    expect(whenEdited(aheadOfThisClock, now)).toBe("Just now");
    expect(whenEdited(localTime(27, 15, 29), now)).toBe("1 minute ago");
    expect(whenEdited(localTime(27, 14, 31), now)).toBe("59 minutes ago");
    expect(whenEdited(localTime(27, 14, 30), now)).toBe("1 hour ago");
    expect(whenEdited(localTime(27, 0, 5), now)).toBe("15 hours ago");
    expect(whenEdited(localTime(26, 23, 50), now)).toBe("Yesterday");
    expect(whenEdited(localTime(26, 0, 0), now)).toBe("Yesterday");
    expect(whenEdited(localTime(25, 23, 59), now)).toBe("Nov 25, 2026");
    expect(whenEdited(new Date(2025, 9, 14, 12).getTime(), now)).toBe("Oct 14, 2025");
    const halfPastMidnight = localTime(27, 0, 30);
    expect(whenEdited(localTime(26, 23, 0), halfPastMidnight)).toBe("Yesterday");
  });

  it("imports into the open project by default, or else the first", () => {
    const targets = [project("Tide Line"), project("Salt Line")];
    expect(importTarget(targets, "Salt Line")).toBe("Salt Line");
    expect(importTarget(targets, "Bright Water")).toBe("Tide Line");
    expect(importTarget(targets, null)).toBe("Tide Line");
  });
});

describe("counting pages", () => {
  const spike = writeDraft(devScript("spike"));
  const spikeScenesEachOnItsOwnPage = 120;
  const station = writeDraft({
    titlePage: newTitlePage(),
    elements: [{ type: "sceneHeading", text: "INT. STATION - NIGHT" }],
  });

  it("counts the active draft's pages as the editor lays them out", async () => {
    const counter = new PageCounter(async () => spike);
    expect(await counter.count(project("Station", { edited: { "First Draft.tir": 1 } }))).toBe(
      spikeScenesEachOnItsOwnPage,
    );
    const short = new PageCounter(async () => station);
    expect(await short.count(project("Station"))).toBe(1);
  });

  it("recounts a changed draft even when the displayed edit date is unchanged", async () => {
    const reads: string[] = [];
    let text = spike;
    const counter = new PageCounter(async (from, file) => {
      reads.push(`${from.folder}/${file}`);
      return text;
    });
    const original = project("Station", { edited: { "First Draft.tir": 1 } });
    expect(await counter.count(original)).toBe(spikeScenesEachOnItsOwnPage);
    expect(await counter.count(original)).toBe(spikeScenesEachOnItsOwnPage);
    expect(reads).toEqual(["Station/First Draft.tir"]);
    text = station;
    expect(await counter.count({ ...original, version: "Station after pull" })).toBe(1);
    expect(reads).toHaveLength(2);
  });

  it("counts nothing for a draft it cannot read or that is damaged", async () => {
    const missing = new PageCounter(async () => {
      throw new Error("The draft file “First Draft.tir” is missing.");
    });
    expect(
      await missing.count(project("Station", { edited: { "First Draft.tir": 1 } })),
    ).toBeNull();
    const damaged = new PageCounter(async () => spike.slice(0, 50));
    expect(
      await damaged.count(project("Station", { edited: { "First Draft.tir": 1 } })),
    ).toBeNull();
  });
});
