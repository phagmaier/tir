import { describe, expect, it } from "vitest";
import type { Divergence } from "../core/combine.ts";
import { writeProject } from "../core/project-file.ts";
import { type Described, fateUnder, type Plan, planFor, replaces } from "./combining.ts";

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
});
