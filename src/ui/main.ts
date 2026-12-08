import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { readDraft } from "../core/draft-file.ts";
import {
  type BackupStatus,
  type BroughtIn,
  type Checked,
  type Coverage,
  combinedMessage,
  NOT_CONNECTED,
  UPDATED,
} from "./backup.ts";
import { BackupPanel } from "./backup-panel.ts";
import { atLaunch, type Combined, type Described, lastProjectAfterSync } from "./combining.ts";
import { Desk, sceneFocusControl } from "./desk.ts";
import { DraftMenu } from "./draft-menu.ts";
import { changeDraft, type DraftAction } from "./drafts.ts";
import { mountEditor } from "./editor.ts";
import { findBar } from "./find-bar.ts";
import { formattingCheck } from "./formatting-check.ts";
import {
  addToDictionary,
  createDraft,
  createProject,
  deleteDraft,
  deleteProject,
  libraryPlace,
  listLibrary,
  readDictionary,
  readDraftText,
  readDraftToCount,
  renameDraft,
  renameProject,
  saveDraft,
  setActiveDraft,
} from "./library.ts";
import {
  emptyScript,
  FIRST_DRAFT,
  listenForFileKeys,
  type Opening,
  openAtLaunch,
  projectName,
  UNTITLED,
  unplaced,
} from "./opening.ts";
import { pagePosition } from "./page-position.ts";
import { makePdf } from "./pdf-export.ts";
import { PageCounter, Projects } from "./projects.ts";
import { ProjectsScreen } from "./projects-screen.ts";
import {
  closer,
  DraftChanged,
  type Place,
  Saver,
  type SaveState,
  savingPlugin,
  textsInWorker,
} from "./saving.ts";
import { loadSettings, settingsSaver } from "./settings-file.ts";
import { ShortcutsSheet } from "./shortcuts.ts";
import { sceneSidebar } from "./sidebar.ts";
import { workerChecker } from "./spell-checker.ts";
import { spellCheck } from "./spelling.ts";
import { statusIndicator } from "./status-indicator.ts";
import { Sync } from "./sync.ts";
import { SyncBanner } from "./sync-banner.ts";
import { TitlePageView } from "./title-page.ts";
import { elementToolbar, formatToolbar, historyToolbar } from "./toolbar.ts";
import { fitTopBar } from "./top-bar.ts";

const byId = (id: string) => document.getElementById(id) as HTMLElement;
const tell = (title: string, message: string): Promise<void> =>
  invoke<void>("tell", { title, message }).catch(console.error);

async function createInLibrary(...args: Parameters<typeof createProject>) {
  const { project, warning } = await createProject(...args);
  // Creation reached the library. Let the saver use its place even while
  // the writer is being told that the directory sync failed.
  if (warning) void tell("Project created, but not confirmed on disk", warning);
  return project;
}

/** How long launch waits for GitHub before opening the last draft anyway. */
const LAUNCH_WAIT_MS = 3000;

/**
 * At launch, what the other computer backed up comes in before the last
 * draft opens, combined with this machine's changes if both have some
 * (`combining.ts`), once GitHub has answered; a slow or offline GitHub
 * holds nothing up, and sync brings it in later (`sync.ts`).
 */
async function bringInAtLaunch(): ReturnType<typeof atLaunch> {
  try {
    const recovered = await invoke<BroughtIn | null>("recover_inbound");
    if (recovered?.result === "updated") {
      return { changes: recovered.changes, moves: recovered.moves, notes: null };
    }
    if (recovered?.result === "failed") return null;
    await invoke<BackupStatus>("backup_at_launch", { within: LAUNCH_WAIT_MS });
    return await atLaunch(
      {
        describe: () => invoke<Described>("describe_divergence"),
        bringIn: () => invoke<BroughtIn>("bring_in", { keep: null, mayDelete: true }),
        combine: (plan) => invoke<Combined>("combine", { plan }),
      },
      new Date(),
    );
  } catch (error) {
    console.error("Tir could not bring in changes at launch:", error);
    return null;
  }
}

// The settings come first, so the script opens at the zoom it was left at
// and Tir knows the project it showed last.
const settings = await loadSettings();
// Only the development build can open the editor harness's test scripts.
// A static import would put the fixtures' eager initialization in the release bundle.
const fixture = import.meta.env.DEV ? new URLSearchParams(location.search).get("fixture") : null;
const broughtAtLaunch = fixture ? null : await bringInAtLaunch();
const { opening, problem } = fixture
  ? {
      opening: unplaced((await import("./dev-fixtures.ts")).devScript(fixture)),
      problem: null,
    }
  : await openAtLaunch(lastProjectAfterSync(settings.project, broughtAtLaunch), {
      list: listLibrary,
      read: readDraftText,
    });

const title = byId("title");
const projectShown = () => title.textContent ?? "";
const texts = textsInWorker();
let showSaved: (state: SaveState, problem: string | null, immediate?: boolean) => void = () => {};
// The saved state as last heard, for the Projects screen's top bar and the
// backup panel.
let lastSaved: { state: SaveState; problem: string | null } = { state: "saved", problem: null };
let screen: ProjectsScreen | undefined;
let draftMenu: DraftMenu | undefined;
let desk: Desk | undefined;
/** A committed change could not be rebound; edited text can be exported, not saved over it. */
let unavailablePlace: Place | null = null;
const saver = new Saver(
  {
    texts,
    write(place, made, copyOnly) {
      if (place === unavailablePlace) {
        throw new DraftChanged("Tir could not verify the draft on disk after bringing in changes");
      }
      return saveDraft(place.project, place.file, made, copyOnly);
    },
    async create(script, made) {
      const name = projectName(script.titlePage, UNTITLED);
      const project = await createInLibrary(await listLibrary(), name, FIRST_DRAFT, made);
      return { project, file: project.info.activeDraft };
    },
  },
  {
    state: (state, why, immediate) => {
      lastSaved = { state, problem: why };
      showSaved(state, why, immediate);
      if (screen?.shown) screen.saved(state, why);
    },
    failed: (message) => void tell(`Tir could not save “${projectShown()}”`, message),
    placed: (place) => {
      const { project } = place;
      title.textContent = project.info.name;
      showDraft(place);
      desk?.set({ project: project.folder });
    },
  },
);
// A dialog of the draft menu's or the backup panel's, or the keyboard
// shortcuts, keeps the window's keys, as a dialog does.
const shortcuts = new ShortcutsSheet(() => focusWritingWindow());
let openingBackup = false;
const dialogOpen = () =>
  openingBackup ||
  !!screen?.dialogOpen ||
  !!draftMenu?.dialogOpen ||
  backupPanel.dialogOpen ||
  shortcuts.open;
/** Opens the keyboard shortcuts, or closes them; not over another dialog or while Tir is busy. */
function toggleShortcuts(): void {
  if (!shortcuts.open && (draftAction || closing || dialogOpen())) return;
  shortcuts.toggle();
}
// Whether F7 and F8 may take the caret to a misspelling or finding.
const canNavigate = () => !draftAction && !closing && !screen?.shown && !dialogOpen();
const topbar = byId("topbar");
const find = findBar(topbar, (text) => desk?.toast(text));
const { plugin: checkSpelling, refreshDictionary } = spellCheck(
  workerChecker(),
  { read: readDictionary, add: addToDictionary },
  canNavigate,
  () => titlePage.close(),
  (text) => desk?.toast(text),
  (title, message) => void tell(title, message),
  (message) =>
    void invoke("announce_spelling", { message }).catch((error) =>
      console.error("Tir could not announce the spelling finding:", error),
    ),
);
// With nothing to open, the editor holds an empty script, unseen behind the
// Projects screen.
const editor = mountEditor(byId("pages"), (opening?.script ?? emptyScript()).elements, {
  zoom: settings.zoom,
  topOverlay: () => (getComputedStyle(topbar).pointerEvents === "none" ? 0 : topbar.offsetHeight),
  plugins: (projection, zoom, script) => [
    historyToolbar(byId("history")),
    elementToolbar(byId("elements"), toggleShortcuts),
    formatToolbar(byId("formats"), toggleShortcuts),
    sceneFocusControl(byId("bar-right"), projection, () => {
      titlePage.close();
      find.flushQuery();
    }),
    sceneSidebar(byId("sidebar"), projection, zoom, () => titlePage.close()),
    pagePosition(byId("status-right"), projection, zoom, () => titlePage.close()),
    formattingCheck(
      byId("status-right"),
      script,
      projection,
      zoom,
      () => titlePage.close(),
      canNavigate,
      (text) => desk?.toast(text),
    ),
    checkSpelling,
    find.plugin,
    savingPlugin(saver),
  ],
});
const titlePage = new TitlePageView(
  byId("title-page"),
  byId("pages"),
  (page) => saver.editTitlePage(page),
  () => editor.view.focus(),
);
// After the page position and formatting count, at the status bar's right
// end: the indicator opens the backup panel.
let backup: BackupStatus = NOT_CONNECTED;
/** Whether Tir is bringing in changes from the other computer, which the indicator says. */
let updating = false;
/** Backup's status as the window shows it, while Tir brings changes in too. */
const shownBackup = (): BackupStatus => (updating ? { ...backup, state: "updating" } : backup);
const backupPanel = new BackupPanel(byId("statusbar"), {
  status: shownBackup,
  saved: () => lastSaved,
  place: libraryPlace,
  backUpNow: () => backUpSaved("back_up_now"),
  resume: () => backUpSaved("resume_backup"),
  connect: (address) => invoke<Checked>("connect_repository", { address }),
  async openBackup(address) {
    await draftAction;
    await projects.idle();
    if (closing || !backupPanel.dialogOpen) return false;
    openingBackup = true;
    setEditable();
    screen?.setEditable(false);
    let opened = false;
    try {
      if (!(await saver.settle())) {
        throw new Error(saver.failure ?? "Tir could not save the current draft.");
      }
      await settingsFile.written();
      if (!closing && backupPanel.dialogOpen) {
        opened = await invoke<boolean>("open_existing_backup", { address });
      }
      return opened;
    } finally {
      if (!opened) {
        openingBackup = false;
        setEditable();
        screen?.setEditable(!closing);
        wakeSync();
      }
    }
  },
  async library() {
    const { projects } = await listLibrary();
    const drafts = projects.reduce((count, project) => count + project.info.drafts.length, 0);
    return { projects: projects.length, drafts };
  },
  toast: (text) => desk?.toast(text),
  focusScript: focusWritingWindow,
});
// Not while Tir closes: closing has closed the panel.
const indicator = statusIndicator(byId("status-right"), (anchor) => {
  if (!closing) backupPanel.toggle(anchor);
});
showSaved = (state, problem, immediate) => {
  indicator.saved(state, problem, immediate);
  backupPanel.update();
};
/** Shows backup's status, or Tir bringing changes in, wherever it shows. */
const showBackup = () => {
  const status = shownBackup();
  indicator.backup(status);
  screen?.backup(status);
  backupPanel.update();
};
const heardBackup = (status: BackupStatus) => {
  // An answer can reach the page after a newer status.
  if (status.version < backup.version) return;
  backup = status;
  showBackup();
  void sync?.heard(status);
};
/**
 * Saves the script on screen, then asks backup to `command`; how backup
 * stands then. A failed save is told each time, as Ctrl+S tells it, since
 * a backup without the script on screen is not what the writer asked for.
 */
async function backUpSaved(command: "back_up_now" | "resume_backup"): Promise<BackupStatus | null> {
  if (await saver.settle()) return invoke<BackupStatus | null>(command);
  await tell(`Tir could not save “${projectShown()}”`, saver.failure ?? "");
  return null;
}
/**
 * How much of the project `folder`, or its draft `file`, GitHub holds. For
 * the project on screen only once the script is saved and stays so while
 * Git looks: the warning must not vouch for a script whose edits are not
 * on disk.
 */
async function backupOf(folder: string, file?: string): Promise<Coverage> {
  const ask = () =>
    invoke<Coverage>("backup_of", { folder, draft: file ?? null }).catch(() => "unknown" as const);
  if (saver.where?.project.folder !== folder) return ask();
  if (!(await saver.settle(true))) return "unknown";
  const saved = lastSaved;
  const coverage = await ask();
  // The writer can return to the script while Git checks its history.
  return saved === lastSaved ? coverage : "unknown";
}
const settingsFile = settingsSaver();
// Over the script, below the top bar: the other computer changed the draft
// on screen while the writer is working in it here.
const banner = new SyncBanner(() => void sync?.load());
banner.onHidden = () => {
  if (!dialogOpen()) focusWritingWindow();
};
let sync: Sync | undefined;
const wakeSync = () => queueMicrotask(() => void sync?.changed());
// A dialog's close event does not bubble. All its handlers finish before sync checks the window.
document.addEventListener("close", wakeSync, true);
/** Gives focus back to the title page when it shows, else to the script, where it scrolled. */
function focusScript(): void {
  if (titlePage.focus()) return;
  // WebKit scrolls to the old selection when focus returns to it.
  const x = scrollX;
  const y = scrollY;
  editor.view.focus();
  scrollTo(x, y);
}

function focusWritingWindow(): void {
  if (screen?.shown) screen.focus();
  else focusScript();
}
desk = new Desk(
  editor,
  settings,
  settingsFile.save,
  {
    topbar,
    sidebar: byId("sidebar"),
    statusBar: byId("statusbar"),
    statusLeft: byId("status-left"),
    barLeft: byId("bar-left"),
    barRight: byId("bar-right"),
    pages: byId("pages"),
    canvas: byId("canvas"),
    toast: byId("toast"),
    banner: banner.element,
  },
  focusScript,
  () => backupPanel.dismissForFocusMode(),
  {
    find() {
      titlePage.close();
      find.open();
    },
    shortcuts: toggleShortcuts,
  },
);

fitTopBar({
  bar: topbar,
  left: byId("bar-left"),
  tools: byId("tools"),
  right: byId("bar-right"),
  sidebar: byId("sidebar"),
});

const draftTrigger = byId("draft") as HTMLButtonElement;
const writingWindow = [byId("topbar"), byId("sidebar"), byId("canvas"), byId("statusbar")];
const draftSide = {
  texts,
  read: readDraftText,
  create: createDraft,
  rename: renameDraft,
  remove: deleteDraft,
  activate: setActiveDraft,
  exportFountain: (name: string, text: string) => invoke<void>("export_fountain", { name, text }),
  exportFdx: (name: string, text: string) => invoke<void>("export_fdx", { name, text }),
  pdf: makePdf,
  // The PDF goes as the request's body; a header carries its suggested name.
  exportPdf: (name: string, bytes: Uint8Array) =>
    invoke<void>("export_pdf", bytes, { headers: { "tir-name": encodeURIComponent(name) } }),
  tell,
  ask: (title: string, question: string, yes: string) =>
    invoke<boolean>("ask", { title, question, yes }),
};
let draftAction: Promise<void> | null = null;
let closing = false;
/** Changes from the other computer may replace the draft on screen: it takes no edits meanwhile. */
let holding = false;
/** Tir is bringing in changes from the other computer: no draft action starts. */
let syncing = false;
/** The script and title page take edits unless Tir is closing or replacing them. */
function setEditable(): void {
  const on = !closing && !holding && !openingBackup;
  editor.view.setProps({ editable: () => on });
  titlePage.setEditable(on);
}
function runDraftAction(action: DraftAction): void {
  if (draftAction || closing || openingBackup || screen?.shown || syncing) return;
  for (const part of writingWindow) part.inert = true;
  draftAction = changeDraft(saver, draftSide, action)
    .catch((error: unknown) => {
      console.error(error);
      return null;
    })
    .then((result) => {
      for (const part of writingWindow) part.inert = false;
      draftAction = null;
      // What waited for the action may come in now.
      wakeSync();
      if (result && "opening" in result) {
        showOpening(result.opening);
        if (result.warning) void tell("Delete draft", result.warning);
        return;
      }
      if (result) {
        saver.move(result.moved);
        showDraft(result.moved);
        if (result.warning) void tell("Rename draft", result.warning);
      }
      focusScript();
    });
}

draftMenu = new DraftMenu(draftTrigger, {
  // No draft dialog while another action, the Projects screen or closing has the window.
  place: () => (closing || draftAction || screen?.shown ? null : saver.where),
  list: listLibrary,
  run: runDraftAction,
  backupOf,
});

function showDraft(place: Place | null): void {
  draftMenu?.setPlace(place);
  const draft = place?.project.info.drafts.find(({ file }) => file === place.file);
  titlePage.nameDraft(draft?.name ?? FIRST_DRAFT);
}

/**
 * Shows `next` in place of the draft on screen, as changes from the other
 * computer replace it, leaving the Projects screen over it if it shows.
 */
function replaceOpening(next: Opening): void {
  if (!screen?.shown) {
    showOpening(next);
    return;
  }
  editor.open(next.script.elements);
  shown(next);
  scriptOpen = true;
  screen.focus();
}

const shown = ({ script, place, name }: Opening) => {
  saver.show(place, script.titlePage, editor.view.state.doc, script);
  unavailablePlace = null;
  titlePage.load(script.titlePage);
  title.textContent = name;
  showDraft(place);
  if (place) desk?.set({ project: place.project.folder });
  // Another draft on screen may let what waited come in, or keep it waiting.
  void sync?.changed();
};
/** Whether a script is open in the writing window, for the Projects screen to go back to. */
let scriptOpen = opening !== null;
if (opening) shown(opening);
else saver.show(null, emptyScript().titlePage, editor.view.state.doc);

/** No script is open: the editor holds an empty one, unseen behind the Projects screen. */
function closeScript(): void {
  const empty = emptyScript();
  editor.open(empty.elements);
  saver.show(null, empty.titlePage, editor.view.state.doc);
  unavailablePlace = null;
  title.textContent = "";
  showDraft(null);
  desk?.set({ project: null });
  scriptOpen = false;
}

/** The draft on screen is now at `place`, as after its project was renamed. */
function follow(place: Place): void {
  saver.move(place);
  unavailablePlace = null;
  title.textContent = place.project.info.name;
  showDraft(place);
  desk?.set({ project: place.project.folder });
}

function showOpening(next: Opening): void {
  // The writing window shows first, so the script opens at its top
  // with the caret in it.
  const keepTitle = titlePage.close();
  screen?.hide();
  editor.open(next.script.elements);
  shown(next);
  scriptOpen = true;
  if (keepTitle) titlePage.open();
}

const projects = new Projects(
  saver,
  {
    list: listLibrary,
    read: readDraftText,
    texts,
    create: createInLibrary,
    createDraft,
    activate: setActiveDraft,
    rename: renameProject,
    remove: deleteProject,
    pick: () => invoke("open_script"),
    tell,
  },
  {
    show: showOpening,
    moved(place) {
      title.textContent = place.project.info.name;
      showDraft(place);
      desk?.set({ project: place.project.folder });
    },
    closed: closeScript,
  },
  projectShown,
);
screen = new ProjectsScreen({
  projects,
  pages: new PageCounter(readDraftToCount),
  list: listLibrary,
  place: libraryPlace,
  // A failure here is told once, as a save after a pause is.
  settle: () => saver.settle(true),
  openFolder: () => saver.where?.project.folder ?? null,
  visibilityChanged: wakeSync,
  back() {
    if (!scriptOpen) return false;
    screen?.hide(() => editor.view.focus());
    return true;
  },
  backupOf: (folder) => backupOf(folder),
  backupPanel,
});
screen.backup(backup);
/** Reveals Projects even when a dialog opened while a remote deletion was being applied. */
function openProjects(): void {
  if (shortcuts.open) shortcuts.toggle();
  draftMenu?.dismiss();
  backupPanel.close(false);
  titlePage.close();
  void screen?.show(lastSaved.state, lastSaved.problem);
}
const showProjects = () => {
  if (!draftAction && !closing && !dialogOpen()) openProjects();
};
title.addEventListener("click", showProjects);

sync = new Sync({
  status: () => backup,
  onScreen() {
    const place = saver.where;
    if (!place) return null;
    const { folder, info } = place.project;
    return {
      folder,
      file: place.file,
      name: info.drafts.find(({ file }) => file === place.file)?.name ?? place.file,
      project: info.name,
      inView: !screen?.shown,
    };
  },
  unsaved: () => saver.unsaved,
  edits: () => saver.edits,
  busy: () => !!draftAction || closing || dialogOpen(),
  focused: () => document.hasFocus(),
  settle: () => saver.settle(true),
  async bringIn(keep, mayDelete) {
    const brought = await invoke<BroughtIn>("bring_in", { keep, mayDelete });
    // How backup stands now, which its event may bring only after a status
    // from before: sync must not take GitHub for ahead still.
    await invoke<BackupStatus>("backup_status").then(heardBackup).catch(console.error);
    return brought;
  },
  describe: () => invoke<Described>("describe_divergence"),
  combine: (plan) => invoke<Combined>("combine", { plan }),
  holdSaves: () => saver.holdSaves(),
  today: () => new Date(),
  tell,
  exclusive: (task) => projects.exclusive(task),
  syncing(on) {
    updating = on;
    syncing = on;
    banner.waiting = on;
    showBackup();
  },
  hold(on) {
    holding = on;
    setEditable();
    // A script that takes no edits takes no focus either, nor does a
    // waiting Load: once it may, focus goes back to the script.
    const lost = !document.activeElement || document.activeElement === document.body;
    if (!on && lost && !screen?.shown && !dialogOpen()) focusScript();
  },
  async arrived(changes, fate) {
    const place = saver.where;
    try {
      if (!place || !fate) return;
      const { folder } = place.project;
      const listed = async (folder: string, file: string) => {
        const project = (await listLibrary()).projects.find((entry) => entry.folder === folder);
        if (!project?.info.drafts.some((entry) => entry.file === file)) {
          throw new Error(`Tir could not find “${file}” in the project at “${folder}”.`);
        }
        return project;
      };
      switch (fate.kind) {
        case "same": {
          if (changes.some(({ path }) => path === `${folder}/project.json`)) {
            follow({ project: await listed(folder, place.file), file: place.file });
          }
          return;
        }
        case "changed": {
          const at = fate.at ?? { folder, file: place.file };
          const project = await listed(at.folder, at.file);
          const read = readDraft(await readDraftText(project, at.file));
          if (!read.ok) throw new Error(read.error);
          replaceOpening({
            script: read.script,
            place: { project, file: at.file },
            name: project.info.name,
          });
          return;
        }
        case "moved":
        case "copied": {
          const project = await listed(fate.folder, fate.file);
          // The bytes on screen, now there: caret, scroll and undo stay.
          await readDraftText(project, fate.file);
          follow({ project, file: fate.file });
          return;
        }
        case "deleted":
          closeScript();
          openProjects();
          return;
      }
    } catch (error) {
      if (place && saver.where === place) {
        // A save may already be queued behind sync; it must never use this old target.
        unavailablePlace = place;
        if (saver.unsaved) {
          const detail = error instanceof Error ? error.message : String(error);
          throw new Error(
            `${detail}\n\nThe draft on screen could not be rebound. To keep your edits, choose Export Final Draft… in the draft menu.`,
          );
        }
        closeScript();
        openProjects();
      }
      throw error;
    } finally {
      // The open row must be labeled from the new saver target, not the old one.
      screen?.relist();
      if (changes.some(({ path }) => path === "dictionary.txt")) {
        void refreshDictionary().catch((error) =>
          tell("Tir could not refresh the dictionary", String(error)),
        );
      }
    }
  },
  banner: (text) => banner.show(text),
  toast: (text) => desk?.toast(text),
});
// The window's return brings in what came meanwhile, as long as GitHub was
// asked a moment ago or is asked now.
addEventListener("focus", () => {
  void invoke("glance_at_github").catch(console.error);
  sync?.focused();
});
addEventListener("blur", () => sync?.blurred());
// Launch is a moment nobody is in the draft yet: what GitHub's first answer
// brings, if it comes after the draft opened, may still replace it.
sync.launched();

if (problem) void tell(problem.title, problem.message);
const toldAtLaunch = broughtAtLaunch?.notes ? combinedMessage(broughtAtLaunch.notes) : null;
if (toldAtLaunch) void tell(toldAtLaunch.title, toldAtLaunch.message);
else if (broughtAtLaunch?.changes.length) desk.toast(UPDATED);
// The writer can type at once, from the script's start; ProseMirror's
// focus leaves the scroll where it is.
if (opening) editor.view.focus();
else showProjects();

listenForFileKeys((action) => {
  if (action === "open") showProjects();
  else if (draftAction || closing || dialogOpen()) return;
  else
    void saver.settle().then(async (saved) => {
      if (!saved) await tell(`Tir could not save “${projectShown()}”`, saver.failure ?? "");
    });
});

// Closing the window saves first (`src-tauri/src/closing.rs`), the
// settings too, which name the project to open next time.
const close = closer(
  saver,
  {
    hold: () => invoke("hold_close"),
    close: async () => {
      await projects.idle();
      await settingsFile.written();
      await invoke("close_window");
    },
    ask: (heading, question, yes) => invoke("ask", { title: heading, question, yes }),
  },
  (on) => {
    closing = !on;
    if (closing) {
      draftMenu?.dismiss();
      backupPanel.close(false);
    }
    setEditable();
    screen?.setEditable(on && !openingBackup);
    if (on) wakeSync();
  },
  projectShown,
);
await listen<BackupStatus>("tir://backup", ({ payload }) => heardBackup(payload));
void invoke<BackupStatus>("backup_status").then(heardBackup, console.error);
await listen("tir://close", () => {
  // A draft action can change the saver target; close settles that target,
  // even when showing the action's result failed.
  if (draftAction) void draftAction.then(close, close);
  else void close();
});
await invoke("hold_close");

if (import.meta.env.DEV) {
  Object.assign(globalThis, {
    tirView: editor.view,
    tirDesk: desk,
    tirSaver: saver,
    tirScreen: screen,
  });
}
