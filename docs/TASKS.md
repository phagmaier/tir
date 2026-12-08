# Tasks: Tir maintenance

Spec: [Agreed maintenance changes](brief.md#agreed-maintenance-changes). Existing product decisions and project invariants still apply.

## Status

- Next: T008
- Last done: M2-review (`deef5ea5fd`)
- Last review: `deef5ea5fd`
- Notes for the next session: Use the [isolated native backup trial](architecture.md#isolated-native-trial) for T008. Do not use the writer's library or GitHub backup.

## M3 — Backup setup on another machine

- [ ] T008 — Open a populated GitHub backup without a terminal
  - Spec: [Open an existing backup on this machine](brief.md#open-an-existing-backup-on-this-machine)
  - Files: `src/ui/backup.ts`, `src/ui/backup-panel.ts`, `src-tauri/src/backup.rs`, `src-tauri/src/git.rs`, `src-tauri/src/github.rs`, `src-tauri/src/dialogs.rs`, `src-tauri/src/lib.rs`; [native backup trials](architecture.md#isolated-native-trial)
  - Problem: Connect currently reports that the repository holds work and tells the writer to clone it with Tir closed.
  - Change: Offer a confirmed clone of a verified private, readable Tir backup. Reuse the unused current library when safe; otherwise choose a separate empty destination with the native picker. Preserve the locking, save-on-close and file access boundaries when handing over to the clone. Keep ordinary backup connection to a new empty remote.
  - Done when:
    - With a populated private test remote and fresh library, confirmation names both locations, the backup opens in Tir without a terminal, and subsequent backup uses the same remote.
    - With local work, unrelated files or meaningful Git state, the current location is not changed, the destination must be separate and safe, and the original work remains available after reopening the clone.
    - Cancelling, choosing an unsafe destination, failed transport, a non-private repository or an unreadable remote tree leaves the current library active and intact, with no new upload. Check privacy and transport failures with isolated fixtures and the success flow in native Tir against a local bare remote.
    - Connecting an empty private remote still backs up the current library.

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
