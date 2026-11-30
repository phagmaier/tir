/**
 * Backup as the page shows it (brief, "Saving and backup"; architecture,
 * "Backup"): how the Rust side reports it (`backup.rs`), and the words and
 * icons the top bar's indicator, the backup panel and the connect dialog
 * give each state (prototype piece 5). No DOM here, so tests read the words.
 */
import type { DraftMove } from "../core/combine.ts";
import type { SaveState } from "./saving.ts";

export type BackupState =
  | "off"
  | "backedUp"
  | "pushing"
  | "offline"
  | "failing"
  | "behind"
  | "diverged"
  | "paused"
  /** The page's own, never the Rust side's: it is bringing GitHub's changes in. */
  | "updating";

/** How backup stands (`backup::Status`). */
export interface BackupStatus {
  readonly state: BackupState;
  /** The connected repository's address. */
  readonly remote: string | null;
  /** Commits GitHub does not have yet. */
  readonly waiting: number;
  /** Saved changes awaiting their local commit. */
  readonly pending: boolean;
  /** When the newest commit GitHub has was made, in milliseconds since 1970. */
  readonly backedUp: number | null;
  /** Why the last push or check failed, while Tir tries again. */
  readonly reason: string | null;
  /** Why Tir cannot record the library's changes, if it cannot. */
  readonly problem: string | null;
  /** This destination last passed a privacy check. */
  readonly private: boolean;
  /** While behind or paused, the drafts GitHub changed that this machine lacks, as `folder/drafts/file`. */
  readonly incoming: readonly string[];
  /** Of `incoming`, the drafts GitHub deleted. */
  readonly deleted: readonly string[];
  /** While paused, why Tir won’t bring GitHub’s changes in; null when this machine has commits of its own too. */
  readonly refused: string | null;
  /** Counts the statuses published: a lower one reached the page late. */
  readonly version: number;
}

export const NOT_CONNECTED: BackupStatus = {
  state: "off",
  remote: null,
  waiting: 0,
  pending: false,
  backedUp: null,
  reason: null,
  problem: null,
  private: false,
  incoming: [],
  deleted: [],
  refused: null,
  version: 0,
};

/** What a path holds in two commits (`git::Change`): its blob in each, null where absent. */
export interface Change {
  readonly path: string;
  readonly before: string | null;
  readonly after: string | null;
}

/** What came of bringing GitHub’s changes in (`sync::BroughtIn`). */
export type BroughtIn =
  | { readonly result: "upToDate" }
  | {
      readonly result: "updated";
      readonly changes: readonly Change[];
      readonly moves: readonly DraftMove[];
    }
  | { readonly result: "held" }
  | { readonly result: "diverged" }
  | { readonly result: "refused"; readonly reason: string }
  | { readonly result: "failed"; readonly reason: string };

/** What came of connecting a repository (`backup::Checked`). */
export type Checked =
  | { readonly result: "connected" }
  | { readonly result: "notGitHub" }
  | { readonly result: "offline"; readonly reason: string }
  | { readonly result: "unreachable"; readonly reason: string }
  | { readonly result: "public" }
  | { readonly result: "unknown"; readonly reason: string }
  | { readonly result: "holds" }
  | { readonly result: "problem"; readonly reason: string };

/** How much of a project or draft GitHub holds (`git::Coverage`). */
export type Coverage = "none" | "all" | "older" | "unknown";

export type Icon = "cloudok" | "cloudoff" | "alert" | "spin" | "check";

/** Text in which `code` parts show as code, such as a command to type. */
export type Words = readonly (string | { readonly code: string })[];

/** The indicator's backup half, and its tooltip, which says both halves. */
export interface Shown {
  readonly icon: Icon;
  readonly label: string;
  readonly warn: boolean;
  readonly title: string;
}

export type Action = "connect" | "backUpNow" | "resume" | "change";

/** The backup panel's head, note and actions. */
export interface PanelView {
  readonly tone: "" | "ok" | "warn";
  readonly icon: Icon;
  readonly heading: string;
  readonly text: string;
  readonly note: Words | null;
  readonly actions: readonly Action[];
  /** Back up now waits: a save or a push is under way. */
  readonly busy: boolean;
}

/** A note in the connect dialog. */
export interface Note {
  readonly tone: "" | "ok" | "warn";
  readonly icon: Icon;
  readonly words: Words;
}

const DAY = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric" });
const DAY_AND_YEAR = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
});

const plural = (count: number, one: string, many = `${one}s`) =>
  `${count} ${count === 1 ? one : many}`;

/** When `then` was, from `now`: "just now", "3 minutes ago", "on Nov 26". */
export function ago(then: number, now: number): string {
  const minutes = Math.floor((now - then) / 60_000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${plural(minutes, "minute")} ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${plural(hours, "hour")} ago`;
  const date = new Date(then);
  const format = date.getFullYear() === new Date(now).getFullYear() ? DAY : DAY_AND_YEAR;
  return `on ${format.format(date)}`;
}

/** The repository as the panel names it: "github.com/you/screenplays". */
export function repository(remote: string): string {
  const github =
    /^(?:git@github\.com:|ssh:\/\/git@github\.com\/|https:\/\/github\.com\/)(.+?)(?:\.git)?\/?$/;
  const match = github.exec(remote);
  return match ? `github.com/${match[1]}` : remote;
}

const BOTH_HAVE_CHANGES =
  "Both computers have changes. Tir combines them by itself, keeping both versions of a draft both changed.";
const NOT_BROUGHT_IN = "GitHub has changes Tir couldn’t bring in yet. It tries again by itself.";

function savedSentence(saved: SaveState, problem: string | null, off: boolean): string {
  if (saved === "saving") return "Saving to this machine.";
  if (saved === "failed") return `Not saved: ${problem ?? ""}`;
  return off ? "Saved on this machine only." : "Saved on this machine.";
}

function waiting(backup: BackupStatus): boolean {
  return backup.pending || backup.waiting > 0 || backup.backedUp === null || !backup.private;
}

/** The indicator's backup half, said apart from saving, given the saved state beside it. */
function backupHalf(
  backup: BackupStatus,
  saved: SaveState,
  now: number,
): Omit<Shown, "title"> & { readonly sentence: string } {
  const shown = (icon: Icon, label: string, warn: boolean, sentence: string) => ({
    icon,
    label,
    warn,
    sentence,
  });
  if (backup.problem)
    return shown("alert", "Not backed up", true, `Not backed up: ${backup.problem}`);
  switch (backup.state) {
    case "off":
      return shown("cloudoff", "Not backed up", false, "No GitHub repository is connected yet.");
    case "pushing":
      return shown("spin", "Backing up…", false, "Backing up to GitHub.");
    case "updating":
      return shown(
        "spin",
        "Updating from GitHub…",
        false,
        "Bringing in changes from your other computer.",
      );
    case "behind":
      return shown(
        "cloudoff",
        "Update waiting",
        false,
        "GitHub has changes from your other computer. Tir brings them in when nothing here is at risk.",
      );
    case "offline":
      if (backup.waiting === 0)
        return shown("cloudoff", "Offline", false, "Tir can’t reach GitHub and will try again.");
      return shown(
        "cloudoff",
        `Offline, ${backup.waiting} waiting`,
        false,
        `Offline: ${plural(backup.waiting, "change")} will back up when GitHub is reachable.`,
      );
    case "failing":
      return shown(
        "alert",
        "Backup failing",
        true,
        `Backup failing: ${backup.reason ?? ""} Tir keeps trying.`,
      );
    case "diverged":
      return shown("cloudoff", "Update waiting", false, BOTH_HAVE_CHANGES);
    case "paused":
      return shown(
        "alert",
        "Backup paused",
        true,
        `Backup paused: ${backup.refused ?? NOT_BROUGHT_IN}`,
      );
    case "backedUp": {
      const when = backup.backedUp === null ? "" : ` ${ago(backup.backedUp, now)}`;
      if (saved !== "saved" || waiting(backup)) {
        const last = when ? ` Last backed up to GitHub${when}.` : "";
        return shown("cloudoff", "Backup pending", false, `Changes not yet backed up.${last}`);
      }
      return shown("cloudok", "Backed up", false, `Backed up to GitHub${when}.`);
    }
  }
}

/** The indicator's backup half, given the saved state beside it. */
export function indicator(
  backup: BackupStatus,
  saved: SaveState,
  problem: string | null,
  now: number,
): Shown {
  const { icon, label, warn, sentence } = backupHalf(backup, saved, now);
  const off = backup.state === "off" && !backup.problem;
  return {
    // A save under way turns the cloud, as in prototype piece 5.
    icon: saved === "saving" && !warn ? "spin" : icon,
    label,
    warn,
    title: `${savedSentence(saved, problem, off)} ${sentence}`,
  };
}

/**
 * The backup panel for `backup`, given the saved state and why a save
 * failed. A failed save comes first: the backup's own words
 * would tell the writer their work is saved.
 */
export function panel(
  backup: BackupStatus,
  saved: SaveState,
  problem: string | null,
  now: number,
): PanelView {
  const view = backupPanel(backup, saved, now);
  if (saved !== "failed") return view;
  const { sentence } = backupHalf(backup, saved, now);
  return {
    ...view,
    tone: "warn",
    icon: "alert",
    heading: "Latest edits are not saved",
    text: problem ? `${problem} ${sentence}` : sentence,
  };
}

function backupPanel(backup: BackupStatus, saved: SaveState, now: number): PanelView {
  const connected = backup.remote !== null;
  const view = (
    tone: PanelView["tone"],
    icon: Icon,
    heading: string,
    text: string,
    actions: readonly Action[],
    { note = null, busy = false }: { note?: Words | null; busy?: boolean } = {},
  ): PanelView => ({ tone, icon, heading, text, note, actions, busy });
  const backUp: readonly Action[] = ["backUpNow", "change"];
  if (backup.problem) {
    return view("warn", "alert", "Not backed up", backup.problem, connected ? backUp : ["connect"]);
  }
  switch (backup.state) {
    case "off":
      return view(
        "",
        "cloudoff",
        "Not backed up to GitHub",
        "Your work is saved on this machine only.",
        ["connect"],
      );
    case "paused":
      // A pull by hand would bring in what Tir refuses: no command for it.
      return view(
        "warn",
        "alert",
        "Backup paused",
        backup.refused ?? NOT_BROUGHT_IN,
        ["resume", "change"],
        { note: backup.reason ? [`Last check: ${backup.reason}`] : null },
      );
    case "diverged":
      return view("", "cloudoff", "Update waiting", BOTH_HAVE_CHANGES, backUp, {
        note: backup.reason ? [`Last try: ${backup.reason}`] : null,
      });
    case "offline":
      return view(
        "",
        "cloudoff",
        "Offline",
        backup.waiting > 0
          ? `Your work is saved here. ${plural(backup.waiting, "change")} will back up when GitHub is reachable again; Tir keeps retrying on its own.`
          : "Tir can’t reach GitHub. It keeps retrying on its own.",
        backUp,
      );
    case "failing":
      return view(
        "warn",
        "alert",
        "Backup failing",
        `The last backup did not finish: ${backup.reason ?? ""} Tir keeps trying on its own.`,
        backUp,
      );
    case "pushing":
      return view("", "spin", "Backing up…", "Sending your changes to GitHub.", backUp, {
        busy: true,
      });
    case "updating":
      return view(
        "",
        "spin",
        "Updating from GitHub…",
        "Bringing in changes from your other computer.",
        backUp,
        { busy: true },
      );
    case "behind":
      return view(
        "",
        "cloudoff",
        "Update waiting",
        "GitHub has changes from your other computer. Tir brings them in by itself as soon as nothing on screen is at risk.",
        backUp,
        { note: backup.reason ? [`Last try: ${backup.reason}`] : null },
      );
    case "backedUp":
      if (saved === "saving") {
        return view(
          "",
          "spin",
          "Saving…",
          "Writing your changes to this machine. A backup follows after a few quiet minutes.",
          backUp,
        );
      }
      if (waiting(backup)) {
        return view(
          "",
          "cloudoff",
          "Backup pending",
          "The latest changes are not yet backed up to GitHub.",
          backUp,
        );
      }
      return view(
        "ok",
        "cloudok",
        "Backed up",
        `Pushed to GitHub${backup.backedUp === null ? "" : ` ${ago(backup.backedUp, now)}`}. This machine has everything your other computer has backed up. Tir backs up again after a few quiet minutes, and when you close it.`,
        backUp,
      );
  }
}

/** What the connect dialog says of `checked`; `library` counts what the first backup holds. */
export function checkedNote(
  checked: Checked,
  library: { readonly projects: number; readonly drafts: number },
): Note {
  const warn = (words: Words): Note => ({ tone: "warn", icon: "alert", words });
  switch (checked.result) {
    case "connected":
      return {
        tone: "ok",
        icon: "check",
        words: [
          `Connected. The first backup will hold ${plural(library.projects, "project")} and ${plural(library.drafts, "draft")}.`,
        ],
      };
    case "notGitHub":
      return warn([
        "That isn’t a GitHub repository’s address. Copy it from the repository’s Code button on GitHub, such as ",
        { code: "git@github.com:you/screenplays.git" },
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
      return warn([
        "This repository already holds work that isn’t in this library. Use a new, empty private repository. To use this one on a second computer, clone it as that computer’s library instead, with Tir closed.",
      ]);
    case "problem":
      return warn([checked.reason]);
  }
}

/** The backup evidence and undo warning in a Delete confirmation. */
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

/** The toast once changes from the other computer are in. */
export const UPDATED = "Updated with changes from your other computer.";

/**
 * The banner over the draft on screen, `name`, when the other computer
 * changed it while the writer is working in it here. Its button is Load.
 */
export function changedElsewhere(name: string): string {
  return `“${name}” was changed on your other computer. Load it to continue from there.`;
}

/** The toast when the draft on screen, or its whole project, went on the other computer. */
export function deletedElsewhere(name: string): string {
  return `“${name}” was deleted on your other computer.`;
}

/**
 * What Tir tells the writer, once, after combining both machines' changes:
 * each draft or project kept twice, and each name of the other computer's
 * that this machine's beat; null when there is nothing to tell.
 */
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
}): { readonly title: string; readonly message: string } | null {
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
