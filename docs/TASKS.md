# Tasks: writing and revising in Tir

## Status

- Next: T261
- Last done: T260
- Last review: M33 from `6620fd4` through `d611c64`; fixes committed under M33-review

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

## Found outside the plan

Unscheduled; none blocks a task below. Each fix needs its own regression test.

- A heading of spaces labels its scene row and Move scene's choices as text, not “Empty heading”: WebKitGTK names the row “Scene 10:    , page 3”. `sceneLabel` in `sidebar.ts` and `move-scene-dialog.ts` test for an empty heading, not a blank one.
- Hiding the docked Scenes pane by its button while a row has focus [leaves focus on the body](findings.md#focus-and-accessibility) in WebKitGTK, not the script.
- `AGENTS.md` still says no work is planned and that new tasks continue from T248 and M31.

## M34 — Distinguish projects by their covers

Spec: [Distinct project covers](brief.md#distinct-project-covers), [Projects](brief.md#projects), [existing cover design](design.md#covers), [library on disk](architecture.md#library-on-disk), [writing files](architecture.md#writing-files), [combining divergence](architecture.md#combining-divergence). Use `projects` and a private two-clone trial. Cover choice is cosmetic; it must never endanger access to writing.

**Contract (T260).** The writer chose to store a cover only on **Change cover…**. The [brief](brief.md#distinct-project-covers) holds the rules and the [observed matrix](findings.md#covers-and-earlier-readers) the reasons. [cover-contract.test.ts](../src/ui/cover-contract.test.ts) and the `cover` rows of `accepts_only_manifests_in_the_shape_tir_writes` in [validate.rs](../src-tauri/src/sync/validate.rs) pin what holds today: a cover follows the project's identity through every project change and combination, and formats 1 and 2 never hold one. Keep them green as written and extend them. The cases under each task were presented to the writer with T260; a change the writer asks for replaces the case here.

- [ ] T261 — Assign unused covers on project creation and import
  - Depends on: the contract above. Files: `src/core/covers.ts`, `src/ui/{library,cover,projects,projects-list}.ts`; no change to the project file, combination or Rust. Run the contract cases, `covers`, `cover`, `library`, `library-saves`, `projects` and `projects-list`.
  - Rule: `createProject` draws the new project's identity until the cover it gives is one no readable project in the listing shows. Bound the draw: once all eight show, or the bound passes, the last draw stands. Count a format 1 project by its folder's cover and skip unreadable entries.
  - Cases: eight projects made in a fresh library show eight illustrations and the ninth repeats one, with New project and Import mixed and while a filter hides some. With injected identities the first whose cover is free is taken, the draft's identity is fresh and differs, and the manifest written is format 2 with today's keys. Importing a draft into a project, Duplicate draft and Restore as new draft leave the project's identity alone. Making a project writes its own files only. `covers.test.ts`' vectors and the contract suite pass unchanged.
  - Done when: with a fresh library each of the eight illustrations appears once before the ninth project repeats one. Mix creation and imports with filtering active. Reordering, duplicate names, an unreadable entry, legacy identities, missing artwork, adding a draft, reopening, renaming and a backup round trip don't reshuffle covers. No rewrite of unrelated manifests or change to draft bytes. Existing keys and identity fallback vectors remain stable.

- [ ] T262 — Let the writer choose a different bundled cover
  - Depends on: T261. Files: `src/core/{model,covers,project-file,combine-project}.ts`, `src/ui/{library,projects-screen,projects-list,projects,cover,cover-artwork,dialog}.ts`, Projects and cover styles, `src-tauri/src/sync/format.rs` and `src-tauri/src/test_support.rs`; the contract, `project-file`, `combine`, `sync`, `projects-screen`, `projects` and `cover` tests and Rust's `sync::`. `write_project` already replaces a manifest against its old bytes.
  - Storage: `tir-project` 3 is format 2 plus an optional `"cover"` line after `"id"`, holding non-empty text. Write format 3 only while the project holds a cover. Raise `PROJECT_VERSION` in TypeScript and Rust together.
  - Cases:
    - A project without a chosen cover writes today's format 1 or 2 text byte for byte; one with a cover writes format 3 and reads back. `"cover"` in format 1 or 2, on a draft, empty or not text is damaged; format 4 is newer. Rust agrees on each.
    - Confirming writes the project file alone, against the bytes listed. Cancelling or choosing the cover shown writes nothing. A manifest changed since the listing, or a refused write, keeps the old cover and says so.
    - A format 1 project takes its `legacy:` identities as a rename gives them and keeps its drafts' files.
    - The chosen cover survives each change in the contract suite's table, Duplicate draft, Restore as new draft and a later listing, small and large alike.
    - `"cover": "harbour"` opens, shows the identity's cover, stays in the file through a rename or a new draft, and yields to a choice. A cover whose image fails to load leaves Projects and the named choices usable.
    - Combining: a cover chosen here with a draft added or edited there keeps both; chosen there with a rename here keeps both; chosen differently on each keeps this computer's with no clash, copy, lost-rename note or draft write; chosen on one side makes the combined file format 3; a project deleted there and only re-covered here is deleted; two projects made in one folder each keep their stored cover. The planned file passes `check_combination`.
    - On the second clone the thumbnail and large cover match after a fetch, and recorded versions still list for a format 3 project.
    - T261's draw counts stored covers, so re-covering a project frees its identity's illustration.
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
