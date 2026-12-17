# Tasks: Tir after V1

## Status

- Next: [T238](#m26--fit-the-workspace)
- Last done: M25-review (`3ac440c`)
- Last review: `3ac440c`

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

## M26 — Fit the workspace

Spec: [Sizing the workspace](brief.md#sizing-the-workspace), [page position](brief.md#page-position), [widths](redesign/design-system.md), [layout and scrolling](architecture.md#layout-and-scrolling), [settings](architecture.md#settings). Follow the [UI checks](#rules-for-ui-tasks). Trials: `surfaces` for the status bar, header and title page, `sidebar` for Scenes, `sync` for Find beside Load, `projects` for Projects and `versions` for the preview; from T238 these cover M25's short-window cases.

- [ ] T238 — Cover M25's small-window and library cases in trial flows
  - Spec: [trial kit](development.md#before-and-after-a-refactor), [extending a trial](development.md#extending-a-trial), the [Filter projects and Version preview](redesign/functionality-checklist.md#projects-and-drafts) and [Title page and Find](redesign/functionality-checklist.md#navigation-and-writing-aids) cases
  - Files: `tools/trial/flows/{driver,steps,projects,surfaces,sync,versions}.ts`, [development](development.md#before-and-after-a-refactor)
  - Change: M25's native evidence came from one-off drivers outside Git. `projects` adds a project named with a straight apostrophe, filters it as `keeper’s`, then by a name with no match, clears that with Escape, resumes the open project from a filtered list and reopens Projects unfiltered. `sync` keeps Load waiting while Find, with Replace open on a first-line match, shows at 390 × 400 and 390 × 300, in normal and Focus mode, then goes by F6 to Load and Escapes out in order before choosing Load in a roomy window. `surfaces` opens the title page from the Scenes overlay at 390 × 300 and 586 × 300 and tabs from Title into the preview. `versions` drags from the preview's first line to below its foot and holds until the preview reaches its end; `Driver.dragUntil` holds a drag until a page condition is true.
  - Done when: each flow stops with an error if the filter's count, the match, the Replace row, F6's target, the focused title field or preview, or either end of the dragged selection is not as described.
  - Done when: two `--pictures` runs of `projects`, `surfaces`, `sync` and `versions` on unchanged code differ in nothing, in each theme.
  - Notes: One-off drivers to draw on, if `/tmp` still holds them: `/tmp/tir-trial/t235/preview-drag.ts`, `/tmp/tir-trial/t236/{after,export-hold}.ts`, `/tmp/tir-trial/t237/verify.ts` and `/tmp/tir-trial/m25/{title-compose,credit-focus,title-reveal}.ts`.
- [ ] T239 — Scroll a long Load message by keyboard
  - Spec: [Load banner](redesign/design-system.md#supporting-views), [Saving and backup](brief.md#saving-and-backup), [F6 and Escape](brief.md#elements-and-keys) · Trial: `sync`
  - Files: `src/ui/{sync-banner,desk,scroll-by-key}.ts`, `src/ui/sync-banner.css`, their tests, the design system and study
  - Problem: the message scrolls inside 25vh, and inside 4.5em in Focus mode or 2.5em outside it at heights up to 380 px with Find open, but only by pointer: it takes no focus and F6 lands on Load.
  - Change: a message its cap clips becomes one Tab stop just before Load, with the 2 px accent focus outline; Up, Down, Page Up, Page Down, Home and End scroll it as they scroll the backup panel in a short window, and never the script. A message that fits stays out of the Tab order: a stop that does nothing would only slow the way to Load. Clipping is measured again when the message, the window's size, Find or Focus mode changes; if the focused message stops being clipped, focus moves to Load. F6 still lands on Load, so Shift+Tab reaches the message; Escape and other keys act there as they do on Load.
  - Done when: tests show a clipped message joins the Tab order before Load and a fitting one doesn't, across a resize that clips and then unclips it with the message focused; its keys reach both ends without moving the script; F6 lands on Load and Escape returns to the script.
  - Done when: in WebKitGTK, with a 60-character draft name at 390 × 300 and 390 × 400, with Find open and closed, in normal and Focus mode and in both themes, keys reach the message's last line and focus is visible; `sync` differs only by the message's tab stop where it is clipped.
- [ ] T217 — Choose 100%, Fit width or Fit page from the zoom value
  - Spec: [Sizing the workspace](brief.md#sizing-the-workspace), [page position](brief.md#page-position), [status bar](redesign/design-system.md#status-bar), [layout and scrolling](architecture.md#layout-and-scrolling), [settings](architecture.md#settings), [placement](findings.md#placement-and-text) · Trials: `surfaces`, `sidebar`
  - Files: `src/ui/{desk,viewport,editor,find-bar,title-page,fold-menu}.ts`, `src/core/settings.ts`, `src/ui/status-bar.css`, their tests, the design system and study
  - Change: the zoom value becomes a button opening a menu upwards, as the element picker does, with **100%**, **Fit width** and **Fit page**, the current choice checked. It still shows the scale in use; its name and tooltip add a fit (“Zoom 87% · Fit width”). Fit width scales the paper to the desk's width: the window's inner width less a docked Scenes pane, the 16 px gutters and a 12 px scrollbar reserved whether one shows or not. Fit page also fits one sheet between the bars and the 24 px gutters. Neither counts Find's extra desk. A fit rounds down to a whole percent within 50–200% and fits again when the desk changes: on a resize, Scenes docking, undocking or collapsing, Focus mode, reading and the two-row header. The minus and plus steps and their keys leave a fit for the next step below or above the scale in use, and **100%** returns to a fixed 100%. Settings keep the fit beside the zoom; a fit is worked out afresh at launch, and an older file reads as a fixed zoom.
  - Done when: tests fit the width and the page at 1440 × 900, 1140, 720 and 390 px, docked, collapsed, in the overlay, in Focus mode and reading from Focus mode, within 50–200%. A scrollbar showing or not changes no fit. Steps from a fit land on the neighbouring steps. A fit and a fixed zoom survive a restart, and an older settings file reads as fixed.
  - Done when: tests resize under each fit with Find's extra desk in use and with the title page open: the caret's line, or the view's middle, keeps its place as a manual zoom keeps it, pages break where they did and no two scales alternate.
  - Done when: in WebKitGTK the menu works by keyboard and pointer, from F6 too, in both themes; `editor-placement --fixture spike` reports no misses at two fitted scales between steps; title fields pin or stack correctly under each fit; `surfaces` and `sidebar` differ only by the zoom button.
  - Notes: `Viewport.zoomTo` anchors on a visible caret or the usable area's middle, and `editor.setZoom` ignores an unchanged scale. `Desk.set` compares settings field by field: add the fit there. `readSettings` snaps a zoom to `ZOOM_STEPS`, so keep the fit, not its scale. Reserving the scrollbar is what stopped [docking oscillating](findings.md#placement-and-text). If fitted scales miss placements that steps don't, fit to the largest step that fits and record why.
- [ ] T218 — Resize the docked scene list
  - Spec: [Sizing the workspace](brief.md#sizing-the-workspace), [Scene sidebar](brief.md#scene-sidebar), [Dialogue review](brief.md#dialogue-review), [scene list](redesign/design-system.md#scene-list), [settings](architecture.md#settings) · Depends on: T217 · Trial: `sidebar`
  - Files: `src/ui/{desk,sidebar,dialogue-review,viewport}.ts`, `src/ui/{theme,desk,sidebar}.css`, `src/core/settings.ts`, their tests, the design system and study
  - Change: a handle along the docked pane's right edge, 6 px to the pointer and a 2 px accent line on hover, drag and focus, sets its width from 220 to 480 px. It is a focusable `separator` after the list in the pane's Tab order: Left and Right move 16 px, Home and End go to the limits, and Enter or a double click returns to 280 px. Escape during a drag puts the width back. The width is saved on release and kept per machine, 280 px by default. The pane docks while the window leaves room beside it for the paper at 100%, the width plus 860 px, so the default still docks from 1140 px; the handle stops there rather than undock the pane. Otherwise it overlays at the same width, at most the window's less 48 px, with no handle and no effect on the saved width. Fit width fits again as the pane changes.
  - Done when: tests drag and key the width to both limits, reset it by Enter and by double click, cancel a drag with Escape and keep the width across a restart; an older settings file gives 280 px; the overlay opens at the kept width, has no handle and saves nothing.
  - Done when: tests dock and undock at the width plus 860 px with and without a scrollbar and narrow the window across it with the handle focused; Fit width follows a drag and its release; long headings keep two lines and their full name, and Dialogue's rows, back row ellipsis and current-speech stripe follow the width.
  - Done when: in WebKitGTK the handle works by pointer and keyboard in both themes, a drag over the script selects and scrolls nothing, the overlay at 1100 and 390 px returns to the docked width, and `sidebar` differs only by the handle.
  - Notes: `DialogueReview` treats a width of 0 as collapsed and redraws on reopening; the limits keep a resize from passing through 0. `MIN_DOCKED_WINDOW_WIDTH` in `desk.ts` becomes the width plus 860 px.
- [ ] T219 — Establish usable interface text sizes
  - Spec: [Sizing the workspace](brief.md#sizing-the-workspace), the design system's [type](redesign/design-system.md#type), [widths](redesign/design-system.md) and [two rows](redesign/design-system.md#two-rows), [Checked, don't redo](#checked-dont-redo) · Trials: all five above
  - Files: `src/ui/{theme,base,controls,desk,top-bar,status-bar,sidebar,projects-screen,title-page,find-bar,sync-banner}.css`, `src/ui/{top-bar,desk}.ts`, the design system, study and [findings](findings.md#placement-and-text)
  - Change: derive interface type, control heights and bar heights from one scale on the root, so the default renders exactly as now. With a development-only override, measure today's 13 px interface text and 14, 15 and 16 px candidates, the other sizes in proportion, at 1440, 720 and 390 px in both themes: the long names above, every menu and dialog, Projects, Scenes and Dialogue, the title page and Find with Load in short windows. For each record where the header drops labels, folds Format and takes two rows, where Scenes docks, the status label goes, and what clips. Choose the sizes T220 offers and record the rules each needs. The paper, script and title preview keep their size.
  - Done when: `surfaces`, `sidebar`, `projects`, `sync` and `versions` differ in nothing at the default size, in either theme.
  - Done when: findings give each candidate's measured breakpoints and clipping; the design system names the offered sizes and the rules that change with them, and says why any candidate was refused.
  - Notes: Interface sizes today are the 12, 13, 15, 16 and 19 px `--t-*` tokens, 32 px controls, a 52 px header (84 px in two rows) and a 42 px footer, beside many fixed pixel widths. `top-bar.ts` measures names, but two rows at 586 px, labels at 1040 px, docking at 1140 px and the status label at 520 px are fixed window widths. M25 fitted these to today's size: `sync-banner.css`'s rules up to 380 px high (4 px gaps, `--h` fields, 4.5em and 2.5em message caps) and the `.find-bar` there, `title-page.css`'s `.pinned`, and `projects-screen.css`'s 38 px filter, full width at 850 px and below.
- [ ] T220 — Choose and remember interface text size
  - Spec: [Sizing the workspace](brief.md#sizing-the-workspace), [settings](architecture.md#settings), the sizes and rules T219 recorded · Depends on: T217, T219 · Trials: all five above
  - Files: `src/core/settings.ts`, `src/ui/{desk,top-bar,launch}.ts`, T217's zoom menu, T219's styles, their tests, the design system and study
  - Change: below a rule, the zoom value's menu offers **Interface text** with the sizes T219 chose, the current one checked: it sits beside paper zoom but never changes it. A choice applies at once to the whole window, Projects included, and is kept per machine; an older settings file reads as today's size. Paper zoom, page breaks and printing don't change, though a fit fits again when the bars' heights change.
  - Done when: tests choose each size by keyboard and pointer, keep it across a restart and read an older settings file as today's size; the header, docking and status label follow T219's rules at each size.
  - Done when: in WebKitGTK each size, after a restart, holds in Projects, writing, title fields and overlays at 1440, 720 and 390 px in both themes; Find with Replace and Load at 390 × 300 and 390 × 400, the title page at 390 × 300, 586 × 300 and 1440 × 300 at 110%, and Filter projects at 850 px and below stay reachable; script and title-preview metrics are unchanged at a fixed paper zoom.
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
