import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { ProjectInfo } from "./model.ts";
import {
  draftIdentity,
  draftName,
  newProject,
  projectFolder,
  readProject,
  withActiveDraft,
  withCover,
  withDraftRenamed,
  withNewDraft,
  withoutDraft,
  withProjectIdentities,
  writeProject,
} from "./project-file.ts";

const file = `{
  "format": "tir-project",
  "version": 1,
  "name": "Salt Line",
  "activeDraft": "Rewrite, Nov 2026.tir",
  "drafts": [
    {"name":"First Draft","file":"First Draft.tir"},
    {"name":"Rewrite, Nov 2026","file":"Rewrite, Nov 2026.tir"}
  ]
}
`;
const saltLine: ProjectInfo = {
  name: "Salt Line",
  drafts: [
    { name: "First Draft", file: "First Draft.tir" },
    { name: "Rewrite, Nov 2026", file: "Rewrite, Nov 2026.tir" },
  ],
  activeDraft: "Rewrite, Nov 2026.tir",
};

const coveredProjects: {
  case: string;
  read: "accepted" | "damaged" | "newer";
  project: { cover?: unknown };
}[] = JSON.parse(
  readFileSync(new URL("./fixtures/covered-projects.json", import.meta.url), "utf8"),
);

const refusal = (text: string) => {
  const read = readProject(text);
  return read.ok ? null : read.error;
};

describe("the project file", () => {
  it("writes one draft per line and reads back what it wrote", () => {
    expect(writeProject(saltLine)).toBe(file);
    expect(readProject(file)).toEqual({ ok: true, project: saltLine });
    const odd: ProjectInfo = {
      name: "Tomás\u2028«Ñ» 🌊",
      drafts: [{ name: 'A "draft"\nof two lines', file: "Tomás.tir" }],
      activeDraft: "Tomás.tir",
    };
    const text = writeProject(odd);
    expect(text.split("\n")).toHaveLength(10);
    expect(readProject(text)).toEqual({ ok: true, project: odd });
  });

  it("refuses a damaged file whole, saying it is damaged", () => {
    const change = (from: string, to: string) => file.replace(from, to);
    const damaged = [
      "",
      "{",
      file.slice(0, file.length / 2),
      change('"version": 1', '"version": "1"'),
      change('"version": 1', '"version": 0'),
      change('"version": 1,\n', ""),
      change('"name": "Salt Line"', '"name": null'),
      change('"name": "Salt Line",\n', ""),
      change('"name": "Salt Line"', '"name": "Salt Line", "colour": "red"'),
      change(/"drafts": \[[^\]]*\]/.exec(file)?.[0] ?? "", '"drafts": []'),
      change('"drafts"', '"draft"'),
      change('{"name":"First Draft",', '{"name":"First Draft","words":1,'),
      change('{"name":"First Draft",', "{"),
      change('{"name":"First Draft","file":"First Draft.tir"}', '"First Draft.tir"'),
      change('"Rewrite, Nov 2026.tir"', '"Polish.tir"'),
      change('"activeDraft": "Rewrite, Nov 2026.tir",\n', ""),
      change('"file":"First Draft.tir"', '"file":"Rewrite, Nov 2026.tir"'),
    ];
    for (const text of damaged)
      expect([text, refusal(text)]).toEqual([text, expect.stringMatching(/damaged/)]);
  });

  it("refuses a draft file that is not in the project's drafts folder", () => {
    for (const name of [
      "../First Draft.tir",
      "/home/you/First Draft.tir",
      "drafts/First Draft.tir",
      "..\\First Draft.tir",
      ".tir",
      ".First Draft.tir",
      "First Draft.fountain",
      "First Draft",
      "",
    ]) {
      const text = file.replaceAll('"First Draft.tir"', JSON.stringify(name));
      expect([name, refusal(text)]).toEqual([name, expect.stringMatching(/damaged/)]);
    }
  });

  it("refuses another file or a newer project, saying so", () => {
    expect(refusal(file.replace("tir-project", "tir-draft"))).toBe(
      "This file is not a Tir project.",
    );
    expect(refusal('{"name": "Salt Line"}')).toBe("This file is not a Tir project.");
    const newer = file.replace('"version": 1', '"version": 4').replace('"name"', '"title"');
    expect(refusal(newer)).toMatch(/newer version of Tir/);
  });

  it("words each refusal it shares with the draft file exactly", () => {
    expect(refusal("{")).toMatch(/^The project file is damaged: it is not complete JSON \(.+\)\.$/);
    expect(refusal("[]")).toBe("This file is not a Tir project.");
    expect(refusal(file.replace('"version": 1', '"version": "1"'))).toBe(
      "The project file is damaged: its format version is missing or invalid.",
    );
    expect(refusal(file.replace('"version": 1', '"version": 4'))).toBe(
      "This project was saved by a newer version of Tir (project format 4; this version reads format 3). Update Tir to open it.",
    );
    expect(
      refusal(file.replace('"name": "Salt Line"', '"name": "Salt Line", "colour": "red"')),
    ).toBe('The project file is damaged: the file has an unexpected field "colour".');
    expect(
      refusal(file.replace('{"name":"First Draft",', '{"name":"First Draft","words":1,')),
    ).toBe('The project file is damaged: draft 1 has an unexpected field "words".');
    expect(() => writeProject({ ...saltLine, activeDraft: "Polish.tir" })).toThrow(
      new Error(
        "Tir made a project file it could not read back. The project file is damaged: its active draft is not one of its drafts.",
      ),
    );
  });

  it("is never written when it could not be read back", () => {
    expect(() => writeProject({ ...saltLine, activeDraft: "Polish.tir" })).toThrow();
    expect(() => writeProject({ ...saltLine, drafts: [] })).toThrow();
    const escaping = { name: "x", file: "../x.tir" };
    expect(() =>
      writeProject({ ...saltLine, drafts: [escaping], activeDraft: "../x.tir" }),
    ).toThrow();
  });

  it("retains explicit identities across rename and refuses ambiguous records", () => {
    const draft = { id: "d1", name: "First Draft", file: "First Draft.tir" };
    const project = { id: "p1", name: "Salt Line", drafts: [draft], activeDraft: draft.file };
    const renamed = withDraftRenamed(project, draft.file, "Rewrite", []).project;
    expect(readProject(writeProject(renamed))).toEqual({
      ok: true,
      project: {
        id: "p1",
        name: "Salt Line",
        drafts: [{ id: "d1", name: "Rewrite", file: "Rewrite.tir" }],
        activeDraft: "Rewrite.tir",
      },
    });
    expect(refusal(writeProject(project).replace('"id":"d1"', '"id":""'))).toMatch(/identity/);
    expect(() =>
      writeProject({ ...project, drafts: [draft, { ...draft, file: "Other.tir" }] }),
    ).toThrow(/same identity/);
  });

  it("holds identities only in a version 2 file, naming what has none", () => {
    const identified = writeProject(withProjectIdentities(saltLine, "Salt Line"));
    expect(refusal(identified.replace('  "id": "legacy:Salt Line",\n', ""))).toBe(
      "The project file is damaged: the project has no valid identity.",
    );
    expect(refusal(identified.replace(',"id":"legacy:Salt Line/drafts/First Draft.tir"', ""))).toBe(
      "The project file is damaged: draft 1 has no valid identity.",
    );
    expect(refusal(file.replace('"name": "Salt Line"', '"id": "p1",\n  "name": "Salt Line"'))).toBe(
      'The project file is damaged: the file has an unexpected field "id".',
    );
    const withoutIdentity = identified.replace('  "id": "legacy:Salt Line",\n', "");
    expect(refusal(withoutIdentity.replace('"name": "Salt Line"', '"name": null'))).toBe(
      `The project file is damaged: the project's "name" is missing or not text.`,
    );
    expect(refusal(withoutIdentity.replace(/"drafts": \[[^\]]*\]/, '"drafts": []'))).toBe(
      "The project file is damaged: the draft list is missing or empty.",
    );
    expect(
      refusal(file.replace('"file":"First Draft.tir"', '"file":"First Draft.tir","id":"d1"')),
    ).toBe('The project file is damaged: draft 1 has an unexpected field "id".');
  });

  it("holds a chosen cover in version 3, on a line after the identity, and an older project's identities with it", () => {
    const covered = withCover(saltLine, "Salt Line", "forest");
    const text = writeProject(covered);
    expect(text).toBe(`{
  "format": "tir-project",
  "version": 3,
  "id": "legacy:Salt Line",
  "cover": "forest",
  "name": "Salt Line",
  "activeDraft": "Rewrite, Nov 2026.tir",
  "drafts": [
    {"name":"First Draft","file":"First Draft.tir","id":"legacy:Salt Line/drafts/First Draft.tir"},
    {"name":"Rewrite, Nov 2026","file":"Rewrite, Nov 2026.tir","id":"legacy:Salt Line/drafts/Rewrite, Nov 2026.tir"}
  ]
}
`);
    expect(readProject(text)).toEqual({ ok: true, project: covered });
  });

  it("stays in the version it had without a chosen cover", () => {
    const identified = withProjectIdentities(saltLine, "Salt Line");
    expect(writeProject(saltLine)).toBe(file);
    expect(writeProject(identified)).toContain('"version": 2,');
    const uncovered = writeProject(withCover(saltLine, "Salt Line", "forest")).replace(
      '  "cover": "forest",\n',
      "",
    );
    const read = readProject(uncovered);
    expect(read).toEqual({ ok: true, project: identified });
    expect(read.ok && writeProject(read.project)).toBe(writeProject(identified));
  });

  it.each(coveredProjects)("reads $case as $read", ({ read, project }) => {
    const result = readProject(JSON.stringify(project));
    if (read === "accepted") {
      expect(result).toMatchObject({ ok: true });
      expect(result.ok && result.project.cover).toBe(project.cover);
    } else {
      expect(result).toEqual({
        ok: false,
        error: expect.stringMatching(read === "newer" ? /newer version of Tir/ : /is damaged/),
      });
    }
  });

  it("refuses a cover that is half a character, as Rust's reader does", () => {
    const covered = writeProject(withCover(saltLine, "Salt Line", "forest"));
    expect(refusal(covered.replace('"forest"', '"\\ud83c"'))).toBe(
      "The project file is damaged: the project has no valid cover.",
    );
  });
});

describe("a project's changes", () => {
  it("make a new project with one active draft named from its name", () => {
    expect(newProject("Salt Line: Redux", "First Draft")).toEqual({
      name: "Salt Line: Redux",
      drafts: [{ name: "First Draft", file: "First Draft.tir" }],
      activeDraft: "First Draft.tir",
    });
    expect(newProject("Salt Line", "../Draft").drafts[0]?.file).toBe("-Draft.tir");
  });

  it("make a project's folder that takes neither an entry's name nor the dictionary's, even before the dictionary is there", () => {
    expect(projectFolder("Salt Line", ["Salt Line", "dictionary.txt"])).toBe("Salt Line 2");
    expect(projectFolder("Dictionary.TXT", [])).toBe("Dictionary.TXT 2");
  });

  it("add a draft in a file nothing in the folder has, nor its copy", () => {
    const inFolder = [
      "First Draft.tir",
      "First Draft.fountain",
      "Rewrite.fountain",
      "Rewrite, Nov 2026.tir",
    ];
    const added = withNewDraft(saltLine, { name: "Rewrite" }, inFolder);
    expect(added.file).toBe("Rewrite 2.tir");
    expect(added.project).toEqual({
      ...saltLine,
      drafts: [...saltLine.drafts, { name: "Rewrite", file: "Rewrite 2.tir" }],
    });
    expect(withNewDraft(saltLine, { name: "Polish" }, inFolder).file).toBe("Polish.tir");
  });

  it("count a listed draft's file as taken even when the folder's list missed it", () => {
    expect(withNewDraft(saltLine, { name: "first draft" }, []).file).toBe("first draft 2.tir");
  });

  it("add a draft with its own identity, which the project file keeps", () => {
    const identified = withProjectIdentities(saltLine, "Salt Line");
    const added = withNewDraft(identified, { name: "Polish", id: "d3" }, []);
    const text = writeProject(added.project);
    expect(text).toBe(`{
  "format": "tir-project",
  "version": 2,
  "id": "legacy:Salt Line",
  "name": "Salt Line",
  "activeDraft": "Rewrite, Nov 2026.tir",
  "drafts": [
    {"name":"First Draft","file":"First Draft.tir","id":"legacy:Salt Line/drafts/First Draft.tir"},
    {"name":"Rewrite, Nov 2026","file":"Rewrite, Nov 2026.tir","id":"legacy:Salt Line/drafts/Rewrite, Nov 2026.tir"},
    {"name":"Polish","file":"Polish.tir","id":"d3"}
  ]
}
`);
    expect(readProject(text)).toEqual({
      ok: true,
      project: {
        ...identified,
        drafts: [...identified.drafts, { name: "Polish", file: "Polish.tir", id: "d3" }],
      },
    });
  });

  it("anchor a version 1 project's identities to its folder and draft paths, as the other computer derives them", () => {
    expect(withProjectIdentities(saltLine, "Salt Line")).toEqual({
      ...saltLine,
      id: "legacy:Salt Line",
      drafts: [
        {
          name: "First Draft",
          file: "First Draft.tir",
          id: "legacy:Salt Line/drafts/First Draft.tir",
        },
        {
          name: "Rewrite, Nov 2026",
          file: "Rewrite, Nov 2026.tir",
          id: "legacy:Salt Line/drafts/Rewrite, Nov 2026.tir",
        },
      ],
    });
    const identified = { ...saltLine, id: "p1" };
    expect(withProjectIdentities(identified, "Salt Line")).toBe(identified);
  });

  it("give a draft the identity it will keep once its project is version 2", () => {
    const upgraded = withProjectIdentities(saltLine, "Salt Line");
    for (const project of [saltLine, upgraded]) {
      expect(draftIdentity(project, "Salt Line", "First Draft.tir")).toBe(
        "legacy:Salt Line/drafts/First Draft.tir",
      );
    }
    const renamed = withDraftRenamed(upgraded, "First Draft.tir", "Polish", []).project;
    expect(draftIdentity(renamed, "Salt Coast", "Polish.tir")).toBe(
      "legacy:Salt Line/drafts/First Draft.tir",
    );
    expect(draftIdentity(saltLine, "Salt Line", "Missing.tir")).toBeUndefined();
  });

  it("rename a draft into a file named from the new name, keeping its own when the name gives it again", () => {
    const inFolder = [
      "First Draft.tir",
      "First Draft.fountain",
      "Rewrite, Nov 2026.tir",
      "Polish.tir",
    ];
    const renamed = withDraftRenamed(saltLine, "Rewrite, Nov 2026.tir", "Final", inFolder);
    expect(renamed).toEqual({
      project: {
        ...saltLine,
        drafts: [saltLine.drafts[0], { name: "Final", file: "Final.tir" }],
        activeDraft: "Final.tir",
      },
      file: "Final.tir",
    });
    expect(withDraftRenamed(saltLine, "First Draft.tir", "First Draft?", inFolder).file).toBe(
      "First Draft.tir",
    );
    expect(withDraftRenamed(saltLine, "First Draft.tir", "first draft", inFolder).file).toBe(
      "first draft.tir",
    );
    expect(withDraftRenamed(saltLine, "First Draft.tir", "Polish", inFolder)).toEqual({
      project: {
        ...saltLine,
        drafts: [{ name: "Polish", file: "Polish 2.tir" }, saltLine.drafts[1]],
      },
      file: "Polish 2.tir",
    });
  });

  it("delete a draft but never the last, making the one before it, or else the one after, active", () => {
    const three: ProjectInfo = {
      ...saltLine,
      drafts: [...saltLine.drafts, { name: "Polish", file: "Polish.tir" }],
      activeDraft: "First Draft.tir",
    };
    expect(withoutDraft(three, "Polish.tir")).toEqual({ ...three, drafts: saltLine.drafts });
    expect(withoutDraft({ ...three, activeDraft: "Polish.tir" }, "Polish.tir").activeDraft).toBe(
      "Rewrite, Nov 2026.tir",
    );
    expect(withoutDraft(three, "First Draft.tir").activeDraft).toBe("Rewrite, Nov 2026.tir");
    const one = newProject("Salt Line", "First Draft");
    expect(() => withoutDraft(one, "First Draft.tir")).toThrow();
    expect(() => withoutDraft(three, "Missing.tir")).toThrow();
  });

  it("make another draft active, only one of its own", () => {
    expect(withActiveDraft(saltLine, "First Draft.tir").activeDraft).toBe("First Draft.tir");
    expect(() => withActiveDraft(saltLine, "../First Draft.tir")).toThrow();
  });
});

describe("a project's drafts", () => {
  it("are named by their files, and no file the project does not list has a name", () => {
    expect(draftName(saltLine, "Rewrite, Nov 2026.tir")).toBe("Rewrite, Nov 2026");
    expect(draftName(saltLine, "First Draft.tir")).toBe("First Draft");
    expect(draftName(saltLine, "Missing.tir")).toBeUndefined();
  });
});
