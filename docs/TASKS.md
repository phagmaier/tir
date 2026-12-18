# Tasks: Tir after V1

## Status

- Next: [T240](#m29--offline-read-aloud)
- Last done: M29-review
- Last review: `249563d`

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

## M29 — Offline read-aloud

Spec: [Reading aloud](brief.md#reading-aloud), [reading mode](brief.md#look), [file access](architecture.md#file-access), [desktop trials](development.md#isolated-native-trial), [speech findings](findings.md#speech).

- [ ] T240 — Fit playback beside Find, Replace and Load in a short window
  - Spec: [Reading aloud](brief.md#reading-aloud), [native cases](redesign/functionality-checklist.md) · Trials: `sync`, `surfaces` and a one-off with speech
  - Files: `src/ui/{read-aloud,sync-banner}.css`, `src/ui/{viewport,find-bar}.ts`, study and design system
  - M29-review, WebKitGTK at 390 × 300, Standard: with an incoming draft, pause playback, open Find and expand Replace. Find spans y=88–162, Load 166–204.5, the match 209–227, playback 184–234 and the status bar starts at 246. Playback covers the match and part of Load. Moving the match alone can't fit it.
  - Done when: the controls remain reachable, the match visible and nothing overlaps at 390 × 300 and 390 × 400 in normal and Focus mode, Standard and Larger, starting playback before and after Find. Include the wrapped speech error, F6, Escape and Load stopping playback. Keep the roomy layout.

- [ ] T241 — Preserve rewrite counts and ambiguity among moved copies
  - Spec: [Comparing drafts](brief.md#comparing-drafts), [scene matching](architecture.md#comparing-drafts) · Files: `src/core/{scene-matches,comparison.test}.ts`
  - M29-review: `settle` counts spare copies, but `link` keeps only undirected membership. The order search can use a rewrite backwards or more often than allocated. Even with the right counts, a balanced mixed group can stay `free` and the final scan guesses which copy was rewritten.
  - Done when: with the existing fixtures, `[motel, flickers, motel]` → `[flickers, motel, flickers]` retains both exact matches and allows just one rewrite, not three changes in place. `[motel, motel, room, car, pier]` → `[room, car, pier, flickers, motel]` shows one **Ambiguous match** for 1, 2 against 4, 5, not two definite moves.
  - Done when: `[A, A, room, B]` → `[Y, Y, room, X]` keeps one each of A→X, B→Y and A→Y, not A→Y twice plus a removal and an addition. Use distinct headings and actions A “Rain hits the window.”, X “Rain hits the window!”, B “A blue sky.”, Y “Rain hits blue sky.”. Cover both directions, keep every candidate where order doesn't decide and retain the seeded coverage check.
