# Tasks: Tir redesign

[Brief](brief.md) for behaviour, [redesign notes](redesign/README.md) and [design system](redesign/design-system.md) for appearance, [checklist](redesign/functionality-checklist.md) for acceptance. The [study](redesign/review.html) shows sample states.

## Status

- Next: T180
- Last done: T181 (`dcb4e7a`)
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

- [ ] T180 — Find and Go to page open from a bar's button
  - Spec: [brief → Elements and keys](brief.md#elements-and-keys); [architecture → Keys and redraws](architecture.md#keys-and-redraws) · Found by T177
  - Files: `src/ui/desk.ts` (`deskKey`), `find-bar.ts` and `page-position.ts` (both bind their key only as an editor plugin key), `key-records.ts` (`FIND_AND_REPLACE`, `GO_TO_PAGE`), `desk.test.ts`, `docs/brief.md`, `docs/redesign/functionality-checklist.md`
  - Evidence (WebKitGTK, 2026-12-13): with focus on Projects in the header after a click in the script, Ctrl+F and Ctrl+G did nothing, though Find's button and the page position name those keys. F7 from the same button found the next misspelling and focused the script; zoom, Focus mode and the shortcut sheet worked.
  - Change: from a bar's button with nothing open, Ctrl+F and Ctrl+G act as they do in the script. Decide from what the code already does whether an open menu or the backup panel keeps them out as it keeps editing keys; the Find bar's own Ctrl+F already focuses its field. Record F8's behaviour from a button with a finding present.
  - Done when: in WebKitGTK, Ctrl+F on a header, Scenes and status bar button opens Find with focus in its field, and Ctrl+G opens Go to page; both still work in the script and Ctrl+F in the Find bar as before; a test covers a bar's button; the brief names the rule; the checklist records what the trial covered.

- [ ] T182 — Shift+Delete with nothing selected types nothing in a field
  - Spec: [brief → Elements and keys](brief.md#elements-and-keys); [findings → Selection and input](findings.md#selection-and-input) · Found by T181
  - Files: `src/ui/find-bar.ts`, `title-page.ts`, `dialog.ts`, `desk.ts`, the fields' tests, `docs/brief.md`, `docs/findings.md`, `docs/redesign/functionality-checklist.md`
  - Evidence (WebKitGTK, kit display, 2026-12-13): with `ab` typed and the caret after it, Shift+Delete left U+0061 U+0062 U+007F in Find's field and at the end of the title page's Title. T179 stopped this in the script only. Replace inserts its field's value into the script (`find.ts`), past the readers that drop these characters. A title field's one is dropped when the draft is next opened.
  - Change: no key types a control character in any field, such as Find and Replace, Go to page, the title page and draft and project names. Choose one place that covers them all rather than each field. Check what Clear and Alt+Shift+Delete send in a field.
  - Done when: in WebKitGTK, Shift+Delete at a caret in Find's field, a title page field and Rename draft leaves the value unchanged and over a selection still cuts; Replace cannot put a control character into the script; a test fails without the fix; the brief's rule covers fields; findings say what a field received; the checklist records what the trial covered.

- [ ] T171 — Final review of the redesign
  - Spec: [functionality checklist](redesign/functionality-checklist.md); [desktop checks](development.md#desktop-ui-checks); [T151 baseline and expected differences](development.md#the-redesign-baseline)
  - Files: `docs/redesign/functionality-checklist.md`, `README.md`, `docs/tir-editor.png`, `docs/brief.md`, `tools/trial/study.ts`, `docs/development.md`, `docs/TASKS.md`
  - Change: reconcile every checklist box with the evidence under it, and delete `study.ts` with its section of `development.md`, and the link to it in the rules above, once the last comparison is done. Exercise what is uncovered in the isolated WebKitGTK trial with T151's samples. Ask the writer whether to fix or list as known limits what the M16 trials noted under their lines: at 390 and 520 px wide and 300 px high the title page opens with Title cut off at the status bar; in Focus mode at 390 × 400 px with Replace open the Load banner's foot passes the window's; at 390 × 300 px with Replace open the Find bar goes below the window's foot; F8 announces nothing for a finding.
  - Done when: every checklist box is ticked or listed in the brief's known limits; page starts and PDF output equal T151; captures at 1440, 900 and 720 px in both themes, with long names, a tall library, three-digit page counts and several zoom levels, are measured against the study; a release trial loads fonts and covers; `mise run check` passes; the README's screenshot and text and the brief's Look section describe what shipped.

- [ ] M17-review — Review M17
