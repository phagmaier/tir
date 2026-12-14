# Tasks: Tir redesign

[Brief](brief.md) for behaviour, [redesign notes](redesign/README.md) and [design system](redesign/design-system.md) for appearance, [checklist](redesign/functionality-checklist.md) for acceptance. The [study](redesign/review.html) shows sample states.

## Status

- Next: T177
- Last done: T176 (`e62062f`)
- Last review: `cf8a168`

## Rules for UI tasks

- Preserve copy, keys, focus and Escape order, refusals, stored data and page breaks unless the task names a change. Follow [refactoring](refactoring.md) for moves.
- **Before editing**, capture the named [trial flows](development.md#before-and-after-a-refactor) with `--pictures`, or choose the flow for the affected area. Repeat afterwards from the same pristine copy. For CSS or markup, also run each with `--light` under a separate name. Compare like themes only: every step records `settings.json`.
- **Compare** with `mise run trial diff <before> <after>`. Restyles can change `page.txt` and `picture.png`, never `files/` or `history.txt`. Use a [one-off driver](development.md#extending-a-trial) for toasts and open dialogs the flows miss.
- **Measure in WebKitGTK.** Compare bounds and computed colours with the study at matching widths in both themes using [compareWithStudy](development.md#comparing-with-the-study). Sample pixels for selection and Find highlights: [paint can differ](findings.md#selection-and-input).
- Don't port study code. Reuse Tir's builders, command and key records and messages. Check `tools/` for selectors and text affected by markup or copy changes. Update drivers, study and docs in the same commit.
- Record trial coverage under the relevant [checklist](redesign/functionality-checklist.md) line for T171, not in Status.

## Checked, don't redo

- The [palette](redesign/design-system.md#palette) contrast ratios were measured in the study in both themes.
- The study's header never overlaps from 1440 to 720 px with a 55-character project name and a 26-character draft name; the centre group stays at the same position for any names.

## M17 — Finish

- [ ] T177 — Editing keys on a bar's button return to the script; an open menu or the backup panel keeps them out
  - Spec: [brief → Elements and keys](brief.md#elements-and-keys); [findings → Selection and input](findings.md#selection-and-input) · Found by T175
  - Files: `src/ui/desk.ts` (`deskKey`, `key`), `key-records.ts`, `desk.test.ts`, `docs/brief.md`; `clipboard.ts` if paste or cut need routing; `draft-menu.ts`, `export-menu.ts` and `backup-panel.ts` for keys inside an open popup
  - Decided 2026-12-13: the writer left both of T175's questions to the agent. **Don't ask again**; these are the answers.
    - **A bar's button with nothing open** (header, Scenes, status bar, Load banner): a key that edits the script moves focus to the script, then acts there exactly once, so the change shows at the caret. This covers typed characters, Backspace, Delete, Ctrl+A, Ctrl+V, Ctrl+X and the editor's own shortcuts in [command-records.ts](../src/ui/command-records.ts): elements, Bold, Italic, Underline, Centre, dual dialogue, forced page break, Undo, Redo, Ctrl+Backspace and Ctrl+Delete.
    - **Why not "do nothing":** closing a menu puts focus on its button ([popover.ts](../src/ui/popover.ts) `keepScroll`), so a writer who exports by pointer and resumes typing is on a bar's button. Swallowing their words is worse than moving focus.
    - **Inside an open draft or Export menu or the backup panel** (focus on a row or button): the same keys do nothing to the script's text, selection, focus or scroll. The popup owns the keyboard until Escape or a choice closes it.
    - **Unchanged:** Space and Enter press the button. Tab, Escape, F6 and the window's shortcuts (zoom, Focus mode, shortcut sheet, Find and the rest handled outside the editor) work as now. Arrow, Page, Home and End keys keep T175's rule. Fields keep every key. Ctrl+C may go on copying the script's selection: it changes nothing.
  - Change: first record what each key does today from a bar's button with clipboard text, a selection and an undo step, since typing, Backspace and Delete already edit the script without moving focus and Ctrl+A already moves it. Route each key so it is applied once, not natively and again by the editor. Check a dead key or composition begun on the button lands in the script whole or not at all. Update the brief's sentence on keys on a bar's button.
  - Done when: in WebKitGTK, from a header, Scenes and status bar button with nothing open, each key above leaves focus in the script and edits once at the caret or selection (one typed letter, one paste, one undo step); from a draft menu row, an Export menu row and a backup panel button the same keys change nothing in the script; Enter, Space, Tab, Escape, F6, the T175 keys and the window's shortcuts behave as before in both places; a test covers a bar's button, a menu row and a panel button; the brief says what shipped.

- [ ] T178 — Keys never reach the script behind a modal dialog
  - Spec: [brief → Elements and keys](brief.md#elements-and-keys); [findings → Selection and input](findings.md#selection-and-input): behind a modal dialog the keys scrolled the window · Found by T175
  - Files: `src/ui/dialog.ts` (`Dialog`, used by `backup-panel.ts`, `draft-menu.ts`, `export-menu.ts`, `projects-screen.ts` and `shortcuts.ts`), `scroll-by-key.ts`, `key-records.ts` (`movesACaretOrScrolls`), a new `dialog.test.ts`, `docs/brief.md`
  - Decided 2026-12-13 with T177, also left to the agent. **Don't ask again.** While a modal dialog is open, including the shortcut sheet, arrow, Page, Home and End keys never scroll the window or the script behind it. A field, a radio group and a select keep them. Anywhere else in the dialog they scroll the dialog itself when it is taller than its box, as the backup panel does with `scrollByKey`, and otherwise do nothing.
  - Change: handle the keys once in `Dialog` rather than in each owner. Also try typing, Backspace, Delete, Ctrl+A, Ctrl+V, Ctrl+X and Ctrl+Z on a dialog's button with a script caret, clipboard text and an undo step: cancel any that reach the script. Add the rule to the brief.
  - Done when: in WebKitGTK, with the shortcut sheet, rename draft, export options, connect, new project and import dialogs each open and focus on a button, the eight keys alone and with Ctrl or Shift leave `scrollY` and the script's text, selection and focus unchanged; arrows still move in a dialog's field, the import choices and the import target; in a window too short for the shortcut sheet the keys scroll the sheet; no typed or editing key changes the script; a test covers `Dialog` cancelling the keys outside a field and scrolling an overflowing dialog.

- [ ] T171 — Final review of the redesign
  - Spec: [functionality checklist](redesign/functionality-checklist.md); [desktop checks](development.md#desktop-ui-checks); [T151 baseline and expected differences](development.md#the-redesign-baseline)
  - Files: `docs/redesign/functionality-checklist.md`, `README.md`, `docs/tir-editor.png`, `docs/brief.md`, `tools/trial/study.ts`, `docs/development.md`, `docs/TASKS.md`
  - Change: reconcile every checklist box with the evidence under it, and delete `study.ts` with its section of `development.md`, and the link to it in the rules above, once the last comparison is done. Exercise what is uncovered in the isolated WebKitGTK trial with T151's samples. Ask the writer whether to fix or list as known limits what the M16 trials noted under their lines: at 390 and 520 px wide and 300 px high the title page opens with Title cut off at the status bar; in Focus mode at 390 × 400 px with Replace open the Load banner's foot passes the window's; at 390 × 300 px with Replace open the Find bar goes below the window's foot; F8 announces nothing for a finding.
  - Done when: every checklist box is ticked or listed in the brief's known limits; page starts and PDF output equal T151; captures at 1440, 900 and 720 px in both themes, with long names, a tall library, three-digit page counts and several zoom levels, are measured against the study; a release trial loads fonts and covers; `mise run check` passes; the README's screenshot and text and the brief's Look section describe what shipped.

- [ ] M17-review — Review M17
