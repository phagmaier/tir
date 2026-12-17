# Tasks: Tir after V1

## Status

- Next: [T221](#m27--bookmarks-and-private-notes)
- Last done: M26-review (`37b3894`)
- Last review: `37b3894`

## Working through the list

- Use `implement` for **Next**. One task per session by default. Read its milestone and linked sections. The [brief](brief.md) governs current behaviour; only the task's part of [planned changes](brief.md#planned-changes) supersedes it.
- At an **outline**, use `to-tasks` to detail just that milestone first, then implement its first task. Preserve IDs, order and acceptance cases. Split if necessary using fresh IDs above the highest ever assigned. File groups below are starting points, not boundaries.
- When a task ships, update current behaviour, user instructions and superseded limits. Retire a planned section once all its tasks ship and retarget links; `mise run doc-links` finds any left. Remove the task, advance Next (including reviews) and set Last done with the commit. Keep only actionable handoff notes.
- Each `M…-review` uses `review-changes` from **Last review** through HEAD. Check the whole flow against the brief, cross-task interactions, test gaps and docs. Fix small findings, queue larger ones, run `mise run check` per [project checks](../AGENTS.md#checks), then advance Last review to the reviewed commit.

## Rules for UI tasks

- Preserve copy, keys, focus and Escape order, refusals, stored data and page breaks unless the task names a change. Follow [refactoring](refactoring.md) for moves.
- **Before editing**, capture the named [trial flows](development.md#before-and-after-a-refactor) with `--pictures`, or choose the flow for the affected area. Repeat afterwards from the same pristine copy. When the change touches colour (palette tokens, `[data-theme]` rules or anything judged by contrast), also run each with `--light` under a separate name; Light and Dark [share geometry](findings.md#interface-text-sizes). Compare like themes only: every step records `settings.json`.
- **Compare** with `mise run trial diff <before> <after>`. Account for intended differences, particularly under `files/` and in `history.txt`. Use a [one-off driver](development.md#extending-a-trial) for cases the flows miss.
- **Measure in WebKitGTK.** Follow the [design system](redesign/design-system.md). Compare bounds with the [study](redesign/review.html) at matching widths, and computed colours in both themes. Sample pixels for selection and Find highlights: [paint can differ](findings.md#selection-and-input).
- Don't port study code. Reuse Tir's builders, command and key records and messages. Check `tools/` for selectors and text affected by markup or copy changes. Update drivers, study and docs in the same commit.
- Exercise keyboard and pointer, F6 and Escape, and the affected [native regression cases](redesign/functionality-checklist.md). Keep reusable cases there, [verification gaps](brief.md#known-limits-and-verification-gaps) in the brief and run results in the task commit.

## Checked, don't redo

- The [palette](redesign/design-system.md#palette) contrast ratios were measured in the study in both themes.
- With six buttons, a 55-character project name and a 26-character draft name, the header never overlaps from 1440 to 390 px, writing or reading, in both themes, in the study and in WebKitGTK with and without a scrollbar. The app drops labels at a window width of 1179 px with a scrollbar and 1167 px without, and folds Format at 913 px with a scrollbar and 901 px without; the study drops labels at 1167 px and folds Format at 1040 px. Both take two rows at 586 px, and the status label goes at 520 px. From 600 to 580 px the theme switch stays 8 px inside the window's edge; the right group fills its column with 0 px to spare at 599 px with a scrollbar and 587 px without. The centre group stays at the same position for any names.
- The writer verified Final Draft. No compatibility verification task is outstanding.
- With a 420 px Scenes pane, Larger text and Fit page, nothing changed for 30 frames after any resize from 1440 to 390 px and back, either side of the docking, compact-footer, two-row, status-label and tight-row widths. The caret kept its line, focus and the expected fit through Focus mode, reading from it, the title page, the overlay at 390 px, and Find with Replace beside Load at 1440 × 900, 390 × 400 and 390 × 300 in normal and Focus mode. A restart kept the zoom, pane, size, caret and line. Fit width's caret came back to the pixel after 148 refits from 1440 to 700 px and back.

## M27 — Bookmarks and private notes

Spec: [Private annotations](brief.md#private-annotations), [storage](brief.md#storage), [saving and backup](brief.md#saving-and-backup), [earlier versions](brief.md#earlier-versions), [draft format](architecture.md#the-draft-file), [incoming work](architecture.md#incoming-work), [combining divergence](architecture.md#combining-divergence). Follow the [UI checks](#rules-for-ui-tasks) from T222. Trials: `drafts` for Duplicate draft and exports, `versions` for restore, `sync` for incoming work, `sidebar` for the pane.

- [ ] T221 — Settle annotation storage and anchoring before writing data
  - Spec: the above, [settings](architecture.md#settings), [Projects](brief.md#projects) for kept places
  - Files: [brief](brief.md#private-annotations), [architecture](architecture.md#the-draft-file), [findings](findings.md), this plan; a throwaway probe of `src/core/places.ts` and ProseMirror marks, not committed
  - Change: no code or data. Compare annotations kept on each machine, found again by `places.ts`' digests of an element and its neighbours (no text, at most 50 entries), with annotations carried in the `.tir` draft and anchored in its text. Exercise an original passage with words inside and around a note edited, a repeated line's neighbour edited, a deletion with and without Undo, a copy and a move; then Duplicate draft, Restore as new draft, the other machine and whole-file combination, whose conflict copy takes a new `combined-draft:` identity. Read what today's TypeScript and Rust readers do with a draft carrying an extra field or a higher version. Ask the writer where annotations live (backup and privacy) and how to treat an older Tir elsewhere (compatibility).
  - Done when: findings hold the probe's results; the brief's planned section says where annotations live, what Duplicate draft, Restore, backup, the other machine and combination do with them, how a detached one is recovered and which outputs leave them out; the architecture gives the format and its version rule, old readers' behaviour, the anchoring and why `places.ts`' matching is or isn't reused; T222 and T223 name the chosen files.
- [ ] T222 — Bookmark and revisit a place
  - Spec: [Private annotations](brief.md#private-annotations) as T221 records it, [page position](brief.md#page-position) for jumps and Go back, [scene sidebar](brief.md#scene-sidebar) · Depends on: T221 · Trials: `sidebar`, `drafts`, `versions`, `sync`
  - Files: persistence and validators chosen in T221, `src/ui/{editor,projection,jump,sidebar,command-records,key-records}.ts`, their tests, the design system, study and [checklist](redesign/functionality-checklist.md)
  - Change: the first annotation, and with it the storage migration. Bookmark the caret or selection by command and key, list the draft's bookmarks on demand with their scene and page, in script order, jump to one as a Scenes row does, keeping a Go back stop, and remove one. Prefer an existing control or view to a new panel.
  - Done when: tests add, list, jump to and remove bookmarks and keep them through typing before, inside and after, Enter, Backspace joining elements, Undo and Redo, reopening and a restart; a bookmark whose text is deleted follows T221's recovery rule; drafts saved before M27 read unchanged; TypeScript and Rust readers agree on the new format and refuse a malformed anchor.
  - Done when: PDF, FDX, explicit Fountain, the generated copy, both clipboard formats and Find hold nothing of a bookmark, and the editor's and PDF's page breaks don't move when bookmarks are set.
  - Done when: in WebKitGTK bookmarks work by keyboard and pointer, with F6 and Escape, in both themes; Duplicate draft and Restore as new draft treat them as T221 records; `drafts`, `versions` and `sync` differ only where a bookmark is set.
  - Notes: Converting between a document position and element and offset is already written separately in `src/ui/editor.ts` (`positionOf`, `pointAt`, `scriptPlace`), `Projection.offsetIn`, `jumpTo` and `src/ui/dialogue-review.ts` (`positionOf(cue) + 1`, `indexAt`). Share one from `Projection` rather than adding another.
  - `Projection.mapPositions` is a single hook the dialogue review already sets; give annotations their own mapping rather than replacing it.
  - While reading, `editor.place()` reports the place at entry and reading saves nothing. Decide whether a bookmark can be added while reading and where it anchors.
  - Held or reading, `dispatchTransaction` in `src/ui/editor.ts` refuses every transaction that changes the document or sets stored marks. Annotations kept in the document would be refused with them: exempt them explicitly or keep them outside it.
  - `fromNode` in `src/ui/editor-model.ts` files every mark under a style (`spans[mark.type.name as Style]`), so an annotation mark there would break saving, exports and the clipboard.
- [ ] T223 — Keep private notes on passages
  - Spec: [Private annotations](brief.md#private-annotations) as T221 records it, [copy and paste](brief.md#copy-and-paste), [find and replace](brief.md#find-and-replace) · Depends on: T222 · Trials: `drafts`, `versions`, `sync`, `sidebar`
  - Files: annotation path from T222, `src/ui/{selection-reach,clipboard,clipping-edits,saving}.ts`, `src/core/find.ts`, their tests, the design system, study and checklist
  - Change: attach a note to the selection, across elements and pages too; read and edit it from its passage and from the list T222 adds; remove it. A note whose passage is deleted becomes detached, listed with the text it marked, and can be attached to a selection again or removed.
  - Done when: tests create, edit, find again and remove a note and cover cross-page selection, replacing the noted text by typing, paste, Replace and Replace all, partial and whole deletion, Undo and Redo of each, reopening and recovering a detached note; copying the noted passage within the draft, pasting it and Duplicate draft never give one note two passages in a draft.
  - Done when: a distinctive note is absent from PDF, FDX, explicit Fountain, the generated copy and both clipboard formats, and Find never matches it.
  - Done when: in WebKitGTK notes work by keyboard and pointer, with F6 and Escape, in both themes, at 390 px too; `drafts`, `versions` and `sync` differ only where a note is set.
- [ ] M27-review — Review M27
  - Range: `37b3894`..HEAD
  - Check old and new data across two isolated libraries, including interrupted saves and incoming work. Inspect outgoing files, not just the rendered page: the `.tir`, the generated copy and each export. A Tir built before M27 meets annotated data as T221 records and rewrites none of it; divergent annotation edits on two machines combine as T221 records. Check the planned section is retired and its links retargeted.

## M28 — Rewrite across scenes (outline)

Spec: [Comparing and moving scenes](brief.md#comparing-and-moving-scenes), [scene sidebar](brief.md#scene-sidebar), [selection and commands](architecture.md#selection-and-commands). Trials: `drafts`, `sidebar`, `versions`.

- [ ] T224 — Compare two drafts without switching
  - Files: `src/ui/{draft-menu,library,writing-window}.ts`, `src/core/{script-map,draft-file}.ts`
  - Show additions, removals and changed passages from two independent drafts. Include a preamble and repeated headings. Check an unsaved current edit, cancelled comparison and unreadable counterpart. Don't activate the other draft or replace the open fingerprint.
  - A comparison over the script ends reading first, as a version preview does (`endReading()` in `writing-window.ts`).
- [ ] T225 — Distinguish moved scenes from rewrites
  - Files: comparison path from T224, `src/core/script-map.ts` · Depends on: T224
  - Exercise a pure move, a move with edits, identical repeated headings and ambiguous matches. Show evidence from both drafts, not a guessed pairing or a merge action.
- [ ] T226 — Move one scene as a single undoable edit
  - Files: `src/ui/{sidebar,commands,undo,projection}.ts`, `src/core/script-map.ts`, annotation path from M27
  - Choose a destination by keyboard or pointer. Test first, last, adjacent, empty and duplicate-heading scenes, cancel and a no-op. Verify exact elements and annotations through Undo/Redo, pagination and reopen. Never split a dual pair or move the preamble.
  - `Stops.map` in `src/ui/jump.ts` drops a **Go back** stop whose text is deleted, so a delete-and-insert move loses stops in the moved scene. Decide whether to map them instead. The same move sends the dialogue review's current speech on to the speaker's next (`reviewCue`), and its old rows stop answering clicks.
- [ ] M28-review — Review M28

## M29 — Offline read-aloud (outline)

Spec: [Reading aloud](brief.md#reading-aloud), [file access](architecture.md#file-access), [desktop trials](development.md#isolated-native-trial).

- [ ] T227 — Prove a local speech path on the target desktop
  - Files: `flake.nix`, `src-tauri/Cargo.toml`, [findings](findings.md)
  - Bounded isolated probe, not a production dependency. Demonstrate audible original text offline, interrupt playback and verify shutdown. Record voice availability, packaging, licensing, privacy, process lifetime and missing-engine behaviour. Resolve any new dependency or deployment decision before T228.
- [ ] T228 — Listen from the current position
  - Files: `src/core/{model,format}.ts`, `src/ui/{writing-window,desk,ipc}.ts`, native path from T227 · Depends on: T227
  - Verify speech order, including dual dialogue and a page split; no duplicated continuation or private note. Exercise pause, resume, stop, edits, draft switch, close and unavailable voice. Confirm actual offline playback and no orphan audio or process.
  - While reading, `editor.place()` gives the place at entry, but the page being read is the one in view. Decide which the voice starts from.
- [ ] M29-review — Review M29
