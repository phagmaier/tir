# Tasks: Tir maintenance

Spec: [Agreed maintenance changes](brief.md#agreed-maintenance-changes). Existing product decisions and project invariants still apply.

## Status

- Next: T009
- Last done: T007 (`c629f3c533`)
- Last review: `c7195a9f2a`
- Notes for the next session: Use [isolated native trials](architecture.md#isolated-native-trial). As each task ships, fold its agreed behaviour into the corresponding standing section of the [product brief](brief.md) and remove the completed planned section. Use `to-do.md` only as the original report. M2-review should revisit the [editor-checking F6 workaround](architecture.md#desktop-ui-checks).

## M2 — Writing behaviour

- [ ] T009 — Investigate frequent `@` markers in Fountain export
  - Spec: [Projects](brief.md#projects) (Fountain exchange); investigation only, no change to the export policy agreed.
  - Files: `src/core/fountain/write.ts`, `src/core/fountain/read.ts`, `src/core/fountain/syntax.ts` and their tests
  - Problem: The writer noticed frequent leading `@` on Character cues in an exported draft. They know it is valid Fountain syntax but are concerned that Tir may be misreading Fountain or forcing cues unnecessarily. Frequency alone is not evidence of a bug.
  - Investigate: Trace when Tir forces a cue on export. Use original fixtures to compare plain uppercase cues with dialogue, mixed-case cues, and cues without dialogue against the Fountain syntax and, where available, an independent reader. Check both exported text and the parsed element types, cue case and dialogue; Tir reading its own output is not sufficient to establish compatibility. If needed, request a minimal anonymized example, not the draft.
  - Done when: Record which cases need `@`, whether Tir misclassifies any cases on import or export, and what evidence is still missing. If there is a confirmed defect, queue a targeted fix with the smallest reproducing fixture. Do not strip `@`, alter cue case, or change parser/writer behaviour as part of this investigation.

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
