# Tasks: Tir redesign

[Brief](brief.md) for behaviour, [redesign notes](redesign/README.md) and [design system](redesign/design-system.md) for appearance, [checklist](redesign/functionality-checklist.md) for acceptance. The [study](redesign/review.html) shows sample states.

## Status

- Next: T187
- Last done: M17-review (`31afad5`)
- Last review: `31afad5`

## Rules for UI tasks

- Preserve copy, keys, focus and Escape order, refusals, stored data and page breaks unless the task names a change. Follow [refactoring](refactoring.md) for moves.
- **Before editing**, capture the named [trial flows](development.md#before-and-after-a-refactor) with `--pictures`, or choose the flow for the affected area. Repeat afterwards from the same pristine copy. For CSS or markup, also run each with `--light` under a separate name. Compare like themes only: every step records `settings.json`.
- **Compare** with `mise run trial diff <before> <after>`. Restyles can change `page.txt` and `picture.png`, never `files/` or `history.txt`. Use a [one-off driver](development.md#extending-a-trial) for toasts and open dialogs the flows miss.
- **Measure in WebKitGTK.** Compare bounds and computed colours with the study at matching widths in both themes. Sample pixels for selection and Find highlights: [paint can differ](findings.md#selection-and-input).
- Don't port study code. Reuse Tir's builders, command and key records and messages. Check `tools/` for selectors and text affected by markup or copy changes. Update drivers, study and docs in the same commit.
- Record trial coverage under the relevant [checklist](redesign/functionality-checklist.md) line, not in Status.

## Checked, don't redo

- The [palette](redesign/design-system.md#palette) contrast ratios were measured in the study in both themes.
- The study's header never overlaps from 1440 to 720 px with a 55-character project name and a 26-character draft name; the centre group stays at the same position for any names.

## M18 — Compose from a bar button

- [ ] T187 — A longer Compose sequence begun on a bar button leaves no stray text
  - Spec: [Elements and keys](brief.md#elements-and-keys), [known limits](brief.md#known-limits-and-verification-gaps), [WebKitGTK key events](findings.md#selection-and-input)
  - Files: `src/ui/desk.ts`, `src/ui/key-records.ts`, `src/ui/desk.test.ts`, [checklist](redesign/functionality-checklist.md)
  - Problem: in the kit's Salt Line, press Ctrl+End, F6 to Scenes, then `driver.key("Multi_key", "minus", "minus", "minus")`. The script gains `-`, where starting in the script gives `—`. WebKitGTK sends bare keys after Compose on a button. Desk drops exactly two, so the third can replace a selection.
  - Change: keep the whole sequence out without swallowing the next ordinary letter after a shorter sequence. Don't increase the fixed count or assume a typing speed. If the sequence boundary cannot be determined, ask the writer before changing the key rule.
  - Done when: a regression test covers both lengths; in WebKitGTK from Scenes at a caret and over a range, the three hyphens, `Multi_key quotedbl u` and `dead_acute e` return focus to the script without changing text, selection or undo history, and the next ordinary letter lands once. All three still compose in the script. Record the results in the checklist and retire the limit.

- [ ] M18-review — Review M18
