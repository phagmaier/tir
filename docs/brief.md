# Tir: product decisions

Tir is a local desktop editor for feature-film spec screenplays. The editor shows pages as they print, not source markup. Custom templates, production revisions, locked pages, outlining and live collaboration are out of scope. [Planned changes](#planned-changes) are separate from current behaviour.

Use [architecture](architecture.md) for implementation boundaries and [technical findings](findings.md) for evidence, not as additional specs.

## Terms

- **Library**: the folder containing all projects and the writer's dictionary; it is also the local Git repository once initialized.
- **Project**: one screenplay, with one or more independent **drafts**. Each draft has its own title page. The **active draft** is the one the project reopens.
- **Fork**: copy the active draft as it stands, including its title page, into a new active draft. Neither draft changes the other afterward.
- **Element**: one typed paragraph of the script, such as a Scene Heading or Dialogue.
- **Saved**: the `.tir` draft and its generated Fountain copy are written locally. **Backed up**: the work has reached GitHub. One status reports both: its label says where the draft stands, and its glyph, tooltip and panel where the backup does.

## Elements and keys

- Scene Heading, Action, Character, Parenthetical, Dialogue, Transition and Shot are writing elements; General is for interchange. Element shortcuts convert touched elements rather than inserting new ones. Enter and Tab keep their screenplay roles in the editor. In the script and in every field no key types a control character: Shift+Delete with nothing selected does nothing.
- Headings, cues, transitions and shots display in capitals without changing stored text. Parentheticals retain parentheses. A lone parenthesis counts as typed text for Tab and Backspace but as blank for paste.
- Dual dialogue sets the caret's speech beside the next speech, or beside the one before when the next cannot pair, never parting a pair. Where the caret's cue or the next is already marked dual, it clears that mark instead. If import or editing leaves a third speech marked after a pair, it prints unpaired but the mark can still be cleared.
- A forced break cannot split a pair. Ctrl+Enter on the first cue starts a new page with both speeches. It cannot add a break anywhere else in the pair. A break already in an imported or older draft still prints as saved; Ctrl+Enter there removes it.
- The caret never rests between elements. Where a double-click in the page's margin misses text, it goes to the end of the element above, or with none above to the start of the first element, and typing, Enter, Tab, paste and every shortcut act there.
- The writer adds `(CONT’D)` after intervening Action; keep that suffix in drafts and exports. An automatic page split in a speech adds `(MORE)` and a repeated cue with `(CONT’D)` in the editor and PDF. Do not double an existing suffix, even with a straight apostrophe.
- Undo and Redo act on draft history, are disabled without a step to take, and preserve script selection and typing focus. Keep them out of Projects and title fields. Centre and forced page break remain keyboard-only. See the [writing header](redesign/design-system.md#writing-header) and [status bar](redesign/design-system.md#status-bar) for control placement. The shortcut sheet, [command definitions](../src/ui/command-records.ts) and [window keys](../src/ui/key-records.ts) are the binding reference.
- F6 cycles script, top bar, incoming-change banner, sidebar and status bar, skipping unavailable regions; Shift+F6 reverses. Escape closes the innermost overlay before returning to the script or leaving focus mode. Bars can reveal themselves for keyboard use in focus mode. On a button in a bar the arrow, Page, Home and End keys never reach the script: an open menu, the backup panel and the scene list use them, a field keeps them, and elsewhere they do nothing.
- Typing, Backspace, Delete, select all, cut, paste, Undo, Redo and the element and format shortcuts on a bar's button return focus to the script and act there once, as if pressed in it; Space and Enter still press the button. While a menu, the backup panel or Find is open, those keys on its buttons leave the script alone until Escape or a choice closes it, except that Find's buttons still undo and redo. Ctrl+F and Ctrl+G on a bar's button open Find and Go to page, as in the script and as their own buttons do over the title page. An open menu and the backup panel keep these two keys out as well; in Find, Ctrl+F returns to its field and Ctrl+G does nothing. F7 and F8 are not kept out: on a row of an open menu each closes the menu and acts in the script. A dead key or Compose sequence begun on a button cannot be composed: it returns focus to the script and types nothing, [a few sequences](#known-limits-and-verification-gaps) apart. During it Backspace takes back the last key, and Escape, Enter, Tab, Delete, an arrow, Home, End or a Page key cancels it, none of them acting in the script or closing Find; any other key, such as F6 or one held with Ctrl or Alt, acts at once and ends it.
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

## Projects

The [approved redesign](redesign/README.md) features the open project with Resume writing and lists the rest by last edit. Give each project an automatic illustrated cover shared by its drafts. Show the project name as live text on the large cover when it fits and the cover face has every character. Tir counts and names these as projects (“12 projects”, “No projects yet”). Covers belong to Projects only and never appear on the title page or in exports.

Reopen the last project on this machine at its active draft; if unavailable, use the first listed project. Show Projects when there is nothing to open or the chosen draft cannot be read; explain unreadable data and leave it intact. Returning from Projects to the same draft preserves caret, scroll and undo; switching drafts starts fresh history.

Import Fountain or FDX as a project or an additional draft without modifying the source; report unsupported content or formatting with its location when known. Name a new project from the first line of the title if present. Otherwise, and for an additional draft, use the filename without its extension, dropping [control characters](#storage) and trimming whitespace. Use “Untitled” if nothing remains.

Export the draft on screen even if saving failed. Explicit Fountain export warns about detected loss before writing; use FDX for editable exchange and PDF for submissions.

Exports go straight to the machine's Downloads folder, with no Save dialog, and a toast names the file. The name is the project's, not the draft's, with hyphens for spaces: `Salt-Line.pdf`. Never replace a file: later exports of a format are `Salt-Line_2.pdf`, `Salt-Line_3.pdf`, each one past the highest number there, so the highest stays the newest even after older ones are deleted. The underscore keeps numbered exports of *Aliens* apart from the script *Aliens 2*.

The toast offers **Show in folder** for the file actually written, number included, and the Export menu keeps it for the latest export after the toast goes. It selects the file in the desktop's file manager, or opens its folder, and never opens the file. A file moved away since, or a desktop that cannot show it, is explained as such, never as a failed export.

Fountain export uses printed capitals, including cue extensions, without changing stored text or warning about case alone. A plain cue needs an uppercase or titlecase letter and no lowercase letter in the name before the extension; text without capitals is not inferred to be a cue. Unchanged glyphs such as `ß` remain unchanged.

Explicit exports and generated copies add markers where other readers may misclassify a cue or Action: `@` for transition-like cues or title-field-shaped cues at the start of a script with no title page, and `!` for multiline Action starting with a cue-like line whose letters have no case. A standalone Transition `CUT TO:` stays plain. These extra markers are not added to clipboard fragments.

FDX export enables page-break continuations but not automatic suffixes between separate speeches. Older FDX files that enable automatic suffixes still import, with a layout warning.

Deletion is not undoable in Tir. Distinguish a matching backup, a different version, no backup found and a backup that could not be verified; never imply recoverability in the last three cases. **Delete draft** cannot remove the last draft. **Delete project** removes only what Tir keeps in a project; when the folder also holds anything else, such as a submission PDF or research, refuse and name what to move out.

## Scene sidebar

Each Scene Heading, including an empty one, contributes a scene. Scene numbers here are navigation only, not production numbers. The sidebar shows the starting page and follows the caret's scene. Collapse it entirely, not to a rail.

Show Title page above the scene list. Show up to two lines of each heading, keeping the full heading accessible. Keep the time of day with its dash. Remember whether the writer wants the sidebar docked. In a narrow window start with it closed; Scenes opens it over the page. Dismiss it on a jump, Escape or moving outside it, without changing the docked preference.

## Page position

Page status follows the caret on edits or caret movement, and the viewport on scroll. Highlight updates must not jump to the caret. Go to Page moves both caret and viewport. The arrows beside the page number go to the page before or after the one shown in the same way, and are unavailable at the first and last page. Zoom preserves breaks; Zoom out is unavailable at 50% and Zoom in at 200%. The horizontal scrollbar appears only when needed, below the status bar without covering its controls.

## Find and replace

Find within the active draft by displayed text, with match case and whole word options. Canonically equivalent letters and straight/curly apostrophes match; replacements affect the original text ranges. Replace all is one undo step. Escape returns to the script at the current match.

## Copy and paste

Extend a selection across pages by dragging to a window edge or scrolling with the button held; preserve the anchor and stop on release or Escape. Copy includes selected text on offscreen pages. Only forced page breaks appear in copied Fountain, as `===`.

Tir's private clipboard type preserves typed case, element types, emphasis and whether a selection came from inside an element. External copy uses plain Fountain with printed capitals, even for fragments. Middle-click pastes displayed plain text. Parse plain text as script, never title metadata: `CUT TO:` that leaves Tir as text returns as a Transition. Inline paste behaves like typing; whole elements retain type and split a receiving element. Cut, Delete, Backspace and typing over a cross-element selection share removal rules so surviving text keeps its type.

## Look

Follow the [design system](redesign/design-system.md) and [approved study](redesign/review.html). Light and Dark change the entire window, including Projects, paper, the title-page preview, panels and menus. In the bars, red marks only a failed local save or a destructive action, amber marks backup problems, and the formatting count stays muted.

Tools overlay the page where space allows. Focus mode hides all three bars. The pointer at the top edge reveals the toolbar without moving the page or stealing focus, except during drag-selection. Keep it visible while hovered, focused or hosting an open menu. Its Focus mode button exits the mode.

## PDF export

Export the editor's pages, black on white, using embedded Courier Prime and its Cyrillic companion. Bookmarks follow scenes. Offer one title page choice per export, starting on **Standard** each time. Never edit the saved title page to make a submission copy.

| Choice | First sheet | PDF document properties |
|---|---|---|
| Standard | Full title page as previewed | Title and authors when supplied |
| Title only | Title in its usual place, nothing else | Title if supplied, no author |
| No title page | Script page 1 | Neither title nor author |

Explain that the last two omit writer details from the title page and document properties, **not** from the script, scene bookmarks or filename. The choice leaves script pages, numbering, Downloads naming and no-overwrite behaviour alone.

Warn in the options if the chosen title page would print without a title, if Standard's credit, such as “Written by”, has no author, or if printed text in two of its fields overlaps. Name both fields. Text that only touches, or sits in the other field's blank space, does not overlap. These warnings follow the choice. After them, for any choice, give the number of [formatting findings](#formatting-check) in the whole script, including those hidden while writing; moving the caret does not change it. Keep every warning in the options. None blocks or prints: **Export** goes ahead without asking again, and Cancel goes back. Choosing a warning closes the options, writing nothing, and goes to it: a title warning to the first field it names, selecting a blank field's contents or the lines that overlap, and the formatting count to the first finding in the script, announcing its explanation as F8 does, including one hidden while writing. As with a refusal, a changed draft goes nowhere and says so. A screen reader hears only the lines a change of choice adds. Check the draft on screen, saved or not, and export exactly the content checked. With nothing to warn about, say nothing.

Refuse export, writing nothing, if Tir cannot faithfully print the draft, whatever the options warned, including unsupported glyphs or shaping, overlong dual dialogue and title fields outside the paper. Check only the title fields the choice includes. The [font and shaping notes](findings.md#courier-prime) explain the coverage; do not silently substitute or clip. List each problem with its page or title field and the reason, up to six, and count the rest. Choosing one closes the list and goes to it, writing nothing. Refused characters are selected where they first occur, in the script or a title page field, and a title line off the paper is selected in its field, which the title page opens on; Escape then returns to the script as before. Overlong dual dialogue selects the pair's first cue, and text past the page foot its element. If the script or title page has changed since the check, or another draft is shown, it goes nowhere and says so.

## Page parity

The target is matching every page start from page 1 in Final Draft's default US Letter feature screenplay template at Normal spacing. This is separate from Tir's editor/PDF agreement.

## Saving and backup

Save automatically, on request, and before switching the script or closing. Do not silently overwrite a changed draft. If a conflict blocks saving, preserve the draft on screen and offer recovery via FDX export followed by import as a new draft. If closing cannot save, warn before discarding; the deliberate second-close escape hatch remains.

Backup uses one private GitHub repository for the library and the machine's existing Git credentials. The saved/backed-up indicator opens the backup panel from the writing status bar or Projects top bar, including in an empty library. Offline work saves and commits locally.

Check for incoming work before opening the last draft, but do not wait indefinitely for GitHub. Bring in changes to drafts not on screen, including one covered by Projects, and to a clean draft on screen at [launch or when the window regains focus](architecture.md#incoming-work). Close a remotely deleted clean draft to Projects. Never replace the draft while the writer is working in it; offer **Load** instead. Save local edits before loading.

Combine divergent draft edits as whole files. An edit beats deletion and the dictionary keeps all words. For different edits to the same draft file, the remote keeps its name; the local copy becomes `<Draft> (from <hostname>, <Mon D>)`. If already open, the local copy stays on screen with its editing state unless the writer chose **Load**, which opens the remote version. Keep independently created projects at the same path and report duplicates once. Join history with an ordinary two-parent commit, never conflict markers, rebase or force-push.

Pause with a reason for foreign files, newer formats or unreadable data. For recovery outside Tir, [recover into a separate library](../README.md#recover-an-older-draft).

## Storage

The [versioned `.tir` draft](architecture.md#the-draft-file) is authoritative; generated Fountain is a readable copy, not a second editable master. A draft Tir opens, a file it imports, text pasted into the script or into any field and a replacement from Find lose their control characters, which are invisible and cannot print, in the script, on the title page and in names; tabs, line feeds and carriage returns stay, and emphasis stays on the same letters. Opening alone does not rewrite the draft: its file keeps them until an edit is saved, while the Fountain copy is refreshed without them. Opening an older draft refreshes an out-of-date Fountain copy without rewriting the draft, so the next backup can include the refreshed copy without edits. Settings are per machine, outside the backup. If a settings save fails, tell the writer, and again only when a save fails after one has succeeded. Closing and opening a backup still go ahead, though opening into a separate folder stops if Tir cannot save the new library setting.

## Open an existing backup

When a private repository holds work the library lacks, offer **Review backup…**. Validate the default branch and show the repository, destination and restart before confirmation. Reuse the current library only if empty or containing just Tir's own `.gitignore`; otherwise ask for a separate empty folder. Never merge into, overwrite work in, or push from the original library during handover.

Cancel, refusal, download failure or an unsafe destination leaves the original library active. A later open can clean up an interrupted download once Git has stopped and Tir can prove it has not changed; see [retained downloads](#known-limits-and-verification-gaps). An empty remote or one whose branch tips the library already holds can connect for backup without replacing the library.

## Planned changes

These are targets, not instructions for users of the current release. Each [task](TASKS.md#status) changes only its part of the behaviour below. Keep the single-writer workflow, the [approved look](redesign/design-system.md) and the printed page. Prefer an existing control or an on-demand view to a permanent new panel.

### Returning to a draft

Remember each draft's insertion point and view on this machine, including when the writer scrolled away from the caret. Restore them after switching away or restarting. Restore a caret, not a selection that typing could replace. Follow a rename, distinguish duplicate names, and never give a different draft or library the old position. If the text changed, use a safe nearby position only when the location is clear; otherwise start at the beginning. Never change the script, its edit date or backup just to remember a place. Keep [same-draft Resume and undo rules](#projects).

### Scene jumps

Filter Scenes by displayed heading, including location and time, without renumbering or moving the caret until a choice. Support a direct jump by scene number, including blank headings, distinct from [Go to page](#page-position). Offer previous and next scene from the keyboard without wrapping. **Go back** returns to the insertion point and view before a deliberate scene or page jump, not before every scroll or arrow key. Keep this history within the open draft and separate from Undo.

### Earlier versions

From the draft menu, browse dated versions of this draft available in local history, including while offline. A saved edit is not necessarily a recorded version. Distinguish no versions from history that could not be read. Never imply an unavailable version is recoverable.

Preview the script and title page read-only without switching drafts. Restore the chosen version as a **new, named, independent draft** using the native draft, not an interchange round trip. Keep the original, save any current edits first, and never roll the whole library back. Cancelling or failing to read history leaves the current work in place. Keep the [separate-library procedure](../README.md#recover-an-older-draft) for recovery beyond this flow.

### Writing and reading

- **Typewriter scrolling** is optional. While typing, keep the writing line near the middle of the usable height where possible. Do not fight manual scrolling, selection, Find or navigation. No extra printed space or change to breaks.
- **Manual page breaks** have a quiet non-printing indicator explaining how to remove the break. Automatic breaks do not. The mark is not a formatting problem.
- **Reading mode** is read-only, unlike [Focus mode](#look). Hide caret, writing aids and editing controls. Allow selection, copy, Find without replacement, scene jumps and page-by-page reading. Provide a visible way out. Return to the previous writing mode, position and undo history without turning a reading action into an edit.

### Dialogue review

Pick a character from the current draft and read their speeches in order with scene, page and nearby context. Group cue extensions such as `(V.O.)` and `(CONT’D)` under the speaker, but don't guess that similar names are aliases. Show both participants of dual dialogue in context. A page continuation is not another speech. Jump to the original line and return without losing the review position.

### Projects and small windows

Use **Duplicate draft…** for the existing fork action. Make clear which copy opens and that the original stays independent. Search Projects by name without changing the active draft or the unfiltered order. Distinguish no matches from an empty or unreadable library.

In short windows keep the focused title field, Find controls, current match and incoming work reachable. If they cannot fit at once, let the writer get to each without losing the query or dismissing the update. Never reflow the script to make room.

### Sizing the workspace

Make the zoom value offer **100%**, **Fit width** and **Fit page**. Fit the available desk, not the entire window. Manual zoom returns to a fixed scale. Preserve existing zoom limits and fixed zoom on resize. Resize the docked Scenes pane by pointer or keyboard, with a reset to its original width. A narrow overlay must not overwrite the preferred docked width. Offer larger interface text independently of paper zoom. Keep size preferences local; none changes printing.

### Private annotations

Bookmark a place and jump back to it. Attach, edit and remove a private note on a passage. Keep both per draft and outside pagination, script search, clipboard text and all exports, including the generated Fountain copy. Keep the association through edits, Undo and scene moves; never silently attach a note to unrelated text. Make detached notes recoverable.

Decide where annotations live and what travels with a duplicated, restored or backed-up draft **before** changing storage. Private means absent from shared script output; it must be clear to the writer whether another machine receives them.

### Comparing and moving scenes

Compare two drafts of one project read-only. Identify added, removed, changed and moved scenes with enough text to check the result. Flag ambiguous matches rather than guessing from a repeated heading. No automatic merge.

Move a scene from its heading up to, but not including, the next heading. Leave text before the first heading in place. Keep typed text, formatting, paired dialogue, manual breaks and annotations with their scene. Choose a destination without having to drag. A move is one undo step.

### Reading aloud

Read the screenplay aloud locally, starting at the writer's position. Include authored content, not page furniture, private notes or generated continuations. Provide pause, resume and stop. Stop on leaving the draft or closing. No network service, transmission of script text or saved audio. If local speech is unavailable, explain why and leave the editor usable.

## Known limits and verification gaps

- **Interchange:** Fountain warnings use Tir's reader, not other apps; see [reader differences](findings.md#character-cues-and-other-readers). PDF refuses shaping-dependent text and unsupported glyphs.
- **Installed UI:** v1.0.0 received isolated WebKitGTK smoke checks on X11 at 1440 and 900 px and on nested Wayland at narrow width. The redesign's [checks](redesign/functionality-checklist.md) ran in dev builds, most on a private X11 display driven by script and a few on Hyprland; its release build was compared with the dev build on that display, for fonts and covers only. Orca/AT-SPI covered suggestions and inline spelling, and an AT-SPI listener the formatting explanations, not a broad accessibility audit or a human listening check.
- **Small windows:** Three layouts overflow, all in the two-row header's range of 520 px wide or less. At 300 px high the header leaves 174 px, and the title page opens with its Title field cut off at the status bar; at 390 px wide, typing in it brought it into view. In Focus mode at 390 × 400 px with Replace open, the incoming-change banner reaches up to 20 px below the window for matches at the top of the script. At 390 × 300 px with Replace open and Load waiting there is no room for a match, and Find extends below the window until Escape.
- **Compose on a bar button:** Tir keeps a sequence out as far as [GTK was measured to go on composing](findings.md#selection-and-input): with GTK's own table in an `en_US` locale, for keys that type ASCII, `´`, `¯` or `¸`. Keys can still reach the script after a second dead key in the sequence, from a sequence of more than two keys typed with other keys or added by the writer's own Compose file or another input method, and from the optional third key after a pair that already has a character, such as `(`, `c`, `)`. A Compose file or input method that ends a measured sequence sooner loses the next letter instead. Return to the script before starting Compose.
- **Pointer transfers:** A middle click pastes another program's selection into the script when it is offered as `text/plain;charset=utf-8`. One offered as `UTF8_STRING` alone, as `xclip` does by default, [is not pasted there](findings.md#selection-and-input), though Find's field takes it; other targets are untested. Text dropped from another program, into the script or a field, is unverified.
- **Storage and backup:** Trials used Btrfs, disposable VFAT, local bare Git remotes and a [live private GitHub repository](findings.md#live-backup-trial) over SSH and HTTPS. Power loss, exFAT, network storage and Git Credential Manager are unverified. Crash-interrupted combination has automated but not native coverage. Large histories may fall back to file times for draft dates.
- **Retained downloads:** A later backup open sweeps beside its destination and current library. It leaves `.tir-open-backup-*` downloads that were changed, not recorded, recorded by older identity-only versions, or left by an unfinished or failed Git phase. Interrupted cleanup or a changed entry that cannot be put back can leave `.tir-cleanup-backup-*`; Tir does not sweep these.
