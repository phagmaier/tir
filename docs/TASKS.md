# Tasks: Tir after V1

## Status

- Next: T246
- Last done: T245
- Last review: `249563d`

## Working through the list

- Use `implement` for **Next**, one task per session. Read its milestone and linked sections. The [brief](brief.md) governs current behaviour; only the task's part of [planned changes](brief.md#planned-changes) supersedes it.
- When a task ships, update current behaviour in the brief, [design](design.md) and [architecture](architecture.md), the [README](../README.md), [regression cases](regression-cases.md) and superseded [limits](brief.md#known-limits-and-verification-gaps). Remove the task, advance **Next** and set **Last done** to the task ID only. Keep only actionable handoff notes.
- Interface tasks follow [Changing the UI](development.md#changing-the-ui) and the [desktop UI checks](development.md#desktop-ui-checks). Never use the writer's library, settings or remote: verify in the [trial kit](development.md#before-and-after-a-change) or an [isolated trial](development.md#isolated-native-trial) with a [local backup remote](development.md#backup-trial).
- After M30-review, fold [Move or rename the library](brief.md#move-or-rename-the-library) into the brief's current behaviour and delete both it and this file, as [AGENTS.md](../AGENTS.md) says.

## M30 — Move or rename the library

Spec: [Move or rename the library](brief.md#move-or-rename-the-library), [storage](brief.md#storage), [settings](architecture.md#settings), [file access](architecture.md#file-access), [opening a backup](architecture.md#opening-a-backup), [library on disk](findings.md#library-on-disk).

Order matters for safety: launch already finishes or undoes an interrupted move (T245), so a crash mid-move can never open an empty library in place of the writer's.

- [ ] T246 — Rename the library from the backup panel
  - Spec: Controls, Dialog (Name; Location shown without **Choose…**), Refusals, Moving, Failures · Depends on: nothing
  - Files: `src/ui/{handover,main,backup-panel,backup-wiring,writing-window,messages}.ts`, a new dialog module, `src/core/file-names.ts`, `src-tauri/src/{lib,files}.rs`, `src-tauri/src/backup/{mod,worker}.rs`, `src-tauri/src/library_move.rs`
  - Put **Move or rename…** after **Show in folder** in `BackupPanel.libraryActions`, whose row already wraps and right-aligns a second button.
  - The page reuses the [backup handover](architecture.md#opening-a-backup): idle, inert window, keep the place, settle saves, wait for settings writes. Rust serializes with connecting and opening backups, prechecks, stops the worker as `Shutdown::Switching` does and waits for it, then under the library lock writes the note, renames with the no-replace helper project folders use, including its [fallback](findings.md#library-on-disk), syncs both parents, checks identity and Git's branch and commit, rewrites settings with `settings::move_library`, removes the note and requests a restart. Page settings writes are refused from the moment backup stops.
  - From T245: [architecture](architecture.md#settings) defines the note; write it with `Folder::of` on the held folder, and only T245's tests write one so far. Launch runs only once no note is left, so create it as a new file. `settings::move_library` also fails when the sync after publishing does, leaving `library` naming the new path; launch puts such a setting back when it finds the folder at the old path, so keep the note until the settings are known to name where the folder is. `configured_library` reads an unreadable `settings.json` as no setting (pre-existing), so launch would then open the default library: after a move the setting is the only pointer to the library. With the dialog, tell the writer in the README what the launch refusal **Tir could not finish moving the library** asks of them.
  - Done when (unit tests): each name rule refuses with its reason; a result equal to the current path disables the confirm; Enter confirms and Escape and Cancel change nothing. Rust: a taken name, including another spelling on the simulated folding volume and a capitals-only rename there, an unfinished incoming journal, an opening backup and closing are each refused before backup stops; a name taken between confirming and moving is refused at the rename with the library in place. A backup admitted before the move finishes before the rename and none starts after. A failure after the rename moves the folder back, leaves the settings unchanged and removes the note; a failed move back keeps the note and names where the library is. A draft that can't be saved stops the move before backup does and gives back the window.
  - Done when (trial with a local remote): with two projects, one with a renamed draft, several recorded versions and a pushed backup, rename `Screenplays` to `Scripts`. Tir restarts at the same draft, caret and view, the old path is gone, and Git in the new folder shows the same `HEAD`, refs and `remote.origin.url`. Earlier versions lists the same entries and restores one; an edit backs up to the same remote; the second clone brings it in, and its own edit comes back. With a push held open by a sleeping `pre-receive` hook in the local remote, the dialog says it is waiting for the backup and the rename follows the push. Cancelling leaves the library and `settings.json` byte for byte. Keyboard, pointer, F6, Escape and both themes are checked. Add the flow to the kit or a regression case, and update the README, architecture's [settings](architecture.md#settings) and [file access](architecture.md#file-access) (Tir now moves its own library), the design doc's dialogs, and the known limits with downloads left beside the old location.

- [ ] T247 — Move the library to another folder
  - Spec: Dialog (**Choose…**, confirm label), Refusals · Depends on: T246
  - Files: `src-tauri/src/dialogs/mod.rs`, `src-tauri/src/library_move.rs`, `src/ui/` dialog module and tests
  - Rust keeps the picked location for the session, as `ImportFolder` keeps import's; the page shows it and still sends only the name.
  - Done when (unit tests): each location refusal (another file system, inside the library, inside the settings folder, settings folder inside the library, a library path that is a symbolic link, a non-UTF-8 path) keeps the dialog with its reason and changes nothing; cancelling the picker keeps the previous location; the confirm reads **Rename and restart** only when the location is unchanged.
  - Done when (trial with a local remote): move `Screenplays` into a new folder under the trial with a new name and repeat T246's checks of versions, restore, backup, incoming work and the reopened place. A folder under `/dev/shm` (tmpfs; the trial's `/tmp` is Btrfs on the desktop) is refused with the drive reason before backup stops. Update the README and add the reusable case to [regression cases](regression-cases.md).

- [ ] M30-review — Review moving the library
  - Range: `f262a75`..HEAD, plus T242 (`d21bfcb`), whose location rules the move builds on.
  - Check the whole flow against the brief: no path where a crash, refusal or failure loses work, leaves the setting naming a missing folder, or lets a Git process or page write reach the old path after the rename; places and `project` survive; backup open, closing and the move can't interleave. Run `mise run check`, then set **Last review** to the reviewed commit.
