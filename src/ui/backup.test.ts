import { describe, expect, it } from "vitest";
import {
  ago,
  type BackupStatus,
  checkedNote,
  combinedMessage,
  deletionNote,
  indicator,
  NOT_CONNECTED,
  panel,
  repository,
} from "./backup.ts";

const NOW = Date.UTC(2026, 10, 27, 15, 0);
const MINUTE = 60_000;
const backedUp: BackupStatus = {
  ...NOT_CONNECTED,
  state: "backedUp",
  remote: "git@github.com:you/screenplays.git",
  backedUp: NOW - 3 * MINUTE,
  private: true,
};

describe("when backups were", () => {
  it("reads as a writer would say it", () => {
    expect(ago(NOW - 20_000, NOW)).toBe("just now");
    expect(ago(NOW - MINUTE, NOW)).toBe("1 minute ago");
    expect(ago(NOW - 59 * MINUTE, NOW)).toBe("59 minutes ago");
    expect(ago(NOW - 60 * MINUTE, NOW)).toBe("1 hour ago");
    expect(ago(NOW - 5 * 60 * MINUTE, NOW)).toBe("5 hours ago");
    expect(ago(Date.UTC(2026, 10, 25, 12), NOW)).toBe("on Nov 25");
    expect(ago(Date.UTC(2025, 11, 30, 12), NOW)).toBe("on Dec 30, 2025");
  });
});

describe("the repository's name", () => {
  it("drops GitHub's address forms to the panel's, and shows any other address as it is", () => {
    for (const remote of [
      "git@github.com:you/screenplays.git",
      "ssh://git@github.com/you/screenplays.git",
      "https://github.com/you/screenplays.git",
      "https://github.com/you/screenplays",
    ]) {
      expect(repository(remote)).toBe("github.com/you/screenplays");
    }
    expect(repository("/srv/git/screenplays.git")).toBe("/srv/git/screenplays.git");
  });
});

describe("the indicator", () => {
  it("says each state as prototype piece 5 does", () => {
    expect(indicator(backedUp, "saved", null, NOW)).toEqual({
      icon: "cloudok",
      label: "Backed up",
      warn: false,
      title: "Saved on this machine. Backed up to GitHub 3 minutes ago.",
    });
    expect(indicator(backedUp, "saving", null, NOW)).toEqual({
      icon: "spin",
      label: "Backup pending",
      warn: false,
      title:
        "Saving to this machine. Changes not yet backed up. Last backed up to GitHub 3 minutes ago.",
    });
    expect(indicator({ ...backedUp, state: "offline", waiting: 6 }, "saved", null, NOW)).toEqual({
      icon: "cloudoff",
      label: "Offline, 6 waiting",
      warn: false,
      title: "Saved on this machine. Offline: 6 changes will back up when GitHub is reachable.",
    });
    expect(
      indicator({ ...backedUp, state: "paused", refused: "Not Tir’s." }, "saved", null, NOW),
    ).toEqual({
      icon: "alert",
      label: "Backup paused",
      warn: true,
      title: "Saved on this machine. Backup paused: Not Tir’s.",
    });
    expect(indicator(NOT_CONNECTED, "saved", null, NOW)).toEqual({
      icon: "cloudoff",
      label: "Not backed up",
      warn: false,
      title: "Saved on this machine only. No GitHub repository is connected yet.",
    });
  });

  it("warns of a failing backup and of one Tir cannot make, with why, keeping the warning's icon while saving", () => {
    const failing = indicator(
      { ...backedUp, state: "failing", reason: "Repository not found." },
      "saved",
      null,
      NOW,
    );
    expect(failing.warn).toBe(true);
    expect(failing.label).toBe("Backup failing");
    expect(failing.title).toBe(
      "Saved on this machine. Backup failing: Repository not found. Tir keeps trying.",
    );
    const broken = indicator(
      { ...NOT_CONNECTED, problem: "Tir could not find git on this machine." },
      "saving",
      null,
      NOW,
    );
    expect(broken).toMatchObject({ icon: "alert", label: "Not backed up", warn: true });
    expect(broken.title).toBe(
      "Saving to this machine. Not backed up: Tir could not find git on this machine.",
    );
  });

  it("says why a save failed, as the saver puts it, before backup", () => {
    const why = "No space left. Tir tries again in a moment.";
    expect(indicator(backedUp, "failed", why, NOW).title).toBe(
      "Not saved: No space left. Tir tries again in a moment. Changes not yet backed up. Last backed up to GitHub 3 minutes ago.",
    );
  });
});

describe("the backup panel", () => {
  it("offers what each state allows", () => {
    expect(panel(NOT_CONNECTED, "saved", null, NOW)).toMatchObject({
      heading: "Not backed up to GitHub",
      text: "Your work is saved on this machine only.",
      actions: ["connect"],
    });
    expect(panel(backedUp, "saved", null, NOW)).toMatchObject({
      tone: "ok",
      heading: "Backed up",
      text: "Pushed to GitHub 3 minutes ago. This machine has everything your other computer has backed up. Tir backs up again after a few quiet minutes, and when you close it.",
      actions: ["backUpNow", "change"],
      busy: false,
    });
    expect(panel(backedUp, "saving", null, NOW)).toMatchObject({
      icon: "spin",
      heading: "Saving…",
      busy: false,
    });
    expect(panel({ ...backedUp, state: "pushing" }, "saved", null, NOW)).toMatchObject({
      heading: "Backing up…",
      busy: true,
    });
    expect(panel({ ...backedUp, state: "offline", waiting: 1 }, "saved", null, NOW).text).toBe(
      "Your work is saved here. 1 change will back up when GitHub is reachable again; Tir keeps retrying on its own.",
    );
  });

  it("does not report saved changes, a queued commit, an unchecked backup or a failed save as backed up", () => {
    for (const backup of [
      { ...backedUp, pending: true },
      { ...backedUp, waiting: 1 },
      { ...backedUp, private: false },
      { ...backedUp, backedUp: null },
    ]) {
      expect(indicator(backup, "saved", null, NOW).label).toBe("Backup pending");
      expect(panel(backup, "saved", null, NOW).heading).toBe("Backup pending");
    }
    expect(indicator(backedUp, "failed", "No space left.", NOW).label).toBe("Backup pending");
  });

  it("says first that the latest edits are not saved, then where backup stands", () => {
    const why = "No space left. Tir tries again in a moment.";
    const failed = (backup: BackupStatus) => panel(backup, "failed", why, NOW);
    expect(failed(NOT_CONNECTED)).toMatchObject({
      tone: "warn",
      icon: "alert",
      heading: "Latest edits are not saved",
      text: "No space left. Tir tries again in a moment. No GitHub repository is connected yet.",
      actions: ["connect"],
    });
    expect(failed({ ...backedUp, state: "offline", waiting: 1 })).toMatchObject({
      heading: "Latest edits are not saved",
      text: "No space left. Tir tries again in a moment. Offline: 1 change will back up when GitHub is reachable.",
      actions: ["backUpNow", "change"],
    });
    expect(failed(backedUp).text).toBe(
      "No space left. Tir tries again in a moment. Changes not yet backed up. Last backed up to GitHub 3 minutes ago.",
    );
    expect(failed({ ...backedUp, state: "paused", refused: "Not Tir’s." }).note).toBeNull();
    for (const panelView of [
      failed(NOT_CONNECTED),
      failed({ ...backedUp, state: "offline", waiting: 1 }),
      failed({ ...backedUp, state: "paused", refused: "Not Tir’s." }),
      failed(backedUp),
    ])
      expect(panelView.text).not.toMatch(/saved here|saved on this machine|safe/i);
  });

  it("puts a problem first, and offers to connect only without a repository", () => {
    const problem = "Tir could not find git on this machine, so it cannot back up the library.";
    expect(panel({ ...backedUp, problem }, "saved", null, NOW)).toMatchObject({
      tone: "warn",
      text: problem,
      actions: ["backUpNow", "change"],
    });
    expect(panel({ ...NOT_CONNECTED, problem }, "saved", null, NOW).actions).toEqual(["connect"]);
  });
});

describe("the connect dialog's notes", () => {
  it("counts what the first backup holds", () => {
    expect(checkedNote({ result: "connected" }, { projects: 4, drafts: 9 }).words.join("")).toBe(
      "Connected. The first backup will hold 4 projects and 9 drafts.",
    );
    expect(checkedNote({ result: "connected" }, { projects: 1, drafts: 1 }).words.join("")).toBe(
      "Connected. The first backup will hold 1 project and 1 draft.",
    );
  });

  it("warns of a public repository and one this login cannot reach", () => {
    const none = { projects: 0, drafts: 0 };
    expect(checkedNote({ result: "public" }, none)).toEqual({
      tone: "warn",
      icon: "alert",
      words: [
        "This repository is public, so anyone could read your scripts. Make it private on GitHub, or use another repository.",
      ],
    });
    const unreachable = checkedNote(
      { result: "unreachable", reason: "Repository not found." },
      none,
    );
    expect(unreachable.words).toContainEqual({ code: "gh auth login" });
    expect(unreachable.words.at(-1)).toBe(" in a terminal. Git said: Repository not found.");
  });
});

describe("the warning before deleting", () => {
  it("distinguishes a match from a different version, no backup, and a failed check", () => {
    expect(deletionNote("all")).toContain("found this version in GitHub’s known backup history");
    expect(deletionNote("older")).toContain("couldn’t confirm that it holds this version");
    expect(deletionNote("none")).toContain("no matching backup and no version at this path");
    expect(deletionNote("unknown")).toContain("couldn’t verify the backup");
    for (const coverage of ["all", "older", "none", "unknown"] as const) {
      expect(deletionNote(coverage)).toContain("can’t be undone in Tir");
    }
  });
});

describe("syncing with the other computer", () => {
  it("says GitHub is ahead, and that Tir is bringing its changes in", () => {
    const behind: BackupStatus = {
      ...backedUp,
      state: "behind",
      incoming: ["Salt Line/drafts/x.tir"],
    };
    expect(indicator(behind, "saved", null, NOW)).toEqual({
      icon: "cloudoff",
      label: "Update waiting",
      warn: false,
      title:
        "Saved on this machine. GitHub has changes from your other computer. Tir brings them in when nothing here is at risk.",
    });
    expect(panel(behind, "saved", null, NOW)).toMatchObject({
      heading: "Update waiting",
      note: null,
      actions: ["backUpNow", "change"],
    });
    const updating: BackupStatus = { ...behind, state: "updating" };
    expect(indicator(updating, "saved", null, NOW)).toMatchObject({
      icon: "spin",
      label: "Updating from GitHub…",
      warn: false,
    });
    expect(panel(updating, "saved", null, NOW)).toMatchObject({
      icon: "spin",
      heading: "Updating from GitHub…",
      text: "Bringing in changes from your other computer.",
      busy: true,
    });
  });

  it("gives the reason Tir refused GitHub’s changes, with no command to bring them in by hand", () => {
    const refused =
      "Your other computer saved this library with a newer Tir. Update Tir on this computer to keep syncing.";
    const paused: BackupStatus = { ...backedUp, state: "paused", refused };
    expect(indicator(paused, "saved", null, NOW)).toMatchObject({
      label: "Backup paused",
      warn: true,
      title: `Saved on this machine. Backup paused: ${refused}`,
    });
    expect(panel(paused, "saved", null, NOW)).toMatchObject({
      tone: "warn",
      heading: "Backup paused",
      text: refused,
      note: null,
      actions: ["resume", "change"],
    });
    expect(panel({ ...paused, reason: "Offline." }, "saved", null, NOW).note).toEqual([
      "Last check: Offline.",
    ]);
  });
});

describe("combining both computers' changes", () => {
  it("says both computers have changes while Tir combines them", () => {
    const diverged: BackupStatus = { ...backedUp, state: "diverged" };
    expect(indicator(diverged, "saved", null, NOW)).toMatchObject({
      icon: "cloudoff",
      label: "Update waiting",
      warn: false,
    });
    expect(panel(diverged, "saved", null, NOW)).toMatchObject({
      heading: "Update waiting",
      text: "Both computers have changes. Tir combines them by itself, keeping both versions of a draft both changed.",
      note: null,
    });
  });

  it("tells once which drafts and projects were kept twice, and which names were not kept", () => {
    expect(
      combinedMessage({
        clashes: [
          {
            kind: "draft",
            name: "First Draft",
            copyName: "First Draft (from nix-laptop, Nov 29)",
          },
          {
            kind: "project",
            name: "Untitled Screenplay",
            copyName: "Untitled Screenplay 2",
          },
        ],
        renames: [{ kind: "draft", kept: "Polish", lost: "Rewrite" }],
      }),
    ).toEqual({
      title: "Both versions kept",
      message: [
        "“First Draft” was changed on both computers. Both versions are kept: “First Draft” is the one from your other computer, and “First Draft (from nix-laptop, Nov 29)” is this computer’s. Compare them and delete the one you don’t want.",
        "“Untitled Screenplay” was made on both computers. Both are kept: “Untitled Screenplay” is the one from your other computer, and “Untitled Screenplay 2” is this computer’s.",
        "Both computers renamed the same draft. This computer’s name, “Polish”, is kept; your other computer’s, “Rewrite”, isn’t.",
      ].join("\n\n"),
    });
    expect(combinedMessage({ clashes: [], renames: [] })).toBeNull();
    expect(
      combinedMessage({ clashes: [], renames: [{ kind: "project", kept: "A", lost: "B" }] })?.title,
    ).toBe("Renamed on both computers");
  });
});

describe("every state's words", () => {
  const words = (backup: BackupStatus) => ({
    indicator: indicator(backup, "saved", null, NOW),
    panel: panel(backup, "saved", null, NOW),
  });
  const trying: BackupStatus = { ...backedUp, waiting: 2, reason: "Network is unreachable." };
  const BACK_UP = ["backUpNow", "change"];

  it("are the same in the indicator and the panel while backing up, failing or waiting", () => {
    expect(words({ ...trying, state: "pushing" })).toEqual({
      indicator: {
        icon: "spin",
        label: "Backing up…",
        warn: false,
        title: "Saved on this machine. Backing up to GitHub.",
      },
      panel: {
        tone: "",
        icon: "spin",
        heading: "Backing up…",
        text: "Sending your changes to GitHub.",
        note: null,
        actions: BACK_UP,
        busy: true,
      },
    });
    expect(words({ ...trying, state: "failing" })).toEqual({
      indicator: {
        icon: "alert",
        label: "Backup failing",
        warn: true,
        title: "Saved on this machine. Backup failing: Network is unreachable. Tir keeps trying.",
      },
      panel: {
        tone: "warn",
        icon: "alert",
        heading: "Backup failing",
        text: "The last backup did not finish: Network is unreachable. Tir keeps trying on its own.",
        note: null,
        actions: BACK_UP,
        busy: false,
      },
    });
    expect(words({ ...trying, state: "behind" }).panel.note).toEqual([
      "Last try: Network is unreachable.",
    ]);
    expect(words({ ...trying, state: "diverged" }).panel.note).toEqual([
      "Last try: Network is unreachable.",
    ]);
  });

  it("say offline with nothing waiting that Tir keeps trying", () => {
    expect(words({ ...backedUp, state: "offline" })).toEqual({
      indicator: {
        icon: "cloudoff",
        label: "Offline",
        warn: false,
        title: "Saved on this machine. Tir can’t reach GitHub and will try again.",
      },
      panel: {
        tone: "",
        icon: "cloudoff",
        heading: "Offline",
        text: "Tir can’t reach GitHub. It keeps retrying on its own.",
        note: null,
        actions: BACK_UP,
        busy: false,
      },
    });
  });

  it("say no last backup when GitHub's time is unknown", () => {
    expect(indicator({ ...backedUp, backedUp: null }, "saved", null, NOW).title).toBe(
      "Saved on this machine. Changes not yet backed up.",
    );
  });

  it("do not say work is saved here only when a problem stops backup before connecting", () => {
    expect(
      indicator({ ...NOT_CONNECTED, problem: "Tir could not find git." }, "saved", null, NOW).title,
    ).toBe("Saved on this machine. Not backed up: Tir could not find git.");
  });
});
