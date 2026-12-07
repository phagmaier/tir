# Tasks: Tir maintenance

Spec: [Agreed maintenance changes](brief.md#agreed-maintenance-changes). Existing product decisions and project invariants still apply.

## Status

- Next: T001
- Last done: none in this queue
- Last review: none; maintenance baseline `40c34b7`
- Notes for the next session: Use [isolated native trials](architecture.md#isolated-native-trial), never the writer's library or remote. As each task ships, fold its agreed behaviour into the corresponding standing section of the [product brief](brief.md) and remove the completed planned section. Use `to-do.md` only as the original report, not as a second task queue.

## M1 — Writing controls and navigation

- [ ] T001 — Select and copy text across pages
  - Spec: [Selecting across pages](brief.md#selecting-across-pages)
  - Files: `src/ui/editor.ts`, `src/ui/projection.ts`, `src/ui/clipboard.ts`, `src/ui/app.css`; [native editor checks](architecture.md#desktop-ui-checks)
  - Problem: On the writer's laptop, holding the trackpad down and scrolling toward the bottom while selecting stops scrolling before they can span multiple pages. The stop condition and behaviour on the desktop are unconfirmed.
  - Change: Reproduce the held-button gesture in isolated WebKitGTK on a multi-page fixture before choosing a fix. Fix scrolling and selection together; retain the document scroller and the existing clipboard formats.
  - Done when: A held selection can extend past at least two page breaks down and up; releasing or cancelling stops the drag; Copy contains exactly the selected text across those breaks. Report the input device and gesture verified rather than claiming laptop proof from Chromium or a keyboard-only check.

- [ ] T002 — Separate the horizontal scrollbar from the status bar
  - Spec: [Status bar and horizontal scrollbar](brief.md#status-bar-and-horizontal-scrollbar)
  - Files: `src/ui/app.css`, `src/ui/status-bar.ts`, `src/ui/page-position.ts`
  - Problem: On horizontal overflow, the bottom scrollbar competes with the saved/backed-up and formatting findings controls.
  - Change: Give the scrollbar and controls distinct pointer targets while keeping document scrolling.
  - Done when: In a narrow or zoomed WebKitGTK window with horizontal overflow, the scrollbar can be dragged and both controls can be clicked independently. At a fitting width, no empty scrollbar strip remains. Zoom still leaves page breaks unchanged.

- [ ] T003 — Reveal the top bar with the pointer in focus mode
  - Spec: [Pointer access in focus mode](brief.md#pointer-access-in-focus-mode)
  - Files: `src/ui/desk.ts`, `src/ui/app.css`, `src/ui/desk.test.ts`
  - Change: Add pointer access to the existing focus mode controls without making a second way to leave focus mode.
  - Done when: Approaching the top edge reveals just the top bar without a layout jump or focus theft; entering the bar keeps it usable; moving away hides it again when appropriate; clicking the Focus mode button leaves the mode. Verify the pointer flow and the existing F6/Escape routes in an isolated native window.

- [ ] T004 — Add Undo and Redo buttons to the writing top bar
  - Spec: [Undo and Redo buttons](brief.md#undo-and-redo-buttons)
  - Files: `src/ui/top-bar.ts`, `src/ui/undo.ts`, `src/ui/editor.ts`, `src/ui/shortcuts.ts`, `src/ui/top-bar.test.ts`, `src/ui/commands.test.ts`
  - Change: Use the same draft history for toolbar buttons and keys. Reuse the bar's existing narrow-window overflow patterns.
  - Done when: Buttons report the right availability on open, edit, undo, redo and draft switch. On a native trial, click them after a script edit, verify the restored text and selection, then type or use the existing keys without reselecting the editor. Check access at narrow width and no action on title-page history.

- [ ] M1-review — Review writing controls and navigation
  - Range: `40c34b7`..HEAD
  - Check the shared window state, pointer handling and focus order for regressions across tasks.

## M2 — Writing behaviour

- [ ] T005 — Defer empty-scene findings while writing that scene
  - Spec: [Findings while writing a scene](brief.md#findings-while-writing-a-scene)
  - Files: `src/core/formatting-check.ts`, `src/core/formatting-check.test.ts`, `src/core/script-map.ts`, `src/ui/formatting-check.ts`, `tools/editor-checking.ts`
  - Problem: The mark and count can report an empty scene as soon as its heading is typed.
  - Change: Track the scene being written separately from whether the element under the caret is blank. Apply one filtered set to the marks, count and F8 navigation.
  - Done when: With a valid heading and no body, there is no empty-scene finding while the caret is on the heading or in blank Action below it; moving to another scene immediately restores mark, count and F8 eligibility without an edit. Moving back hides it again, adding content clears it, and an unrelated finding still appears during writing.

- [ ] T006 — Leave same-speaker continuation cues to the writer
  - Spec: [Same-speaker continuations](brief.md#same-speaker-continuations)
  - Files: `src/core/paginate.ts`, `src/core/pdf.ts`, `src/core/fdx/format.ts`, `src/ui/projection.ts`; pagination, PDF, FDX and projection tests
  - Problem: Starting another speech after Action can add an unwanted generated `(CONT’D)` and consume space on the page.
  - Change: Remove automatic same-speaker suffixes between distinct speeches across the editor and export paths. Preserve authored suffixes and genuine page-break continuations; keep FDX import of older exports readable.
  - Done when: A return after one or several Action elements has no generated suffix in the editor or PDF; an authored suffix survives editing and export; one speech split across a page still prints the continuation pair. FDX declares matching settings and a file with the former setting still imports under Tir's existing warning policy.

- [ ] T007 — Edit one scene in isolation
  - Spec: [Single-scene focus](brief.md#single-scene-focus)
  - Files: `src/ui/desk.ts`, `src/ui/sidebar.ts`, `src/ui/editor.ts`, `src/ui/projection.ts`, `src/ui/find.ts`, `src/ui/page-position.ts`, `src/core/script-map.ts`
  - Change: Add a discoverable scene-focus control independent of regular focus mode. Filter the visible editor rather than creating another draft or paginating a shortened copy. Keep selection, navigation and modifications coherent with the visible scene.
  - Done when:
    - Enter with the caret in a middle scene that spans pages. Other scenes are hidden, the remaining lines and page numbers match the full draft, and regular focus mode can be toggled independently.
    - Creating a Scene Heading focuses that new scene. Leaving scene focus keeps the current caret and shows the full script; switching drafts clears the mode. Entry is unavailable when no scene contains the caret.
    - Select All, Copy and Replace All cannot reach another scene; navigation cannot strand the caret in hidden text. Undo or Redo that affects hidden text exits scene focus first and preserves the normal history step.
    - Save and export still include scenes on both sides of the focused scene. Exercise the flow in isolated WebKitGTK.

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
