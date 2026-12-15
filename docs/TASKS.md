# Tasks: Tir after V1

## Status

- Next: [T207](#m24--writing-and-reading-passes)
- Last done: M23-review (`72882f2`)
- Last review: `72882f2`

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

## M24 — Writing and reading passes

Spec: [Writing and reading](brief.md#writing-and-reading), [Dialogue review](brief.md#dialogue-review), [layout and scrolling](architecture.md#layout-and-scrolling), [keys](architecture.md#keys-and-redraws). Trials: `surfaces` for the writing window and header, `sidebar` for Scenes and jumps, `sync` for holds and incoming work, `drafts` and `pdf` for exports; use the [long-script checks](development.md#measuring-the-editor) for hot paths and a [one-off driver](development.md#extending-a-trial) where a task names one: no flow covers reading mode or dialogue review.

- [ ] T207 — Opt into typewriter scrolling
  - Spec: [Writing and reading](brief.md#writing-and-reading), [page position](brief.md#page-position), [layout and scrolling](architecture.md#layout-and-scrolling), [settings](architecture.md#settings)
  - Files: `src/ui/{viewport,editor,desk,key-records,shortcuts}.ts`, `src/core/settings.ts`, `src/ui/desk.css`, their tests
  - Change: Ctrl+Shift+T turns typewriter scrolling on or off from the script or a bar, with a toast saying which. The shortcut sheet lists it; like Centre and page break it has no button. The settings file keeps it per machine, off by default and for older files, with no version change. While on, an edit at the caret (typing, deleting, Enter, Tab, paste, Undo, Redo, an element or format key) scrolls the caret's line to the middle of the usable height: between the bars, or the window in Focus mode. Room on the desk below the last page, never paper, lets the last line get there; near the top of the script the line stays where it is. Scrolling, selection without an edit, Find and Replace, jumps, **Go back** and a reopened place set the view exactly as now. Off, nothing changes.
  - Done when: tests with it on put the caret line within a row of the middle after edits in a wrapped line, across a page boundary, in a dual column and at both ends of the script, in normal and Focus mode at 50%, 100% and 200%. With it off, the current reveal tests pass unchanged.
  - Done when: tests show a manual scroll, a drag selection, Find next, Replace, a scene jump, Go back and a reopened draft each leave the view as they would with it off, until the next edit. The setting survives a restart; an older settings file reads as off.
  - Done when: in WebKitGTK with a scrollbar, the line measures within a row of the middle in normal and Focus mode at 100% and 175%, the suggestion list and spelling menu stay beside the caret after recentring, and no paper shows in the added room. With it off, `surfaces` and `sidebar` are unchanged; an [`editor-timing`](development.md#measuring-the-editor) run with it on stays within a few milliseconds per row of one with it off.
  - Notes: A restored place and **Go back** set their view through `viewport.showFrom` without revealing the caret; keep both views when it is on. ProseMirror marks key and pointer selection changes `scrollIntoView` as well as edits, so `revealCaret` has to tell them apart. Page status reads the last page once scrolled to the bottom: check it with the added room.

- [ ] T208 — Distinguish a forced break from a natural page turn
  - Spec: [Writing and reading](brief.md#writing-and-reading), [Elements and keys](brief.md#elements-and-keys), [Copy and paste](brief.md#copy-and-paste), [palette](redesign/design-system.md#palette), [layout and scrolling](architecture.md#layout-and-scrolling)
  - Files: `src/ui/{projection,sheets,editor,commands,command-records}.ts`, `src/ui/script.css`, `src/core/{model,paginate}.ts`, the design system and study, their tests
  - Change: each page a saved break starts, whether typed, kept from an older draft or imported from FDX or Fountain `===`, shows a quiet mark in its top margin at the text column's left edge, level with the page number. A natural page turn shows none. Hovering the mark, or a collapsed caret in the element that starts the page, shows “Forced page break. Ctrl+Enter at the start of this page removes it.” beside the mark within the margin, with the key label from the page-break command record; the mark's accessible name says the same. It uses secondary text, not the advisory colour, and sits outside the editable root: it is no formatting finding, covers no script text and is never copied or printed. Ctrl+Enter, Undo and Redo add and remove it with the break.
  - Done when: tests show one mark for a typed break, an imported FDX break, Fountain `===`, a break inside a speech and one before a dual pair, and none for a natural page turn, on page 1 or in a version preview. Ctrl+Enter, Undo and Redo add and remove it; the explanation names the key and shows on hover and with the caret in the first element.
  - Done when: the formatting count, F8's stops and copied Fountain, with `===` only at breaks, are unchanged, and the `drafts` and `pdf` flows before and after differ in nothing under `files/Downloads/`.
  - Done when: in WebKitGTK `editor-placement "$trial" --fixture spike --zoom 1` reports no misses with the marks drawn. The mark and its explanation measure inside the top margin, clear of script text, at 50%, 100% and 200% in both themes; `surfaces` differs only by marks where saved breaks start pages.
  - Notes: A saved break always starts a page; on the first element it changes nothing, hence no mark on page 1. The [formatting check](../src/ui/formatting-check.ts) already draws marks in a layer above the editable root, with a tip shown at the caret. `paper()`'s sheets also draw the version preview, so draw these marks from the editor.

- [ ] T209 — Enter and leave a genuinely read-only reading mode
  - Spec: [Writing and reading](brief.md#writing-and-reading), [Look](brief.md#look), [Copy and paste](brief.md#copy-and-paste), [Find and replace](brief.md#find-and-replace), [writing header](redesign/design-system.md#writing-header), [keys and redraws](architecture.md#keys-and-redraws)
  - Files: `src/ui/{writing-window,desk,editor,clipboard,find-bar,drag-selection,key-records,shortcuts,main}.ts`, `index.html`, `src/ui/{desk,top-bar}.css`, the design system and study, their tests
  - Change: Ctrl+Shift+R, or a **Reading mode** button between Find and Focus in the header, enters reading mode, from Focus mode too; both bars show while reading. The editor itself becomes read-only, not a copy in the version preview's separate view, so Find, Scenes, page status and Go back keep acting on it. There is no caret. **Back to writing** with its Esc cap replaces Undo, Redo and the formats, as Back to script does; the element picker hides in its place, Focus mode is unavailable and Find hides its replacement row. Pointer selection, across pages too, Ctrl+A, copy, Find, scene and page jumps and Export work. Every document change is refused at one point while reading, and holds, dialogs and finished saves or syncs leave it read-only. Back to writing, the button, or Esc once inner overlays have closed, leaves: the writing mode, caret, view and undo history return as they were, and the place read last, at the selection if it is in view or else the first line in view, becomes a **Go back** stop. Projects, the title page, a version preview, a draft action, **Load** and a catch-up end reading first; a new script opens in the previous writing mode. Reading never saves or changes the place Tir keeps.
  - Done when: tests try typing, Backspace, Enter, cut, paste by Ctrl+V, Shift+Insert and middle click, drop, Undo, Redo, element and format keys, F7, Replace and Replace all while reading, in the script and relayed from a bar's button: the document, undo history and save fingerprint stay unchanged and nothing saves. Copy gives what it gives in writing.
  - Done when: tests start and finish a save hold, a sync hold, a cancelled close, an export and the shortcut sheet while reading, and it stays read-only; leaving during a hold stays uneditable until the hold ends. Each way out, from normal and Focus mode, restores mode, caret, view and undo, and Alt+← then shows the reading place. Load and a catch-up open an editable script.
  - Done when: in WebKitGTK a one-off driver enters by key and pointer, types, cuts, pastes by Ctrl+V and middle click (`xclip` offering `text/plain;charset=utf-8`), drops text and presses Find's buttons: `files/` and `history.txt` don't change. A cross-page drag selection and a Ctrl+A copy paste correctly once back in writing. The header doesn't overlap from 1440 to 390 px with the study's long names, and `surfaces`, `drafts` and `sync` differ only by the new button.
  - Notes: ProseMirror runs `handleDOMEvents` even in a view that isn't editable; `clipboard.ts`'s `cut` and `paste` now refuse while the view isn't editable (`Fix: …` before T207), so reading mode inherits that guard. `EditorView.focus()` does nothing then, and jumps rely on it. The [version preview](../src/ui/version-preview.ts) shows how a non-editable view keeps a pointer selection ([findings](findings.md#selection-paint-and-dragging)) and takes keys. The header entry under Checked, don't redo assumed five right-hand buttons: measure again, then update it and the design system's collapse widths.

- [ ] T210 — Read a clean page at a time
  - Spec: [Writing and reading](brief.md#writing-and-reading), [page position](brief.md#page-position), [Find and replace](brief.md#find-and-replace), [Formatting check](brief.md#formatting-check), [Spell check](brief.md#spell-check) · Depends on: T208, T209
  - Files: `src/ui/{desk,viewport,page-position,sidebar,spell-check,formatting-check,autocomplete}.ts`, T208's marks, `src/ui/script.css`, their tests
  - Change: while reading, spelling underlines, formatting marks, forced-break marks and any open suggestion or spelling list go, and the formatting count hides in its place; printed `(MORE)`, `(CONT’D)` and page numbers stay, and everything returns on leaving. Page Down and Space go to the next page, Page Up and Shift+Space to the previous, Home and End to the first and last, each putting the page's top just below the header. Where the rest of a page doesn't fit, Page Down first scrolls by the usable height less a row until the page's foot shows, and Page Up likewise. Paging adds no **Go back** stops; scene jumps, Go to Page and the page arrows still do, and paging continues from where they land. Escape in Find returns to reading at the match; the next Escape leaves reading.
  - Done when: tests show the marks, count and lists gone while reading and back after, with continuations and page numbers unchanged.
  - Done when: tests page past both limits at 50%, 100% and 200%, after a scene jump and after Go to Page; at 200% in a 720 px high window every line of a page shows before the next. No step adds a Go back stop.
  - Done when: in WebKitGTK, entered from normal and from Focus mode, page tops sit just below the header at 50%, 100% and 200% in both themes, Back to writing stays visible, Escape from Find keeps reading, and a scene jump from the 1100 px overlay lands with paging continuing from it. `sidebar` and `surfaces` are unchanged outside reading.

- [ ] T211 — Read one character's dialogue in order
  - Spec: [Dialogue review](brief.md#dialogue-review), [Scene sidebar](brief.md#scene-sidebar), [Autocomplete](brief.md#autocomplete), [Formatting check](brief.md#formatting-check), [scene list](redesign/design-system.md#scene-list)
  - Files: a new `src/core/dialogue.ts` built on `src/core/{format,suggestions,script-map,formatting-check}.ts`; `src/ui/{sidebar,projection,development}.ts`, `src/ui/sidebar.css`, `src/core/fixtures/`, the design system and study, their tests
  - Change: the Scenes pane's head offers **Scenes** and **Dialogue**, with Scenes at launch. Dialogue replaces the filter and scene rows with the draft's speakers, most speeches first, each with its count. A speaker is a cue's name before its first parenthesis, ignoring case, canonical differences and the kind of apostrophe, shown in capitals as most often typed; similar names stay apart, and a cue without a name is nobody's. Choosing a speaker lists their speeches in script order below a row back to the speakers, each with its scene number (none before the first heading), starting page, and cue, parentheticals and dialogue in full. A speech runs from its cue through the Parentheticals and Dialogue below it, as the formatting check reads speeches, so neither a page split nor a forced break starts another. Each half of a dual pair belongs to its own speaker and names the other: “dual with JONAH”. Rows come from the script on screen and follow edits after the next paint, as the scene list does; the chosen speaker stays across drafts, as the filter does. Escape in a speaker's speeches goes back to the speakers; the next leaves Scenes as usual. With no speech the view says “No dialogue in this draft”.
  - Done when: core tests on an original fixture, also served as `?fixture=dialogue`, group `(V.O.)`, `(CONT’D)`, `(CONT'D)`, a cue typed in lower case and one with a decomposed accent under one speaker, and keep `MARA`, `MARAH` and `MARA'S VOICE` apart. Parentheticals stay in their speech; a speech split by the page and one with a forced break each count once; each side of a dual pair goes to its speaker; order, scene and page match the projection; a draft with no speech lists no one.
  - Done when: UI tests choose a speaker by keyboard and pointer, follow an edit and a draft switch with no earlier rows, keep the Escape and F6 order, and rebuild after the next paint rather than in the keystroke.
  - Done when: in WebKitGTK the rows match the design system in both themes, docked at 1440 px and in the 390 px overlay, with long speeches wrapping; the `sidebar` flow differs only by the new head.
  - Notes: The speeches are read-only text here; T212 makes them jump.

- [ ] T212 — Read the surrounding exchange and return from the script
  - Spec: [Dialogue review](brief.md#dialogue-review), [page position](brief.md#page-position), [Scene sidebar](brief.md#scene-sidebar), [layout and scrolling](architecture.md#layout-and-scrolling) · Depends on: T211
  - Files: `src/core/dialogue.ts`, `src/ui/{sidebar,jump,editor,writing-window}.ts`, `src/ui/sidebar.css`, the design system and study, their tests
  - Change: a **Context** toggle beside the chosen speaker, kept for the session, shows with each speech the nearest element before and after it in its scene, up to three lines each and with its cue when it is another speaker's, and a dual partner's speech under its note, all in secondary text. Each speech becomes a button that goes through the editor's `jump` to the start of its cue, as a Scenes row goes to its heading: over the title page or a version preview it leaves them first, and it works while reading. The chosen speech becomes the review's current row, marked as the current scene is; F6 and the reopened overlay land on it and the list keeps it in view. **Go back** returns the script to before the jump, as after a Scenes row, and leaves the current row where it is: the script keeps its stops, the review its row. The current row follows its speech through edits, or moves to the next speech if it is deleted, and a row chosen before the list catches up jumps by the speech's mapped position. When another script opens, the review starts at its first speech.
  - Done when: tests show the exchange around a speech, at a scene's first and last element, and a dual pair's partner, with nothing from a neighbouring scene.
  - Done when: tests jump from a row by keyboard and pointer, over the title page and while reading. Each records a Go back stop, Alt+← restores the caret and view, the row stays current, and F6 and the reopened overlay land on it.
  - Done when: tests edit, delete and undo the current speech, type elsewhere, switch drafts, choose **Load** and take a catch-up: rows, the current row and every jump match the script on screen, with no line from an earlier script.
  - Done when: in WebKitGTK at 175% with a sideways scroll, a one-off driver on `?fixture=dialogue` jumps from rows by key and pointer, docked and from the 1100 px overlay, and returns by Alt+← and by F6; `sidebar` and `sync` differ only by the review.
  - Notes: The editor's `jump` records a **Go back** stop (Alt+←); `jumpTo` and `selectInScript` don't. A review row uses `jump` because the brief counts it among the jumps Go back reverses; the way back to the row is the review's own position, independent of Go back.

- [ ] M24-review — Review M24
  - Range: `72882f2`..HEAD
  - With typewriter scrolling on in Focus mode, write at the end of a long draft and add and undo a forced break, then read from Focus mode: page through, Find, jump from a dialogue review row, Go back and leave. Reading and review write nothing: compare files, Git history and undo with the edits alone. Check the planned sections are retired and their links retargeted.

## M25 — Library polish and small windows (outline)

Spec: [Projects and small windows](brief.md#projects-and-small-windows), [Projects](brief.md#projects), [measured overflows](brief.md#known-limits-and-verification-gaps). Trials: `drafts`, `projects`, `surfaces`.

- [ ] T213 — Call the action Duplicate draft
  - Files: `src/ui/draft-menu.ts`, `index.html`, `tools/trial/flows/drafts.ts`, [design system](redesign/design-system.md#writing-header)
  - Update visible and accessible copy, confirmations, help, README, study and text-driven checks together. Keep independent title pages, activation, identity and failure semantics. No on-disk rename.
  - Also rename “fork” in the brief's [Terms](brief.md#terms) and [Projects](brief.md#projects) and the checklist's Drafts case, where a fork opens at the start rather than at the original's place.
  - Fork's and Restore's naming steps share `src/ui/name-field.ts`. Restore's copy deliberately avoids “fork”.
- [ ] T233 — Add an earlier-versions trial flow
  - Files: `tools/trial/flows/`, `tools/trial/{main,commands}.ts`, [development](development.md#extending-a-trial)
  - The kit records neither `list_versions` nor `read_version`; M23's native checks used one-off drivers outside Git. Record versions, rename, list, preview and restore, then close and reopen offline. Capture with `--pictures` and a `--light` run.
  - Offset the [identity counter](development.md#trial-pitfalls) after each relaunch.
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
