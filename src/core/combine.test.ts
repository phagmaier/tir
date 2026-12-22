import { describe, expect, it } from "vitest";
import { type Clash, combine, type Divergence } from "./combine.ts";
import { combineProject } from "./combine-project.ts";
import type { DraftInfo, ProjectInfo } from "./model.ts";
import {
  manifestPath,
  readProject,
  withCover,
  withProjectIdentities,
  writeProject,
} from "./project-file.ts";

const DAY = new Date(2026, 10, 29, 12);
const HOST = "nix-laptop";

type PathSides = Divergence["changes"][number];
type Texts = Divergence["texts"][string];

function project(name: string, drafts: [string, string][], active?: string): ProjectInfo {
  return {
    name,
    drafts: drafts.map(([draft, file]) => ({ name: draft, file })),
    activeDraft: active ?? (drafts[0] as [string, string])[1],
  };
}

const text = (info: ProjectInfo | null) => (info ? writeProject(info) : null);
const sides = (path: string, base: string | null, ours: string | null, theirs: string | null) =>
  ({ path, base, ours, theirs }) satisfies PathSides;

const SALT = project("Salt Line", [["First Draft", "First Draft.tir"]]);

function divergence(
  changes: PathSides[],
  projects: { base: ProjectInfo | null; ours: ProjectInfo | null; theirs: ProjectInfo | null } = {
    base: SALT,
    ours: SALT,
    theirs: SALT,
  },
  extra: Record<string, Texts> = {},
  files: readonly string[] = ["First Draft.fountain", "First Draft.tir"],
): Divergence {
  return {
    changes,
    texts: {
      "Salt Line/project.json": {
        base: text(projects.base),
        ours: text(projects.ours),
        theirs: text(projects.theirs),
      },
      ...extra,
    },
    files: { "Salt Line": files },
    names: ["Salt Line", "dictionary.txt"],
  };
}

function planOf(d: Divergence) {
  const combined = combine(d, HOST, DAY);
  if (!combined.ok) throw new Error(combined.reason);
  return combined.plan;
}

function writes(d: Divergence): string[] {
  return planOf(d)
    .writes.map(({ path, source }) => {
      if (source === null) return `${path} ← deleted`;
      if ("text" in source) return `${path} ← text`;
      return `${path} ← ${source.side}:${source.path}`;
    })
    .sort();
}

function combinedProject(d: Divergence): ProjectInfo | null {
  const write = planOf(d).writes.find(({ path }) => path === "Salt Line/project.json");
  if (!write) return null;
  if (write.source === null || !("text" in write.source)) throw new Error("no text");
  const read = readProject(write.source.text);
  if (!read.ok) throw new Error(read.error);
  return read.project;
}

const MANIFEST_PATH = "Salt Line/project.json";
const FIRST = "Salt Line/drafts/First Draft.tir";
const FIRST_COPY = "Salt Line/drafts/First Draft.fountain";

describe("the dictionary of both machines", () => {
  const combinedWords = (ours: string, theirs: string) =>
    planOf(
      divergence([sides("dictionary.txt", "a", "o", "t")], undefined, {
        "dictionary.txt": { base: "", ours, theirs },
      }),
    ).writes.find(({ path }) => path === "dictionary.txt")?.source;

  it("keeps this machine's words as they are, then adds GitHub's it lacks in GitHub's order, a line each as Tir writes them", () => {
    expect(combinedWords("Tomás\nKestrel\n", "Kestrel\nAoife\nTomás\nBrann\n")).toEqual({
      text: "Tomás\nKestrel\nAoife\nBrann\n",
    });
    expect(combinedWords("Tomás", "  Aoife  \n\n")).toEqual({ text: "Tomás\nAoife\n" });
    expect(combinedWords("", "Aoife\n")).toEqual({ text: "Aoife\n" });
    expect(combinedWords("", "")).toEqual({ text: "" });
  });
});

describe("combining a project file", () => {
  const none = { ours: new Set<string>(), theirs: new Set<string>() };
  const three = project("Salt Line", [
    ["First Draft", "First Draft.tir"],
    ["Rewrite", "Rewrite.tir"],
    ["Polish", "Polish.tir"],
  ]);

  it("lists every draft either side lists, less one removed on a side and unchanged on the other", () => {
    const ours = project("Salt Line", [
      ["First Draft", "First Draft.tir"],
      ["Rewrite", "Rewrite.tir"],
      ["Mine", "Mine.tir"],
    ]);
    const theirs = project("Salt Line", [
      ["First Draft", "First Draft.tir"],
      ["Polish", "Polish.tir"],
      ["Theirs", "Theirs.tir"],
    ]);
    expect(combineProject({ base: three, ours, theirs }, none, []).project?.drafts).toEqual([
      { name: "First Draft", file: "First Draft.tir" },
      { name: "Mine", file: "Mine.tir" },
      { name: "Theirs", file: "Theirs.tir" },
    ]);
  });

  it("keeps a draft one side removed and the other edited", () => {
    const ours = project("Salt Line", [
      ["First Draft", "First Draft.tir"],
      ["Rewrite", "Rewrite.tir"],
    ]);
    const theirs = project("Salt Line", [
      ["First Draft", "First Draft.tir"],
      ["Polish", "Polish.tir"],
    ]);
    const edits = { ours: new Set(["Rewrite.tir"]), theirs: new Set(["Polish.tir"]) };
    expect(
      combineProject({ base: three, ours, theirs }, edits, []).project?.drafts.map((d) => d.file),
    ).toEqual(["First Draft.tir", "Rewrite.tir", "Polish.tir"]);
  });

  it("adds each clash's copy after the draft it copies", () => {
    const copies = [{ of: "First Draft.tir", file: "Copy.tir", name: "First Draft (copy)" }];
    expect(
      combineProject({ base: three, ours: three, theirs: three }, none, copies).project?.drafts,
    ).toEqual([
      { name: "First Draft", file: "First Draft.tir" },
      { name: "First Draft (copy)", file: "Copy.tir" },
      { name: "Rewrite", file: "Rewrite.tir" },
      { name: "Polish", file: "Polish.tir" },
    ]);
  });

  it("takes a draft's or the project's new name from the side that renamed it", () => {
    const renamed = project("Salt Line Redux", [["Draft One", "First Draft.tir"]]);
    for (const [ours, theirs] of [
      [SALT, renamed],
      [renamed, SALT],
    ] as const) {
      const combined = combineProject({ base: SALT, ours, theirs }, none, []);
      expect(combined.project).toMatchObject({
        name: "Salt Line Redux",
        drafts: [{ name: "Draft One", file: "First Draft.tir" }],
      });
      expect(combined.renames).toEqual([]);
    }
  });

  it("takes this machine's name when both renamed differently, and says which was lost", () => {
    const ours = project("Low Tide", [["Ours", "First Draft.tir"]]);
    const theirs = project("High Tide", [["Theirs", "First Draft.tir"]]);
    const combined = combineProject({ base: SALT, ours, theirs }, none, []);
    expect(combined.project).toMatchObject({
      name: "Low Tide",
      drafts: [{ name: "Ours", file: "First Draft.tir" }],
    });
    expect(combined.renames).toEqual([
      { kind: "draft", kept: "Ours", lost: "Theirs" },
      { kind: "project", kept: "Low Tide", lost: "High Tide" },
    ]);
  });

  const active = (ours: string, theirs: string, copies: { of: string; file: string }[] = []) =>
    combineProject(
      {
        base: three,
        ours: { ...three, activeDraft: ours },
        theirs: { ...three, activeDraft: theirs },
      },
      none,
      copies.map((copy) => ({ ...copy, name: "copy" })),
    ).project?.activeDraft;

  it("takes the active draft from the side that changed it, or this machine's when both did", () => {
    expect(active("First Draft.tir", "Polish.tir")).toBe("Polish.tir");
    expect(active("Rewrite.tir", "First Draft.tir")).toBe("Rewrite.tir");
    expect(active("Rewrite.tir", "Polish.tir")).toBe("Rewrite.tir");
  });

  it("keeps this machine's active draft on screen as its copy when it clashed", () => {
    expect(active("Rewrite.tir", "Polish.tir", [{ of: "Rewrite.tir", file: "Copy.tir" }])).toBe(
      "Copy.tir",
    );
    expect(
      active("First Draft.tir", "First Draft.tir", [{ of: "First Draft.tir", file: "C.tir" }]),
    ).toBe("C.tir");
  });

  it("keeps GitHub's active draft when GitHub's choice clashed, as GitHub's version keeps its file", () => {
    expect(active("First Draft.tir", "Polish.tir", [{ of: "Polish.tir", file: "Copy.tir" }])).toBe(
      "Polish.tir",
    );
  });

  it("falls back to an active draft that is still there", () => {
    const ours = project("Salt Line", [["Rewrite", "Rewrite.tir"]]);
    const theirs = { ...three, activeDraft: "Polish.tir" };
    const combined = combineProject(
      { base: three, ours: { ...ours, activeDraft: "Rewrite.tir" }, theirs },
      none,
      [],
    );
    expect(combined.project?.activeDraft).toBe("Rewrite.tir");
    const gone = combineProject(
      {
        base: three,
        ours: project("Salt Line", [["Polish", "Polish.tir"]]),
        theirs: { ...three, activeDraft: "Rewrite.tir" },
      },
      none,
      [],
    );
    expect(gone.project?.drafts.map((d) => d.file)).toEqual(["Polish.tir"]);
    expect(gone.project?.activeDraft).toBe("Polish.tir");
    const switched = combineProject(
      {
        base: three,
        ours: { ...three, activeDraft: "Rewrite.tir" },
        theirs: project(
          "Salt Line",
          [
            ["First Draft", "First Draft.tir"],
            ["Polish", "Polish.tir"],
          ],
          "Polish.tir",
        ),
      },
      none,
      [],
    );
    expect(switched.project?.activeDraft).toBe("Polish.tir");
  });

  it("is no project once no draft is left, as when one side deleted it and the other edited nothing", () => {
    expect(combineProject({ base: SALT, ours: SALT, theirs: null }, none, []).project).toBeNull();
    const kept = combineProject(
      { base: SALT, ours: SALT, theirs: null },
      { ...none, ours: new Set(["First Draft.tir"]) },
      [],
    );
    expect(kept.project).toEqual(SALT);
  });

  const identifiedAs = (project: string, draft: string): ProjectInfo => ({
    ...SALT,
    id: project,
    drafts: [{ name: "First Draft", file: "First Draft.tir", id: draft }],
  });

  it("takes a draft's identity from the side that changed it", () => {
    const idOf = (ours: string, theirs: string) =>
      combineProject(
        {
          base: identifiedAs("salt", "first"),
          ours: identifiedAs("salt", ours),
          theirs: identifiedAs("salt", theirs),
        },
        none,
        [],
      ).project?.drafts[0]?.id;
    expect(idOf("first", "new")).toBe("new");
    expect(idOf("new", "first")).toBe("new");
  });

  it("keeps this machine's project identity", () => {
    const combined = combineProject(
      {
        base: identifiedAs("salt", "first"),
        ours: identifiedAs("ours", "first"),
        theirs: identifiedAs("theirs", "first"),
      },
      none,
      [],
    );
    expect(combined.project?.id).toBe("ours");
  });

  it("takes the identity of a project either machine deleted and made again in its folder", () => {
    const old = identifiedAs("salt", "first");
    const remade = identifiedAs("remade", "opening");
    for (const [ours, theirs] of [
      [old, remade],
      [remade, old],
    ] as const) {
      expect(combineProject({ base: old, ours, theirs }, none, []).project).toEqual(remade);
    }
  });

  const movable = (file: string, ...others: DraftInfo[]): ProjectInfo => ({
    name: "Salt Line",
    id: "salt",
    drafts: [{ name: "First Draft", file, id: "first" }, ...others],
    activeDraft: file,
  });
  const editedHere = { ...none, ours: new Set(["First Draft.tir"]) };

  it("keeps a draft's identity with GitHub's file when GitHub moved a draft this machine edited", () => {
    const combined = combineProject(
      {
        base: movable("First Draft.tir"),
        ours: movable("First Draft.tir"),
        theirs: movable("Moved.tir"),
      },
      editedHere,
      [],
    );
    expect(combined.project?.drafts).toEqual([
      { name: "First Draft", file: "First Draft.tir", id: "combined-file:First Draft.tir" },
      { name: "First Draft", file: "Moved.tir", id: "first" },
    ]);
  });

  it("gives the draft left behind by a move an identity no other draft holds", () => {
    const other = { name: "Other", file: "Other.tir", id: "combined-file:First Draft.tir" };
    const combined = combineProject(
      {
        base: movable("First Draft.tir", other),
        ours: movable("First Draft.tir", other),
        theirs: movable("Moved.tir", other),
      },
      editedHere,
      [],
    );
    expect(combined.project?.drafts.map((draft) => draft.id)).toEqual([
      "combined-file:First Draft.tir:copy",
      "combined-file:First Draft.tir",
      "first",
    ]);
  });
});

describe("combining a chosen cover", () => {
  const MANIFEST = "Salt Line/project.json";
  const REWRITE = "Salt Line/drafts/Rewrite.tir";
  const covered = (info: ProjectInfo, cover: string) => withCover(info, "Salt Line", cover);
  const withRewrite = project("Salt Line", [
    ["First Draft", "First Draft.tir"],
    ["Rewrite", "Rewrite.tir"],
  ]);

  it("keeps a cover chosen here with a draft added there and one edited there", () => {
    const d = divergence(
      [
        sides(MANIFEST, "p", "o", "t"),
        sides(FIRST, "a", "a", "b"),
        sides(REWRITE, null, null, "r"),
      ],
      { base: SALT, ours: covered(SALT, "cinema"), theirs: withRewrite },
    );
    expect(combinedProject(d)).toEqual(covered(withRewrite, "cinema"));
    expect(planOf(d)).toMatchObject({ clashes: [], renames: [] });
    expect(writes(d)).toEqual([
      `${FIRST} ← theirs:${FIRST}`,
      `${REWRITE} ← theirs:${REWRITE}`,
      `${MANIFEST} ← text`,
    ]);
  });

  it("keeps a cover chosen there with a rename here, in version 3", () => {
    const renamed = { ...SALT, name: "Salt Line Redux" };
    const d = divergence([sides(MANIFEST, "p", "o", "t")], {
      base: SALT,
      ours: renamed,
      theirs: covered(SALT, "cinema"),
    });
    expect(combinedProject(d)).toEqual(covered(renamed, "cinema"));
    const [write] = planOf(d).writes;
    expect(write?.source && "text" in write.source && write.source.text).toContain('"version": 3,');
    expect(planOf(d)).toMatchObject({ clashes: [], renames: [] });
  });

  it("keeps this machine's when both chose differently, writing and saying nothing", () => {
    for (const base of [SALT, covered(SALT, "road")]) {
      const d = divergence([sides(MANIFEST, "p", "o", "t")], {
        base,
        ours: covered(SALT, "cinema"),
        theirs: covered(SALT, "desert"),
      });
      expect(planOf(d)).toEqual({ writes: [], clashes: [], renames: [] });
    }
  });

  it("takes a cover changed there alone, and keeps one Tir doesn't bundle", () => {
    const base = covered(SALT, "road");
    const d = divergence([sides(MANIFEST, "p", "o", "t")], {
      base,
      ours: { ...base, name: "Salt Line Redux" },
      theirs: covered(SALT, "harbour"),
    });
    expect(combinedProject(d)?.cover).toBe("harbour");
  });

  it("keeps the cover of a project the other machine deleted and made again in its folder", () => {
    const old = withProjectIdentities(SALT, "Salt Line");
    const drafts = [{ name: "First Draft", file: "First Draft.tir", id: "opening" }];
    const remade = { ...old, id: "remade", drafts, cover: "desert" };
    for (const ours of [old, covered(old, "cinema")]) {
      const d = divergence([sides(MANIFEST, "p", "o", "t"), sides(FIRST, "a", "a", "b")], {
        base: old,
        ours,
        theirs: remade,
      });
      expect(combinedProject(d)).toEqual(remade);
    }
  });

  it("deletes a project the other deleted when this machine changed only its cover", () => {
    const d = divergence(
      [
        sides(FIRST, "a", "a", null),
        sides(FIRST_COPY, "c", "c", null),
        sides(MANIFEST, "p", "o", null),
      ],
      { base: SALT, ours: covered(SALT, "cinema"), theirs: null },
    );
    expect(writes(d)).toEqual([
      `${FIRST_COPY} ← deleted`,
      `${FIRST} ← deleted`,
      `${MANIFEST} ← deleted`,
    ]);
    expect(planOf(d)).toMatchObject({ clashes: [], renames: [] });
  });

  it("brings back no project this machine deleted when the other changed only its cover", () => {
    const d = divergence(
      [
        sides(FIRST, "a", null, "a"),
        sides(FIRST_COPY, "c", null, "c"),
        sides(MANIFEST, "p", null, "t"),
      ],
      { base: SALT, ours: null, theirs: covered(SALT, "cinema") },
    );
    expect(planOf(d)).toEqual({ writes: [], clashes: [], renames: [] });
  });

  it("keeps the cover of a project the other deleted when a draft in it was edited", () => {
    const d = divergence(
      [
        sides(FIRST, "a", null, "t"),
        sides(FIRST_COPY, "c", null, "u"),
        sides(MANIFEST, "p", null, "q"),
      ],
      { base: SALT, ours: null, theirs: covered(SALT, "cinema") },
    );
    expect(combinedProject(d)).toEqual(covered(SALT, "cinema"));
  });
});

describe("combining a chosen cover with a rename that moved the folder", () => {
  const RENAMED = "Salt Line Redux";
  const NEW_MANIFEST = `${RENAMED}/project.json`;
  const NEW_FIRST = `${RENAMED}/drafts/First Draft.tir`;
  const covered = (info: ProjectInfo, cover: string) => withCover(info, "Salt Line", cover);
  const identified = withProjectIdentities(SALT, "Salt Line");
  const renamed = { ...identified, name: RENAMED };
  const bases = [
    ["format 1", SALT],
    ["format 2", identified],
  ] as const;

  function moved(
    old: { base: ProjectInfo; ours: ProjectInfo | null; theirs: ProjectInfo | null },
    fresh: { ours: ProjectInfo | null; theirs: ProjectInfo | null },
  ): Divergence {
    const blob = (info: ProjectInfo | null, id: string) => (info ? id : null);
    return {
      changes: [
        sides(FIRST, "a", blob(old.ours, "a"), blob(old.theirs, "a")),
        sides(MANIFEST_PATH, text(old.base), text(old.ours), text(old.theirs)),
        sides(NEW_FIRST, null, blob(fresh.ours, "a"), blob(fresh.theirs, "a")),
        sides(NEW_MANIFEST, null, text(fresh.ours), text(fresh.theirs)),
      ],
      texts: {
        [MANIFEST_PATH]: { base: text(old.base), ours: text(old.ours), theirs: text(old.theirs) },
        [NEW_MANIFEST]: { base: null, ours: text(fresh.ours), theirs: text(fresh.theirs) },
      },
      files: { "Salt Line": ["First Draft.tir"], [RENAMED]: ["First Draft.tir"] },
      names: ["Salt Line", RENAMED],
    };
  }

  function plannedAt(d: Divergence, path: string): ProjectInfo | null | undefined {
    const write = planOf(d).writes.find((each) => each.path === path);
    if (!write) return undefined;
    if (write.source === null) return null;
    if (!("text" in write.source)) throw new Error("no text");
    const read = readProject(write.source.text);
    if (!read.ok) throw new Error(read.error);
    return read.project;
  }

  it.each(bases)("gives the project renamed here the cover chosen there, from %s", (_, base) => {
    const d = moved(
      { base, ours: null, theirs: covered(base, "cinema") },
      { ours: renamed, theirs: null },
    );
    expect(plannedAt(d, NEW_MANIFEST)).toEqual({ ...renamed, cover: "cinema" });
    expect(writes(d)).toEqual([`${NEW_MANIFEST} ← text`]);
    expect(planOf(d)).toMatchObject({ clashes: [], renames: [] });
  });

  it.each(bases)("gives the project renamed there the cover chosen here, from %s", (_, base) => {
    const d = moved(
      { base, ours: covered(base, "cinema"), theirs: null },
      { ours: null, theirs: renamed },
    );
    expect(plannedAt(d, NEW_MANIFEST)).toEqual({ ...renamed, cover: "cinema" });
    expect(plannedAt(d, MANIFEST_PATH)).toBeNull();
    expect(planOf(d)).toMatchObject({ clashes: [], renames: [] });
  });

  it("keeps this machine's cover when both chose one and either renamed the project", () => {
    const base = covered(SALT, "road");
    const renamedHere = moved(
      { base, ours: null, theirs: covered(SALT, "desert") },
      { ours: { ...renamed, cover: "cinema" }, theirs: null },
    );
    expect(planOf(renamedHere)).toEqual({ writes: [], clashes: [], renames: [] });
    const renamedThere = moved(
      { base, ours: covered(SALT, "cinema"), theirs: null },
      { ours: null, theirs: { ...renamed, cover: "desert" } },
    );
    expect(plannedAt(renamedThere, NEW_MANIFEST)?.cover).toBe("cinema");
  });

  it("makes no second project when both renamed it alike and one or both chose a cover", () => {
    const old = { base: identified, ours: null, theirs: null };
    const chosenThere = moved(old, { ours: renamed, theirs: { ...renamed, cover: "cinema" } });
    expect(plannedAt(chosenThere, NEW_MANIFEST)).toEqual({ ...renamed, cover: "cinema" });
    expect(writes(chosenThere)).toEqual([`${NEW_MANIFEST} ← text`]);
    expect(planOf(chosenThere).clashes).toEqual([]);
    for (const theirs of [renamed, { ...renamed, cover: "desert" }]) {
      const chosenHere = moved(old, { ours: { ...renamed, cover: "cinema" }, theirs });
      expect(planOf(chosenHere)).toEqual({ writes: [], clashes: [], renames: [] });
    }
  });

  it("keeps the cover chosen for a copy of the folder, which holds the same identity", () => {
    const copy = { ...identified, name: RENAMED };
    const copiedThere = moved(
      { base: identified, ours: covered(SALT, "cinema"), theirs: identified },
      { ours: null, theirs: { ...copy, cover: "desert" } },
    );
    expect(plannedAt(copiedThere, NEW_MANIFEST)?.cover).toBe("desert");
    expect(plannedAt(copiedThere, MANIFEST_PATH)).toBeUndefined();
    const uncovered = moved(
      { base: identified, ours: covered(SALT, "cinema"), theirs: identified },
      { ours: null, theirs: copy },
    );
    expect(plannedAt(uncovered, NEW_MANIFEST)).toEqual(copy);
  });

  it("gives a project renamed here no cover chosen for its copy once the other deleted it", () => {
    const THIRD = "Salt Line Copy";
    const path = manifestPath(THIRD);
    const copy = { ...identified, name: THIRD };
    const renamedHere = moved(
      { base: identified, ours: null, theirs: null },
      { ours: renamed, theirs: null },
    );
    const copied = {
      base: text(copy),
      ours: text(copy),
      theirs: text({ ...copy, cover: "desert" }),
    };
    const d: Divergence = {
      ...renamedHere,
      changes: [...renamedHere.changes, { path, ...copied }],
      texts: { ...renamedHere.texts, [path]: copied },
      files: { ...renamedHere.files, [THIRD]: ["First Draft.tir"] },
      names: [...renamedHere.names, THIRD],
    };
    expect(plannedAt(d, NEW_MANIFEST)).toBeUndefined();
    expect(plannedAt(d, path)?.cover).toBe("desert");
  });

  describe("into a folder that holds a project on the other machine too", () => {
    const COPY = `${RENAMED} 2/project.json`;
    const drafts = [{ name: "First Draft", file: "First Draft.tir", id: "opening" }];
    const another = { ...renamed, id: "another", drafts };
    const clashing = (
      old: { base: ProjectInfo; ours: ProjectInfo | null; theirs: ProjectInfo | null },
      fresh: { ours: ProjectInfo; theirs: ProjectInfo },
    ): Divergence => {
      const d = moved(old, fresh);
      const changes = d.changes.map((change) =>
        change.path === NEW_FIRST ? sides(NEW_FIRST, null, "o", "t") : change,
      );
      return { ...d, changes };
    };
    const coversOf = (d: Divergence, theirs: ProjectInfo) => ({
      ours: plannedAt(d, COPY)?.cover,
      theirs: writes(d).includes(`${NEW_MANIFEST} ← theirs:${NEW_MANIFEST}`)
        ? theirs.cover
        : plannedAt(d, NEW_MANIFEST)?.cover,
    });

    it.each(bases)("gives the project renamed here the cover chosen there, from %s", (_, base) => {
      const d = clashing(
        { base, ours: null, theirs: covered(base, "cinema") },
        { ours: renamed, theirs: another },
      );
      expect(plannedAt(d, COPY)).toEqual({ ...renamed, name: `${RENAMED} 2`, cover: "cinema" });
      expect(writes(d)).toContain(`${NEW_MANIFEST} ← theirs:${NEW_MANIFEST}`);
    });

    it.each(bases)("gives the project renamed there the cover chosen here, from %s", (_, base) => {
      const d = clashing(
        { base, ours: covered(base, "cinema"), theirs: null },
        { ours: another, theirs: renamed },
      );
      expect(plannedAt(d, NEW_MANIFEST)).toEqual({ ...renamed, cover: "cinema" });
      expect(plannedAt(d, COPY)).toEqual({ ...another, name: `${RENAMED} 2` });
    });

    it("gives both copies of a project renamed alike the one cover chosen, or each its own", () => {
      const old = { base: identified, ours: null, theirs: null };
      const choices = [
        ["cinema", undefined, { ours: "cinema", theirs: "cinema" }],
        [undefined, "desert", { ours: "desert", theirs: "desert" }],
        ["cinema", "desert", { ours: "cinema", theirs: "desert" }],
      ] as const;
      for (const [here, there, kept] of choices) {
        const ours = here ? { ...renamed, cover: here } : renamed;
        const theirs = there ? { ...renamed, cover: there } : renamed;
        expect(coversOf(clashing(old, { ours, theirs }), theirs)).toEqual(kept);
      }
    });
  });

  it("gives another project made in the folder it left neither its cover nor a choice made for it", () => {
    const another = { ...identified, id: "another", name: "Salt Line" };
    const d = moved(
      { base: identified, ours: another, theirs: covered(SALT, "cinema") },
      { ours: renamed, theirs: null },
    );
    expect(plannedAt(d, MANIFEST_PATH)).toBeUndefined();
    expect(plannedAt(d, NEW_MANIFEST)?.cover).toBe("cinema");
  });
});

describe("combining the library, file by file", () => {
  it("takes a path changed on one side only from that side", () => {
    expect(
      writes(divergence([sides(FIRST, "a", "a", "t"), sides(FIRST_COPY, "c", "c", "u")])),
    ).toEqual([`${FIRST_COPY} ← theirs:${FIRST_COPY}`, `${FIRST} ← theirs:${FIRST}`]);
    expect(
      writes(divergence([sides(FIRST, "a", "o", "a"), sides(FIRST_COPY, "c", "p", "c")])),
    ).toEqual([]);
  });

  it("takes a path changed on both sides to the same bytes, with no clash", () => {
    const plan = planOf(divergence([sides(FIRST, "a", "b", "b")]));
    expect(plan.writes).toEqual([]);
    expect(plan.clashes).toEqual([]);
  });

  it("keeps both versions of a draft both changed: GitHub's under its name, this machine's as a copy", () => {
    const d = divergence([sides(FIRST, "a", "o", "t"), sides(FIRST_COPY, "c", "p", "u")]);
    const copy = "Salt Line/drafts/First Draft (from nix-laptop, Nov 29)";
    expect(writes(d)).toEqual([
      `${copy}.fountain ← ours:${FIRST_COPY}`,
      `${copy}.tir ← ours:${FIRST}`,
      `${FIRST_COPY} ← theirs:${FIRST_COPY}`,
      `${FIRST} ← theirs:${FIRST}`,
      "Salt Line/project.json ← text",
    ]);
    expect(combinedProject(d)?.drafts).toEqual([
      { name: "First Draft", file: "First Draft.tir" },
      {
        name: "First Draft (from nix-laptop, Nov 29)",
        file: "First Draft (from nix-laptop, Nov 29).tir",
      },
    ]);
    expect(combinedProject(d)?.activeDraft).toBe("First Draft (from nix-laptop, Nov 29).tir");
    expect(planOf(d).clashes).toEqual([
      {
        kind: "draft",
        folder: "Salt Line",
        file: "First Draft.tir",
        name: "First Draft",
        copyFolder: "Salt Line",
        copyFile: "First Draft (from nix-laptop, Nov 29).tir",
        copyName: "First Draft (from nix-laptop, Nov 29)",
      },
    ] satisfies Clash[]);
  });

  it("keeps the remote draft identity and gives its local conflict copy a separate identity", () => {
    const draft = { name: "First Draft", file: "First Draft.tir", id: "original-draft" };
    const project = {
      name: "Salt Line",
      id: "original-project",
      drafts: [draft],
      activeDraft: draft.file,
    };
    const combined = combinedProject(
      divergence([sides(FIRST, "a", "o", "t")], {
        base: project,
        ours: project,
        theirs: project,
      }),
    );
    expect(combined?.id).toBe("original-project");
    expect(combined?.drafts[0]).toEqual(draft);
    expect(combined?.drafts[1]).toMatchObject({
      id: expect.any(String),
      file: "First Draft (from nix-laptop, Nov 29).tir",
    });
    expect(combined?.drafts[1]?.id).not.toBe(draft.id);
  });

  it("keeps each identity on one draft when a new copy repeats an earlier copy's identity", () => {
    const earlier = "combined-draft:Salt Line/drafts/First Draft (from nix-laptop, Nov 29).tir:o";
    const first = { name: "First Draft", file: "First Draft.tir", id: "first" };
    const base: ProjectInfo = { ...SALT, id: "salt", drafts: [first] };
    const ours: ProjectInfo = {
      ...base,
      drafts: [first, { name: "Mine", file: "Mine.tir", id: earlier }],
    };
    const d = divergence(
      [
        sides(FIRST, "a", "o", "t"),
        sides("Salt Line/drafts/Mine.tir", null, "m", null),
        sides("Salt Line/project.json", "p", "q", "p"),
      ],
      { base, ours, theirs: base },
      {},
      ["First Draft.tir", "Mine.tir"],
    );
    expect(combinedProject(d)?.drafts.map((draft) => draft.id)).toEqual([
      "first",
      earlier,
      "combined-file:Mine.tir",
    ]);
  });

  it("copies this machine's Fountain copy beside its copy of the draft, where it has one", () => {
    expect(planOf(divergence([sides(FIRST, "a", "o", "t")])).writes).toContainEqual({
      path: "Salt Line/drafts/First Draft (from nix-laptop, Nov 29).fountain",
      source: { side: "ours", path: FIRST_COPY, optional: true },
    });
  });

  it("gives this machine's drafts their legacy identities when only GitHub's project file has identities", () => {
    const ours = project("Salt Line", [
      ["First Draft", "First Draft.tir"],
      ["Rewrite", "Rewrite.tir"],
    ]);
    const theirs: ProjectInfo = {
      ...SALT,
      id: "legacy:Salt Line",
      drafts: [
        {
          name: "First Draft",
          file: "First Draft.tir",
          id: "legacy:Salt Line/drafts/First Draft.tir",
        },
      ],
    };
    const d = divergence(
      [
        sides("Salt Line/drafts/Rewrite.tir", null, "r", null),
        sides("Salt Line/project.json", "p", "o", "t"),
      ],
      { base: SALT, ours, theirs },
    );
    expect(combinedProject(d)).toEqual({
      id: "legacy:Salt Line",
      name: "Salt Line",
      drafts: [
        {
          name: "First Draft",
          file: "First Draft.tir",
          id: "legacy:Salt Line/drafts/First Draft.tir",
        },
        { name: "Rewrite", file: "Rewrite.tir", id: "legacy:Salt Line/drafts/Rewrite.tir" },
      ],
      activeDraft: "First Draft.tir",
    });
  });

  it("names the copy apart from what the drafts folder holds, the copy too", () => {
    const d = divergence([sides(FIRST, "a", "o", "t")], undefined, {}, [
      "First Draft.tir",
      "First Draft (from nix-laptop, Nov 29).tir",
    ]);
    const [clash] = planOf(d).clashes;
    expect(clash?.copyFile).toBe("First Draft (from nix-laptop, Nov 29) 2.tir");
    expect(clash?.copyName).toBe("First Draft (from nix-laptop, Nov 29) 2");
  });

  it("names each copy apart from the other when two drafts of one name both clashed", () => {
    const twice = project("Salt Line", [
      ["Rewrite", "Rewrite.tir"],
      ["Rewrite", "Rewrite 2.tir"],
    ]);
    const d = divergence(
      [
        sides("Salt Line/drafts/Rewrite.tir", "a", "o", "t"),
        sides("Salt Line/drafts/Rewrite 2.tir", "b", "p", "u"),
      ],
      { base: twice, ours: twice, theirs: twice },
      {},
      ["Rewrite.tir", "Rewrite 2.tir"],
    );
    expect(planOf(d).clashes.map((clash) => clash.copyFile)).toEqual([
      "Rewrite (from nix-laptop, Nov 29).tir",
      "Rewrite (from nix-laptop, Nov 29) 2.tir",
    ]);
  });

  it("keeps both versions of a draft both added under the same file name", () => {
    const both = project("Salt Line", [
      ["First Draft", "First Draft.tir"],
      ["Rewrite", "Rewrite.tir"],
    ]);
    const rewrite = "Salt Line/drafts/Rewrite.tir";
    const d = divergence([sides(rewrite, null, "o", "t")], {
      base: SALT,
      ours: both,
      theirs: both,
    });
    expect(writes(d)).toContain(`${rewrite} ← theirs:${rewrite}`);
    expect(writes(d)).toContain(
      `Salt Line/drafts/Rewrite (from nix-laptop, Nov 29).tir ← ours:${rewrite}`,
    );
    expect(combinedProject(d)?.drafts.map((draft) => draft.name)).toEqual([
      "First Draft",
      "Rewrite",
      "Rewrite (from nix-laptop, Nov 29)",
    ]);
  });

  it("keeps the edited version of a path deleted on one side", () => {
    const one = project("Salt Line", [["First Draft", "First Draft.tir"]]);
    const two = project("Salt Line", [
      ["First Draft", "First Draft.tir"],
      ["Rewrite", "Rewrite.tir"],
    ]);
    const rewrite = "Salt Line/drafts/Rewrite.tir";
    const rewriteCopy = "Salt Line/drafts/Rewrite.fountain";
    const theirsDeleted = divergence(
      [sides(rewrite, "a", "o", null), sides(rewriteCopy, "c", "p", null)],
      { base: two, ours: two, theirs: one },
    );
    expect(writes(theirsDeleted)).toEqual([]);
    const oursDeleted = divergence(
      [sides(rewrite, "a", null, "t"), sides(rewriteCopy, "c", null, "u")],
      { base: two, ours: one, theirs: two },
    );
    expect(writes(oursDeleted)).toEqual([
      `${rewriteCopy} ← theirs:${rewriteCopy}`,
      `${rewrite} ← theirs:${rewrite}`,
      "Salt Line/project.json ← text",
    ]);
    expect(combinedProject(oursDeleted)?.drafts.map((draft) => draft.file)).toEqual([
      "First Draft.tir",
      "Rewrite.tir",
    ]);
  });

  it("deletes a path deleted on one side and unchanged on the other", () => {
    const one = project("Salt Line", [["First Draft", "First Draft.tir"]]);
    const two = project("Salt Line", [
      ["First Draft", "First Draft.tir"],
      ["Rewrite", "Rewrite.tir"],
    ]);
    const d = divergence(
      [
        sides("Salt Line/drafts/Rewrite.tir", "a", "a", null),
        sides("Salt Line/drafts/Rewrite.fountain", "c", "c", null),
      ],
      { base: two, ours: two, theirs: one },
    );
    expect(writes(d)).toEqual([
      "Salt Line/drafts/Rewrite.fountain ← deleted",
      "Salt Line/drafts/Rewrite.tir ← deleted",
      "Salt Line/project.json ← text",
    ]);
    expect(combinedProject(d)).toEqual(one);
  });

  it("deletes a project GitHub deleted that this machine left as it was, project file and all", () => {
    const d = divergence(
      [
        sides(FIRST, "a", "a", null),
        sides(FIRST_COPY, "c", "c", null),
        sides("Salt Line/project.json", "p", "p", null),
      ],
      { base: SALT, ours: SALT, theirs: null },
    );
    expect(writes(d)).toEqual([
      `${FIRST_COPY} ← deleted`,
      `${FIRST} ← deleted`,
      "Salt Line/project.json ← deleted",
    ]);
  });

  it("keeps a project GitHub deleted with the draft this machine edited in it", () => {
    const d = divergence(
      [
        sides(FIRST, "a", "o", null),
        sides(FIRST_COPY, "c", "p", null),
        sides("Salt Line/project.json", "p", "p", null),
      ],
      { base: SALT, ours: SALT, theirs: null },
    );
    expect(writes(d)).toEqual([]);
  });

  it("takes GitHub's change to a Fountain copy whose draft neither side changed, unless this machine changed it too", () => {
    expect(writes(divergence([sides(FIRST_COPY, "c", "c", "u")]))).toEqual([
      `${FIRST_COPY} ← theirs:${FIRST_COPY}`,
    ]);
    expect(writes(divergence([sides(FIRST_COPY, "c", "p", "u")]))).toEqual([]);
  });

  it("leaves a Fountain copy to its draft, which only this machine changed", () => {
    expect(
      writes(divergence([sides(FIRST, "a", "o", "a"), sides(FIRST_COPY, "c", "c", "u")])),
    ).toEqual([]);
  });

  it("combines a project file both changed", () => {
    const base = project("Salt Line", [
      ["First Draft", "First Draft.tir"],
      ["Rewrite", "Rewrite.tir"],
    ]);
    const ours = { ...base, name: "Salt Line Redux" };
    const theirs = { ...base, activeDraft: "Rewrite.tir" };
    const d = divergence([sides("Salt Line/project.json", "p", "o", "t")], { base, ours, theirs });
    expect(combinedProject(d)).toEqual({
      name: "Salt Line Redux",
      drafts: base.drafts,
      activeDraft: "Rewrite.tir",
    });
  });

  it("takes a dictionary or .gitignore changed on one side from that side, and an edit over a deletion", () => {
    expect(writes(divergence([sides("dictionary.txt", "a", "a", "t")]))).toEqual([
      "dictionary.txt ← theirs:dictionary.txt",
    ]);
    expect(writes(divergence([sides(".gitignore", "a", "a", null)]))).toEqual([
      ".gitignore ← deleted",
    ]);
    expect(writes(divergence([sides(".gitignore", "a", null, "t")]))).toEqual([
      ".gitignore ← theirs:.gitignore",
    ]);
    expect(writes(divergence([sides("dictionary.txt", "a", "o", null)]))).toEqual([]);
  });

  it("takes every word of a dictionary both changed", () => {
    const d = divergence([sides("dictionary.txt", "a", "o", "t")], undefined, {
      "dictionary.txt": { base: "Tomás\n", ours: "Tomás\nAoife\n", theirs: "Tomás\nBrann\n" },
    });
    const write = planOf(d).writes.find(({ path }) => path === "dictionary.txt");
    expect(write?.source).toEqual({ text: "Tomás\nAoife\nBrann\n" });
  });

  it("refuses what it cannot combine: a .gitignore both changed, or a project file it cannot read", () => {
    expect(combine(divergence([sides(".gitignore", "a", "o", "t")]), HOST, DAY)).toEqual({
      ok: false,
      reason:
        "Both computers changed “.gitignore”, so Tir brings nothing in. Make them the same on both, then resume backup.",
    });
    const damaged: Divergence = {
      ...divergence([sides(FIRST, "a", "a", "t")]),
      texts: { "Salt Line/project.json": { base: text(SALT), ours: "{", theirs: text(SALT) } },
    };
    expect(combine(damaged, HOST, DAY)).toEqual({
      ok: false,
      reason: expect.stringMatching(
        /^Tir couldn’t combine “Salt Line”: The project file is damaged: it is not complete JSON/,
      ),
    });
  });

  it("writes this machine's copy before GitHub's version replaces the draft", () => {
    const paths = planOf(divergence([sides(FIRST, "a", "o", "t")])).writes.map(({ path }) => path);
    expect(
      paths.indexOf("Salt Line/drafts/First Draft (from nix-laptop, Nov 29).tir"),
    ).toBeLessThan(paths.indexOf(FIRST));
  });

  it("gives GitHub's version its own name when both added the draft under different names", () => {
    const rewrite = "Salt Line/drafts/Rewrite.tir";
    const with_ = (name: string) =>
      project("Salt Line", [
        ["First Draft", "First Draft.tir"],
        [name, "Rewrite.tir"],
      ]);
    const d = divergence([sides(rewrite, null, "o", "t")], {
      base: SALT,
      ours: with_("Rewrite?"),
      theirs: with_("Rewrite!"),
    });
    expect(combinedProject(d)?.drafts.map((draft) => draft.name)).toEqual([
      "First Draft",
      "Rewrite!",
      "Rewrite? (from nix-laptop, Nov 29)",
    ]);
    expect(planOf(d).renames).toEqual([]);
    expect(planOf(d).clashes[0]?.name).toBe("Rewrite!");
  });
});

describe("two projects both added under the same folder", () => {
  const untitled = project("Untitled Screenplay", [["First Draft", "First Draft.tir"]]);
  const folder = "Untitled Screenplay";
  const d: Divergence = {
    changes: [
      sides(`${folder}/project.json`, null, "p", "p"),
      sides(`${folder}/drafts/First Draft.tir`, null, "o", "t"),
      sides(`${folder}/drafts/First Draft.fountain`, null, "c", "u"),
    ],
    texts: {
      [`${folder}/project.json`]: { base: null, ours: text(untitled), theirs: text(untitled) },
    },
    files: { [folder]: ["First Draft.fountain", "First Draft.tir"] },
    names: [folder, "Salt Line"],
  };

  it("keeps GitHub's in the folder and this machine's apart", () => {
    const plan = planOf(d);
    expect(writes(d)).toEqual([
      "Untitled Screenplay 2/drafts/First Draft.fountain ← ours:Untitled Screenplay/drafts/First Draft.fountain",
      "Untitled Screenplay 2/drafts/First Draft.tir ← ours:Untitled Screenplay/drafts/First Draft.tir",
      "Untitled Screenplay 2/project.json ← text",
      "Untitled Screenplay/drafts/First Draft.fountain ← theirs:Untitled Screenplay/drafts/First Draft.fountain",
      "Untitled Screenplay/drafts/First Draft.tir ← theirs:Untitled Screenplay/drafts/First Draft.tir",
    ]);
    const moved = plan.writes.find(({ path }) => path === "Untitled Screenplay 2/project.json");
    const source = moved?.source;
    expect(source && "text" in source && readProject(source.text)).toEqual({
      ok: true,
      project: { ...untitled, name: "Untitled Screenplay 2" },
    });
    expect(plan.clashes).toEqual([
      {
        kind: "project",
        folder,
        file: null,
        name: "Untitled Screenplay",
        copyFolder: "Untitled Screenplay 2",
        copyFile: null,
        copyName: "Untitled Screenplay 2",
      },
    ]);
  });

  it("names this machine's apart from the library's other projects", () => {
    expect(
      planOf({ ...d, names: [...d.names, "Untitled Screenplay 2"] }).clashes[0]?.copyName,
    ).toBe("Untitled Screenplay 3");
  });

  it("names each project kept apart from the others kept apart", () => {
    const folders = ["Act One", "Act Two"];
    const twice: Divergence = {
      changes: folders.flatMap((each) => [
        sides(`${each}/drafts/First Draft.tir`, null, "o", "t"),
        sides(`${each}/project.json`, null, "p", "p"),
      ]),
      texts: Object.fromEntries(
        folders.map((each) => [
          `${each}/project.json`,
          { base: null, ours: text(untitled), theirs: text(untitled) },
        ]),
      ),
      files: Object.fromEntries(folders.map((each) => [each, ["First Draft.tir"]])),
      names: folders,
    };
    expect(planOf(twice).clashes.map((clash) => clash.copyFolder)).toEqual([
      "Untitled Screenplay 2",
      "Untitled Screenplay 3",
    ]);
  });

  it("moves only the files this machine has to its project's new folder", () => {
    const rewrite = `${folder}/drafts/Rewrite.tir`;
    const theirsOnly = { ...d, changes: [...d.changes, sides(rewrite, null, null, "r")] };
    expect(writes(theirsOnly).filter((write) => write.includes("Rewrite"))).toEqual([
      `${rewrite} ← theirs:${rewrite}`,
    ]);
  });

  it("moves this machine's into a folder both machines deleted, project file and all", () => {
    const zed = project("Zed", [["First Draft", "First Draft.tir"]]);
    const deleted = project("Zed", [["Old Draft", "Old Draft.tir"]]);
    const intoDeleted: Divergence = {
      changes: [
        sides(`${folder}/drafts/First Draft.tir`, null, "o", "t"),
        sides(`${folder}/project.json`, null, "p", "q"),
        sides("Zed/drafts/Old Draft.tir", "z", null, null),
        sides("Zed/project.json", "y", null, null),
      ],
      texts: {
        [`${folder}/project.json`]: { base: null, ours: text(zed), theirs: text(untitled) },
        "Zed/project.json": { base: text(deleted), ours: null, theirs: null },
      },
      files: { [folder]: ["First Draft.tir"], Zed: [] },
      names: [folder],
    };
    expect(writes(intoDeleted)).toEqual([
      `${folder}/drafts/First Draft.tir ← theirs:${folder}/drafts/First Draft.tir`,
      `${folder}/project.json ← theirs:${folder}/project.json`,
      `Zed/drafts/First Draft.tir ← ours:${folder}/drafts/First Draft.tir`,
      "Zed/project.json ← text",
    ]);
  });

  it("is one project when both made it the same, byte for byte", () => {
    const same: Divergence = {
      ...d,
      changes: d.changes.map((change) => ({ ...change, theirs: change.ours })),
    };
    expect(planOf(same)).toEqual({ writes: [], clashes: [], renames: [] });
  });
});
