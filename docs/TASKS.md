# Tasks: Tir after V1

[Brief](brief.md) for current behaviour and [planned changes](brief.md#planned-changes) for the targets. Keep the [design system](redesign/design-system.md); the [study](redesign/review.html) shows sample states.

## Status

- Next: T194
- Last done: M20-review (`2d9a43e`)
- Last review: `2d9a43e`
- Next session: T194 is in progress. Read back with unpdf, a Tir PDF gives one text item per word and the title in capitals.

## Working through the list

- Use `implement` for **Next**. One task per session by default. Read its milestone, linked sections and the applicable rules below. The task's part of the planned behaviour supersedes the current brief only for that change.
- At an **outline**, use `to-tasks` to detail just that milestone first, then implement its first task. Preserve IDs, order and acceptance cases. Split if necessary using fresh IDs above the highest ever assigned. File groups below are starting points, not boundaries.
- When a task ships, update current behaviour, user instructions and superseded limits. Retire a planned section once all its tasks ship and retarget links to the current section. Remove the task, advance Next to the next unchecked item (including reviews), set Last done with the commit, and replace the session note. Keep this list for open work only.
- Each `M…-review` uses `review-changes` from **Last review** through HEAD. Check the whole flow against the brief, cross-task interactions, test gaps and docs. Fix small findings, queue larger ones, run `mise run check` per [project checks](../AGENTS.md#checks), then advance Last review to the reviewed commit.

## Rules for UI tasks

- Preserve copy, keys, focus and Escape order, refusals, stored data and page breaks unless the task names a change. Follow [refactoring](refactoring.md) for moves.
- **Before editing**, capture the named [trial flows](development.md#before-and-after-a-refactor) with `--pictures`, or choose the flow for the affected area. Repeat afterwards from the same pristine copy. For CSS or markup, also run each with `--light` under a separate name. Compare like themes only: every step records `settings.json`.
- **Compare** with `mise run trial diff <before> <after>`. Account for intended differences, particularly under `files/` and in `history.txt`. Use a [one-off driver](development.md#extending-a-trial) for cases the flows miss.
- **Measure in WebKitGTK.** Compare bounds and computed colours with the study at matching widths in both themes. Sample pixels for selection and Find highlights: [paint can differ](findings.md#selection-and-input).
- Don't port study code. Reuse Tir's builders, command and key records and messages. Check `tools/` for selectors and text affected by markup or copy changes. Update drivers, study and docs in the same commit.
- Exercise keyboard and pointer, F6 and Escape, and [both depth-0 selections](development.md#desktop-ui-checks) when selection changes. Guard every route to mutate a pending operation's input. Record native coverage in the [checklist](redesign/functionality-checklist.md), not Status.

## Checked, don't redo

- The [palette](redesign/design-system.md#palette) contrast ratios were measured in the study in both themes.
- The study's header never overlaps from 1440 to 720 px with a 55-character project name and a 26-character draft name; the centre group stays at the same position for any names.
- The writer verified Final Draft. No compatibility verification task is outstanding.

## M21 — Act on export results

Spec: [Export feedback](brief.md#export-feedback), [PDF export](brief.md#pdf-export), [file access](architecture.md#file-access). Trials: `drafts`, `pdf`.

- [ ] T194 — Jump from a PDF refusal to unprintable script text
  - Spec: [Export feedback](brief.md#export-feedback), [PDF export](brief.md#pdf-export), [PDF architecture](architecture.md#pdf)
  - Files: `src/core/{pdf,pdf-preflight,note-list}.ts`, `src/ui/{pdf.worker,pdf-export,drafts,export-menu,writing-window,saving,main}.ts`, `controls.css`, their tests
  - Problem: a refusal reaches the writer as sentences in the native `tell` message. `Misprints` keeps only text, and the worker's error path carries a string.
  - Change: record each listed script note's element and typed range at its first occurrence, from the page line's `start` and the refused cell, never by searching for the word. The worker and the interface-thread fallback answer with bytes or the refusal as data. Show the refusal in Tir's own dialog with the same notes; a note with a place goes there, closing the dialog and selecting that range. Title page and page-foot notes stay text until T195. Going writes nothing; a result whose draft has changed goes nowhere and says so.
  - Done when: core tests give the exact range for a repeated word (the later, refused occurrence), the second line of a wrapped element, a heading shown in capitals and a zero-width character, with the message text and its six-note cap unchanged. Worker and fallback return the same refusal, and nothing is written. In WebKitGTK, choosing a note by keyboard and by pointer selects the occurrence in the focused script; Escape leaves the caret alone. A changed draft selects nothing.

- [ ] T195 — Go from a refusal to title fields and overlong speeches
  - Spec: [Export feedback](brief.md#export-feedback), [PDF export](brief.md#pdf-export), [Title page](brief.md#title-page) · Depends on: T194
  - Files: `src/core/pdf-preflight.ts`, `src/ui/{export-menu,title-page,writing-window}.ts`, their tests
  - Change: on T194's path, give title notes their field and, for an unprintable character, its range; give page-foot notes the speech or element. Off-paper and unprintable title text opens the title page with the field focused and the occurrence selected; overlong dual dialogue selects the first cue of the pair, and text past the foot its element.
  - Done when: tests cover an off-paper field under each title page choice that includes it, an unprintable contact, overlong dual dialogue and text past the foot. In WebKitGTK each note reaches its field or speech by keyboard and pointer, and Escape from the title page returns to the script as before. A result is stale after an edit to the script or title page and after draft replacement. Generic write errors still use the native message.

- [ ] T230 — Go from the PDF options' warnings to the field or finding
  - Spec: [Export feedback](brief.md#export-feedback), [PDF export](brief.md#pdf-export), [Formatting check](brief.md#formatting-check) · Depends on: T195
  - Files: `src/core/{pdf-preflight,formatting-check}.ts`, `src/ui/{export-menu,formatting-check,title-page,writing-window}.ts`, their tests
  - Problem: `titlePageWarnings` returns sentences and the options make the formatting line from a bare count. The warnings are one `role="status"` region rebuilt on each choice, so a screen reader repeats lines that did not change.
  - Change: return the field pairs and finding locations and derive the text from them. A title warning goes to its first named field; the formatting line goes to the first finding in the script, announcing its explanation as F8 does, including one hidden while writing. Going closes the options without exporting. Rebuild only the lines that change.
  - Done when: each warning kind reaches its target by keyboard and pointer in WebKitGTK and writes no file. Changing the choice keeps unchanged lines as the same nodes. Export and Cancel behave as before, and a stale result goes nowhere.

- [ ] T196 — Show the numbered export in its folder
  - Spec: [Export feedback](brief.md#export-feedback), [file access](architecture.md#file-access)
  - Files: `src-tauri/src/{export,lib}.rs`, `src/ui/{ipc,drafts,export-menu,toast,main}.ts`, `src/ui/toast.css` or `desk.css`
  - Change: Rust remembers the file each export actually wrote and reveals only that, never a path from the page. Offer **Show in folder** with the success toast and keep it reachable from the Export menu after the toast goes. Choose the reveal route (the desktop's file manager interface, or the folder through the desktop's handler) and justify any new dependency in the commit.
  - Done when: the second export of each format shows the numbered file. A cancelled Fountain export offers nothing new. A removed file or a missing handler explains itself without calling the export failed. Rust tests cover the remembered target; the script's own files are never opened.

- [ ] T229 — A confirmed draft action never silently does nothing
  - Spec: [Saving and backup](brief.md#saving-and-backup), [exclusion](architecture.md#saving-and-opening)
  - Files: `src/ui/writing-window.ts`, `export-menu.ts`, `draft-menu.ts`, their tests
  - Problem: `draftPlace()` ignores `syncing`, so the draft menu and PDF options open while incoming changes are brought in, and `runDraftAction` then drops the confirmed export or draft change without a word. `closingChanged` dismisses both menus but leaves their dialogs open, with the same result while a close is pending.
  - Change: don't offer what will be dropped: refuse to open, or close, the menus and their dialogs while a catch-up runs or a close is pending.
  - Done when: tests with a catch-up in progress and with a pending close show neither menu nor dialog able to confirm an action that is then dropped. Nothing changes for an idle window.

- [ ] M21-review — Review M21
  - Range: `2d9a43e`..HEAD
  - Check every refusal and warning kind end to end from one draft, stale results, the revealed file after numbered exports and the guards T229 added.

## M22 — Keep and revisit a writing position (outline)

Spec: [Returning to a draft](brief.md#returning-to-a-draft), [Scene jumps](brief.md#scene-jumps), [settings](architecture.md#settings), [identity](architecture.md#library-on-disk). Trials: `drafts`, `projects`, `sidebar`, `sync` as affected.

- [ ] T197 — Restore the insertion point per draft
  - Files: `src/core/{settings,project-file}.ts`, `src/ui/{settings-file,writing-window,editor,launch}.ts`
  - Test two Salt Line drafts at different positions through switches, rename and restart, plus legacy Tide Line, a duplicate and a replaced file. Store no script text. Keep captures off the per-keystroke disk path and flush before close or handover.
- [ ] T198 — Restore the view independently of the caret
  - Files: `src/ui/{viewport,editor,desk,writing-window}.ts` · Depends on: T197
  - Restore the visible line and horizontal pan even with the caret offscreen. Try a changed window size, zoom, project switch and close over the title page. Don't replace live Resume state with a saved approximation.
- [ ] T199 — Filter Scenes by heading or location
  - Files: `src/ui/{sidebar,desk}.ts`, `sidebar.css`, `src/core/script-map.ts`
  - Use an original long fixture with repeated locations, different times and empty headings. Keep original scene/page numbers. Clearing, no matches and Escape leave the draft untouched; a narrow overlay closes on selection.
- [ ] T200 — Go directly to a scene number
  - Files: `src/ui/{sidebar,jump,page-position,key-records,shortcuts}.ts`
  - Use the full script's numbering, not filtered row positions. Check the first, blank and last headings, invalid input and no scenes. Preserve Ctrl+G for pages.
- [ ] T201 — Step to the previous or next scene
  - Files: `src/ui/{sidebar,jump,key-records,shortcuts}.ts`, `src/core/script-map.ts`
  - Provide discoverable non-conflicting keys, including with the sidebar closed. Exercise a preamble, first and last scenes, two headings on one page and typing in a field.
- [ ] T202 — Go back after a jump
  - Files: `src/ui/{jump,viewport,page-position,sidebar,editor}.ts`
  - Return across consecutive scene and page jumps, preserving the prior view. Map through edits or discard invalid targets. Scrolling, cancelled jumps and Back itself must not add stops. Never cross a draft switch or consume Undo.
- [ ] M22-review — Review M22

## M23 — Recover an earlier version (outline)

Spec: [Earlier versions](brief.md#earlier-versions), [saving and backup](brief.md#saving-and-backup), [backup boundaries](architecture.md#backup), [write order](architecture.md#writing-files). Use [temporary libraries and bare remotes](development.md#rust), never the writer's history.

- [ ] T203 — Establish which versions belong to this draft
  - Files: `src-tauri/src/git/{dates,coverage,tree}.rs`, `sync/{moves,format}.rs`, [findings](findings.md)
  - Bounded investigation with original histories: rename, reused path after deletion, legacy identity upgrade, both sides of a merge and missing objects. Record a safe, bounded lookup rule, how uncertain matches are excluded and fixtures to reuse. No changes to recording or sync.
- [ ] T204 — List recorded versions by date in the draft menu
  - Files: `src-tauri/src/{git,library}/`, `lib.rs`, `src/ui/{ipc,draft-menu}.ts` · Depends on: T203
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
  - Files: `src/ui/{projection,sheets,commands}.ts`, `script.css`, `src/core/model.ts`
  - Use the saved break flag, including imported breaks. Explain Ctrl+Enter on hover and by keyboard. Toggle and Undo update the mark; no effect on hits, formatting count, copy or printed output.
- [ ] T209 — Enter and leave a genuinely read-only reading mode
  - Files: `src/ui/{writing-window,desk,editor,clipboard,find-bar}.ts`
  - Protect against typing, cut, paste including middle click, drop, undo, formatting, Replace and commands relayed from bars. Preserve copying and Find. Closing a dialog or finishing a save/sync hold must not accidentally re-enable edits.
- [ ] T210 — Read a clean page at a time
  - Files: `src/ui/{desk,viewport,page-position,sidebar}.ts`, `script.css` · Depends on: T209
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
  - Files: `src/ui/{projects-screen,projects-list}.ts`, `projects-screen.css`
  - Check the featured project, duplicate names, accents, no matches, unreadable entries and clearing while page counts arrive. Preserve keyboard focus and order; don't hide library errors.
- [ ] T215 — Keep the title form usable in a short window
  - Files: `src/ui/title-page.ts`, `title-page.css`, `desk.css`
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
  - Files: `src/ui/{sidebar,desk,viewport}.ts`, `sidebar.css`, `desk.css`, `src/core/settings.ts`
  - Provide bounded keyboard and pointer adjustment and reset. Exercise long headings, a narrow overlay and return, Fit width, restart and drag cancellation. Keep the default 280 px layout.
- [ ] T219 — Establish usable interface text sizes
  - Files: `src/ui/{theme,base,controls,top-bar,status-bar}.css`, `top-bar.ts`, [design system](redesign/design-system.md)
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
