# Tasks: Tir redesign

[Brief](brief.md) for behaviour, [redesign notes](redesign/README.md) and [design system](redesign/design-system.md) for appearance, [checklist](redesign/functionality-checklist.md) for acceptance. The [study](redesign/review.html) shows sample states.

## Status

- Next: T171
- Last done: T184 (`5f1dde3`)
- Last review: `cf8a168`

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

## M17 — Finish

- [ ] T171 — Final review of the redesign
  - Spec: [functionality checklist](redesign/functionality-checklist.md); [desktop checks](development.md#desktop-ui-checks); [T151 baseline and expected differences](development.md#the-redesign-baseline)
  - Files: `docs/redesign/functionality-checklist.md`, `README.md`, `docs/tir-editor.png`, `docs/brief.md`, `tools/trial/study.ts`, `docs/development.md`, `docs/TASKS.md`
  - Change: reconcile every checklist box with the evidence under it, and delete `study.ts` with its section of `development.md`, and the link to it in the rules above, once the last comparison is done. Exercise what is uncovered in the isolated WebKitGTK trial with T151's samples. The writer chose on 2026-12-13 to list as known limits in the brief what the M16 trials noted under their lines: at 390 and 520 px wide and 300 px high the title page opens with Title cut off at the status bar; in Focus mode at 390 × 400 px with Replace open the Load banner's foot passes the window's; at 390 × 300 px with Replace open the Find bar goes below the window's foot. They also chose to keep F7 and F8 as T180 found them, acting from a row of an open menu and closing it: say so in the brief beside the rule for Ctrl+F and Ctrl+G.
  - Done when: every checklist box is ticked or listed in the brief's known limits; page starts and PDF output equal T151; captures at 1440, 900 and 720 px in both themes, with long names, a tall library, three-digit page counts and several zoom levels, are measured against the study; a release trial loads fonts and covers; `mise run check` passes; the README's screenshot and text and the brief's Look section describe what shipped.

- [ ] T185 — Zoom buttons show when they can go no further
  - Spec: [status bar](redesign/design-system.md#status-bar); the [study](redesign/study.js) disables Zoom out at 50% and Zoom in at 200%
  - Files: `src/ui/desk.ts`, `src/ui/desk.test.ts`, `src/ui/status-bar.css`, `docs/redesign/functionality-checklist.md`
  - Change: T171 measured Zoom out at 50% and Zoom in at 200% at full opacity where the study's are disabled. Mark the step that cannot go further `aria-disabled` and style it as an unavailable page arrow is, extending `.pg-step[aria-disabled="true"]` in `status-bar.css` to `.zoom-step`. Do not set `disabled`: a focused button must keep focus when it reaches the limit. A click on it changes nothing; Ctrl+= and Ctrl+- stay as they are.
  - Done when: a test shows each step marked at its limit and cleared one step in; in WebKitGTK in both themes, at 50% and 200% the marked step has the unavailable page arrow's colour and opacity, hover adds no fill, Tab still reaches it, a focused step keeps focus on reaching its limit, a click on it changes nothing and Ctrl+= and Ctrl+- zoom as before; the checklist's Go to Page line records it; `mise run check` passes.

- [ ] T186 — Page break is refused inside a pair's second speech
  - Blocked: the writer chooses between this and keeping the break there with the brief saying so. T171's report asks.
  - Spec: the brief's [elements and keys](brief.md#elements-and-keys): “A forced break cannot split a pair”
  - Files: `src/ui/dual-dialogue.ts`, `src/ui/dual-dialogue.test.ts`, `docs/brief.md`, `docs/redesign/functionality-checklist.md`
  - Change: T171 found Ctrl+Enter taken in the dialogue of a pair's second speech: the cues stay side by side and that dialogue starts the next page at unpaired dialogue's indent without its cue. `speechAt` ends a speech at a break, and `breakWouldPartSpeechesSideBySide` asks only about the cue after the caret's speech. Refuse it in every element of the second speech, as on its cue. The test's `sideBySide` names pairs by their cues, so it calls this break harmless: compare each speech's elements too. A break already there, from import or an older draft, prints as now and Page break still takes it away.
  - Done when: the test shows Page break refused in every element of a pair but the first cue and still removing a break that is there; in WebKitGTK Ctrl+Enter in the second speech's dialogue and parenthetical changes nothing, as in the first's; the brief's Paired dialogue limit is gone and the checklist's Centre and forced break line records it; `mise run check` passes.

- [ ] M17-review — Review M17
