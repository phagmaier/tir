# Native regression cases

Choose the cases affected by the change. Use the [isolated WebKitGTK trials](../development.md#before-and-after-a-refactor) and [desktop checks](../development.md#desktop-ui-checks), not the study. Compare behaviour with the [brief](../brief.md), appearance with the [design system](design-system.md). These are probes, not a record of passing runs. See [known limits](../brief.md#known-limits-and-verification-gaps) before attributing a failure to a change.

## Projects and drafts

- **Launch:** switch drafts, restart, then try the last project missing, its manifest unreadable, and its active draft unreadable. Check the fallback project, error and untouched bytes. Distinguish an empty library from a failed listing and a folder Tir cannot access at startup.
- **Projects:** try none open, a single project, then twelve plus an unreadable entry. Include duplicate names, a 68-letter name, Cyrillic and Greek. Check folder labels, [cover lettering and identity](README.md#automatic-covers), and focus on More as page counts arrive and renamed rows move.
- **Drafts:** resume a scrolled selection with undo steps; switch with unsaved typing. Leave two drafts at different carets, switch by keyboard and pointer, rename one and restart: each returns to its caret and typing lands there. Scroll a long draft away from its caret, then switch drafts, switch projects, open the title page and switch, zoom or narrow the window and restart: the same first line returns under the bars with the caret still out of view, and page status shows the view's page until the caret moves. A fork and a copied project folder open at the start. Fork with a title page, edit the copy, reopen the original. Rename and delete by keyboard and pointer. Try deleting the last draft and a project containing `Submission.pdf`. Compare the four [backup warnings](../brief.md#projects).
- **Import:** use the native chooser for both FDX and Fountain. Create a project and add a draft to an open and a closed project. Check a styled word, forced break, title fields, omitted notes and their locations, filename with U+007F, and source bytes and modification time.

## Exports

- Export from script and title page, including after a failed save. Read back all three [PDF choices](../brief.md#pdf-export): first sheet, title and author properties, scene bookmarks and identical script pages. Reopen after Cancel and Escape. Compare the long script across themes and zooms, ignoring PDF dates and resulting offsets.
- **Warnings:** combine a spaces-only title, credit without author, Contact over the visible draft date and an empty scene under the caret. Try barely touching and blank lines too. Change choices and check which rows stay, which are announced, and where each takes focus. The footer can count fewer findings than the options.
- **Refusals:** try the second of two identical words with a refused character, a zero-width space after a wrap, a mark after a title-field tab, an off-paper second title line, overlong dual dialogue and a parenthetical past the foot. Check selected text and scroll, including from the title page. Change the draft before acting on a result. Neither jumping nor cancellation should write a file.
- **Show in folder:** export each format twice. Check the selected `_2` file via the toast and, after it disappears, End and Enter in Export. Move the file away. Decline a Fountain warning and check the previous result remains. Use a [private desktop session](../development.md#trial-pitfalls) for the file manager.

## Writing and shortcuts

- Use the [command records](../../src/ui/command-records.ts) and [window keys](../../src/ui/key-records.ts) to check the shortcut sheet, menus, folded formats and direct keys. Convert a multi-element selection, type after pointer Undo, and compare displayed capitals with stored case. Exercise automatic parentheses, Centre and forced breaks at every part of a dual pair, including removal of an imported break.
- Drag across pages in both directions, release or Escape, and copy offscreen text. Cut a cue and its dialogue, paste internally and externally, then undo each step. Compare middle click with ordinary paste. Try U+007F inside bold text, in fields and in a replacement. Check Shift+Delete at a caret and over a range.
- Compare [bar keys](../brief.md#elements-and-keys) with the same input in the script, in an open menu, on Load and in Find. From Scenes try Compose plus three hyphens, then repeat with Backspace, Escape or a shortcut mid-sequence. Type one letter and undo it. Check focus, selection and history, not just visible text.
- Delay the backup check for Delete draft and open Keyboard shortcuts. Once the question appears, try Page Down on Cancel and End after Tab leaves the dialog. Only the front dialog should scroll. Escape once and try again.
- Hold an export and try typing, shortcuts and the draft menu. With unsaved changes and a read-only drafts folder, close the window over PDF options. Cancel the close warning and reopen Export. Also try a sync catch-up with a menu open.

## Navigation and writing aids

- **Fit:** try long and short names at 1440, 900, 720 and 390 px. Cross 520 px with a menu open and a scrollbar present in only one layout. At 200% check the visible line, horizontal pan, focus and caret on both sides. In Focus mode reveal the header normally and during drag selection.
- **Scenes and pages:** wrap a heading above the visible rows, jump to a blank heading, then narrow through 1140 px with a row focused. Check the overlay, restored docking preference, arrow limits, Go to Page and scrolling away from the caret. Try a three-digit page count at both zoom limits. Filter by a place, then a time: Tab past hidden rows, choose one by Enter and by pointer, F6 with the current scene hidden, Escape from a row and from the field, and the clear button in the narrow overlay.
- **Title page:** compare fields beside and above the preview at 100%, 110%, 125% and 200%. Tab to Draft and date, edit every field, reopen, and check that script Undo never edits the title.
- **Find:** search for `Hold` among `Hold`, `hold` and `household`. Toggle both filters, replace once and undo Replace all. Compare painted selection, current and other matches and spelling underlines. Try first-line matches at 50% with Replace and Load visible, then scroll away and back.
- **Suggestions and findings:** navigate beyond five rows near the paper's foot, accept with Shift+Tab, undo, dismiss and move without typing. Add a word through F7 and relaunch. Use F8 on a heading with two findings and an empty scene whose mark disappears on arrival. Check announcements, focus and absence of marks in exports.

## Saving, backup and recovery

- Check both written files after autosave, Ctrl+S, switching and closing immediately after typing. Restore write permission after a failure. Change a draft externally and try [conflict recovery](../brief.md#saving-and-backup) without overwriting it.
- With [local bare remotes](../development.md#backup-trial), check [status priority](design-system.md#status-bar) in writing and Projects, including an empty library. Combine write failure with queued or failed backup. Try Back up now, Resume backup and changing repository. Check the last backup, location, reason and reachable actions with a long address in a short window.
- Push from another clone at launch, during editing and while Projects covers the script. Try Load by keyboard and pointer, deletion of a clean draft and divergent edits. Inspect the two copies, focus, active draft, two-parent commit and remote history.
- Review an existing backup. Cancel the folder chooser, decline restart, then accept into a separate empty folder. Compare original files, timestamps and settings at each step. Check the active library after restart, not just the confirmation.
