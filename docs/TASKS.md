# Tasks: Tir after V1

## Status

- Next: [T213](#m25--library-polish-and-small-windows)
- Last done: M24-review (`d044a84`)
- Last review: `d044a84`

## Working through the list

- Use `implement` for **Next**. One task per session by default. Read its milestone and linked sections. The [brief](brief.md) governs current behaviour; only the task's part of [planned changes](brief.md#planned-changes) supersedes it.
- At an **outline**, use `to-tasks` to detail just that milestone first, then implement its first task. Preserve IDs, order and acceptance cases. Split if necessary using fresh IDs above the highest ever assigned. File groups below are starting points, not boundaries.
- When a task ships, update current behaviour, user instructions and superseded limits. Retire a planned section once all its tasks ship and retarget links. Remove the task, advance Next (including reviews) and set Last done with the commit. Keep only actionable handoff notes.
- Each `M…-review` uses `review-changes` from **Last review** through HEAD. Check the whole flow against the brief, cross-task interactions, test gaps and docs. Fix small findings, queue larger ones, run `mise run check` per [project checks](../AGENTS.md#checks), then advance Last review to the reviewed commit.

## Rules for UI tasks

- Preserve copy, keys, focus and Escape order, refusals, stored data and page breaks unless the task names a change. Follow [refactoring](refactoring.md) for moves.
- **Before editing**, capture the named [trial flows](development.md#before-and-after-a-refactor) with `--pictures`, or choose the flow for the affected area. Repeat afterwards from the same pristine copy. For CSS or markup, also run each with `--light` under a separate name. Compare like themes only: every step records `settings.json`.
- **Compare** with `mise run trial diff <before> <after>`. Account for intended differences, particularly under `files/` and in `history.txt`. Use a [one-off driver](development.md#extending-a-trial) for cases the flows miss.
- **Measure in WebKitGTK.** Follow the [design system](redesign/design-system.md). Compare bounds and computed colours with the [study](redesign/review.html) at matching widths in both themes. Sample pixels for selection and Find highlights: [paint can differ](findings.md#selection-and-input).
- Don't port study code. Reuse Tir's builders, command and key records and messages. Check `tools/` for selectors and text affected by markup or copy changes. Update drivers, study and docs in the same commit.
- Exercise keyboard and pointer, F6 and Escape, and the affected [native regression cases](redesign/functionality-checklist.md). Keep reusable cases there, [verification gaps](brief.md#known-limits-and-verification-gaps) in the brief and run results in the task commit.

## Checked, don't redo

- The [palette](redesign/design-system.md#palette) contrast ratios were measured in the study in both themes.
- With six buttons, a 55-character project name and a 26-character draft name, the header never overlaps from 1440 to 390 px, writing or reading, in both themes, in the study and in WebKitGTK with and without a scrollbar. The app drops labels at a window width of 1179 px with a scrollbar and 1167 px without, and folds Format at 913 px with a scrollbar and 901 px without; the study drops labels at 1167 px and folds Format at 1040 px. Both take two rows at 586 px, and the status label goes at 520 px. From 600 to 580 px the theme switch stays 8 px inside the window's edge; the right group fills its column with 0 px to spare at 599 px with a scrollbar and 587 px without. The centre group stays at the same position for any names.
- The writer verified Final Draft. No compatibility verification task is outstanding.

## M25 — Library polish and small windows

Spec: [Projects and small windows](brief.md#projects-and-small-windows), [Projects](brief.md#projects), [measured overflows](brief.md#known-limits-and-verification-gaps). Follow the [UI checks](#rules-for-ui-tasks) for each affected flow.

- [ ] T213 — Call the action Duplicate draft
  - Files: `src/ui/{draft-menu,drafts,name-field}.ts`, `index.html`, `tools/trial/flows/drafts.ts`, [writing header](redesign/design-system.md#writing-header)
  - Change: use **Duplicate draft…** in the menu, naming step, help, failures, README, study, [Terms](brief.md#terms), Projects and [Drafts case](redesign/functionality-checklist.md#projects-and-drafts). Update text-driven checks. Leave Restore's shared field neutral.
  - Done when: visible and accessible copy explains the copy opens and edits stay separate. Duplicate an edited script and title page, change the copy and revisit both. The copy has a new identity and opens at the start. Preserve refusals and on-disk names. Compare `drafts`, `projects` and `surfaces`.
- [ ] T233 — Add an earlier-versions trial flow
  - Spec: [Earlier versions](brief.md#earlier-versions), [native cases](redesign/functionality-checklist.md#projects-and-drafts), [extending a trial](development.md#extending-a-trial)
  - Files: `tools/trial/flows/`, `tools/trial/{main,commands}.ts`, `docs/development.md`
  - Change: replace M23's one-offs with a reusable flow. Record Salt Line's First Draft, rename it, change both the script and the title page, then record again. Capture `list_versions` and `read_version` in the command probe with a real returned version. Offset the [identity counter](development.md#trial-pitfalls) after each relaunch.
  - Done when: `--pictures` and a separate `--light` run show the newest-first list spanning the rename, read-only preview, return to the unchanged draft and restore of the pre-rename script and title page to a distinct active draft. Close and reopen offline; check both drafts' text, title pages, identities and history. Document how to run and compare the captures.
- [ ] T235 — Drag-select to the version preview's edge
  - Spec: [Earlier versions](brief.md#earlier-versions), [selection paint and dragging](findings.md#selection-paint-and-dragging) · Trial: earlier versions from T233
  - Files: `src/ui/{paper,version-preview,drag-selection}.ts` and their affected tests
  - Problem: held inside the preview's edge a native drag doesn't scroll; held below its foot the highlight runs past the script while Copy carries less.
  - Change: drive selection as `drag-selection.ts` does for the script, scrolling the preview's own root, not the window. M24-review's driver is `/tmp/tir-trial/m24-review/preview-drag.ts`, outside Git (last run `m24-review-preview-drag-3`).
  - Done when: on a multi-page version at 50%, 100% and 200%, both edges and the wheel with the button held extend from the anchor; release and Escape stop it. Compare Copy with the highlight including offscreen text. Verify the underlying place and main script's drag are unchanged. Retire the drag limit and update the finding.
- [ ] T214 — Find a project by name
  - Spec: [Projects](redesign/design-system.md#projects), [native cases](redesign/functionality-checklist.md#projects-and-drafts) · Trial: `projects`
  - Files: `src/ui/{projects-screen,projects-list}.ts`, their tests and `src/ui/projects-screen.css`
  - Change: filter the ordered listing by project name, including the featured project. Keep unreadable entries and listing errors visible. Distinguish no matches from an empty library.
  - Done when: try duplicate names in different folders, accented names, a match on the feature alone and no matches. Check keyboard focus and More actions while counts arrive and the filter clears. Clearing restores the feature, folder labels and order; filtering never changes the active draft. Check wide and narrow layouts.
- [ ] T236 — Decide whether a hold can refuse script changes at one point
  - Spec: [Saving and opening](architecture.md#saving-and-opening), [incoming work](architecture.md#incoming-work), [selection and commands](architecture.md#selection-and-commands) · Trials: `surfaces`, `sync`
  - Files: `src/ui/editor.ts`, `src/ui/{clipboard,autocomplete,spell-check,find-bar,toolbar,formatting-check}.ts`, editor and writing-window tests
  - Problem: reading refuses document and stored-mark changes in `dispatchTransaction`; holds rely on `view.editable` checks in each write path. M24 patched cut and paste (`c5ed21a`) and a clicked suggestion (`d79087f`).
  - Change: trace save, sync and rename holds, including composition ending as a hold starts. If no script change is required, refuse changes at dispatch too and remove only redundant checks. Otherwise document the necessary writes and their protection in the architecture.
  - Done when: demonstrate the decision with held and released edits, including stored marks, clipboard, suggestions and composition. Protect pending input, saved bytes, selection and undo; preserve reading and legitimate replacement. Test any changed refusal at its boundary.
- [ ] T215 — Keep the title form usable in a short window
  - Spec: [Title page](brief.md#title-page), [two rows](redesign/design-system.md#two-rows) · Trial: `surfaces`
  - Files: `src/ui/title-page.ts`, `src/ui/{title-page,desk}.css`, `src/ui/title-page.test.ts`
  - Change: reveal the focused field within the form without moving the script behind it.
  - Done when: at 390 × 300 and 586 × 300 the Title field opens in view before typing. Tab to Draft and date, edit, reach the preview and return to the script by keyboard and pointer. Resize across 586/587 px without losing focus, preview or edits. Update the small-window limit.
- [ ] T216 — Keep Replace and Load reachable together
  - Spec: [Find and replace](brief.md#find-and-replace), [saving and backup](brief.md#saving-and-backup) · Trials: `surfaces`, `sync`
  - Files: `src/ui/{find-bar,sync-banner,viewport,desk}.ts`, related styles and tests
  - Change: let the writer reach the first-line match, Replace controls and incoming-work banner even when they cannot all fit. Never reflow the script.
  - Done when: in Focus mode at 390 × 400 and 390 × 300 with Replace open and Load waiting, reach each by keyboard and pointer, including at 50% zoom. Scroll away and back, preserve query and Escape order, and load only by explicit choice. Recheck a roomy window and retire the remaining measured overflows.
- [ ] M25-review — Review M25
  - Range: `d044a84`..HEAD. Review the draft menu through duplication, versions and restore, filtering through return to writing, and focus and held edits in small windows with incoming work. Check the remaining limits against native evidence.

## M26 — Fit the workspace (outline)

Spec: [Sizing the workspace](brief.md#sizing-the-workspace), [page position](brief.md#page-position), [breakpoints](redesign/design-system.md). Trials: `surfaces`, `sidebar`, `projects`.

- [ ] T217 — Choose 100%, Fit width or Fit page from the zoom value
  - Files: `src/ui/{desk,viewport,page-position}.ts`, `src/core/settings.ts`
  - Test resizing, opening Scenes and manual zoom after fitting. Respect 50–200%, gutters and bar heights. No scrollbar oscillation, change to page starts or offscreen jump.
  - Reading from Focus mode brings a docked Scenes pane back and narrows the desk: check both fits across entering and leaving it.
- [ ] T218 — Resize the docked scene list
  - Files: `src/ui/{sidebar,desk,viewport}.ts`, `src/ui/{sidebar,desk}.css`, `src/core/settings.ts`
  - Provide bounded keyboard and pointer adjustment and reset. Exercise long headings, a narrow overlay and return, Fit width, restart and drag cancellation. Keep the default 280 px layout.
  - The pane holds Dialogue review too: check speech rows, the back row's ellipsis and the current-speech stripe while resizing. `DialogueReview` treats a width of 0 as collapsed and redraws on reopening.
- [ ] T219 — Establish usable interface text sizes
  - Files: `src/ui/{theme,base,controls,top-bar,status-bar}.css`, `src/ui/top-bar.ts`, [design system](redesign/design-system.md)
  - Bounded design trial: measure the current size and larger candidates at 1440, 720 and 390 px with long names, dialogs and menus. Record viable sizes and necessary folds; choose and record any consequential change. Do not scale the paper.
- [ ] T220 — Choose and remember interface text size
  - Files: `src/core/settings.ts`, `src/ui/{desk,top-bar}.ts`, relevant styles from T219 · Depends on: T219
  - Verify all offered sizes after restart, in Projects, writing, title fields and overlays. Check short-window access, both themes and unchanged script and title-preview metrics at fixed paper zoom.
- [ ] M26-review — Review M26

## M27 — Bookmarks and private notes (outline)

Spec: [Private annotations](brief.md#private-annotations), [storage](brief.md#storage), [draft format](architecture.md#the-draft-file), [incoming work](architecture.md#incoming-work). Trials: `drafts`, `sync`, `sidebar`.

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
- [ ] T223 — Keep private notes on passages
  - Files: annotation path from T222, `src/ui/{selection-reach,clipboard,saving}.ts` · Depends on: T222
  - Create, edit, find again and remove a note. Exercise cross-page selection, replacement, detached text, undo, reopen, copying, duplication and recovery. Check a distinctive note is absent from PDF, FDX, both Fountain paths and both clipboard formats.
- [ ] M27-review — Review M27
  - Check old and new data across two isolated libraries, including interrupted saves and incoming work. Inspect outgoing files, not just the rendered page.

## M28 — Rewrite across scenes (outline)

Spec: [Comparing and moving scenes](brief.md#comparing-and-moving-scenes), [scene sidebar](brief.md#scene-sidebar), [selection and commands](architecture.md#selection-and-commands). Trials: `drafts`, `sidebar`.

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
