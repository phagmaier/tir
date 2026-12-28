# Tasks: undo in text fields and small repairs

From the M38 review at `0a1eba2` on 27 December 2026. The writer chose both items.

## Status

- Next: M39-review
- Last done: T283
- Last review: M38 through `ddf4df5`; fixes in `0715d0d` and `4707c1c`

## Working through the list

- Use `implement` for **Next**, one task per session unless the writer names a wider scope. Read the linked requirements and the relevant code first. The [brief](brief.md) describes shipped behaviour; only the selected task's part of [Planned changes](brief.md#planned-changes) supersedes it.
- Work top to bottom. If a criterion can't be verified, leave the task open with a `Blocked:` reason and the condition for resuming, and set **Next** to the first actionable item.
- File lists are starting points. Each task includes its tests, callers, accessible names, focus and empty or error states. Run the [checks](../AGENTS.md#checks) that cover the change.
- **Before UI edits**, follow [Changing the UI](development.md#changing-the-ui) and use only the [isolated trial](development.md#isolated-native-trial). Press real keys in WebKitGTK: happy-dom has no native undo.
- On completion update the [README](../README.md), the brief's current behaviour, [architecture](architecture.md), [findings](findings.md), [regression cases](regression-cases.md) and [known limits](brief.md#known-limits-and-verification-gaps) where affected. Remove the finished item and its part of Planned changes, advance **Status**, and commit code, tests and docs together under the task's ID. Run `mise run doc-links`.

## M39 — Undo in text fields and small repairs

- [ ] M39-review — Check undo across fields, then retire the plan
  - Range: `0a1eba2` through T283. Use `review-changes` with a fresh reviewer. Look hardest for any order of typing, undo, switching, holds and arriving work that changes the script, another field or another draft.
  - When everything has shipped, remove [Planned changes](brief.md#planned-changes) and this file, and leave no dangling links.
