# Tasks: Tir maintenance

Spec: [Agreed maintenance changes](brief.md#agreed-maintenance-changes). Existing product decisions and project invariants still apply.

## Status

- Next: M2-review
- Last done: T011 (`8826894bff`)
- Last review: `c7195a9f2a`
- Notes for the next session: M2-review should revisit the [editor-checking F6 workaround](architecture.md#desktop-ui-checks). Use [isolated native trials](architecture.md#isolated-native-trial) for editor checks.

## M2 — Writing behaviour

- [ ] M2-review — Review writing behaviour
  - Range: Last review..HEAD
  - Check agreement between the editor and exports, caret-driven updates and selection boundaries.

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

- [ ] T012 — Decide how to export cues named like transitions
  - Evidence: [Fountain cues](findings.md#character-cues-and-other-readers). `cut to:` as a Character cue now writes `CUT TO:` over dialogue; Tir and screenplain read a cue, but fountain-js reads action.
  - Done when: Decide whether to force transition-like cues for interoperability or retain the literal Fountain rule. Verify the decision in Tir, fountain-js and screenplain; a standalone Transition `CUT TO:` must still export plainly.

- [ ] T013 — Decide how plain-text clipboard round trips handle fragments
  - Evidence: [Clipboard fragments](findings.md#clipboard-fragments-and-other-apps). Copied `CUT TO:` becomes a whole Transition on paste when another app has discarded Tir's clipboard format.
  - Done when: Settle whether plain Fountain fragments should carry disambiguating syntax visible to other apps or be inferred as script on return. Verify a partial Transition copied through another app, an intentional external Fountain Transition, and a direct paste within Tir.
