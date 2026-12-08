# Tasks: Tir maintenance

Spec: [Agreed maintenance changes](brief.md#agreed-maintenance-changes). Existing product decisions and project invariants still apply.

## Status

- Next: The writer picks from Unscheduled.
- Last done: T021 proves the published clone stays locked through close (`db1798c320`)
- Last review: `c7aa571bce`

## Unscheduled — Backup

- [ ] T020 — Cover the TypeScript Review backup… flow
  - Spec: [Open an existing backup on this machine](brief.md#open-an-existing-backup-on-this-machine) · Files: `src/ui/backup-panel.ts`, `src/ui/main.ts`.
  - Done when: Automated tests drive the populated-repository result through **Review backup…**; nothing opens automatically, and submitting shows progress and prevents a second submission. Cancellation restores the focused review button, an error shows the reason and permits a retry, and an address edit requires a fresh check. A failed save prevents the native open call; cancellation or failure restores editing. Keep the native confirmation and restart in isolated WebKitGTK checks.

## Unscheduled — Scene focus

- [ ] T023 — Select the whole scene when its only heading is empty
  - Spec: [Scene sidebar](brief.md#scene-sidebar) · Files: `src/ui/scene-focus.ts`, `src/ui/clipboard.ts`.
  - Review finding: Select All produces equal text endpoints in a scene made of a single empty heading, so Copy and Cut treat it as a caret rather than a whole scene.
  - Done when: In isolated WebKitGTK, Select All copies an empty heading with its forced page break; pasting over Select All restores exactly one such heading and leaves neighboring scenes unchanged. Cut removes the selected scene and Undo restores it. An ordinary caret in an empty heading does not act on the whole scene; cover that distinction in an automated regression test.
