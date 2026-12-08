# Tasks: Tir maintenance

Spec: [Agreed maintenance changes](brief.md#agreed-maintenance-changes). Existing product decisions and project invariants still apply.

## Status

- Next: None scheduled. T024 waits for the writer's decision; don't start it.
- Last done: T023 selects the whole scene when its only heading is empty (`6d305703fd`)
- Last review: `38ffd88aec`

## Unscheduled — Backup

- [ ] T024 — Remove downloads Git was writing to when it stopped
  - Spec: [Open an existing backup on this machine](brief.md#open-an-existing-backup-on-this-machine), [Known limits](brief.md#known-limits-and-verification-gaps) · Files: `src-tauri/src/backup_open.rs`, `src-tauri/src/backup.rs`.
  - Review finding: Cleanup requires the checkout to match the checkpoint taken after the last completed Git phase. If Tir exits during a fetch that has started receiving data, or a Git step fails after writing, the download no longer matches, even when Git removed its temporary pack, because the folder's times changed. Every later open keeps it, and it can be as large as the backup. `backup::tests::the_next_open_removes_what_an_open_left_when_tir_quit` holds its `uploadpack` wrapper before `git-upload-pack` sends any data, so it does not reach this case.
  - Writer's decision first: Tir would have to remove entries it never recorded, recognising them only as output the unfinished Git phase can produce (object, pack and ref names under `.git`, or tracked paths during checkout). If the writer declines, the documented limit stands and this task is dropped.
  - Done when: Using an isolated local bare repository and an `uploadpack` wrapper that passes on only part of `git-upload-pack`'s output and then waits on a barrier file, a test confirms Git has written under `.git/objects` since the last checkpoint, quits Tir, and checks that once Git has stopped the next open removes the download. A fetch that fails in-process after writing is removed by the same open's cleanup. In both cases a foreign file anywhere in the checkout, or an edit to a recorded file, still keeps the download. Known limits in the brief no longer list these downloads.
