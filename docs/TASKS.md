# Tasks: Tir after V1

## Status

- Next: [T197](#m22--keep-and-revisit-a-writing-position)
- Last done: M21-review (`02f6067`)
- Last review: `02f6067`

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

## M22 — Keep and revisit a writing position

Spec: [Returning to a draft](brief.md#returning-to-a-draft), [Scene jumps](brief.md#scene-jumps), [settings](architecture.md#settings), [identity](architecture.md#library-on-disk). Trials: `drafts`, `projects`, `sidebar`, `sync` as affected. The trial drafts are one page: use a [one-off driver](development.md#extending-a-trial) with `featureScript` where a task needs scrolling.

- [ ] T197 — Restore the insertion point per draft
  - Spec: [Returning to a draft](brief.md#returning-to-a-draft), [Projects](brief.md#projects), [settings](architecture.md#settings), [identity](architecture.md#library-on-disk)
  - Files: `src/core/{settings,project-file}.ts`, a new core module for places, `src/ui/{settings-file,writing-window,editor,launch,main,handover}.ts`, `src-tauri/src/settings.rs`, their tests
  - Problem: `editor.open` starts every draft at the top, so switching drafts or restarting loses the writer's place.
  - Change: keep a bounded list of places in `settings.json`, most recently left first. Each names the `library` setting, the project and draft identities from `withProjectIdentities`, the folder and file where it was left, and the caret's element, offset and a digest of nearby text, never the text. Note the caret's head, never a selection, when the writer leaves a draft, goes to Projects, the window loses focus, Tir closes or a backup opens; write settings then, never per keystroke. Opening a draft other than the one on screen, and **Load**, place the caret there: exactly where the digest still matches, else where the digest identifies one element, else at the start. Prefer the recorded location; take an identity found elsewhere only when no other folder holds it. Rust's `open_library` drops the list with `project`. Resume of the same draft keeps its live state and undo.
  - Done when: core tests round-trip places, default a damaged or overlong list and find no script text in the file. Restoring gives the exact caret for unchanged text, the moved element after an earlier insertion, and the start for an edited caret element, an ambiguous digest, another `library` setting or identity.
  - Done when: tests switch between two Salt Line drafts left at different positions, then rename one and restart, and each returns to its own place. Legacy Tide Line keeps its place through its rename to v2. A fork and a project folder copied outside Tir don't take the original's place. A file replaced by incoming changes or **Load** follows the digest rule.
  - Done when: restoring writes no draft, edit date or backup change; close and handover wait for the place's settings write. In WebKitGTK, keyboard and pointer switches and a restart show the caret in its element, and typing lands there.

- [ ] T198 — Restore the view independently of the caret
  - Spec: [Returning to a draft](brief.md#returning-to-a-draft), [Page position](brief.md#page-position), [layout and scrolling](architecture.md#layout-and-scrolling) · Depends on: T197
  - Files: `src/core/settings.ts`, T197's place module, `src/ui/{viewport,editor,desk,writing-window}.ts`, their tests
  - Change: add the view to T197's place: the first fully visible line as element and offset, and the horizontal pan as a share of the overflow. Restore that line to the top of the usable area under the current bars, zoom and window width, then the pan, without revealing the caret. Where T197's rule can't find the line's element, reveal the caret as T197 does. Resume keeps the live view.
  - Done when: tests restore the line and pan with the caret offscreen above and below, after a zoom change and in a narrower window, with the sidebar docked and closed. A draft closed over the title page restores the script's view behind it.
  - Done when: in WebKitGTK with a long draft, switching projects and back and a restart show the same first line within a row and the caret where it was left. Page status follows the view until the caret moves.

- [ ] T199 — Filter Scenes by heading or location
  - Spec: [Scene jumps](brief.md#scene-jumps), [Scene sidebar](brief.md#scene-sidebar)
  - Files: `src/ui/{sidebar,desk}.ts`, `src/ui/sidebar.css`, `src/core/{script-map,fixtures/scripts}.ts`, their tests, the [design system](redesign/design-system.md) and study if the Scenes head changes
  - Change: a filter in the Scenes head matches the displayed heading, location and time of day included, ignoring case and canonical differences. Matching rows keep their scene numbers and pages, and choosing one jumps as a row does now. The caret stays put until a choice. Clearing restores every row and current-scene follow; no matches says so. Escape clears a filter before it leaves Scenes as now. Show the design before building it.
  - Done when: tests with an original long fixture of repeated locations, different times and empty headings (`featureScript` has no empty headings) filter by location alone and by time alone, keep original numbers and pages, and show empty headings only when cleared. Clearing, no matches and Escape leave the caret and draft untouched.
  - Done when: in WebKitGTK the field and rows are reachable by F6, Tab and pointer, and a narrow window's overlay closes on choosing a filtered row. The `sidebar` trial differs only by the filter.

- [ ] T200 — Go directly to a scene number
  - Spec: [Scene jumps](brief.md#scene-jumps), [Page position](brief.md#page-position)
  - Files: `src/ui/{sidebar,jump,page-position,key-records,shortcuts}.ts`, their tests
  - Change: accept a scene number from the keyboard with the sidebar closed, and jump to that heading's start as a row does. Numbers are the full script's, never filtered positions. Ctrl+G stays Go to page. Choose the placement and show it before building.
  - Done when: tests reach the first, a blank and the last heading, including with a filter active. Zero, too large, non-numeric input and a script without scenes explain or do nothing without moving the caret. In WebKitGTK it works by keyboard and pointer, and the shortcut sheet lists any new key.

- [ ] T201 — Step to the previous or next scene
  - Spec: [Scene jumps](brief.md#scene-jumps), [Elements and keys](brief.md#elements-and-keys)
  - Files: `src/ui/{sidebar,jump,key-records,shortcuts,desk}.ts`, `src/core/script-map.ts`, their tests
  - Change: keys go to the heading of the previous or next scene from the caret's scene, without wrapping, with the sidebar docked, overlaid or closed. Check that they clash with no key record, ProseMirror's base keymap, WebKitGTK's native caret keys or the Hyprland bindings the trials use. Decide whether Previous inside a scene stops at its own heading first, and record it in the brief. List them in the shortcut sheet.
  - Done when: tests cover a preamble before the first heading, the first and last scenes, two headings on one page and the keys pressed in a field, which leave the script alone. In WebKitGTK they work from the script and from a bar's button as other script keys do.

- [ ] T202 — Go back after a jump
  - Spec: [Scene jumps](brief.md#scene-jumps), [Page position](brief.md#page-position) · Depends on: T198, T200, T201
  - Files: `src/ui/{jump,viewport,page-position,sidebar,editor,key-records,shortcuts}.ts`, their tests
  - Change: before each scene or page jump (scene row, filtered row, scene number, previous or next scene, Go to page and the page arrows) record the caret and T198's view as a bounded list of stops. **Go back** returns to the latest stop and removes it. Map stops through edits and discard any whose text was removed. A draft switch or **Load** clears them. Scrolling, arrows, a cancelled jump, a jump that lands where it started and Go back itself add none; Undo is untouched.
  - Done when: tests go back through three consecutive scene and page jumps in reverse, each restoring its view. An edit before a stop maps it, and deleting its text discards it. Scrolling, arrows, Escape from Go to page and Go back add nothing. A draft switch leaves none, and Undo after Go back undoes the last edit. In WebKitGTK it works by keyboard, and the shortcut sheet lists it.

- [ ] M22-review — Review M22
  - Range: `02f6067`..HEAD
  - Check places through every way a draft opens (launch, Projects, the draft menu, Load, catch-up, rename, fork, delete), stops beside places and filters, and the settings file's size and contents.

## M23 — Recover an earlier version (outline)

Spec: [Earlier versions](brief.md#earlier-versions), [saving and backup](brief.md#saving-and-backup), [backup boundaries](architecture.md#backup), [write order](architecture.md#writing-files). Use [temporary libraries and bare remotes](development.md#rust), never the writer's history.

- [ ] T203 — Establish which versions belong to this draft
  - Files: `src-tauri/src/git/{dates,coverage,tree}.rs`, `src-tauri/src/sync/{moves,format}.rs`, [findings](findings.md)
  - Bounded investigation with original histories: rename, reused path after deletion, legacy identity upgrade, both sides of a merge and missing objects. Record a safe, bounded lookup rule, how uncertain matches are excluded and fixtures to reuse. No changes to recording or sync.
- [ ] T204 — List recorded versions by date in the draft menu
  - Files: `src-tauri/src/{git,library}/`, `src-tauri/src/lib.rs`, `src/ui/{ipc,draft-menu}.ts` · Depends on: T203
  - Read local history without checkout, network or arbitrary revision/path input. Prove the right draft, offline results, no history, incomplete history and read failure. Keep saves responsive; discard late results after a switch.
- [ ] T205 — Preview a version without activating it
  - Files: `src/core/draft-file.ts`, `src/ui/{draft-menu,writing-window,title-page,projection}.ts` · Depends on: T204
  - Read the exact listed revision. Check title fields, styled text, dual dialogue and breaks. Reject unreadable or newer drafts. Escape preserves current selection, scroll, undo, active draft and save fingerprint.
- [ ] T206 — Restore the preview as an independent draft
  - Files: `src/ui/{drafts,library,saving,writing-window,sync-wiring}.ts`, [recovery instructions](../README.md#recover-an-older-draft) · Depends on: T205
  - Use normal new-draft publication with a fresh identity. Verify reopen, generated copy and independence. Exercise cancellation, failed current save, duplicate submit, stale project and write failure. No overwrites, reset or automatic replacement of an open edit.
- [ ] M23-review — Review M23
  - Follow a renamed draft through preview, restore, close and offline reopen; compare original files and history with the expected new-draft writes.

## M24 — Writing and reading passes (outline)

Spec: [Writing and reading](brief.md#writing-and-reading), [Dialogue review](brief.md#dialogue-review), [layout and scrolling](architecture.md#layout-and-scrolling), [keys](architecture.md#keys-and-redraws). Trials: `surfaces`, `sidebar`, `sync`; use the [long-script checks](development.md#measuring-the-editor) for hot paths.

- [ ] T207 — Opt into typewriter scrolling
  - Files: `src/ui/{viewport,editor,desk}.ts`, `src/core/settings.ts`
  - Measure the writing line in normal and Focus mode across zoom, wraps, page boundaries and document ends. Test manual scroll, drag and Find; disabled matches current reveal behaviour.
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
- [ ] M24-review — Review M24

## M25 — Library polish and small windows (outline)

Spec: [Projects and small windows](brief.md#projects-and-small-windows), [Projects](brief.md#projects), [measured overflows](brief.md#known-limits-and-verification-gaps). Trials: `drafts`, `projects`, `surfaces`.

- [ ] T213 — Call the action Duplicate draft
  - Files: `src/ui/draft-menu.ts`, `index.html`, `tools/trial/flows/drafts.ts`, [design system](redesign/design-system.md#writing-header)
  - Update visible and accessible copy, confirmations, help, README, study and text-driven checks together. Keep independent title pages, activation, identity and failure semantics. No on-disk rename.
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
- [ ] T222 — Bookmark and revisit a place
  - Files: `src/ui/{editor,sidebar,jump}.ts`, persistence and validators chosen in T221 · Depends on: T221
  - Add, list, jump and remove, including after edits and reopen. Verify legacy drafts, deletion and Undo, agreed backup semantics, unchanged printed pages and no annotation content in exports.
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
