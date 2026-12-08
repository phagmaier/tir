# Tasks: Tir maintenance

Spec: [Agreed maintenance changes](brief.md#agreed-maintenance-changes). Existing product decisions and project invariants still apply.

## Status

- Next: T023, the only task left; the writer schedules it.
- Last done: T020 covers the TypeScript Review backup… flow (`878053db15`)
- Last review: `c7aa571bce`

## Unscheduled — Scene focus

- [ ] T023 — Select the whole scene when its only heading is empty
  - Spec: [Scene sidebar](brief.md#scene-sidebar) · Files: `src/ui/scene-focus.ts`, `src/ui/clipboard.ts`.
  - Review finding: Select All produces equal text endpoints in a scene made of a single empty heading, so Copy and Cut treat it as a caret rather than a whole scene.
  - Done when: In isolated WebKitGTK, Select All copies an empty heading with its forced page break; pasting over Select All restores exactly one such heading and leaves neighboring scenes unchanged. Cut removes the selected scene and Undo restores it. An ordinary caret in an empty heading does not act on the whole scene; cover that distinction in an automated regression test.
