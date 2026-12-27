import type { DraftMove } from "../core/combine.ts";
import { counted, dayOf } from "./messages.ts";
import type { SaveState, SaveStatus } from "./saving.ts";

export type BackupState =
  | "off"
  | "backedUp"
  | "pushing"
  | "offline"
  | "failing"
  | "behind"
  | "diverged"
  | "paused"
  | "updating";

interface StatusFields {
  readonly remote: string | null;
  readonly waiting: number;
  readonly pending: boolean;
  readonly checking: boolean;
  readonly backedUp: number | null;
  readonly reason: string | null;
  readonly problem: string | null;
  readonly private: boolean;
  readonly incoming: readonly string[];
  readonly deleted: readonly string[];
  readonly version: number;
}

interface Paused extends StatusFields {
  readonly state: "paused";
  readonly refused: string;
}

interface Unpaused extends StatusFields {
  readonly state: Exclude<BackupState, "paused">;
  readonly refused: null;
}

export type BackupStatus = Paused | Unpaused;

export const NOT_CONNECTED: Unpaused = {
  state: "off",
  remote: null,
  waiting: 0,
  pending: false,
  checking: false,
  backedUp: null,
  reason: null,
  problem: null,
  private: false,
  incoming: [],
  deleted: [],
  refused: null,
  version: 0,
};

export interface Change {
  readonly path: string;
  readonly before: string | null;
  readonly after: string | null;
}

export interface Refused {
  readonly result: "refused";
  readonly reason: string;
}

export interface Failed {
  readonly result: "failed";
  readonly reason: string;
}

export type BroughtIn =
  | { readonly result: "upToDate" }
  | {
      readonly result: "updated";
      readonly changes: readonly Change[];
      readonly moves: readonly DraftMove[];
    }
  | { readonly result: "held" }
  | { readonly result: "diverged" }
  | Refused
  | Failed;

export type Checked =
  | { readonly result: "connected" }
  | { readonly result: "notGitHub" }
  | { readonly result: "offline"; readonly reason: string }
  | { readonly result: "unreachable"; readonly reason: string }
  | { readonly result: "public" }
  | { readonly result: "unknown"; readonly reason: string }
  | { readonly result: "holds" }
  | { readonly result: "problem"; readonly reason: string };

export type Coverage = "none" | "all" | "older" | "unknown";

export type Icon =
  | "cloudok"
  | "cloudclock"
  | "clouddown"
  | "cloudoff"
  | "clock"
  | "alert"
  | "unsaved"
  | "spin"
  | "check";

export type Words = readonly (string | { readonly code: string })[];

export const EXAMPLE_ADDRESS = "git@github.com:you/screenplays.git";

type BackupTone = "" | "warn";

export type Tone = BackupTone | "danger";

export interface IndicatorView {
  readonly icon: Icon;
  readonly label: string;
  readonly tone: Tone;
  readonly title: string;
}

export type Action = "connect" | "backUpNow" | "resume" | "change";

export interface PanelView {
  readonly tone: Tone;
  readonly icon: Icon;
  readonly heading: string;
  readonly text: string;
  readonly note: Words | null;
  readonly actions: readonly Action[];
  readonly busy: boolean;
}

export interface Note {
  readonly tone: BackupTone;
  readonly icon: Icon;
  readonly words: Words;
}

export interface Notice {
  readonly title: string;
  readonly message: string;
}

interface StateCopy {
  readonly tone: BackupTone;
  readonly icon: Icon;
  readonly label: string;
  readonly sentence: string;
  readonly heading: string;
  readonly text: string;
  readonly note?: Words | null;
  readonly actions: readonly Action[];
  readonly busy?: boolean;
}

export function ago(then: number, now: number): string {
  const minutes = Math.floor((now - then) / 60_000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${counted(minutes, "minute")} ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${counted(hours, "hour")} ago`;
  return `on ${dayOf(new Date(then), new Date(now))}`;
}

export function repository(remote: string): string {
  const github =
    /^(?:git@github\.com:|ssh:\/\/git@github\.com\/|https:\/\/github\.com\/)(.+?)(?:\.git)?\/?$/;
  const match = github.exec(remote);
  return match ? `github.com/${match[1]}` : remote;
}

const BACK_UP: readonly Action[] = ["backUpNow", "change"];
const BOTH_HAVE_CHANGES =
  "Both computers have changes. Tir combines them by itself, keeping both versions of a draft both changed.";
const BRINGING_IN = "Bringing in changes from your other computer.";
const CHECKING = "Checking GitHub for changes from your other computer.";

function stateCopy(backup: BackupStatus, saved: SaveState, now: number): StateCopy {
  const lastTry = backup.reason ? [`Last try: ${backup.reason}`] : null;
  if (backup.problem) {
    return {
      tone: "warn",
      icon: "alert",
      label: "Not backed up",
      sentence: `Not backed up: ${backup.problem}`,
      heading: "Not backed up",
      text: backup.problem,
      actions: backup.remote === null ? ["connect"] : BACK_UP,
    };
  }
  switch (backup.state) {
    case "off":
      return {
        tone: "",
        icon: "cloudoff",
        label: "Saved locally",
        sentence: "No GitHub repository is connected yet.",
        heading: "Not backed up to GitHub",
        text: "Your work is saved on this machine only.",
        actions: ["connect"],
      };
    case "pushing":
      return {
        tone: "",
        icon: "cloudclock",
        label: "Saved",
        sentence: "Backing up to GitHub.",
        heading: "Backing up…",
        text: "Sending your changes to GitHub.",
        actions: BACK_UP,
        busy: true,
      };
    case "updating":
      return {
        tone: "",
        icon: "clouddown",
        label: "Updating…",
        sentence: BRINGING_IN,
        heading: "Updating from GitHub…",
        text: BRINGING_IN,
        actions: BACK_UP,
        busy: true,
      };
    case "behind":
      return {
        tone: "",
        icon: "clouddown",
        label: "Update waiting",
        sentence:
          "GitHub has changes from your other computer. Tir brings them in when nothing here is at risk.",
        heading: "Update waiting",
        text: "GitHub has changes from your other computer. Tir brings them in by itself as soon as nothing on screen is at risk.",
        note: lastTry,
        actions: BACK_UP,
      };
    case "offline": {
      const { waiting } = backup;
      return {
        tone: "",
        icon: "cloudoff",
        label: "Offline",
        sentence:
          waiting === 0
            ? "Tir can’t reach GitHub and will try again."
            : `Offline: ${counted(waiting, "change")} will back up when GitHub is reachable.`,
        heading: "Offline",
        text:
          waiting === 0
            ? "Tir can’t reach GitHub. It keeps retrying on its own."
            : `Your work is saved here. ${counted(waiting, "change")} will back up when GitHub is reachable again; Tir keeps retrying on its own.`,
        actions: BACK_UP,
      };
    }
    case "failing":
      return {
        tone: "warn",
        icon: "alert",
        label: "Backup failing",
        sentence: `Backup failing: ${backup.reason ?? ""} Tir keeps trying.`,
        heading: "Backup failing",
        text: `The last backup did not finish: ${backup.reason ?? ""} Tir keeps trying on its own.`,
        actions: BACK_UP,
      };
    case "diverged":
      return {
        tone: "",
        icon: "clouddown",
        label: "Update waiting",
        sentence: BOTH_HAVE_CHANGES,
        heading: "Update waiting",
        text: BOTH_HAVE_CHANGES,
        note: lastTry,
        actions: BACK_UP,
      };
    case "paused":
      return {
        tone: "warn",
        icon: "alert",
        label: "Backup paused",
        sentence: `Backup paused: ${backup.refused}`,
        heading: "Backup paused",
        text: backup.refused,
        note: backup.reason ? [`Last check: ${backup.reason}`] : null,
        actions: ["resume", "change"],
      };
    case "backedUp":
      return backedUpCopy(backup, saved, now);
  }
}

function backedUpCopy(backup: BackupStatus, saved: SaveState, now: number): StateCopy {
  if (backup.checking) {
    return {
      tone: "",
      icon: "cloudclock",
      label: "Checking…",
      sentence: CHECKING,
      heading: "Checking GitHub…",
      text: CHECKING,
      actions: BACK_UP,
      busy: true,
    };
  }
  const when = backup.backedUp === null ? "" : ` ${ago(backup.backedUp, now)}`;
  const pending = {
    label: "Saved",
    sentence: `Changes not yet backed up.${when ? ` Last backed up to GitHub${when}.` : ""}`,
    actions: BACK_UP,
  };
  if (saved === "saving") {
    return {
      ...pending,
      tone: "",
      icon: "clock",
      heading: "Saving…",
      text: "Writing your changes to this machine. A backup follows after a few quiet minutes.",
    };
  }
  if (saved === "failed" || notYetBackedUp(backup)) {
    return {
      ...pending,
      tone: "",
      icon: "cloudclock",
      heading: "Backup pending",
      text: "The latest changes are not yet backed up to GitHub.",
    };
  }
  return {
    tone: "",
    icon: "cloudok",
    label: "Saved",
    sentence: `Backed up to GitHub${when}.`,
    heading: "Backed up",
    text: `Pushed to GitHub${when}. This machine has everything your other computer has backed up. Tir backs up again after a few quiet minutes, and when you close it.`,
    actions: BACK_UP,
  };
}

function notYetBackedUp(backup: BackupStatus): boolean {
  return backup.pending || backup.waiting > 0 || backup.backedUp === null || !backup.private;
}

function savedSentence(saved: SaveStatus, backup: BackupStatus): string {
  if (saved.state === "saving") return "Saving to this machine.";
  if (saved.state === "failed") return `Not saved: ${saved.problem}`;
  return backup.state === "off" && !backup.problem
    ? "Saved on this machine only."
    : "Saved on this machine.";
}

export function indicator(backup: BackupStatus, saved: SaveStatus, now: number): IndicatorView {
  const { tone, icon, label, sentence } = stateCopy(backup, saved.state, now);
  const title = `${savedSentence(saved, backup)} ${sentence}`;
  if (saved.state === "failed") {
    return { icon: "unsaved", label: "Not saved", tone: "danger", title };
  }
  if (saved.state === "saving" && tone !== "warn") {
    return { icon: "clock", label: "Saving…", tone, title };
  }
  return { icon, label, tone, title };
}

export function panel(backup: BackupStatus, saved: SaveStatus, now: number): PanelView {
  const copy = stateCopy(backup, saved.state, now);
  const view: PanelView = {
    tone: copy.tone,
    icon: copy.icon,
    heading: copy.heading,
    text: copy.text,
    note: copy.note ?? null,
    actions: copy.actions,
    busy: copy.busy ?? false,
  };
  if (saved.state !== "failed") return view;
  return {
    ...view,
    tone: "danger",
    icon: "unsaved",
    heading: "Latest edits are not saved",
    text: `${saved.problem} ${copy.sentence}`,
  };
}

export function checkedNote(
  checked: Checked,
  library: { readonly projects: number; readonly drafts: number },
): Note {
  const warn = (words: Words): Note => ({ tone: "warn", icon: "alert", words });
  switch (checked.result) {
    case "connected":
      return {
        tone: "",
        icon: "check",
        words: [
          `Connected. The first backup will hold ${counted(library.projects, "project")} and ${counted(library.drafts, "draft")}.`,
        ],
      };
    case "notGitHub":
      return warn([
        "That isn’t a GitHub repository’s address. Copy it from the repository’s Code button on GitHub, such as ",
        { code: EXAMPLE_ADDRESS },
        ".",
      ]);
    case "offline":
      return warn([
        "Tir couldn’t reach GitHub. Check that this machine is online, then try again.",
      ]);
    case "unreachable":
      return warn([
        "Tir couldn’t reach that repository with this machine’s git login. Check the address, or sign in with ",
        { code: "gh auth login" },
        ` in a terminal. Git said: ${checked.reason}`,
      ]);
    case "public":
      return warn([
        "This repository is public, so anyone could read your scripts. Make it private on GitHub, or use another repository.",
      ]);
    case "unknown":
      return warn([
        `Tir couldn’t check whether this repository is private (${checked.reason.replace(/\.$/, "")}). Try again in a minute.`,
      ]);
    case "holds":
      return {
        tone: "",
        icon: "cloudoff",
        words: [
          "This repository already holds work. Tir can check it and open it as a library without merging it with your local work.",
        ],
      };
    case "problem":
      return warn([checked.reason]);
  }
}

export function deletionNote(coverage: Coverage): string {
  const undo = "This can’t be undone in Tir.";
  switch (coverage) {
    case "all":
      return `Tir found this version in GitHub’s known backup history. ${undo}`;
    case "older":
      return `Tir found a different version at this path in GitHub’s known backup history, but couldn’t confirm that it holds this version. ${undo}`;
    case "none":
      return `Tir found no matching backup and no version at this path. ${undo}`;
    case "unknown":
      return `Tir couldn’t verify the backup. ${undo}`;
  }
}

export const UPDATED = "Updated with changes from your other computer.";

export const LOAD_RACED = "The library changed during Load. Try again.";

export const WINDOW_NOT_UPDATED = "Tir brought in changes, but could not update the window";

export function changedElsewhere(name: string): string {
  return `“${name}” was changed on your other computer. Load it to continue from there.`;
}

export function deletedElsewhere(name: string): string {
  return `“${name}” was deleted on your other computer.`;
}

export function combinedMessage(notes: {
  readonly clashes: readonly {
    readonly kind: "draft" | "project";
    readonly name: string;
    readonly copyName: string;
  }[];
  readonly renames: readonly {
    readonly kind: "draft" | "project";
    readonly kept: string;
    readonly lost: string;
  }[];
}): Notice | null {
  const parts: string[] = [];
  for (const { kind, name, copyName } of notes.clashes) {
    parts.push(
      kind === "draft"
        ? `“${name}” was changed on both computers. Both versions are kept: “${name}” is the one from your other computer, and “${copyName}” is this computer’s. Compare them and delete the one you don’t want.`
        : `“${name}” was made on both computers. Both are kept: “${name}” is the one from your other computer, and “${copyName}” is this computer’s.`,
    );
  }
  for (const { kind, kept, lost } of notes.renames) {
    parts.push(
      `Both computers renamed the same ${kind}. This computer’s name, “${kept}”, is kept; your other computer’s, “${lost}”, isn’t.`,
    );
  }
  if (parts.length === 0) return null;
  return {
    title: notes.clashes.length ? "Both versions kept" : "Renamed on both computers",
    message: parts.join("\n\n"),
  };
}
