# Tasks: Tir redesign

Spec: [brief](brief.md) for behaviour, [redesign notes](redesign/README.md) and [design system](redesign/design-system.md) for appearance, [functionality checklist](redesign/functionality-checklist.md) for acceptance. The [study](redesign/review.html) shows every state.

## Status

- Next: M16-review
- Last done: T174 (`90488a1`)
- Last review: `ecfa920`

## Rules for UI tasks

- **Restyle, keep behaviour.** Copy, keys, focus and Escape order, refusals, stored data and page breaks stay as the [brief](brief.md) says unless the task names a change. Follow [refactoring](refactoring.md) for moves.
- **Compare before and after.** What the app looked like before the redesign, and quirks that are not regressions, are in [the redesign baseline](development.md#the-redesign-baseline). Before editing, run the [trial kit](development.md#before-and-after-a-refactor) flow the task names (`mise run trial prepare`, `display start`, `flow <flow> <run>-before --pictures`), and the same flow after. If it names none, use the one listed there for the area, such as `surfaces` for the writing window. `mise run trial diff` may differ in `page.txt` and `picture.png` where the task restyles; any difference under `files/` or in `history.txt` is a regression. Run each flow in both themes under two names, `<run>` and `<run>-light --light`, and compare a light run only with a light run: every step records `settings.json`. `capture` waits for toasts to leave, and `drafts` and `projects` picture their dialogs only after they close, so check toasts and open dialogs with a one-off driver (see [extending a trial](development.md#extending-a-trial)).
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

## M16 — Supporting interfaces

Each UI task restyles to the study's view and the [supporting views](redesign/design-system.md#supporting-views), keeps behaviour, and checks both themes, keyboard-only use and a short window.

- [ ] M16-review — Review M16

## M17 — Finish

- [ ] T175 — Arrow, Page, Home and End keys on a bar control leave the script alone
  - Spec: [brief → Elements and keys](brief.md#elements-and-keys) · Seen in the T170 and T174 trials, not yet reproduced by a test
  - Files: `src/ui/desk.ts`, `key-records.ts`, `sidebar.ts`, `status-indicator.ts` and their tests; `backup-panel.ts` `scrollByKey` is the panel's own answer
  - Change: after a click in the script, WebKitGTK acts on End or Down pressed on the footer status as if the script had the keys, and focus moves there. End on a scene row in the Scenes overlay moves the caret and closes the overlay. Confirm both first, and find which other bar controls do the same.
  - Done when: in WebKitGTK, with focus on a header, Scenes or status bar control, these keys never move the script's caret, selection or focus, while menus, fields and the scene list keep the keys they handle; a test covers each kind of control.

- [ ] T171 — Final review of the redesign
  - Spec: [functionality checklist](redesign/functionality-checklist.md); [desktop checks](development.md#desktop-ui-checks)
  - Files: `docs/redesign/functionality-checklist.md`, `README.md`, `docs/tir-editor.png`, `docs/brief.md`, `tools/trial/study.ts`, `docs/development.md`, `docs/TASKS.md`
  - Change: reconcile every checklist box with the evidence under it, and delete `study.ts` with its section of `development.md`, and the link to it in the rules above, once the last comparison is done. Exercise what is uncovered in the isolated WebKitGTK trial with T151's samples.
  - Done when: every checklist box is ticked or listed in the brief's known limits; page starts and PDF output equal T151; captures at 1440, 900 and 720 px in both themes, with long names, a tall library, three-digit page counts and several zoom levels, are measured against the study; a release trial loads fonts and covers; `mise run check` passes; the README's screenshot and text and the brief's Look section describe what shipped.

- [ ] M17-review — Review M17
