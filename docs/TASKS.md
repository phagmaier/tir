# Tasks: Tir after V1

## Status

- Next: [T203](#m23--recover-an-earlier-version)
- Last done: M22-review (`c3ecd0d`)
- Last review: `c3ecd0d`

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
- The study's header never overlaps from 1440 to 720 px with a 55-character project name and a 26-character draft name; the centre group stays at the same position for any names.
- The writer verified Final Draft. No compatibility verification task is outstanding.

## M23 — Recover an earlier version

Spec: [Earlier versions](brief.md#earlier-versions), [saving and backup](brief.md#saving-and-backup), [backup boundaries](architecture.md#backup), [write order](architecture.md#writing-files). Use [temporary libraries and bare remotes](development.md#rust), never the writer's history. Trials: `drafts` and `surfaces` for draft menu changes.

- [ ] T203 — Establish which versions belong to this draft
  - Spec: [Earlier versions](brief.md#earlier-versions), [names aren't identities](architecture.md#library-on-disk), [Git boundary](architecture.md#backup)
  - Files: `src-tauri/src/git/{dates,coverage,tree,runner,config}.rs`, `src-tauri/src/sync/{moves,format}.rs`, `src/core/combine*.ts`, [findings](findings.md)
  - Change: bounded investigation with original histories: rename, reused path after deletion, legacy identity upgrade, both sides of a merge and missing objects. Record a safe, bounded lookup rule, how uncertain matches are excluded and fixtures to reuse. No changes to recording or sync.
  - Done when: findings give the rule with evidence from each named history, the Git behaviour it relies on, measured cost behind its bound, the exclusions and fixtures. Later M23 tasks match it.

- [ ] T231 — Look up a draft's recorded versions
  - Spec: [Earlier versions](brief.md#earlier-versions), [lookup rule](findings.md#lookup-rule), [Git boundary](architecture.md#backup) · Depends on: T203
  - Files: a new `src-tauri/src/git/versions.rs`, `src-tauri/src/git/tree.rs`, `src-tauri/src/sync/{format,moves}.rs` for the shared manifest reader and `anchored`, `src-tauri/src/library/`, `src-tauri/src/lib.rs`, their tests
  - Change: implement steps 1 to 5 of the [lookup rule](findings.md#lookup-rule), with its uncertain limits, as a native command. It takes only the open draft's folder and file, validated as other draft commands validate names, and refuses a draft its manifest on disk doesn't list. It returns dated versions newest first with their limits. Keep each version's commit, path and blob in a session record; a new listing replaces it, and later calls name a version by listing and index, refused once replaced. Accept no revision, object or path from the page. Run outside the library mutex as date queries do. Recording and sync are unchanged.
  - Done when: Rust tests build the [results](findings.md#results)' histories with its fixtures and list exactly its versions and limits: draft and folder renames, the legacy upgrade, reused paths, a merge with a conflict copy and with a split identity, both computers making a project (explicit and legacy), copied folders, a byte match elsewhere, and unrecorded renames, copies and new drafts.
  - Done when: the command refuses an unlisted draft and invalid names, and a second listing makes the first's indices stale. No test fetches, checks out or writes the library.

- [ ] T232 — Bound the version lookup and report incomplete history
  - Spec: [Earlier versions](brief.md#earlier-versions), [lookup rule](findings.md#lookup-rule), [Git boundary](architecture.md#backup) · Depends on: T231
  - Files: T231's module, `src-tauri/src/git/runner.rs`, their tests
  - Change: apply step 3's cap and deadline and step 6's remaining limits: older history not searched, unreadable manifests, shallow boundaries, missing draft bytes and third parents, with could not read for a failed walk, a passed deadline or a refused configuration. No `.git` or an unborn `HEAD` lists none. Set `GIT_GRAFT_FILE=/dev/null` in the [runner](../src-tauri/src/git/runner.rs) for every Git call.
  - Done when: tests with missing draft and manifest blobs, a damaged and a newer-format manifest, a missing tree, a shallow boundary, a grafts file, a cap of a few commits, a failing `log`, no `.git`, an unborn `HEAD` and a refused configuration each give the findings' result. A save completes while Git is held mid-listing, and Git held past a short test deadline gives could not read. Recording, sync and backup tests pass with the runner change.

- [ ] T204 — List recorded versions by date in the draft menu
  - Spec: [Earlier versions](brief.md#earlier-versions), [saving and backup](brief.md#saving-and-backup) · Depends on: T232
  - Files: `src/ui/{ipc,draft-menu,messages,writing-window}.ts`, `src/ui/draft-menu.css`, the [design system](redesign/design-system.md) and study if the menu changes, their tests
  - Change: a draft menu item lists the active draft's versions by date and time, newest first, from T231's command, including offline. The list scrolls; it can hold every version in 10,000 recordings. Say plainly when there are none yet, when history could not be read, and when older history wasn't searched, couldn't be read or couldn't be attributed; never imply that an unlisted version can be recovered. Discard a result that arrives after a draft switch, **Load**, catch-up or close. Show the design before building it.
  - Done when: tests show a list, none yet, could not read and each incomplete ending, and drop a late result after a switch. F6, Tab, pointer and Escape reach and leave the list without changing the menu's Escape order.
  - Done when: in an isolated WebKitGTK trial without network, a draft renamed after several recordings lists versions from before and after the rename, and the `drafts` and `surfaces` flows differ only by the new item.

- [ ] T205 — Preview a version without activating it
  - Spec: [Earlier versions](brief.md#earlier-versions), [the draft file](architecture.md#the-draft-file), [Title page](brief.md#title-page) · Depends on: T204
  - Files: `src/core/draft-file.ts`, `src/ui/{draft-menu,writing-window,title-page,projection,ipc}.ts`, T231's module and `lib.rs` for reading, their tests
  - Change: choosing a listed version reads exactly its recorded blob by session index and shows its script and title page read-only with its date, laid out by the one engine. Refuse unreadable or newer drafts with the reader's reason. Closing the preview, including by Escape, returns to the current draft with its selection, scroll, undo, active draft and save fingerprint unchanged; the preview never saves, records or switches drafts. Show the design before building it.
  - Done when: tests preview versions with title fields, styled text, dual dialogue and forced breaks, and they paginate as a normal open of the same bytes. A damaged and a newer-format version explain and leave the current draft. Escape restores selection, scroll and undo, with no save, `open_draft` fingerprint or active draft change.
  - Done when: in WebKitGTK, keyboard and pointer open and close a preview, and typing or pasting changes nothing in it.

- [ ] T206 — Restore the preview as an independent draft
  - Spec: [Earlier versions](brief.md#earlier-versions), [Terms](brief.md#terms), [writing files](architecture.md#writing-files), [saving and opening](architecture.md#saving-and-opening) · Depends on: T205
  - Files: `src/ui/{drafts,library,saving,writing-window,sync-wiring,draft-menu}.ts`, [recovery instructions](../README.md#recover-an-older-draft), their tests
  - Change: from the preview, restore asks for a name, as Fork does, then saves current edits and publishes the version's script and title page as a new active draft through Fork's path with a fresh identity. The original keeps its bytes, place and history; nothing resets the library or replaces an open edit. If the current draft can't be saved, don't restore. The README offers this first and keeps the separate-library procedure for anything beyond it.
  - Done when: tests restore and reopen the new draft with the same script and title page, a generated Fountain copy and a fresh identity, and editing either draft leaves the other unchanged. The original's version list is unchanged apart from new recordings.
  - Done when: cancelling, a failed current save, a double submit, a project changed elsewhere and a write failure each leave the library as it was or report what was written, with no overwrite. In WebKitGTK the restored draft opens, saves and appears in the draft menu.

- [ ] M23-review — Review M23
  - Range: `c3ecd0d`..HEAD
  - Follow a renamed draft through listing, preview, restore, close and offline reopen; compare original files and history with the expected new-draft writes.

## M24 — Writing and reading passes (outline)

Spec: [Writing and reading](brief.md#writing-and-reading), [Dialogue review](brief.md#dialogue-review), [layout and scrolling](architecture.md#layout-and-scrolling), [keys](architecture.md#keys-and-redraws). Trials: `surfaces`, `sidebar`, `sync`; use the [long-script checks](development.md#measuring-the-editor) for hot paths.

- [ ] T207 — Opt into typewriter scrolling
  - Files: `src/ui/{viewport,editor,desk}.ts`, `src/core/settings.ts`
  - Measure the writing line in normal and Focus mode across zoom, wraps, page boundaries and document ends. Test manual scroll, drag and Find; disabled matches current reveal behaviour.
  - A restored place and **Go back** set their view through `viewport.showFrom` without revealing the caret; keep both views when it is on.
- [ ] T208 — Distinguish a forced break from a natural page turn
  - Files: `src/ui/{projection,sheets,commands}.ts`, `src/ui/script.css`, `src/core/model.ts`
  - Use the saved break flag, including imported breaks. Explain Ctrl+Enter on hover and by keyboard. Toggle and Undo update the mark; no effect on hits, formatting count, copy or printed output.
- [ ] T209 — Enter and leave a genuinely read-only reading mode
  - Files: `src/ui/{writing-window,desk,editor,clipboard,find-bar}.ts`
  - Protect against typing, cut, paste including middle click, drop, undo, formatting, Replace and commands relayed from bars. Preserve copying and Find. Closing a dialog or finishing a save/sync hold must not accidentally re-enable edits.
- [ ] T210 — Read a clean page at a time
  - Files: `src/ui/{desk,viewport,page-position,sidebar}.ts`, `src/ui/script.css` · Depends on: T209
  - Suppress editing marks and offers, not printed continuations. Check both page limits, zoom, scene jumps, visible exit and Escape from Find, including when entering from Focus mode.
- [ ] T211 — Read one character's dialogue in order
  - Files: `src/core/{format,suggestions,script-map}.ts`, `src/ui/{sidebar,projection}.ts`
  - Build an original fixture with extensions, similar names, parentheticals, a split speech and a dual pair. Verify who speaks, the order, scene and page, and a draft with no speech.
- [ ] T212 — Read the surrounding exchange and return from the script
  - Files: `src/ui/{sidebar,jump,writing-window}.ts` · Depends on: T211
  - Reveal nearby action and the other speaker, jump to the right line and return to the same review row. Refresh or invalidate changed results; no stale lines across drafts.
  - The editor's `jump` records a **Go back** stop (Alt+←); `jumpTo` and `selectInScript` don't. Decide which a review-row jump uses and how returning to the row relates to Go back.
- [ ] M24-review — Review M24

## M25 — Library polish and small windows (outline)

Spec: [Projects and small windows](brief.md#projects-and-small-windows), [Projects](brief.md#projects), [measured overflows](brief.md#known-limits-and-verification-gaps). Trials: `drafts`, `projects`, `surfaces`.

- [ ] T213 — Call the action Duplicate draft
  - Files: `src/ui/draft-menu.ts`, `index.html`, `tools/trial/flows/drafts.ts`, [design system](redesign/design-system.md#writing-header)
  - Update visible and accessible copy, confirmations, help, README, study and text-driven checks together. Keep independent title pages, activation, identity and failure semantics. No on-disk rename.
  - Also rename “fork” in the brief's [Terms](brief.md#terms) and [Projects](brief.md#projects) and the checklist's Drafts case, where a fork opens at the start rather than at the original's place.
- [ ] T214 — Find a project by name
  - Files: `src/ui/{projects-screen,projects-list}.ts`, `src/ui/projects-screen.css`
  - Check the featured project, duplicate names, accents, no matches, unreadable entries and clearing while page counts arrive. Preserve keyboard focus and order; don't hide library errors.
- [ ] T215 — Keep the title form usable in a short window
  - Files: `src/ui/title-page.ts`, `src/ui/{title-page,desk}.css`
  - At 390 × 300 and 520 × 300 the Title field opens in view before typing. Reach the final field and return to the script. Check both sides of the two-row breakpoint without losing the preview.
- [ ] T216 — Keep Replace and Load reachable together
  - Files: `src/ui/{find-bar,sync-banner,viewport,desk}.ts` and related styles
  - In Focus mode at 390 × 400 and 390 × 300, use a first-line match, Replace open and incoming work waiting. Reach the match and both tools, preserve the query and Escape order, never load implicitly. Recheck a roomy window.
- [ ] M25-review — Review M25

## M26 — Fit the workspace (outline)

Spec: [Sizing the workspace](brief.md#sizing-the-workspace), [page position](brief.md#page-position), [breakpoints](redesign/design-system.md). Trials: `surfaces`, `sidebar`, `projects`.

- [ ] T217 — Choose 100%, Fit width or Fit page from the zoom value
  - Files: `src/ui/{desk,viewport,page-position}.ts`, `src/core/settings.ts`
  - Test resizing, opening Scenes and manual zoom after fitting. Respect 50–200%, gutters and bar heights. No scrollbar oscillation, change to page starts or offscreen jump.
- [ ] T218 — Resize the docked scene list
  - Files: `src/ui/{sidebar,desk,viewport}.ts`, `src/ui/{sidebar,desk}.css`, `src/core/settings.ts`
  - Provide bounded keyboard and pointer adjustment and reset. Exercise long headings, a narrow overlay and return, Fit width, restart and drag cancellation. Keep the default 280 px layout.
- [ ] T219 — Establish usable interface text sizes
  - Files: `src/ui/{theme,base,controls,top-bar,status-bar}.css`, `src/ui/top-bar.ts`, [design system](redesign/design-system.md)
  - Bounded design trial: measure the current size and larger candidates at 1440, 720 and 390 px with long names, dialogs and menus. Record viable sizes and necessary folds, show consequential changes first. Do not scale the paper.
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
  - Converting between a document position and element and offset is already written separately in `src/ui/editor.ts` (`positionOf`, `pointAt`, `scriptPlace`), `Projection.offsetIn` and `jumpTo`. Share one from `Projection` rather than adding another.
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
- [ ] T225 — Distinguish moved scenes from rewrites
  - Files: comparison path from T224, `src/core/script-map.ts` · Depends on: T224
  - Exercise a pure move, a move with edits, identical repeated headings and ambiguous matches. Show evidence from both drafts, not a guessed pairing or a merge action.
- [ ] T226 — Move one scene as a single undoable edit
  - Files: `src/ui/{sidebar,commands,undo,projection}.ts`, `src/core/script-map.ts`, annotation path from M27
  - Choose a destination by keyboard or pointer. Test first, last, adjacent, empty and duplicate-heading scenes, cancel and a no-op. Verify exact elements and annotations through Undo/Redo, pagination and reopen. Never split a dual pair or move the preamble.
  - `Stops.map` in `src/ui/jump.ts` drops a **Go back** stop whose text is deleted, so a delete-and-insert move loses stops in the moved scene. Decide whether to map them instead.
- [ ] M28-review — Review M28

## M29 — Offline read-aloud (outline)

Spec: [Reading aloud](brief.md#reading-aloud), [file access](architecture.md#file-access), [desktop trials](development.md#isolated-native-trial).

- [ ] T227 — Prove a local speech path on the target desktop
  - Files: `flake.nix`, `src-tauri/Cargo.toml`, [findings](findings.md)
  - Bounded isolated probe, not a production dependency. Demonstrate audible original text offline, interrupt playback and verify shutdown. Record voice availability, packaging, licensing, privacy, process lifetime and missing-engine behaviour. Resolve any new dependency or deployment decision before T228.
- [ ] T228 — Listen from the current position
  - Files: `src/core/{model,format}.ts`, `src/ui/{writing-window,desk,ipc}.ts`, native path from T227 · Depends on: T227
  - Verify speech order, including dual dialogue and a page split; no duplicated continuation or private note. Exercise pause, resume, stop, edits, draft switch, close and unavailable voice. Confirm actual offline playback and no orphan audio or process.
- [ ] M29-review — Review M29
