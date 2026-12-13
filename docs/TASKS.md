# Tasks: Tir redesign

Spec: [brief](brief.md) for behaviour, [redesign notes](redesign/README.md) and [design system](redesign/design-system.md) for appearance, [functionality checklist](redesign/functionality-checklist.md) for acceptance. The [study](redesign/review.html) shows every state.

## Status

- Next: M15-review
- Last done: T173 (`dd2f0a6`)
- Last review: `da69706`
- Notes for the next session: the interface font is bundled Inter; headings keep Newsreader until T167 (title-page form) and T169 (dialogs) restyle them. Projects headings use the `--display` token.
- Since T153 the palette lives in [theme.css](../src/ui/theme.css) under the study's names on `:root[data-theme]` (`data-theme` is on `<html>`, applied by `launch()` as soon as settings are read). Every stylesheet already uses palette tokens; the component tokens there (`--pop-shadow`, `--sheet-shadow`, `--caret`, `--spell`, `--hit*`, `--tip-*`, `--mark-halo`) follow the study's `panels.css`; `--ghost` is one grey for both themes until T168.
- Since T154 no literal colour is left outside `theme.css`. Menus, dialogs, banners, toasts, autocomplete and the finding tooltip share `--pop-shadow`; dialog backdrops use `--backdrop`; static fills inside panels use `--desk`. Fields take the shared `:focus-visible` outline, and placeholders use secondary text (the writer's choice; the connect dialog shows its example address in the help line, not as a placeholder, so an empty field looks empty).
- Since T161 the status bar is a `1fr auto 1fr` grid of `#status-left` (zoom), `#status-pages` and `.status-right`, which holds `#status-work` (formatting count and status) and `#element-picker`. Where the right column needs more than its share, the page controls move left instead of overlapping. From 670 px down it is a flex row, as in the study. The picker stays 118 px wide for every element, and shrinks with an ellipsis from about 520 px down.
- Since T162 the status is one button, `.status`, holding `.status-icon` and `.status-label`, with `data-saved` (the save state, which the tools wait on) and `data-tone` (empty, `warn` or `danger`). `backup.ts` `indicator()` picks glyph, label and tone: Not saved over everything, then a backup problem, then Saving…. The label reserves the width of the one a save swaps in (`data-widest`) and hides from 520 px down. With “Backup paused” beside a three-digit count nothing overlaps at any width; in that worst case the page controls sit left of centre from about 795 px down. The panel's heading icon is secondary, warning or danger, as the design system says; the study's is accent when healthy, for T170 to settle. [Extending a trial](development.md#extending-a-trial) says how to reach Offline, Backup failing, Backup paused and Not saved.
- `popover.ts` `placeAboveOrUnder` opens the fold menus and the backup panel above a control in the window's lower half and under one in the upper half.
- Since T158 [projects-screen.css](../src/ui/projects-screen.css) holds the study's Projects values, with the featured and other projects both `.prow[data-folder]`, opened by `.open`. Its `.open::after` makes the whole card or row clickable, so nothing between it and `.prow` may be positioned, transformed or filtered (`.btn.primary:hover` has a filter).
- Since T163 the header is a grid of `.bar-left`, then `#tools` or, while the title page shows, `#back-to-script`, then `.bar-right`. Labelled controls are `.bar-button` with a `.bar-label`, icon ones `.bar-icon`. The Scenes toggle keeps `aria-pressed`: `aria-expanded="true"` in the header keeps it revealed in focus mode.
- Since T164 the centre group is `.history`, `.tools-rule` and `.formats`: 215 px with the four format buttons, 155 px folded, when the rule goes. [fold-menu.css](../src/ui/fold-menu.css) holds what the Format menu and the element picker share: the `.fold` button's base, `.fold-menu`, its rows and their key caps, which the shortcut sheet's `kbd` shares. [top-bar.css](../src/ui/top-bar.css) and [status-bar.css](../src/ui/status-bar.css) add only each button's own box. A menu row's text starts with its face, so the kit's `clickOn` finds Bold as `"BBold"`.
- Since T165 [export-menu.ts](../src/ui/export-menu.ts) holds the Export button, its menu and the PDF options (`.export-dialog`). It and the Projects row menu share [action-menu.css](../src/ui/action-menu.css), and it and the fold menus share `popover.ts` `placeWithinWindow`, which keeps a menu inside the window and caps its height. Opening Export calls the draft menu's `dismiss`, which also cancels a delete still looking up its backup. The trial flows export through `exportMenu` and `pdfOptions` in [drafts.ts](../tools/trial/flows/drafts.ts).
- Since T166 Scenes docks from 1140 px `innerWidth`. Below that, the toggle opens a temporary overlay. The [breakpoint finding](findings.md#placement-and-text) explains the 12 px difference from the study.
- Since T173 `fitTopBar` drops labels before folding Format. See [measured widths](development.md#scripted-hyprland-check) and [when it refits](architecture.md#keys-and-redraws).
- For both themes, run each flow twice, under two names: `mise run trial flow <flow> <run>` and `mise run trial flow <flow> <run>-light --light`. Every step records `settings.json`, so compare a light run only with a light run. `capture` waits for toasts to leave, and `drafts` and `projects` picture their dialogs only after they close, so check toasts and open dialogs with a one-off driver (see [extending a trial](development.md#extending-a-trial)).

## Rules for every task

- **Restyle, keep behaviour.** Copy, keys, focus and Escape order, refusals, stored data and page breaks stay as the [brief](brief.md) says unless the task names a change. Follow [refactoring](refactoring.md) for moves.
- **Compare before and after.** What the app looked like before the redesign, and quirks that are not regressions, are in [the redesign baseline](development.md#the-redesign-baseline). Before editing, run the [trial kit](development.md#before-and-after-a-refactor) flow the task names (`mise run trial prepare`, `display start`, `flow <flow> <run>-before --pictures`), and the same flow after. If it names none, use the one listed there for the area, such as `surfaces` for the writing window. `mise run trial diff` may differ in `page.txt` and `picture.png` where the task restyles; any difference under `files/` or in `history.txt` is a regression.
- **Tools follow markup.** The kit's [flows](../tools/trial/flows/), `tools/editor-checking.ts` and the editor tools drive the app by selector and by visible text, such as `#element-picker`, `.draft-menu` and the status's `data-saved` and tooltip. Search `tools/` for every id, class and label the task changes, and update them in the same commit.
- T151 to T153 also name finished tooling tasks from before the redesign. Search redesign commits with `git log 5f4472d.. --grep <ID>`.
- **Measure in WebKitGTK.** Check each "matches the study" item in an [isolated trial](development.md#isolated-native-trial) in both themes: element bounds and computed colours from the page, beside the study at the same width with [compareWithStudy](development.md#comparing-with-the-study). For the selection and find highlights, also sample the picture's pixels: WebKit can paint them differently from their computed style ([findings](findings.md#selection-and-input)). Chromium and the study show composition only.
- **Do not port study code.** Its pagination, CSS zoom, sample data, ID selectors and `innerHTML` are throwaway. Reuse the app's builders, command records, key records and messages.
- When a task changes what the study or these docs show, update them in the same commit.
- When a trial covers a [checklist](redesign/functionality-checklist.md) line, or part of one, write what it checked under that line for T171, not in Status.

## Checked, don't redo

- The palette's contrast ratios in the [design system](redesign/design-system.md#palette) were measured in the study in both themes (2026-12-12).
- A no-break space after a hyphen does not stop a line break (UAX 14 LB12a); the scene list needs `white-space: nowrap` on the time of day.
- Exports have no key bindings ([command records](../src/ui/command-records.ts)), so moving them out of the draft menu changes no shortcut.
- The app draws find matches with `.find-hit` or `::highlight(tir-find-hit)` ([script.css](../src/ui/script.css)); `::highlight` accepts only colour, background and text decoration.
- The study's header never overlaps from 1440 to 720 px with a 55-character project name and a 26-character draft name; the centre group stays at the same position for any names.

## M15 — Writing header and desk

- [ ] M15-review — Review M15

## M16 — Supporting interfaces

Each task restyles to the study's view and the [supporting views](redesign/design-system.md#supporting-views), keeps behaviour, and checks both themes, keyboard-only use and a short window.

- [ ] T167 — Title page and shortcut sheet
  - Spec: study `?view=title#writing`, `?view=keys#writing`; [brief → Title page](brief.md#title-page) · Depends on: T154
  - Files: `src/ui/title-page.ts`, `title-page.css`, `shortcuts.ts`, `shortcuts.css`
  - Change: the form's heading takes Inter as in the study. The sheet's key caps take their look from `.fold-item kbd, .shortcuts kbd` in `fold-menu.css`: give the sheet its own rule in `shortcuts.css` if the two come to differ.
  - Done when: fields and preview sit side by side and stack with fields first when narrow; Escape returns to the script and title fields stay out of script history; the sheet lists every binding from the shared records in its groups, opens from the button and Ctrl+/ and returns focus on close; title-page and shortcuts tests pass.

- [ ] T168 — Find bar and writing aids
  - Spec: study `?view=find`, `complete`, `spelling`, `issue` on `#writing`; [brief → Find and replace, Autocomplete, Spell check, Formatting check](brief.md#find-and-replace) · Depends on: T155
  - Files: `src/ui/find-bar.ts`, `find-bar.css`, `list-popup.ts`, `autocomplete.ts`, `autocomplete.css`, `theme.css`, `spelling-menu.ts`, `formatting-check.ts`
  - Change: give the suggestion drawn in the script (`--ghost`) a colour for each theme. One `#a8a8a8` serves both since T153: on dark paper it rose from 3.9:1 to 6.2:1, closer to typed text (11.6:1), and on light paper it is 2.2:1. Show the writer the choice in both themes before settling it, and add it to the design system.
  - Done when: the bar overlays the upper right, expands for Replace and keeps the current match in view without reflowing the page; Replace all is one undo step and Escape returns to the match; suggestions show up to five rows with the key hint and stay on screen near the window's edges; F7 and F8 and their announcements work; the [scripted Hyprland check](development.md#scripted-hyprland-check) passes.

- [ ] T169 — Dialogs, import and toasts
  - Spec: study `?view=import`; [design system → Supporting views](redesign/design-system.md#supporting-views); [brief → Projects](brief.md#projects) · Depends on: T154
  - Files: `src/ui/dialog.ts`, `import-dialogs.ts`, `import-dialogs.css`, `controls.css`, `toast.ts`, `toast.css`, `projects-screen.ts`, `draft-menu.ts`, `export-menu.ts`
  - Change: dialog headings take Inter as in the study's `dialog h2`. Renaming a project renames its folder, and Projects finds the focused row by folder, so focus lands on the first project instead of the renamed one: find the row by project identity, which a rename keeps.
  - Done when: creation, rename, import choice, import report, export options and destructive confirmations are centred and restyled with destructive actions distinct in text and colour; deletion coverage wording and every refusal read as before; export success shows briefly near the bottom; focus returns to the opener; the `projects` and `drafts` runs show no change under `files/` or in `history.txt`.

- [ ] T170 — Backup panel, Load banner and handover
  - Spec: study `?view=backup` with each `?status=`; [brief → Saving and backup, Open an existing backup](brief.md#saving-and-backup) · Depends on: T162
  - Files: `src/ui/backup-panel.ts`, `backup-panel.css`, `backup-wiring.ts`, `sync-banner.ts`, `sync-banner.css`, `handover.ts`
  - Change: restyle the panel, the Load banner and the handover as the study shows them. When backup is healthy the panel's heading icon is secondary in the app, as the design system says, and accent in the study: show the writer both, then make the app, the study and the design system agree. Move `.spin` and its keyframes, which only the panel uses, from `status-bar.css` to `backup-panel.css`.
  - Done when: the panel opens above the footer status and below the Projects header status with both states, last backup, queued work, repository, library and the applicable actions; Back up now, Resume backup, connect, change repository and Review backup behave as before with isolated fixtures; the Load banner appears and leaves with focus handled; the `sync` and `surfaces` runs show no change under `files/` or in `history.txt`; backup-panel, backup-wiring, sync-banner and handover tests pass.

- [ ] T172 — An inaccessible library says so
  - Spec: [brief → Projects](brief.md#projects); [design system → Projects](redesign/design-system.md#projects)
  - Files: `src-tauri/src/library/commands.rs`, `src-tauri/src/sync/mod.rs` and their tests
  - Change: when Tir may not look inside the library folder (`chmod 000`), `attempt` takes the incoming-work journals it cannot look for as unfinished, so Projects gives “Tir must finish bringing in changes…” as the reason. Keep refusing, but say the folder could not be read and why. A journal Tir can see keeps today's wording.
  - Done when: listing a library without permission gives the permission error as its reason; a library with either journal, or with an unreadable `.git`, is still refused before anything is read or written; the Rust tests for `library::` and `backup::` pass.

- [ ] T174 — Keep the writing header usable below 520 px
  - Spec: [design system → Writing header](redesign/design-system.md#writing-header); [brief → Elements and keys, Look](brief.md#elements-and-keys)
  - Files: `src/ui/top-bar.ts`, `top-bar.css`, `desk.css`, `title-page.css`, the study and the design system
  - Change: with the kit's Salt Line at 390 × 700 px, Draft ends at 152 px but Undo starts at 111.5 px, and the theme switch starts at 400.5 px outside the 378 px client area. At 480 px the switch is still clipped. Show the writer a compact layout before changing the approved header. Preserve the draft name, keyboard access and the measured folding order above it.
  - Done when: at 390, 480 and 520 px in both themes, in the script and on the title page, every header action is reachable by pointer and keyboard without overlap or clipping, with short and long names. Opening Scenes, a header menu or Focus mode keeps the page and caret usable. Check the transition up to 720 px with and without a vertical scrollbar.

- [ ] M16-review — Review M16

## M17 — Finish

- [ ] T171 — Final review of the redesign
  - Spec: [functionality checklist](redesign/functionality-checklist.md); [desktop checks](development.md#desktop-ui-checks)
  - Files: `docs/redesign/functionality-checklist.md`, `README.md`, `docs/tir-editor.png`, `docs/brief.md`, `tools/trial/study.ts`, `docs/development.md`, `docs/TASKS.md`
  - Change: reconcile every checklist box with the evidence under it, and delete `study.ts` with its section of `development.md`, and the link to it in the rules above, once the last comparison is done. Exercise what is uncovered in the isolated WebKitGTK trial with T151's samples.
  - Done when: every checklist box is ticked or listed in the brief's known limits; page starts and PDF output equal T151; captures at 1440, 900 and 720 px in both themes, with long names, a tall library, three-digit page counts and several zoom levels, are measured against the study; a release trial loads fonts and covers; `mise run check` passes; the README's screenshot and text and the brief's Look section describe what shipped.

- [ ] M17-review — Review M17
