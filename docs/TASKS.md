# Tasks: Tir redesign

[Brief](brief.md) for behaviour, [redesign notes](redesign/README.md) and [design system](redesign/design-system.md) for appearance, [checklist](redesign/functionality-checklist.md) for acceptance. The [study](redesign/review.html) shows sample states.

## Status

- Next: T188
- Last done: M18-review (`db062b9`)
- Last review: `db062b9`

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

## M19 — Correcting a Compose sequence from a bar button

- [ ] T188 — A key that corrects or cancels a Compose sequence begun on a bar button leaves the script alone
  - Spec: [Elements and keys](brief.md#elements-and-keys), [known limits](brief.md#known-limits-and-verification-gaps), [keys that correct or cancel a sequence](findings.md#selection-and-input)
  - Files: `src/ui/desk.ts`, `src/ui/key-records.ts`, `src/ui/compose-sequences.ts`, `src/ui/desk.test.ts`, [checklist](redesign/functionality-checklist.md)
  - Problem: in the kit's Salt Line, press Ctrl+End, type `abq`, F6 to Scenes, then `driver.key("Multi_key", "minus", "minus", "BackSpace", "minus", "minus")`. The script ends `ab--`, where starting in the script gives `abq—`. `dropTheKeysALostCompositionWasFor` stops at a key that is not text and lets it act; GTK takes Backspace to remove the last key of the sequence and Escape, Enter, Tab and Left to cancel it, each without acting.
  - Change: while keys are being dropped, Backspace is dropped and takes back the last dropped key, so the sequence goes on; with no key to take back, after Compose or a dead key, it is dropped and ends the sequence. Escape, Enter, Tab, Delete and the arrow keys are dropped once and end it. First measure in the script what GTK does with Delete before text, Home, End, the Page keys, F6 and a letter held with Ctrl, and treat each the same way; ask the writer before dropping F6 or a Ctrl shortcut. Leave a second Compose alone: it already composes in the script.
  - Tests to retarget: `ends a longer sequence early at a key that is not text` expects Backspace to reach the script, and `drops nothing once another key or a click comes first` expects F6 to.
  - Done when: unit tests cover Backspace inside a sequence, Backspace straight after Compose and after a dead key, and one cancelling key; in WebKitGTK from Scenes at a caret and over a range, `Multi_key minus minus BackSpace minus minus`, `Multi_key minus BackSpace x minus`, `Multi_key BackSpace`, `dead_acute BackSpace`, and `Multi_key minus minus` followed by each of Return, Tab, Left and Escape leave text, selection and undo history unchanged, and the next ordinary letter lands once. Record the results in the checklist and take the sentence about these keys out of the brief's limit.

- [ ] M19-review — Review M19
