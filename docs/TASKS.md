# Tasks: Tir maintenance

Spec: [Agreed maintenance changes](brief.md#agreed-maintenance-changes). Existing product decisions and project invariants still apply.

## Status

- Next: The writer picks from Unscheduled. T014–T016 need no product decision; T012 and T013 need the writer's.
- Last done: T017 (`8aea1ed481`)
- Last review: `70fe03f222`
- Notes for the next session: M3 is closed and the full Rust suite passes (191 passed, 1 ignored), so any Rust failure is new. Still without automated coverage: the backup panel's **Review backup…** flow in TypeScript, and the clone lock held from handover until close. Use the [isolated native backup trial](architecture.md#isolated-native-trial) for T016.

## Unscheduled — Backup

- [ ] T016 — Remove a backup download abandoned by quitting
  - Review finding: Tir can exit while **Preparing the backup for review…** runs or its confirmation is open without dropping the staged checkout. A hidden `.tir-open-backup-<pid>-<n>` copy of the private backup stays beside the destination (`~` for the default library), and Git children may keep writing to it.
  - Done when: Quitting during the download or the confirmation leaves no temporary folder, or the next open removes folders left by an exited Tir, without removing anything Tir did not create. Verify in an isolated native trial with a slow local bare remote.

## Unscheduled — Fountain interoperability

- [ ] T012 — Decide which ambiguous Fountain elements to force
  - Evidence: [Fountain cues](findings.md#character-cues-and-other-readers). Readers disagree on transition-like cues, multiline Action whose first line has no cased letters, and a title-field-shaped cue at the start of a script with no title page.
  - Done when: Settle the export-marker policy and verify the three examples in Tir, fountain-js and screenplain. A standalone Transition `CUT TO:` must still export plainly, and Tir's import rule for unmarked text without capitals must not change.

- [ ] T013 — Decide how plain-text clipboard round trips handle fragments
  - Evidence: [Clipboard fragments](findings.md#clipboard-fragments-and-other-apps). Copied `CUT TO:` becomes a whole Transition on paste when another app has discarded Tir's clipboard format.
  - Done when: Settle whether plain Fountain fragments should carry disambiguating syntax visible to other apps or be inferred as script on return. Verify a partial Transition copied through another app, an intentional external Fountain Transition, and a direct paste within Tir.

## Unscheduled — Scene focus

- [ ] T014 — Keep scene clipboard operations consistent with the selection
  - Evidence: In a focused heading-only scene, manually selecting the whole heading text and cutting it removes the heading and its forced page break. In a focused scene ending in a blank Action, Select All, Copy and Paste duplicates the blank and its break.
  - Done when: Cutting or deleting a manual text selection preserves the heading and break; Select All still copies a complete heading-only scene. Pasting a copied complete scene back over Select All does not duplicate its trailing blank or break. Adjacent scenes stay unchanged.

- [ ] T015 — Reveal the caret after a focused scene reflows
  - Review finding: The editor can reveal the selection before updating paragraph positions in a focused scene. Try a forced break before a 25-line Action, followed by a one-line Action and a 27-line General element. Select forward from the first Action into General and remove the forced break with Ctrl+Enter.
  - Done when: In a short isolated WebKitGTK window, the caret remains visible after that reflow, and the status bar and visible page agree with its new position.
