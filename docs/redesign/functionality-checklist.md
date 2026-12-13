# Tir functionality checklist

Use the [product brief](../brief.md) for expected behaviour, [command definitions](../../src/ui/command-records.ts) and [window keys](../../src/ui/key-records.ts) for bindings, and [desktop checks](../development.md#desktop-ui-checks) for native evidence. These boxes track the redesigned application. A visible control in the study does not establish that the command works.

## Projects and drafts

- [ ] Launch reopens the active draft. Verify missing, unreadable and empty library states, no open project, duplicate names, long names, names in Cyrillic and Greek, a single project and a list long enough to flow below the feature. Keep errors and folder labels readable.
  - T159: Projects measured with twelve projects and an unreadable entry, with none open, with one, empty and failed, against the study at 1440, 900 and 720 px in both themes, with Cyrillic, Greek, duplicate and 68-letter names.
- [ ] Create, open, rename and delete via pointer and keyboard. Preserve backup-specific deletion warnings and refusal to remove unrelated files. Keep focus through refresh and page counting.
- [ ] Return to the same draft with selection, scroll and history intact. Switch drafts with fresh history. Fork with the title page, rename and delete a draft, and protect the last draft.
- [ ] Import Fountain and FDX as a project or draft. Keep source files unchanged and show warnings with locations. Covers follow project identity through rename, fork and restore, and match the [test vectors](README.md#automatic-covers). Lettering is omitted when it does not fit or the cover face lacks a character.
- [ ] Export PDF with and without title page, FDX and Fountain from the header's Export button, by pointer and keyboard, including from the title page. The draft menu no longer lists exports. Check printed breaks, Fountain loss warnings, PDF refusal, Downloads naming, no overwrite and confirmation. Export the draft on screen even after a failed save.
  - T165: all three formats exported from the Export button by pointer and by keyboard, from the script and from the title page, with the title just typed in the file and a toast naming it; Final Draft also from focus mode. With the drafts folder read-only all three exported by pointer, and Final Draft by keyboard; the Final Draft and Fountain files held the unsaved words. Each export took the next number and left earlier files unchanged. PDF with and without the title page, the Fountain warning declined and accepted, and a PDF refused for an unsupported character, writing nothing. Both themes. Not printed breaks.

## Writing and shortcuts

- [ ] Keep Undo and Redo visible, correctly disabled and scoped to the script. Verify typing immediately after pointer activation, active formatting at the caret and selection across multiple paragraphs.
  - T164: Undo and Redo were disabled with nothing to take back, each took a click, and a letter typed straight after landed at the caret. Bold was pressed with the caret inside bold text and for a selection across two paragraphs that held some, and not after the bold text or for a selection across two paragraphs that held none. Both themes.
- [ ] Exercise bold, italic and underline (Ctrl+B, Ctrl+I, Ctrl+U) and dual dialogue (Ctrl+Alt+D) via controls and shortcuts. Preserve Centre (Ctrl+E) and forced break (Ctrl+Enter), including refusal to split paired dialogue.
  - T164: bold, italic, underline and dual dialogue each went on and off by button, by key, and from the Format menu by pointer and by Enter, with typing focus left in the script, in both themes. Dual dialogue was disabled, with its reason, outside a speech next to another. Not Centre or the forced break.
- [ ] Exercise all eight element conversions (Ctrl+1 through Ctrl+7 and Ctrl+0), Enter, Tab, Shift+Tab, Backspace, parentheticals, printed capitals and stored case. Keep the current element visible.
  - T160: a selection across two elements converted to all eight by menu and by key, and one element from both depth-0 double-clicks.
- [ ] Verify drag selection across pages, both depth-0 double clicks, offscreen Copy, Cut, middle click and internal and external paste. Check undo boundaries.
  - T166: on the kit display with xdotool, both double-clicks reached depth zero and settled at the preceding text end. Dragged down and back up across a page boundary with the wheel, kept the anchor, froze on release and Escape, and copied offscreen text including `===` between the spike's first two scenes.
- [ ] Open the complete keyboard map from its button and Ctrl+/. Check Elements, Format, Editing, Finding and Window against the shared records. Restore focus on close.
  - T166: Ctrl+/ from a narrow Scenes overlay opened the sheet, and Escape returned focus to the script after the overlay closed.
- [ ] Cycle regions with F6 and Shift+F6. Escape closes the innermost overlay first. Keep active, disabled, focused and warning states distinguishable in both themes. Keep the draft name visible and the centre controls in place at every width and name length. Guard shortcuts and buttons together while an operation is pending.
  - T160: `editor-checking` reached the status bar with F6 on Hyprland.
  - T163: the centre group kept its left edge for 9- and 55-character project names with a 26-character draft name, the draft name showed and nothing overlapped at 1440, 1040, 900, 720, 600 and 520 px. F6 then Tab went through every header control in order, and Escape returned to the script.
  - T164: the format buttons folded at 914 px on the kit's display for one-letter names and for a 58-character project name with a 26-character draft name. With keyboard focus a format button and Format showed the active background inside the accent outline; a disabled button stayed at half opacity with no background under the pointer. In a window 300 px high the element menu stayed inside the window, opened at its checked row and scrolled to both ends with End and Home. Both themes.
  - T165: with Export in the header nothing overlapped from 1440 to 520 px for short and long names, nor at 520 px with the title page open, and the Export menu stayed inside the window. F6 then Tab reached Export; Tab in its menu went on to Find, and Escape closed the menu, then returned to the script.
  - T173: across 51 widths from 1440 to 520 px in both themes, with one-letter names and with a 56-character project and 27-character draft, the writing header dropped the labels, then folded the format buttons. Neither returned. The centre group and Back to script stayed centred, the draft name stayed visible and no controls overlapped.
  - T173: at 1175 × 1300 px with a one-page draft, zooming from 100% to 120% and back hid and restored the labels with no window resize event. The draft menu opened aligned with its button each time.

## Navigation and writing aids

- [ ] Collapse and reopen Scenes from the toggle at the left of the header. Follow the caret, include blank headings, expose full scene names and starting pages, jump to scenes and preserve the sidebar preference.
  - T163: the toggle at the left of the header closed and reopened the list, and `settings.json` kept each choice.
  - T166: in both themes the dock followed Ctrl+End, editing a heading and Ctrl+Home while collapsed. At 720 and 390 px the overlay left the paper in place. A two-line row kept its full accessible name; Tab then Enter jumped to a blank scene on page 2. A click jumped back. Both jumps uncovered the caret. Title page opened from the overlay, Escape returned, F6 left the list and Shift+F6 skipped it when closed. Widening restored both docked choices.
  - T166: a heading wrapping at the foot of the list stayed in view. At 200% the caret stayed visible when narrowing from 1440 to 720 px. A single page at 110% stayed undocked at 1134 × 1310 px and docked at 1140 × 1310 px.
- [ ] Edit title, credit, authors, source, contact and optional draft/date with the live preview. Return to the script with Escape. Keep title fields independent from script history.
  - T163: Back to script in the header returned to the script from 1440 to 520 px.
- [ ] Check Go to Page (Ctrl+G), the previous and next page arrows, scrolling versus caret movement, zoom from 50% through 200%, unclipped controls and horizontal scrolling. Keep page starts and PDF output independent of theme and zoom.
  - T161: Go to Page against the arrows on 120 pages, scrolling versus the caret, page breaks and the writer's zoom at every step from 50% to 200%, and the horizontal scrollbar below the bar at 1440, 1040 and 720 px. Not PDF output.
- [ ] Toggle Focus (Ctrl+Shift+F). Reveal the toolbar at the top edge without moving the page or interrupting drag selection. Retain keyboard access to hidden regions.
  - T166: Ctrl+Shift+F entered Focus. Moving to the top edge revealed the toolbar with the same paper position and script focus; dragging there left it hidden. Leaving Focus from the Scenes overlay returned the keys to the script.
- [ ] Find (Ctrl+F) with match count, previous/next, match case and whole word. Tell a selection, a match, the current match and a spelling underline apart on one page in both themes. Replace one and undo Replace all in one step. Escape returns to the match.
  - T155: a selection, matches, the current match and a misspelling told apart on one page in both themes.
- [ ] Check autocomplete acceptance and dismissal, F7 spelling choices and dictionary addition, F8 formatting findings and suppression. Verify keyboard announcements and caret visibility. Keep marks out of exports.

## Saving, backup and recovery

- [ ] Exercise autosave, Ctrl+S, save before switching or closing, failures, conflict recovery via FDX and the close warning. Never show a successful backup for newer unsaved work.
- [ ] Open backup from both views, including empty Projects. Check every row of the [status table](design-system.md#status-bar): only a failed local save is red, only backup problems are amber, and the formatting count stays muted. Verify local save state independently of disconnected, pending, sending, up to date, offline with queued work, incoming, updating, diverged, paused and failed backup states.
  - T159: the backup panel opened from the empty Projects list.
  - T162: with a local bare remote, the footer status showed each row from a real state, in both themes at the palette's computed colours: Saved locally (slashed cloud), Saving… (clock), Saved with a clock while pending and a check once backed up, Offline (a transport that cannot resolve the host), Update waiting with the Load banner then Updating…, Backup failing and Backup paused in warning, and Not saved in danger at weight 600 over a failing backup and over a backed-up one (read-only drafts folder). Saving… stayed behind Backup failing. The count was secondary text with its own glyph and hidden at zero. The Projects header showed the backed-up state only. Not exercised: diverged, and a problem before connecting (Not backed up).
- [ ] Check last successful backup, repository and library details. Exercise Back up now, Resume backup, connect, change repository and Review backup using isolated fixtures. Preserve destination checks, cancellation, failure handling and restart confirmation.
- [ ] Verify incoming changes to a clean draft, the Load action when work is held, save before loading, remote deletion and preserved divergent copies. Check keyboard focus when the banner disappears.
