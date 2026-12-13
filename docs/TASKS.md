# Tasks: Tir redesign

[Brief](brief.md) for behaviour, [redesign notes](redesign/README.md) and [design system](redesign/design-system.md) for appearance, [checklist](redesign/functionality-checklist.md) for acceptance. The [study](redesign/review.html) shows sample states.

## Status

- Next: T176
- Last done: T175 (`d1d69bb`)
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

- [ ] T176 — The text field, the Fork button and the header shown in Focus mode have one rule each
  - Spec: [design system → Supporting views](redesign/design-system.md#supporting-views); [refactoring](refactoring.md) · Found by the M16 review
  - Files: `src/ui/controls.css`, `draft-menu.css`, `draft-menu.ts`, `find-bar.css`, `import-dialogs.css`, `desk.css`, `sync-banner.css`
  - Change: share the field declarations for `.field input, .field textarea`, `.draft-fork input`, `.find-bar input` and `.import-target select` in `controls.css`. `.draft-submit` repeats `.btn.primary`'s fill and hover. `desk.css` and `sync-banner.css` repeat the Focus header reveal condition. Preserve local differences and check `app.css` import order.
  - Done when: each look is written once; a one-off driver reads equal bounds and computed styles before and after, in both themes, for the four fields, Fork at rest and under the pointer, and the Load banner with the header faded and shown in Focus mode; the `surfaces`, `drafts` and `projects` runs show no change under `files/` or in `history.txt`.

- [ ] T177 — Typed keys on a bar's button leave the script alone
  - Spec: [brief → Elements and keys](brief.md#elements-and-keys); [findings → Selection and input](findings.md#selection-and-input) · Found by T175
  - Files: `src/ui/desk.ts` (`deskKey`'s `keepInBar`), `key-records.ts`, `desk.test.ts`; `clipboard.ts` if paste or cut reach the script
  - Change: with a script caret, use F6 then Tab to focus a header, Scenes or status button, a draft menu row or a backup panel button. Typing, Backspace and Delete still edit the script; Ctrl+A returns focus to it. Ask the writer first whether these keys should do nothing there or return to the script and act, and whether to stop arrow, Page, Home and End keys scrolling the script behind modal dialogs including the shortcut sheet. Check Ctrl+V, Ctrl+X and Ctrl+Z with clipboard text, a selection and an undo step: the empty cases did nothing.
  - Done when: in WebKitGTK, with focus on a button in a bar, a menu or the backup panel, no key changes the script's text, selection or focus except as the writer chose; Enter, Space, Tab, Escape and every shortcut in the sheet still work from there; a test covers a bar's button, a menu row and a panel button.

- [ ] T171 — Final review of the redesign
  - Spec: [functionality checklist](redesign/functionality-checklist.md); [desktop checks](development.md#desktop-ui-checks); [T151 baseline and expected differences](development.md#the-redesign-baseline)
  - Files: `docs/redesign/functionality-checklist.md`, `README.md`, `docs/tir-editor.png`, `docs/brief.md`, `tools/trial/study.ts`, `docs/development.md`, `docs/TASKS.md`
  - Change: reconcile every checklist box with the evidence under it, and delete `study.ts` with its section of `development.md`, and the link to it in the rules above, once the last comparison is done. Exercise what is uncovered in the isolated WebKitGTK trial with T151's samples. Ask the writer whether to fix or list as known limits what the M16 trials noted under their lines: at 390 and 520 px wide and 300 px high the title page opens with Title cut off at the status bar; in Focus mode at 390 × 400 px with Replace open the Load banner's foot passes the window's; at 390 × 300 px with Replace open the Find bar goes below the window's foot; F8 announces nothing for a finding.
  - Done when: every checklist box is ticked or listed in the brief's known limits; page starts and PDF output equal T151; captures at 1440, 900 and 720 px in both themes, with long names, a tall library, three-digit page counts and several zoom levels, are measured against the study; a release trial loads fonts and covers; `mise run check` passes; the README's screenshot and text and the brief's Look section describe what shipped.

- [ ] M17-review — Review M17
