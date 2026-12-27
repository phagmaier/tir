// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { writeDraft } from "../core/draft-file.ts";
import { newTitlePage, type Script } from "../core/model.ts";
import { DEFAULT_SETTINGS, writeSettings } from "../core/settings.ts";
import { UPDATED } from "./backup.ts";
import type { Arrival, Plan } from "./combining.ts";
import { listedProject } from "./fixtures/projects.ts";
import { type Launch, launch, tellAtLaunch } from "./launch.ts";

const { invoke } = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock("@tauri-apps/api/core", () => ({ invoke }));

afterEach(() => {
  vi.restoreAllMocks();
  invoke.mockReset();
});

const harbour: Script = {
  titlePage: newTitlePage(),
  elements: [{ type: "sceneHeading", text: "INT. HARBOUR OFFICE - NIGHT" }],
};
const SALT_LINE = "Salt Line";
const SALT_LINE_COPY = "Salt Line (from laptop, Mar 2)";

const listed = (folder: string) => {
  const { text, files, edited, version } = listedProject(folder, { version: "1" });
  return { folder, text, problem: null, files, edited, version };
};

const UNFINISHED: Plan = {
  ours: "a".repeat(40),
  theirs: "b".repeat(40),
  writes: [],
  notes: {
    clashes: [
      {
        kind: "project",
        folder: SALT_LINE,
        file: null,
        name: SALT_LINE,
        copyFolder: SALT_LINE_COPY,
        copyFile: null,
        copyName: SALT_LINE_COPY,
      },
    ],
    renames: [],
  },
};

type Answers = Record<string, (args: unknown) => unknown>;

function rust(answers: Answers) {
  vi.spyOn(console, "error").mockImplementation(() => {});
  const asked: [string, unknown][] = [];
  const all: Answers = {
    read_settings: () => writeSettings({ ...DEFAULT_SETTINGS, project: SALT_LINE }),
    recover_inbound: () => null,
    describe_divergence: () => ({ result: "upToDate" }),
    list_library: () => ({
      names: [SALT_LINE, SALT_LINE_COPY],
      projects: [listed(SALT_LINE), listed(SALT_LINE_COPY)],
    }),
    open_draft: () => writeDraft(harbour),
    ...answers,
  };
  invoke.mockImplementation(async (command: string, args: unknown) => {
    asked.push([command, args]);
    const answer = all[command];
    if (!answer) throw new Error(`Nothing answers ${command}`);
    return answer(args);
  });
  return { asked: () => asked.map(([command]) => command), args: asked };
}

const opened = ({ opening }: Launch) => opening?.place?.project.folder;

describe("launching", () => {
  it("opens a development fixture by name, asking nothing of the library or GitHub", async () => {
    const { asked } = rust({});
    history.replaceState(null, "", "?fixture=spike");
    try {
      const launched = await launch();
      expect(asked()).toEqual(["read_settings"]);
      expect(launched.opening?.place).toBeNull();
      expect(launched.opening?.script.elements.length).toBeGreaterThan(1000);
      expect(launched.brought).toBeNull();
      expect(launched.problem).toBeNull();
    } finally {
      history.replaceState(null, "", "/");
    }
  });

  it("opens the project last shown without waiting for GitHub, once interrupted work is settled", async () => {
    const { asked } = rust({});
    const launched = await launch();
    expect(opened(launched)).toBe(SALT_LINE);
    expect(launched.opening?.script).toEqual(harbour);
    expect(launched.settings.project).toBe(SALT_LINE);
    expect(launched.brought).toBeNull();
    expect(asked()).toEqual([
      "read_settings",
      "recover_inbound",
      "describe_divergence",
      "list_library",
      "open_draft",
    ]);
  });

  it("shows the saved theme and interface text before settling interrupted work", async () => {
    let shownWhileSettling: Partial<DOMStringMap> = {};
    rust({
      read_settings: () =>
        writeSettings({
          ...DEFAULT_SETTINGS,
          theme: "light",
          interfaceText: "larger",
          project: SALT_LINE,
        }),
      recover_inbound: () => {
        shownWhileSettling = { ...document.documentElement.dataset };
        return null;
      },
    });
    try {
      await launch();
      expect(shownWhileSettling).toEqual({ theme: "light", interfaceText: "larger" });
    } finally {
      delete document.documentElement.dataset.theme;
      delete document.documentElement.dataset.interfaceText;
    }
  });

  it("brings in what Tir fetched before it last closed, then opens, keeping no draft back", async () => {
    const changes = [{ path: "Tide Line/project.json", before: null, after: "c".repeat(40) }];
    const { asked, args } = rust({
      describe_divergence: () => ({ result: "behind" }),
      bring_in: () => ({ result: "updated", changes, moves: [] }),
    });
    const launched = await launch();
    expect(asked().indexOf("bring_in")).toBeLessThan(asked().indexOf("list_library"));
    expect(launched.brought).toEqual({ changes, moves: [], notes: null });
    expect(args.find(([command]) => command === "bring_in")?.[1]).toEqual({
      keep: { kind: "nothing" },
    });
  });

  it("finishes an interrupted combination before reading the library, then opens the copy it made of the project last shown", async () => {
    const { asked, args } = rust({
      describe_divergence: () => ({ result: "unfinished", plan: UNFINISHED }),
      combine: () => ({ result: "combined", changes: [] }),
    });
    const launched = await launch();
    expect(asked().indexOf("combine")).toBeLessThan(asked().indexOf("list_library"));
    expect(opened(launched)).toBe(SALT_LINE_COPY);
    expect(launched.brought?.notes).toEqual(UNFINISHED.notes);
    expect(args.find(([command]) => command === "combine")?.[1]).toEqual({ plan: UNFINISHED });
  });

  it("finishes an interrupted fast-forward before reading the library", async () => {
    const changes = [{ path: "dictionary.txt", before: null, after: "c".repeat(40) }];
    const { asked } = rust({
      recover_inbound: () => ({ result: "updated", changes, moves: [] }),
    });
    const launched = await launch();
    expect(launched.brought).toEqual({ changes, moves: [], notes: null });
    expect(asked()).toEqual(["read_settings", "recover_inbound", "list_library", "open_draft"]);
    expect(opened(launched)).toBe(SALT_LINE);
  });

  it("looks for nothing more to bring in when recovery failed", async () => {
    const { asked } = rust({
      recover_inbound: () => ({ result: "failed", reason: "The journal is unreadable." }),
    });
    const launched = await launch();
    expect(launched.brought).toBeNull();
    expect(asked()).toEqual(["read_settings", "recover_inbound", "list_library", "open_draft"]);
    expect(opened(launched)).toBe(SALT_LINE);
  });

  it("opens the project last shown when bringing changes in fails", async () => {
    rust({
      describe_divergence: () => {
        throw new Error("Git is not installed.");
      },
    });
    const launched = await launch();
    expect(launched.brought).toBeNull();
    expect(opened(launched)).toBe(SALT_LINE);
    expect(console.error).toHaveBeenCalledWith(
      "Tir could not bring in changes at launch:",
      new Error("Git is not installed."),
    );
  });
});

describe("telling the writer at launch", () => {
  const settings = DEFAULT_SETTINGS;
  const arrival = (changes: Arrival["changes"], notes: Arrival["notes"] = null): Arrival => ({
    changes,
    moves: [],
    notes,
  });

  function told(launched: Omit<Launch, "settings" | "opening">) {
    const heard: string[] = [];
    tellAtLaunch(
      { settings, opening: null, ...launched },
      async (title) => {
        heard.push(`tell: ${title}`);
      },
      (text) => heard.push(`toast: ${text}`),
    );
    return heard;
  }

  it("tells why the last project could not open", () => {
    const problem = { title: "Tir could not open “Salt Line”", message: "Unreadable." };
    expect(told({ problem, brought: null })).toEqual([`tell: ${problem.title}`]);
  });

  it("tells what combining kept, rather than that the library was updated", () => {
    const brought = arrival([{ path: "a", before: null, after: "b" }], UNFINISHED.notes);
    expect(told({ problem: null, brought })).toEqual(["tell: Both versions kept"]);
  });

  it("says the library was updated when changes came in", () => {
    const brought = arrival([{ path: "a", before: null, after: "b" }]);
    expect(told({ problem: null, brought })).toEqual([`toast: ${UPDATED}`]);
  });

  it("tells why the last project could not open before what came in", () => {
    const problem = { title: "Tir could not open “Salt Line”", message: "Unreadable." };
    const changes = [{ path: "a", before: null, after: "b" }];
    expect(told({ problem, brought: arrival(changes, UNFINISHED.notes) })).toEqual([
      `tell: ${problem.title}`,
      "tell: Both versions kept",
    ]);
    expect(told({ problem, brought: arrival(changes) })).toEqual([
      `tell: ${problem.title}`,
      `toast: ${UPDATED}`,
    ]);
  });

  it("says nothing when nothing came in", () => {
    expect(told({ problem: null, brought: arrival([]) })).toEqual([]);
    expect(told({ problem: null, brought: null })).toEqual([]);
  });
});
