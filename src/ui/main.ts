import { BackupWiring } from "./backup-wiring.ts";
import { Desk } from "./desk.ts";
import { DraftMenu } from "./draft-menu.ts";
import { mountEditor } from "./editor.ts";
import { ExportMenu } from "./export-menu.ts";
import { findBar } from "./find-bar.ts";
import { formattingCheck } from "./formatting-check.ts";
import { backupOpener, closer, libraryMover } from "./handover.ts";
import { ask, call, exportPdf, onEvent, tell } from "./ipc.ts";
import { forgetLanding } from "./landing.ts";
import { launch, tellAtLaunch } from "./launch.ts";
import {
  addToDictionary,
  changeCover,
  createActiveDraft,
  createDraft,
  createProjectTellingWarning,
  deleteDraft,
  deleteProject,
  lastListed,
  libraryPlace,
  listLibrary,
  openDraft,
  readDictionary,
  readDraftWithoutOpening,
  renameDraft,
  renameProject,
  setActiveDraft,
} from "./library.ts";
import { librarySaves } from "./library-saves.ts";
import { couldNotSave } from "./messages.ts";
import { emptyScript, listenForFileKeys } from "./opening.ts";
import { pagePosition } from "./page-position.ts";
import { makePdf } from "./pdf-export.ts";
import { Places } from "./places.ts";
import { Projects } from "./projects.ts";
import { PageCounter } from "./projects-list.ts";
import { ProjectsScreen } from "./projects-screen.ts";
import { Saver, savingPlugin, textsInWorker } from "./saving.ts";
import { settingsSaver } from "./settings-file.ts";
import { ShortcutsSheet } from "./shortcuts.ts";
import { sceneSidebar } from "./sidebar.ts";
import { spellCheck } from "./spell-check.ts";
import { workerChecker } from "./spell-checker.ts";
import { SyncWiring } from "./sync-wiring.ts";
import { TitlePageView } from "./title-page.ts";
import { toaster } from "./toast.ts";
import { elementPicker, formatToolbar, historyToolbar } from "./toolbar.ts";
import { fitTopBar, topBarCover } from "./top-bar.ts";
import { VersionPreview } from "./version-preview.ts";
import { WritingWindow } from "./writing-window.ts";

const byId = (id: string) => document.getElementById(id) as HTMLElement;

const launched = await launch();
const toast = toaster(byId("toast"));
const title = byId("title");
const topbar = byId("topbar");
const texts = textsInWorker();
const saver = new Saver(
  librarySaves(texts, tell, () => writing.placeNotRebound),
  {
    state: (status) => backup.savedChanged(status),
    shown: (status) => backup.savedShownAtOnce(status),
    failed: (message) => void tell(couldNotSave(writing.projectShown()), message),
    placed: (place) => writing.named(place),
  },
);
const shortcuts = new ShortcutsSheet(() => writing.focusWritingWindow());
let openFind: () => void;
const announce = (message: string) =>
  void call("announce", { message }).catch((error) =>
    console.error("Tir could not announce a finding:", error),
  );
const { plugin: checkSpelling, refreshDictionary } = spellCheck({
  checker: workerChecker(),
  dictionary: { read: readDictionary, add: addToDictionary },
  canNavigate: () => writing.canNavigate(),
  showScript: () => writing.uncoverScript(),
  toast,
  report: (heading, message) => void tell(heading, message),
  announce,
});
const scriptAtLaunch = launched.opening?.script ?? emptyScript();
let goToPage = (): void => {};
let goToScene = (): void => {};
let previousScene = (): void => {};
let nextScene = (): void => {};
let followView = (): void => {};
let goToFinding = (_index: number): boolean => false;
const editor = mountEditor(byId("pages"), scriptAtLaunch.elements, {
  annotations: scriptAtLaunch.annotations,
  zoom: launched.settings.zoom,
  topOverlay: () => topBarCover(topbar),
  viewRestored: () => followView(),
  plugins: (projection, zoom, script, jump, inView) => {
    const pages = pagePosition(
      byId("status-pages"),
      projection,
      zoom,
      jump,
      () => writing.uncoverScript(),
      toast,
    );
    goToPage = pages.open;
    goToScene = pages.openScene;
    followView = pages.followView;
    const formatting = formattingCheck({
      bar: byId("status-work"),
      script,
      projection,
      zoom,
      showScript: () => writing.uncoverScript(),
      canNavigate: () => writing.canNavigate(),
      toast,
      announce,
    });
    goToFinding = formatting.goTo;
    const scenes = sceneSidebar(
      byId("sidebar"),
      projection,
      jump,
      () => writing.uncoverScript(),
      toast,
      inView,
    );
    previousScene = scenes.previousScene;
    nextScene = scenes.nextScene;
    const find = findBar(topbar, toast, projection, inView);
    openFind = find.open;
    return [
      historyToolbar(byId("history")),
      elementPicker(byId("element-picker"), () => writing.toggleShortcuts()),
      formatToolbar(byId("formats"), () => writing.toggleShortcuts()),
      scenes.plugin,
      pages.plugin,
      formatting.plugin,
      checkSpelling,
      find.plugin,
      savingPlugin(saver),
    ];
  },
});
const titlePage = new TitlePageView(
  byId("title-page"),
  byId("pages"),
  (page) => saver.editTitlePage(page),
  () => editor.view.focus(),
  () => editor.rememberPlace(),
  () => writing.leaveForTheTitlePage(),
);
const preview = new VersionPreview(
  byId("version-preview"),
  byId("pages"),
  () => editor.view.focus(),
  () => editor.rememberPlace(),
  {
    place: () => writing.draftPlace(),
    compare: (version) => writing.compareVersion(version),
    restore: (name, script) => writing.changeDraft({ kind: "restore", name, script }),
  },
);
const settingsFile = settingsSaver(toast);
const backup = new BackupWiring(byId("statusbar"), byId("status-work"), {
  saver,
  toast,
  tell,
  projectShown: () => writing.projectShown(),
  openBackup: backupOpener(
    saver,
    {
      idle: () => writing.idle(),
      wanted: () => writing.mayHandOver(),
      settingsWritten: () => settingsFile.written(),
      open: (address) => call("open_existing_backup", { address }),
    },
    (editable) => writing.handingOverChanged(!editable),
  ),
  moveLibrary: libraryMover(
    saver,
    {
      idle: () => writing.idle(),
      wanted: () => writing.mayHandOver(),
      settingsWritten: () => settingsFile.written(),
      move: (name) => call("move_library", { name }),
    },
    (editable) => writing.handingOverChanged(!editable),
  ),
  focusWritingWindow: () => writing.focusWritingWindow(),
  closing: () => writing.isClosing,
  screenShown: () => screen.shown,
  savedOnScreen: (status) => screen.saved(status),
  backupOnScreen: (status) => screen.backup(status),
  heard: (status) => sync.heard(status),
});
const sync = new SyncWiring({
  saver,
  backup,
  arrival: {
    saver,
    tell,
    list: listLibrary,
    open: openDraft,
    follow: (place) => writing.follow(place),
    replace: (opening) => writing.replace(opening),
    closeToProjects: () => writing.closeToProjects(),
    notRebound: (place) => writing.markNotRebound(place),
    filesChanged: (changes) => writing.filesChanged(changes),
    relist: () => screen.relist(),
    refreshDictionary,
  },
  tell,
  toast,
  inView: () => !screen.shown,
  busy: () => writing.busy(),
  dialogOpen: () => writing.dialogOpen(),
  focusWritingWindow: () => writing.focusWritingWindow(),
  exclusive: (task) => projects.exclusive(task),
  syncing: (on) => writing.syncingChanged(on),
  hold: (on) => writing.hold(on),
});
const desk = new Desk(
  editor,
  launched.settings,
  {
    topbar,
    sidebar: byId("sidebar"),
    statusBar: byId("statusbar"),
    statusLeft: byId("status-left"),
    barLeft: byId("bar-left"),
    barRight: byId("bar-right"),
    pages: byId("pages"),
    canvas: byId("canvas"),
    banner: sync.banner.element,
    preview: byId("version-preview"),
    backToWriting: byId("back-to-writing"),
  },
  {
    save: settingsFile.save,
    focusScript: () => writing.focusScript(),
    enteredFocusMode: () => {
      backup.panel.dismissForFocusMode();
      forgetLanding(editor.view);
    },
    find: () => {
      writing.uncoverScript();
      openFind();
    },
    goToPage: () => goToPage(),
    goToScene: () => goToScene(),
    previousScene: () => previousScene(),
    nextScene: () => nextScene(),
    goBack: () => editor.goBack(() => writing.uncoverScript()),
    shortcuts: () => writing.toggleShortcuts(),
    toggleReading: () => writing.toggleReading(),
    leaveReading: () => writing.leaveReading(),
    toast,
  },
);
fitTopBar({
  bar: topbar,
  left: byId("bar-left"),
  tools: byId("tools"),
  right: byId("bar-right"),
});
const draftMenu = new DraftMenu(byId("draft") as HTMLButtonElement, {
  place: () => writing.draftPlace(),
  list: listLibrary,
  versions: (folder, file) => call("list_versions", { folder, draft: file }),
  preview: (chosen) => writing.previewVersion(chosen),
  overview: () => writing.showOverview(),
  compare: (file) => writing.compareWith(file),
  changeDraft: (action) => writing.changeDraft(action),
  backupOf: (folder, file) => backup.backupOf(folder, file),
});
const exportMenu = new ExportMenu(byId("export") as HTMLButtonElement, {
  place: () => writing.draftPlace(),
  snapshot: () => saver.snapshot(),
  exportDraft: (action) => writing.exportDraft(action),
  goTo: (place, checked) => writing.goToWarning(place, checked),
  dismissDraftMenu: () => draftMenu.dismiss(),
  leavePreview: () => preview.close(),
  showExport: (id) => call("show_export", { id }),
  toast,
  tell,
});
const projects = new Projects(
  saver,
  {
    list: listLibrary,
    read: openDraft,
    texts,
    create: (library, name, draftName, made) =>
      createProjectTellingWarning(tell, library, name, draftName, made),
    createDraft,
    activate: setActiveDraft,
    rename: renameProject,
    changeCover,
    remove: deleteProject,
    pick: () => call("open_script"),
    tell,
  },
  {
    show: (opening) => writing.show(opening),
    moved: (place) => writing.named(place),
    closed: () => writing.closeScript(),
  },
  () => writing.projectShown(),
);
const screen = new ProjectsScreen({
  projects,
  pages: new PageCounter(readDraftWithoutOpening),
  list: listLibrary,
  libraryPlace,
  settleReportingFailure: () => saver.settleReportingFailure(),
  openFolder: () => saver.where?.project.folder ?? null,
  guardScript: () => writing.guardScript(),
  visibilityChanged: () => sync.wake(),
  back: () => writing.back(),
  rememberPlace: () => editor.rememberPlace(),
  backupOf: (folder) => backup.backupOf(folder),
  backupPanel: backup.panel,
  themeSwitch: desk.newThemeSwitch(),
});
screen.backup(backup.status);
const writing = new WritingWindow(
  {
    editor,
    findings: { goTo: (index) => goToFinding(index) },
    titlePage,
    preview,
    title,
    toProjects: byId("to-projects"),
    regions: [topbar, byId("sidebar"), byId("canvas"), byId("statusbar")],
    saver,
    places: new Places({
      settings: () => desk.settings,
      save: (change) => desk.set(change),
      listed: lastListed,
    }),
    desk,
    draftMenu,
    exportMenu,
    projects,
    screen,
    backupPanel: backup.panel,
    shortcuts,
  },
  {
    drafts: {
      texts,
      read: openDraft,
      create: createActiveDraft,
      rename: renameDraft,
      remove: deleteDraft,
      activate: setActiveDraft,
      tell,
    },
    exports: {
      exportFountain: (name, text) => call("export_fountain", { name, text }),
      exportFdx: (name, text) => call("export_fdx", { name, text }),
      pdf: makePdf,
      exportPdf,
      exported: (exported) => exportMenu.exported(exported),
      tell,
      refused: (name, refusal) => exportMenu.showRefusal(name, refusal),
      toast,
      ask,
    },
    tell,
    readVersion: (listing, index) => call("read_version", { listing, index }),
    readOtherDraft: readDraftWithoutOpening,
    lastSaved: () => backup.lastSaved,
    syncChanged: () => sync.changed(),
    wakeSync: () => sync.wake(),
  },
);
writing.open(launched.opening);
addEventListener("blur", () => writing.windowBlurred());
sync.listen();
tellAtLaunch(launched, tell, toast);
writing.focusAtLaunch();
listenForFileKeys((action) => writing.fileKey(action));
const close = closer(
  saver,
  {
    hold: () => call("hold_close"),
    written: async () => {
      await projects.idle();
      await settingsFile.written();
    },
    close: () => call("close_window"),
    ask,
  },
  (editable) => writing.closingChanged(!editable),
  () => writing.projectShown(),
);
await backup.listen();
await onEvent("tir://close", () => writing.closeAfterDraftAction(close));
await call("hold_close");

if (import.meta.env.DEV) {
  const { exposeToTools } = await import("./development.ts");
  exposeToTools({ view: editor.view, desk, saver, screen });
}
