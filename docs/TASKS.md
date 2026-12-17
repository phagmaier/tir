# Tasks: Tir after V1

## Status

- Next: [T220](#m26--fit-the-workspace)
- Last done: T219 (`93aad93`)
- Last review: `3ac440c`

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

## M26 — Fit the workspace

Spec: [Sizing the workspace](brief.md#sizing-the-workspace), [page position](brief.md#page-position), [widths](redesign/design-system.md), [layout and scrolling](architecture.md#layout-and-scrolling), [settings](architecture.md#settings). Follow the [UI checks](#rules-for-ui-tasks). Trials: `surfaces` for the status bar, header and title page, `sidebar` for Scenes, `sync` for Find beside Load, `projects` for Projects and `versions` for the preview; from T238 these cover M25's short-window cases.

- [ ] T220 — Choose and remember interface text size
  - Spec: [Sizing the workspace](brief.md#sizing-the-workspace), [settings](architecture.md#settings), the design system's [interface text](redesign/design-system.md#interface-text) sizes and rules, [measured](findings.md#interface-text-sizes) in T219 · Depends on: T217 · Trials: all five above
  - Files: `src/core/settings.ts`, `src/ui/{desk,top-bar,launch,toolbar,development}.ts`, T217's zoom menu, `src/ui/{theme,sidebar,status-bar,draft-menu,find-bar,sync-banner,backup-panel}.css`, `src/ui/list-popup.ts`, their tests, the design system and study
  - Change: below a rule, the zoom value's menu offers **Interface text** with Standard, Large and Larger, the current one checked: it sits beside paper zoom but never changes it. A choice sets `--ui-scale` at once for the whole window, Projects included, and is kept per machine; an older settings file reads as Standard. Apply each size's rules; nothing changes at Standard. Paper zoom, page breaks and printing don't change, though a fit fits again when the bars' heights change. Replace `tirInterfaceText` with the setting.
  - Done when: tests choose each size by keyboard and pointer, keep it across a restart and read an older settings file as Standard; the header, docking and status label follow the design system's rules at each size.
  - Done when: in WebKitGTK each size, after a restart, holds in Projects, writing, title fields and overlays at 1440, 720 and 390 px; Find with Replace and Load at 390 × 300 and 390 × 400, the title page at 390 × 300, 586 × 300 and 1440 × 300 at 110%, and Filter projects at 850 px and below stay reachable; script and title-preview metrics are unchanged at a fixed paper zoom.
  - Notes: `tirInterfaceText(px)` sets `--ui-scale` to `px / 13` and dispatches `resize`, which refits the header, footer, docking and a fit. Two rows (`top-bar.ts`), the status label and the 130 px suggestion threshold (`list-popup.ts`) are window-width or pixel constants today. Measure each rule at the size it names; Larger's short Find and Load layout and the second-row Format letter are unmeasured proposals.
- [ ] M26-review — Review M26
  - Range: `3ac440c`..HEAD
  - With a widened Scenes pane and the largest interface text, fit the width and then the page, resize from 1440 to 390 px and back, enter Focus mode and read from it, open the title page and Find beside Load: nothing oscillates, jumps offscreen or loses focus, and `settings.json` holds each preference. Restart and compare. Check the planned section is retired and its links retargeted.

## M27 — Bookmarks and private notes (outline)

Spec: [Private annotations](brief.md#private-annotations), [storage](brief.md#storage), [draft format](architecture.md#the-draft-file), [incoming work](architecture.md#incoming-work). Trials: `drafts`, `sync`, `sidebar`, `versions`.

- [ ] T221 — Settle annotation storage and anchoring before writing data
  - Files: `src/core/{model,draft-file,settings}.ts`, `src/ui/{saving,editor-model}.ts`, `src-tauri/src/sync/format.rs`
  - Compare local versus draft-carried annotations with an original passage edited, deleted, duplicated and restored on two machines. Get the writer's decision on backup/privacy and compatibility. Record lifecycle, old-reader behaviour, conflict, export exclusion and recovery rules in the brief and architecture before migration.
  - `src/core/places.ts` already anchors per machine by digests of an element and its neighbours, with no text and at most 50 entries. Reuse its matching or record why annotations can't.
- [ ] T222 — Bookmark and revisit a place
  - Files: `src/ui/{editor,sidebar,jump}.ts`, persistence and validators chosen in T221 · Depends on: T221
  - Add, list, jump and remove, including after edits and reopen. Verify legacy drafts, deletion and Undo, agreed backup semantics, unchanged printed pages and no annotation content in exports.
  - Converting between a document position and element and offset is already written separately in `src/ui/editor.ts` (`positionOf`, `pointAt`, `scriptPlace`), `Projection.offsetIn`, `jumpTo` and `src/ui/dialogue-review.ts` (`positionOf(cue) + 1`, `indexAt`). Share one from `Projection` rather than adding another.
  - `Projection.mapPositions` is a single hook the dialogue review already sets; give annotations their own mapping rather than replacing it.
  - While reading, `editor.place()` reports the place at entry and reading saves nothing. Decide whether a bookmark can be added while reading and where it anchors.
  - Held or reading, `dispatchTransaction` in `src/ui/editor.ts` refuses every transaction that changes the document or sets stored marks. Annotations kept in the document would be refused with them: exempt them explicitly or keep them outside it.
- [ ] T223 — Keep private notes on passages
  - Files: annotation path from T222, `src/ui/{selection-reach,clipboard,saving}.ts` · Depends on: T222
  - Create, edit, find again and remove a note. Exercise cross-page selection, replacement, detached text, undo, reopen, copying, duplication and recovery. Check a distinctive note is absent from PDF, FDX, both Fountain paths and both clipboard formats.
- [ ] M27-review — Review M27
  - Check old and new data across two isolated libraries, including interrupted saves and incoming work. Inspect outgoing files, not just the rendered page.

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
