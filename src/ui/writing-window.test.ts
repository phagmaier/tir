// @vitest-environment happy-dom
import { undo } from "prosemirror-history";
import { TextSelection } from "prosemirror-state";
import { afterEach, describe, expect, it, vi } from "vitest";
import { readDraft, writeDraft } from "../core/draft-file.ts";
import { action, cue, dialogue, heading } from "../core/fixtures/scripts.ts";
import { type Annotations, newTitlePage, type Script } from "../core/model.ts";
import { type Overview, overviewOf } from "../core/overview.ts";
import { paginate } from "../core/paginate.ts";
import {
  PdfRefusal,
  type RefusedPlace,
  type ScriptRange,
  type TitleRange,
} from "../core/pdf-preflight.ts";
import type { Caret, Restored, ScriptPlace } from "../core/places.ts";
import { draftPath, manifestPath, withActiveDraft, withNewDraft } from "../core/project-file.ts";
import { ScriptMap } from "../core/script-map.ts";
import type { Coverage } from "./backup.ts";
import { addBookmark, addNote, removeAnnotation } from "./bookmarks.ts";
import { button } from "./dom.ts";
import {
  COULD_NOT_COMPARE,
  type ReturningToChange,
  type ShownComparison,
} from "./draft-comparison.ts";
import { COMPARE_WITH, DraftMenu, EARLIER_VERSIONS, type VersionList } from "./draft-menu.ts";
import { draftTexts } from "./draft-texts.ts";
import type { DraftChangeSide, DraftExportSide } from "./drafts.ts";
import { elementStart, textStart } from "./editor-harness.ts";
import { fromDocument, toDocument } from "./editor-model.ts";
import { ExportMenu } from "./export-menu.ts";
import { loadFontsWith } from "./fixtures/fonts.ts";
import { fromIndex } from "./fixtures/index-markup.ts";
import { pressKey, pressOnAButton } from "./fixtures/keys.ts";
import { inMountedEditors, laidOutEditor } from "./fixtures/mounted-editor.ts";
import { listedProject } from "./fixtures/projects.ts";
import { editing, inTemporaryLibrary } from "./fixtures/saving.ts";
import { painted, settled } from "./fixtures/waits.ts";
import { CommandError } from "./ipc.ts";
import type { Library } from "./library.ts";
import type { Opening } from "./opening.ts";
import type { Projects } from "./projects.ts";
import { PageCounter } from "./projects-list.ts";
import { ProjectsScreen } from "./projects-screen.ts";
import type { Place } from "./saving.ts";
import { SCREENPLAY_OVERVIEW } from "./screenplay-overview.ts";
import { sceneSidebar } from "./sidebar.ts";
import { TitlePageView } from "./title-page.ts";
import { COULD_NOT_SHOW, type PreviewedVersion, VersionPreview } from "./version-preview.ts";
import { CHANGED_SINCE_CHECKED, WritingWindow, type WritingWindowParts } from "./writing-window.ts";

vi.mock(import("../core/overview.ts"), { spy: true });

type LaidOut = ReturnType<typeof laidOutEditor>;

afterEach(() => {
  vi.restoreAllMocks();
  document.body.replaceChildren();
  scrollTo(0, 0);
});

const FIRST = "First Draft.tir";
const REWRITE = "Rewrite.tir";
const project = (folder: string, files = [FIRST, REWRITE]) => listedProject(folder, { files });
const salt = project("Salt Line");
const tide = project("Tide Line");
const onSalt: Place = { project: salt, file: FIRST };
const station: Script = {
  titlePage: { ...newTitlePage(), title: "Station" },
  elements: [{ type: "sceneHeading", text: "INT. STATION - NIGHT" }],
};
const dock: Script = {
  ...station,
  elements: [{ type: "sceneHeading", text: "int. dock - night" }],
};
const SIGN: ScriptRange = { element: 0, from: 4, to: 11 };
const CONTACT_MARK: TitleRange = { field: "contact", from: 5, to: 6 };
const shownCaret = ({ element, offset }: Caret) => `${element}:${offset}`;
const shownPlace = ({ caret, view }: Restored) =>
  `${shownCaret(caret)}${view ? ` from ${shownCaret(view.line)} panned ${view.pan}` : ""}`;
const tideOpening: Opening = {
  script: station,
  place: { project: tide, file: REWRITE },
  name: "Tide",
};

function windowWith(
  menus: Partial<
    Pick<
      WritingWindowParts,
      "draftMenu" | "exportMenu" | "editor" | "titlePage" | "preview" | "screen"
    >
  > = {},
) {
  const heard: string[] = [];
  const log = (step: string) => () => {
    heard.push(step);
  };
  const state = {
    titlePageShown: false,
    previewShown: false,
    version: writeDraft(station) as string | Error,
    other: writeDraft(dock) as string | Error,
    compared: null as ShownComparison | null,
    returning: undefined as ReturningToChange | undefined,
    screenShown: false,
    screenDialog: false,
    menuDialog: false,
    exportDialog: false,
    panelDialog: false,
    shortcutsOpen: false,
    saved: true,
    writable: true,
    reading: false,
    unchanged: true,
    chosen: null as RefusedPlace | null,
    previewed: null as PreviewedVersion | null,
    counted: null as Overview | null,
  };
  const doc = { size: 1 };
  let showsReading = (_reading: boolean) => {};
  const title = document.createElement("strong");
  const toProjects = document.createElement("button");
  const regions = [document.createElement("header"), document.createElement("main")];
  const script = document.createElement("textarea");
  document.body.append(title, toProjects, ...regions, script);
  const saver = {
    where: onSalt as Place | null,
    failure: "The disk is full." as string | null,
    settle: async () => {
      heard.push("saver settles");
      return state.saved;
    },
    snapshot: () => {
      heard.push("saver snapshot");
      return station;
    },
    stillShows: (script: Script) => script === station && state.unchanged,
    move: (place: Place) => heard.push(`saver moved to ${place.project.folder}/${place.file}`),
    show: (place: Place | null) => heard.push(`saver shows ${place ? place.file : "nothing"}`),
    showOpened: (place: Place) => heard.push(`saver opened ${place.project.folder}/${place.file}`),
  };
  const places = {
    kept: [] as string[],
    asked: [] as string[],
    restored: null as Restored | null,
    keep: ({ project, file }: Place, { texts, caret }: ScriptPlace) =>
      places.kept.push(`${project.folder}/${file} at ${shownCaret(caret)} in ${texts.join("|")}`),
    restoredFor: ({ project, file }: Place, texts: readonly string[]) => {
      places.asked.push(`${project.folder}/${file} in ${texts.join("|")}`);
      return places.restored;
    },
  };
  const parts = {
    places,
    editor: {
      view: {
        state: { doc },
        focus: () => {
          heard.push("editor focus");
          script.focus();
        },
      },
      map: new ScriptMap(station.elements, paginate(station.elements)),
      get reading() {
        return state.reading;
      },
      setWritable: (on: boolean) => {
        state.writable = on;
      },
      startReading: (show: (reading: boolean) => void) => {
        heard.push("editor starts reading");
        state.reading = true;
        showsReading = show;
        show(true);
      },
      stopReading: () => {
        if (!state.reading) return;
        heard.push("editor stops reading");
        state.reading = false;
        showsReading(false);
      },
      open: (elements: unknown, place?: Restored | null, annotations?: Annotations) =>
        heard.push(
          `editor opens ${JSON.stringify(elements)}${place ? ` at ${shownPlace(place)}` : ""}${
            annotations ? ` with ${JSON.stringify(annotations)}` : ""
          }`,
        ),
      restore: (place: Restored) => heard.push(`editor restores ${shownPlace(place)}`),
      place: (): ScriptPlace => ({
        texts: ["INT. STATION - NIGHT"],
        caret: { element: 0, offset: 5 },
      }),
      select: ({ element, from, to }: ScriptRange) => {
        heard.push(`editor selects ${element}:${from}-${to}`);
        return true;
      },
    },
    titlePage: {
      close: () => {
        heard.push("title page closes");
        const was = state.titlePageShown;
        state.titlePageShown = false;
        return was;
      },
      open: () => {
        heard.push("title page opens");
        state.titlePageShown = true;
      },
      focus: () => state.titlePageShown,
      select: ({ field, from, to }: TitleRange) => {
        heard.push(`title page selects ${field}:${from}-${to}`);
        state.titlePageShown = true;
        return true;
      },
      load: log("title page loads"),
      nameDraft: (name: string) => heard.push(`title page names ${name}`),
      nameProject: (name: string) => heard.push(`title page offers ${JSON.stringify(name)}`),
      setEditable: (on: boolean) => heard.push(`title page editable ${on}`),
    },
    preview: {
      open: (version: PreviewedVersion) => {
        heard.push(`preview shows ${version.label}: ${version.script.titlePage.title}`);
        state.previewShown = true;
        state.previewed = version;
      },
      compare: (comparison: ShownComparison, returning?: ReturningToChange) => {
        heard.push(`preview compares ${comparison.onScreen} with ${comparison.other}`);
        state.previewShown = true;
        state.compared = comparison;
        state.returning = returning;
      },
      overview: (overview: Overview) => {
        heard.push("preview shows the overview");
        state.previewShown = true;
        state.counted = overview;
      },
      dismissComparison: () => {
        if (state.compared) state.previewShown = false;
      },
      withdraw: log("preview withdrawn"),
      setEditable: (on: boolean) => heard.push(`preview editable ${on}`),
      close: () => {
        if (!state.previewShown) return false;
        heard.push("preview closes");
        state.previewShown = false;
        return true;
      },
      focus: () => {
        if (state.previewShown) heard.push("preview focus");
        return state.previewShown;
      },
    },
    findings: {
      goTo: (index: number) => {
        heard.push(`goes to finding ${index}`);
        return true;
      },
    },
    title,
    toProjects,
    regions,
    saver,
    desk: {
      set: ({ project }: { project: string | null }) => heard.push(`settings project ${project}`),
      showReading: (on: boolean) => heard.push(`desk shows ${on ? "reading" : "writing"}`),
    },
    draftMenu: {
      setPlace: (place: Place | null) => heard.push(`draft menu at ${place?.file ?? "nothing"}`),
      dismiss: log("draft menu dismissed"),
      withdraw: log("draft menu withdrawn"),
      get dialogOpen() {
        return state.menuDialog;
      },
    },
    exportMenu: {
      setPlace: (place: Place | null) => heard.push(`export menu at ${place?.file ?? "nothing"}`),
      dismiss: log("export menu dismissed"),
      withdraw: log("export menu withdrawn"),
      get dialogOpen() {
        return state.exportDialog;
      },
    },
    projects: { idle: async () => heard.push("projects idle") },
    screen: {
      get shown() {
        return state.screenShown;
      },
      get dialogOpen() {
        return state.screenDialog;
      },
      hide: (focus?: () => void) => {
        heard.push("screen hides");
        state.screenShown = false;
        focus?.();
      },
      show: async (saved: unknown) => {
        heard.push(`screen shows, saved ${JSON.stringify(saved)}`);
        state.screenShown = true;
      },
      focus: log("screen focus"),
      keepFocus: () => {},
      setEditable: (on: boolean) => heard.push(`screen editable ${on}`),
    },
    backupPanel: {
      get dialogOpen() {
        return state.panelDialog;
      },
      close: (refocus: boolean) => heard.push(`backup panel closes ${refocus}`),
    },
    shortcuts: {
      get open() {
        return state.shortcutsOpen;
      },
      toggle: () => {
        heard.push("shortcuts toggle");
        state.shortcutsOpen = !state.shortcutsOpen;
      },
    },
    ...menus,
  };
  const leftBehind = {
    rename: "Not synced." as string | null,
    delete: "Left behind." as string | null,
  };
  const created: string[] = [];
  const drafts: DraftChangeSide = {
    texts: async (script) => draftTexts(script),
    create: async (from, name, made) => {
      heard.push(`creates ${name}`);
      created.push(made.draft);
      const added = withNewDraft(from.info, { name }, from.files);
      return { ...from, info: withActiveDraft(added.project, added.file) };
    },
    read: async () => writeDraft(station),
    activate: async (from) => from,
    rename: async (from) => ({ project: from, file: REWRITE, warning: leftBehind.rename }),
    remove: async () => ({
      project: project("Salt Line", [REWRITE]),
      warning: leftBehind.delete,
    }),
    tell: async (title) => {
      heard.push(`draft tells ${title}`);
    },
  };
  const exports: Pick<DraftExportSide, "exportFdx" | "exported" | "pdf" | "refused" | "toast"> = {
    exportFdx: async (name) => {
      heard.push(`exported ${name}`);
      return { shown: `~/Downloads/${name}.fdx`, id: 0 };
    },
    exported: ({ shown }) => heard.push(`exported to ${shown}`),
    pdf: async () => {
      throw new PdfRefusal({ listed: [{ text: "Page 1: …", place: SIGN }], unlisted: 0 });
    },
    refused: async (name, refusal) => {
      heard.push(`refused ${name}: ${refusal.listed.map(({ text }) => text).join(" ")}`);
      return state.chosen;
    },
    toast: (text) => heard.push(`toast: ${text}`),
  };
  const writing = new WritingWindow(parts as unknown as WritingWindowParts, {
    drafts,
    exports: exports as DraftExportSide,
    tell: async (heading, message) => {
      heard.push(`tell: ${heading}: ${message}`);
    },
    readVersion: async (listing, index) => {
      heard.push(`reads version ${index} of listing ${listing}`);
      if (state.version instanceof Error) throw state.version;
      return state.version;
    },
    readOtherDraft: async ({ folder }, file) => {
      heard.push(`reads ${folder}/${file} without opening it`);
      if (state.other instanceof Error) throw state.other;
      return state.other;
    },
    lastSaved: () => ({ state: "saved" }),
    syncChanged: log("sync changed"),
    wakeSync: log("sync woken"),
  });
  const clear = () => heard.splice(0);
  return {
    writing,
    heard,
    state,
    saver,
    places,
    title,
    toProjects,
    regions,
    script,
    clear,
    leftBehind,
    created,
    drafts,
  };
}

function windowWithMenus(editor?: WritingWindowParts["editor"], preview?: VersionPreview) {
  const draftButton = button();
  const exportButton = button();
  document.body.append(draftButton, exportButton);
  const backupChecked = Promise.withResolvers<Coverage>();
  const lookups: PromiseWithResolvers<VersionList>[] = [];
  let shown: WritingWindow | null = null;
  const draftMenu = new DraftMenu(draftButton, {
    place: () => shown?.draftPlace() ?? null,
    list: async () => ({ names: [], projects: [], unreadable: [] }),
    versions: () => {
      const lookup = Promise.withResolvers<VersionList>();
      lookups.push(lookup);
      return lookup.promise;
    },
    preview: (chosen) => shown?.previewVersion(chosen),
    overview: () => shown?.showOverview(),
    compare: (file) => shown?.compareWith(file),
    changeDraft: (action) => shown?.changeDraft(action),
    backupOf: () => backupChecked.promise,
  });
  const exportMenu = new ExportMenu(exportButton, {
    place: () => shown?.draftPlace() ?? null,
    snapshot: () => station,
    exportDraft: (action) => shown?.exportDraft(action),
    goTo: (place, checked) => shown?.goToWarning(place, checked),
    dismissDraftMenu: () => draftMenu.dismiss(),
    leavePreview: () => shown?.uncoverScript(),
    showExport: async () => undefined,
    toast: () => undefined,
    tell: async () => undefined,
  });
  const opened = windowWith({
    draftMenu,
    exportMenu,
    ...(editor ? { editor } : {}),
    ...(preview ? { preview } : {}),
  });
  shown = opened.writing;
  draftMenu.setPlace(onSalt);
  exportMenu.setPlace(onSalt);
  const labelled = (label: string) => {
    const found = [...document.querySelectorAll("button")].find((dom) =>
      dom.textContent?.startsWith(label),
    );
    if (!found) throw new Error(`No ${label}`);
    return found;
  };
  const dialog = (kind: "draft" | "export") =>
    document.querySelector(`.${kind}-dialog`) as HTMLDialogElement;
  return {
    ...opened,
    draftButton,
    exportButton,
    backupChecked,
    lookups,
    labelled,
    dialog,
    menuShown: (id: "draft-menu" | "export-menu") => !document.getElementById(id)?.hidden,
  };
}

describe("returning to a dialogue review", () => {
  inMountedEditors();

  function review() {
    const sidebar = document.createElement("aside");
    document.body.append(sidebar);
    const m = laidOutEditor(
      [
        action("Rain."),
        cue("MARA"),
        dialogue("One."),
        cue("MARA"),
        dialogue("Two."),
        cue("MARA"),
        dialogue("Three."),
      ],
      {
        zoom: 1.75,
        plugins: ({ projection, jump, inView }) => [
          sceneSidebar(
            sidebar,
            projection,
            jump,
            () => writing.uncoverScript(),
            () => {},
            inView,
          ).plugin,
        ],
      },
    );
    m.scrollsAsLaidOut(64, () => 1300);
    const { writing, state } = windowWith({ editor: m.editor });
    const button = (selector: string) => sidebar.querySelector(selector) as HTMLButtonElement;
    button(".show-dialogue").click();
    button(".speaker").click();
    return {
      ...m,
      writing,
      state,
      button,
      row: (n: number) => button(`li:nth-child(${n}) .speech`),
      current: () => button(".speech[aria-current]").querySelector(".speech-text")?.textContent,
      texts: () => [...sidebar.querySelectorAll(".speech-text")].map((row) => row.textContent),
    };
  }

  it.each(["title", "preview"])(
    "leaves %s as a scene jump does and remembers both places",
    (from) => {
      const { state, view, row, current } = review();
      state.titlePageShown = from === "title";
      state.previewShown = from === "preview";
      scrollTo(133, 40);
      const head = view.state.selection.head;
      if (from === "title") pressOnAButton(row(2), "Enter");
      else row(2).querySelector<HTMLElement>(".speech-text")?.click();
      expect([state.titlePageShown, state.previewShown]).toEqual([false, false]);
      expect(view.state.selection.head).toBe(textStart(view.state.doc, 3));
      expect(view.hasFocus()).toBe(true);
      pressKey({ key: "ArrowLeft", keyCode: 37, altKey: true }, view.dom);
      expect([view.state.selection.head, scrollX, scrollY]).toEqual([head, 133, 40]);
      expect(current()).toBe("MARA\nTwo.");
    },
  );

  it("keeps the successor through undo even if the review was hidden when the cue went", () => {
    const { view, row, current, button } = review();
    row(2).click();
    button(".show-scenes").click();
    view.dispatch(
      view.state.tr.setNodeAttribute(elementStart(view.state.doc, 3), "type", "action"),
    );
    undo(view.state, view.dispatch);
    button(".show-dialogue").click();
    expect(current()).toBe("MARA\nThree.");
  });

  it("keeps keyboard focus on the speech reached before redraw, independently of the stripe", async () => {
    const { view, row, current } = review();
    view.dispatch(view.state.tr.insert(0, toDocument([cue("MARA"), dialogue("Zero.")]).content));
    row(2).focus();
    await painted();
    expect(current()).toBe("MARA\nOne.");
    expect(document.activeElement).toBe(row(3));
    pressOnAButton(row(3), "Enter");
    expect(view.state.selection.head).toBe(textStart(view.state.doc, 5));
  });

  it("maps an unpainted row, follows the cue through typing and deletion, then keeps the successor through undo", async () => {
    const { view, row, current, texts, writing } = review();
    const before = elementStart(view.state.doc, 1);
    view.dispatch(
      view.state.tr.insert(before, toDocument([cue("MARA"), dialogue("Zero.")]).content),
    );
    row(2).click();
    expect(view.state.selection.head).toBe(textStart(view.state.doc, 5));
    view.dispatch(view.state.tr.insertText("Still ", textStart(view.state.doc, 6)));
    await painted();
    expect(current()).toBe("MARA\nStill Two.");
    view.dispatch(view.state.tr.insertText("Hard ", 1));
    await painted();
    expect(current()).toBe("MARA\nStill Two.");
    const { doc, tr } = view.state;
    view.dispatch(tr.delete(elementStart(doc, 5), elementStart(doc, 7)));
    await painted();
    expect(current()).toBe("MARA\nThree.");
    undo(view.state, view.dispatch);
    await painted();
    expect(texts()).toContain("MARA\nStill Two.");
    expect(current()).toBe("MARA\nThree.");
    const old = row(4);
    writing.show({
      ...tideOpening,
      script: {
        ...station,
        elements: [cue("MARA"), dialogue("Here."), cue("MARA"), dialogue("Now.")],
      },
    });
    old.click();
    expect(texts()).toEqual(["MARA\nHere.", "MARA\nNow."]);
    expect(current()).toBe("MARA\nHere.");
    row(2).click();
    expect(view.state.selection.head).toBe(textStart(view.state.doc, 2));
  });
});

describe("the script on screen", () => {
  it("opens at launch without asking sync, then takes focus", () => {
    const { writing, heard, title, clear } = windowWith();
    writing.open({ script: station, place: onSalt, name: "Salt Line" });
    expect(heard).toEqual([
      "saver opened Salt Line/First Draft.tir",
      "title page loads",
      "draft menu at First Draft.tir",
      "export menu at First Draft.tir",
      "title page names First Draft",
      'title page offers "Salt Line"',
      "settings project Salt Line",
    ]);
    expect(title.textContent).toBe("Salt Line");
    expect(title.title).toBe("Salt Line");
    clear();
    writing.focusAtLaunch();
    expect(heard).toEqual(["editor focus"]);
  });

  it("opens a script not in the library under its name, saving no project", () => {
    const { writing, heard, title } = windowWith();
    writing.open({ script: station, place: null, name: "Station" });
    expect(heard).toEqual([
      "saver shows nothing",
      "title page loads",
      "draft menu at nothing",
      "export menu at nothing",
      "title page names First Draft",
      'title page offers ""',
    ]);
    expect(title.textContent).toBe("Station");
  });

  it("shows the Projects screen at launch when there is nothing to open", () => {
    const { writing, heard, clear } = windowWith();
    writing.open(null);
    expect(heard).toEqual(["saver shows nothing"]);
    clear();
    writing.focusAtLaunch();
    expect(heard).toEqual([
      "draft menu dismissed",
      "export menu dismissed",
      "backup panel closes false",
      "title page closes",
      'screen shows, saved {"state":"saved"}',
    ]);
    expect(writing.back()).toBe(false);
  });

  it("shows another script once the Projects screen has gone, keeping the title page open", () => {
    const { writing, heard, state } = windowWith();
    state.titlePageShown = true;
    state.screenShown = true;
    writing.show(tideOpening);
    expect(heard).toEqual([
      "title page closes",
      "screen hides",
      `editor opens ${JSON.stringify(station.elements)}`,
      "saver opened Tide Line/Rewrite.tir",
      "title page loads",
      "draft menu at Rewrite.tir",
      "export menu at Rewrite.tir",
      "title page names Rewrite",
      'title page offers "Tide Line"',
      "settings project Tide Line",
      "sync changed",
      "title page opens",
    ]);
    expect(writing.back()).toBe(true);
  });

  it("replaces the script behind the Projects screen, which stays", () => {
    const { writing, heard, state } = windowWith();
    state.screenShown = true;
    writing.replace(tideOpening);
    expect(heard[0]).toBe(`editor opens ${JSON.stringify(station.elements)}`);
    expect(state.screenShown).toBe(true);
  });

  it("closes the script behind the Projects screen without closing the backup panel there", () => {
    const { writing, heard, state } = windowWith();
    state.screenShown = true;
    writing.closeToProjects();
    expect(heard).toContain("settings project null");
    expect(heard).not.toContain("backup panel closes false");
  });

  it("opens a draft's bookmarks with its script, whether shown or brought in", () => {
    const { writing, heard } = windowWith();
    const annotations: Annotations = {
      list: [{ id: "b1", kind: "bookmark" }],
      anchors: station.elements.map((_, i) => (i === 0 ? [[0, 3, "b1"]] : [])),
    };
    const bookmarked = { ...tideOpening, script: { ...station, annotations } };
    writing.show(bookmarked);
    writing.replace(bookmarked);
    const opened = `editor opens ${JSON.stringify(station.elements)} with ${JSON.stringify(annotations)}`;
    expect(heard.filter((step) => step.startsWith("editor opens"))).toEqual([opened, opened]);
  });

  it("replaces the script in view as showing another does", () => {
    const { writing, heard } = windowWith();
    writing.replace(tideOpening);
    expect(heard.slice(0, 2)).toEqual(["title page closes", "screen hides"]);
  });

  it("goes back from the Projects screen to the script, focusing it", () => {
    const { writing, heard, state, clear } = windowWith();
    writing.open({ script: station, place: onSalt, name: "Salt Line" });
    state.screenShown = true;
    clear();
    expect(writing.back()).toBe(true);
    expect(heard).toEqual(["screen hides", "editor focus"]);
  });

  it("closes the script, leaving an empty one with no project", () => {
    const { writing, heard, title } = windowWith();
    writing.open({ script: station, place: onSalt, name: "Salt Line" });
    writing.markNotRebound(onSalt);
    writing.closeScript();
    expect(heard.slice(-7)).toEqual([
      `editor opens ${JSON.stringify([{ type: "sceneHeading", text: "" }])}`,
      "saver shows nothing",
      "draft menu at nothing",
      "export menu at nothing",
      "title page names First Draft",
      'title page offers ""',
      "settings project null",
    ]);
    expect(title.textContent).toBe("");
    expect(title.title).toBe("");
    expect(writing.placeNotRebound).toBeNull();
    expect(writing.back()).toBe(false);
  });

  it("goes on refusing saves of a draft it couldn't rebind when its project file changes", () => {
    const { writing } = windowWith();
    const recovered = { project: { ...salt, text: "with another cover" }, file: FIRST };
    writing.markNotRebound(onSalt);
    writing.named(recovered);
    expect(writing.placeNotRebound).toBe(recovered);
  });

  it("follows the draft on screen to its new place, which takes saves again", () => {
    const { writing, heard, title } = windowWith();
    writing.markNotRebound(onSalt);
    expect(writing.placeNotRebound).toBe(onSalt);
    writing.follow({ project: tide, file: REWRITE });
    expect(heard).toEqual([
      "saver moved to Tide Line/Rewrite.tir",
      "draft menu at Rewrite.tir",
      "export menu at Rewrite.tir",
      "title page names Rewrite",
      'title page offers "Tide Line"',
      "settings project Tide Line",
    ]);
    expect(title.textContent).toBe("Tide Line");
    expect(title.title).toBe("Tide Line");
    expect(writing.placeNotRebound).toBeNull();
  });

  it("names a draft it cannot find in its project's list First Draft", () => {
    const { writing, heard } = windowWith();
    writing.named({ project: tide, file: "Lost.tir" });
    expect(heard).toContain("title page names First Draft");
  });

  it("offers the title page the renamed project's display name, not its folder", () => {
    const { writing, heard } = windowWith();
    writing.named({ project: { ...salt, info: { ...salt.info, name: "Low Water" } }, file: FIRST });
    expect(heard).toContain('title page offers "Low Water"');
  });

  it("takes saves again once another script shows", () => {
    const { writing } = windowWith();
    writing.markNotRebound(onSalt);
    writing.show(tideOpening);
    expect(writing.placeNotRebound).toBeNull();
  });

  it("closes the script to the Projects screen", () => {
    const { writing, heard } = windowWith();
    writing.closeToProjects();
    expect(heard.slice(-1)).toEqual(['screen shows, saved {"state":"saved"}']);
    expect(heard).toContain("settings project null");
  });
});

describe("work that arrives behind the Projects screen", () => {
  inMountedEditors();
  loadFontsWith(async () => []);

  let screen: ProjectsScreen;
  afterEach(() => screen.hide());

  const theirs: Opening = {
    script: { ...dock, elements: [...dock.elements, action("Rain.")] },
    place: onSalt,
    name: "Salt Line",
  };

  async function inProjects() {
    const { editor, view, frame } = laidOutEditor(station.elements);
    let shown: WritingWindow | null = null;
    let library: Library = { names: [], projects: [salt, tide], unreadable: [] };
    let open: string | null = salt.folder;
    screen = new ProjectsScreen({
      projects: {} as Projects,
      pages: new PageCounter(async () => writeDraft(station)),
      list: async () => library,
      libraryPlace: async () => "",
      settleReportingFailure: async () => {},
      openFolder: () => open,
      guardScript: () => shown?.guardScript(),
      visibilityChanged: () => {},
      back: () => shown?.back(),
      rememberPlace: () => editor.rememberPlace(),
      backupOf: async () => "none",
      backupPanel: { toggle: () => {}, close: () => {} },
      themeSwitch: button(),
    });
    const { writing, regions } = windowWith({ editor, screen });
    shown = writing;
    regions.at(-1)?.append(frame);
    writing.open({ script: station, place: onSalt, name: "Salt Line" });
    writing.showProjects();
    await settled();
    const one = (selector: string) =>
      document.querySelector(`#projects ${selector}`) as HTMLElement;
    return {
      writing,
      view,
      one,
      filterTo(query: string) {
        const field = one(".projects-filter input") as HTMLInputElement;
        field.focus();
        field.value = query;
        field.dispatchEvent(new Event("input"));
        field.setSelectionRange(2, 2);
        return field;
      },
      rows: () =>
        [...document.querySelectorAll<HTMLElement>("#projects .prow:not([hidden])")].map(
          ({ dataset }) => dataset.folder,
        ),
      replaces() {
        writing.hold(true);
        writing.replace(theirs);
        writing.hold(false);
        screen.relist();
      },
      closes() {
        library = { ...library, projects: [tide] };
        open = null;
        writing.hold(true);
        writing.closeToProjects();
        writing.hold(false);
        screen.relist();
      },
    };
  }

  it.each([
    ["replaces the draft", "replaces", ["Salt Line", "Tide Line"]],
    ["closes the draft", "closes", ["Tide Line"]],
  ] as const)("%s without touching a filter being typed", async (_, arrives, listed) => {
    const projects = await inProjects();
    const field = projects.filterTo("li ne");
    projects[arrives]();
    expect(document.activeElement).toBe(field);
    await settled();
    expect(document.activeElement).toBe(field);
    expect([field.value, field.selectionStart, field.selectionEnd]).toEqual(["li ne", 2, 2]);
    expect(projects.rows()).toEqual(listed);
  });

  it("leaves focus on the More button it was on once the list is drawn again", async () => {
    const { one, replaces } = await inProjects();
    one('[data-folder="Tide Line"] .more').focus();
    replaces();
    await settled();
    expect(document.activeElement).toBe(one('[data-folder="Tide Line"] .more'));
  });

  it("takes focus off the page body, then gives it to the first project", async () => {
    const { one, replaces } = await inProjects();
    (document.activeElement as HTMLElement).blur();
    replaces();
    expect(document.activeElement?.id).toBe("projects");
    await settled();
    expect(document.activeElement).toBe(one(".prow .open"));
  });

  type InProjects = Awaited<ReturnType<typeof inProjects>>;

  it.each<[string, (projects: InProjects) => void]>([
    ["once its list shows", () => {}],
    [
      "as it opens, before its list shows",
      ({ writing }) => {
        writing.back();
        writing.showProjects();
      },
    ],
    ["while a draft arrives", ({ writing }) => writing.hold(true)],
    ["once a draft has replaced it", ({ replaces }) => replaces()],
    ["once it has closed", ({ closes }) => closes()],
    [
      "once closing Tir is cancelled",
      ({ writing }) => {
        writing.closingChanged(true);
        writing.closingChanged(false);
      },
    ],
    [
      "once the library stays where it was",
      ({ writing }) => {
        writing.handingOverChanged(true);
        writing.handingOverChanged(false);
      },
    ],
  ])("keeps the script out of reach and refuses changes to it %s", async (_, reach) => {
    const projects = await inProjects();
    reach(projects);
    const { view } = projects;
    const { doc } = view.state;
    view.dispatch(view.state.tr.insertText("j"));
    expect(view.state.doc).toBe(doc);
    expect(view.editable).toBe(false);
    expect(view.dom.closest("[inert]")).not.toBeNull();
  });

  it("gives the script back with its selection, its undo history and the keys", async () => {
    const { writing, view } = await inProjects();
    writing.back();
    view.dispatch(view.state.tr.insertText("Old ", 6));
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, 6, 9)));
    const { doc, selection } = view.state;
    writing.showProjects();
    await settled();
    let focusedInReach = false;
    view.dom.addEventListener("focus", () => {
      focusedInReach = !view.dom.closest("[inert]");
    });
    writing.back();
    expect(focusedInReach).toBe(true);
    expect(document.activeElement).toBe(view.dom);
    expect(view.state.doc).toBe(doc);
    expect(view.state.selection.eq(selection)).toBe(true);
    view.dispatch(view.state.tr.insertText("New"));
    expect(view.state.doc.textContent).toBe("INT. New STATION - NIGHT");
    undo(view.state, view.dispatch);
    expect(view.state.doc.textContent).toBe(station.elements[0]?.text);
  });
});

describe("the place in each draft", () => {
  const HERE = "Salt Line/First Draft.tir at 0:5 in INT. STATION - NIGHT";
  const LINE = { element: 0, offset: 4 };

  it("opens at launch at the place kept for the draft, keeping none", () => {
    const { writing, heard, places } = windowWith();
    places.restored = {
      caret: { element: 0, offset: 9 },
      view: { line: LINE, below: 8, pan: 0.5 },
    };
    writing.open({ script: station, place: onSalt, name: "Salt Line" });
    expect(places.asked).toEqual(["Salt Line/First Draft.tir in INT. STATION - NIGHT"]);
    expect(heard).toContain("editor restores 0:9 from 0:4 panned 0.5");
    expect(places.kept).toEqual([]);
  });

  it("focuses the script at launch without moving the view it put back", () => {
    const { writing, heard, places, script } = windowWith();
    places.restored = {
      caret: { element: 0, offset: 9 },
      view: { line: LINE, below: 8, pan: 0.5 },
    };
    writing.open({ script: station, place: onSalt, name: "Salt Line" });
    scrollTo(30, 2400);
    script.focus = () => scrollTo(0, 0);
    writing.focusAtLaunch();
    expect(heard.at(-1)).toBe("editor focus");
    expect([scrollX, scrollY]).toEqual([30, 2400]);
  });

  it("opens at its start a draft with no place kept, and asks for none for a script outside the library", () => {
    const { writing, heard, places } = windowWith();
    writing.open({ script: station, place: onSalt, name: "Salt Line" });
    writing.open({ script: station, place: null, name: "Station" });
    expect(places.asked).toHaveLength(1);
    expect(heard.some((step) => step.startsWith("editor restores"))).toBe(false);
  });

  it("keeps the place of the draft it leaves, then opens the next at its own", () => {
    const { writing, heard, places, clear } = windowWith();
    writing.open({ script: station, place: onSalt, name: "Salt Line" });
    clear();
    places.restored = { caret: { element: 0, offset: 2 }, view: { line: LINE, below: 8, pan: 0 } };
    writing.show(tideOpening);
    expect(places.kept).toEqual([HERE]);
    expect(places.asked.at(-1)).toBe("Tide Line/Rewrite.tir in INT. STATION - NIGHT");
    expect(heard).toContain(
      `editor opens ${JSON.stringify(station.elements)} at 0:2 from 0:4 panned 0`,
    );
  });

  it("keeps no place for a draft it deleted", async () => {
    const { writing, places } = windowWith();
    writing.open({ script: station, place: onSalt, name: "Salt Line" });
    writing.changeDraft({ kind: "delete" });
    await writing.idle();
    expect(places.kept).toEqual([]);
    expect(places.asked.at(-1)).toBe("Salt Line/Rewrite.tir in INT. STATION - NIGHT");
  });

  it("keeps and finds the place when changes replace the draft, behind Projects too", () => {
    const { writing, heard, places, state } = windowWith();
    writing.open({ script: station, place: onSalt, name: "Salt Line" });
    places.restored = { caret: { element: 0, offset: 3 } };
    state.screenShown = true;
    writing.replace(tideOpening);
    state.screenShown = false;
    writing.replace(tideOpening);
    expect(places.kept).toEqual([HERE, HERE]);
    expect(heard.filter((step) => step.endsWith(" at 0:3"))).toHaveLength(2);
  });

  it("keeps the place on going to Projects, and Resume leaves the caret alone", () => {
    const { writing, heard, places, clear } = windowWith();
    writing.open({ script: station, place: onSalt, name: "Salt Line" });
    clear();
    writing.showProjects();
    expect(places.kept).toEqual([HERE]);
    writing.back();
    expect(places.kept).toEqual([HERE]);
    expect(places.asked).toHaveLength(1);
    expect(heard.some((step) => step.startsWith("editor opens"))).toBe(false);
  });

  it("keeps the place as Tir closes or hands the library over, and as the window loses focus, but not once the script has closed", () => {
    const { writing, places } = windowWith();
    writing.open({ script: station, place: onSalt, name: "Salt Line" });
    writing.closingChanged(true);
    writing.closingChanged(false);
    writing.handingOverChanged(true);
    writing.handingOverChanged(false);
    writing.windowBlurred();
    expect(places.kept).toEqual([HERE, HERE, HERE]);
    writing.closeScript();
    writing.windowBlurred();
    writing.closingChanged(true);
    expect(places.kept).toHaveLength(3);
  });

  it("keeps no further place as the window loses focus while Tir closes or hands the library over, which kept one already", () => {
    const { writing, places } = windowWith();
    writing.open({ script: station, place: onSalt, name: "Salt Line" });
    writing.closingChanged(true);
    writing.windowBlurred();
    expect(places.kept).toEqual([HERE]);
    writing.closingChanged(false);
    writing.handingOverChanged(true);
    writing.windowBlurred();
    expect(places.kept).toEqual([HERE, HERE]);
  });
});

describe("focus", () => {
  it("goes to a version preview while it shows", () => {
    const { writing, heard, state } = windowWith();
    state.previewShown = true;
    writing.focusScript();
    expect(heard).toEqual(["preview focus"]);
  });

  it("goes to the title page while it shows, else to the script where it was scrolled", () => {
    const { writing, heard, state, script } = windowWith();
    script.focus = () => scrollTo(40, 900);
    scrollTo(10, 300);
    state.titlePageShown = true;
    writing.focusScript();
    expect(heard).toEqual([]);
    state.titlePageShown = false;
    writing.focusScript();
    expect(heard).toEqual(["editor focus"]);
    expect([scrollX, scrollY]).toEqual([10, 300]);
  });

  it("goes to the Projects screen while it shows", () => {
    const { writing, heard, state } = windowWith();
    state.screenShown = true;
    writing.focusWritingWindow();
    expect(heard).toEqual(["screen focus"]);
    state.screenShown = false;
    writing.focusWritingWindow();
    expect(heard).toEqual(["screen focus", "editor focus"]);
  });
});

describe("what holds the window", () => {
  it("counts each dialog as open", () => {
    const { writing, state } = windowWith();
    expect(writing.dialogOpen()).toBe(false);
    for (const dialog of [
      "screenDialog",
      "menuDialog",
      "exportDialog",
      "panelDialog",
      "shortcutsOpen",
    ] as const) {
      state[dialog] = true;
      expect(writing.dialogOpen()).toBe(true);
      expect(writing.busy()).toBe(true);
      expect(writing.canNavigate()).toBe(false);
      state[dialog] = false;
    }
    writing.handingOverChanged(true);
    expect(writing.dialogOpen()).toBe(true);
  });

  it("takes keys to findings only in the script, not over the Projects screen", () => {
    const { writing, state } = windowWith();
    expect(writing.canNavigate()).toBe(true);
    state.screenShown = true;
    expect(writing.canNavigate()).toBe(false);
    expect(writing.busy()).toBe(false);
    expect(writing.draftPlace()).toBeNull();
  });

  it("opens the keyboard shortcuts only when nothing holds the window, and always closes them", () => {
    const { writing, heard, state } = windowWith();
    state.menuDialog = true;
    writing.toggleShortcuts();
    expect(heard).toEqual([]);
    state.menuDialog = false;
    writing.toggleShortcuts();
    expect(state.shortcutsOpen).toBe(true);
    writing.toggleShortcuts();
    expect(state.shortcutsOpen).toBe(false);
  });

  it("opens the Projects screen from its button or Ctrl+O only when nothing holds the window", () => {
    const { writing, heard, state, toProjects } = windowWith();
    state.panelDialog = true;
    toProjects.click();
    writing.fileKey("open");
    expect(heard).toEqual([]);
    state.panelDialog = false;
    state.shortcutsOpen = true;
    toProjects.click();
    expect(heard).toEqual([]);
    state.shortcutsOpen = false;
    toProjects.click();
    expect(heard.at(-1)).toBe('screen shows, saved {"state":"saved"}');
  });

  it("names Ctrl+O in the Projects button's tooltip and to assistive technology", () => {
    const { toProjects } = windowWith();
    expect(toProjects.title).toBe("Projects · Ctrl+O");
    expect(toProjects.getAttribute("aria-keyshortcuts")).toBe("Control+O");
  });

  it("closes the keyboard shortcuts when sync opens the Projects screen over them", () => {
    const { writing, heard, state } = windowWith();
    state.shortcutsOpen = true;
    writing.closeToProjects();
    expect(heard).toContain("shortcuts toggle");
    expect(state.shortcutsOpen).toBe(false);
  });

  it("saves at once with Ctrl+S, telling why it could not", async () => {
    const { writing, heard, state, title } = windowWith();
    title.textContent = "Salt Line";
    writing.fileKey("save");
    await settled();
    expect(heard).toEqual(["saver settles"]);
    state.saved = false;
    writing.fileKey("save");
    await settled();
    expect(heard).toEqual([
      "saver settles",
      "saver settles",
      "tell: Tir could not save “Salt Line”: The disk is full.",
    ]);
    state.menuDialog = true;
    writing.fileKey("save");
    await settled();
    expect(heard).toHaveLength(3);
  });

  it("takes no edits and no actions while closing, and works again if Tir stays open", () => {
    const { writing, heard, state } = windowWith();
    writing.closingChanged(true);
    expect(heard).toEqual([
      "draft menu withdrawn",
      "export menu withdrawn",
      "preview withdrawn",
      "backup panel closes false",
      "title page editable false",
      "preview editable false",
      "screen editable false",
    ]);
    expect(state.writable).toBe(false);
    expect(writing.isClosing).toBe(true);
    expect(writing.busy()).toBe(true);
    expect(writing.draftPlace()).toBeNull();
    heard.splice(0);
    writing.closingChanged(false);
    expect(heard).toEqual([
      "title page editable true",
      "preview editable true",
      "editor focus",
      "screen editable true",
      "sync woken",
    ]);
    expect(state.writable).toBe(true);
    expect(writing.draftPlace()).toBe(onSalt);
  });

  it("keeps the Projects screen still while the library is handed over, even once closing ends", () => {
    const { writing, heard, state } = windowWith();
    writing.handingOverChanged(true);
    expect(heard).toEqual([
      "title page editable false",
      "preview editable false",
      "screen editable false",
    ]);
    expect(state.writable).toBe(false);
    writing.closingChanged(true);
    heard.splice(0);
    writing.closingChanged(false);
    expect(heard).toContain("screen editable false");
    expect(state.writable).toBe(false);
    writing.closingChanged(true);
    heard.splice(0);
    writing.handingOverChanged(false);
    expect(heard).toEqual([
      "title page editable false",
      "preview editable false",
      "screen editable false",
      "sync woken",
    ]);
    writing.closingChanged(false);
    heard.splice(0);
    writing.handingOverChanged(false);
    expect(heard).toEqual([
      "title page editable true",
      "preview editable true",
      "screen editable true",
      "sync woken",
    ]);
  });

  it("hands the library over only while a backup panel dialog is open and Tir is not closing", async () => {
    const { writing, heard, state } = windowWith();
    expect(writing.mayHandOver()).toBe(false);
    state.panelDialog = true;
    expect(writing.mayHandOver()).toBe(true);
    writing.closingChanged(true);
    expect(writing.mayHandOver()).toBe(false);
    await writing.idle();
    expect(heard.at(-1)).toBe("projects idle");
  });

  it("holds the script while changes come in, then gives focus back if nothing has it", () => {
    const { writing, heard, state, script } = windowWith();
    writing.hold(true);
    expect(state.writable).toBe(false);
    writing.hold(false);
    expect(state.writable).toBe(true);
    expect(heard.at(-1)).toBe("editor focus");
    heard.splice(0);
    writing.hold(true);
    script.focus();
    writing.hold(false);
    expect(heard).toEqual([
      "title page editable false",
      "preview editable false",
      "title page editable true",
      "preview editable true",
    ]);
  });

  function windowWithFieldFocused(parts: Parameters<typeof windowWith>[0] = {}) {
    const opened = windowWith(parts);
    const field = document.createElement("input");
    opened.regions[0]?.append(field);
    field.focus();
    return { ...opened, field };
  }

  const HOLDS: [string, (writing: WritingWindow, on: boolean) => void][] = [
    ["changes have come in", (writing, on) => writing.hold(on)],
    ["Tir stays open after all", (writing, on) => writing.closingChanged(on)],
    ["the library stays where it was", (writing, on) => writing.handingOverChanged(on)],
  ];

  it.each(HOLDS)("gives the script keys that nothing has once %s", (_, hold) => {
    const { writing, script } = windowWith();
    hold(writing, true);
    expect(document.activeElement).toBe(document.body);
    hold(writing, false);
    expect(document.activeElement).toBe(script);
  });

  it.each(HOLDS)("leaves the keys in a control that still shows once %s", (_, hold) => {
    const { writing, field } = windowWithFieldFocused();
    hold(writing, true);
    hold(writing, false);
    expect(document.activeElement).toBe(field);
  });

  it.each(HOLDS)("leaves the keys to the Projects screen or a dialog once %s", (_, hold) => {
    const { writing, heard, state } = windowWith();
    for (const covers of ["screenShown", "panelDialog"] as const) {
      state[covers] = true;
      hold(writing, true);
      hold(writing, false);
      state[covers] = false;
    }
    expect(heard).not.toContain("editor focus");
  });

  it.each<[string, Partial<CSSStyleDeclaration>]>([
    ["no longer laid out", { display: "none" }],
    ["invisible", { visibility: "hidden" }],
  ])("gives the script the keys of a focused control that is %s after a hold", (_, style) => {
    const { writing, field, script } = windowWithFieldFocused();
    writing.hold(true);
    Object.assign(field.style, style);
    expect(document.activeElement).toBe(field);
    writing.hold(false);
    expect(document.activeElement).toBe(script);
  });

  function windowWithTitlePageOpen(change: (page: Script["titlePage"]) => void = () => {}) {
    const root = fromIndex("#title-page");
    document.body.append(fromIndex("#title-page-row"), fromIndex("#back-to-script"), root);
    const titlePage = new TitlePageView(
      root,
      document.createElement("div"),
      change,
      () => {},
      () => () => {},
      () => {},
    );
    const opened = windowWithFieldFocused({ titlePage });
    titlePage.open();
    const inPage = <T extends HTMLElement>(selector: string) => root.querySelector(selector) as T;
    return { ...opened, title: inPage("#tp-title"), inPage };
  }

  function typeInTitle(field: HTMLTextAreaElement, value: string) {
    field.focus();
    const init = { inputType: "insertText", bubbles: true };
    field.dispatchEvent(new InputEvent("beforeinput", init));
    field.value = value;
    field.dispatchEvent(new InputEvent("input", init));
  }

  describe("saving the title page", () => {
    inTemporaryLibrary();

    it("holds undo during close and saves undo and redo once the writer stays", async () => {
      const { side, saver } = editing({ ...station, titlePage: newTitlePage() });
      const { writing, inPage } = windowWithTitlePageOpen((page) => saver.editTitlePage(page));
      const contact = inPage<HTMLTextAreaElement>("#tp-contact");
      typeInTitle(contact, "Quay Street");
      await saver.settle();
      writing.closingChanged(true);
      pressKey({ key: "z", ctrlKey: true }, contact);
      expect(contact.value).toBe("Quay Street");
      contact.blur();
      writing.closingChanged(false);
      pressKey({ key: "z", ctrlKey: true });
      await saver.settle();
      expect(side.onDisk().draft.titlePage.contact).toBe("");
      pressKey({ key: "y", ctrlKey: true });
      await saver.settle();
      expect(side.onDisk().draft.titlePage.contact).toBe("Quay Street");
    });
  });

  it.each(["arrival", "switch"])("forgets both directions of title history on %s", (how) => {
    const { writing, inPage } = windowWithTitlePageOpen();
    const title = inPage<HTMLTextAreaElement>("#tp-title");
    const contact = inPage<HTMLTextAreaElement>("#tp-contact");
    typeInTitle(title, "Station");
    typeInTitle(contact, "Old address");
    pressKey({ key: "z", ctrlKey: true });
    expect(contact.value).toBe("");
    if (how === "arrival") {
      writing.hold(true);
      writing.replace({ script: dock, place: onSalt, name: "Salt Line" });
      writing.hold(false);
    } else {
      writing.show(tideOpening);
    }
    title.focus();
    pressKey({ key: "z", ctrlKey: true });
    contact.focus();
    pressKey({ key: "y", ctrlKey: true });
    expect([title.value, contact.value]).toEqual(["Station", ""]);
  });

  describe.each(HOLDS)("with the title page open, once %s", (_, hold) => {
    it("leaves the keys in a control outside the page that still shows", () => {
      const { writing, field } = windowWithTitlePageOpen();
      field.focus();
      hold(writing, true);
      hold(writing, false);
      expect(document.activeElement).toBe(field);
    });

    it("gives a field in the page its focus and selection back", () => {
      const { writing, inPage } = windowWithTitlePageOpen();
      const contact = inPage<HTMLTextAreaElement>("#tp-contact");
      contact.value = "14 Quay Street";
      contact.focus();
      contact.setSelectionRange(3, 7);
      hold(writing, true);
      contact.blur();
      contact.setSelectionRange(0, 0);
      hold(writing, false);
      expect(document.activeElement).toBe(contact);
      expect([contact.selectionStart, contact.selectionEnd]).toEqual([3, 7]);
    });

    it("gives Title the keys that nothing has", () => {
      const { writing, title } = windowWithTitlePageOpen();
      title.blur();
      hold(writing, true);
      hold(writing, false);
      expect(document.activeElement).toBe(title);
    });

    it("gives Title the keys of a control in the page that no longer shows", () => {
      const { writing, title, inPage } = windowWithTitlePageOpen();
      const useProjectTitle = inPage("#tp-use-project");
      useProjectTitle.hidden = false;
      useProjectTitle.focus();
      hold(writing, true);
      useProjectTitle.style.display = "none";
      hold(writing, false);
      expect(document.activeElement).toBe(title);
    });
  });

  it("gives a title field its focus and selection back once a draft has replaced the one behind it", () => {
    const { writing, inPage } = windowWithTitlePageOpen();
    const contact = inPage<HTMLTextAreaElement>("#tp-contact");
    const titlePage = { ...station.titlePage, contact: "14 Quay Street" };
    contact.value = titlePage.contact;
    contact.focus();
    contact.setSelectionRange(3, 7);
    writing.hold(true);
    contact.blur();
    writing.replace({ script: { ...dock, titlePage }, place: onSalt, name: "Salt Line" });
    writing.hold(false);
    expect(document.activeElement).toBe(contact);
    expect([contact.selectionStart, contact.selectionEnd]).toEqual([3, 7]);
  });

  it("gives the script the keys only once nothing holds it", () => {
    const { writing, heard, script } = windowWith();
    writing.closingChanged(true);
    writing.hold(true);
    writing.hold(false);
    expect(heard).not.toContain("editor focus");
    writing.closingChanged(false);
    expect(document.activeElement).toBe(script);
  });
});

describe("the draft and Export menus", () => {
  it.each([
    ["changes come in", (writing: WritingWindow, on: boolean) => writing.syncingChanged(on)],
    ["a close is pending", (writing: WritingWindow, on: boolean) => writing.closingChanged(on)],
  ])("offer nothing to confirm while %s, and everything again after", async (_, during) => {
    const opened = windowWithMenus();
    const { writing, regions, draftButton, exportButton, labelled, dialog, menuShown } = opened;

    draftButton.click();
    expect(menuShown("draft-menu")).toBe(true);
    during(writing, true);
    expect(menuShown("draft-menu")).toBe(false);
    draftButton.click();
    expect(menuShown("draft-menu")).toBe(false);
    exportButton.click();
    expect(menuShown("export-menu")).toBe(false);
    during(writing, false);

    draftButton.click();
    labelled("Rename…").click();
    expect(dialog("draft").open).toBe(true);
    during(writing, true);
    expect(dialog("draft").open).toBe(false);
    during(writing, false);

    exportButton.click();
    labelled("Export PDF…").click();
    expect(dialog("export").open).toBe(true);
    during(writing, true);
    expect(dialog("export").open).toBe(false);
    during(writing, false);

    draftButton.click();
    labelled("Delete draft…").click();
    during(writing, true);
    opened.backupChecked.resolve("none");
    await settled();
    expect(dialog("draft").open).toBe(false);
    during(writing, false);

    draftButton.click();
    expect(menuShown("draft-menu")).toBe(true);
    exportButton.click();
    labelled("Export PDF…").click();
    (dialog("export").querySelector("form") as HTMLFormElement).requestSubmit();
    expect(regions.every((region) => region.inert)).toBe(true);
    await settled();
  });
});

describe("draft actions", () => {
  it("hold the window and the script, then show the draft they open and wake sync, leaving focus alone", async () => {
    const { writing, heard, regions, state } = windowWith();
    writing.changeDraft({ kind: "switch", file: REWRITE });
    expect(regions.every((region) => region.inert)).toBe(true);
    expect(state.writable).toBe(false);
    expect(writing.busy()).toBe(true);
    expect(writing.canNavigate()).toBe(false);
    expect(writing.draftPlace()).toBeNull();
    await settled();
    expect(regions.some((region) => region.inert)).toBe(false);
    expect(state.writable).toBe(true);
    expect(writing.busy()).toBe(false);
    expect(heard.slice(0, 2)).toEqual(["saver settles", "sync woken"]);
    expect(heard).toContain("saver opened Salt Line/First Draft.tir");
    expect(heard).not.toContain("editor focus");
    expect(state.screenShown).toBe(false);
  });

  it("tell what was left of a deleted draft", async () => {
    const { writing, heard } = windowWith();
    writing.changeDraft({ kind: "delete" });
    await settled();
    expect(heard.at(-1)).toBe("tell: Delete draft: Left behind.");
  });

  it("follow a renamed draft, telling what could not finish, and focus the script", async () => {
    const { writing, heard } = windowWith();
    writing.changeDraft({ kind: "rename", name: "Rewrite" });
    await settled();
    expect(heard).toEqual([
      "saver settles",
      "sync woken",
      "saver moved to Salt Line/Rewrite.tir",
      "draft menu at Rewrite.tir",
      "export menu at Rewrite.tir",
      "title page names Rewrite",
      'title page offers "Salt Line"',
      "tell: Rename draft: Not synced.",
      "editor focus",
    ]);
  });

  it("tell nothing after a rename or delete that left nothing behind", async () => {
    const { writing, heard, leftBehind } = windowWith();
    leftBehind.rename = null;
    leftBehind.delete = null;
    writing.changeDraft({ kind: "rename", name: "Rewrite" });
    await settled();
    writing.changeDraft({ kind: "delete" });
    await settled();
    expect(heard.filter((line) => line.startsWith("tell"))).toEqual([]);
  });

  it("hold the window while one exports, then focus the script", async () => {
    const { writing, heard, regions } = windowWith();
    writing.exportDraft({ kind: "exportFdx" });
    expect(regions.every((region) => region.inert)).toBe(true);
    await settled();
    expect(regions.some((region) => region.inert)).toBe(false);
    expect(heard).toEqual([
      "saver snapshot",
      "exported Salt-Line",
      "exported to ~/Downloads/Salt-Line.fdx",
      "sync woken",
      "editor focus",
    ]);
  });

  it("go to what a refused PDF couldn't print once the window is free, from the title page too", async () => {
    const { writing, heard, regions, state } = windowWith();
    state.chosen = SIGN;
    state.titlePageShown = true;
    writing.exportDraft({ kind: "exportPdf", script: station, titlePage: "standard" });
    await settled();
    expect(regions.some((region) => region.inert)).toBe(false);
    expect(heard).toEqual([
      "refused First Draft: Page 1: …",
      "sync woken",
      "title page closes",
      "editor selects 0:4-11",
    ]);
  });

  it.each([
    ["the script", false],
    ["the title page", true],
  ])("go to a refused title page field from %s, leaving the title page open", async (_, shown) => {
    const { writing, heard, state } = windowWith();
    state.chosen = CONTACT_MARK;
    state.titlePageShown = shown;
    writing.exportDraft({ kind: "exportPdf", script: station, titlePage: "standard" });
    await settled();
    expect(heard).toEqual([
      "refused First Draft: Page 1: …",
      "sync woken",
      "title page selects contact:5-6",
    ]);
    expect(state.titlePageShown).toBe(true);
  });

  it("go nowhere from a refused title page field once the draft has changed, and say so", async () => {
    const { writing, heard, state } = windowWith();
    state.chosen = CONTACT_MARK;
    state.unchanged = false;
    writing.exportDraft({ kind: "exportPdf", script: station, titlePage: "standard" });
    await settled();
    expect(heard).toEqual([
      "refused First Draft: Page 1: …",
      "sync woken",
      `toast: ${CHANGED_SINCE_CHECKED}`,
      "editor focus",
    ]);
    expect(state.titlePageShown).toBe(false);
  });

  it("go nowhere from a refused PDF whose draft has changed, and say so", async () => {
    const { writing, heard, state } = windowWith();
    state.chosen = SIGN;
    state.unchanged = false;
    writing.exportDraft({ kind: "exportPdf", script: station, titlePage: "standard" });
    await settled();
    expect(heard).toEqual([
      "refused First Draft: Page 1: …",
      "sync woken",
      `toast: ${CHANGED_SINCE_CHECKED}`,
      "editor focus",
    ]);
  });

  it.each([
    ["the script", false],
    ["the title page", true],
  ])("go from a PDF option's warning to its title field from %s", (_, shown) => {
    const { writing, heard, state } = windowWith();
    state.titlePageShown = shown;
    writing.goToWarning({ field: "title", from: 0, to: 0 }, station);
    expect(heard).toEqual(["title page selects title:0-0"]);
    expect(state.titlePageShown).toBe(true);
  });

  it("go from the formatting warning to the finding in the script, from the title page too", () => {
    const { writing, heard, state } = windowWith();
    state.titlePageShown = true;
    writing.goToWarning({ finding: 2 }, station);
    expect(heard).toEqual(["title page closes", "goes to finding 2"]);
  });

  it.each([
    ["title field", { field: "title", from: 0, to: 0 } as const],
    ["finding", { finding: 2 }],
  ])("go nowhere from a warning's %s once the draft has changed, and say so", (_, place) => {
    const { writing, heard, state } = windowWith();
    state.unchanged = false;
    writing.goToWarning(place, station);
    expect(heard).toEqual([`toast: ${CHANGED_SINCE_CHECKED}`, "editor focus"]);
  });

  it("go nowhere from a warning while the window is closing", () => {
    const { writing, heard, clear } = windowWith();
    writing.closingChanged(true);
    clear();
    writing.goToWarning({ finding: 2 }, station);
    writing.goToWarning({ field: "title", from: 0, to: 0 }, station);
    expect(heard).toEqual([]);
  });

  it("focus the script when a refused PDF's problems are closed without choosing one", async () => {
    const { writing, heard } = windowWith();
    writing.exportDraft({ kind: "exportPdf", script: station, titlePage: "standard" });
    await settled();
    expect(heard).toEqual(["refused First Draft: Page 1: …", "sync woken", "editor focus"]);
  });

  it("focus the script after one that changes nothing", async () => {
    const { writing, heard } = windowWith();
    writing.changeDraft({ kind: "switch", file: FIRST });
    await settled();
    expect(heard).toEqual(["sync woken", "editor focus"]);
  });

  it("are neither offered nor started while one runs, Tir closes, a backup opens, Projects shows or changes come in", async () => {
    const { writing, regions, state } = windowWith();
    const starts = () => {
      const offered = writing.draftPlace() !== null;
      writing.changeDraft({ kind: "rename", name: "Rewrite" });
      const started = regions[0]?.inert ?? false;
      for (const region of regions) region.inert = false;
      return { offered, started };
    };
    const NEITHER = { offered: false, started: false };
    writing.changeDraft({ kind: "rename", name: "Rewrite" });
    for (const region of regions) region.inert = false;
    expect(starts()).toEqual(NEITHER);
    await settled();
    writing.closingChanged(true);
    expect(starts()).toEqual(NEITHER);
    writing.closingChanged(false);
    writing.handingOverChanged(true);
    expect(starts()).toEqual(NEITHER);
    writing.handingOverChanged(false);
    state.screenShown = true;
    expect(starts()).toEqual(NEITHER);
    state.screenShown = false;
    writing.syncingChanged(true);
    expect(starts()).toEqual(NEITHER);
    writing.syncingChanged(false);
    expect(starts()).toEqual({ offered: true, started: true });
  });

  it.each([
    [
      "changes come in",
      (writing: WritingWindow) => writing.syncingChanged(true),
      (writing: WritingWindow) => writing.syncingChanged(false),
    ],
    [
      "a close is pending",
      (writing: WritingWindow) => writing.closingChanged(true),
      (writing: WritingWindow) => writing.closingChanged(false),
    ],
    ["Load replaces the draft", (writing: WritingWindow) => writing.replace(tideOpening), () => {}],
  ])(
    "drop versions listed after %s, and look again once that lookup ends",
    async (_, during, after) => {
      const { writing, draftButton, labelled, lookups } = windowWithMenus();
      const oneVersion: VersionList = { listing: 1, versions: [{ date: Date.now() }], limits: [] };
      draftButton.click();
      labelled(EARLIER_VERSIONS).click();
      during(writing);
      lookups[0]?.resolve(oneVersion);
      await settled();
      expect(document.querySelector(".version-list")).toBeNull();
      after(writing);
      draftButton.click();
      labelled(EARLIER_VERSIONS).click();
      await settled();
      expect(lookups).toHaveLength(2);
      lookups[1]?.resolve({ ...oneVersion, listing: 2 });
      await settled();
      expect(document.querySelectorAll(".version-list .version")).toHaveLength(1);
    },
  );

  it("are waited for, and then the Projects screen's work, before Tir is idle", async () => {
    const { writing, heard } = windowWith();
    writing.changeDraft({ kind: "rename", name: "Rewrite" });
    await writing.idle();
    expect(heard.slice(-2)).toEqual(["editor focus", "projects idle"]);
  });

  it("let closing wait for one, even when showing its result fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { writing, saver } = windowWith();
    saver.move = () => {
      throw new Error("The window went away.");
    };
    const closed: string[] = [];
    const close = async () => {
      closed.push("closed");
    };
    writing.changeDraft({ kind: "rename", name: "Rewrite" });
    writing.closeAfterDraftAction(close);
    expect(closed).toEqual([]);
    await settled();
    expect(closed).toEqual(["closed"]);
    writing.closeAfterDraftAction(close);
    expect(closed).toEqual(["closed", "closed"]);
  });

  it("are logged and let go when they fail", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const { writing, heard, regions, saver } = windowWith();
    saver.settle = async () => {
      throw new Error("The saver stopped.");
    };
    writing.changeDraft({ kind: "duplicate", name: "Rewrite" });
    await settled();
    expect(error).toHaveBeenCalledWith(new Error("The saver stopped."));
    expect(regions.some((region) => region.inert)).toBe(false);
    expect(heard).toEqual(["sync woken", "editor focus"]);
  });
});

const DECEMBER = "Dec 14, 3:42\u202fPM";
const DECEMBER_DATE = new Date(2026, 11, 14, 15, 42).getTime();
const chosen = { listing: 7, index: 2, label: DECEMBER, date: DECEMBER_DATE };
const CHANGED_LISTING =
  "Tir has looked up this draft's versions again since this list was made. Choose from the newer list.";

describe("a version preview (brief, Earlier versions)", () => {
  it("holds the window while it reads exactly the version chosen, then shows it focused, saving, opening and switching nothing", async () => {
    const { writing, heard, regions, state } = windowWith();
    state.version = writeDraft({ ...station, titlePage: { ...station.titlePage, title: "Dock" } });
    writing.previewVersion(chosen);
    expect(regions.every((region) => region.inert)).toBe(true);
    expect(writing.busy()).toBe(true);
    expect(writing.draftPlace()).toBeNull();
    await settled();
    expect(regions.some((region) => region.inert)).toBe(false);
    expect(heard).toEqual([
      "reads version 2 of listing 7",
      "sync woken",
      "title page closes",
      `preview shows ${DECEMBER}: Dock`,
      "preview focus",
    ]);
  });

  it("drops a version that finishes reading after a draft switch", async () => {
    const { writing, saver, state } = windowWith();
    writing.previewVersion(chosen);
    writing.show(tideOpening);
    saver.where = tideOpening.place;
    await writing.idle();
    expect(state.previewShown).toBe(false);
  });

  it("closes the title page open at the time, and replaces a preview already open", async () => {
    const { writing, heard, state } = windowWith();
    state.titlePageShown = true;
    writing.previewVersion(chosen);
    await settled();
    expect(state.titlePageShown).toBe(false);
    heard.splice(0);
    writing.previewVersion({
      listing: 7,
      index: 0,
      label: "Dec 15, 9:41\u202fAM",
      date: DECEMBER_DATE + 86_400_000,
    });
    await settled();
    expect(heard).toEqual([
      "reads version 0 of listing 7",
      "sync woken",
      "title page closes",
      "preview shows Dec 15, 9:41\u202fAM: Station",
      "preview focus",
    ]);
    expect(state.previewShown).toBe(true);
  });

  const version3 = writeDraft(station).replace('"version": 1', '"version": 3');
  it.each([
    ["a damaged version", "{", readDraftError("{")],
    [
      "a version from a newer Tir",
      version3,
      "This draft was saved by a newer version of Tir (draft format 3; this version reads format 2). Update Tir to open it.",
    ],
    ["something not a draft", '{"format": "tir-project"}', "This file is not a Tir draft."],
    ["a replaced listing", new CommandError("changed", CHANGED_LISTING), CHANGED_LISTING],
    [
      "a version not in the list",
      new CommandError("other", "That version is not in the list."),
      "That version is not in the list.",
    ],
  ])(
    "refuses %s with the reason, showing nothing and leaving the draft",
    async (_, version, reason) => {
      const { writing, heard, regions, state } = windowWith();
      state.version = version;
      writing.previewVersion(chosen);
      await settled();
      expect(heard).toEqual([
        "reads version 2 of listing 7",
        `tell: ${COULD_NOT_SHOW}: ${reason}`,
        "sync woken",
        "editor focus",
      ]);
      expect(state.previewShown).toBe(false);
      expect(regions.some((region) => region.inert)).toBe(false);
    },
  );

  it("keeps a preview already open after a refusal, with focus back in it", async () => {
    const { writing, heard, state } = windowWith();
    state.previewShown = true;
    state.version = "{";
    writing.previewVersion(chosen);
    await settled();
    expect(heard.slice(-2)).toEqual(["sync woken", "preview focus"]);
    expect(state.previewShown).toBe(true);
  });

  it.each([
    ["another draft shows", (writing: WritingWindow) => writing.show(tideOpening)],
    ["Load replaces the draft", (writing: WritingWindow) => writing.replace(tideOpening)],
    ["the script closes", (writing: WritingWindow) => writing.closeScript()],
    ["Projects opens", (writing: WritingWindow) => writing.showProjects()],
    [
      "a warning goes to a finding",
      (writing: WritingWindow) => writing.goToWarning({ finding: 2 }, station),
    ],
    ["the script is uncovered", (writing: WritingWindow) => writing.uncoverScript()],
  ])("closes when %s", (_, act) => {
    const { writing, heard, state } = windowWith();
    state.previewShown = true;
    act(writing);
    expect(state.previewShown).toBe(false);
    expect(heard).toContain("preview closes");
  });

  it("stays open through a rename, which names its draft again", async () => {
    const { writing, heard, state } = windowWith();
    state.previewShown = true;
    writing.changeDraft({ kind: "rename", name: "Rewrite" });
    await settled();
    expect(state.previewShown).toBe(true);
    expect(heard).toContain("title page names Rewrite");
    expect(heard).not.toContain("preview closes");
    expect(heard.at(-1)).toBe("preview focus");
  });

  it("opens from a row of the draft menu's earlier versions, by its listing and place in the list", async () => {
    const { draftButton, labelled, lookups, heard, menuShown } = windowWithMenus();
    draftButton.click();
    labelled(EARLIER_VERSIONS).click();
    const now = Date.now();
    lookups[0]?.resolve({
      listing: 3,
      versions: [{ date: now }, { date: now - 86_400_000 }],
      limits: [],
    });
    await settled();
    heard.splice(0);
    const rows = document.querySelectorAll<HTMLButtonElement>(".version-list .version");
    rows[1]?.click();
    expect(menuShown("draft-menu")).toBe(false);
    await settled();
    expect(heard[0]).toBe("reads version 1 of listing 3");
    expect(heard).toContain(`preview shows ${rows[1]?.textContent}: Station`);
  });

  it("leaves the preview as Export opens, so it exports the draft on screen", () => {
    const { exportButton, state, menuShown } = windowWithMenus();
    state.previewShown = true;
    exportButton.click();
    expect(menuShown("export-menu")).toBe(true);
    expect(state.previewShown).toBe(false);
  });
});

function previewOver({ editor, view }: LaidOut, writing: () => WritingWindow) {
  const root = fromIndex("#version-preview");
  document.body.append(fromIndex("#back-to-script"), root);
  const preview = new VersionPreview(
    root,
    view.dom,
    () => view.focus(),
    () => editor.rememberPlace(),
    {
      place: () => writing().draftPlace(),
      compare: (version) => writing().compareVersion(version),
      restore: (name, script) => writing().changeDraft({ kind: "restore", name, script }),
    },
  );
  return { root, preview };
}

describe("comparing drafts (brief, Comparing drafts)", () => {
  inMountedEditors();

  it("compares a recording to unsaved writing and keeps that recording through a jump", async () => {
    const laidOut = laidOutEditor([action("Again."), action("Again.")]);
    const { editor, view } = laidOut;
    const { root, preview } = previewOver(laidOut, () => writing);
    const { writing, heard, saver, state, draftButton, labelled, lookups } = windowWithMenus(
      editor,
      preview,
    );
    saver.snapshot = () => ({ ...station, elements: fromDocument(view.state.doc) });
    state.version = writeDraft({
      ...station,
      elements: [action("Again."), action("Again.")],
      annotations: {
        list: [{ id: "n", kind: "note", text: "Private" }],
        anchors: [[[0, 5, "n"]], []],
      },
    });
    view.dispatch(view.state.tr.insertText("Never ", textStart(view.state.doc, 1)));
    draftButton.click();
    labelled(EARLIER_VERSIONS).click();
    lookups[0]?.resolve({
      listing: 7,
      versions: [{ date: DECEMBER_DATE + 30_000 }, { date: DECEMBER_DATE }],
      limits: [],
    });
    await settled();
    const rows = document.querySelectorAll<HTMLButtonElement>(".version-list .version");
    const earlier = rows[1] as HTMLButtonElement;
    const label = earlier.textContent;
    expect(label).not.toBe(rows[0]?.textContent);
    earlier.click();
    await writing.idle();
    state.version = new Error("History no longer available");
    labelled("Compare with current draft").click();
    expect(root.querySelector("#version-heading")?.textContent).toContain(label);
    expect(root.querySelector(".comparison-count")?.textContent).toBe("1 of 1 change");
    expect(root.querySelector("ins")?.textContent).toContain("Never");
    expect(root.textContent).not.toContain("Private");
    labelled("Changed").click();
    root.querySelector<HTMLButtonElement>(".comparison-jump")?.click();
    expect(view.state.selection.head).toBe(textStart(view.state.doc, 1));
    draftButton.click();
    labelled("Back to comparison").click();
    expect(root.querySelector('[aria-pressed="true"]')?.textContent).toBe("Changed");
    expect(document.activeElement?.classList.contains("comparison-jump")).toBe(true);
    labelled("Back to version").click();
    expect(document.activeElement).toBe(root);
    expect(root.querySelector("#version-heading")?.textContent).toBe(label);
    expect(root.querySelector(".script-editor")?.textContent).toBe("Again.Again.");
    preview.close();
    expect(undo(view.state, view.dispatch)).toBe(true);
    expect(view.state.doc.child(1).textContent).toBe("Again.");
    expect(heard.filter((line) => line.startsWith("reads "))).toEqual([
      "reads version 1 of listing 7",
    ]);
    expect(heard).not.toContain("saver settles");
    expect(saver.where).toBe(onSalt);
  });

  it("compares identical writing without treating a recorded bookmark as a change", async () => {
    const { writing, state } = windowWith();
    writing.compareVersion({
      ...chosen,
      script: {
        ...station,
        annotations: { list: [{ id: "b", kind: "bookmark" }], anchors: [[[0, 3, "b"]]] },
      },
    });
    expect(state.compared?.changes).toEqual([]);
    writing.filesChanged([{ path: draftPath(salt.folder, FIRST) }]);
    expect(state.previewShown).toBe(false);
  });

  function compared(
    onScreen = [action("Again."), action("Again.")],
    other = [action("Again."), action("Gone.")],
  ) {
    const { editor, view } = laidOutEditor(onScreen);
    const opened = windowWithMenus(editor);
    opened.saver.snapshot = () => ({ ...station, elements: fromDocument(view.state.doc) });
    opened.saver.stillShows = () => true;
    opened.state.other = writeDraft({ ...station, elements: other });
    return { ...opened, editor, view };
  }

  async function jumped() {
    const opened = compared();
    opened.writing.compareWith(REWRITE);
    await opened.writing.idle();
    opened.state.compared?.goTo(1, { filter: "changed", top: 40 });
    return opened;
  }

  it("still goes to a change after a bookmark is removed from the pane over the comparison", async () => {
    const { view, writing, state } = compared();
    expect(addBookmark("b")(view.state, view.dispatch)).toBe(true);
    writing.compareWith(REWRITE);
    await writing.idle();
    expect(removeAnnotation("b")(view.state, view.dispatch)).toBe(true);
    state.compared?.goTo(1, { filter: "all", top: 0 });
    expect(state.previewShown).toBe(false);
    expect(view.state.selection.head).toBe(textStart(view.state.doc, 1));
  });

  it("follows the jumped passage to its new element after an element is added above it", async () => {
    const { view, writing, state, draftButton, labelled } = compared(
      [action("Keep."), action("Here.")],
      [action("Keep."), action("Gone.")],
    );
    writing.compareWith(REWRITE);
    await writing.idle();
    state.compared?.goTo(1, { filter: "changed", top: 40 });
    view.dispatch(view.state.tr.insert(0, toDocument([action("FADE IN:")]).child(0)));
    draftButton.click();
    labelled("Back to comparison").click();
    expect(state.returning).toEqual({ filter: "changed", top: 40, element: 2 });
    const starts = state.compared?.changes.map((change) =>
      change.kind === "ambiguous" ? [change.kind] : [change.kind, change.to.start],
    );
    expect(starts).toEqual([
      ["added", 0],
      ["changed", 2],
    ]);
  });

  it("keeps Alt+Left independent and refreshes against the original baseline on return", async () => {
    const { view, editor, state, draftButton, labelled, heard } = await jumped();
    expect(state.previewShown).toBe(false);
    expect(view.state.selection.head).toBe(textStart(view.state.doc, 1));
    editor.goBack();
    expect(view.state.selection.head).toBe(1);
    view.dispatch(
      view.state.tr.insertText(
        "Gone.",
        textStart(view.state.doc, 1),
        view.state.doc.content.size - 1,
      ),
    );
    draftButton.click();
    labelled("Back to comparison").click();
    expect(state.previewShown).toBe(true);
    expect(state.compared?.changes).toEqual([]);
    expect(heard.filter((line) => line.startsWith("reads "))).toHaveLength(1);
    expect(undo(view.state, view.dispatch)).toBe(true);
    expect(view.state.doc.child(1).textContent).toBe("Again.");
  });

  it.each([
    ["Load", (writing: WritingWindow) => writing.show(tideOpening)],
    ["draft replacement", (writing: WritingWindow) => writing.replace(tideOpening)],
    ["a new comparison", (writing: WritingWindow) => writing.compareWith(REWRITE)],
    [
      "an incoming baseline",
      (writing: WritingWindow) => writing.filesChanged([{ path: draftPath(salt.folder, REWRITE) }]),
    ],
    [
      "an incoming manifest",
      (writing: WritingWindow) => writing.filesChanged([{ path: manifestPath(salt.folder) }]),
    ],
  ] as const)("forgets the return path on %s", async (_, replace) => {
    const { writing, draftButton } = await jumped();
    replace(writing);
    await writing.idle();
    draftButton.click();
    expect(document.querySelector("#draft-menu")?.textContent).not.toContain("Back to comparison");
  });

  it("ends an open comparison when its baseline changes, not for other projects", async () => {
    const { writing, state } = windowWith();
    writing.compareWith(REWRITE);
    await writing.idle();
    writing.filesChanged([{ path: draftPath(tide.folder, REWRITE) }]);
    expect(state.previewShown).toBe(true);
    writing.filesChanged([{ path: draftPath(salt.folder, REWRITE) }]);
    expect(state.previewShown).toBe(false);
  });

  it("discards a comparison if the script changed during the read", async () => {
    const { writing, state } = windowWith();
    writing.compareWith(REWRITE);
    state.unchanged = false;
    await writing.idle();
    expect(state.previewShown).toBe(false);
  });

  it("holds the window while it reads the other draft without opening it, then shows the draft as on screen against it, saving nothing", async () => {
    const { writing, heard, regions, state, drafts } = windowWith();
    const opened = vi.spyOn(drafts, "read");
    const activated = vi.spyOn(drafts, "activate");
    writing.compareWith(REWRITE);
    expect(regions.every((region) => region.inert)).toBe(true);
    expect(writing.busy()).toBe(true);
    expect(writing.draftPlace()).toBeNull();
    await settled();
    expect(regions.some((region) => region.inert)).toBe(false);
    expect(heard).toEqual([
      "saver snapshot",
      "reads Salt Line/Rewrite.tir without opening it",
      "sync woken",
      "title page closes",
      "preview compares First Draft with Rewrite",
      "preview focus",
    ]);
    expect(state.compared?.changes).toEqual([
      {
        kind: "removed",
        from: {
          start: 0,
          lines: [{ type: "sceneHeading", text: "INT. DOCK - NIGHT", marked: [] }],
          scene: 1,
          heading: "INT. DOCK - NIGHT",
          page: 1,
        },
        to: { start: null, lines: [], scene: 0, heading: "", page: 1 },
      },
      {
        kind: "added",
        from: { start: null, lines: [], scene: 1, heading: "INT. DOCK - NIGHT", page: 1 },
        to: {
          start: 0,
          lines: [{ type: "sceneHeading", text: "INT. STATION - NIGHT", marked: [] }],
          scene: 1,
          heading: "INT. STATION - NIGHT",
          page: 1,
        },
      },
    ]);
    expect(opened).not.toHaveBeenCalled();
    expect(activated).not.toHaveBeenCalled();
  });

  it("asks nothing while another draft action holds the window", () => {
    const { writing, heard } = windowWith();
    writing.compareWith(REWRITE);
    heard.splice(0);
    writing.compareWith(REWRITE);
    expect(heard).toEqual([]);
  });

  const newer = writeDraft(dock).replace('"version": 1', '"version": 3');
  it.each([
    ["a damaged draft", "{", readDraftError("{")],
    [
      "a draft from a newer Tir",
      newer,
      "This draft was saved by a newer version of Tir (draft format 3; this version reads format 2). Update Tir to open it.",
    ],
    [
      "a draft Tir can't read",
      new CommandError("other", "Tir could not read Rewrite.tir: it is missing."),
      "Tir could not read Rewrite.tir: it is missing.",
    ],
  ])(
    "refuses %s with the reason, showing nothing and leaving the draft",
    async (_, other, reason) => {
      const { writing, heard, regions, state } = windowWith();
      state.other = other;
      writing.compareWith(REWRITE);
      await settled();
      expect(heard).toEqual([
        "saver snapshot",
        "reads Salt Line/Rewrite.tir without opening it",
        `tell: ${COULD_NOT_COMPARE}: ${reason}`,
        "sync woken",
        "editor focus",
      ]);
      expect(state.previewShown).toBe(false);
      expect(regions.some((region) => region.inert)).toBe(false);
    },
  );

  it("opens from Compare with in the draft menu, reading only the draft chosen", async () => {
    const { draftButton, labelled, heard, menuShown, state } = windowWithMenus();
    draftButton.click();
    labelled(COMPARE_WITH).click();
    heard.splice(0);
    (document.querySelector(".draft-counterpart") as HTMLButtonElement).click();
    expect(menuShown("draft-menu")).toBe(false);
    await settled();
    expect(heard[1]).toBe("reads Salt Line/Rewrite.tir without opening it");
    expect(state.compared?.other).toBe("Rewrite");
  });
});

function readDraftError(text: string): string {
  const read = readDraft(text);
  if (read.ok) throw new Error("It read");
  expect(read.error).toMatch(/^The draft file is damaged: it is not complete JSON/);
  return read.error;
}

describe("the screenplay overview (brief, Screenplay overview)", () => {
  inMountedEditors();

  it("counts the script on screen with its unsaved edits, on the editor's pages, each time it opens", () => {
    const { editor, view, projection } = laidOutEditor([
      heading("INT. ROOM"),
      action("A door opens."),
      cue("ADA"),
      dialogue("Come in."),
    ]);
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, 1, 4)));
    expect(addNote("n", "Private words")(view.state, view.dispatch)).toBe(true);
    const { heard, state, draftButton, labelled } = windowWithMenus(editor);
    const open = () => {
      draftButton.click();
      labelled(SCREENPLAY_OVERVIEW).click();
      return state.counted?.totals;
    };
    const lines = () => state.counted?.lengths.scenes.map((scene) => scene.lines);
    const speaking = () =>
      state.counted?.characters.ranked.map(({ name, words }) => `${name} ${words}`);
    const places = () => state.counted?.locations.ranked.map(({ name }) => name);
    expect(open()).toEqual({ pages: 1, scenes: 1, words: 8, dialogue: 2, action: 3 });
    expect(lines()).toEqual([4]);
    expect(speaking()).toEqual(["ADA 2"]);
    expect(places()).toEqual(["ROOM"]);
    expect(heard).toEqual(["title page closes", "preview shows the overview", "preview focus"]);
    view.dispatch(
      view.state.tr.insertText("Rain falls. ".repeat(400), textStart(view.state.doc, 1)),
    );
    const { pageCount } = projection.map;
    expect(pageCount).toBeGreaterThan(1);
    expect(open()).toEqual({ pages: pageCount, scenes: 1, words: 808, dialogue: 2, action: 803 });
    expect(lines()).toEqual([84]);
    editor.open([action("Dust.")]);
    expect(open()).toEqual({ pages: 1, scenes: 0, words: 1, dialogue: 0, action: 1 });
    expect(speaking()).toEqual([]);
    expect(places()).toEqual([]);
  });

  it("counts once each time it opens, not for typing or the menu it opens from", () => {
    const { editor, view } = laidOutEditor([action("Rain.")]);
    const { writing, draftButton, labelled } = windowWithMenus(editor);
    const counts = vi.mocked(overviewOf).mockClear();
    const type = () => view.dispatch(view.state.tr.insertText("More ", 1));
    type();
    draftButton.click();
    draftButton.click();
    expect(counts).not.toHaveBeenCalled();
    draftButton.click();
    labelled(SCREENPLAY_OVERVIEW).click();
    expect(counts).toHaveBeenCalledTimes(1);
    writing.uncoverScript();
    type();
    expect(counts).toHaveBeenCalledTimes(1);
  });

  it("ends reading first, as a version preview does", () => {
    const { writing, heard, state } = windowWith();
    writing.toggleReading();
    heard.splice(0);
    writing.showOverview();
    expect(state.reading).toBe(false);
    expect(heard).toEqual([
      "editor stops reading",
      "desk shows writing",
      "title page closes",
      "preview shows the overview",
      "preview focus",
    ]);
  });

  it("doesn't open while a draft action, a close or incoming changes hold the draft", async () => {
    const { writing, state } = windowWith();
    writing.exportDraft({ kind: "exportFdx" });
    writing.showOverview();
    await settled();
    writing.closingChanged(true);
    writing.showOverview();
    writing.closingChanged(false);
    writing.syncingChanged(true);
    writing.showOverview();
    expect(state.counted).toBeNull();
  });

  describe("comparing its scene lengths with another draft", () => {
    const THIRD = "Third.tir";
    const washing = [heading("EXT. YARD"), action("Washing.")];
    const rain = [heading("INT. DOCK"), action("Rain.")];
    const RAIN_THEN_WASHING = writeDraft({ ...station, elements: [...rain, ...washing] });

    function overviewOver(files = [FIRST, REWRITE, THIRD]) {
      const laidOut = laidOutEditor([...rain, action("Wind."), ...washing]);
      const { root, preview } = previewOver(laidOut, () => opened.writing);
      const opened = windowWith({ editor: laidOut.editor, preview });
      const { writing, saver, state, heard } = opened;
      saver.where = { project: project("Salt Line", files), file: FIRST };
      state.other = RAIN_THEN_WASHING;
      writing.showOverview();
      const figures = root.querySelector(".overview-figures");
      heard.splice(0);
      const choices = () => [
        ...root.querySelectorAll<HTMLButtonElement>(".overview-baselines button"),
      ];
      return {
        ...opened,
        ...laidOut,
        root,
        choices,
        offered: () =>
          choices().map((draft) => `${draft.textContent} ${draft.getAttribute("aria-pressed")}`),
        changes: () =>
          [...root.querySelectorAll(".overview-changes tbody tr")].map(
            (row) => row.lastElementChild?.textContent,
          ),
        keepsItsFigures: () => !root.hidden && root.contains(figures),
      };
    }

    it("reads the draft chosen, only when chosen, holding the window and changing neither draft", async () => {
      const { choices, offered, changes, writing, heard, regions, view, drafts, keepsItsFigures } =
        overviewOver();
      const opened = vi.spyOn(drafts, "read");
      const before = view.state;
      await settled();
      expect([offered(), changes(), heard]).toEqual([["Rewrite false", "Third false"], [], []]);
      choices()[0]?.click();
      choices()[1]?.click();
      expect(regions.every((region) => region.inert)).toBe(true);
      await writing.idle();
      expect(regions.some((region) => region.inert)).toBe(false);
      expect(heard).toEqual([
        "saver snapshot",
        "reads Salt Line/Rewrite.tir without opening it",
        "sync woken",
        "projects idle",
      ]);
      expect([offered(), changes()]).toEqual([
        ["Rewrite true", "Third false"],
        ["+1", "0"],
      ]);
      expect(document.activeElement).toBe(choices()[0]);
      expect(keepsItsFigures()).toBe(true);
      expect(view.state).toBe(before);
      expect(opened).not.toHaveBeenCalled();
    });

    it.each([
      ["a damaged draft", "{", readDraftError("{")],
      [
        "a draft that is gone",
        new CommandError("other", "Tir could not read Third.tir: it is missing."),
        "Tir could not read Third.tir: it is missing.",
      ],
    ])(
      "keeps the overview and the changes it shows when it refuses %s",
      async (_, other, reason) => {
        const { choices, offered, changes, writing, heard, state, keepsItsFigures } =
          overviewOver();
        choices()[0]?.click();
        await writing.idle();
        state.other = other;
        choices()[1]?.click();
        await writing.idle();
        expect(heard).toContain(`tell: ${COULD_NOT_COMPARE}: ${reason}`);
        expect([offered(), changes()]).toEqual([
          ["Rewrite true", "Third false"],
          ["+1", "0"],
        ]);
        expect(keepsItsFigures()).toBe(true);
        expect(document.activeElement).toBe(choices()[1]);
      },
    );

    it("drops a result that arrives after the script changed or Tir began to close, keeping the overview", async () => {
      const { choices, changes, writing, state, keepsItsFigures } = overviewOver();
      state.unchanged = false;
      choices()[0]?.click();
      await writing.idle();
      expect([changes(), keepsItsFigures()]).toEqual([[], true]);
      expect(document.activeElement).toBe(choices()[0]);
      state.unchanged = true;
      choices()[0]?.click();
      writing.closingChanged(true);
      await writing.idle();
      writing.closingChanged(false);
      expect([changes(), keepsItsFigures()]).toEqual([[], true]);
      choices()[0]?.click();
      await writing.idle();
      expect(changes()).toEqual(["+1", "0"]);
    });

    it("drops a result for a draft no longer on screen", async () => {
      const { choices, changes, writing, saver } = overviewOver();
      choices()[0]?.click();
      saver.where = { project: tide, file: FIRST };
      await writing.idle();
      expect(changes()).toEqual([]);
    });

    it("asks nothing while the window is held", () => {
      const { choices, writing, heard } = overviewOver();
      writing.hold(true);
      heard.splice(0);
      choices()[0]?.click();
      expect(heard).toEqual([]);
    });

    it("drops the changes alone when their draft comes in changed, not another project's or draft's", async () => {
      const { choices, offered, changes, writing, keepsItsFigures } = overviewOver();
      choices()[0]?.click();
      await writing.idle();
      writing.filesChanged([
        { path: draftPath(tide.folder, REWRITE) },
        { path: draftPath(salt.folder, THIRD) },
      ]);
      expect(changes()).toEqual(["+1", "0"]);
      writing.filesChanged([{ path: draftPath(salt.folder, REWRITE) }]);
      expect([offered(), changes()]).toEqual([["Rewrite false", "Third false"], []]);
      expect(keepsItsFigures()).toBe(true);
    });

    it("offers the project's drafts anew when its project file comes in changed", async () => {
      const { choices, offered, changes, writing, root, keepsItsFigures } = overviewOver();
      choices()[0]?.click();
      await writing.idle();
      writing.filesChanged([{ path: manifestPath(salt.folder) }]);
      expect(changes()).toEqual([]);
      writing.follow({ project: project("Salt Line", [FIRST, THIRD, "Fourth.tir"]), file: FIRST });
      expect(offered()).toEqual(["Third false", "Fourth false"]);
      expect(keepsItsFigures()).toBe(true);
      expect(document.activeElement).toBe(root);
    });

    it("has nothing to offer for a project's only draft", () => {
      const { choices, root, keepsItsFigures } = overviewOver([FIRST]);
      expect(choices()).toEqual([]);
      expect(root.textContent).toContain("No other draft to compare with");
      expect(keepsItsFigures()).toBe(true);
    });
  });
});

describe("restoring a version (brief, Earlier versions)", () => {
  const early: Script = {
    titlePage: { ...station.titlePage, title: "Early" },
    elements: [{ type: "action", text: "Rain on the glass." }],
  };

  it("saves the draft first, then opens the version as a new draft in place of the preview, once however often it is asked", async () => {
    const { writing, heard, state, places, regions, created, clear } = windowWith();
    writing.open({ script: station, place: onSalt, name: "Salt Line" });
    clear();
    state.previewShown = true;
    writing.changeDraft({ kind: "restore", name: "Early", script: early });
    expect(regions.every((region) => region.inert)).toBe(true);
    expect(writing.draftPlace()).toBeNull();
    writing.changeDraft({ kind: "restore", name: "Early", script: early });
    await settled();
    expect(created).toEqual([writeDraft(early)]);
    expect(places.kept).toEqual(["Salt Line/First Draft.tir at 0:5 in INT. STATION - NIGHT"]);
    expect(state.previewShown).toBe(false);
    expect(heard.slice(0, 3)).toEqual(["saver settles", "creates Early", "sync woken"]);
    expect(heard).toContain("preview closes");
    expect(heard.indexOf("preview closes")).toBeLessThan(
      heard.indexOf(`editor opens ${JSON.stringify(early.elements)}`),
    );
    expect(heard).toContain("saver opened Salt Line/Early.tir");
    expect(heard).toContain("draft menu at Early.tir");
    expect(heard).not.toContain("preview focus");
  });

  it("keeps the preview, with focus back in it, when the draft on screen can't be saved", async () => {
    const { writing, heard, state, created } = windowWith();
    state.previewShown = true;
    state.saved = false;
    writing.changeDraft({ kind: "restore", name: "Early", script: early });
    await settled();
    expect(created).toEqual([]);
    expect(state.previewShown).toBe(true);
    expect(heard).toEqual([
      "saver settles",
      "draft tells Tir could not save “First Draft”",
      "sync woken",
      "preview focus",
    ]);
  });

  it("withdraws the naming step as changes come in, as the draft menu is", () => {
    const { writing, heard } = windowWith();
    writing.syncingChanged(true);
    expect(heard).toEqual(["draft menu withdrawn", "export menu withdrawn", "preview withdrawn"]);
    expect(writing.draftPlace()).toBeNull();
    heard.splice(0);
    writing.syncingChanged(false);
    expect(heard).toEqual([]);
  });
});

describe("reading mode (brief, Look)", () => {
  const STARTS = ["editor starts reading", "desk shows reading"];
  const ENDS = ["editor stops reading", "desk shows writing"];

  function reading() {
    const opened = windowWith();
    opened.writing.toggleReading();
    opened.clear();
    return opened;
  }

  const readOnly = (state: { writable: boolean; reading: boolean }) =>
    !state.writable || state.reading;

  it("enters over the title page or a version preview, leaving them, and takes the keys to the script", () => {
    const { writing, heard, state } = windowWith();
    state.previewShown = true;
    writing.toggleReading();
    expect(heard).toEqual(["title page closes", "preview closes", ...STARTS, "editor focus"]);
    expect(state.reading).toBe(true);
    heard.splice(0);
    writing.toggleReading();
    expect(heard).toEqual([...ENDS, "editor focus"]);
    expect(readOnly(state)).toBe(false);
  });

  it("leaves the keys in Find's field when entered from there", () => {
    const { writing, heard } = windowWith();
    const find = document.createElement("div");
    find.className = "find-bar";
    const query = document.createElement("input");
    find.append(query);
    document.body.append(find);
    query.focus();
    writing.toggleReading();
    expect(heard).toEqual(["title page closes", ...STARTS]);
    expect(document.activeElement).toBe(query);
  });

  it("neither enters nor leaves by key while a dialog, Projects, a draft action or a close holds the window", async () => {
    const { writing, heard, state } = windowWith();
    for (const hold of ["menuDialog", "shortcutsOpen", "screenShown"] as const) {
      state[hold] = true;
      writing.toggleReading();
      state[hold] = false;
    }
    writing.closingChanged(true);
    writing.toggleReading();
    writing.closingChanged(false);
    writing.exportDraft({ kind: "exportFdx" });
    writing.toggleReading();
    await settled();
    expect(heard).not.toContain(STARTS[0]);
    writing.toggleReading();
    state.menuDialog = true;
    writing.toggleReading();
    expect(state.reading).toBe(true);
  });

  it("stays read-only through a save, a hold as changes come in, a cancelled close, an export and the shortcut sheet", async () => {
    const { writing, heard, state } = reading();
    writing.fileKey("save");
    await settled();
    writing.hold(true);
    expect(readOnly(state)).toBe(true);
    writing.hold(false);
    writing.closingChanged(true);
    writing.closingChanged(false);
    writing.exportDraft({ kind: "exportFdx" });
    await settled();
    writing.toggleShortcuts();
    writing.toggleShortcuts();
    writing.windowBlurred();
    expect(heard).toContain("saver settles");
    expect(heard).toContain("exported to ~/Downloads/Salt-Line.fdx");
    expect(heard).not.toContain(ENDS[0]);
    expect(state.reading).toBe(true);
    expect(state.writable).toBe(true);
    expect(readOnly(state)).toBe(true);
  });

  it.each([
    ["Projects", (writing: WritingWindow) => writing.showProjects(), "screen shows"],
    [
      "the title page",
      (writing: WritingWindow, state: { previewShown: boolean }) => {
        state.previewShown = true;
        writing.leaveForTheTitlePage();
      },
      "preview closes",
    ],
    [
      "a draft action",
      (writing: WritingWindow) => writing.changeDraft({ kind: "rename", name: "Rewrite" }),
      "saver settles",
    ],
    [
      "a version preview",
      (writing: WritingWindow) => writing.previewVersion(chosen),
      "preview shows",
    ],
    ["a comparison", (writing: WritingWindow) => writing.compareWith(REWRITE), "preview compares"],
    ["Load", (writing: WritingWindow) => writing.show(tideOpening), "editor opens"],
    ["a catch-up", (writing: WritingWindow) => writing.replace(tideOpening), "editor opens"],
    ["the script closing", (writing: WritingWindow) => writing.closeScript(), "editor opens"],
    [
      "a refused PDF's problem",
      (writing: WritingWindow) =>
        writing.exportDraft({ kind: "exportPdf", script: station, titlePage: "standard" }),
      "editor selects",
    ],
    [
      "the formatting warning",
      (writing: WritingWindow) => writing.goToWarning({ finding: 2 }, station),
      "goes to finding",
    ],
  ])(
    "ends first as %s takes the window, which then opens a script to write in",
    async (_, end, then) => {
      const { writing, heard, state } = reading();
      state.chosen = SIGN;
      end(writing, state);
      await settled();
      const ended = heard.indexOf(ENDS[0] as string);
      expect(ended).toBeGreaterThanOrEqual(0);
      expect(heard.slice(ended, ended + 2)).toEqual(ENDS);
      expect(heard.findIndex((line) => line.startsWith(then))).toBeGreaterThan(ended);
      expect(heard.filter((line) => line === ENDS[0])).toHaveLength(1);
      expect(readOnly(state)).toBe(false);
    },
  );

  it("goes on reading when a warning finds the draft changed since it was checked", () => {
    const { writing, heard, state } = reading();
    state.unchanged = false;
    writing.goToWarning({ finding: 2 }, station);
    expect(heard).toEqual([`toast: ${CHANGED_SINCE_CHECKED}`, "editor focus"]);
    expect(state.reading).toBe(true);
  });
});
