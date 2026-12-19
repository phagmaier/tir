# Tasks: Tir after V1

## Status

- Next: T247
- Last done: T246
- Last review: `249563d`

## Working through the list

- Use `implement` for **Next**, one task per session. Read its milestone and linked sections. The [brief](brief.md) governs current behaviour; only the task's part of [planned changes](brief.md#planned-changes) supersedes it.
- When a task ships, update current behaviour in the brief, [design](design.md) and [architecture](architecture.md), the [README](../README.md), [regression cases](regression-cases.md) and superseded [limits](brief.md#known-limits-and-verification-gaps). Remove the task, advance **Next** and set **Last done** to the task ID only. Keep only actionable handoff notes.
- Interface tasks follow [Changing the UI](development.md#changing-the-ui) and the [desktop UI checks](development.md#desktop-ui-checks). Never use the writer's library, settings or remote: verify in the [trial kit](development.md#before-and-after-a-change) or an [isolated trial](development.md#isolated-native-trial) with a [local backup remote](development.md#backup-trial).
- After M30-review, fold [Move or rename the library](brief.md#move-or-rename-the-library) into the brief's current behaviour and delete both it and this file, as [AGENTS.md](../AGENTS.md) says.

## M30 — Move or rename the library

Spec: [Move or rename the library](brief.md#move-or-rename-the-library), [storage](brief.md#storage), [settings](architecture.md#settings), [file access](architecture.md#file-access), [opening a backup](architecture.md#opening-a-backup), [library on disk](findings.md#library-on-disk).

Order matters for safety: launch already finishes or undoes an interrupted move (T245), so a crash mid-move can never open an empty library in place of the writer's.

- [ ] T247 — Move the library to another folder
  - Spec: Dialog (**Choose…**, confirm label), Refusals · Depends on: T246
  - Files: `src-tauri/src/dialogs/mod.rs`, `src-tauri/src/library_move.rs`, `src/ui/` dialog module and tests
  - Rust keeps the picked location for the session, as `ImportFolder` keeps import's; the page shows it and still sends only the name.
  - From T246: `Mover::plan` in `library_move.rs` takes the target as `parent.join(name)`; give it the kept location instead and add the location refusals there, so `carry_out` repeats them after backup stops. It already refuses a symbolic-link library, settings inside the library and non-UTF-8 paths; add another file system (compare `st_dev` of the library and the location), a location inside the library and one inside the settings folder. The settings folder holding the library is allowed: trials put `Screenplays` there. `LibraryMoveDialog.show` splits the shown path itself; with a picked location the page needs the location and new path from Rust instead. The confirm label lives in `library-move-dialog.ts`. Drive the trial as `regression-cases.md`'s **Move or rename** case does: Tir's restart ends `mise run dev`.
  - Done when (unit tests): each location refusal (another file system, inside the library, inside the settings folder, settings folder inside the library, a library path that is a symbolic link, a non-UTF-8 path) keeps the dialog with its reason and changes nothing; cancelling the picker keeps the previous location; the confirm reads **Rename and restart** only when the location is unchanged.
  - Done when (trial with a local remote): move `Screenplays` into a new folder under the trial with a new name and repeat the [Move or rename](regression-cases.md#saving-backup-and-recovery) case's checks of versions, restore, backup, incoming work and the reopened place. A folder under `/dev/shm` (tmpfs; the trial's `/tmp` is Btrfs on the desktop) is refused with the drive reason before backup stops. Update the README and add the reusable case to [regression cases](regression-cases.md).

- [ ] M30-review — Review moving the library
  - Range: `f262a75`..HEAD, plus T242 (`d21bfcb`), whose location rules the move builds on.
  - Check the whole flow against the brief: no path where a crash, refusal or failure loses work, leaves the setting naming a missing folder, or lets a Git process or page write reach the old path after the rename; places and `project` survive; backup open, closing and the move can't interleave. Run `mise run check`, then set **Last review** to the reviewed commit.
