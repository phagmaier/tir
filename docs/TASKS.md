# Tasks: Tir redesign

[Brief](brief.md) for behaviour, [redesign notes](redesign/README.md) and [design system](redesign/design-system.md) for appearance, [checklist](redesign/functionality-checklist.md) for acceptance. The [study](redesign/review.html) shows sample states.

## Status

- Next: T178
- Last done: T177 (`7d367ff`)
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

- [ ] T178 — Keys never reach the script behind a modal dialog
  - Spec: [brief → Elements and keys](brief.md#elements-and-keys); [findings → Selection and input](findings.md#selection-and-input): behind a modal dialog the keys scrolled the window · Found by T175
  - Files: `src/ui/dialog.ts` (`Dialog`, used by `backup-panel.ts`, `draft-menu.ts`, `export-menu.ts`, `projects-screen.ts` and `shortcuts.ts`), `scroll-by-key.ts`, `key-records.ts` (`movesACaretOrScrolls`), `command-records.ts` (`editsTheScriptFromAButton`, T177's list of typed and editing keys, GTK's Shift+Insert and Ctrl+Shift+V included), a new `dialog.test.ts`, `docs/brief.md`
  - From T177: `Desk` handles keys only inside the F6 bars, and dialogs sit outside them. On a button, WebKitGTK sends the native action of a typed or editing key to the script's selection, so cancel the `keydown`. A dead key or Compose there reports `key` “Dead” or “Compose” and composes nothing. To check a key, press it with `driver.key` (`xdotool` names such as `ctrl+shift+v`, `dead_acute`, `Multi_key`) and compare the script's `doc.toJSON()`, selection, `document.activeElement` and `scrollY` before and after.
  - Decided 2026-12-13 with T177, also left to the agent. **Don't ask again.** While a modal dialog is open, including the shortcut sheet, arrow, Page, Home and End keys never scroll the window or the script behind it. A field, a radio group and a select keep them. Anywhere else in the dialog they scroll the dialog itself when it is taller than its box, as the backup panel does with `scrollByKey`, and otherwise do nothing.
  - Change: handle the keys once in `Dialog` rather than in each owner. Also try typing, Backspace, Delete, Ctrl+A, Ctrl+V, Ctrl+X and Ctrl+Z on a dialog's button with a script caret, clipboard text and an undo step: cancel any that reach the script. Add the rule to the brief.
  - Done when: in WebKitGTK, with the shortcut sheet, rename draft, export options, connect, new project and import dialogs each open and focus on a button, the eight keys alone and with Ctrl or Shift leave `scrollY` and the script's text, selection and focus unchanged; arrows still move in a dialog's field, the import choices and the import target; in a window too short for the shortcut sheet the keys scroll the sheet; no typed or editing key changes the script; a test covers `Dialog` cancelling the keys outside a field and scrolling an overflowing dialog.

- [ ] T179 — Shift+Delete with nothing selected types nothing
  - Spec: [brief → Elements and keys](brief.md#elements-and-keys); [findings → Selection and input](findings.md#selection-and-input) · Found by T177
  - Files: `src/ui/clipboard.ts` (`put`, `handleTextInput`), `editor.ts` (`directInput`), `command-records.ts` (`screenplayKeys`), `clipboard.test.ts`, `docs/findings.md`
  - Evidence (WebKitGTK, kit display, 2026-12-13): with a caret in the script, Shift+Delete fired `cut` twice, then `keypress` with `key` “Delete” and character code 127, then `beforeinput` `insertText`: the script gained U+007F before the caret, as one undo step. With a range selected it cut once and typed nothing. T177 routes the key from a bar's button to the script, so it does the same there.
  - Change: keep the control character out of the script, where the fix also covers any other key whose `keypress` carries one. Check Shift+Backspace, Ctrl+Insert, Shift+Insert, Insert and Escape at a caret for the same fault, and whether a saved draft or an export can hold U+007F from earlier presses; ask the writer before changing how stored text is read.
  - Done when: in WebKitGTK, Shift+Delete at a caret leaves the script's text and undo steps unchanged and over a range still cuts once; no key in the list above adds a control character; a test fails without the fix; findings say what WebKitGTK sent.

- [ ] T180 — Find and Go to page open from a bar's button
  - Spec: [brief → Elements and keys](brief.md#elements-and-keys); [architecture → Keys and redraws](architecture.md#keys-and-redraws) · Found by T177
  - Files: `src/ui/desk.ts` (`deskKey`), `find-bar.ts` and `page-position.ts` (both bind their key only as an editor plugin key), `key-records.ts` (`FIND_AND_REPLACE`, `GO_TO_PAGE`), `desk.test.ts`, `docs/brief.md`
  - Evidence (WebKitGTK, 2026-12-13): with focus on Projects in the header after a click in the script, Ctrl+F and Ctrl+G did nothing, though Find's button and the page position name those keys. F7 from the same button found the next misspelling and focused the script; zoom, Focus mode and the shortcut sheet worked.
  - Change: from a bar's button with nothing open, Ctrl+F and Ctrl+G act as they do in the script. Decide from what the code already does whether an open menu or the backup panel keeps them out as it keeps editing keys; the Find bar's own Ctrl+F already focuses its field. Record F8's behaviour from a button with a finding present.
  - Done when: in WebKitGTK, Ctrl+F on a header, Scenes and status bar button opens Find with focus in its field, and Ctrl+G opens Go to page; both still work in the script and Ctrl+F in the Find bar as before; a test covers a bar's button; the brief names the rule.

- [ ] T171 — Final review of the redesign
  - Spec: [functionality checklist](redesign/functionality-checklist.md); [desktop checks](development.md#desktop-ui-checks); [T151 baseline and expected differences](development.md#the-redesign-baseline)
  - Files: `docs/redesign/functionality-checklist.md`, `README.md`, `docs/tir-editor.png`, `docs/brief.md`, `tools/trial/study.ts`, `docs/development.md`, `docs/TASKS.md`
  - Change: reconcile every checklist box with the evidence under it, and delete `study.ts` with its section of `development.md`, and the link to it in the rules above, once the last comparison is done. Exercise what is uncovered in the isolated WebKitGTK trial with T151's samples. Ask the writer whether to fix or list as known limits what the M16 trials noted under their lines: at 390 and 520 px wide and 300 px high the title page opens with Title cut off at the status bar; in Focus mode at 390 × 400 px with Replace open the Load banner's foot passes the window's; at 390 × 300 px with Replace open the Find bar goes below the window's foot; F8 announces nothing for a finding.
  - Done when: every checklist box is ticked or listed in the brief's known limits; page starts and PDF output equal T151; captures at 1440, 900 and 720 px in both themes, with long names, a tall library, three-digit page counts and several zoom levels, are measured against the study; a release trial loads fonts and covers; `mise run check` passes; the README's screenshot and text and the brief's Look section describe what shipped.

- [ ] M17-review — Review M17
