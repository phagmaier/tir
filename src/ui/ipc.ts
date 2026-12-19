import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import type { BackupStatus, BroughtIn, Checked, Coverage } from "./backup.ts";
import type { Combined, Described, Plan } from "./combining.ts";
import type { VersionList } from "./draft-menu.ts";
import type { LibraryPlace } from "./library-move-dialog.ts";
import type { Opened } from "./projects.ts";
import type { Keep } from "./sync.ts";

interface Listed {
  readonly folder: string;
  readonly text: string | null;
  readonly problem: string | null;
  readonly files: readonly string[];
  readonly edited: Readonly<Record<string, number>>;
  readonly version: string;
}

type NoArgs = Record<string, never>;

export interface Exported {
  readonly shown: string;
  readonly id: number;
}

interface Signature<Args, Result> {
  args: Args;
  result: Result;
}

interface Commands {
  read_settings: Signature<NoArgs, string | null>;
  write_settings: Signature<{ text: string }, void>;
  list_library: Signature<NoArgs, { names: string[]; projects: Listed[] }>;
  library_place: Signature<NoArgs, string>;
  show_library: Signature<NoArgs, void>;
  create_project: Signature<
    { folder: string; project: string; draft: string; text: string; copy: string },
    string | null
  >;
  write_project: Signature<{ folder: string; was: string; project: string }, void>;
  rename_project: Signature<
    { folder: string; to: string; was: string; project: string },
    { folder: string; renamed: boolean; warning: string | null }
  >;
  delete_project: Signature<{ folder: string; version: string }, void>;
  create_draft: Signature<
    { folder: string; draft: string; text: string; copy: string; was: string; project: string },
    void
  >;
  read_draft: Signature<{ folder: string; draft: string }, string>;
  open_draft: Signature<{ folder: string; draft: string }, string>;
  write_draft: Signature<{ folder: string; draft: string; text: string; copy: string }, void>;
  reconcile_copy: Signature<{ folder: string; draft: string; copy: string }, void>;
  rename_draft: Signature<
    {
      folder: string;
      draft: string;
      to: string;
      was: string;
      project: string;
      checkpoint: { file: string; project: string };
    },
    { file: string; retained: string[]; warning: string | null }
  >;
  delete_draft: Signature<
    { folder: string; draft: string; was: string; project: string },
    string | null
  >;
  list_versions: Signature<{ folder: string; draft: string }, VersionList>;
  read_version: Signature<{ listing: number; index: number }, string>;
  read_dictionary: Signature<NoArgs, string>;
  add_to_dictionary: Signature<{ word: string }, void>;
  announce: Signature<{ message: string }, void>;
  backup_status: Signature<NoArgs, BackupStatus>;
  back_up_now: Signature<NoArgs, BackupStatus | null>;
  connect_repository: Signature<{ address: string }, Checked>;
  open_existing_backup: Signature<{ address: string }, boolean>;
  library_move_place: Signature<NoArgs, LibraryPlace>;
  choose_library_location: Signature<NoArgs, string | null>;
  move_library: Signature<{ name: string }, void>;
  backup_of: Signature<{ folder: string; draft: string | null }, Coverage>;
  backup_at_launch: Signature<{ within: number }, BackupStatus>;
  glance_at_github: Signature<NoArgs, void>;
  bring_in: Signature<{ keep: Keep }, BroughtIn>;
  recover_inbound: Signature<NoArgs, BroughtIn | null>;
  describe_divergence: Signature<NoArgs, Described>;
  combine: Signature<{ plan: Plan }, Combined>;
  open_script: Signature<NoArgs, Opened | null>;
  export_fountain: Signature<{ name: string; text: string }, Exported>;
  export_fdx: Signature<{ name: string; text: string }, Exported>;
  show_export: Signature<{ id: number }, void>;
  ask: Signature<{ title: string; question: string; yes: string }, boolean>;
  tell: Signature<{ title: string; message: string }, void>;
  hold_close: Signature<NoArgs, void>;
  close_window: Signature<NoArgs, void>;
}

type Command = keyof Commands;
type ArgList<C extends Command> = Commands[C]["args"] extends NoArgs ? [] : [Commands[C]["args"]];

type ErrorKind = "changed" | "other";

export class CommandError extends Error {
  readonly kind: ErrorKind;

  constructor(kind: ErrorKind, message: string) {
    super(message);
    this.kind = kind;
  }
}

interface Failure {
  readonly kind: ErrorKind;
  readonly message: string;
}

function isFailure(error: unknown): error is Failure {
  return typeof error === "object" && error !== null && "kind" in error && "message" in error;
}

function typed(error: unknown): never {
  throw isFailure(error) ? new CommandError(error.kind, error.message) : error;
}

export function call<C extends Command>(
  command: C,
  ...args: ArgList<C>
): Promise<Commands[C]["result"]>;
export function call(command: Command, args?: Record<string, unknown>): Promise<unknown> {
  return invoke(command, args).catch(typed);
}

export type Tell = (title: string, message: string) => Promise<void>;

export const tell: Tell = (title, message) => call("tell", { title, message }).catch(console.error);

export const ask = (title: string, question: string, yes: string): Promise<boolean> =>
  call("ask", { title, question, yes });

export function exportPdf(name: string, bytes: Uint8Array): Promise<Exported> {
  return invoke<Exported>("export_pdf", bytes, {
    headers: { "tir-name": encodeURIComponent(name) },
  }).catch(typed);
}

interface Events {
  "tir://backup": BackupStatus;
  "tir://close": null;
  "tir://library-move": null;
}

export async function onEvent<E extends keyof Events>(
  event: E,
  heard: (payload: Events[E]) => void,
): Promise<void> {
  await listen<Events[E]>(event, ({ payload }) => heard(payload));
}
