# Tasks: writing and revising in Tir

## Status

- Next: T248
- Last done: T247
- Last review: M30 through `8946b45`; fixes in `ef55d93`

## Working through the list

- Use `implement` for **Next**, one task per session unless the writer names a wider scope. Read its milestone, linked requirements and the relevant code first. The [brief](brief.md) describes shipped behaviour; only the selected task's part of [Planned changes](brief.md#planned-changes) supersedes it. No prior conversation or retained trial is needed.
- Work top to bottom. Dependencies below are prerequisites, not invitations to implement subsequent tasks. Unmarked tasks have no new prerequisite. If a criterion can't be verified, leave it open with a `Blocked:` reason and the condition for resuming. Set **Next** to the first actionable item. Revisit blockers before advancing.
- Each task includes its tests, callers, accessible names, focus and empty/error states. File lists are starting points, not boundaries. Follow [architecture](architecture.md), [design](design.md) and [test helpers](development.md#test-helpers). Protect logic with focused regression cases. Use `mise exec -- pnpm exec vitest run <files>` on affected suites and their callers, the project type and format checks for changed code, and [Rust checks](development.md#rust) where applicable. Run `mise run check` alone before committing cross-stack changes or review fixes.
- **Before UI edits**, follow [Changing the UI](development.md#changing-the-ui): capture affected [trial flows](development.md#before-and-after-a-change) with pictures, repeat from the same pristine copy and account for differences. Never use the writer's settings, library, install profile or remote. Use [isolated WebKitGTK](development.md#isolated-native-trial), original fixtures and a [local bare remote](development.md#backup-trial). Check keyboard and pointer, F6, Escape and focus return, both themes, Standard/Large/Larger, docked and narrow layouts. Measure affected bounds and colours. Follow [native checks](development.md#desktop-ui-checks), including both depth-0 double clicks for selection changes, and the relevant [regression cases](regression-cases.md). Update affected drivers and add reusable cases.
- Keep the shared layout engine and [core isolation](architecture.md#repository-layout). Don't scan or repaginate a whole script on each keystroke for an on-demand feature. Keep editing disabled in read-only surfaces. Guard every mutation path during an async operation that relies on a snapshot. Reject stale results after edits, switches, Load or close. Keep writing data, history, compatibility and recovery unchanged outside the named behaviour.
- On completion update the [README](../README.md), brief's current behaviour, design, architecture, regression cases and [known limits](brief.md#known-limits-and-verification-gaps) where affected. Keep planned anchors used by open tasks. Remove the finished item, advance **Next**, set **Last done** to its ID, and commit code, tests, docs and progress together under that ID. Run `mise run doc-links` for documentation edits. Leave only actionable handoff notes.
- For each `M…-review`, use `review-changes` on the stated range. **Last review** means the exact end revision examined, not the review commit. Record it before removing the review. After the final review, reconcile all shipped decisions, remove Planned changes and this file, and leave no dangling links.

## Reusable examples

Use small deterministic fixtures for exact assertions. For scale checks generate disposable writing in the trial, not the repository. The examples below are recipes, not files to locate.

- **Terminal:** create 108 scenes with `INT. FERRY TERMINAL - NIGHT` at 1, 7, 13 and every sixth scene thereafter (18 matches). Give each a different opening Action and vary speakers; include one scene without Action, one without speeches, adjacent headings, a long heading and an ending `FADE OUT.`. Put several hundred speeches by ELIN across the draft, with gaps. For ambiguity tests make two scenes identical in every element.
- **Signal:** put `signal` before the first scene, then `INT. SIGNAL HOUSE - DUSK`, Action `A signal flashes.`, cue `SIGNAL (V.O.)`, Parenthetical `(on signal)` and Dialogue `That was the signal.`; add another scene with `Signal` in Dialogue. Add a second speaker `SIGNALMAN` for whole-name tests. Use the same text in a private note and on the title page. Neither is script text.
- **Revisions:** duplicate a draft with distinct scenes. Change a word on the second of two identical lines, move a scene, move and edit another, add and remove scenes, and change the preamble. For history, record locally by closing normally, then reopen and edit again. The [trial kit](development.md#manual-runs) already has Salt Line, two drafts, a legacy project and a local remote.

## M31 — Keep the writer in context

Spec: [Uninterrupted writing](brief.md#uninterrupted-writing), [Finding a scene or speech](brief.md#finding-a-scene-or-speech), [Notes and title page](brief.md#notes-and-title-page). Use `surfaces` and `sidebar` where relevant, plus [one-off cases](development.md#extending-a-trial) for transient states.

- [ ] T248 — Stop incomplete-element warnings from interrupting typing
  - Spec: Uninterrupted writing, [formatting check](brief.md#formatting-check), [autocomplete](brief.md#autocomplete), [text checks](architecture.md#text-checks).
  - Files: `src/ui/{formatting-check,autocomplete,editor}.ts`, `src/core/formatting-check.ts`; check `formatting-check`, `autocomplete`, `editor` and PDF preflight tests.
  - Reproduce with an existing ROWE speech: after Dialogue press Enter, Tab, type `ro` and pause. The missing-dialogue explanation currently overlaps the name suggestion. Track actual edits, not just selection or a timer. Keep full findings distinct from what is presented automatically.
  - Done when: no premature dot, count or explanation for the active incomplete input, including through completion, parenthetical and empty Dialogue. Entering speech clears the issue; abandoning it exposes the error. Moving back without typing, explicit F8, undo/redo, a second unrelated error, an unfinished prefix and export all give the expected findings. Verify suggestion acceptance, Escape, composition and announcements in WebKitGTK.

- [ ] T249 — Keep the Scenes filter stationary
  - Spec: Scenes filter, [scene sidebar](brief.md#scene-sidebar). Files: `src/ui/sidebar.{ts,css}`, `src/ui/sidebar.test.ts`; check `controls.css` cascade.
  - At a 280 px pane the field moved down 25 px as `108` became `18 of 108`. Allocate count space from the maximum needed for the current list, not the current query, or give it a stable row.
  - Done when: capture the field and results area's top coordinates before, during and after `terminal night`, no matches, clear button and Escape. No movement at fixed width. Counts, clear target and tabs fit at 220, 280 and 480 px and in the 390 px window. Check entering a query, switching panes and resizing don't lose focus, filter or script position.

- [ ] T250 — Preview scenes without jumping
  - Spec: Scene preview, [moving scenes](brief.md#moving-scenes), [Dialogue grouping](brief.md#dialogue-review). Files: `src/core/{script-map,dialogue}.ts`, `src/ui/{sidebar,desk,popover}.ts`, `sidebar.css`; `sidebar`, `desk`, `move-scene` tests.
  - Resolve by actual scene range, not heading or filtered row index. Reuse the speaker rules and existing visual vocabulary. Give keyboard users the same information without extra tab stops. Avoid two competing tooltips.
  - Done when: two identically named filtered rows show different correct excerpts and pages by hover and focus. Check absent Action, empty scene, long text, duplicate speakers with extensions, dual dialogue and the final scene. Near every edge keep the preview in view and the row actionable. Rapid traversal, scrolling, Escape, a move, edits and draft switch leave no stale preview. Enter, click, Shift+F10 and right-click retain their actions.

- [ ] T251 — Locate the current scene in a speaker's review
  - Spec: Dialogue → Current scene, [Dialogue review](brief.md#dialogue-review), [page position](brief.md#page-position). Files: `src/ui/{dialogue-review,sidebar,desk,editor,jump}.ts`, `src/core/{dialogue,script-map}.ts`; `sidebar`, `desk`, `reading-mode` tests.
  - Done when: from mid-script choose ELIN, verify the initial pass still starts at the beginning, then locate the first speech in the current scene. Test preamble, no headings, a gap with both neighbours, missing first/last neighbour, absent speaker after a switch, dual and continued speech. The list alone moves until activation. Check Context, hidden filter, Go back, reading position and F6 after reopening the overlay. Repeat after moving a scene and undoing it.

- [ ] T252 — Quote the passage in Add note and Edit note
  - Spec: Notes and title page, [private notes](brief.md#private-notes), [annotations](brief.md#private-annotations). Files: `src/ui/{note-dialog,bookmarks,bookmark-list,annotation-list}.ts`, `src/core/note-list.ts`; `bookmarks`, `bookmark-list`, `desk` tests.
  - Done when: quote the selection on add and the correct note's passage on edit even from another caret, with overlapping notes, page-spanning selections, split ranges, deletion, reattachment and undo. Bound very long quotations without clipping the field or actions at 390 × 300. Check focus, Ctrl+Enter and Escape. The quotation never becomes part of the saved note, clipboard script content or exports.

- [ ] T253 — Offer Use project title in the title editor
  - Spec: Notes and title page, [title page](brief.md#title-page). Files: `src/ui/{title-page,desk,writing-window,saving}.ts`, `title-page.css`; `title-page`, `desk`, `saving` tests.
  - Done when: create a project, open its still-empty Title and invoke the action by keyboard and pointer. The display name, not folder or draft name, appears in the field and preview, is editable, saves, reopens and prints. Test whitespace, an existing imported title, two drafts, long names, project rename before and after copying, narrow stacked fields and failed save. No automatic change on open or rename, no script undo entry or lost focus when the action disappears.

## M32 — Target rewrites safely

Spec: [Targeted rewrites](brief.md#targeted-rewrites), [Find and replace](brief.md#find-and-replace), [selection and commands](architecture.md#selection-and-commands). Use Signal, `sync` with Find and Load, and [navigation and writing aids](regression-cases.md#navigation-and-writing-aids). Keep one source of eligible ranges for both presentation and mutation.

- [ ] T254 — Scope Find and Replace by screenplay element
  - Files: `src/core/{find,dialogue}.ts`, `src/ui/{find,find-bar,editor}.ts`, `find-bar.css`; both `find` suites, `find-bar`, `reading-mode`, `desk`.
  - Deliver Entire script, Dialogue, Character names, Scene headings and Action. Scope the original typed ranges, not a reconstructed script. Exclude cue extensions even for queries spanning the name boundary.
  - Done when: in Signal, replacing `signal` with `warning` in Dialogue changes only the two speeches, not `SIGNAL HOUSE`. Each scope agrees on count, painted matches, next/previous, single Replace and Replace all. Exercise case, whole word, composed accents, curly apostrophes, emphasis, dual pairs, empty results, Undo and Redo. At 390 × 300 and 390 × 400 with Load and Replace open, every action and first-line match remains reachable. Reading has no replacement path.

- [ ] T255 — Limit a search to the current scene
  - Depends on: T254. Files: `src/ui/{find,find-bar,editor,jump}.ts`, `src/core/script-map.ts`; `find`, `find-bar`, `move-scene`, `reading-mode` tests.
  - Done when: selecting Current scene in the second of two identical headings includes its own heading and final element but neither neighbour. Navigation wraps within it. Verify the preamble, a script without headings, final scene, hidden sidebar, filtered list, Reading, undo/redo, inserting before the scene and a removed boundary. Loss of the target can't broaden Replace all. Changing draft or opening a fresh Find resets scope; changing the query doesn't.

- [ ] T256 — Rename one speaker's cues as a single edit
  - Spec: Rename character, [Dialogue review](brief.md#dialogue-review). Files: `src/core/dialogue.ts`, `src/ui/{dialogue-review,dialog,editor,find,undo}.ts`; reuse the cue range work from T254. Check `dialogue`, `sidebar`, `editor`, `bookmarks` and `commands` suites.
  - Done when: renaming SIGNAL changes only matching cues, including mixed case, canonical variants, extensions, styled names and dual partners. SIGNALMAN, similarly named speakers, dialogue, prose and note bodies stay unchanged. Show the real count, reject invalid names and collisions, and leave cancellation, stale selection and read-only attempts harmless. Verify one-step Undo/Redo, normal annotation mapping, refreshed speaker list, suggestions and findings, save/reopen and FDX output. No partial rename on a refused edit.

- [ ] M32-review — Check scope and bulk-edit safety together
  - Range: parent of the first T254 commit through HEAD, including T256. Record the resolved start and end. Review shared ranges, Unicode display-to-source offsets, stale queries, shortcuts in read-only states, document mappings, annotation detachment and undo boundaries. Exercise a scoped replacement followed by a cue rename, two undos and reopen. No edit outside the intended scope.

## M33 — Navigate revisions and compare history

Spec: [Reviewing revisions](brief.md#reviewing-revisions), [comparing drafts](brief.md#comparing-drafts), [earlier versions](brief.md#earlier-versions), [comparison architecture](architecture.md#comparing-drafts). Use Revisions with `drafts` and `versions`. Preserve the existing matching rules, including ambiguity, and the exclusion of title pages, styling and private annotations.

- [ ] T257 — Filter the comparison by change type
  - Files: `src/ui/{draft-comparison,version-preview}.ts`, `version-preview.css`, `src/core/comparison.ts`; `version-preview` and `comparison` suites.
  - Done when: each filter yields exactly its eligible changes in current-script order, with visible and total counts. Verify moved-and-changed membership, one ambiguous group with multiple candidates, an empty category, identical scripts and a long result set. Switching filters is local; no new draft read, scene matching, save or focus loss.

- [ ] T258 — Jump to a current-draft change and return to the review
  - Depends on: T257. Files: `src/core/comparison.ts`, `src/ui/{draft-comparison,version-preview,writing-window,desk,editor,jump}.ts`; `comparison`, `version-preview`, `jump`, `writing-window` tests.
  - Carry source positions through the comparison rather than re-finding words. Use the existing jump path. Retain review state only for the active comparison and draft.
  - Done when: go to the second identical line, an added or moved scene, preamble and each actual current-side ambiguous candidate. Removed-only text has no bogus destination. Return to the same filter, row and scroll depth. Check Alt+←, ordinary Escape, edits that eliminate a change, Undo, switching drafts and Load. Never land in the wrong draft or display an out-of-date comparison.

- [ ] T259 — Compare a recorded version directly with the working draft
  - Depends on: T258. Files: `src/ui/{version-preview,draft-comparison,draft-menu,writing-window,saving}.ts`; `version-preview`, `draft-menu`, `writing-window` tests. Reuse the recording already opened and the live snapshot, not a temporary draft.
  - Done when: from a dated preview compare against a newer unsaved line, filter, jump, return and reopen the same preview. Verify direction, two versions on one day, identical content, older annotations, unavailable history, unreadable version and a delayed result after switching. Draft list, active identity, script bytes and undo history are unchanged by inspection. Restore as new draft still works independently.

- [ ] M33-review — Check transitions between previews, comparisons and writing
  - Range: parent of the first T257 commit through HEAD. Review both comparison sources through filter, jump, edit, return, Escape, restore, Load and close. Test repeated text and interrupted reads. Check against the active draft and saved history, not just the visible heading.

## M34 — Distinguish projects by their covers

Spec: [Distinct project covers](brief.md#distinct-project-covers), [Projects](brief.md#projects), [existing cover design](design.md#covers), [library on disk](architecture.md#library-on-disk), [writing files](architecture.md#writing-files), [combining divergence](architecture.md#combining-divergence). Use `projects` and a private two-clone trial. Cover choice is cosmetic; it must never endanger access to writing.

- [ ] T260 — Establish the cover persistence and compatibility contract
  - Files: `src/core/{covers,project-file,combine-project}.ts`, `src/ui/{library,projects,sync}.ts`, `src-tauri/src/sync/{format,validate}.rs` and corresponding tests. Inspect actual readers and writers before settling the representation.
  - Before changing persistence, write reviewable acceptance cases for legacy and current projects, an explicit bundled key, missing/unknown artwork, rename, old-reader round trips, backup, divergent choices and a concurrent draft change. Prefer a small optional project value with identity fallback, not new draft fields, altered IDs or reassigning the library on every list. Determine whether earlier clients preserve, ignore, drop or refuse it.
  - Done when: record the observed compatibility matrix, chosen write/conflict rules and executable green baseline cases for existing guarantees. Present the proposed new acceptance cases for review before T261; no failing or skipped tests on main. If access, sync compatibility or recovery would change, block persistence for the writer's decision rather than silently migrating data.

- [ ] T261 — Assign unused covers on project creation and import
  - Depends on: T260's reviewed contract. Files: `src/core/{covers,project-file,combine-project}.ts`, `src/ui/{library,projects,projects-list,cover}.ts` and the persistence/validation paths identified in T260. Run the contract cases, `covers`, `project-file`, `projects`, `cover`, `combine` and relevant sync tests.
  - Done when: with a fresh library each of the eight illustrations appears once before the ninth project repeats one. Mix creation and imports with filtering active. Reordering, duplicate names, an unreadable entry, legacy identities, missing artwork, adding a draft, reopening, renaming and a backup round trip don't reshuffle covers. No rewrite of unrelated manifests or change to draft bytes. Existing keys and identity fallback vectors remain stable.

- [ ] T262 — Let the writer choose a different bundled cover
  - Depends on: T261. Files: `src/ui/{projects-screen,projects-list,projects,cover,cover-artwork,dialog}.ts`, Projects and cover styles, the agreed project writer; `projects-screen`, `projects`, `cover` and persistence tests.
  - Done when: from the featured and listed projects use the keyboard or pointer to preview, cancel and confirm. Verify a deliberate repeat, current choice, named options, short window, both themes and unavailable artwork. The thumbnail and large cover agree after reload and on the second clone. Filtering, open draft, caret and screenplay edit dates don't change for a cosmetic edit. A stale manifest, refused write or racing action leaves the writer's changes intact and reports the outcome.

- [ ] M34-review — Check cover identity across persistence paths
  - Range: parent of the first T260 commit through HEAD. Recheck the compatibility matrix against real project creation, manual choice, duplicate draft, rename, backup, conflict and recovery. A cover conflict must never replace a draft, fork writing or prevent an otherwise valid project from opening. Check the eight bundled assets in the release path if their loading changed.

## M35 — Inspect a screenplay on demand

Spec: [Screenplay overview](brief.md#screenplay-overview), [layout and scrolling](architecture.md#layout-and-scrolling), [Dialogue review](brief.md#dialogue-review). Use the draft menu and the existing read-only preview pattern. Keep the calculations pure in `src/core/` and presentation in `src/ui/`. Each addition must be usable when shipped, without disabled tabs for future work. Check both small hand-counted examples and Terminal. The `pdf` flow has a 120-page fixture for scale and layout checks.

- [ ] T263 — Open a read-only overview with script totals
  - Files: new core overview calculations and UI view with focused tests, `src/ui/{draft-menu,desk,writing-window,version-preview}.ts`, `src/core/{model,script-map,paginate}.ts`; `draft-menu`, `desk`, `writing-window` tests.
  - Done when: show pages, scenes, script words and Dialogue/Action counts and shares. With heading `INT. ROOM`, Action `A door opens.`, cue `ADA` and Dialogue `Come in.` expect one scene, eight words, three Action and two Dialogue words (60% and 40%). Verify an empty draft, cue-only text, preamble, punctuation, contractions, accented words, title, private note and automatic continuation. Page count matches the editor. Include unsaved changes on opening; no save or calculation while the view is closed. Escape restores caret, selection, scroll and undo. Reopen after editing and switching drafts.

- [ ] T264 — Show scene lengths and pacing in script order
  - Depends on: T263. Files: overview modules, `src/core/{script-map,layout,paginate}.ts` and corresponding tests. Use actual laid-out lines, not browser measurements or differences between rounded page numbers.
  - Done when: show every scene with length, average and all longest ties, plus an accessible visual comparison in order. Check two scenes starting on one page, a wrapped heading, heading alone, a speech crossing pages, uneven dual columns, forced break, preamble and no headings. Zoom, theme and interface size never alter values. Narrate the unit in the view.

- [ ] T265 — Show dialogue volume and speaking presence
  - Depends on: T263. Files: overview modules, `src/core/{dialogue,script-map}.ts`; `dialogue` and overview tests. Use the same word counter as the totals.
  - Done when: rank by spoken words with exact speech counts and a scene-by-scene presence view. A writer can identify a long absence without hovering or distinguishing colours. Verify a silent mention in Action, repeated cues in one scene, a preamble, extensions, dual and continued dialogue, missing speakers, tied totals and no dialogue. Cross-check counts against Dialogue review. Keep names and scene numbers legible at 108 scenes and narrow widths without allocating a control for every empty cell.

- [ ] T266 — Rank recurring locations
  - Depends on: T263. Files: overview modules, `src/core/{script-map,suggestions,formatting-check}.ts`; inspect existing heading parsing before adding rules. Cover the grammar with focused examples.
  - Done when: `INT. FERRY TERMINAL - DAY` and `EXT. FERRY TERMINAL - NIGHT` group together; `INT. FERRY - WHEELHOUSE - DAY` remains distinct from `INT. FERRY - ENGINE ROOM - DAY`. Test recognised compound prefixes, hyphenated place names, missing or unfamiliar times, spacing, canonical accents, a blank heading and no scenes. Show a consistent tie order. Counts including unclassified scenes reconcile with total scenes.

- [ ] T267 — Compare scene lengths across drafts
  - Depends on: T264. Files: overview modules, `src/core/{comparison,scene-matches}.ts`, `src/ui/{writing-window,draft-comparison}.ts`; `comparison`, `writing-window` and overview suites. Reuse Compare with's source direction and matching decisions, not a second heuristic.
  - Done when: selecting a baseline shows its name, both lengths and signed current-minus-baseline changes for matched scenes. Verify growth, cuts, unchanged and moved scenes, repeated headings, ambiguous groups, additions and removals. Only compute a comparison on request. An only draft, missing baseline, read error, cancellation or delayed result doesn't lose the current overview or mutate either draft.

- [ ] M35-review — Check overview consistency and retire the plan
  - Range: parent of the first T263 commit through HEAD. Reconcile overview totals, scene boundaries, speaker identity, revision pairing and page counts against Scenes, Dialogue, Compare with and PDF after an edit, Undo and draft switch. Check keyboard access, narrow windows, long-script responsiveness and that opening and closing the view writes no script data. No analysis should run on the normal typing path.
  - Confirm no earlier open or blocked task remains. Finish the documentation and retirement steps above only when every outcome has shipped.
