# Tasks: Tir maintenance

Spec: [Agreed maintenance changes](brief.md#agreed-maintenance-changes). Existing product decisions and project invariants still apply.

## Status

- Next: M3-review
- Last done: T008 (`4231e53bf0`)
- Last review: `deef5ea5fd`
- Notes for the next session: Use the [isolated native backup trial](architecture.md#isolated-native-trial). The existing Rust `refuses_a_plan_that_writes_what_is_not_tirs` test still fails at `Salt Line/project.json`; T008 reproduced it on the unchanged base.

## M3 — Backup setup on another machine

- [ ] M3-review — Review backup setup
  - Range: Last review..HEAD
  - Check the library handover, data preservation on failure and the existing connect/backup flow.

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
