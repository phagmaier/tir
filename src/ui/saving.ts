import type { Node } from "prosemirror-model";
import { Plugin } from "prosemirror-state";
import { type Script, sameTitlePage, type TitlePage } from "../core/model.ts";
import { annotationsIn } from "./annotation-list.ts";
import { type DraftTexts, draftTexts } from "./draft-texts.ts";
import { annotationsOf, fromDocument } from "./editor-model.ts";
import type { Project } from "./library.ts";
import { errorMessage, sentence } from "./messages.ts";
import { WorkerCalls } from "./worker-calls.ts";

export const TYPING_PAUSE_MS = 1000;
export const SAVE_WITHIN_MS = 3000;
export const RETRY_MS = 5000;

export class DraftChanged extends Error {}

const KEEP_WHAT_IS_ON_SCREEN =
  "Saving again cannot fix this. To keep what is on screen, first choose Export Final Draft in the Export menu. Then close Tir without saving and open it again to see the draft as it is now; Import… on the Projects screen can add the exported script to the project as a new draft.";

const TRIES_AGAIN = "Tir tries again in a moment.";

export type SaveStatus =
  | { readonly state: "saved" | "saving" }
  | { readonly state: "failed"; readonly problem: string };
export type SaveState = SaveStatus["state"];

export interface Place {
  readonly project: Project;
  readonly file: string;
}

export interface SaveSide {
  texts(script: Script): Promise<DraftTexts>;
  write(place: Place, texts: DraftTexts): Promise<void>;
  reconcileCopy(place: Place, copy: string): Promise<void>;
  create(script: Script, texts: DraftTexts): Promise<Place>;
}

export interface SaveListener {
  state(status: SaveStatus): void;
  shown(status: SaveStatus): void;
  failed(message: string): void;
  placed(place: Place): void;
}

interface Failure {
  readonly problem: string;
  readonly retrying: boolean;
}

function explained({ problem, retrying }: Failure): string {
  return retrying ? `${problem} ${TRIES_AGAIN}` : problem;
}

export class Saver {
  private readonly side: SaveSide;
  private readonly listener: SaveListener;
  private place: Place | null = null;
  private titlePage!: TitlePage;
  private savedTitlePage!: TitlePage;
  private doc!: Node;
  private savedDoc!: Node;
  private readonly snapshotDocs = new WeakMap<Script, Node>();
  private checkCopyOf: Script | null = null;
  private scriptsShown = 0;
  private state: SaveState = "saved";
  private lastFailure: Failure | null = null;
  private told = false;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private firstUnsavedChangeAt: number | null = null;
  private saveUnderWay: Promise<boolean> | null = null;
  private timedSaveWaiting = false;
  private editCount = 0;
  private savesHeldUntil: Promise<void> | null = null;

  constructor(side: SaveSide, listener: SaveListener) {
    this.side = side;
    this.listener = listener;
  }

  get where(): Place | null {
    return this.place;
  }

  snapshot(): Script {
    const annotations = annotationsOf(this.doc);
    const elements = fromDocument(this.doc);
    const script: Script = annotations
      ? { titlePage: this.titlePage, elements, annotations }
      : { titlePage: this.titlePage, elements };
    this.snapshotDocs.set(script, this.doc);
    return script;
  }

  stillShows(script: Script): boolean {
    return this.snapshotDocs.get(script) === this.doc && script.titlePage === this.titlePage;
  }

  get failure(): string | null {
    return this.lastFailure?.problem ?? null;
  }

  get edits(): number {
    return this.editCount;
  }

  get unsaved(): boolean {
    return this.lastFailure !== null || !this.matchesSavedSnapshot();
  }

  show(place: Place | null, titlePage: TitlePage, doc: Node): void {
    this.showScript(place, titlePage, doc, null);
  }

  showOpened(place: Place, script: Script, doc: Node): void {
    this.showScript(place, script.titlePage, doc, script);
  }

  private showScript(
    place: Place | null,
    titlePage: TitlePage,
    doc: Node,
    checkCopyOf: Script | null,
  ): void {
    clearTimeout(this.timer);
    this.timer = undefined;
    this.firstUnsavedChangeAt = null;
    this.scriptsShown++;
    this.place = place;
    this.titlePage = this.savedTitlePage = titlePage;
    this.doc = this.savedDoc = doc;
    this.lastFailure = null;
    this.told = false;
    this.checkCopyOf = checkCopyOf;
    const state = this.checkCopyOf ? "saving" : "saved";
    this.state = state;
    this.listener.shown({ state });
    if (this.checkCopyOf) void this.save(true);
  }

  move(place: Place): void {
    this.place = place;
  }

  changed(doc: Node): void {
    this.doc = doc;
    this.editCount++;
    this.schedule();
  }

  editTitlePage(titlePage: TitlePage): void {
    this.titlePage = titlePage;
    this.editCount++;
    this.schedule();
  }

  private schedule(): void {
    if (this.state === "saved") this.setState("saving");
    const now = performance.now();
    this.firstUnsavedChangeAt ??= now;
    this.wait(Math.min(TYPING_PAUSE_MS, this.firstUnsavedChangeAt + SAVE_WITHIN_MS - now));
  }

  settle(): Promise<boolean> {
    return this.settleSaving(false);
  }

  settleReportingFailure(): Promise<boolean> {
    return this.settleSaving(true);
  }

  private async settleSaving(unwaited: boolean): Promise<boolean> {
    clearTimeout(this.timer);
    this.timer = undefined;
    for (;;) {
      while (this.saveUnderWay) await this.saveUnderWay;
      if (this.isSaved()) {
        this.markSaved();
        return true;
      }
      if (!(await this.save(unwaited))) {
        return this.checkCopyOf !== null && this.matchesSavedSnapshot();
      }
    }
  }

  private wait(ms: number): void {
    clearTimeout(this.timer);
    this.timer = setTimeout(
      () => {
        this.timer = undefined;
        void this.saveWhenFree();
      },
      Math.max(0, ms),
    );
  }

  private async saveWhenFree(): Promise<void> {
    if (this.timedSaveWaiting) return;
    this.timedSaveWaiting = true;
    try {
      while (this.saveUnderWay) await this.saveUnderWay;
    } finally {
      this.timedSaveWaiting = false;
    }
    if (this.isSaved()) this.markSaved();
    else await this.save(true);
  }

  async holdSaves(): Promise<() => void> {
    const underWay = this.saveUnderWay;
    let release!: () => void;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    this.savesHeldUntil = held;
    await underWay?.catch(() => false);
    return () => {
      if (this.savesHeldUntil === held) this.savesHeldUntil = null;
      release();
    };
  }

  private save(unwaited: boolean): Promise<boolean> {
    const saving = this.write(unwaited).finally(() => {
      if (this.saveUnderWay === saving) this.saveUnderWay = null;
    });
    this.saveUnderWay = saving;
    return saving;
  }

  private async write(unwaited: boolean): Promise<boolean> {
    while (this.savesHeldUntil) await this.savesHeldUntil;
    const scriptsShown = this.scriptsShown;
    const doc = this.doc;
    const place = this.place;
    const checkCopyOf = this.checkCopyOf && this.matchesSavedSnapshot() ? this.checkCopyOf : null;
    this.checkCopyOf = checkCopyOf;
    const script = checkCopyOf ?? this.snapshot();
    this.firstUnsavedChangeAt = null;
    try {
      const texts = await this.side.texts(script);
      if (place && checkCopyOf) {
        await this.side.reconcileCopy(place, texts.copy);
      } else if (place) {
        await this.side.write(place, texts);
      } else {
        const made = await this.side.create(script, texts);
        if (scriptsShown !== this.scriptsShown) return true;
        this.place = made;
        this.listener.placed(made);
      }
      if (scriptsShown !== this.scriptsShown) return true;
      this.checkCopyOf = null;
      this.savedDoc = doc;
      this.savedTitlePage = script.titlePage;
      this.lastFailure = null;
      this.told = false;
      this.setState(this.isSaved() ? "saved" : "saving");
      return true;
    } catch (error) {
      if (scriptsShown !== this.scriptsShown) return false;
      const detail = sentence(errorMessage(error));
      const problem = checkCopyOf
        ? `Tir could not check or repair the Fountain copy. ${detail}`
        : detail;
      const changed = error instanceof DraftChanged;
      const failure = {
        problem: changed ? `${problem} ${KEEP_WHAT_IS_ON_SCREEN}` : problem,
        retrying: !changed,
      };
      this.setFailed(failure);
      if (unwaited && !this.told) this.listener.failed(explained(failure));
      this.told = true;
      if (!this.timer) this.wait(RETRY_MS);
      return false;
    }
  }

  private isSaved(): boolean {
    return this.checkCopyOf === null && this.lastFailure === null && this.matchesSavedSnapshot();
  }

  private matchesSavedSnapshot(): boolean {
    return (
      sameTitlePage(this.titlePage, this.savedTitlePage) &&
      (this.doc === this.savedDoc ||
        (this.doc.eq(this.savedDoc) && annotationsIn(this.doc) === annotationsIn(this.savedDoc)))
    );
  }

  private markSaved(): void {
    this.firstUnsavedChangeAt = null;
    this.lastFailure = null;
    this.told = false;
    this.setState("saved");
  }

  private setState(state: "saved" | "saving"): void {
    if (state === this.state) return;
    this.state = state;
    this.listener.state({ state });
  }

  private setFailed(failure: Failure): void {
    this.lastFailure = failure;
    this.state = "failed";
    this.listener.state({ state: "failed", problem: explained(failure) });
  }
}

export function savingPlugin(saver: Saver): Plugin {
  return new Plugin({
    view: () => ({
      update(view, previous) {
        if (view.state.doc !== previous.doc) saver.changed(view.state.doc);
      },
    }),
  });
}

export function textsInWorker(
  make: () => Worker = () =>
    new Worker(new URL("./draft-texts.worker.ts", import.meta.url), { type: "module" }),
): (script: Script) => Promise<DraftTexts> {
  const texts = new WorkerCalls(
    make,
    async (script: Script) => draftTexts(script),
    "Tir makes its saves on the interface thread:",
  );
  return (script) => texts.call(script);
}
