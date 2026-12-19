# Tir: product decisions

Tir is a local desktop editor for feature-film spec screenplays. The editor shows pages as they print, not source markup. Custom templates, production revisions, locked pages, outlining and live collaboration are out of scope. New features keep the single-writer workflow, the [approved look](design.md) and the printed page, and prefer an existing control or an on-demand view to a permanent new panel.

Use [architecture](architecture.md) for implementation boundaries and [technical findings](findings.md) for evidence, not as additional specs.

## Terms

- **Library**: the folder containing all projects and the writer's dictionary; it is also the local Git repository once initialized.
- **Project**: one screenplay, with one or more independent **drafts**. Each draft has its own title page. The **active draft** is the one the project reopens.
- **Duplicate draft**: copy the active draft as it stands, including its title page, into a new active draft. Neither draft changes the other afterward.
- **Restore**: copy a recorded version of the active draft, including its title page, into a new active draft. Neither draft changes the other afterward.
- **Element**: one typed paragraph of the script, such as a Scene Heading or Dialogue.
- **Saved**: the `.tir` draft and its generated Fountain copy are written locally. **Backed up**: the work has reached GitHub. One status reports both: its label says where the draft stands, and its glyph, tooltip and panel where the backup does.

## Elements and keys

- Scene Heading, Action, Character, Parenthetical, Dialogue, Transition and Shot are writing elements; General is for interchange. Element shortcuts convert touched elements rather than inserting new ones. Enter and Tab keep their screenplay roles in the editor. In the script and in every field no key types a control character: Shift+Delete with nothing selected does nothing.
- Headings, cues, transitions and shots display in capitals without changing stored text. Parentheticals retain parentheses. A lone parenthesis counts as typed text for Tab and Backspace but as blank for paste.
- Dual dialogue sets the caret's speech beside the next speech, or beside the one before when the next cannot pair, never parting a pair. Where the caret's cue or the next is already marked dual, it clears that mark instead. If import or editing leaves a third speech marked after a pair, it prints unpaired but the mark can still be cleared.
- A forced break cannot split a pair. Ctrl+Enter on the first cue starts a new page with both speeches. It cannot add a break anywhere else in the pair. A break already in an imported or older draft still prints as saved; Ctrl+Enter there removes it.
- Each page a forced break starts, typed, kept from an older draft or imported, shows a quiet mark in its top margin, level with the page number; a natural page turn and page 1 show none. Hovering it, or a collapsed caret in the element that starts the page, explains how to remove the break. The mark is no formatting finding and is never printed, exported or copied, and a version preview shows none.
- The caret never rests between elements. Where a double-click in the page's margin misses text, it goes to the end of the element above, or with none above to the start of the first element, and typing, Enter, Tab, paste and every shortcut act there.
- The writer adds `(CONT’D)` after intervening Action; keep that suffix in drafts and exports. An automatic page split in a speech adds `(MORE)` and a repeated cue with `(CONT’D)` in the editor and PDF. Do not double an existing suffix, even with a straight apostrophe.
- Undo and Redo act on draft history, are disabled without a step to take, and preserve script selection and typing focus. Keep them out of Projects and title fields. Centre, forced page break and typewriter scrolling remain keyboard-only. See the [writing header](design.md#writing-header) and [status bar](design.md#status-bar) for control placement. The shortcut sheet, [command definitions](../src/ui/command-records.ts) and [window keys](../src/ui/key-records.ts) are the binding reference.
- F6 cycles script, top bar, incoming-change banner, sidebar and status bar, skipping unavailable regions; Shift+F6 reverses. Escape closes the innermost overlay before returning to the script, then leaves reading mode, then focus mode. Bars can reveal themselves for keyboard use in focus mode. On a button in a bar the arrow, Page, Home and End keys never reach the script: an open menu, the backup panel and the scene list use them, a field keeps them, and elsewhere they do nothing. Alt+↑, Alt+↓ and Alt+← are the exception outside a menu, the backup panel and Find: on any other button, a scene row included, they go to the previous or next scene or back as in the script, leaving the title page as Go to scene does. Where there is nowhere to go, the title page stays.
- Typing, Backspace, Delete, select all, cut, paste, Undo, Redo and the element and format shortcuts on a bar's button return focus to the script and act there once, as if pressed in it; Space and Enter still press the button. While a menu, the backup panel or Find is open, those keys on its buttons leave the script alone until Escape or a choice closes it, except that Find's buttons still undo and redo. Ctrl+F, Ctrl+G and Ctrl+Shift+G on a bar's button open Find, Go to page and Go to scene, as in the script; the first two also as their own buttons do over the title page, which the third leaves as well. An open menu and the backup panel keep these three keys out as well; in Find, Ctrl+F returns to its field and the other two do nothing. F7 and F8 are not kept out: on a row of an open menu each closes the menu and acts in the script. A dead key or Compose sequence begun on a button cannot be composed: it returns focus to the script and types nothing, [a few sequences](#known-limits-and-verification-gaps) apart. During it Backspace takes back the last key, and Escape, Enter, Tab, Delete, an arrow, Home, End or a Page key cancels it, none of them acting in the script or closing Find; any other key, such as F6 or one held with Ctrl or Alt, acts at once and ends it.
- In a modal dialog, including the shortcut sheet, typing and editing leave the script alone. Arrows, Page Up, Page Down, Home and End never scroll anything behind it. Fields, radio groups and project choices keep their own navigation; elsewhere these keys scroll only the front dialog if it overflows and do nothing if it fits.

### Autocomplete

Learn names and locations from the draft; suggest cue extensions, scene prefixes, times of day and transitions, ranked by use. Canonically equivalent spellings, such as an accent stored composed or decomposed, count as one suggestion. Moving the caret alone does not open suggestions. Enter or Tab accepts in one undoable step; Tab in an empty Transition changes the element instead. While suggestions show, Shift+Enter and Shift+Tab act as Enter and Tab, since Shift is often still down from typing a cue in capitals.

## Formatting check

Findings are advisory and never print. Check for missing cues or dialogue, unsupported scene prefixes, stray blanks, empty scenes and near-duplicate cue names. Accept `INT.`, `EXT.`, `INT./EXT.`, `EXT./INT.`, `I/E.` and `EST.`. Only `INT./EXT.` and `EXT./INT.` also allow a space after the slash.

Suppress the blank element being written and the empty-scene finding while the caret is anywhere in that scene: no mark, count or F8 stop for either. Other stray blanks still count. Moving the caret, not scrolling, updates suppression without requiring an edit. F8 can land in an empty scene and thereby hide its finding. F8 and the formatting count announce the explanations of the finding they land on, that hidden one included, without taking focus from the script. The [PDF options](#pdf-export) count every finding in the script, suppressed or not.

## Spell check

Use US English and the library's custom dictionary. Learn words in character names and locations from the script, including possessives; a typo there is not itself a spelling finding. Near-duplicate names are the formatting check's job. F7 offers spellings for the next finding; Enter or Tab, with or without Shift, takes the highlighted one, and applying a spelling is one undo step. Offer every capitalisation the dictionary holds for the typed letters, the small-letter spelling first for a word typed in mixed capitals. Squiggles never print. Announce a finding at the caret and the highlighted correction without taking focus from the script.

## Title page

Use structured fields and a live print preview, not a free-form page. Place title, credit, authors and optional source in the centre; contact at bottom left, optional draft and date at bottom right. Draft and date are hidden by default. The title page is outside script numbering; the first script page is page 1 but prints no number.

Open with Title in view. Reveal the focused field within the title page, without scrolling the script behind it. Tab past the last field to scroll the preview by keyboard. Escape or Back to script returns to the script where it was left. When Tir gives the page back after a cancelled close or brought-in work, the field the writer left has focus again, caret and selection unchanged.

## Projects

Projects features the open project with Resume writing and lists the rest by last edit. Give each project an automatic illustrated cover shared by its drafts. Show the project name as live text on the large cover when it fits and the cover face has every character. Tir counts and names these as projects (“12 projects”, “No projects yet”). Covers belong to Projects only and never appear on the title page or in exports.

**Filter projects** matches each word anywhere in the project name, in any order, ignoring case, accents and straight versus curly apostrophes. Filter the open project too, without switching drafts. Keep the order, duplicate names’ folder labels and unreadable entries. Count readable matches (“2 of 12 projects”) and distinguish “No matching projects” from an empty library or a listing failure. Escape closes a menu or dialog first, then clears the filter without moving focus, then returns to the script as usual. Reopening Projects starts unfiltered.

Reopen the last project on this machine at its active draft. If that project is unavailable, use the first readable manifest in [folder-name order](../src-tauri/src/library/listing.rs), not the most recently edited project. Show Projects when there is nothing to open or the chosen draft cannot be read; explain unreadable data and leave it intact. Returning from Projects to the same draft preserves caret, scroll and undo; switching drafts starts fresh history. Opening another draft, or any draft after a restart, puts a caret, never a selection, where the writer left that draft on this machine and shows the view they left, even with the caret scrolled out of it: the first line fully in view returns as far below the bars as it was, scaled to the current zoom, under the current bars and window width, with the same share of any sideways scroll. The view behind the title page, a version preview or Projects is the one left. The place follows the draft's identity through renames, but not to a copied project folder, a duplicate draft, a restored version or another library. If the text changed, the caret and the view's first line each go to the same element only where its text, or for repeated text its neighbours, still identifies it. Without the caret's element the draft opens at the start; without the line's, Tir scrolls to the caret. Keeping a place never changes the script, its edit date or backup.

**Duplicate draft…** in the draft menu asks for a name, saves current edits and opens the copy at the start with its own identity. If saving or creating the copy fails, the original stays on screen.

Import Fountain or FDX as a project or an additional draft without modifying the source; report unsupported content or formatting with its location when known. Name a new project from the first line of the title if present. Otherwise, and for an additional draft, use the filename without its extension, dropping [control characters](#storage) and trimming whitespace. Use “Untitled” if nothing remains.

Export the draft on screen even if saving failed. Explicit Fountain export warns about detected loss before writing; use FDX for editable exchange and PDF for submissions.

Exports go straight to the machine's Downloads folder, with no Save dialog, and a toast names the file. The name is the project's, not the draft's, with hyphens for spaces: `Salt-Line.pdf`. Never replace a file: later exports of a format are `Salt-Line_2.pdf`, `Salt-Line_3.pdf`, each one past the highest number there, so the highest stays the newest even after older ones are deleted. The underscore keeps numbered exports of *Aliens* apart from the script *Aliens 2*.

The toast offers **Show in folder** for the file actually written, number included. The Export menu keeps the latest successful export in this window, even after a cancelled export or a draft switch. It selects the file in the desktop's file manager, or opens its folder, and never opens the file. A file moved away since, or a desktop that cannot show it, is explained as such, never as a failed export.

Fountain export uses printed capitals, including cue extensions, without changing stored text or warning about case alone. A plain cue needs an uppercase or titlecase letter and no lowercase letter in the name before the extension; text without capitals is not inferred to be a cue. Unchanged glyphs such as `ß` remain unchanged.

Explicit exports and generated copies add markers where other readers may misclassify a cue or Action: `@` for transition-like cues or title-field-shaped cues at the start of a script with no title page, and `!` for multiline Action starting with a cue-like line whose letters have no case. A standalone Transition `CUT TO:` stays plain. These extra markers are not added to clipboard fragments.

FDX export enables page-break continuations but not automatic suffixes between separate speeches. Older FDX files that enable automatic suffixes still import, with a layout warning.

Deletion is not undoable in Tir. Distinguish a matching backup, a different version, no backup found and a backup that could not be verified; never imply recoverability in the last three cases. **Delete draft** cannot remove the last draft. **Delete project** removes only what Tir keeps in a project; when the folder also holds anything else, such as a submission PDF or research, refuse and name what to move out.

### Comparing drafts

**Compare with** in the draft menu discloses the project's other drafts; for a project's only draft it is unavailable and says there is no other draft. Choosing one compares it with the draft on screen as it stands, unsaved edits included, without saving, switching drafts or opening the other draft. Neither draft, nor which draft is active, changes.

The comparison covers the script read-only, as a [version preview](#earlier-versions) does, under “Compared with “Early Pages””. It counts the changes from that draft to the one on screen and lists them in the on-screen script's order. Each shows both drafts, labelled with the draft's name, scene number and heading, or “Before the first scene”, and page. **Changed** marks differing words: struck through in the other draft, underlined in the draft on screen. **Added** and **Removed** show “Not in this draft” where the passage would be. Text before the first heading is compared separately. With no changes it says both scripts have the same words and elements.

Tir matches whole scenes by their text, not their position. It looks for shared words in the scene itself to recognise a rewrite. A heading or a cue alone doesn't join unrelated scenes: each removal and addition shows separately. A change of order shows once per **Moved** scene, in full in both places, with differing words marked if **Moved and changed**. Tir shows as few moves as possible, preferring to keep unchanged scenes in order when there's a choice. It can’t tell which scene the writer moved in a swap.

Identical scenes are interchangeable: Tir pairs them in whichever order needs the fewest moves. Moving copies doesn't turn an unchanged scene into another rewrite. When order still leaves open which copy was added, removed or rewritten, **Ambiguous match** shows just those copies, even if both drafts have the same number of scenes. When several scenes could be the match, including repeated headings the text can't distinguish, **Ambiguous match** counts once and shows every candidate from both drafts without pairing them. There's no merge.

Tir compares each element's type and words as displayed, in printed capitals and with canonically equivalent letters alike. Spacing, emphasis, dual dialogue, centring, forced breaks, the title page and annotations aren't compared. Esc or Back to script returns to the draft as it was left, and whatever leaves a version preview leaves a comparison. Reading ends first. A draft Tir can't read, or one saved by a newer Tir, is explained in a dialog, “Tir could not compare these drafts”, with the reason, and the draft stays on screen.

## Scene sidebar

Each Scene Heading, including an empty one, contributes a scene. Scene numbers here are navigation only, not production numbers. The sidebar shows the starting page and follows the caret's scene. Collapse it entirely, not to a rail.

Show Title page above the scene list. Show up to two lines of each heading, keeping the full heading accessible. Keep the time of day with its dash. Remember whether the writer wants the sidebar docked. In a narrow window start with it closed; Scenes opens it over the page. Dismiss it on a jump, Escape or moving outside it, without changing the docked preference.

Drag the docked pane's right edge to resize Scenes and Dialogue from 220 to 480 px. Save the width on release, per machine; Escape during the drag puts it back. Tab past the list to resize with Left and Right in 16 px steps or Home and End to the limits. Enter or a double click resets to 280 px. Stop at the space left for the pane beside the paper at 100%: dock at a window width of the saved width plus 860 px. The overlay has no handle and uses the saved width up to the window's width less 48 px, without changing the preference.

A field above the list filters it by displayed heading, location and time of day included: each word typed must appear, in any order, ignoring case, canonical differences and the kind of apostrophe. Matching rows keep their scene numbers and pages, the count reads “8 of 40”, and with no match the list says so. Empty headings show only without a filter. Typing never moves the caret; choosing a row jumps as usual and keeps the filter until it is cleared, even in another draft. While filtering, the list stops following the caret's scene; clearing restores every row and following. With a filter, Escape anywhere in the sidebar clears it and keeps focus there; the next Escape leaves Scenes as usual. F6 lands on Title page when the filter hides the current scene.

### Moving scenes

While writing a script with at least two scenes, right-click a scene row or press Shift+F10 on it. Choose **Before scene** by the other scene's current number and heading or **End of script**, then **Move**. Offer the whole script even when filtered. The current position is selected and can't be submitted. Escape returns to the row without clearing the filter. Moving is unavailable while reading or while the title page, a comparison or an earlier version covers the script.

Move the heading and everything up to but not including the next heading, so a closing transition such as FADE OUT. moves with the last scene. Text before the first heading stays first. Keep typed text, formatting, paired dialogue, manual breaks and annotations with their scene. Return to writing at the moved heading, closing the overlay. The move is one undo step. Go back stops and the dialogue review's current speech follow their text through the move, Undo and Redo.

### Dialogue review

The pane starts on **Scenes**. **Dialogue** replaces the filter and scenes with the draft's speakers and speech counts, most speeches first, ties in order of appearance. A speaker is the name before a cue's first parenthesis. Ignore case, canonical differences and the kind of apostrophe, use the most frequent spelling in capitals and don't guess that similar names are aliases. A nameless cue belongs to nobody. With no speakers, show “No dialogue in this draft”.

Pick a speaker to read their speeches in order, with the scene number (except before the first heading) and starting page. Show the entire cue, Parentheticals and Dialogue below it. Neither a page continuation nor a forced break starts a new speech. Show each side of dual dialogue under its own speaker and name the other (“dual with JONAH”). Follow edits and keep the chosen speaker across draft switches, even when they have no speeches in the new draft. The back row or Escape returns to the speakers. The next Escape leaves the pane, without clearing a hidden scene filter.

**Context** beside the speaker shows the nearest element before and after each speech, up to three lines each, with the cue for spoken words. Stop at scene headings. Treat dual dialogue as one exchange: show the partner's words under the dual note, then the next element. For a nameless partner the note reads “dual with unnamed speaker”. Keep Context on or off for the session.

Choose a speech to jump to the start of its cue, including while reading. Leave the title page or version preview first. **Go back** returns the script to its previous place without moving the review. The stripe marks the review's current speech; F6 and reopening the overlay return to it. Follow that speech through edits. If it goes, move to the next speech or, at the end, the last one left. Start at the first speech when choosing a speaker or opening a script, including Load and catch-up.

## Private annotations

[Bookmarks](#bookmarks) and [notes](#private-notes) are private annotations. They belong to their draft and stay out of pagination, Find, both clipboard formats and every export, including the generated Fountain copy.

Annotations live in the draft's `.tir` file, never in settings or a file of their own, and travel with it. They go to the private GitHub backup, the writer's other computers and the draft's recorded versions. Duplicate draft copies them. Restore as new draft brings back those the version had, including any removed since. Removing one takes it out of the draft, not out of recorded versions or the backup. Private means absent from shared script output, not from the backup: where annotations are added and listed, Tir says that the backup and the writer's other computers receive them. A version preview shows the version's script without them.

Each is anchored to the text it marks, so edits, Enter, joining elements, Undo and Redo carry it with that text; Tir never finds one again by matching text. Copying text, within Tir too, never gives an annotation a second passage. Once all its text is deleted or replaced, an annotation stays in the draft as detached, showing the text it last marked. Undoing the deletion attaches it again.

Only a draft holding an annotation, attached or detached, is saved in draft format 2. Every other draft stays in format 1, readable by earlier Tir, and a draft whose last annotation is removed returns to it. An earlier Tir refuses to open an annotated draft as saved by a newer Tir and pauses backup until it is updated, without changing anything. Divergent edits to an annotated draft combine as other draft edits do: the local copy keeps its own annotations with its own text.

### Bookmarks

**Ctrl+Shift+B** bookmarks the selected text or, with nothing selected, the word at the caret: the word it is in or just after, else the next word in the element, else the one before; an element without a word is bookmarked whole. An empty element has nothing to bookmark, and Tir says so. Adding is one undo step, and a toast says the backup and other computers get the bookmark with the draft. The key works from a bar's button as the format keys do. While reading it adds nothing and says to go back to writing first.

**Bookmarks and notes** after **Dialogue** shows the draft's annotations under a reminder that they never print or export and that the backup and other computers get them. Rows follow script order with the scene number (except before the first heading), the page, and the marked text in bold within its element's text, from shortly before it. Detached rows follow with the text they last marked. Choosing a passage jumps to its start as a Scenes row does, keeping a **Go back** stop, while reading too, and closes the overlay. Each row's remove button takes the annotation out as one undo step and is hidden while reading; focus moves to the next row's button, or to the switch once none is left. An empty pane says how to add both kinds. F6 lands on the first row, and Escape leaves the pane, leaving a hidden scene filter alone.

### Private notes

**Ctrl+Shift+M** or **Add or edit a note…** in the pane adds a note to the selected text, across elements and pages too. With just a caret in or at the end of a passage it opens a note there instead. With neither, Tir explains what to select. **Save note** or Ctrl+Enter keeps a nonblank note, including line breaks. Escape cancels. Each addition or edit is one undo step.

The pane shows the full note below its passage. **Edit note…** opens that specific note, even when notes overlap or the note is detached. **Attach to selection** puts a detached note on the selected text as one undo step; with no text selected Tir asks for a selection. While reading, notes are visible but can't be changed.

## Page position

Page status follows the caret on edits or caret movement, and the viewport on scroll or when a draft opens at its view. Highlight updates must not jump to the caret. Go to Page moves both caret and viewport. **Go to scene** (Ctrl+Shift+G) asks for a scene number in the page number's place, starting from the caret's scene, and goes to that heading's start as its Scenes row does, with the sidebar open or closed. Numbers are the full script's, as the Scenes list shows them whatever its filter. A number the draft lacks, including 0, keeps the field open and says how many scenes there are; in a draft without headings the key says so and asks for nothing. **Alt+↑** and **Alt+↓** go in the same way to the heading of the previous or next scene from the caret's, without wrapping, whatever the Scenes filter. Alt+↑ goes first to the start of the caret's own heading when the caret is elsewhere in that scene; before the first heading only Alt+↓ moves. The arrows beside the page number go to the page before or after the one shown in the same way, and are unavailable at the first and last page. **Go back** (Alt+←) returns the caret and view to where they were before the latest of these jumps and forgets that jump, so pressing it again goes back through earlier ones, up to 50. Scrolling, arrow keys, a cancelled or refused jump, one that moves neither caret nor view, and Go back itself add none, and Undo is separate. Edits carry each place along with its text; a place whose text around the caret was deleted is skipped, and one whose first line in view was deleted reveals the caret. Opening a draft, Load included, forgets them; returning from Projects or the title page keeps them. Zoom preserves breaks; Zoom out is unavailable at 50% and Zoom in at 200%. The horizontal scrollbar appears only when needed, below the status bar without covering its controls.

The percentage opens **100%**, **Fit width** and **Fit page**. Fit width leaves the docked Scenes pane, 16 px on either side of the sheet and 12 px for a scrollbar even when absent. Fit page also leaves 24 px above and below a sheet between the bars. Neither counts Find's extra desk, an overlay or hidden bars. Round down to a whole percent within 50–200% and refit as the desk changes. Keep the visible caret's line in place, otherwise the middle of the view. **100%** fixes the zoom; minus and plus and their keys fix it at the next step below or above the percentage shown. Keep the choice on this machine across restarts.

Below a rule the same menu offers **Interface text**: Standard, Large and Larger, the current one checked. A choice resizes the window's text, controls and bars at once, Projects included, leaving the script where it was on screen. It never changes paper zoom, the page, its breaks or printing, though a fit fits again to the bars' new heights. Keep it on this machine too.

## Find and replace

Find within the active draft by displayed text, with match case and whole word options. Canonically equivalent letters and straight/curly apostrophes match; replacements affect the original text ranges. Replace all is one undo step. Escape returns to the script at the current match.

Keep Find, Replace, the current match and **Load** reachable together even in a short window. If the first lines cannot scroll clear, make room on the desk above the paper until Find closes. Never reflow the script, lose the query or dismiss the update to make room.

## Copy and paste

Extend a selection across pages by dragging to an edge of the script's view or scrolling with the button held; preserve the anchor and stop on release or Escape. Copy includes selected text on offscreen pages. Only forced page breaks appear in copied Fountain, as `===`.

Tir's private clipboard type preserves typed case, element types, emphasis and whether a selection came from inside an element. External copy uses plain Fountain with printed capitals, even for fragments. Middle-click pastes displayed plain text. Parse plain text as script, never title metadata: `CUT TO:` that leaves Tir as text returns as a Transition. Inline paste behaves like typing; whole elements retain type and split a receiving element. Cut, Delete, Backspace and typing over a cross-element selection share removal rules so surviving text keeps its type.

## Look

Follow the [design doc](design.md). Light and Dark change the entire window, including Projects, paper, the title-page preview, panels and menus. In the bars, red marks only a failed local save or a destructive action, amber marks backup problems, and the formatting count stays muted.

Tools overlay the page where space allows. Focus mode hides all three bars. The pointer at the top edge reveals the toolbar without moving the page or stealing focus, except during drag-selection. Keep it visible while hovered, focused or hosting an open menu, and while the pointer crosses from it to a Find bar moved below it. Its Focus mode button exits the mode.

**Reading mode** is read-only, unlike Focus mode. The header's Reading mode button, or Ctrl+Shift+R from the script or a bar, enters or leaves it, from Focus mode too, where the bars and a docked Scenes pane return as outside it, with the page at the same height; Focus mode is unavailable while reading. There is no caret, and Tab moves on to the next control. **Back to writing** with its Esc cap takes the place of Undo, Redo, the formats and the element picker, and Find hides its replacement row. No key, paste, drop or command changes the script, even relayed from a bar. Selection, across pages too, select all, copy, Find, scene, page and bookmark jumps, Go back and Export work. Spelling underlines, formatting and forced-break marks and any open suggestion or spelling list go, and the formatting count hides in its place; printed `(MORE)`, `(CONT’D)` and page numbers stay. From the script, or with nothing focused, Page Down and Space go to the next page, Page Up and Shift+Space to the previous, and Home and End, with Ctrl too, to the first and last, each putting the page's top just below the header, where page 1's sits at the start. The page being read is the one in view, whatever the selection. Where the rest of a page doesn't fit, Page Down first scrolls by the usable height less a line until the page's foot shows, and Page Up likewise; at the last page's foot and page 1's top they stop. Paging adds no **Go back** stops and goes on from where a jump lands. Back to writing, the Reading mode button, Ctrl+Shift+R, or Escape once inner overlays have closed returns the writing mode, caret, view and undo history as they were; if reading moved the selection or the view, the place read last becomes a **Go back** stop: the selection's head if the head's line shows, even partly, between the bars, or else the first line in view, so a whole-script selection never sends it to the end. Projects, the title page, a version preview, a draft action, **Load**, a catch-up and going to an export or formatting problem end reading first. Reading saves nothing and doesn't change the place Tir keeps.

Typewriter scrolling is optional: Ctrl+Shift+T turns it on or off from the script or a bar, with a toast saying which, and Tir remembers it on this machine. While it is on, each edit at the caret (typing, deleting, Enter, Tab, paste, Undo, Redo, an element or format key) brings the caret's line to the middle of the usable height: between the bars, or of the window in Focus mode. Near the top of the script the line stays where it is. Room on the desk below the last page, never paper, lets the last line get there. Only edits move the view: scrolling, selection, Find and Replace, jumps, Go back and a reopened place behave as they do with it off. Printing and breaks don't change.

## PDF export

Export the editor's pages, black on white, using embedded Courier Prime and its Cyrillic companion. Bookmarks follow scenes. Offer one title page choice per export, starting on **Standard** each time. Never edit the saved title page to make a submission copy.

| Choice | First sheet | PDF document properties |
|---|---|---|
| Standard | Full title page as previewed | Title and authors when supplied |
| Title only | Title in its usual place, nothing else | Title if supplied, no author |
| No title page | Script page 1 | Neither title nor author |

Explain that the last two omit writer details from the title page and document properties, **not** from the script, scene bookmarks or filename. The choice leaves script pages, numbering, Downloads naming and no-overwrite behaviour alone.

Check the draft on screen, saved or not, and export exactly the content checked. Consider only the title fields the choice prints.

- **Warnings** stay in the options. Warn about a blank title, a credit without an author on Standard, and overlapping text (name both fields). Touching edges and text in another field's blank space don't count. Then give the total [formatting findings](#formatting-check), including those hidden while writing, independent of choice and caret. Omit empty results. Announce only newly added lines when the choice changes. Warnings neither print nor block: Export proceeds without asking again, Cancel goes back.
- **Refusals** write nothing. Refuse unsupported [glyphs or shaping](findings.md#courier-prime), overlong dual dialogue, text past the page foot and title fields outside the paper. Never silently substitute or clip. Give the reason and page or field for up to six problems and count the rest.
- **Choosing a result** closes the dialog without writing. If the script, title page or draft has changed, explain and go nowhere. Otherwise open the first named title field and select its blank contents, overlapping lines or off-paper line; Escape returns to the script. Select refused characters at their first occurrence in the field or script, the first cue of an overlong pair or the whole element past the foot. The formatting count goes to the first finding, even a hidden one, and announces it as F8 does.

## Page parity

The target is matching every page start from page 1 in Final Draft's default US Letter feature screenplay template at Normal spacing. This is separate from Tir's editor/PDF agreement.

## Saving and backup

Save automatically, on request, and before switching the script or closing. Do not silently overwrite a changed draft. If a conflict blocks saving, preserve the draft on screen and offer recovery via FDX export followed by import as a new draft. If closing cannot save, warn before discarding; the deliberate second-close escape hatch remains.

Backup uses one private GitHub repository for the library and the machine's existing Git credentials. The saved/backed-up indicator opens the backup panel from the writing status bar or Projects top bar, including in an empty library. Offline work saves and commits locally.

Check for incoming work before opening the last draft, but do not wait indefinitely for GitHub. Bring in changes to drafts not on screen, including one covered by Projects, and to a clean draft on screen at [launch or when the window regains focus](architecture.md#incoming-work). Close a remotely deleted clean draft to Projects. Never replace the draft while the writer is working in it; offer **Load** instead. Save local edits before loading.

F6 lands on **Load**. Only if the message is clipped, Shift+Tab from Load reaches it. Up, Down, Page Up, Page Down, Home and End then scroll the message, not the script. Escape and bar shortcuts work as on Load. If the message fits again while focused, focus moves to Load.

Combine divergent draft edits as whole files. An edit beats deletion and the dictionary keeps all words. For different edits to the same draft file, the remote keeps its name; the local copy becomes `<Draft> (from <hostname>, <Mon D>)`. If already open, the local copy stays on screen with its editing state unless the writer chose **Load**, which opens the remote version. Keep independently created projects at the same path and report duplicates once. Join history with an ordinary two-parent commit, never conflict markers, rebase or force-push.

Pause with a reason for foreign files, newer formats or unreadable data. For recovery outside Tir, [recover into a separate library](../README.md#recover-an-older-draft).

### Earlier versions

**Earlier versions** in the draft menu lists the active draft's versions recorded in local history by date and time, newest first, including offline. The order follows each recording's date, so a version recorded on a machine whose clock was wrong can sit out of place. Tir records saved edits after a few quiet minutes and when it closes, so a saved edit is not necessarily a recorded version. The list distinguishes none recorded yet from history that could not be read, and says when older history wasn't searched, couldn't be read or couldn't be attributed to the draft, without implying that an unlisted version is recoverable. Choosing a listed version previews its title page and script read-only, page for page as Tir shows the draft, without switching drafts, saving or changing the active draft; its text can be selected, across pages as in the script, and copied. Back to script or Esc returns to the draft as it was left, with its caret, scroll and undo. A version Tir can't read is explained and the draft stays on screen.

**Restore as new draft…** in the preview asks for a name, offering the draft's name and the version's day, such as “First Draft (from Dec 14)”, or its day and time, “First Draft (from Dec 14, 3:42 PM)”, when the project already has a draft of the day's name. Restoring saves current edits, then copies the version's script and title page into a new active draft with its own identity and generated Fountain copy, and opens it at the start. The original keeps its bytes, place and recorded versions; nothing rolls the library back or replaces an open edit. If the draft on screen can't be saved, the project changed elsewhere or the new draft can't be written, nothing is restored and the preview stays. If another program changed the project file as Tir published it and Tir can't put that file back, the message names where Tir kept it. Never imply that a version Tir doesn't list is recoverable; for anything beyond this flow, [recover into a separate library](../README.md#recover-an-older-draft).

## Storage

Create new libraries in the system Documents folder under `Tir`, falling back to `~/Documents/Tir`. Keep using `~/Screenplays` if present. An explicitly configured library takes precedence. Show the library location in Backup only when known, with **Show in folder** and **Move or rename…** under it. **Show in folder** shows the library selected in its parent folder as an export's does. **Move or rename…** renames the library within its folder as [Move or rename the library](#move-or-rename-the-library) describes, so far without **Choose…** or a move to another folder.

The [versioned `.tir` draft](architecture.md#the-draft-file) is authoritative. Generated Fountain is a readable copy, not a second editable master. Opening refreshes a stale copy for the next backup without rewriting the draft until an edit is saved.

On open, import, paste into the script or a field, and replacement from Find, strip [control characters](../src/core/styled-text.ts) except tabs, line feeds and carriage returns. Preserve emphasis on the same letters. This applies to the script, title page and names, including in the refreshed copy.

Settings are per machine, outside the backup. Report a failed settings save once until a save succeeds. Closing and opening a backup still go ahead, except that opening into a separate folder requires saving the new library setting.

## Open an existing backup

When a private repository holds work the library lacks, offer **Review backup…**. Validate the default branch and show the repository, destination and restart before confirmation. Reuse the current library only if empty or containing just Tir's own `.gitignore`; otherwise ask for a separate empty folder. The handover must never merge into, overwrite work in, or push from the original library. This is not a pause button for [existing backup activity](#known-limits-and-verification-gaps).

Cancel, refusal, download failure or an unsafe destination leaves the original library active. A later open can clean up an interrupted download once Git has stopped and Tir can prove it has not changed; see [retained downloads](#known-limits-and-verification-gaps). An empty remote or one whose branch tips the library already holds can connect for backup without replacing the library.

## Planned changes

These are targets, not instructions for users of the current release. Each [task](TASKS.md#status) changes only its part of the behaviour below. Keep the single-writer workflow, the [approved look](design.md) and the printed page. Prefer an existing control or an on-demand view to a permanent new panel.

### Move or rename the library

The writer can see where the library lives, open it in the file manager, and rename it or move it to another folder on the same drive without leaving Tir. A move loses and changes nothing: every project, draft, Fountain copy and dictionary word, all [earlier versions](#earlier-versions), the backup repository, kept places and the project Tir reopens come through, and backup, incoming work and restoring carry on as before. Moving to another drive or partition, copying the library and pointing Tir at a different existing library are out of scope; the last stays a [manual settings change](architecture.md#settings) or [opening a backup](#open-an-existing-backup).

**Controls.** Under the backup panel's **Library** value, shown only when the location is known, put two quiet buttons: **Show in folder** and **Move or rename…**. Opening the panel focuses the same action as now. **Show in folder** shows the library selected in its parent folder, as an export's does, with the same fallback.

**Dialog.** **Move or rename…** closes the panel and opens a centred **Move or rename library** dialog:

- **Name**: the folder's current name, selected. Surrounding spaces are ignored. Refuse an empty name, a leading `.`, `/`, `\`, NUL, control or direction marks and more than 255 bytes, saying why under the field.
- **Location**: the folder it sits in, such as `~/Documents`, with **Choose…** opening the system folder picker there. Cancelling the picker keeps the location; while it is open the dialog does nothing.
- The resulting path and “Tir saves your work, lets a backup in progress finish, then moves the folder and restarts. Projects, earlier versions and backup come with it.”
- Cancel and the filled confirm: **Rename and restart** when only the name changes, otherwise **Move and restart**, disabled while the result is the current path or the name is refused. Escape or Cancel changes nothing and returns focus as closing the backup panel does.

The page sends only the name; Rust keeps the chosen location, as it does other [picker paths](architecture.md#file-access).

**Refusals.** Each keeps the dialog open with the reason and leaves the library, settings and backup as they were. Tir checks when the writer confirms and again just before moving, since folders can change meanwhile.

- Something else at the location already has the name, in any spelling the volume treats as the same; on such a volume a rename that changes only capitals is refused too.
- The location is on another drive or partition. Tir only renames the folder; it never copies it.
- The location is inside the library or the settings folder, or the settings folder is inside the library.
- The library's own path is a symbolic link, which a rename would move instead of the folder.
- The location's path isn't valid UTF-8, so the setting couldn't name it.
- Tir is still finishing [brought-in work](architecture.md#incoming-work), opening a backup or closing.
- The draft on screen can't be saved.

**Moving.** As when [opening a backup](architecture.md#opening-a-backup), Tir waits for draft and Projects work, makes every button, field and shortcut inert, keeps the place, settles saves and waits for settings writes. It lets a backup already running finish or reach its usual deadline, starts no other and skips the closing push, so the next push comes after the restart; the dialog says when it is waiting for the backup. Nothing moves while Git runs in the library. Tir then notes the move in the settings folder, renames the library without replacing anything, syncs both parent folders and confirms that the folder at the new path is the one it held and that Git there finds the same branch and commit. It saves the new absolute path as `library`, gives places kept for the old location the new one (dropping any already kept for the new path), keeps the reopened project and every other setting, removes the note and restarts at the same draft, caret and view. Nothing inside the library is written and no commit is made, so history, the repository and the other computer see no change.

**Failures.** If the rename fails nothing has moved: Tir explains and restarts with the library where it was. If the check after it or saving the setting fails, Tir moves the folder back, explains and restarts there; the settings stay as they were, except that a setting whose final sync failed then names the old path, with its places, as launch would put it back. If it can't move it back, it names where the library is and keeps the note for the next launch. It restarts in every case because backup has already stopped. A refusal found only after backup stops, such as a name taken meanwhile, restarts the same way.

**Interrupted move.** At launch, before choosing the library, Tir settles a note left by a move that didn't finish. With the noted folder at the new path and nothing at the old one it saves the setting as above; with the folder at the old path and nothing at the new one the move never happened. Either way it removes the note. Otherwise, or if the note can't be read, it creates and opens no library and names both paths and the note, so an empty library never stands in for the writer's. Tir recognises the folder by an identity that survives a reboot.

**Left behind.** Downloads kept by an earlier [backup open](#known-limits-and-verification-gaps) beside the old location stay there: later sweeps look only beside the new one.

**Decisions.** The writer chose same-drive moves only. The controls join the Library row, which already shows the location and opens from Projects, rather than adding a control to Projects. Rename and move share one dialog because a rename is a move within the same folder. Tir restarts rather than rebinding the open library because its locks, Git and the backup worker hold the path; this reuses the backup handover. The setting is an absolute path, as opening a backup writes it. The page names the broken name rule; Rust refuses any name it can't use with one general reason as a backstop. The dialog says it is waiting for the backup once backup hasn't stopped within a tenth of a second, so a quiet backup doesn't flash the message. An explanation found after backup stops comes as a system message before the restart, since the page is about to go. Settings may sit in the folder that holds the library, as trials put them; only settings inside the library are refused.

## Known limits and verification gaps

- **Interchange:** Fountain warnings use Tir's reader, not other apps; see [reader differences](findings.md#character-cues-and-other-readers). PDF refuses shaping-dependent text and unsupported glyphs.
- **Desktop:** The [native regression cases](regression-cases.md) target dev builds, mostly on private X11 and some on Hyprland. Release builds were compared with dev builds for fonts and covers only. **Show in folder** was checked with Nautilus; the missing-handler fallback has Rust tests only.
- **Accessibility:** Orca/AT-SPI covered suggestions and inline spelling, and an AT-SPI listener the formatting explanations. PDF warning announcements are unverified, and the scene filter's count and no-match message are not announced. The forced-break mark's accessible name, the read-only reading script, Dialogue review's speech rows, the bookmark switch and rows, the Projects filter's count and the title preview's tab stop are unverified with Orca or AT-SPI. No broad accessibility audit or human listening check.
- **Compose on a bar button:** Tir keeps a sequence out as far as [GTK was measured to go on composing](findings.md#selection-and-input): with GTK's own table in an `en_US` locale, for keys that type ASCII, `´`, `¯` or `¸`. Keys can still reach the script after a second dead key in the sequence, from a sequence of more than two keys typed with other keys or added by the writer's own Compose file or another input method, and from the optional third key after a pair that already has a character, such as `(`, `c`, `)`. A Compose file or input method that ends a measured sequence sooner loses the next letter instead. Return to the script before starting Compose.
- **Interrupted composition:** A dead-key or Compose sequence in the script that Tir cuts short by holding the script, to close or bring in work, ends there: its keys so far stay as typed text, saved as shown, and the next sequence starts at the caret. Leaving the script to start a draft action or open a backup, by click or key, ends a sequence first. Tir waits a quarter of a second for WebKitGTK to end it. If it hasn't, the sequence stays open: until another finishes, shortcuts that wait out composition, such as Ctrl+Shift+R and F7, do nothing, and that sequence's character replaces the kept keys where they were typed. In a title field such a hold also keeps the keys so far as typed text, saved as shown, and gives the field back with its caret after them. Only holding and a cancelled close were tried on the trial display, with GTK's own Compose and dead keys; in a title field only a cancelled close. See [findings](findings.md#holds-and-interrupted-composition).
- **Pointer transfers:** A middle click pastes another program's selection into the script when it is offered as `text/plain;charset=utf-8`. One offered as `UTF8_STRING` alone, as `xclip` does by default, [is not pasted there](findings.md#selection-and-input), though Find's field takes it; other targets are untested. Text dropped from another program, into the script or a field, is unverified.
- **Storage and backup:** Trials used Btrfs, disposable VFAT, local bare Git remotes and a [live private GitHub repository](findings.md#live-backup-trial) over SSH and HTTPS. Power loss, exFAT, network storage and Git Credential Manager are unverified. Launch settled an interrupted library move natively only on Btrfs within one boot; VFAT and exFAT number folders afresh at each mount, so there a move interrupted before a remount is refused as another folder. Crash-interrupted combination has automated but not native coverage. Large histories may fall back to file times for draft dates.
- **Private annotations:** Text pasted inside a marked passage stays out of it, leaving two parts listed at the first. Dragging the whole passage elsewhere detaches the bookmark or note, as deleting it would.
- **Earlier versions:** The preview holding Escape while a draft action makes the window inert has unit tests only. `create_draft` removing its new files after a racing project-file change has Rust tests only.
- **Switching libraries:** The [switch](../src-tauri/src/backup/mod.rs) stops new pushes from the old library after installation. The [backup worker](../src-tauri/src/backup/worker.rs) can still back up to its existing remote during review and download. Switching does not cancel a push already admitted.
- **Retained downloads:** A later backup open sweeps beside its destination and current library, so downloads left beside a library that was since renamed stay there. It leaves `.tir-open-backup-*` downloads that were changed, not recorded, recorded by older identity-only versions, or left by an unfinished or failed Git phase. Interrupted cleanup or a changed entry that cannot be put back can leave `.tir-cleanup-backup-*`; Tir does not sweep these.
