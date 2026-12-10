import { describe, expect, it } from "vitest";
import type { Clash, Divergence, DraftMove } from "../core/combine.ts";
import { writeProject } from "../core/project-file.ts";
import type { BroughtIn, Change } from "./backup.ts";
import {
  atLaunch,
  type Combined,
  type Described,
  type LaunchSide,
  lastProjectAfterSync,
  type Plan,
  planFor,
} from "./combining.ts";
import { fateUnder, replaces } from "./fate.ts";

const SALT = writeProject({
  name: "Salt Line",
  drafts: [{ name: "First Draft", file: "First Draft.tir" }],
  activeDraft: "First Draft.tir",
});
const FIRST = "Salt Line/drafts/First Draft.tir";

function diverged(divergence: Partial<Divergence>): Extract<Described, { result: "diverged" }> {
  return {
    result: "diverged",
    ours: "o1",
    theirs: "t1",
    host: "nix-desktop",
    divergence: {
      changes: [],
      texts: { "Salt Line/project.json": { base: SALT, ours: SALT, theirs: SALT } },
      files: { "Salt Line": ["First Draft.fountain", "First Draft.tir"] },
      names: ["Salt Line"],
      ...divergence,
    },
  };
}

const DAY = new Date(2026, 10, 29, 12);

describe("the plan for a divergence", () => {
  it("names the commits it was made from, and keeps the clashes to tell", () => {
    const plan = planFor(
      diverged({ changes: [{ path: FIRST, base: "a", ours: "o", theirs: "t" }] }),
      DAY,
    );
    expect(plan).toMatchObject({ ours: "o1", theirs: "t1" });
    expect(plan.refused).toBeUndefined();
    expect(plan.notes.clashes.map((clash) => clash.copyName)).toEqual([
      "First Draft (from nix-desktop, Nov 29)",
    ]);
  });

  it("refuses, writing nothing, when the core will not combine", () => {
    const plan = planFor(
      diverged({ changes: [{ path: ".gitignore", base: "a", ours: "o", theirs: "t" }] }),
      DAY,
    );
    expect(plan.writes).toEqual([]);
    expect(plan.refused).toContain("Both computers changed “.gitignore”");
  });
});

describe("what a plan makes of the draft on screen", () => {
  const plan = (changes: Divergence["changes"], texts?: Divergence["texts"]): Plan =>
    planFor(diverged(texts ? { changes, texts } : { changes }), DAY);

  it("keeps it on screen as this machine's copy when both changed it", () => {
    const fate = fateUnder(
      plan([{ path: FIRST, base: "a", ours: "o", theirs: "t" }]),
      "Salt Line",
      "First Draft.tir",
    );
    expect(fate).toEqual({
      kind: "copied",
      folder: "Salt Line",
      file: "First Draft (from nix-desktop, Nov 29).tir",
    });
    expect(replaces(fate)).toBe(false);
  });

  it("replaces it with GitHub's when only GitHub changed it, and closes it when GitHub deleted it", () => {
    const changed = fateUnder(
      plan([
        { path: FIRST, base: "a", ours: "a", theirs: "t" },
        { path: "dictionary.txt", base: "d", ours: "e", theirs: "d" },
      ]),
      "Salt Line",
      "First Draft.tir",
    );
    expect(changed).toEqual({ kind: "changed" });
    expect(replaces(changed)).toBe(true);
    const deleted = fateUnder(
      plan(
        [
          { path: FIRST, base: "a", ours: "a", theirs: null },
          { path: "Salt Line/project.json", base: "p", ours: "p", theirs: null },
        ],
        { "Salt Line/project.json": { base: SALT, ours: SALT, theirs: null } },
      ),
      "Salt Line",
      "First Draft.tir",
    );
    expect(deleted).toEqual({ kind: "deleted", project: true });
    expect(replaces(deleted)).toBe(true);
  });

  it("loads the edited draft at its verified new location rather than closing it as deleted", () => {
    const renamed = writeProject({
      name: "Salt Line",
      drafts: [{ name: "Rewrite", file: "Rewrite.tir" }],
      activeDraft: "Rewrite.tir",
    });
    const to = "Salt Line/drafts/Rewrite.tir";
    const described = diverged({
      changes: [
        { path: FIRST, base: "a", ours: "a", theirs: null },
        { path: to, base: null, ours: null, theirs: "b" },
        { path: "Salt Line/project.json", base: "p", ours: "p", theirs: "q" },
      ],
      texts: { "Salt Line/project.json": { base: SALT, ours: SALT, theirs: renamed } },
      moves: [{ from: FIRST, to, changed: true }],
    });
    const fate = fateUnder(planFor(described, DAY), "Salt Line", "First Draft.tir");
    expect(fate).toEqual({
      kind: "changed",
      at: { folder: "Salt Line", file: "Rewrite.tir" },
    });
    expect(replaces(fate)).toBe(true);
  });

  it("leaves it when the plan does not touch it", () => {
    const fate = fateUnder(
      plan([{ path: "dictionary.txt", base: "d", ours: "d", theirs: "e" }]),
      "Salt Line",
      "First Draft.tir",
    );
    expect(fate).toEqual({ kind: "same" });
  });

  it("follows it to its project's new folder when both made a project in the same folder", () => {
    const untitled = writeProject({
      name: "Untitled Screenplay",
      drafts: [{ name: "First Draft", file: "First Draft.tir" }],
      activeDraft: "First Draft.tir",
    });
    const folder = "Untitled Screenplay";
    const both = plan(
      [
        { path: `${folder}/project.json`, base: null, ours: "p", theirs: "p" },
        { path: `${folder}/drafts/First Draft.tir`, base: null, ours: "o", theirs: "t" },
      ],
      { [`${folder}/project.json`]: { base: null, ours: untitled, theirs: untitled } },
    );
    expect(fateUnder(both, folder, "First Draft.tir")).toEqual({
      kind: "moved",
      folder: "Untitled Screenplay 2",
      file: "First Draft.tir",
    });
  });

  it("follows only its own project's clashes, and only its own draft's copy", () => {
    const clashes = (kind: Clash["kind"], folder: string, file: string | null): Plan => ({
      ours: "o1",
      theirs: "t1",
      writes: [],
      notes: {
        clashes: [
          {
            kind,
            folder,
            file,
            name: "Other",
            copyFolder: `${folder} 2`,
            copyFile: file && "Other (from nix-desktop, Nov 29).tir",
            copyName: "Other 2",
          },
        ],
        renames: [],
      },
    });
    for (const plan of [
      clashes("project", "Tide Line", null),
      clashes("draft", "Tide Line", "First Draft.tir"),
      clashes("draft", "Salt Line", "Second Draft.tir"),
    ]) {
      expect(fateUnder(plan, "Salt Line", "First Draft.tir")).toEqual({ kind: "same" });
    }
  });

  it("closes it alone when its project file is rewritten rather than removed", () => {
    const plan: Plan = {
      ours: "o1",
      theirs: "t1",
      writes: [
        { path: FIRST, source: null },
        { path: "Salt Line/project.json", source: { text: SALT } },
      ],
      notes: { clashes: [], renames: [] },
    };
    expect(fateUnder(plan, "Salt Line", "First Draft.tir")).toEqual({
      kind: "deleted",
      project: false,
    });
  });
});

describe("bringing changes in at launch", () => {
  const change = (path: string, before: string | null, after: string | null): Change => ({
    path,
    before,
    after,
  });
  const both: Divergence["changes"] = [{ path: FIRST, base: "a", ours: "o", theirs: "t" }];
  const moves: DraftMove[] = [{ from: FIRST, to: "Salt Line/drafts/Rewrite.tir", changed: false }];

  function launching(answers: {
    described: Described[];
    brought?: BroughtIn[];
    combined?: Combined[];
  }) {
    const log: string[] = [];
    const plans: Plan[] = [];
    const next = <T>(answer: T | undefined): T => {
      if (answer === undefined) throw new Error("Asked once more than the test answers.");
      return answer;
    };
    const side: LaunchSide = {
      describe: async () => {
        log.push("describe");
        return next(answers.described.shift());
      },
      bringIn: async () => {
        log.push("bring in");
        return next(answers.brought?.shift());
      },
      combine: async (plan) => {
        log.push("combine");
        plans.push(plan);
        return next(answers.combined?.shift());
      },
    };
    return { log, plans, update: atLaunch(side, DAY) };
  }

  it("brings in what GitHub has when it is simply ahead", async () => {
    const changes = [change(FIRST, "a", "b")];
    const launch = launching({
      described: [{ result: "behind" }],
      brought: [{ result: "updated", changes, moves }],
    });
    expect(await launch.update).toEqual({ changes, moves, notes: null });
    expect(launch.log).toEqual(["describe", "bring in"]);
  });

  it("combines both machines' changes, keeping the plan's notes and moves to tell and follow", async () => {
    const changes = [change(FIRST, "o", "t")];
    const launch = launching({
      described: [diverged({ changes: both, moves })],
      combined: [{ result: "combined", changes }],
    });
    const update = await launch.update;
    expect(launch.plans[0]).toMatchObject({ ours: "o1", theirs: "t1" });
    expect(update).toEqual({ changes, moves, notes: launch.plans[0]?.notes });
    expect(update?.notes?.clashes.map((clash) => clash.copyName)).toEqual([
      "First Draft (from nix-desktop, Nov 29)",
    ]);
    const unmoved = launching({
      described: [diverged({ changes: both })],
      combined: [{ result: "combined", changes }],
    });
    expect((await unmoved.update)?.moves).toEqual([]);
  });

  it("finishes a combination that stopped part way as it was planned", async () => {
    const plan: Plan = {
      ours: "o1",
      theirs: "t1",
      writes: [],
      notes: { clashes: [], renames: [] },
    };
    const launch = launching({
      described: [{ result: "unfinished", plan }],
      combined: [{ result: "combined", changes: [] }],
    });
    expect(await launch.update).toEqual({ changes: [], moves: [], notes: plan.notes });
    expect(launch.plans).toEqual([plan]);
  });

  it("follows no move that an unfinished combination from before moves were proven guessed", async () => {
    const plan: Plan = {
      ours: "o1",
      theirs: "t1",
      writes: [
        { path: FIRST, source: null },
        { path: "Salt Line/project.json", source: null },
      ],
      notes: {
        clashes: [],
        renames: [],
        moves: [{ from: FIRST, to: "Tide Line/drafts/First Draft.tir" }],
      },
    };
    expect(fateUnder(plan, "Salt Line", "First Draft.tir")).toEqual({
      kind: "deleted",
      project: true,
    });
    const launch = launching({
      described: [{ result: "unfinished", plan }],
      combined: [
        {
          result: "combined",
          changes: [
            change(FIRST, "a", null),
            change("Salt Line/project.json", "p", null),
            change("Tide Line/drafts/First Draft.tir", null, "a"),
          ],
        },
      ],
    });
    expect(lastProjectAfterSync("Salt Line", await launch.update)).toBe("Salt Line");
  });

  it("describes again when bringing in finds commits of this machine's own, or the library moved on", async () => {
    const launch = launching({
      described: [{ result: "behind" }, diverged({ changes: both }), diverged({ changes: both })],
      brought: [{ result: "diverged" }],
      combined: [{ result: "stale" }, { result: "combined", changes: [] }],
    });
    expect(await launch.update).not.toBeNull();
    expect(launch.log).toEqual([
      "describe",
      "bring in",
      "describe",
      "combine",
      "describe",
      "combine",
    ]);
  });

  it("brings nothing in once the library has moved on three times", async () => {
    const launch = launching({
      described: [{ result: "behind" }, diverged({ changes: both }), diverged({ changes: both })],
      brought: [{ result: "diverged" }],
      combined: [{ result: "stale" }, { result: "stale" }],
    });
    expect(await launch.update).toBeNull();
    expect(launch.log.filter((step) => step === "describe")).toHaveLength(3);
  });

  it("brings nothing in when up to date, or when Tir would not or could not", async () => {
    const reason = "GitHub could not be reached.";
    for (const described of [
      { result: "upToDate" },
      { result: "refused", reason },
      { result: "failed", reason },
    ] satisfies Described[]) {
      const launch = launching({ described: [described] });
      expect(await launch.update).toBeNull();
      expect(launch.log).toEqual(["describe"]);
    }
    for (const brought of [
      { result: "upToDate" },
      { result: "held" },
      { result: "refused", reason },
      { result: "failed", reason },
    ] satisfies BroughtIn[]) {
      const launch = launching({ described: [{ result: "behind" }], brought: [brought] });
      expect(await launch.update).toBeNull();
      expect(launch.log).toEqual(["describe", "bring in"]);
    }
    for (const combined of [
      { result: "refused", reason },
      { result: "failed", reason },
    ] satisfies Combined[]) {
      const launch = launching({
        described: [diverged({ changes: both })],
        combined: [combined],
      });
      expect(await launch.update).toBeNull();
      expect(launch.log).toEqual(["describe", "combine"]);
    }
  });
});

describe("the project to open after launch's changes", () => {
  const gone: Change = { path: "Salt Line/project.json", before: "p", after: null };
  const moved = (to: string): DraftMove => ({
    from: FIRST,
    to: `${to}/drafts/First Draft.tir`,
    changed: false,
  });
  const clash = (kind: Clash["kind"], folder: string, copyFolder: string): Clash => ({
    kind,
    folder,
    file: kind === "draft" ? "First Draft.tir" : null,
    name: "Salt Line",
    copyFolder,
    copyFile: kind === "draft" ? "First Draft (from nix-desktop, Nov 29).tir" : null,
    copyName: "Salt Line 2",
  });
  const notes = (...clashes: Clash[]) => ({ clashes, renames: [] });

  it("is the last one when nothing came in, or its project file is still there", () => {
    expect(lastProjectAfterSync("Salt Line", null)).toBe("Salt Line");
    expect(
      lastProjectAfterSync(null, { changes: [gone], moves: [moved("Tide Line")], notes: null }),
    ).toBeNull();
    expect(
      lastProjectAfterSync("Salt Line", {
        changes: [{ ...gone, after: "q" }],
        moves: [moved("Tide Line")],
        notes: null,
      }),
    ).toBe("Salt Line");
  });

  it("is this machine's copy when both machines made a project in its folder", () => {
    expect(
      lastProjectAfterSync("Salt Line", {
        changes: [],
        moves: [],
        notes: notes(
          clash("project", "Tide Line", "Tide Line 2"),
          clash("project", "Salt Line", "Salt Line 2"),
        ),
      }),
    ).toBe("Salt Line 2");
    expect(
      lastProjectAfterSync("Salt Line", {
        changes: [gone],
        moves: [moved("Tide Line")],
        notes: notes(clash("draft", "Salt Line", "Salt Line")),
      }),
    ).toBe("Tide Line");
  });

  it("follows its drafts when the project went from its folder to one other", () => {
    expect(
      lastProjectAfterSync("Salt Line", {
        changes: [gone],
        moves: [moved("Tide Line"), { ...moved("Tide Line"), from: "Salt Line/drafts/Polish.tir" }],
        notes: null,
      }),
    ).toBe("Tide Line");
  });

  it("stays when the project went but its drafts went nowhere, or to two folders", () => {
    const opened = (moves: DraftMove[]) =>
      lastProjectAfterSync("Salt Line", { changes: [gone], moves, notes: null });
    expect(opened([])).toBe("Salt Line");
    expect(opened([moved("Tide Line"), moved("Salt Line 2")])).toBe("Salt Line");
    expect(opened([{ ...moved("Tide Line"), from: "Tide Line/drafts/First Draft.tir" }])).toBe(
      "Salt Line",
    );
    expect(opened([{ ...moved("Tide Line"), to: "Tide Line/drafts/First Draft.fountain" }])).toBe(
      "Salt Line",
    );
  });
});
