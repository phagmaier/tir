# Tasks: Tir redesign

Spec: [brief](brief.md) for behaviour, [redesign notes](redesign/README.md) and [design system](redesign/design-system.md) for appearance, [functionality checklist](redesign/functionality-checklist.md) for acceptance. The [study](redesign/review.html) shows every state.

## Status

- Next: T151
- Last done: none
- Last review: `aabe72e`
- Notes for the next session: production code is unchanged since `7ad4a5e`; everything after it is docs and the study. After T160, remind the writer to try the element picker in the status bar with real writing.
- Pre-redesign baseline (T151): commit `e824141`, whose `src/` and `src-tauri/` equal `7ad4a5e`, in `~/.local/share/tir-redesign-baseline/e824141/`. It holds `runs/baseline-<flow>` with pictures for `surfaces`, `drafts`, `pdf`, `projects`, `sidebar` and `sync`; `Salt-Line.pdf` from the `pdf` run; `placement.txt` (`editor-placement --fixture spike --zoom 1`: 120 pages, 4,200 lines, no misses); `pristine/`, the kit's pristine copy the runs started from; and `kit.log`. To compare, copy a run into `/tmp/tir-trial/runs/` and `mise run trial diff baseline-<flow> <run>`.
- To regenerate it, run the following from the repository with a new `out`, after moving aside any `baseline-*` in `/tmp/tir-trial/runs/`. The PDF is copied straight after the `pdf` flow because the next flow's reset deletes it. A `pdf` run made this way matched the stored one with no differences; the worktree's first launch builds Rust within launch's wait.

  ```sh
  out=~/.local/share/tir-redesign-baseline/<name> && mkdir -p "$out/runs"
  git worktree add ../tir-e824141 e824141 && cd ../tir-e824141
  mise trust && mise install && mise run install
  mise run trial prepare && mise run trial display start
  for flow in surfaces drafts pdf projects sidebar sync; do
    mise run trial flow "$flow" "baseline-$flow" --pictures
    [ "$flow" = pdf ] && cp /tmp/tir-trial/trial/Downloads/Salt-Line.pdf "$out/"
  done
  trial=$(mise run trial reset) && mise run trial launch &&
    mise run editor-placement "$trial" --fixture spike --zoom 1 > "$out/placement.txt"; mise run trial close
  mise run trial display stop
  cp -a /tmp/tir-trial/runs/baseline-* "$out/runs/" && cp -a /tmp/tir-trial/pristine "$out/"
  cd - && git worktree remove --force ../tir-e824141
  ```

- Already in the baseline, so not regressions: in `surfaces` 13 the character autocomplete covers the right end of the formatting finding's tooltip; at 600 px (`surfaces` 14) the paper is wider than the desk and is cut off at the window's right edge, tooltip too; a formatting finding's tooltip covers the line below its element (`drafts` 09–16, `sidebar` 04–05); the pointer stays where the last click landed, so pictures show its hover, such as scene 4 in the sidebar in `pdf` 02, and moving controls under it changes that; `dev.log` on `:77` warns `MESA-EGL: … Could not get DRI3 device`, since Xvfb has no DRI3.

## Rules for every task

- **Restyle, keep behaviour.** Copy, keys, focus and Escape order, refusals, stored data and page breaks stay as the [brief](brief.md) says unless the task names a change. Follow [refactoring](refactoring.md) for moves.
- **Compare before and after.** Before editing, run the [trial kit](development.md#before-and-after-a-refactor) flow the task names (`mise run trial prepare`, `display start`, `flow <flow> <run>-before --pictures`), and the same flow after. `mise run trial diff` may differ in `page.txt` and `picture.png` where the task restyles; any difference under `files/` or in `history.txt` is a regression.
- **Tools follow markup.** The kit's [flows](../tools/trial/flows/), `tools/editor-checking.ts` and the editor tools drive the app by selector (`#elements`, `#element-menu`, `#formats`, `#format-menu`, `.side-toggle`, `#draft`, `.draft-menu`, `#statusbar`, `#projects`). Change them in the same commit as the markup.
- T151 to T153 also name finished tooling tasks from before the redesign. Search redesign commits with `git log 5f4472d.. --grep <ID>`.
- **Measure in WebKitGTK.** Check each "matches the study" item in an [isolated trial](development.md#isolated-native-trial) in both themes: element bounds and computed colours from the page, compared with the study opened at the same width. Chromium and the study show composition only.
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

## M12 — Foundations

- [ ] T151 — Record the pre-redesign baseline
  - Spec: [refactoring → Before editing](refactoring.md#before-editing); [development → Before and after a refactor](development.md#before-and-after-a-refactor)
  - Files: none in `src/`
  - Change: at the current commit, run the kit's `surfaces`, `drafts`, `pdf`, `projects`, `sidebar` and `sync` flows with pictures, copying the exported PDF from the trial's `Downloads/` after the `pdf` run. In the kit's launched trial run `mise run editor-placement "$trial" --fixture spike --zoom 1`. The kit's folder is temporary: copy the runs to a folder outside Git that survives a reboot.
  - Done when: a `baseline-<flow>` run with pictures exists for each flow; the placement report and the PDF sit beside them; Status notes record the baseline commit, the folder and the commands that regenerate it from a worktree at that commit; known gaps seen during the runs are noted so they are not taken for regressions.

- [ ] T152 — Controls use bundled Inter
  - Spec: [design system → Type](redesign/design-system.md#type)
  - Files: `src/ui/fonts/`, `src/ui/fonts.css`, `src/ui/base.css`, `flake.nix` (licence install line), `src/ui/top-bar.ts` folds
  - Change: add `InterVariable.ttf` and `texgyreadventor-bold.otf` from the nixpkgs packages named in the spec, with their licence texts; declare both faces; make Inter the interface font; remove IBM Plex Sans and its notice.
  - Done when: in an isolated trial the interface's computed font is Inter and the font file appears in `performance.getEntriesByType("resource")`; `nix build --no-link --print-out-paths .#tir` succeeds and its `share/licenses/tir` holds every bundled font's licence; no IBM Plex file or reference remains; top-bar and toolbar tests pass and nothing in the header overlaps at 600 px; `pnpm-lock.yaml` is unchanged.

- [ ] T153 — Light and Dark change the whole window
  - Spec: [design system → Palette, Shape and controls](redesign/design-system.md#palette); [brief → Look](brief.md#look) · Depends on: T151
  - Files: `src/ui/theme.css`, `base.css`, `controls.css`, `desk.css`, `top-bar.css`, `sidebar.css`, `status-bar.css`, `projects-screen.css`, `desk.ts`
  - Change: replace the Ink & Brass tokens with the palette for both themes, driven by the existing `theme` setting, across frame, desk, sidebar, paper, bars and Projects. Apply the radii and disabled opacity. Rename the switch to “Switch to light theme” or “Switch to dark theme”; it stays in the status bar until T163.
  - Done when: both themes restyle Projects and the writing window and survive a restart; computed colours in WebKitGTK equal the palette for frame, desk, sidebar, paper, text and accent in both themes; `editor-placement` passes and matches T151; the `surfaces` before and after runs differ only in page markup and pictures; desk and settings-file tests pass.

- [ ] T154 — Popovers, dialogs and fields follow the theme
  - Spec: [design system → Palette, Shape and controls, Supporting views](redesign/design-system.md#palette) · Depends on: T153
  - Files: `src/ui/popover.css`, `controls.css`, `draft-menu.css`, `row-menu.css`, `import-dialogs.css`, `backup-panel.css`, `sync-banner.css`, `toast.css`, `shortcuts.css`, `find-bar.css`, `autocomplete.css`, `title-page.css`
  - Change: move every floating surface, field, scrollbar, focus ring, banner and toast onto the tokens. Draw the title-page preview on the theme's paper and ink. Colours only; layouts change in M16.
  - Done when: `grep -nE '#[0-9a-fA-F]{3,8}\b|rgba?\(' src/ui/*.css` finds literal colours only in `theme.css`, and any exception is listed in Status notes with its reason; `surfaces` and `drafts` pictures show each menu, dialog, banner and toast readable in both themes; a focus ring is visible on a button, field, menu item and row; the title-page preview changes with the theme.

- [ ] T155 — Selection, matches and marks on the page
  - Spec: [design system → Palette](redesign/design-system.md#palette); study view `?view=marks#writing` · Depends on: T153
  - Files: `src/ui/script.css`, `theme.css`, `find-bar.css`, the formatting margin mark's styles
  - Change: selection on paper, find match with its underline, the solid current match, the spelling underline and the margin mark, as the palette assigns them.
  - Done when: in WebKitGTK, in both themes, one page with a selection, matches, the current match and a misspelling shows each distinctly and their computed fills equal the palette; a match inside a selection still shows; find, spell-check and formatting-check tests pass; the [scripted Hyprland check](development.md#scripted-hyprland-check) passes.

- [ ] M12-review — Review M12
  - Range: `aabe72e`..HEAD

## M13 — Projects

- [ ] T156 — Assign a cover to each project
  - Spec: [redesign → Automatic covers](redesign/README.md#automatic-covers)
  - Files: new `src/core/covers.ts` and test; `src/core/project-file.ts` for identities
  - Change: a pure function from a project identity and the ordered cover keys to a key, as specified, and the list of eight keys. Encode UTF-8 without `TextEncoder`.
  - Done when: the five test vectors pass, including the scores and both choices; a tie takes the earlier key; a seeded property test shows that appending a key moves only projects that now choose it; a `legacy:<folder>` identity and a 32-hex identity both work; both TypeScript configs pass.

- [ ] T157 — Cover artwork and lettering
  - Spec: [redesign → Automatic covers](redesign/README.md#automatic-covers); [design system → Type](redesign/design-system.md#type) · Depends on: T156
  - Files: move the eight WebPs from `docs/redesign/covers/` to `src/ui/covers/` and update the study's links, leaving `source/` where it is; new cover component and styles in `src/ui/`; `src-tauri/tauri.conf.json` (`img-src 'self'` only); `src/ui/projects-screen.ts` rows
  - Change: a presentation component that draws a project's cover as a thumbnail or large with lettering. Show the thumbnail in today's Projects rows. Decide lettering coverage from the bundled Newsreader's character set (`@cantoo/fontkit` can read it in a test).
  - Done when: all eight covers load from bundled assets in the dev trial and in a [release trial](development.md#isolated-native-trial) under the stricter policy; tests cover lettering for a short name, a wrapped name, a name too long (omitted) and a Cyrillic name (omitted); decorative parts are hidden from assistive technology; a missing asset leaves a plain placeholder and a usable row; the `projects` runs show no change under `files/` or in `history.txt`.

- [ ] T158 — Projects features the open project
  - Spec: [design system → Projects](redesign/design-system.md#projects); [brief → Projects](brief.md#projects); study `index.html` and `?library=many` · Depends on: T153, T157
  - Files: `src/ui/projects-screen.ts`, `projects-list.ts`, `projects-screen.css`, `row-menu.css` and their tests
  - Change: the Projects header (wordmark, status, theme icon), the heading with its tally and actions, the featured project with Resume writing, the other rows, and the beside or below layout. Keep the editor mounted, the listing generation check, pending-action guards and focus restoration.
  - Done when: feature, cover and column bounds match the study at 1440, 900 and 720 px for three and for twelve projects; Resume writing returns to the draft with caret, scroll and undo intact and opening another project starts fresh history; Tab reaches a row and then its More button, and Enter opens the row; focus survives a relist and page counting; projects-screen, projects-list and projects tests pass.

- [ ] T159 — Projects states beyond the usual list
  - Spec: [design system → Projects](redesign/design-system.md#projects); study `?library=closed`, `single`, `empty`, `failed`, `many`; [checklist → Projects and drafts](redesign/functionality-checklist.md#projects-and-drafts) · Depends on: T158
  - Files: `src/ui/projects-screen.ts`, `projects-list.ts`, `projects-screen.css`, `messages.ts` and their tests
  - Change: no open project, a single project, the empty library, a failed listing, unreadable entries, duplicate folder labels, long names and names outside Latin. Count and name items as projects.
  - Done when: each state matches its study view in both themes; a failed listing shows its reason and never the empty state; the backup panel opens from an empty Projects; rename and delete dialogs, their backup warnings and the refusal to remove unrelated files are unchanged; the `projects` runs show no change under `files/` or in `history.txt`.

- [ ] M13-review — Review M13

## M14 — Status bar

- [ ] T160 — Element picker in the status bar
  - Spec: [design system → Status bar](redesign/design-system.md#status-bar); [brief → Elements and keys](brief.md#elements-and-keys) · Depends on: T153
  - Files: `index.html`, `src/ui/main.ts`, `toolbar.ts`, `fold-menu.ts`, `status-bar.css`, `top-bar.ts`, `top-bar.css`, tools that use `#elements` or `#element-menu`
  - Change: move the element control to the right end of the status bar as one picker that opens upwards; give `fold-menu.ts` upward placement while header menus still open downwards; remove the element group from the header and its folds.
  - Done when: the picker shows the caret's element and lists all eight with their shortcuts, staying inside a 600 px high window; converting by menu and by Ctrl+1 to Ctrl+7 and Ctrl+0 keeps the selection and typing focus; F6 still reaches the status bar; toolbar and top-bar tests and `mise run editor-checking` pass; the report tells the writer this placement is ready to try with real writing before T163 builds on it.

- [ ] T161 — Zoom and page controls
  - Spec: [design system → Status bar](redesign/design-system.md#status-bar); [brief → Page position](brief.md#page-position) · Depends on: T160
  - Files: `src/ui/desk.ts`, `page-position.ts`, `main.ts`, `status-bar.css`
  - Change: zoom at the left; the page readout centred between previous and next arrows that reuse the Go to Page jump and disable at the ends.
  - Done when: zoom steps from 50% to 200% keep page breaks and the writer's zoom across a resize; the arrows move caret and viewport like Go to Page; “Page 118 of 120” and the longest element label fit at 720 px without overlap; the horizontal scrollbar appears only when needed, below the bar; page-position, desk and viewport tests pass.

- [ ] T162 — One compact save and backup status
  - Spec: [design system → Status bar](redesign/design-system.md#status-bar); [brief → Saving and backup](brief.md#saving-and-backup); study `?status=` views · Depends on: T160
  - Files: `src/ui/status-indicator.ts`, `backup.ts`, `formatting-check.ts`, `backup-panel.ts`, `backup-panel.css`, `status-bar.css`, `projects-screen.ts` and their tests
  - Change: present `indicator()`'s states with the table's glyph, label and colour in the writing footer and the Projects header. Keep the full local and remote wording in the accessible name and tooltip. Mute the formatting count, give it its own glyph and hide it at zero. Colour the panel's heading icon by state.
  - Done when: every row of the table appears from a real state in the [backup trial](development.md#backup-trial) fixtures; a failed local save shows red Not saved over any remote state; only backup problems are amber; F8 still steps through findings; status-indicator, backup-panel, sync-banner and formatting-check tests pass.

- [ ] M14-review — Review M14

## M15 — Writing header and desk

- [ ] T163 — Header in three fixed columns
  - Spec: [design system → Writing header](redesign/design-system.md#writing-header); study at 1440, 1040 and 720 px · Depends on: T160
  - Files: `index.html`, `src/ui/top-bar.ts`, `top-bar.css`, `main.ts`, `desk.ts`, `sidebar.ts`, `writing-window.ts`, tools that use `.side-toggle` or `#topbar`
  - Change: lay the header out as left, centre and right columns. Put the Scenes toggle at the left end, then Projects, the project name and the draft menu. Move the theme switch to the right as an icon and keep the keyboard icon. Collapse labels when narrow but never the draft name. Keep Projects separate from the display name `writing-window.ts` reads.
  - Done when: the centre group's left edge is the same for a 9-character and a 55-character project name at 1440, 1040 and 720 px; nothing overlaps at those widths with a 26-character draft name, and the draft name is visible at each; the Scenes toggle opens and closes the sidebar and keeps its saved preference; every header control keeps its accessible name when its label collapses; top-bar, sidebar and writing-window tests pass.

- [ ] T164 — Formatting controls fold into Format
  - Spec: [design system → Writing header](redesign/design-system.md#writing-header); [checklist → Writing and shortcuts](redesign/functionality-checklist.md#writing-and-shortcuts) · Depends on: T163
  - Files: `src/ui/toolbar.ts`, `top-bar.ts`, `top-bar.css`, `fold-menu.ts`, `shortcuts.ts`
  - Change: Undo and Redo, one rule, then bold, italic, underline and dual dialogue as direct buttons with a background only on hover, focus or active formatting. Fold the four into one Format menu when the measured room is too small. Hide script formatting during title editing.
  - Done when: pressed states follow the caret and a selection across paragraphs; the four controls and their shortcuts work direct and from the Format menu; Undo and Redo disable without a step and keep typing focus; the fold happens by measurement with long names, not at a fixed width; toolbar, top-bar and shortcuts tests and `mise run editor-checking` pass.

- [ ] T165 — Export has its own button
  - Spec: [brief → Elements and keys, Projects](brief.md#projects); [design system → Writing header](redesign/design-system.md#writing-header); study `?view=export#writing` and `?view=draft#writing` · Depends on: T163
  - Files: `src/ui/draft-menu.ts`, `draft-menu.css`, `top-bar.ts`, `main.ts`, `drafts.ts`, tools that use `.draft-menu`
  - Change: an Export button in the header's right group opening PDF, Final Draft and Fountain with today's dialogs, warnings and toasts. The draft menu keeps drafts with dates, Fork, Rename and Delete draft.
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
  - Done when: fields and preview sit side by side and stack with fields first when narrow; Escape returns to the script and title fields stay out of script history; the sheet lists every binding from the shared records in its groups, opens from the button and Ctrl+/ and returns focus on close; title-page and shortcuts tests pass.

- [ ] T168 — Find bar and writing aids
  - Spec: study `?view=find`, `complete`, `spelling`, `issue` on `#writing`; [brief → Find and replace, Autocomplete, Spell check, Formatting check](brief.md#find-and-replace) · Depends on: T155, T163
  - Files: `src/ui/find-bar.ts`, `find-bar.css`, `list-popup.ts`, `autocomplete.ts`, `autocomplete.css`, `spelling-menu.ts`, `formatting-check.ts`
  - Done when: the bar overlays the upper right, expands for Replace and keeps the current match in view without reflowing the page; Replace all is one undo step and Escape returns to the match; suggestions show up to five rows with the key hint and stay on screen near the window's edges; F7 and F8 and their announcements work; the scripted Hyprland check passes.

- [ ] T169 — Dialogs, import and toasts
  - Spec: study `?view=import`; [design system → Supporting views](redesign/design-system.md#supporting-views); [brief → Projects](brief.md#projects) · Depends on: T154
  - Files: `src/ui/dialog.ts`, `import-dialogs.ts`, `import-dialogs.css`, `controls.css`, `toast.ts`, `toast.css`, `projects-screen.ts`, `draft-menu.ts`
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
  - Done when: every checklist box is ticked or listed in the brief's known limits; page starts and PDF output equal T151; captures at 1440, 900 and 720 px in both themes, with long names, a tall library, three-digit page counts and several zoom levels, are measured against the study; a release trial loads fonts and covers; `mise run check` passes; the README screenshot and the brief's Look section describe what shipped.

- [ ] M17-review — Review M17
