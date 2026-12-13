# Tasks: Tir redesign

Spec: [brief](brief.md) for behaviour, [redesign notes](redesign/README.md) and [design system](redesign/design-system.md) for appearance, [functionality checklist](redesign/functionality-checklist.md) for acceptance. The [study](redesign/review.html) shows every state.

## Status

- Next: T156
- Last done: M12-review (`89ed94c`)
- Last review: `89ed94c`
- Notes for the next session: the interface font is bundled Inter; headings keep Newsreader until T158 (Projects), T163 (project name), T167 (title-page form) and T169 (dialogs) restyle them, and Adventor is declared but unused until T158. After T160, remind the writer to try the element picker in the status bar with real writing.
- Since T153 the palette lives in [theme.css](../src/ui/theme.css) under the study's names on `:root[data-theme]` (`data-theme` is on `<html>`, applied by `launch()` as soon as settings are read). Every stylesheet already uses palette tokens; the component tokens there (`--pop-shadow`, `--sheet-shadow`, `--caret`, `--spell`, `--hit*`, `--tip-*`, `--mark-halo`) follow the study's `panels.css`; `--ghost` is one grey for both themes until T168. Interim until their tasks: the formatting count is amber (`--warn`) until T162; the Projects “Open” tag shares `--active` with a hovered row until T158.
- Since T154 no literal colour is left outside `theme.css`. Menus, dialogs, banners, toasts, autocomplete and the finding tooltip share `--pop-shadow`; dialog backdrops use `--backdrop`; static fills inside panels use `--desk`. Fields take the shared `:focus-visible` outline, except the page field until T161, and placeholders use secondary text (the writer's choice; the connect dialog shows its example address in the help line, not as a placeholder, so an empty field looks empty).
- T155's trial told a selection, matches, the current match and a misspelling apart on one page in both themes: evidence for that line of the [checklist](redesign/functionality-checklist.md#navigation-and-writing-aids) in T171.
- For both themes, run each flow twice, under two names: `mise run trial flow <flow> <run>` and `mise run trial flow <flow> <run>-light --light`. Every step records `settings.json`, so compare a light run only with a light run. `capture` waits for toasts to leave, and `drafts` and `projects` picture their dialogs only after they close, so check toasts and open dialogs with a one-off driver (see [extending a trial](development.md#extending-a-trial)).

## Rules for every task

- **Restyle, keep behaviour.** Copy, keys, focus and Escape order, refusals, stored data and page breaks stay as the [brief](brief.md) says unless the task names a change. Follow [refactoring](refactoring.md) for moves.
- **Compare before and after.** What the app looked like before the redesign, and quirks that are not regressions, are in [the redesign baseline](development.md#the-redesign-baseline). Before editing, run the [trial kit](development.md#before-and-after-a-refactor) flow the task names (`mise run trial prepare`, `display start`, `flow <flow> <run>-before --pictures`), and the same flow after. If it names none, use the one listed there for the area, such as `surfaces` for the writing window. `mise run trial diff` may differ in `page.txt` and `picture.png` where the task restyles; any difference under `files/` or in `history.txt` is a regression.
- **Tools follow markup.** The kit's [flows](../tools/trial/flows/), `tools/editor-checking.ts` and the editor tools drive the app by selector and by visible text, such as `#elements`, `.draft-menu` and the status label “Backed up”. Search `tools/` for every id, class and label the task changes, and update them in the same commit.
- T151 to T153 also name finished tooling tasks from before the redesign. Search redesign commits with `git log 5f4472d.. --grep <ID>`.
- **Measure in WebKitGTK.** Check each "matches the study" item in an [isolated trial](development.md#isolated-native-trial) in both themes: element bounds and computed colours from the page, compared with the study opened at the same width. For the selection and find highlights, also sample the picture's pixels: WebKit can paint them differently from their computed style ([findings](findings.md#selection-and-input)). Chromium and the study show composition only.
- **Do not port study code.** Its pagination, CSS zoom, sample data, ID selectors and `innerHTML` are throwaway. Reuse the app's builders, command records, key records and messages.
- When a task changes what the study or these docs show, update them in the same commit.

## Checked, don't redo

- The palette's contrast ratios in the [design system](redesign/design-system.md#palette) were measured in the study in both themes (2026-12-12).
- TeX Gyre Adventor Bold and Newsreader have no Cyrillic or Greek (`fc-query` language lists). Inter has both.
- Cover scores in the [test vectors](redesign/README.md#automatic-covers) agree between the study's JavaScript and an independent Python implementation. Over 30,000 identities the choice is even to within a point for three and eight covers, and appending a fourth moved 25%, all to the new cover. The vectors were recomputed in both languages for the eight shipped keys. Plain FNV-1a without the final mix was uneven at eight.
- A no-break space after a hyphen does not stop a line break (UAX 14 LB12a); the scene list needs `white-space: nowrap` on the time of day.
- Exports have no key bindings ([command records](../src/ui/command-records.ts)), so moving them out of the draft menu changes no shortcut.
- The app draws find matches with `.find-hit` or `::highlight(tir-find-hit)` ([script.css](../src/ui/script.css)); `::highlight` accepts only colour, background and text decoration.
- `src/core/` compiles without `TextEncoder` ([core tsconfig](../src/core/tsconfig.json)).
- The study's header never overlaps from 1440 to 720 px with a 55-character project name and a 26-character draft name; the centre group stays at the same position for any names.

## M13 — Projects

- [ ] T156 — Assign a cover to each project
  - Spec: [redesign → Automatic covers](redesign/README.md#automatic-covers)
  - Files: new `src/core/covers.ts` and test; `src/core/project-file.ts` for identities
  - Change: a pure function from a project identity and the ordered cover keys to a key, as specified, and the list of eight keys. Encode UTF-8 without `TextEncoder`.
  - Done when: the five test vectors pass, including the scores and both choices; a tie takes the earlier key; a seeded property test shows that appending a key moves only projects that now choose it; a `legacy:<folder>` identity and a 32-hex identity both work; both TypeScript configs pass.

- [ ] T157 — Cover artwork and lettering
  - Spec: [redesign → Automatic covers](redesign/README.md#automatic-covers); [design system → Type](redesign/design-system.md#type) · Depends on: T156
  - Files: move the eight WebPs from `docs/redesign/covers/` to `src/ui/covers/` and update the links in `study.css` and the redesign README, leaving `source/` where it is; new cover component and styles in `src/ui/`; `src-tauri/tauri.conf.json` (`img-src 'self'` only); `src/ui/projects-screen.ts` rows
  - Change: a presentation component that draws a project's cover as a thumbnail or large with lettering. Show the thumbnail in today's Projects rows, taking each identity from `withProjectIdentities(info, folder)`, since a version 1 project has none of its own. Decide lettering coverage from the bundled Newsreader's character set (`@cantoo/fontkit` can read it in a test).
  - Done when: all eight covers load from bundled assets in the dev trial and in a [release trial](development.md#isolated-native-trial) under the stricter policy; tests cover lettering for a short name, a wrapped name, a name too long (omitted) and Cyrillic and Greek names (omitted); decorative parts are hidden from assistive technology; a missing asset leaves a plain placeholder and a usable row; the `projects` runs show no change under `files/` or in `history.txt`.

- [ ] T158 — Projects features the open project
  - Spec: [design system → Projects](redesign/design-system.md#projects); [brief → Projects](brief.md#projects); study `index.html` and `?library=many` · Depends on: T153, T157
  - Files: `src/ui/projects-screen.ts`, `projects-list.ts`, `projects-screen.css`, `row-menu.css` and their tests; `desk.ts` and `main.ts` for the theme; `fonts.css`, `theme.css`; `tools/trial/flows/projects.ts`
  - Change: the Projects header (wordmark, status, theme icon), the heading with its tally as “12 projects” and its actions, the featured project with Resume writing, the other rows, and the beside or below layout. Only the Desk switches the theme today, from a status bar that Projects hides: let the Projects icon change the same setting, so both icons always agree. Define the heading font list once as a token, as the study's `--display` does. Keep the editor mounted, the listing generation check, pending-action guards and focus restoration.
  - Done when: header, feature, cover and column bounds match the study at 1440, 900 and 720 px for three and for twelve projects; the theme switched on Projects holds in the writing window, its icon and after a restart; Resume writing returns to the draft with caret, scroll and undo intact and opening another project starts fresh history; Tab reaches a row and then its More button, and Enter opens the row; focus survives a relist and page counting; projects-screen, projects-list and projects tests pass.

- [ ] T159 — Projects states beyond the usual list
  - Spec: [design system → Projects](redesign/design-system.md#projects); study `?library=closed`, `single`, `empty`, `failed`, `many`; [checklist → Projects and drafts](redesign/functionality-checklist.md#projects-and-drafts) · Depends on: T158
  - Files: `src/ui/projects-screen.ts`, `projects-list.ts`, `projects-screen.css`, `messages.ts` and their tests
  - Change: no open project, a single project, the empty library, a failed listing, unreadable entries, duplicate folder labels, long names and names outside Latin. The empty library reads “No projects yet”.
  - Done when: each state matches its study view in both themes; a failed listing shows its reason and never the empty state; the backup panel opens from an empty Projects; rename and delete dialogs, their backup warnings and the refusal to remove unrelated files are unchanged; the `projects` runs show no change under `files/` or in `history.txt`.

- [ ] M13-review — Review M13

## M14 — Status bar

- [ ] T160 — Element picker in the status bar
  - Spec: [design system → Status bar](redesign/design-system.md#status-bar); [brief → Elements and keys](brief.md#elements-and-keys) · Depends on: T153
  - Files: `index.html`, `src/ui/main.ts`, `toolbar.ts`, `fold-menu.ts`, `status-bar.css`, `top-bar.ts`, `top-bar.css`, tools that use `#elements` or `#element-menu`
  - Change: move the element control to the right end of the status bar as one picker that opens upwards; give `fold-menu.ts` upward placement while header menus still open downwards; remove the element group from the header and its folds. The footer becomes 42 px high with 32 px targets, as in the study.
  - Done when: the picker shows the caret's element and lists all eight with their shortcuts, staying inside a 600 px high window; converting by menu and by Ctrl+1 to Ctrl+7 and Ctrl+0 keeps the selection and typing focus; F6 still reaches the status bar; toolbar and top-bar tests and `mise run editor-checking` pass; the report tells the writer this placement is ready to try with real writing before T163 builds on it.

- [ ] T161 — Zoom and page controls
  - Spec: [design system → Status bar](redesign/design-system.md#status-bar); [brief → Page position](brief.md#page-position) · Depends on: T160
  - Files: `src/ui/desk.ts`, `page-position.ts`, `main.ts`, `status-bar.css`, tools that use `.zoom-step` or `button.pg`
  - Change: zoom at the left; the page readout centred between previous and next arrows that reuse the Go to Page jump and disable at the ends. Give the page field the shared focus outline.
  - Done when: zoom steps from 50% to 200% keep page breaks and the writer's zoom across a resize; the arrows move caret and viewport like Go to Page; “Page 118 of 120” and the longest element label fit at 720 px without overlap; the horizontal scrollbar appears only when needed, below the bar; page-position, desk and viewport tests pass.

- [ ] T162 — One compact save and backup status
  - Spec: [design system → Status bar](redesign/design-system.md#status-bar); [brief → Saving and backup](brief.md#saving-and-backup); study `?status=` views · Depends on: T160
  - Files: `src/ui/status-indicator.ts`, `backup.ts`, `formatting-check.ts`, `backup-panel.ts`, `backup-panel.css`, `status-bar.css`, `projects-screen.ts` and their tests; tools that read `.formatting-count` or wait for the status label “Backed up” (`tools/trial/flows/steps.ts`); `README.md`
  - Change: present `indicator()`'s states with the table's glyph, label and colour in the writing footer and the Projects header. Keep the full local and remote wording in the accessible name and tooltip. Mute the formatting count, give it its own glyph and hide it at zero. Colour the panel's heading icon by state. Where the README explains **Saved** and **Backed up**, describe the new labels.
  - Done when: every row of the table appears from a real state in the [backup trial](development.md#backup-trial) fixtures; a failed local save shows red Not saved over any remote state; only backup problems are amber; F8 still steps through findings; status-indicator, backup-panel, sync-banner and formatting-check tests pass.

- [ ] M14-review — Review M14

## M15 — Writing header and desk

- [ ] T163 — Header in three fixed columns
  - Spec: [design system → Writing header](redesign/design-system.md#writing-header); study at 1440, 1040 and 720 px · Depends on: T160
  - Files: `index.html`, `src/ui/top-bar.ts`, `top-bar.css`, `main.ts`, `desk.ts`, `sidebar.ts`, `status-bar.css`, `writing-window.ts`, tools that use `.side-toggle`, `.theme-switch`, `#title` or `#topbar`
  - Change: lay the header out as left, centre and right columns, 52 px high with 32 px targets. Put the Scenes toggle at the left end, then Projects, the project name and the draft menu. Move the theme switch to the right as an icon and keep the keyboard icon. Collapse labels when narrow but never the draft name. Keep Projects separate from the display name `writing-window.ts` reads.
  - Done when: the centre group's left edge is the same for a 9-character and a 55-character project name at 1440, 1040 and 720 px; nothing overlaps at those widths with a 26-character draft name, and the draft name is visible at each; the Scenes toggle opens and closes the sidebar and keeps its saved preference; every header control keeps its accessible name when its label collapses; top-bar, sidebar and writing-window tests pass.

- [ ] T164 — Formatting controls fold into Format
  - Spec: [design system → Writing header](redesign/design-system.md#writing-header); [checklist → Writing and shortcuts](redesign/functionality-checklist.md#writing-and-shortcuts) · Depends on: T163
  - Files: `src/ui/toolbar.ts`, `top-bar.ts`, `top-bar.css`, `fold-menu.ts`, `shortcuts.ts`
  - Change: Undo and Redo, one rule, then bold, italic, underline and dual dialogue as direct buttons with a background only on hover, focus or active formatting. Fold the four into one Format menu when the measured room is too small. Hide script formatting during title editing.
  - Done when: pressed states follow the caret and a selection across paragraphs; the four controls and their shortcuts work direct and from the Format menu; Undo and Redo disable without a step and keep typing focus; the fold happens by measurement with long names, not at a fixed width; toolbar, top-bar and shortcuts tests and `mise run editor-checking` pass.

- [ ] T165 — Export has its own button
  - Spec: [brief → Elements and keys, Projects](brief.md#projects); [design system → Writing header](redesign/design-system.md#writing-header); study `?view=export#writing` and `?view=draft#writing` · Depends on: T163
  - Files: `src/ui/draft-menu.ts`, `draft-menu.css`, `top-bar.ts`, `main.ts`, `drafts.ts`, tools that use `.draft-menu`; `README.md`
  - Change: an Export button in the header's right group opening PDF, Final Draft and Fountain with today's dialogs, warnings and toasts. The draft menu keeps drafts with dates, Fork, Rename and Delete draft. Two README steps export from the draft menu: “Start writing” and “Recover an older draft”.
  - Done when: all three exports run from the button by pointer and keyboard, including from the title page and after a failed save; PDF options, the Fountain loss warning, PDF refusal, Downloads naming and no-overwrite behave as before; every draft action still works from the draft menu; the `drafts` and `pdf` runs show no change under `files/` or in `history.txt`; draft-menu and drafts tests pass.

- [ ] T166 — Desk, paper surround and scene list
  - Spec: [design system → Scene list](redesign/design-system.md#scene-list); [brief → Scene sidebar, Look](brief.md#scene-sidebar); [architecture → The editor](architecture.md#the-editor) · Depends on: T163
  - Files: `src/ui/desk.css`, `sidebar.css`, `sidebar.ts`, `viewport.ts` and their tests
  - Change: restyle the desk and the paper surround; scene rows with index, two-line heading, dimmed time of day kept with its dash, and “p. 3”; dock the list when there is room, otherwise overlay it and dismiss it after a jump. Account for the overlay in keyboard navigation, pointer hit testing and caret reveal. Leave projection, transform zoom, page metrics and script selection alone.
  - Done when: `editor-placement` passes and page placement equals T151; both depth-0 double-clicks, a cross-page drag and Focus mode's top-edge reveal behave as in the [desktop checks](development.md#desktop-ui-checks); the list follows the caret, includes blank headings, exposes the full heading to assistive technology and keeps its preference between docked and overlay; the title page stays reachable; sidebar, desk and viewport tests pass.

- [ ] M15-review — Review M15

## M16 — Supporting interfaces

Each task restyles to the study's view and the [supporting views](redesign/design-system.md#supporting-views), keeps behaviour, and checks both themes, keyboard-only use and a short window.

- [ ] T167 — Title page and shortcut sheet
  - Spec: study `?view=title#writing`, `?view=keys#writing`; [brief → Title page](brief.md#title-page) · Depends on: T154, T163
  - Files: `src/ui/title-page.ts`, `title-page.css`, `shortcuts.ts`, `shortcuts.css`
  - Change: the form's heading takes Inter as in the study.
  - Done when: fields and preview sit side by side and stack with fields first when narrow; Escape returns to the script and title fields stay out of script history; the sheet lists every binding from the shared records in its groups, opens from the button and Ctrl+/ and returns focus on close; title-page and shortcuts tests pass.

- [ ] T168 — Find bar and writing aids
  - Spec: study `?view=find`, `complete`, `spelling`, `issue` on `#writing`; [brief → Find and replace, Autocomplete, Spell check, Formatting check](brief.md#find-and-replace) · Depends on: T155, T163
  - Files: `src/ui/find-bar.ts`, `find-bar.css`, `list-popup.ts`, `autocomplete.ts`, `autocomplete.css`, `theme.css`, `spelling-menu.ts`, `formatting-check.ts`
  - Change: give the suggestion drawn in the script (`--ghost`) a colour for each theme. One `#a8a8a8` serves both since T153: on dark paper it rose from 3.9:1 to 6.2:1, closer to typed text (11.6:1), and on light paper it is 2.2:1. Show the writer the choice in both themes before settling it, and add it to the design system.
  - Done when: the bar overlays the upper right, expands for Replace and keeps the current match in view without reflowing the page; Replace all is one undo step and Escape returns to the match; suggestions show up to five rows with the key hint and stay on screen near the window's edges; F7 and F8 and their announcements work; the [scripted Hyprland check](development.md#scripted-hyprland-check) passes.

- [ ] T169 — Dialogs, import and toasts
  - Spec: study `?view=import`; [design system → Supporting views](redesign/design-system.md#supporting-views); [brief → Projects](brief.md#projects) · Depends on: T154
  - Files: `src/ui/dialog.ts`, `import-dialogs.ts`, `import-dialogs.css`, `controls.css`, `toast.ts`, `toast.css`, `projects-screen.ts`, `draft-menu.ts`
  - Change: dialog headings take Inter as in the study's `dialog h2`.
  - Done when: creation, rename, import choice, import report, export options and destructive confirmations are centred and restyled with destructive actions distinct in text and colour; deletion coverage wording and every refusal read as before; export success shows briefly near the bottom; focus returns to the opener; the `projects` and `drafts` runs show no change under `files/` or in `history.txt`.

- [ ] T170 — Backup panel, Load banner and handover
  - Spec: study `?view=backup` with each `?status=`; [brief → Saving and backup, Open an existing backup](brief.md#saving-and-backup) · Depends on: T162
  - Files: `src/ui/backup-panel.ts`, `backup-panel.css`, `backup-wiring.ts`, `sync-banner.ts`, `sync-banner.css`, `handover.ts`
  - Done when: the panel opens above the footer status and below the Projects header status with both states, last backup, queued work, repository, library and the applicable actions; Back up now, Resume backup, connect, change repository and Review backup behave as before with isolated fixtures; the Load banner appears and leaves with focus handled; the `sync` and `surfaces` runs show no change under `files/` or in `history.txt`; backup-panel, backup-wiring, sync-banner and handover tests pass.

- [ ] M16-review — Review M16

## M17 — Finish

- [ ] T171 — Final review of the redesign
  - Spec: [functionality checklist](redesign/functionality-checklist.md); [desktop checks](development.md#desktop-ui-checks)
  - Files: `docs/redesign/functionality-checklist.md`, `README.md`, `docs/tir-editor.png`, `docs/brief.md`
  - Change: reconcile every checklist box with evidence from earlier tasks and exercise what is uncovered in the isolated WebKitGTK trial with T151's samples.
  - Done when: every checklist box is ticked or listed in the brief's known limits; page starts and PDF output equal T151; captures at 1440, 900 and 720 px in both themes, with long names, a tall library, three-digit page counts and several zoom levels, are measured against the study; a release trial loads fonts and covers; `mise run check` passes; the README's screenshot and text and the brief's Look section describe what shipped.

- [ ] M17-review — Review M17
