# Tasks: Tir maintenance

Spec: [Agreed maintenance changes](brief.md#agreed-maintenance-changes). Existing product decisions and project invariants still apply.

## Status

- Next: M4-review, scheduled by the writer.
- Last done: T023 selects the whole scene when its only heading is empty (`6d305703fd`)
- Last review: `38ffd88aec`
- Settled, don't reopen: T024 is dropped. Tir still never removes backup download entries it did not record, so the downloads in [Known limits](brief.md#known-limits-and-verification-gaps) stay. The invisible Select All in a scene of one empty heading also stays as listed there.

## M4 — Maintenance follow-ups

- [ ] M4-review — Review the review fixes and T023
  - Range: Last review..HEAD
  - Check the backup download cleanup fixes in `backup_open.rs` and `backup.rs` against the brief's Known limits, and T023's whole-scene selection across `scene-focus.ts` and `clipboard.ts` against the Scene sidebar section.
