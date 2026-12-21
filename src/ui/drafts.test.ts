import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { coverOf } from "../core/covers.ts";
import { readDraft, writeDraft } from "../core/draft-file.ts";
import { readFdx } from "../core/fdx/read.ts";
import { IDENTITY_SHOWING, inOrder } from "../core/fixtures/identities.ts";
import { checkFormatting } from "../core/formatting-check.ts";
import { readFountain } from "../core/fountain/read.ts";
import { writeFountain } from "../core/fountain/write.ts";
import { newTitlePage, type ProjectInfo, type Script } from "../core/model.ts";
import { type PdfOptions, writePdf } from "../core/pdf.ts";
import type { Refusal } from "../core/pdf-preflight.ts";
import {
  newProject,
  withActiveDraft,
  withDraftRenamed,
  withoutDraft,
} from "../core/project-file.ts";
import { draftTexts } from "./draft-texts.ts";
import {
  changeDraft,
  type DraftChange,
  type DraftChangeSide,
  type DraftExport,
  type DraftExportSide,
  exportDraft,
} from "./drafts.ts";
import { scriptState } from "./editor.ts";
import { servingFonts } from "./fixtures/fonts.ts";
import { drawIdentities } from "./fixtures/identities.ts";
import { listedProject } from "./fixtures/projects.ts";
import { createActiveDraft, type Project } from "./library.ts";
import { openAtLaunch } from "./opening.ts";
import { scriptFonts } from "./pdf-fonts.ts";
import { Saver } from "./saving.ts";

const { invoke } = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock("@tauri-apps/api/core", () => ({ invoke }));

const FIRST = "First Draft.tir";
const REWRITE = "Rewrite.tir";
const titlePage = {
  ...newTitlePage(),
  title: "Salt Line",
  draftDate: "November revision",
  showDraftDate: true,
};
const scene = (text: string): Script["elements"] => [{ type: "sceneHeading", text }];
const original = { titlePage, elements: scene("EXT. HARBOUR - DAY") };

function desk() {
  const files = new Map([[FIRST, writeDraft(original)]]);
  let shelf: Project;
  function publish(info: ProjectInfo): Project {
    shelf = listedProject("Salt Line", { info, files: [...files.keys()], version: "" });
    return shelf;
  }
  const project = publish(newProject("Salt Line", "First Draft"));
  const doc = (script: Script) => scriptState(script.elements, script.annotations).doc;
  const fail = {
    save: false,
    rename: false,
    export: false,
    create: null as { kind: string; message: string } | null,
  };
  const copies = new Map<string, string>();
  invoke.mockReset();
  invoke.mockImplementation(async (command: string, args: Record<string, string>) => {
    if (command !== "create_draft") throw new Error(`Unexpected command ${command}`);
    if (fail.create) throw fail.create;
    files.set(args.draft as string, args.text as string);
    copies.set(args.draft as string, args.copy as string);
    return null;
  });
  const saver = new Saver(
    {
      texts: async (script) => draftTexts(script),
      write: async (place, made) => {
        if (fail.save) throw new Error("Disk full");
        files.set(place.file, made.draft);
      },
      reconcileCopy: async () => {
        throw new Error("Expected no copy check");
      },
      create: async () => {
        throw new Error("Expected to save to an existing draft");
      },
    },
    { state: () => {}, shown: () => {}, failed: () => {}, placed: () => {} },
  );
  saver.show({ project, file: FIRST }, titlePage, doc(original));
  const messages: string[] = [];
  const exports: { name: string; text: string }[] = [];
  const pdfs: { name: string; script: Script; options: PdfOptions }[] = [];
  const asked: string[] = [];
  const shown: string[] = [];
  const answer = { yes: true };
  const printing = { faithfully: false };
  const refusals: { name: string; refusal: Refusal }[] = [];
  const tell = async (title: string, message: string) => {
    messages.push(`${title}: ${message}`);
  };
  const side: DraftChangeSide = {
    texts: async (script) => draftTexts(script),
    read: async (_project, file) => {
      const text = files.get(file);
      if (!text) throw new Error(`Missing draft: ${file}`);
      return text;
    },
    create: async (from, name, made) => {
      shelf = await createActiveDraft(from, name, made);
      return shelf;
    },
    activate: async (from, file) => publish(withActiveDraft(from.info, file)),
    rename: async (from, file, name) => {
      const renamed = withDraftRenamed(from.info, file, fail.rename ? "Tir rename" : name, [
        ...files.keys(),
      ]);
      const text = files.get(file);
      const old = from.info.drafts.find((draft) => draft.file === file);
      if (text === undefined || !old) throw new Error(`Missing draft: ${file}`);
      files.delete(file);
      files.set(renamed.file, text);
      const info = fail.rename
        ? {
            ...renamed.project,
            drafts: renamed.project.drafts.map((draft) =>
              draft.file === renamed.file ? { ...draft, name: old.name } : draft,
            ),
          }
        : renamed.project;
      return {
        project: publish(info),
        file: renamed.file,
        warning: fail.rename ? "The rename was interrupted." : null,
      };
    },
    remove: async (from, file) => {
      const info = withoutDraft(from.info, file);
      files.delete(file);
      return { project: publish(info), warning: null };
    },
    tell,
  };
  const exporter: DraftExportSide = {
    exportFountain: async (name, text) => {
      exports.push({ name, text });
      return { shown: `~/Downloads/${name}.fountain`, id: exports.length - 1 };
    },
    exportFdx: async (name, text) => {
      if (fail.export) throw new Error("The folder is read-only.");
      exports.push({ name, text });
      return { shown: `~/Downloads/${name}.fdx`, id: exports.length - 1 };
    },
    pdf: async (script, options) =>
      printing.faithfully
        ? writePdf(script, await scriptFonts(), options)
        : pdfNamingWhatMadeIt(script, options),
    exportPdf: async (name, bytes) => {
      if (fail.export) throw new Error("The folder is read-only.");
      const { script, options } = JSON.parse(new TextDecoder().decode(bytes));
      pdfs.push({ name, script, options });
      return { shown: `~/Downloads/${name}.pdf`, id: pdfs.length - 1 };
    },
    exported: (exported) => shown.push(exported.shown),
    tell,
    refused: async (name, refusal) => {
      refusals.push({ name, refusal });
      return refusal.listed.find(({ place }) => place)?.place ?? null;
    },
    toast: () => {
      throw new Error("Expected exports to say where they went, not toast");
    },
    ask: async (title, question, yes) => {
      asked.push(`${title} [${yes}]: ${question}`);
      return answer.yes;
    },
  };
  return {
    answer,
    asked,
    exports,
    pdfs,
    printing,
    refusals,
    shown,
    fail,
    files,
    copies,
    messages,
    saver,
    edit: (text: string) => saver.changed(doc({ titlePage, elements: scene(text) })),
    show: (script: Script) => saver.changed(doc(script)),
    async act(action: DraftChange) {
      const outcome = await changeDraft(saver, side, action);
      switch (outcome?.kind) {
        case "opened":
        case "deleted": {
          const { place, script } = outcome.opening;
          saver.show(place, script.titlePage, doc(script));
          break;
        }
        case "renamed":
          saver.move(outcome.moved);
          break;
      }
      return outcome;
    },
    exportAs: (action: DraftExport) => exportDraft(saver, exporter, action),
    activateElsewhere(file: string) {
      const place = saver.where;
      if (!place) throw new Error("Expected a draft on screen");
      saver.move({ project: publish(withActiveDraft(shelf.info, file)), file: place.file });
    },
    reopen: () =>
      openAtLaunch(project.folder, {
        list: async () => ({ names: [project.folder], projects: [shelf], unreadable: [] }),
        read: side.read,
      }),
  };
}

function pdfNamingWhatMadeIt(script: Script, options: PdfOptions): Uint8Array {
  return new TextEncoder().encode(JSON.stringify({ script, options }));
}

function contents(files: Map<string, string>, file: string) {
  return readDraft(files.get(file) ?? "");
}

describe("draft actions", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it.each<[string, DraftChange]>([
    ["Duplicate draft", { kind: "duplicate", name: "Rewrite" }],
    ["Restore as new draft", { kind: "restore", name: "Early", script: original }],
  ])(
    "%s draws an identity for its draft alone, leaving the project's and its cover",
    async (_, change) => {
      const { act, reopen } = desk();
      drawIdentities(inOrder(IDENTITY_SHOWING.forest));
      await act(change);
      const project = (await reopen()).opening?.place?.project;
      if (!project) throw new Error("Expected the new draft to open");
      expect(project.info.id).toBe("legacy:Salt Line");
      expect(project.info.drafts.map(({ id }) => id)).toEqual([
        "legacy:Salt Line/drafts/First Draft.tir",
        IDENTITY_SHOWING.forest,
      ]);
      expect(coverOf(project.info, project.folder)).toBe("road");
    },
  );

  it("duplicates the unsaved scene and title page, then keeps edits separate", async () => {
    const { act, edit, files, reopen, saver } = desk();
    const revised = { ...titlePage, contact: "Ada Shaw\nada@example.test" };
    const atDuplication = { titlePage: revised, elements: scene("EXT. FLOODED HARBOUR - NIGHT") };
    edit("EXT. FLOODED HARBOUR - NIGHT");
    saver.editTitlePage(revised);
    await act({ kind: "duplicate", name: "Rewrite" });
    expect((await reopen()).opening).toMatchObject({
      place: { file: REWRITE },
      script: atDuplication,
    });
    expect(contents(files, FIRST)).toEqual({ ok: true, script: atDuplication });

    edit("INT. TIDE STATION - MORNING");
    const copyTitle = { ...revised, showDraftDate: false };
    saver.editTitlePage(copyTitle);
    await act({ kind: "switch", file: FIRST });
    expect(saver.snapshot()).toEqual(atDuplication);
    expect((await reopen()).opening?.place?.file).toBe(FIRST);

    edit("EXT. PIER - NIGHT");
    await act({ kind: "switch", file: REWRITE });
    expect(saver.snapshot()).toEqual({
      titlePage: copyTitle,
      elements: scene("INT. TIDE STATION - MORNING"),
    });
    expect(contents(files, FIRST)).toEqual({
      ok: true,
      script: { titlePage: revised, elements: scene("EXT. PIER - NIGHT") },
    });
  });

  it("copies bookmarks and notes once into a duplicate along with the text", async () => {
    const { act, files, reopen, show } = desk();
    const bookmarked: Script = {
      titlePage,
      elements: scene("EXT. HARBOUR - DAY"),
      annotations: {
        list: [
          { id: "b1", kind: "bookmark" },
          { id: "n1", kind: "note", text: "Quartz private" },
        ],
        anchors: [
          [
            [5, 12, "b1"],
            [5, 12, "n1"],
          ],
        ],
      },
    };
    show(bookmarked);
    await act({ kind: "duplicate", name: "Rewrite" });
    expect(contents(files, REWRITE)).toEqual({ ok: true, script: bookmarked });
    expect(contents(files, FIRST)).toEqual({ ok: true, script: bookmarked });
    expect((await reopen()).opening?.script).toEqual(bookmarked);
  });

  it("does not duplicate a draft that cannot be saved", async () => {
    const { act, edit, fail, files, messages, saver } = desk();
    fail.save = true;
    edit("INT. UNSAVED ROOM - NIGHT");
    await act({ kind: "duplicate", name: "Rewrite" });
    expect(files.has(REWRITE)).toBe(false);
    expect(saver.where?.file).toBe(FIRST);
    expect(saver.snapshot().elements).toEqual(scene("INT. UNSAVED ROOM - NIGHT"));
    expect(messages[0]).toBe(
      "Tir could not save “First Draft”: Disk full. The draft on screen stays; Tir did not duplicate “First Draft”.",
    );
  });

  it("restores a version as a new active draft of its own, saving the draft on screen first, then keeps changes to each separate", async () => {
    const { act, edit, files, copies, reopen, saver } = desk();
    const RESTORED = "First Draft (from Dec 14).tir";
    const version: Script = {
      titlePage: { ...titlePage, title: "Salt Line (early)", contact: "Ada Shaw" },
      elements: scene("INT. OLD HARBOUR - DAY"),
    };
    edit("EXT. FLOODED HARBOUR - NIGHT");
    await act({ kind: "restore", name: "First Draft (from Dec 14)", script: version });
    const unsavedThen = { titlePage, elements: scene("EXT. FLOODED HARBOUR - NIGHT") };
    expect(contents(files, FIRST)).toEqual({ ok: true, script: unsavedThen });
    expect(files.get(RESTORED)).toBe(writeDraft(version));
    expect(copies.get(RESTORED)).toBe(writeFountain(version));
    const { opening } = await reopen();
    expect(opening).toMatchObject({ place: { file: RESTORED }, script: version });
    const drafts = opening?.place?.project.info.drafts ?? [];
    expect(drafts.map(({ name, file }) => [name, file])).toEqual([
      ["First Draft", FIRST],
      ["First Draft (from Dec 14)", RESTORED],
    ]);
    const [originalId, restoredId] = drafts.map(({ id }) => id);
    expect(restoredId).toMatch(/^[0-9a-f]{32}$/);
    expect(restoredId).not.toBe(originalId);

    edit("INT. TIDE STATION - MORNING");
    await act({ kind: "switch", file: FIRST });
    expect(saver.snapshot()).toEqual(unsavedThen);
    edit("EXT. PIER - NIGHT");
    await act({ kind: "switch", file: RESTORED });
    expect(saver.snapshot()).toEqual({
      titlePage: version.titlePage,
      elements: scene("INT. TIDE STATION - MORNING"),
    });
    expect(contents(files, FIRST)).toEqual({
      ok: true,
      script: { titlePage, elements: scene("EXT. PIER - NIGHT") },
    });
  });

  it("brings back the bookmarks a version had when it is restored as a new draft", async () => {
    const { act, files, saver } = desk();
    const version: Script = {
      titlePage,
      elements: scene("INT. OLD HARBOUR - DAY"),
      annotations: {
        list: [
          { id: "b1", kind: "bookmark" },
          { id: "b2", kind: "bookmark", detached: "pier" },
        ],
        anchors: [[[4, 7, "b1"]]],
      },
    };
    await act({ kind: "restore", name: "First Draft (from Dec 14)", script: version });
    expect(contents(files, "First Draft (from Dec 14).tir")).toEqual({ ok: true, script: version });
    expect(saver.snapshot()).toEqual(version);
  });

  it("does not restore if the draft on screen cannot be saved", async () => {
    const { act, edit, fail, files, messages, saver } = desk();
    fail.save = true;
    edit("INT. UNSAVED ROOM - NIGHT");
    const outcome = await act({ kind: "restore", name: "Early", script: original });
    expect(outcome).toBeNull();
    expect([...files.keys()]).toEqual([FIRST]);
    expect(invoke).not.toHaveBeenCalled();
    expect(saver.where?.file).toBe(FIRST);
    expect(saver.snapshot().elements).toEqual(scene("INT. UNSAVED ROOM - NIGHT"));
    expect(messages).toEqual([
      "Tir could not save “First Draft”: Disk full. The draft on screen stays; Tir did not restore this version.",
    ]);
  });

  it.each([
    ["the project changed elsewhere", "changed", "“Salt Line” changed since Tir last read it."],
    ["the draft cannot be written", "other", "Permission denied (os error 13)"],
  ])("says so and stays on the draft when %s", async (_, kind, message) => {
    const { act, edit, fail, files, messages, reopen, saver } = desk();
    fail.create = { kind, message };
    edit("EXT. FLOODED HARBOUR - NIGHT");
    const outcome = await act({ kind: "restore", name: "Early", script: original });
    expect(outcome).toBeNull();
    expect(invoke).toHaveBeenCalledTimes(1);
    expect([...files.keys()]).toEqual([FIRST]);
    expect(saver.where?.file).toBe(FIRST);
    expect((await reopen()).opening?.place?.project.info.drafts).toHaveLength(1);
    expect(messages).toEqual([`Tir could not restore this version: ${message}`]);
  });

  it.each([
    {
      format: "Fountain",
      kind: "exportFountain",
      extension: "fountain",
      read: readFountain,
      heading: "EXT. FLOODED HARBOUR - NIGHT",
    },
    {
      format: "Final Draft",
      kind: "exportFdx",
      extension: "fdx",
      read: readFdx,
      heading: "ext. flooded harbour - night",
    },
  ] as const)(
    "exports $format from the draft on screen even if saving fails",
    async ({ kind, extension, read, heading }) => {
      const { exportAs, asked, edit, exports, fail, files, messages, saver, shown } = desk();
      const revised = { ...titlePage, contact: "Ada Shaw\nada@example.test" };
      fail.save = true;
      edit("ext. flooded harbour - night");
      saver.editTitlePage(revised);
      await exportAs({ kind });
      const [exported] = exports;
      if (!exported) throw new Error("Expected an export");
      expect(exported.name).toBe("Salt-Line");
      expect(shown).toEqual([`~/Downloads/Salt-Line.${extension}`]);
      expect(read(exported.text)).toEqual({
        script: { titlePage: revised, elements: scene(heading) },
        leftOut: [],
      });
      expect(contents(files, FIRST)).toEqual({ ok: true, script: original });
      expect(asked).toEqual([]);
      expect(messages).toEqual([]);
    },
  );

  it.each<[string, DraftExport]>([
    ["an FDX", { kind: "exportFdx" }],
    ["a PDF", { kind: "exportPdf", script: { titlePage, elements: [] }, titlePage: "standard" }],
  ])("says why %s could not be written, going nowhere", async (_, action) => {
    const { exportAs, fail, messages, refusals, shown } = desk();
    fail.export = true;
    expect(await exportAs(action)).toBeNull();
    expect(messages).toEqual(["Tir could not export “First Draft”: The folder is read-only."]);
    expect(refusals).toEqual([]);
    expect(shown).toEqual([]);
  });

  it("says what a Fountain file would leave out, and exports only if the writer goes on", async () => {
    const { exportAs, answer, asked, exports, saver, shown } = desk();
    saver.editTitlePage({ ...titlePage, contact: "Ada Shaw\n\nada@example.test" });
    answer.yes = false;
    await exportAs({ kind: "exportFountain" });
    expect(exports).toEqual([]);
    expect(shown).toEqual([]);
    expect(asked).toHaveLength(1);
    expect(asked[0]).toMatch(/^Fountain cannot hold all of “First Draft” \[Export Fountain\]: /);
    expect(asked[0]).toContain("• Title page, Contact: an empty line");

    answer.yes = true;
    await exportAs({ kind: "exportFountain" });
    const [exported] = exports;
    expect(readFountain(exported?.text ?? "").script.titlePage.contact).toBe(
      "Ada Shaw\nada@example.test",
    );
  });

  it("exports a PDF of the script its options checked, with the title page as chosen, even if saving fails", async () => {
    const { exportAs, edit, fail, pdfs, saver } = desk();
    const revised = { ...titlePage, contact: "Ada Shaw\nada@example.test" };
    fail.save = true;
    edit("EXT. FLOODED HARBOUR - NIGHT");
    saver.editTitlePage(revised);
    const checked = saver.snapshot();
    edit("INT. TIDE STATION - MORNING");
    const choices = ["standard", "titleOnly", "none"] as const;
    for (const titlePage of choices) {
      await exportAs({ kind: "exportPdf", script: checked, titlePage });
    }
    const script = { titlePage: revised, elements: scene("EXT. FLOODED HARBOUR - NIGHT") };
    expect(pdfs).toEqual(
      choices.map((choice) => ({ name: "Salt-Line", script, options: { titlePage: choice } })),
    );
  });

  it("writes no PDF it cannot print faithfully, though its options only warned of formatting, and goes where the writer chooses", async () => {
    const { exportAs, messages, pdfs, printing, refusals, shown } = desk();
    servingFonts();
    printing.faithfully = true;
    const script: Script = {
      titlePage,
      elements: [
        ...scene("EXT. HARBOUR - DAY"),
        { type: "character", text: "MARA" },
        { type: "action", text: "A sign reads Ζωή." },
      ],
    };
    expect(checkFormatting(script.elements)).toEqual([{ kind: "cueWithoutDialogue", index: 1 }]);
    expect(await exportAs({ kind: "exportPdf", script, titlePage: "standard" })).toEqual({
      element: 2,
      from: 13,
      to: 16,
    });
    expect(pdfs).toEqual([]);
    expect(shown).toEqual([]);
    expect(messages).toEqual([]);
    expect(refusals).toEqual([
      {
        name: "First Draft",
        refusal: {
          listed: [
            {
              text: expect.stringContaining("has no “Ζ” (U+0396)"),
              place: { element: 2, from: 13, to: 16 },
            },
          ],
          unlisted: 0,
        },
      },
    ]);
  });

  it("neither switches nor deletes when the other draft cannot be read", async () => {
    const { act, files, messages, reopen, saver } = desk();
    await act({ kind: "duplicate", name: "Rewrite" });
    files.set(FIRST, "{damaged draft");
    await act({ kind: "switch", file: FIRST });
    await act({ kind: "delete" });
    expect(saver.where?.file).toBe(REWRITE);
    expect((await reopen()).opening?.place?.file).toBe(REWRITE);
    expect(contents(files, REWRITE)).toEqual({ ok: true, script: original });
    const damaged = readDraft("{damaged draft");
    if (damaged.ok) throw new Error("Expected a damaged draft");
    const unread = `“First Draft” could not be read. ${damaged.error}`;
    expect(messages).toEqual([
      `Tir could not switch drafts: ${unread}`,
      `Tir could not delete “Rewrite”: ${unread}`,
    ]);
  });

  it("renames the draft on screen and saves it to its new file", async () => {
    const { act, activateElsewhere, edit, files, saver } = desk();
    await act({ kind: "duplicate", name: "Rewrite" });
    activateElsewhere(FIRST);
    await act({ kind: "rename", name: "Polish" });
    expect(saver.where?.file).toBe("Polish.tir");
    edit("INT. BOATHOUSE - DAWN");
    expect(await saver.settle()).toBe(true);
    expect([...files.keys()].sort()).toEqual([FIRST, "Polish.tir"]);
    expect(contents(files, "Polish.tir")).toEqual({
      ok: true,
      script: { titlePage, elements: scene("INT. BOATHOUSE - DAWN") },
    });
    expect(contents(files, FIRST)).toEqual({ ok: true, script: original });
  });

  it("continues saving to the published draft after an interrupted rename", async () => {
    const { act, edit, fail, files, reopen, saver } = desk();
    fail.rename = true;
    expect(await act({ kind: "rename", name: "first draft" })).toMatchObject({
      moved: { file: "Tir rename.tir" },
      warning: "The rename was interrupted.",
    });
    edit("INT. BOATHOUSE - DAWN");
    expect(await saver.settle()).toBe(true);
    expect((await reopen()).opening).toMatchObject({
      place: { file: "Tir rename.tir" },
      script: { elements: scene("INT. BOATHOUSE - DAWN") },
    });
    fail.rename = false;
    await act({ kind: "rename", name: "first draft" });
    expect([...files.keys()]).toEqual(["first draft.tir"]);
    expect(contents(files, "first draft.tir")).toMatchObject({
      script: { elements: scene("INT. BOATHOUSE - DAWN") },
    });
  });

  it("deletes only the draft on screen, then shows the one before it, and never the last", async () => {
    const { act, edit, files, reopen, saver } = desk();
    await act({ kind: "duplicate", name: "Rewrite" });
    edit("INT. BOATHOUSE - DAWN");
    await act({ kind: "delete" });
    expect([...files.keys()]).toEqual([FIRST]);
    expect(saver.where?.file).toBe(FIRST);
    expect(saver.snapshot()).toEqual(original);
    expect((await reopen()).opening?.place?.file).toBe(FIRST);

    expect(await act({ kind: "delete" })).toBeNull();
    expect(contents(files, FIRST)).toEqual({ ok: true, script: original });
  });
});
