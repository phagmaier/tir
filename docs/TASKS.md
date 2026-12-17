# Tasks: Tir after V1

## Status

- Next: [T229](#m28--rewrite-across-scenes)
- Last done: M28-review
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
- In WebKitGTK, scenes moved by keyboard and by pointer around a dual pair kept a note, bold words and a forced break exactly through Undo, Redo, save and reopen, and the preamble stayed first. Compared with an identical annotated draft, a moved scene read as one **Moved**, and with a word typed in it as **Moved and changed**; no note text showed. Reading, a comparison, a version preview and the title page refused Shift+F10 and right-click, and a comparison chosen while reading ended reading first.

## M28 — Rewrite across scenes

Spec: [Comparing drafts](brief.md#comparing-drafts), [scene matching](architecture.md#comparing-drafts). Trials: `drafts`.

- [ ] T229 — Pair repeated identical scenes without hiding edits or flagging untouched copies
  - Files: `src/core/{scene-matches,comparison}.ts` and their tests, the architecture's scene matching
  - Found in M28-review. Copies with identical text whose counts differ between the drafts never reach rewrite matching. Editing one of two identical scenes, `[MOTEL, ROOM 6, MOTEL]` with the second MOTEL's action edited, shows **Ambiguous match** for the MOTEL scenes 1 and 3 against the unchanged 1, plus the edit as **Added**; T224 showed it as **Changed**. Copies with equal counts pair in order only when each keeps its rank among all matched scenes, so an ambiguous group or a move between them leaves untouched copies ambiguous: duplicating SHED in `[CAR, SHED, CAR]` reports two ambiguities, and `[CAR, PIER, CAR]` → `[PIER, CAR, CAR]` reports one and no move.
  - Pairing equal copies in order regardless doesn't do it: `[C, A, C, D]` → `[A, C, D, C]` then shows both C scenes moved where moving the first C explains the change.
  - Done when: core tests give those four cases the fewest moves, with every candidate shown where the match stays open and an edited copy's words marked where it doesn't; the existing comparison tests pass; and a seeded random check finds every element of both scripts in exactly one change or unchanged.
  - Notes: by the brief's rule that a heading alone doesn't join scenes, a heading-only scene that gains its first action, or whose heading changes, in place shows as a removal and an addition. Keep that unless the same change resolves it.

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
