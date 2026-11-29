import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import {
  type BackupStatus,
  type Checked,
  type Coverage,
  NOT_CONNECTED,
  newerOnGitHub,
} from "./backup.ts";
import { BackupPanel } from "./backup-panel.ts";
import { Desk } from "./desk.ts";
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
import { TitlePageView } from "./title-page.ts";
import { elementToolbar, formatToolbar } from "./toolbar.ts";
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

// The settings come first, so the script opens at the zoom it was left at
// and Tir knows the project it showed last.
const settings = await loadSettings();
// Only the development build can open the editor harness's test scripts.
// A static import would put the fixtures' eager initialization in the release bundle.
const fixture = import.meta.env.DEV ? new URLSearchParams(location.search).get("fixture") : null;
const { opening, problem } = fixture
  ? {
      opening: unplaced((await import("./dev-fixtures.ts")).devScript(fixture)),
      problem: null,
    }
  : await openAtLaunch(settings.project, { list: listLibrary, read: readDraftText });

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
const saver = new Saver(
  {
    texts,
    write: (place, made, copyOnly) => saveDraft(place.project, place.file, made, copyOnly),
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
const shortcuts = new ShortcutsSheet(() => focusScript());
const dialogOpen = () => !!draftMenu?.dialogOpen || backupPanel.dialogOpen || shortcuts.open;
/** Opens the keyboard shortcuts, or closes them; not over another dialog or while Tir is busy. */
function toggleShortcuts(): void {
  if (!shortcuts.open && (draftAction || closing || dialogOpen())) return;
  shortcuts.toggle();
}
// Whether F7 and F8 may take the caret to a misspelling or finding.
const canNavigate = () => !draftAction && !closing && !screen?.shown && !dialogOpen();
const find = findBar(byId("topbar"), (text) => desk?.toast(text));
// With nothing to open, the editor holds an empty script, unseen behind the
// Projects screen.
const editor = mountEditor(byId("pages"), (opening?.script ?? emptyScript()).elements, {
  zoom: settings.zoom,
  plugins: (projection, zoom, script) => [
    elementToolbar(byId("elements"), toggleShortcuts),
    formatToolbar(byId("formats"), toggleShortcuts),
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
    spellCheck(
      workerChecker(),
      { words: readDictionary(), add: addToDictionary },
      canNavigate,
      () => titlePage.close(),
      (text) => desk?.toast(text),
      (title, message) => void tell(title, message),
      (message) =>
        void invoke("announce_spelling", { message }).catch((error) =>
          console.error("Tir could not announce the spelling finding:", error),
        ),
    ),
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
const topbar = byId("topbar");
const backupPanel = new BackupPanel(byId("statusbar"), {
  status: () => backup,
  saved: () => lastSaved,
  place: libraryPlace,
  backUpNow: () => backUpSaved("back_up_now"),
  resume: () => backUpSaved("resume_backup"),
  connect: (address) => invoke<Checked>("connect_repository", { address }),
  async library() {
    const { projects } = await listLibrary();
    const drafts = projects.reduce((count, project) => count + project.info.drafts.length, 0);
    return { projects: projects.length, drafts };
  },
  toast: (text) => desk?.toast(text),
  focusScript: () => (screen?.shown ? screen.focus() : focusScript()),
});
// Not while Tir closes: closing has closed the panel.
const indicator = statusIndicator(byId("status-right"), (anchor) => {
  if (!closing) backupPanel.toggle(anchor);
});
showSaved = (state, problem, immediate) => {
  indicator.saved(state, problem, immediate);
  backupPanel.update();
};
// Once backup has published, its first answer may be older than that.
let published = false;
const heardBackup = (status: BackupStatus) => {
  backup = status;
  indicator.backup(status);
  screen?.backup(status);
  backupPanel.update();
  warnOfNewer();
};
/** Each draft warned of as newer on GitHub, once a session. */
const warnedNewer = new Set<string>();
/**
 * Warns, once for each draft, when backup has paused for changes GitHub has
 * to the draft on screen, so the writer can bring them in before editing.
 */
function warnOfNewer(): void {
  const place = saver.where;
  if (!place || closing) return;
  const { folder, info } = place.project;
  const name = info.drafts.find(({ file }) => file === place.file)?.name ?? place.file;
  const warning = newerOnGitHub(backup, folder, place.file, name);
  const key = `${folder}/${place.file}`;
  if (!warning || warnedNewer.has(key)) return;
  warnedNewer.add(key);
  void tell(warning.title, warning.message);
}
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
/** Gives focus back to the title page when it shows, else to the script, where it scrolled. */
function focusScript(): void {
  if (titlePage.focus()) return;
  // WebKit scrolls to the old selection when focus returns to it.
  const x = scrollX;
  const y = scrollY;
  editor.view.focus();
  scrollTo(x, y);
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
function runDraftAction(action: DraftAction): void {
  if (draftAction || closing || screen?.shown) return;
  for (const part of writingWindow) part.inert = true;
  draftAction = changeDraft(saver, draftSide, action)
    .catch((error: unknown) => {
      console.error(error);
      return null;
    })
    .then((result) => {
      for (const part of writingWindow) part.inert = false;
      draftAction = null;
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

/** Shows what `opening` holds, as the editor now does. */
const shown = ({ script, place, name }: Opening) => {
  saver.show(place, script.titlePage, editor.view.state.doc, script);
  titlePage.load(script.titlePage);
  title.textContent = name;
  showDraft(place);
  if (place) desk?.set({ project: place.project.folder });
  warnOfNewer();
};
/** Whether a script is open in the writing window, for the Projects screen to go back to. */
let scriptOpen = opening !== null;
if (opening) shown(opening);
else saver.show(null, emptyScript().titlePage, editor.view.state.doc);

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
    closed() {
      const empty = emptyScript();
      editor.open(empty.elements);
      saver.show(null, empty.titlePage, editor.view.state.doc);
      title.textContent = "";
      showDraft(null);
      desk?.set({ project: null });
      scriptOpen = false;
    },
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
  back() {
    if (!scriptOpen) return false;
    screen?.hide(() => editor.view.focus());
    return true;
  },
  backupOf: (folder) => backupOf(folder),
  backupPanel,
});
screen.backup(backup);
const showProjects = () => {
  if (draftAction || closing || dialogOpen()) return;
  draftMenu?.dismiss();
  backupPanel.close(false);
  titlePage.close();
  void screen?.show(lastSaved.state, lastSaved.problem);
};
title.addEventListener("click", showProjects);

if (problem) void tell(problem.title, problem.message);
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
    editor.view.setProps({ editable: () => on });
    titlePage.setEditable(on);
    screen?.setEditable(on);
  },
  projectShown,
);
await listen<BackupStatus>("tir://backup", ({ payload }) => {
  published = true;
  heardBackup(payload);
});
void invoke<BackupStatus>("backup_status").then((status) => {
  if (!published) heardBackup(status);
}, console.error);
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
