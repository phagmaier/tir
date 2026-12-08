# Tasks: Tir maintenance

Spec: [Agreed maintenance changes](brief.md#agreed-maintenance-changes). Existing product decisions and project invariants still apply.

## Status

- Next: The writer picks from Unscheduled.
- Last done: T019 preserves unverified files when cleaning up abandoned backup downloads (`bb9e41a05e`)
- Last review: `c7aa571bce`

## Unscheduled — Backup

- [ ] T020 — Cover the TypeScript Review backup… flow
  - Spec: [Open an existing backup on this machine](brief.md#open-an-existing-backup-on-this-machine) · Files: `src/ui/backup-panel.ts`, `src/ui/main.ts`.
  - Done when: Automated tests drive the populated-repository result through **Review backup…**; nothing opens automatically, and submitting shows progress and prevents a second submission. Cancellation restores the focused review button, an error shows the reason and permits a retry, and an address edit requires a fresh check. A failed save prevents the native open call; cancellation or failure restores editing. Keep the native confirmation and restart in isolated WebKitGTK checks.

- [ ] T021 — Prove the published clone stays locked through close
  - Spec: [Backup architecture](architecture.md#backup) · Files: `src-tauri/src/backup.rs`, `src-tauri/src/instance.rs`.
  - Done when: After opening a backup from an isolated local bare repository, a second Tir claim with a different settings directory receives `LibraryOpen` for the published clone, both after handover and while close waits for the backup worker. The claim succeeds after shutdown releases the lock. Use a test barrier, not sleeps, to hold close in progress.

- [ ] T022 — Cover quitting during the backup fetch
  - Spec: [Backup architecture](architecture.md#backup) · Files: `src-tauri/src/backup.rs`, `src-tauri/src/git.rs`.
  - Review finding: The interrupted-download test stops at the first `uploadpack`, during repository discovery. It does not reach the fetch that writes into the checkout.
  - Done when: A test using an isolated local bare repository lets discovery finish and quits Tir while the fetch is blocked. The staging folder survives the next cleanup while the fetch helper holds the lock, then a later cleanup removes it after the helper exits. Keep coverage for an interruption at confirmation.

## Unscheduled — Scene focus

- [ ] T023 — Select the whole scene when its only heading is empty
  - Spec: [Scene sidebar](brief.md#scene-sidebar) · Files: `src/ui/scene-focus.ts`, `src/ui/clipboard.ts`.
  - Review finding: Select All produces equal text endpoints in a scene made of a single empty heading, so Copy and Cut treat it as a caret rather than a whole scene.
  - Done when: In isolated WebKitGTK, Select All copies an empty heading with its forced page break; pasting over Select All restores exactly one such heading and leaves neighboring scenes unchanged. Cut removes the selected scene and Undo restores it. An ordinary caret in an empty heading does not act on the whole scene; cover that distinction in an automated regression test.
