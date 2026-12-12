# Tir functionality checklist

Use the [product brief](../brief.md) for expected behaviour, [command definitions](../../src/ui/command-records.ts) and [window keys](../../src/ui/key-records.ts) for bindings, and [desktop checks](../development.md#desktop-ui-checks) for native evidence. These boxes track the redesigned application. A visible control in the study does not establish that the command works.

## Projects and drafts

- [ ] Launch reopens the active draft. Verify missing, unreadable and empty library states, duplicate names, long names, a single project and a long list. Keep errors and folder labels readable.
- [ ] Create, open, rename and delete via pointer and keyboard. Preserve backup-specific deletion warnings and refusal to remove unrelated files. Keep focus through refresh and page counting.
- [ ] Return to the same draft with selection, scroll and history intact. Switch drafts with fresh history. Fork with the title page, rename and delete a draft, and protect the last draft.
- [ ] Import Fountain and FDX as a project or draft. Keep source files unchanged and show warnings with locations. Covers follow project identity through rename, fork and restore.
- [ ] Export PDF with and without title page, FDX and Fountain. Check printed breaks, Fountain loss warnings, PDF refusal, Downloads naming, no overwrite and confirmation. Export the draft on screen even after a failed save.

## Writing and shortcuts

- [ ] Keep Undo and Redo visible, correctly disabled and scoped to the script. Verify typing immediately after pointer activation, active formatting at the caret and selection across multiple paragraphs.
- [ ] Exercise bold, italic and underline (Ctrl+B, Ctrl+I, Ctrl+U) and dual dialogue (Ctrl+Alt+D) via controls and shortcuts. Preserve Centre (Ctrl+E) and forced break (Ctrl+Enter), including refusal to split paired dialogue.
- [ ] Exercise all eight element conversions (Ctrl+1 through Ctrl+7 and Ctrl+0), Enter, Tab, Shift+Tab, Backspace, parentheticals, printed capitals and stored case. Keep the current element visible.
- [ ] Verify drag selection across pages, both depth-0 double clicks, offscreen Copy, Cut, middle click and internal and external paste. Check undo boundaries.
- [ ] Open the complete keyboard map from its button and Ctrl+/. Check Elements, Format, Editing, Finding and Window against the shared records. Restore focus on close.
- [ ] Cycle regions with F6 and Shift+F6. Escape closes the innermost overlay first. Keep active, disabled, focused and warning states distinguishable in both themes. Guard shortcuts and buttons together while an operation is pending.

## Navigation and writing aids

- [ ] Collapse and reopen Scenes. Follow the caret, include blank headings, expose full scene names and starting pages, jump to scenes and preserve the sidebar preference.
- [ ] Edit title, credit, authors, source, contact and optional draft/date with the live preview. Return to the script with Escape. Keep title fields independent from script history.
- [ ] Check Go to Page (Ctrl+G), scrolling versus caret movement, zoom from 50% through 200%, unclipped controls and horizontal scrolling. Keep page starts and PDF output independent of theme and zoom.
- [ ] Toggle Focus (Ctrl+Shift+F). Reveal the toolbar at the top edge without moving the page or interrupting drag selection. Retain keyboard access to hidden regions.
- [ ] Find (Ctrl+F) with match count, previous/next, match case and whole word. Replace one and undo Replace all in one step. Escape returns to the match.
- [ ] Check autocomplete acceptance and dismissal, F7 spelling choices and dictionary addition, F8 formatting findings and suppression. Verify keyboard announcements and caret visibility. Keep marks out of exports.

## Saving, backup and recovery

- [ ] Exercise autosave, Ctrl+S, save before switching or closing, failures, conflict recovery via FDX and the close warning. Never show a successful backup for newer unsaved work.
- [ ] Open backup from both views, including empty Projects. Verify local save state independently of disconnected, pending, sending, up to date, offline with queued work, incoming, updating, diverged, paused and failed backup states.
- [ ] Check last successful backup, repository and library details. Exercise Back up now, Resume backup, connect, change repository and Review backup using isolated fixtures. Preserve destination checks, cancellation, failure handling and restart confirmation.
- [ ] Verify incoming changes to a clean draft, the Load action when work is held, save before loading, remote deletion and preserved divergent copies. Check keyboard focus when the banner disappears.
