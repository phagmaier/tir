// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { writeDraft } from "../core/draft-file.ts";
import { newTitlePage, type Script } from "../core/model.ts";
import { DICTIONARY, draftPath, manifestPath, withActiveDraft } from "../core/project-file.ts";
import { type BackupStatus, type Change, NOT_CONNECTED } from "./backup.ts";
import { draftTexts } from "./draft-texts.ts";
import { toDocument } from "./editor-model.ts";
import type { Fate } from "./fate.ts";
import { listedProject, withDrafts } from "./fixtures/projects.ts";
import { flush, settled } from "./fixtures/waits.ts";
import type { Library } from "./library.ts";
import type { Opening } from "./opening.ts";
import { type Place, Saver } from "./saving.ts";
import { type ArrivalSide, SyncWiring, type SyncWiringSide, showArrival } from "./sync-wiring.ts";

const { invoke } = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock("@tauri-apps/api/core", () => ({ invoke }));

afterEach(() => {
  vi.restoreAllMocks();
  invoke.mockReset();
  document.body.replaceChildren();
});

const FIRST = "First Draft.tir";
const REWRITE = "Rewrite.tir";
const ELSEWHERE = "Tir could not find";

const DRAFTS = [FIRST, REWRITE];
const salt = listedProject("Salt Line", { files: DRAFTS });
const saltRenamed = listedProject("Salt Line", {
  files: DRAFTS,
  info: withDrafts("Salt Line Revised", DRAFTS),
});
const tide = listedProject("Tide Line", { files: DRAFTS });
const onSalt: Place = { project: salt, file: FIRST };
const harbour: Script = {
  titlePage: newTitlePage(),
  elements: [{ type: "sceneHeading", text: "INT. HARBOUR OFFICE - NIGHT" }],
};
const changed = (path: string): Change => ({ path, before: "a".repeat(40), after: "b".repeat(40) });

function arriving({
  unsaved = false,
  library = [saltRenamed, tide],
  text = writeDraft(harbour),
} = {}) {
  const heard: string[] = [];
  const shown: Opening[] = [];
  const followed: Place[] = [];
  const saver = { where: onSalt as Place | null, unsaved };
  let refreshed: () => Promise<void> = async () => {};
  const side: ArrivalSide = {
    saver,
    tell: async (title, message) => {
      heard.push(`tell: ${title}: ${message}`);
    },
    list: async (): Promise<Library> => ({
      names: library.map(({ folder }) => folder),
      projects: library,
      unreadable: [],
    }),
    open: async (from, file) => {
      heard.push(`open ${from.folder}/${file}`);
      return text;
    },
    follow: (place) => {
      heard.push("follow");
      followed.push(place);
    },
    replace: (opening) => {
      heard.push("replace");
      shown.push(opening);
    },
    closeToProjects: () => heard.push("projects"),
    notRebound: (place) => heard.push(`not rebound ${place === onSalt}`),
    filesChanged: vi.fn(),
    relist: () => heard.push("relist"),
    refreshDictionary: () => {
      heard.push("dictionary");
      return refreshed();
    },
  };
  const failRefresh = (reason: string) => {
    refreshed = async () => {
      throw new Error(reason);
    };
  };
  return { side, saver, heard, shown, followed, failRefresh };
}

describe("what came in for the draft on screen", () => {
  it("follows the draft's project when only its project file changed", async () => {
    const { side, heard, followed } = arriving();
    await showArrival([changed(manifestPath("Salt Line"))], { kind: "same" }, side);
    expect(followed).toEqual([{ project: saltRenamed, file: FIRST }]);
    expect(heard).toEqual(["follow", "relist"]);
  });

  it("leaves the draft as it is when nothing of its project changed", async () => {
    const { side, heard } = arriving();
    await showArrival([changed(manifestPath("Tide Line"))], { kind: "same" }, side);
    expect(heard).toEqual(["relist"]);
  });

  it("shows the other computer's version where it now is", async () => {
    const { side, heard, shown } = arriving();
    const fate: Fate = { kind: "changed", at: { folder: "Tide Line", file: REWRITE } };
    await showArrival([changed(draftPath("Tide Line", REWRITE))], fate, side);
    expect(shown).toEqual([
      { script: harbour, place: { project: tide, file: REWRITE }, name: "Tide Line" },
    ]);
    expect(heard).toEqual(["open Tide Line/Rewrite.tir", "replace", "relist"]);
  });

  it("shows the other computer's version in its place when it stayed there", async () => {
    const { side, shown } = arriving();
    await showArrival([changed(draftPath("Salt Line", FIRST))], { kind: "changed" }, side);
    expect(shown[0]?.place).toEqual({ project: saltRenamed, file: FIRST });
    expect(shown[0]?.name).toBe("Salt Line Revised");
  });

  it.each(["moved", "copied"] as const)(
    "keeps the draft on screen, now %s elsewhere, once Tir has read it there",
    async (kind) => {
      const { side, heard, followed } = arriving();
      await showArrival([], { kind, folder: "Tide Line", file: REWRITE }, side);
      expect(heard).toEqual(["open Tide Line/Rewrite.tir", "follow", "relist"]);
      expect(followed).toEqual([{ project: tide, file: REWRITE }]);
    },
  );

  it("closes the deleted draft to the Projects screen", async () => {
    const { side, heard } = arriving();
    await showArrival([], { kind: "deleted", project: false }, side);
    expect(heard).toEqual(["projects", "relist"]);
  });

  it("does nothing with no draft on screen, or no fate for it", async () => {
    const { side, saver, heard } = arriving();
    await showArrival([changed(manifestPath("Salt Line"))], null, side);
    saver.where = null;
    await showArrival([], { kind: "deleted", project: false }, side);
    expect(heard).toEqual(["relist", "relist"]);
  });

  it("closes a saved draft it cannot rebind, which then takes no saves", async () => {
    const { side, heard } = arriving({ library: [tide] });
    const showing = showArrival([changed(manifestPath("Salt Line"))], { kind: "same" }, side);
    await expect(showing).rejects.toThrow(`${ELSEWHERE} “${FIRST}” in the project at “Salt Line”.`);
    expect(heard).toEqual(["not rebound true", "projects", "relist"]);
  });

  it("keeps unsaved edits it cannot rebind on screen, saying how to keep them", async () => {
    const { side, heard } = arriving({ unsaved: true, text: "not a draft" });
    const fate: Fate = { kind: "changed" };
    const showing = showArrival([changed(draftPath("Salt Line", FIRST))], fate, side);
    await expect(showing).rejects.toThrow(
      /\n\nThe draft on screen could not be rebound\. To keep your edits, choose Export Final Draft in the Export menu\.$/,
    );
    expect(heard).toEqual(["open Salt Line/First Draft.tir", "not rebound true", "relist"]);
  });

  it("closes a draft its project no longer lists", async () => {
    const { side, heard } = arriving({
      library: [{ ...saltRenamed, info: { ...saltRenamed.info, drafts: [] } }],
    });
    const showing = showArrival([changed(manifestPath("Salt Line"))], { kind: "same" }, side);
    await expect(showing).rejects.toThrow(`${ELSEWHERE} “${FIRST}” in the project at “Salt Line”.`);
    expect(heard).toEqual(["not rebound true", "projects", "relist"]);
  });

  it("leaves another draft that came on screen meanwhile alone", async () => {
    const { side, saver, heard } = arriving({ library: [] });
    const list = side.list;
    side.list = async () => {
      saver.where = { project: tide, file: FIRST };
      return list();
    };
    const showing = showArrival([], { kind: "moved", folder: "Tide Line", file: FIRST }, side);
    await expect(showing).rejects.toThrow(ELSEWHERE);
    expect(heard).toEqual(["relist"]);
  });

  it("reads the dictionary afresh when it came in, telling the writer when it cannot", async () => {
    const { side, heard, failRefresh } = arriving();
    await showArrival([changed(DICTIONARY)], null, side);
    expect(heard).toEqual(["relist", "dictionary"]);
    failRefresh("The dictionary is unreadable.");
    await showArrival([changed(DICTIONARY)], null, side);
    await flush();
    expect(heard.at(-1)).toBe(
      "tell: Tir could not refresh the dictionary: The dictionary is unreadable.",
    );
  });
});

const behind = (version: number) => ({
  ...NOT_CONNECTED,
  state: "behind" as const,
  remote: "git@github.com:you/screenplays.git",
  incoming: [draftPath("Salt Line", FIRST)],
  version,
});

const cleanSaver: SyncWiringSide["saver"] = {
  where: onSalt,
  unsaved: false,
  edits: 0,
  settleReportingFailure: async () => true,
  holdSaves: async () => () => {},
};

function withRealSaver() {
  const written: string[] = [];
  const saver = new Saver(
    {
      texts: async (script) => draftTexts(script),
      write: async (_, { draft }) => {
        written.push(draft);
      },
      reconcileCopy: async () => {},
      create: async () => onSalt,
    },
    { state: () => {}, shown: () => {}, failed: () => {}, placed: () => {} },
  );
  return { saver, written };
}

function syncing(
  incoming = [draftPath("Salt Line", FIRST)],
  saver = cleanSaver,
  arrival = arriving(),
) {
  const heard: string[] = [];
  let status: BackupStatus = { ...behind(1), incoming };
  const state = { dialogOpen: false, inView: true };
  const backup = {
    get status() {
      heard.push("status read");
      return status;
    },
    showBringingIn: (on: boolean) => {
      const load = document.querySelector<HTMLButtonElement>("#sync-banner button");
      heard.push(`indicator updating ${on}, Load ${load?.disabled ? "waits" : "ready"}`);
    },
    askAgain: async () => {
      heard.push("asked again");
      status = { ...behind(2), state: "backedUp", incoming: [] };
    },
  };
  const side: SyncWiringSide = {
    saver:
      saver === cleanSaver
        ? { ...cleanSaver, holdSaves: async () => () => heard.push("saves released") }
        : saver,
    backup,
    arrival: arrival.side,
    tell: async (title) => {
      heard.push(`tell: ${title}`);
    },
    toast: (text) => heard.push(`toast: ${text}`),
    inView: () => state.inView,
    busy: () => false,
    dialogOpen: () => state.dialogOpen,
    focusWritingWindow: () => heard.push("focus"),
    exclusive: (task) => task(),
    syncing: (on) => heard.push(`window syncing ${on}`),
    hold: (on) => heard.push(`hold ${on}`),
  };
  invoke.mockImplementation(async (command: string, args: unknown) => {
    heard.push(`rust: ${command} ${JSON.stringify(args ?? null)}`);
    if (command === "bring_in") {
      return { result: "updated", changes: incoming.map(changed), moves: [] };
    }
    return null;
  });
  const wiring = new SyncWiring(side);
  const load = wiring.banner.element.querySelector("button") as HTMLButtonElement;
  const answer = (next: BackupStatus) => {
    status = next;
  };
  return { wiring, heard, state, load, arrival, answer };
}

describe("sync in the window", () => {
  it("brings in the other computer's version with Load, holding the draft and saves meanwhile", async () => {
    const { heard, load, arrival } = syncing();
    load.click();
    await settled();
    const steps = heard.filter((step) => step !== "status read");
    expect(steps).toEqual([
      "window syncing true",
      "indicator updating true, Load waits",
      "hold true",
      'rust: bring_in {"keep":{"kind":"nothing"}}',
      "asked again",
      "toast: Updated with changes from your other computer.",
      "hold false",
      "saves released",
      "window syncing false",
      "indicator updating false, Load ready",
    ]);
    expect(arrival.heard).toEqual(["open Salt Line/First Draft.tir", "replace", "relist"]);
    expect(load.disabled).toBe(false);
  });

  it("asks Rust to keep the draft in view when the other computer's changes spare it", async () => {
    const { wiring, heard } = syncing([draftPath("Tide Line", FIRST)]);
    wiring.heard(behind(1));
    await settled();
    expect(heard).toContain(
      'rust: bring_in {"keep":{"kind":"draft","path":"Salt Line/drafts/First Draft.tir"}}',
    );
  });

  it("offers the other computer's version of the draft in view by its name", async () => {
    vi.spyOn(document, "hasFocus").mockReturnValue(true);
    const { wiring, heard } = syncing();
    wiring.heard(behind(1));
    await settled();
    expect(wiring.banner.element.hidden).toBe(false);
    expect(wiring.banner.element.textContent).toContain(
      "“First Draft” was changed on your other computer.",
    );
    expect(heard.some((step) => step.startsWith("rust: bring_in"))).toBe(false);
  });

  it("looks for changes once every handler of a closing dialog has run", async () => {
    const { heard } = syncing();
    const dialog = document.createElement("dialog");
    document.body.append(dialog);
    dialog.addEventListener("close", () => heard.push("dialog closed"));
    dialog.dispatchEvent(new Event("close"));
    expect(heard).toEqual(["dialog closed"]);
    await Promise.resolve();
    expect(heard[1]).toBe("status read");
  });

  it("gives focus back from a hidden banner, unless a dialog has it", () => {
    const { wiring, heard, state, load } = syncing();
    wiring.banner.show("Changed elsewhere.");
    load.focus();
    wiring.banner.show(null);
    expect(heard).toEqual(["focus"]);
    wiring.banner.show("Changed elsewhere.");
    load.focus();
    state.dialogOpen = true;
    wiring.banner.show(null);
    expect(heard).toEqual(["focus"]);
  });

  it("glances at GitHub when the window comes back, and arms launch at once", async () => {
    const { wiring, heard } = syncing();
    wiring.listen();
    expect(heard[0]).toBe("status read");
    dispatchEvent(new Event("focus"));
    expect(heard).toContain("rust: glance_at_github null");
  });

  it("keeps the draft launch opened when the other computer made another one active, writing nothing to it", async () => {
    vi.spyOn(document, "hasFocus").mockReturnValue(true);
    const { saver, written } = withRealSaver();
    const nowOnRewrite = {
      ...saltRenamed,
      info: withActiveDraft(saltRenamed.info, REWRITE),
    };
    const { wiring, heard, arrival, answer } = syncing(
      [manifestPath("Salt Line"), draftPath("Salt Line", REWRITE)],
      saver,
      arriving({ library: [nowOnRewrite, tide] }),
    );
    answer({ ...behind(1), state: "backedUp", checking: true, incoming: [] });
    saver.showOpened(onSalt, harbour, toDocument(harbour.elements));
    wiring.listen();
    answer({
      ...behind(2),
      incoming: [manifestPath("Salt Line"), draftPath("Salt Line", REWRITE)],
    });
    wiring.heard(behind(2));
    await settled();
    expect(heard).toContain(
      'rust: bring_in {"keep":{"kind":"draft","path":"Salt Line/drafts/First Draft.tir"}}',
    );
    expect(arrival.heard).toEqual(["follow", "relist"]);
    expect(arrival.followed).toEqual([{ project: nowOnRewrite, file: FIRST }]);
    expect(wiring.banner.element.hidden).toBe(true);
    expect(await saver.settle()).toBe(true);
    expect(written).toEqual([]);
  });

  it.each([
    ["not saved yet", false],
    ["saved already", true],
  ])(
    "offers Load for a draft edited before GitHub answers after launch, the edit %s, replacing nothing",
    async (_, saved) => {
      vi.spyOn(document, "hasFocus").mockReturnValue(true);
      const { saver, written } = withRealSaver();
      const { wiring, heard, arrival, answer } = syncing(undefined, saver);
      answer({ ...behind(1), state: "backedUp", checking: true, incoming: [] });
      saver.showOpened(onSalt, harbour, toDocument(harbour.elements));
      wiring.listen();
      const typed: Script = {
        ...harbour,
        elements: [{ type: "sceneHeading", text: "INT. HARBOUR OFFICE - DAWN" }],
      };
      saver.changed(toDocument(typed.elements));
      if (saved) await saver.settle();
      expect(saver.unsaved).toBe(!saved);
      answer(behind(2));
      wiring.heard(behind(2));
      await settled();
      expect(wiring.banner.element.hidden).toBe(false);
      expect(heard.some((step) => step.startsWith("rust: bring_in"))).toBe(false);
      expect(arrival.heard).toEqual([]);
      expect(saver.snapshot()).toEqual(typed);
      expect(await saver.settle()).toBe(true);
      expect(written).toEqual([writeDraft(typed)]);
    },
  );
});
