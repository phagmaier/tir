import type { Node } from "prosemirror-model";
import { compareScripts } from "../core/comparison.ts";
import { type ReadResult, readDraft } from "../core/draft-file.ts";
import type { Script } from "../core/model.ts";
import { lengthChanges, overviewOf } from "../core/overview.ts";
import type { RefusedPlace } from "../core/pdf-preflight.ts";
import type { Restored } from "../core/places.ts";
import { draftName, draftPath, manifestPath, otherDrafts } from "../core/project-file.ts";
import type { BackupPanel } from "./backup-panel.ts";
import type { Desk } from "./desk.ts";
import { aModalIsOpen } from "./dialog.ts";
import { aShownControlHasFocus } from "./dom.ts";
import {
  COULD_NOT_COMPARE,
  type ReturningToChange,
  type ShownComparison,
} from "./draft-comparison.ts";
import type { ChosenVersion, DraftMenu } from "./draft-menu.ts";
import {
  changeDraft,
  type DraftChange,
  type DraftChangeSide,
  type DraftExport,
  type DraftExportSide,
  type DraftOutcome,
  exportDraft,
} from "./drafts.ts";
import type { Editor } from "./editor.ts";
import { fromDocument } from "./editor-model.ts";
import type { ExportMenu, WarnedPlace } from "./export-menu.ts";
import type { FormattingCheck } from "./formatting-check.ts";
import type { Tell } from "./ipc.ts";
import { ariaKeyShortcuts, PROJECTS, withKeys } from "./key-records.ts";
import { LengthChanges } from "./length-changes.ts";
import { couldNotSave, errorMessage } from "./messages.ts";
import { emptyScript, FIRST_DRAFT, type FileAction, type Opening } from "./opening.ts";
import type { Places } from "./places.ts";
import type { Projects } from "./projects.ts";
import type { ProjectsScreen } from "./projects-screen.ts";
import type { Place, Saver, SaveStatus } from "./saving.ts";
import type { ShortcutsSheet } from "./shortcuts.ts";
import type { TitlePageView } from "./title-page.ts";
import {
  COULD_NOT_SHOW,
  type PreviewedVersion,
  type ReadVersion,
  type VersionPreview,
  versionScript,
} from "./version-preview.ts";

export interface WritingWindowParts {
  readonly editor: Editor;
  readonly findings: Pick<FormattingCheck, "goTo">;
  readonly titlePage: TitlePageView;
  readonly preview: Pick<
    VersionPreview,
    | "open"
    | "compare"
    | "overview"
    | "dismissComparison"
    | "close"
    | "focus"
    | "withdraw"
    | "setEditable"
  >;
  readonly title: HTMLElement;
  readonly toProjects: HTMLElement;
  readonly regions: readonly HTMLElement[];
  readonly saver: Saver;
  readonly places: Pick<Places, "keep" | "restoredFor">;
  readonly desk: Desk;
  readonly draftMenu: DraftMenu;
  readonly exportMenu: ExportMenu;
  readonly projects: Projects;
  readonly screen: ProjectsScreen;
  readonly backupPanel: BackupPanel;
  readonly shortcuts: ShortcutsSheet;
}

const inFindsQuery = (active: Element | null): boolean =>
  active instanceof HTMLInputElement &&
  !!active.closest(".find-bar") &&
  !active.closest("#find-replacement");

export const CHANGED_SINCE_CHECKED =
  "The draft has changed since Tir checked it. Export again to find what to change.";

function sameElements(before: Node, after: Node): boolean {
  if (before === after) return true;
  const was = fromDocument(before);
  const now = fromDocument(after);
  return (
    was.length === now.length &&
    was.every(({ type, text }, at) => now[at]?.type === type && now[at]?.text === text)
  );
}

interface ComparisonSource {
  readonly other: string;
  readonly baseline: Script["elements"];
  readonly version?: PreviewedVersion;
}

type Outcome =
  | DraftOutcome
  | { readonly kind: "goTo"; readonly place: RefusedPlace; readonly checked: Script }
  | { readonly kind: "preview"; readonly version: PreviewedVersion; readonly place: Place }
  | {
      readonly kind: "compare";
      readonly file: string;
      readonly source: ComparisonSource;
      readonly current: Script;
      readonly place: Place;
    }
  | {
      readonly kind: "lengthChanges";
      readonly shownIn: LengthChanges;
      readonly file: string;
      readonly baseline: Script["elements"] | null;
      readonly current: Script;
      readonly place: Place;
    };

export interface WritingWindowSide {
  readonly drafts: DraftChangeSide;
  readonly exports: DraftExportSide;
  readonly tell: Tell;
  readonly readVersion: ReadVersion;
  readOtherDraft(project: { readonly folder: string }, file: string): Promise<string>;
  lastSaved(): SaveStatus;
  syncChanged(): void;
  wakeSync(): void;
}

export class WritingWindow {
  private readonly parts: WritingWindowParts;
  private readonly side: WritingWindowSide;
  private closing = false;
  private holding = false;
  private handingOver = false;
  private syncing = false;
  private draftAction: Promise<void> | null = null;
  private scriptOpen = false;
  private notRebound: Place | null = null;
  private comparedFile: string | null = null;
  private lengthChanges: LengthChanges | null = null;

  constructor(parts: WritingWindowParts, side: WritingWindowSide) {
    this.parts = parts;
    this.side = side;
    parts.toProjects.title = withKeys(PROJECTS.name, PROJECTS.key);
    parts.toProjects.setAttribute("aria-keyshortcuts", ariaKeyShortcuts(PROJECTS.key));
    parts.toProjects.addEventListener("click", () => this.showProjects());
  }

  get isClosing(): boolean {
    return this.closing;
  }

  get placeNotRebound(): Place | null {
    return this.notRebound;
  }

  projectShown(): string {
    return this.parts.title.textContent ?? "";
  }

  dialogOpen(): boolean {
    const { screen, draftMenu, exportMenu, backupPanel, shortcuts } = this.parts;
    return (
      this.handingOver ||
      screen.dialogOpen ||
      draftMenu.dialogOpen ||
      exportMenu.dialogOpen ||
      backupPanel.dialogOpen ||
      shortcuts.open ||
      aModalIsOpen()
    );
  }

  busy(): boolean {
    return !!this.draftAction || this.closing || this.dialogOpen();
  }

  canNavigate(): boolean {
    return !this.draftAction && !this.closing && !this.parts.screen.shown && !this.dialogOpen();
  }

  draftPlace(): Place | null {
    return this.declinesDraftActions() ? null : this.parts.saver.where;
  }

  private declinesDraftActions(): boolean {
    return (
      !!this.draftAction ||
      this.closing ||
      this.handingOver ||
      this.syncing ||
      this.parts.screen.shown
    );
  }

  mayHandOver(): boolean {
    return !this.closing && this.parts.backupPanel.dialogOpen;
  }

  async idle(): Promise<void> {
    await this.draftAction;
    await this.parts.projects.idle();
  }

  open(opening: Opening | null): void {
    const { saver, editor } = this.parts;
    this.scriptOpen = opening !== null;
    if (!opening) {
      saver.show(null, emptyScript().titlePage, editor.view.state.doc);
      return;
    }
    this.showScript(opening);
    const restored = this.restoredFor(opening);
    if (restored) editor.restore(restored);
  }

  windowBlurred(): void {
    if (!this.closing && !this.handingOver) this.keepPlace();
  }

  private keepPlace(): void {
    const { saver, places, editor } = this.parts;
    const place = saver.where;
    if (place && this.scriptOpen) places.keep(place, editor.place());
  }

  private restoredFor({ place, script }: Opening): Restored | null {
    if (!place) return null;
    return this.parts.places.restoredFor(
      place,
      script.elements.map((element) => element.text),
    );
  }

  focusAtLaunch(): void {
    if (this.scriptOpen) this.focusEditorWhereScrolled();
    else this.showProjects();
  }

  toggleReading(): void {
    if (!this.canNavigate()) return;
    if (this.parts.editor.reading) this.leaveReading();
    else this.startReading();
  }

  private startReading(): void {
    const { editor, desk } = this.parts;
    const searching = inFindsQuery(document.activeElement);
    this.uncoverScript();
    editor.startReading((reading) => desk.showReading(reading));
    if (!searching) this.focusScript();
  }

  leaveReading(): void {
    if (!this.parts.editor.reading) return;
    this.endReading();
    this.focusScript();
  }

  endReading(): void {
    this.parts.editor.stopReading();
  }

  leaveForTheTitlePage(): void {
    this.endReading();
    this.parts.preview.close();
  }

  toggleShortcuts(): void {
    const { shortcuts } = this.parts;
    if (!shortcuts.open && this.busy()) return;
    shortcuts.toggle();
  }

  fileKey(action: FileAction): void {
    if (action === "open") this.showProjects();
    else this.saveNow();
  }

  private saveNow(): void {
    if (this.busy()) return;
    const { saver } = this.parts;
    void saver.settle().then(async (saved) => {
      if (!saved) await this.side.tell(couldNotSave(this.projectShown()), saver.failure ?? "");
    });
  }

  closingChanged(closing: boolean): void {
    const { backupPanel, screen } = this.parts;
    this.closing = closing;
    if (closing) {
      this.keepPlace();
      this.withdrawDraftActions();
      backupPanel.close(false);
    }
    this.setEditable();
    screen.setEditable(!closing && !this.handingOver);
    if (!closing) this.side.wakeSync();
  }

  handingOverChanged(handing: boolean): void {
    if (handing) this.keepPlace();
    this.handingOver = handing;
    this.setEditable();
    this.parts.screen.setEditable(!handing && !this.closing);
    if (!handing) this.side.wakeSync();
  }

  syncingChanged(on: boolean): void {
    this.syncing = on;
    if (on) this.withdrawDraftActions();
  }

  private withdrawDraftActions(): void {
    this.parts.draftMenu.withdraw();
    this.parts.exportMenu.withdraw();
    this.parts.preview.withdraw();
  }

  hold(on: boolean): void {
    this.holding = on;
    this.setEditable();
  }

  private get frozen(): boolean {
    return this.closing || this.holding || this.handingOver;
  }

  private setEditable(): void {
    this.guardScript();
    this.parts.titlePage.setEditable(!this.frozen);
    this.parts.preview.setEditable(!this.frozen);
    if (!this.frozen) this.takeLostFocus();
  }

  private takeLostFocus(): void {
    if (this.parts.screen.shown || this.dialogOpen()) return;
    if (!aShownControlHasFocus()) this.focusScript();
  }

  guardScript(): void {
    const { editor, regions, screen } = this.parts;
    const outOfReach = !!this.draftAction || screen.shown;
    editor.setWritable(!outOfReach && !this.frozen);
    for (const region of regions) region.inert = outOfReach;
  }

  changeDraft(action: DraftChange): void {
    if (!this.declinesDraftActions()) this.endReading();
    this.runDraftAction(() => changeDraft(this.parts.saver, this.side.drafts, action));
  }

  exportDraft(action: DraftExport): void {
    this.runDraftAction(async () => {
      const place = await exportDraft(this.parts.saver, this.side.exports, action);
      return place && action.kind === "exportPdf"
        ? { kind: "goTo", place, checked: action.script }
        : null;
    });
  }

  previewVersion(chosen: ChosenVersion): void {
    const place = this.draftPlace();
    if (!place) return;
    this.runDraftAction(async () => {
      const read = await versionScript(this.side.readVersion, chosen);
      if (!read.ok) {
        if (!this.closing && this.parts.saver.where === place)
          await this.side.tell(COULD_NOT_SHOW, read.error);
        return null;
      }
      const { label, date } = chosen;
      return { kind: "preview", version: { label, date, script: read.script }, place };
    });
  }

  showOverview(): void {
    const place = this.draftPlace();
    if (!place) return;
    const { editor, preview, titlePage } = this.parts;
    this.endReading();
    titlePage.close();
    const changes = new LengthChanges(otherDrafts(place.project.info, place.file), (file) =>
      this.compareLengths(changes, file),
    );
    this.lengthChanges = changes;
    preview.overview(overviewOf(editor.map), changes.section);
    preview.focus();
  }

  private compareLengths(shownIn: LengthChanges, file: string): void {
    const place = this.draftPlace();
    if (!place || this.frozen) return;
    this.runDraftAction(async () => {
      const current = this.parts.saver.snapshot();
      const baseline = await this.readBaseline(place, file);
      return { kind: "lengthChanges", shownIn, file, baseline, current, place };
    });
  }

  private async readBaseline({ project }: Place, file: string): Promise<Script["elements"] | null> {
    let read: ReadResult;
    try {
      read = readDraft(await this.side.readOtherDraft(project, file));
    } catch (error) {
      read = { ok: false, error: errorMessage(error) };
    }
    if (read.ok) return read.script.elements;
    await this.side.tell(COULD_NOT_COMPARE, read.error);
    return null;
  }

  compareVersion(version: PreviewedVersion): void {
    const place = this.draftPlace();
    if (!place || this.frozen) return;
    this.forgetReturn();
    this.comparedFile = place.file;
    const baseline = version.script.elements;
    this.showComparison(
      { other: `Version from ${version.label}`, baseline, version },
      compareScripts(baseline, this.parts.saver.snapshot().elements),
    );
    this.parts.preview.focus();
  }

  compareWith(file: string): void {
    const place = this.draftPlace();
    if (!place) return;
    this.forgetReturn();
    this.runDraftAction(async () => {
      const onScreen = this.parts.saver.snapshot();
      const baseline = await this.readBaseline(place, file);
      if (!baseline) return null;
      return {
        kind: "compare",
        file,
        source: { other: draftName(place.project.info, file) ?? file, baseline },
        current: onScreen,
        place,
      };
    });
  }

  private forgetReturn(): void {
    const { draftMenu, editor } = this.parts;
    if (!draftMenu.backToComparison) return;
    draftMenu.backToComparison = null;
    editor.takeChangeElement();
    this.comparedFile = null;
  }

  filesChanged(changes: readonly { readonly path: string }[]): void {
    const place = this.parts.saver.where;
    if (!place) return;
    const { folder } = place.project;
    const changed = new Set(changes.map(({ path }) => path));
    const outdated = (baseline: string) =>
      changed.has(draftPath(folder, baseline)) ||
      changed.has(draftPath(folder, place.file)) ||
      changed.has(manifestPath(folder));
    const measured = this.lengthChanges?.baseline;
    if (measured && outdated(measured)) this.lengthChanges?.clear();
    if (!this.comparedFile || !outdated(this.comparedFile)) return;
    this.forgetReturn();
    this.comparedFile = null;
    this.parts.preview.dismissComparison();
  }

  private showComparison(
    source: ComparisonSource,
    changes: ShownComparison["changes"],
    returning?: ReturningToChange,
  ): void {
    const { draftMenu, editor, preview, saver, titlePage } = this.parts;
    const place = saver.where;
    if (!place) return;
    this.endReading();
    titlePage.close();
    const doc = editor.view.state.doc;
    preview.compare(
      {
        other: source.other,
        onScreen: draftName(place.project.info, place.file) ?? place.file,
        changes,
        goTo: (element, position) => {
          if (!this.canNavigate() || this.frozen || !sameElements(doc, editor.view.state.doc))
            return;
          if (!preview.close()) return;
          editor.jumpToChange(element);
          draftMenu.backToComparison = () => {
            if (!this.canNavigate() || this.frozen) return;
            draftMenu.backToComparison = null;
            const mapped = editor.takeChangeElement();
            const unchanged = doc.eq(editor.view.state.doc);
            this.showComparison(
              source,
              unchanged ? changes : compareScripts(source.baseline, saver.snapshot().elements),
              { ...position, element: unchanged ? element : mapped },
            );
          };
        },
      },
      returning,
      source.version,
    );
  }

  private runDraftAction(run: () => Promise<Outcome | null>): void {
    if (this.declinesDraftActions()) return;
    this.draftAction = run()
      .catch((error: unknown) => {
        console.error(error);
        return null;
      })
      .then((outcome) => {
        this.draftAction = null;
        this.guardScript();
        this.side.wakeSync();
        this.showOutcome(outcome);
      });
    this.guardScript();
  }

  private showOutcome(outcome: Outcome | null): void {
    switch (outcome?.kind) {
      case "preview":
        if (this.closing || this.parts.saver.where !== outcome.place) return;
        this.endReading();
        this.parts.titlePage.close();
        this.parts.preview.open(outcome.version);
        break;
      case "compare":
        if (
          this.closing ||
          this.parts.saver.where !== outcome.place ||
          !this.parts.saver.stillShows(outcome.current)
        )
          return;
        this.comparedFile = outcome.file;
        this.showComparison(
          outcome.source,
          compareScripts(outcome.source.baseline, outcome.current.elements),
        );
        break;
      case "lengthChanges": {
        const { shownIn, file, baseline, current, place } = outcome;
        if (this.closing || this.parts.saver.where !== place) return;
        if (baseline && this.parts.saver.stillShows(current))
          shownIn.show(file, lengthChanges(baseline, this.parts.editor.map));
        if (shownIn.focus(file)) return;
        break;
      }
      case "goTo":
        if (this.goTo(outcome.place, outcome.checked)) return;
        this.side.exports.toast(CHANGED_SINCE_CHECKED);
        break;
      case "opened":
        this.show(outcome.opening);
        return;
      case "deleted":
        this.show(outcome.opening, { leaving: "deleted" });
        if (outcome.warning) void this.side.tell("Delete draft", outcome.warning);
        return;
      case "renamed":
        this.parts.saver.move(outcome.moved);
        this.showDraft(outcome.moved);
        if (outcome.warning) void this.side.tell("Rename draft", outcome.warning);
        break;
    }
    this.focusScript();
  }

  goToWarning(place: WarnedPlace, checked: Script): void {
    if (!this.canNavigate() || this.goTo(place, checked)) return;
    this.side.exports.toast(CHANGED_SINCE_CHECKED);
    this.focusScript();
  }

  private goTo(place: RefusedPlace | WarnedPlace, checked: Script): boolean {
    const { saver, titlePage, editor, findings } = this.parts;
    if (!saver.stillShows(checked)) return false;
    this.endReading();
    if ("field" in place) return titlePage.select(place);
    this.uncoverScript();
    return "finding" in place ? findings.goTo(place.finding) : editor.select(place);
  }

  closeAfterDraftAction(close: () => Promise<void>): void {
    if (this.draftAction) void this.draftAction.then(close, close);
    else void close();
  }

  show(next: Opening, { leaving }: { readonly leaving?: "deleted" } = {}): void {
    const { titlePage, screen, editor } = this.parts;
    this.endReading();
    if (leaving !== "deleted") this.keepPlace();
    const keepTitlePage = titlePage.close();
    this.parts.preview.close();
    screen.hide();
    editor.open(next.script.elements, this.restoredFor(next), next.script.annotations);
    this.showOpened(next);
    if (keepTitlePage) titlePage.open();
  }

  replace(next: Opening): void {
    const { screen, editor } = this.parts;
    if (!screen.shown) {
      this.show(next);
      return;
    }
    this.keepPlace();
    editor.open(next.script.elements, this.restoredFor(next), next.script.annotations);
    this.showOpened(next);
    screen.keepFocus();
  }

  private showOpened(opening: Opening): void {
    this.showScript(opening);
    this.side.syncChanged();
    this.scriptOpen = true;
  }

  private showScript({ script, place, name }: Opening): void {
    this.comparedFile = null;
    this.parts.draftMenu.backToComparison = null;
    const { saver, editor, titlePage, desk } = this.parts;
    const doc = editor.view.state.doc;
    if (place) saver.showOpened(place, script, doc);
    else saver.show(null, script.titlePage, doc);
    this.notRebound = null;
    titlePage.load(script.titlePage);
    this.showProjectName(name);
    this.showDraft(place);
    if (place) desk.set({ project: place.project.folder });
  }

  private showProjectName(name: string): void {
    const { title } = this.parts;
    title.textContent = name;
    title.title = name;
  }

  private showDraft(place: Place | null): void {
    this.parts.draftMenu.setPlace(place);
    this.parts.exportMenu.setPlace(place);
    const name = place ? draftName(place.project.info, place.file) : undefined;
    this.parts.titlePage.nameDraft(name ?? FIRST_DRAFT);
    this.parts.titlePage.nameProject(place?.project.info.name ?? "");
  }

  named(place: Place): void {
    if (this.notRebound) this.notRebound = place;
    this.showProjectName(place.project.info.name);
    this.showDraft(place);
    this.offerBaselines(place);
    this.parts.desk.set({ project: place.project.folder });
  }

  private offerBaselines({ project, file }: Place): void {
    const offered = this.lengthChanges;
    if (!offered) return;
    const hadFocus = offered.section.contains(document.activeElement);
    offered.offer(otherDrafts(project.info, file));
    if (hadFocus) this.parts.preview.focus();
  }

  follow(place: Place): void {
    this.parts.saver.move(place);
    this.notRebound = null;
    this.named(place);
  }

  markNotRebound(place: Place): void {
    this.notRebound = place;
  }

  closeScript(): void {
    this.comparedFile = null;
    this.parts.draftMenu.backToComparison = null;
    const { editor, saver, desk, preview } = this.parts;
    this.endReading();
    preview.close();
    const empty = emptyScript();
    editor.open(empty.elements);
    saver.show(null, empty.titlePage, editor.view.state.doc);
    this.notRebound = null;
    this.showProjectName("");
    this.showDraft(null);
    desk.set({ project: null });
    this.scriptOpen = false;
  }

  closeToProjects(): void {
    this.closeScript();
    if (!this.parts.screen.shown) this.openProjects();
  }

  showProjects(): void {
    if (!this.busy()) this.openProjects();
  }

  private openProjects(): void {
    const { shortcuts, draftMenu, exportMenu, backupPanel, screen } = this.parts;
    this.endReading();
    this.keepPlace();
    if (shortcuts.open) shortcuts.toggle();
    draftMenu.dismiss();
    exportMenu.dismiss();
    backupPanel.close(false);
    this.uncoverScript();
    void screen.show(this.side.lastSaved());
  }

  back(): boolean {
    if (!this.scriptOpen) return false;
    this.parts.screen.hide(() => this.parts.editor.view.focus());
    return true;
  }

  focusScript(): void {
    if (this.parts.titlePage.focus() || this.parts.preview.focus()) return;
    this.focusEditorWhereScrolled();
  }

  uncoverScript(): void {
    this.parts.titlePage.close();
    this.parts.preview.close();
  }

  private focusEditorWhereScrolled(): void {
    const x = scrollX;
    const y = scrollY;
    this.parts.editor.view.focus();
    scrollTo(x, y);
  }

  focusWritingWindow(): void {
    const { screen } = this.parts;
    if (screen.shown) screen.focus();
    else this.focusScript();
  }
}
