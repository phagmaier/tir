# Tasks: Tir after V1

## Status

- Next: M30-review
- Last done: T247
- Last review: `249563d`

## Working through the list

- Use `implement` for **Next**, one task per session. Read its milestone and linked sections. The [brief](brief.md) governs current behaviour; only the task's part of [planned changes](brief.md#planned-changes) supersedes it.
- When a task ships, update current behaviour in the brief, [design](design.md) and [architecture](architecture.md), the [README](../README.md), [regression cases](regression-cases.md) and superseded [limits](brief.md#known-limits-and-verification-gaps). Remove the task, advance **Next** and set **Last done** to the task ID only. Keep only actionable handoff notes.
- Interface tasks follow [Changing the UI](development.md#changing-the-ui) and the [desktop UI checks](development.md#desktop-ui-checks). Never use the writer's library, settings or remote: verify in the [trial kit](development.md#before-and-after-a-change) or an [isolated trial](development.md#isolated-native-trial) with a [local backup remote](development.md#backup-trial).
- After M30-review, fold [Move or rename the library](brief.md#move-or-rename-the-library) into the brief's current behaviour and delete both it and this file, as [AGENTS.md](../AGENTS.md) says.

## M30 — Move or rename the library

Spec: [Move or rename the library](brief.md#move-or-rename-the-library), [storage](brief.md#storage), [settings](architecture.md#settings), [file access](architecture.md#file-access), [opening a backup](architecture.md#opening-a-backup), [library on disk](findings.md#library-on-disk).

Order matters for safety: launch already finishes or undoes an interrupted move (T245), so a crash mid-move can never open an empty library in place of the writer's.

- [ ] M30-review — Review moving the library
  - Range: `f262a75`..HEAD, plus T242 (`d21bfcb`), whose location rules the move builds on.
  - Check the whole flow against the brief: no path where a crash, refusal or failure loses work, leaves the setting naming a missing folder, or lets a Git process or page write reach the old path after the rename; places and `project` survive; backup open, closing and the move can't interleave. Run `mise run check`, then set **Last review** to the reviewed commit.
