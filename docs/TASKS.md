# Tasks: Tir redesign

Spec: [brief](brief.md) for behaviour, [redesign notes](redesign/README.md) and [design system](redesign/design-system.md) for appearance, [functionality checklist](redesign/functionality-checklist.md) for acceptance. The [study](redesign/review.html) shows every state.

## Status

- Next: T176
- Last done: T175 (`d1d69bb`)
- Last review: `cf8a168`

## Rules for UI tasks

- **Restyle, keep behaviour.** Copy, keys, focus and Escape order, refusals, stored data and page breaks stay as the [brief](brief.md) says unless the task names a change. Follow [refactoring](refactoring.md) for moves.
- **Compare before and after.** What the app looked like before the redesign, and quirks that are not regressions, are in [the redesign baseline](development.md#the-redesign-baseline). Before editing, run the [trial kit](development.md#before-and-after-a-refactor) flow the task names (`mise run trial prepare`, `display start`, `flow <flow> <run>-before --pictures`), and the same flow after. If it names none, use the one listed there for the area, such as `surfaces` for the writing window. `mise run trial diff` may differ in `page.txt` and `picture.png` where the task restyles; any difference under `files/` or in `history.txt` is a regression. For a task that changes CSS or markup, run each flow in both themes under two names, `<run>` and `<run>-light --light`, and compare a light run only with a light run: every step records `settings.json`. For one that changes neither, one theme is enough. `capture` waits for toasts to leave, and `drafts` and `projects` picture their dialogs only after they close, so check toasts and open dialogs with a one-off driver (see [extending a trial](development.md#extending-a-trial)).
- **Tools follow markup.** The kit's [flows](../tools/trial/flows/), `tools/editor-checking.ts` and the editor tools drive the app by selector and by visible text, such as `#element-picker`, `.draft-menu` and the status's `data-saved` and tooltip. Search `tools/` for every id, class and label the task changes, and update them in the same commit.
- T151 to T153 also name finished tooling tasks from before the redesign. Search redesign commits with `git log 5f4472d.. --grep <ID>`.
- **Measure in WebKitGTK.** Check each "matches the study" item in an [isolated trial](development.md#isolated-native-trial) in both themes: element bounds and computed colours from the page, beside the study at the same width with [compareWithStudy](development.md#comparing-with-the-study). For the selection and find highlights, also sample the picture's pixels: WebKit can paint them differently from their computed style ([findings](findings.md#selection-and-input)). Chromium and the study show composition only.
- **Do not port study code.** Its pagination, CSS zoom, sample data, ID selectors and `innerHTML` are throwaway. Reuse the app's builders, command records, key records and messages.
- When a task changes what the study or these docs show, update them in the same commit.
- When a trial covers a [checklist](redesign/functionality-checklist.md) line, or part of one, write what it checked under that line for T171, not in Status.

## Checked, don't redo

- The palette's contrast ratios in the [design system](redesign/design-system.md#palette) were measured in the study in both themes (2026-12-12).
- The app draws find matches with `.find-hit` or `::highlight(tir-find-hit)` ([script.css](../src/ui/script.css)); `::highlight` accepts only colour, background and text decoration.
- The study's header never overlaps from 1440 to 720 px with a 55-character project name and a 26-character draft name; the centre group stays at the same position for any names.

## M17 — Finish

- [ ] T176 — The text field, the Fork button and the header shown in Focus mode have one rule each
  - Spec: [design system → Supporting views](redesign/design-system.md#supporting-views); [refactoring](refactoring.md) · Found by the M16 review
  - Files: `src/ui/controls.css`, `draft-menu.css`, `draft-menu.ts`, `find-bar.css`, `import-dialogs.css`, `desk.css`, `sync-banner.css`
  - Change: M16 gave four copies of the text field's look the same new values (`.field input, .field textarea` in `controls.css`, `.draft-fork input`, `.find-bar input`, `.import-target select`): keep the shared declarations once, in `controls.css`. `.draft-submit` repeats `.btn.primary`'s fill and hover. `desk.css` and `sync-banner.css` each spell out `body.focus #topbar:is(:focus-within, .revealed, :has(…))`, and T168 had to change both. Keep what each place adds of its own, and mind the order `app.css` imports them in.
  - Done when: each look is written once; a one-off driver reads equal bounds and computed styles before and after, in both themes, for the four fields, Fork at rest and under the pointer, and the Load banner with the header faded and shown in Focus mode; the `surfaces`, `drafts` and `projects` runs show no change under `files/` or in `history.txt`.

- [ ] T177 — Typed keys on a bar's button leave the script alone
  - Spec: [brief → Elements and keys](brief.md#elements-and-keys); [findings → Selection and input](findings.md#selection-and-input) · Found by T175
  - Files: `src/ui/desk.ts` (`deskKey`'s `keepInBar`), `key-records.ts`, `desk.test.ts`; `clipboard.ts` if paste or cut reach the script
  - Change: with the caret in the script and focus on a header, Scenes or status bar button (F6, then Tab), WebKitGTK types a character into the script and Backspace and Delete remove one, with focus still on the button; Ctrl+A brings focus to the script. The rows of the open draft menu and the backup panel's buttons do the same. T175 cancels only the arrow, Page, Home and End keys. Ask the writer first whether these keys should do nothing there, or return to the script and act. Then check Ctrl+V, Ctrl+X and Ctrl+Z with text on the clipboard, a selection and a step to undo: with none they did nothing. Behind the shortcut sheet and the other modal dialogs the arrow, Page, Home and End keys scroll the script; ask whether to stop that too.
  - Done when: in WebKitGTK, with focus on a button in a bar, a menu or the backup panel, no key changes the script's text, selection or focus except as the writer chose; Enter, Space, Tab, Escape and every shortcut in the sheet still work from there; a test covers a bar's button, a menu row and a panel button.

- [ ] T171 — Final review of the redesign
  - Spec: [functionality checklist](redesign/functionality-checklist.md); [desktop checks](development.md#desktop-ui-checks)
  - Files: `docs/redesign/functionality-checklist.md`, `README.md`, `docs/tir-editor.png`, `docs/brief.md`, `tools/trial/study.ts`, `docs/development.md`, `docs/TASKS.md`
  - Change: reconcile every checklist box with the evidence under it, and delete `study.ts` with its section of `development.md`, and the link to it in the rules above, once the last comparison is done. Exercise what is uncovered in the isolated WebKitGTK trial with T151's samples. Ask the writer whether to fix or list as known limits what the M16 trials noted under their lines: at 390 and 520 px wide and 300 px high the title page opens with Title cut off at the status bar; in Focus mode at 390 × 400 px with Replace open the Load banner's foot passes the window's; at 390 × 300 px with Replace open the Find bar goes below the window's foot; F8 announces nothing for a finding.
  - Done when: every checklist box is ticked or listed in the brief's known limits; page starts and PDF output equal T151; captures at 1440, 900 and 720 px in both themes, with long names, a tall library, three-digit page counts and several zoom levels, are measured against the study; a release trial loads fonts and covers; `mise run check` passes; the README's screenshot and text and the brief's Look section describe what shipped.

- [ ] M17-review — Review M17
