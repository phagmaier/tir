# Tasks: smoother typing, launch and scenes

From a review of Tir at `49ff6e7` on 27 December 2026. The writer accepted every suggestion.

## Status

- Next: T268
- Last done: T267
- Last review: M35 through `f204be0`; fixes in `49ff6e7`

## Working through the list

- Use `implement` for **Next**, one task per session unless the writer names a wider scope. Read the linked requirements and the relevant code first. The [brief](brief.md) describes shipped behaviour; only the selected task's part of [Planned changes](brief.md#planned-changes) supersedes it.
- Work top to bottom. Unmarked tasks have no prerequisite. If a criterion can't be verified, leave the task open with a `Blocked:` reason and the condition for resuming, and set **Next** to the first actionable item.
- File lists are starting points. Each task includes its tests, callers, accessible names, focus and empty or error states. Run the [checks](../AGENTS.md#checks) that cover the change.
- **Before UI edits**, follow [Changing the UI](development.md#changing-the-ui): capture the affected [trial flows](development.md#before-and-after-a-change) with pictures first, then account for every difference. Use only the [isolated trial](development.md#isolated-native-trial). Cover both themes, Standard, Large and Larger, docked and narrow layouts, and the relevant [regression cases](regression-cases.md).
- On completion update the [README](../README.md), the brief's current behaviour, [design](design.md), [architecture](architecture.md), regression cases and [known limits](brief.md#known-limits-and-verification-gaps) where affected. Remove the finished item and its part of Planned changes, advance **Status**, and commit code, tests and docs together under the task's ID. Run `mise run doc-links`.
- For each `M…-review`, use `review-changes` on the stated range. **Last review** records the exact end revision examined. After the last one, remove Planned changes and this file.

Pixel figures below were measured at 1440 × 900, 100% zoom, Standard text, in WebKitGTK on the kit's X11 display. **Terminal** means a disposable script of 108 scenes generated in the trial, with some headings long enough to wrap, varied speakers, one scene without speeches and an ending `FADE OUT.`.

## M36 — Fix two bugs and speed up typing

Spec: [Typing without interruption](brief.md#typing-without-interruption), [Scenes pane](brief.md#scenes-pane).

- [ ] T268 — Show the caret at the new margin as soon as an element changes type
  - Spec: Caret. Files: `src/ui/{commands,editor,viewport}.ts`; `commands`, `editor` tests.
  - Now: on a new line after Dialogue, Tab or Ctrl+3 makes a Character, but WebKit goes on painting the caret at the Action margin (x 590, not 782) until it next blinks on, about 0.8 s later. Clearing the DOM selection and setting it again on the next frame fixed Tab in the live page.
  - Done when: captures taken over the first 500 ms after Tab, Ctrl+3, the picker and Undo show the caret at the new margin and never at the old one, for each pair of types whose margins differ. Focus, scroll position, undo steps, stored bold or italic, suggestions and a Compose sequence are unaffected. Check once on Hyprland too: the bug has only been seen on X11.

- [ ] T269 — Stop clipping scene headings, and centre the bookmark icon
  - Spec: Headings. Files: `src/ui/sidebar.css`; the `sidebar` flow.
  - Now: `EXT. HALVARD HARBOR - NIGHT` loses part of its last letter instead of wrapping. In a 150-scene draft this clips 9 headings at a 220 px pane, 5 at 230 px and 3 at 240 px. `display: inline-block` on `.scene .time` brought all three to 0. The bookmark icon sits 2.5 px above the centre of its row because `.scenes-head button` doesn't centre an icon.
  - Done when: no heading's `scrollWidth` exceeds its `clientWidth` from 220 to 480 px at each interface size, headings still stop at two lines, the dash stays with its time, and the icon's centre is within 0.5 px of the Scenes label's.

- [ ] T270 — Suggest the next speaker on an empty cue
  - Spec: Next speaker, [autocomplete](brief.md#autocomplete), [formatting check](brief.md#formatting-check), [design](design.md#writing-aids). Files: `src/core/suggestions.ts`, `src/ui/autocomplete.ts`; `suggestions`, `autocomplete`, `formatting-check` tests.
  - `slotOf` returns nothing for an empty cue, and only an empty Transition opens the list without typing. The order depends on the scene, not on the whole-draft tally; read only the current scene, so typing cost doesn't grow with the draft.
  - Done when: after speeches by MARA, then ROWE, then MARA, pressing Enter, Tab, Enter from the end of her dialogue starts ROWE's. Check three speakers, one speaker, an empty scene, text before the first heading, a name written with an extension or different capitals, both sides of dual dialogue, and an exchange broken by Action. Tab still gives a Transition, Escape an empty cue, and the caret arriving by arrow, click or Undo opens nothing. Accepting is one undo step, and no missing-dialogue mark shows meanwhile.

- [ ] T271 — Keep room below the line being typed
  - Spec: Room below the line, [typewriter scrolling](brief.md#look). Files: `src/ui/{viewport,editor}.ts`; `viewport`, `editor` tests.
  - Now: the typed line rests 5 px above the status bar (`REVEAL_MARGIN_PX`). Find and the title page share that margin and keep it.
  - Done when: typing, Enter and Undo at the foot of the window leave four lines (64 px at 100%) below the caret's line, scaling with zoom, in the window and in Focus mode, and at the end of the last page as far as it scrolls. A 300 px high window never loses more than a quarter of its usable height. Clicking or arrowing to the last visible line doesn't scroll by more than now. Typewriter scrolling is unchanged.

- [ ] T272 — Offer (CONT’D), DAWN, DUSK and SAME
  - Depends on: T270, for who spoke last in the scene. Spec: Extensions and times. Files: `src/core/{suggestions,format}.ts`; `suggestions`, `autocomplete`, `paginate` tests. Reuse `CONTINUED` from `format.ts`.
  - Done when: after MARA speaks and Action follows, `MARA (` offers `(CONT’D)` first; after ROWE speaks it doesn't. A draft that already uses `(CONT'D)` gets one entry. A cue with the suffix that also splits across pages prints it once. The first five times stay DAY, NIGHT, MORNING, AFTERNOON and EVENING in a draft that has used none.

- [ ] T273 — Open the element picker from an empty element
  - Spec: Enter on an empty element, [elements and keys](brief.md#elements-and-keys). Files: `src/ui/{commands,toolbar,fold-menu,shortcuts}.ts`; `commands`, `toolbar`, `editor`, `shortcuts` tests.
  - Now: three presses of Enter at the end of a script took the formatting count from 13 to 16.
  - Done when: Enter on a blank element of each type, and on `()`, opens the picker without changing the script or its undo history. Choosing by keyboard and pointer changes the type and returns focus to the caret; Escape changes nothing. Check a held Enter, Shift+Enter, Focus mode where the status bar is hidden, a 390 px window, an open suggestion list, a new empty draft and Enter relayed from a bar button.

- [ ] M36-review — Check Enter, Tab and suggestions together
  - Range: `49ff6e7` through T273. T268 to T273 share the same keys, popup and scroll path. Type a two-page exchange with no pointer, near the foot of the window: check that the list, picker, caret, scroll and formatting marks never fight, that each step undoes singly, and that Compose and dead keys still work. Check that typing in a long draft reads only the current scene.

## M37 — Open without waiting for GitHub

Spec: [Opening before GitHub answers](brief.md#opening-before-github-answers), [incoming work](architecture.md#incoming-work). This is the one change here that touches recovery, so its failure cases come first.

- [ ] T274 — Show the local draft at launch and bring changes in afterwards
  - Files: `src/ui/{launch,main,opening,sync,sync-wiring,combining,backup}.ts`, `src-tauri/src/backup/worker.rs`; `launch`, `sync`, `sync-wiring`, `opening`, `backup` tests and the `sync` flow.
  - Now: `main.ts` awaits `launch()` before building the window's controls, and `launch()` waits up to 3 s for GitHub. The release build showed the script after 1.1 s with a fast remote and 3.9 s with a stalled one, with a nearly empty window meanwhile. `sync.ts` already has a `launch` moment and the 15-second rule.
  - Write the failing tests first: a draft edited before GitHub answers is never replaced and loses nothing; an unfinished fast-forward or combination is settled before anything reads the library; an answer after 15 s offers Load; a clean draft is replaced with its caret place kept; a deleted draft or project closes to Projects; closing the window during the check saves and exits normally. If an interrupted combination can only be recognised after the backup wait, keep that wait for this case alone.
  - Done when: with a stalled remote the script appears as soon as with a fast one, and the status says Tir is checking. To stall the trial's local remote, set `remote.origin.uploadpack` to `sleep 20; git-upload-pack` in the trial's `gitconfig`. Push from the kit's other clone before launch and repeat with a clean draft, an edited one, Projects on screen, a divergent edit and a deletion; compare both libraries and the Git history. Run `mise run check`.

## M38 — Scenes pane and quieter surfaces

Spec: [Scenes pane](brief.md#scenes-pane), [Quieter surfaces](brief.md#quieter-surfaces).

- [ ] T275 — Move the scene count into the filter field
  - Spec: Count, [scene sidebar](brief.md#scene-sidebar). Files: `src/ui/sidebar.{ts,css}`, the shared filter field and its Projects use; `sidebar`, `projects-screen` tests.
  - Now: from ten scenes up, at the default 280 px, the count has a row of its own and the head is 72 px high instead of 47 px. T249 reserved that row so that filtering moves nothing; keep that guarantee.
  - Done when: with Terminal the head is one row at 220, 280 and 480 px and each interface size. The placeholder isn't clipped, and the field and first row stay at the same height before, during and after a query, with no match and after clearing. A long query scrolls inside the field without touching the count or clear button. Check no scenes, one scene, the overlay at 390 px and the unchanged Projects filter.

- [ ] T276 — Drag a scene to move it
  - Spec: Drag to move, [moving scenes](brief.md#moving-scenes). Files: `src/ui/{sidebar,move-scene,desk}.ts`, `sidebar.css`; `sidebar`, `move-scene`, `desk` tests.
  - Reuse `moveScene` and Move scene's availability. Use pointer events, as the pane's resize handle does: native drag and drop could drop text into the script.
  - Done when: dragging a scene up, down, to the start and to the end gives the same script, caret, annotations, page breaks and single undo step as the dialog. In Terminal, drag from scene 3 to beyond the visible rows. Check two scenes with one heading, text before the first heading, a closing transition, the overlay, a plain click, the scene preview staying hidden, and every cancel in the spec. Dragging does nothing with a filter, while reading, over the title page, an overview, a comparison or a version, or while Tir holds the script.

- [ ] T277 — Fit the shortcut sheet without scrolling
  - Spec: Keyboard shortcuts, [design](design.md#keyboard-shortcuts). Files: `src/ui/shortcuts.{ts,css}`; `shortcuts`, `sheets` tests.
  - Now: 869 px of content in 826 px, cutting off the last row, while the first column is half empty.
  - Done when: `scrollHeight` equals `clientHeight` at 1440 × 900 with Standard text, every shortcut is still listed once, and the two-column and one-column layouts read in a sensible order.

- [ ] T278 — Make the featured project shorter
  - Spec: Projects, [design](design.md#projects). Files: `src/ui/projects-screen.css`; the `projects` flow.
  - Now: about 420 px high when it spans the width, set by its 337 px cover column, and mostly plain selection colour.
  - Done when: at most 290 px high at 1440 × 900 with Standard text and more of the other projects show. Check beside up to three projects, alone, above four or more, a two-line name, a missing edit date, each interface size, and 1040, 670 and 390 px widths. Covers are uncropped and Resume writing stays in view.

- [ ] T279 — Hide spelling and formatting marks in Focus mode
  - Spec: Focus mode, [look](brief.md#look). Files: `src/ui/{script.css,formatting-check.ts,spell-check.ts}`; `formatting-check`, `spell-check`, `desk` tests.
  - Reading mode already hides these marks. Unlike reading, Focus mode keeps the checks, corrections and jumps.
  - Done when: entering Focus mode shows neither kind of mark in either theme, and leaving restores them without a re-check or a shift on the page. F7 and F8 show the one they land on until the caret leaves it. Right-click corrections, forced-break marks and Reading mode from Focus mode work as specified.

- [ ] M38-review — Check launch and the pane, then retire the plan
  - Range: end of M36-review through T279. Give T274 the most attention: repeat its cases with a scene drag, a filter, an open picker and Focus mode in progress when changes arrive. Check that a drag and an arriving draft can't act on each other's positions.
  - When everything has shipped, remove [Planned changes](brief.md#planned-changes) and this file, and leave no dangling links.
