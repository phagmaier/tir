# Tasks: Tir after V1

## Status

- Next: [T224](#m28--rewrite-across-scenes)
- Last done: M27-review
- Last review: `a4f2dfe`

## Working through the list

- Use `implement` for **Next**. One task per session by default. Read its milestone and linked sections. The [brief](brief.md) governs current behaviour; only the task's part of [planned changes](brief.md#planned-changes) supersedes it.
- At an **outline**, use `to-tasks` to detail just that milestone first, then implement its first task. Preserve IDs, order and acceptance cases. Split if necessary using fresh IDs above the highest ever assigned. File groups below are starting points, not boundaries.
- When a task ships, update current behaviour, user instructions and superseded limits. Retire a planned section once all its tasks ship and retarget links; `mise run doc-links` finds any left. Remove the task, advance Next (including reviews) and set **Last done** to the task ID only. Keep only actionable handoff notes.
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
- Tir built before M27 (`37b3894`) refused an annotated draft as newer, both on switching to it and on opening its project, and kept opening and saving format 1 drafts. It backed up a local annotated draft byte for byte. When one arrived from the other computer it paused backup as newer, brought nothing in and pushed nothing more. In M27, divergent annotated edits left the other computer's draft in place and this computer's, with its own note, byte for byte in the conflict copy. No Fountain copy held annotation text. A save that failed while a bookmark was added left the draft as it was, and the retry saved the bookmark.

## M28 — Rewrite across scenes

Spec: [Comparing and moving scenes](brief.md#comparing-and-moving-scenes), [scene sidebar](brief.md#scene-sidebar), [earlier versions](brief.md#earlier-versions) for a read-only view over the script, [private annotations](brief.md#private-annotations), [selection and commands](architecture.md#selection-and-commands). Follow the [UI checks](#rules-for-ui-tasks). Trials: `drafts` for the draft menu, `versions` for the view over the script, `sidebar` for the pane.

- [ ] T224 — Compare two drafts without switching
  - Spec: the above, [saving and opening](architecture.md#saving-and-opening) for draft actions and fingerprints · Trials: `drafts`, `versions`
  - Files: a new comparison module in `src/core/` beside `script-map.ts`, `src/ui/{draft-menu,library,writing-window,version-preview}.ts`, `index.html`, their styles and tests, the design system, study and [checklist](redesign/functionality-checklist.md)
  - Change: the draft menu offers the project's other drafts to compare with the draft on screen, unsaved edits included. Tir reads the other draft without opening it (`read_draft`, not `open_draft`) and covers the script read-only, in the version preview's place, with each passage added, removed or changed between the two scripts in script order: its text from each draft with changed words marked, and its scene and page in each. Text before the first heading is compared as well.
  - Done when: core tests compare an edited, added and removed element and scene, a preamble change, an edit in the second of two scenes with the same heading attributed to that scene, a whole scene removed between scenes with the same heading, identical scripts and an emptied draft.
  - Done when: UI tests show an unsaved edit in the comparison with nothing saved; dismissing the choice or leaving the comparison keeps the caret, scroll, undo and place; an unreadable or newer counterpart is explained and the draft stays; no `open_draft` or `write_project` call, so the open fingerprint and active draft stay; a comparison chosen while reading ends reading first, as a version preview does (`endReading()` in `writing-window.ts`).
  - Done when: in WebKitGTK the comparison works by keyboard and pointer, with F6, Escape and Back to script, in both themes at 1440 and 390 px; `drafts` and `versions` differ from their baselines only by the new menu entry.
- [ ] T225 — Distinguish moved scenes from rewrites
  - Spec: [Comparing and moving scenes](brief.md#comparing-and-moving-scenes) · Depends on: T224 · Trials: `drafts`
  - Files: the comparison module and view from T224, `src/core/script-map.ts`, their tests, the design system and study
  - Change: a whole scene removed in one place and added in another with the same text shows once, as moved, with its scene and page in both drafts. A moved scene that was also edited shows the move and its changed words. Where more than one scene could be the counterpart, as with repeated identical headings, show each candidate from both drafts and say the match is ambiguous instead of pairing them. No merge action.
  - Done when: core tests cover a pure move, a move with edits, two moves past each other, identical repeated headings and two equally good candidates; a removed and an added scene sharing only a heading stay a removal and an addition.
  - Done when: in WebKitGTK moved and ambiguous passages read clearly by keyboard and pointer in both themes at 1440 and 390 px.
- [ ] T226 — Move one scene as a single undoable edit
  - Spec: [Comparing and moving scenes](brief.md#comparing-and-moving-scenes), [scene sidebar](brief.md#scene-sidebar), [private annotations](brief.md#private-annotations) · Trials: `sidebar`, `drafts`
  - Files: `src/ui/{sidebar,commands,undo,projection,jump}.ts`, `src/core/script-map.ts`, the annotation path from M27, their tests, the design system, study and checklist
  - Change: move a scene, from its heading up to the next heading, to before another scene or to the end, choosing the destination by keyboard or pointer from the Scenes pane without dragging. Text before the first heading stays first. One undo step; Redo repeats it.
  - Done when: tests move the first, last, adjacent, empty and duplicate-heading scenes, cancel and a no-op that adds no undo step; elements, emphasis, dual pairs, flags, forced breaks and annotations arrive exactly through Undo, Redo, pagination and reopen; a dual pair is never split and the preamble never moves.
  - Done when: in WebKitGTK by keyboard and pointer, with F6 and Escape, in both themes, at 390 px too; `sidebar` and `drafts` differ only where a scene moved.
  - Notes: Move the scene as a slice: annotation marks then [travel with it](findings.md#annotation-anchoring) through a delete and insert, where mapped positions don't. `Stops.map` in `src/ui/jump.ts` drops a **Go back** stop whose text is deleted, so a delete-and-insert move loses stops in the moved scene. Decide whether to map them instead. The same move sends the dialogue review's current speech on to the speaker's next (`reviewCue`), and its old rows stop answering clicks.
- [ ] M28-review — Review M28
  - Range: `a4f2dfe`..HEAD
  - Compare drafts before and after a move: the moved scene reads as moved, not rewritten. Check a comparison and a move against annotated drafts, the version preview and reading, and that the planned section is retired and its links retargeted.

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
