import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { EditorState } from "prosemirror-state";
import { afterEach, beforeEach, vi } from "vitest";
import { readDraft } from "../../core/draft-file.ts";
import { readFountain } from "../../core/fountain/read.ts";
import { newTitlePage, type Script } from "../../core/model.ts";
import { copyOf, newProject, writeProject } from "../../core/project-file.ts";
import { type DraftTexts, draftTexts } from "../draft-texts.ts";
import { scriptState } from "../editor.ts";
import { press, type } from "../editor-harness.ts";
import { fromDocument } from "../editor-model.ts";
import type { Project } from "../library.ts";
import {
  type Place,
  type SaveListener,
  Saver,
  type SaveSide,
  type SaveState,
  type SaveStatus,
} from "../saving.ts";

let folder = "";

export function libraryFolder(): string {
  return folder;
}

export function inTemporaryLibrary(): void {
  beforeEach(() => {
    folder = mkdtempSync(join(tmpdir(), "tir-saving-"));
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    rmSync(folder, { recursive: true, force: true });
  });
}

export const project = (folder: string): Project => {
  const info = newProject(folder, "First Draft");
  return {
    folder,
    info,
    text: writeProject(info),
    files: [info.activeDraft],
    edited: {},
    version: "",
  };
};
export const salt: Place = { project: project("Salt Line"), file: "First Draft.tir" };

export class DiskSide implements SaveSide {
  readonly writes: DraftTexts[] = [];
  readonly created: Script[] = [];
  fail: string | Error | null = null;
  failCopy = false;
  gate: Promise<void> | null = null;
  writing = 0;
  mostAtOnce = 0;

  async texts(script: Script): Promise<DraftTexts> {
    return draftTexts(script);
  }

  write(place: Place, texts: DraftTexts): Promise<void> {
    return this.attempt(() => {
      writeFileSync(join(libraryFolder(), place.file), texts.draft);
      this.writeCopy(place, texts.copy);
      this.writes.push(texts);
    });
  }

  reconcileCopy(place: Place, copy: string): Promise<void> {
    return this.attempt(() => this.writeCopy(place, copy));
  }

  private async attempt(write: () => void): Promise<void> {
    this.mostAtOnce = Math.max(this.mostAtOnce, ++this.writing);
    try {
      if (this.gate) await this.gate;
      if (this.fail) throw typeof this.fail === "string" ? new Error(this.fail) : this.fail;
      write();
    } finally {
      this.writing--;
    }
  }

  private writeCopy(place: Place, copy: string): void {
    if (this.failCopy) throw new Error("No space left on device");
    writeFileSync(join(libraryFolder(), copyOf(place.file)), copy);
  }

  async create(script: Script, texts: DraftTexts): Promise<Place> {
    this.created.push(script);
    const place = { project: project("Untitled"), file: "First Draft.tir" };
    await this.write(place, texts);
    return place;
  }

  onDisk(file = salt.file): { draft: Script; copy: Script } {
    const read = readDraft(readFileSync(join(libraryFolder(), file), "utf8"));
    if (!read.ok) throw new Error(read.error);
    return {
      draft: read.script,
      copy: readFountain(readFileSync(join(libraryFolder(), copyOf(file)), "utf8")).script,
    };
  }
}

export function gate(side: DiskSide): () => void {
  let open!: () => void;
  side.gate = new Promise((resolve) => {
    open = resolve;
  });
  return () => {
    side.gate = null;
    open();
  };
}

const heardAs = (status: SaveStatus): [SaveState, string | null] => [
  status.state,
  status.state === "failed" ? status.problem : null,
];

export class Heard implements SaveListener {
  readonly states: [SaveState, string | null][] = [];
  readonly drawnAtOnce: [SaveState, string | null][] = [];
  readonly failures: string[] = [];
  readonly places: Place[] = [];
  state(status: SaveStatus): void {
    this.states.push(heardAs(status));
  }
  shown(status: SaveStatus): void {
    this.states.push(heardAs(status));
    this.drawnAtOnce.push(heardAs(status));
  }
  failed(problem: string): void {
    this.failures.push(problem);
  }
  placed(place: Place): void {
    this.places.push(place);
  }
  get last(): SaveState | undefined {
    return this.states.at(-1)?.[0];
  }
}

export function editing(script: Script, place: Place | null = salt) {
  const side = new DiskSide();
  const heard = new Heard();
  const saver = new Saver(side, heard);
  let state: EditorState = scriptState(script.elements);
  saver.show(place, script.titlePage, state.doc);
  const edit = (next: EditorState) => {
    state = next;
    saver.changed(state.doc);
  };
  return {
    side,
    heard,
    saver,
    typed: (text: string) => edit(type(state, text)),
    undo: () => edit(press(state, "Ctrl-z").state),
    script: (): Script => ({ titlePage: script.titlePage, elements: fromDocument(state.doc) }),
  };
}

export const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms);

export const harbour: Script = {
  titlePage: { ...newTitlePage(), title: "Salt Line" },
  elements: [
    { type: "sceneHeading", text: "INT. HARBOUR OFFICE - NIGHT" },
    { type: "action", text: "The gate is locked." },
  ],
};

export const withHeading = (script: Script, text: string): Script => ({
  ...script,
  elements: [{ type: "sceneHeading", text }, ...script.elements.slice(1)],
});
