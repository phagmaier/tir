# Tir: product decisions

Tir is a local desktop editor for writing feature-film spec screenplays. It is built for one writer on NixOS. The editor shows pages as they will print, not source markup. Custom templates, production revisions and locked pages, outlines, notes, scene reordering and draft comparison or merging are outside the current scope, not a backlog.

## Terms

- **Library**: the folder containing all projects and the writer's dictionary; it is also the local Git repository once initialized.
- **Project**: one screenplay, with one or more independent **drafts**. Each draft has its own title page. The **active draft** is the one the project reopens.
- **Fork**: copy the active draft as it stands, including its title page, into a new active draft. Neither draft changes the other afterward.
- **Element**: one typed paragraph of the script, such as a Scene Heading or Dialogue.
- **Saved**: the `.tir` draft and its generated Fountain copy are written locally. **Backed up**: the work has reached GitHub. The status bar reports these separately.

## Elements and keys

- The film elements are Scene Heading, Action, Character, Parenthetical, Dialogue, Transition, Shot and General. Keep General for interchange. Element shortcuts switch the current element or the elements touched by the selection, rather than inserting a new paragraph. Enter and Tab retain their screenplay roles inside the script; Tab is not a focus-navigation key there.
- Capitals in headings, cues, transitions and shots are presentation, not edits to stored text. Parentheticals keep their parentheses. Continuation marks are generated, not inserted into the draft. A forced page break cannot split a dual dialogue pair.
- The top bar gives mouse access to all elements and to bold, italic, underline and dual dialogue. Centre and forced page break are keyboard-only by choice. Fold crowded controls into menus rather than scrolling the bar. The keyboard shortcuts sheet (`Ctrl+/`) and control tooltips make keys discoverable; the command definitions and shortcut sheet are the binding reference.
- F6 cycles script, top bar, sidebar and status bar, skipping hidden regions; Shift+F6 reverses the route. Escape closes the innermost popup or dialog before returning to the script or leaving focus mode. Bars can reveal themselves for keyboard use during focus mode.

### Autocomplete

Autocomplete learns names and locations from the script and offers cue extensions, scene prefixes, times of day and transitions, including `SMASH CUT TO:`. Rank matching suggestions by use. Enter or Tab normally accepts; Tab in an empty Transition still changes element type. Moving the caret alone does not open suggestions. Accepting a suggestion is independently undoable.

## Formatting check

Formatting findings are advisory: missing dialogue below a cue, speech without a cue, unsupported scene prefixes, stray blank elements, headings with no content and near-duplicate cue names. Accept `INT.`, `EXT.`, `INT./EXT.`, `EXT./INT.`, `I/E.` and `EST.`, including a space after the slash in combined prefixes. Do not flag the blank element being written. Marks and the count do not alter the draft or print; F8 jumps to the next finding.

## Spell check

Use US English and the library's custom dictionary. Learn words in character names and locations from the script, including possessives; a typo there is not itself a spelling finding. Near-duplicate names are the formatting check's job. F7 offers spellings for the next finding, and applying a spelling is one undo step. Squiggles never print. Announce a finding at the caret and the highlighted correction without taking focus from the script.

## Title page

Use structured fields and a live print preview, not a free-form page. Place title, credit, authors and optional source in the centre; contact at bottom left, optional draft and date at bottom right. Draft and date are hidden by default. The title page is outside script numbering; the first script page is page 1 but prints no number.

## Projects

Reopen the last project on this machine on its active draft, falling back to the first listed project when the last is unavailable. With no project to open or an unreadable draft, show Projects; explain unreadable data and leave it unchanged. Projects is a separate view over the mounted editor: returning to the same draft preserves caret, scroll and undo. Switching drafts does not carry that undo history over.

Import Fountain or FDX as a new project or an additional draft. Report unsupported content or formatting with its location when known. Imports are read-only. Exports use the draft on screen, even if it could not be saved, and never replace a destination. Fountain can lose formatting or structure; explicit Fountain export warns before the Save dialog when it would. Prefer FDX for editable exchange and PDF for submissions.

Deletion is not undoable in Tir. Distinguish a matching backup, a different version, no backup found and a backup that could not be verified; never imply recoverability in the last three cases. Delete Project removes only what Tir keeps in a project; when the folder also holds anything else, such as a submission PDF or research, refuse and name what to move out.

## Scene sidebar

Each Scene Heading, including an empty one, contributes a scene. Scene numbers here are navigation only, not production numbers. The sidebar shows the starting page and follows the caret's scene. Collapse it entirely, not to a rail.

## Page position

The status bar follows the caret when editing or moving it, and the viewport when scrolling. A highlight-only update must not jump back to the caret. Go to page edits the page number in place and moves both the caret and viewport. Zoom must not change breaks; scroll sideways only when the page does not fit.

## Find and replace

Find within the active draft by displayed text, with match case and whole word options. Canonically equivalent letters and straight/curly apostrophes match; replacements affect the original text ranges. Replace all is one undo step. Escape returns to the script at the current match.

## Copy and paste

Within Tir, keep element types and supported formats. The external clipboard is plain Fountain, not HTML; pasted text is read as script, never as title-page fields. Inline text behaves like typing. Whole elements retain their types and split the receiving element when inserted inside it. Across element boundaries, Cut, Backspace, Delete and typing over a selection use the same removal rules so surviving text keeps its type.

## Look

The approved look is Refined: Ink & Brass, restrained chrome, and Night or white paper within the same dark frame. Tools sit over the page where room allows; page position, findings and backup are along the bottom with zoom and paper controls. Focus mode hides all three bars. Use the [visual references](prototype/index.html) for composition and the running app for current behaviour; prototype controls, data and variants are not part of the app.

## PDF export

Export the editor's pages, black on white, using embedded Courier Prime and its Cyrillic companion. The title page is included by default; bookmarks follow scenes. Refuse export before opening the Save dialog if Tir cannot faithfully print the draft, including unsupported glyphs or shaping, overlong dual dialogue and title fields outside the paper. The [font and shaping notes](findings.md#courier-prime) explain the coverage; do not silently substitute or clip.

## Page parity

The target is matching every page start from page 1 in Final Draft's default US Letter feature screenplay template at Normal spacing. This is separate from Tir's editor/PDF agreement and is [not verified](#known-limits-and-verification-gaps).

## Saving and backup

Save automatically, on request, and before switching the script or closing. Do not silently overwrite a changed draft. If a conflict blocks saving, preserve the draft on screen and offer recovery via FDX export followed by import as a new draft. If closing cannot save, warn before discarding; the deliberate second-close escape hatch remains.

Backup uses one private GitHub repository for the whole library, with the machine's existing Git credentials. The backup panel opens from the saved/backed-up indicator in both the status bar and the Projects top bar, so a library with no projects can be connected or moved to another repository. Offline work still saves and commits locally. Tir never merges a draft's text. When GitHub simply has work this machine lacks, Tir brings it in by itself wherever nothing local is at risk: at launch before the last draft opens, for projects and drafts not on screen, and for the draft on screen when it has no unsaved edits and the window has just regained focus. A draft on screen deleted elsewhere closes to Projects unless it has unsaved edits. While the writer is working in a draft that changed elsewhere, Tir never swaps it out; a banner offers **Load**. When both machines changed the library, Tir combines whole files: each file comes from the side that changed it, an edit beats a deletion, and the dictionary keeps every word. When both changed the same draft, GitHub's version keeps its name and this machine's becomes a copy beside it, `<Draft> (from <hostname>, <Mon D>)`, which stays on screen if it was there. The same project folder made on both becomes two projects. Tir then says once, in a dialog, what it kept twice. History is joined with an ordinary two-parent commit; no conflict markers, rebase or force-push. Backup pauses, and the panel says why, only for what Tir won't bring in: files that aren't Tir's, a newer Tir's format, or an unreadable file. Changes made outside Tir still need Tir closed; checks against external changes are not locking. No in-app history browser or restore: use [recovery into a separate library](architecture.md#recover-a-draft-from-backup-history).

## Storage

The [versioned `.tir` draft](architecture.md#the-draft-file) is authoritative; generated Fountain is a readable copy, not a second editable master. Settings are per machine, outside the backup.

## Agreed maintenance changes

These decisions describe target behaviour, not features already shipped. The [implementation queue](TASKS.md) tracks the work.

### Selecting across pages

Holding a trackpad or mouse button to select script text and scrolling toward either viewport edge keeps extending the selection from its original anchor across pages. Releasing the button ends the drag; Copy takes exactly the selected text, not just the pages still visible.

### Status bar and horizontal scrollbar

When the page is too wide for the window, the horizontal scrollbar and the status bar are separate pointer targets. The strip used to move the page left and right must not compete with the saved/backed-up indicator or formatting findings button. When the page fits, do not reserve space for a scrollbar that is not shown.

### Pointer access in focus mode

In focus mode, moving the pointer near the top edge reveals the top bar without moving the page or taking focus from the script. The bar stays usable while the pointer moves into it or focus is inside it. Moving away hides it again unless a control still needs it. Click the existing Focus mode button to leave; keyboard access, Escape and the other bars keep their existing behaviour.

### Undo and Redo buttons

Offer Undo and Redo in the writing top bar, including at narrow widths. Each invokes the active draft's existing command and is unavailable when there is no corresponding history. Clicking does not discard the script selection before the command; writing can resume immediately afterward. The buttons do not affect title-page fields or the Projects view, and the keyboard bindings stay the same.

### Findings while writing a scene

While the caret is in a scene, suppress only that scene's “nothing under its heading” finding, including while the caret is in a blank element beneath the heading. A suppressed finding has no mark, does not count, and is not an F8 stop. Moving the caret out makes the finding eligible again without an edit, if the scene still has no content. Scrolling alone does not change which scene is being written. Other findings remain advisory and keep their existing rules.

### Same-speaker continuations

Do not generate `(CONT’D)` when the same character starts a new speech after Action, however many Action elements intervene. To use it there, type it on the Character cue; there is no setting. That authored text stays in the draft and its exports. A single speech split by pagination still gets `(MORE)` and a repeated cue with `(CONT’D)` as before. The editor and PDF use the same rule, and FDX export declares it without turning off page-break continuations.

### Single-scene focus

From the writing view, focus the scene at the caret. Hide all other scenes rather than dimming them. Keep the focused scene's line breaks, page breaks and page numbers from the full draft. This is independent of regular focus mode, which only hides the bars.

Leave scene focus to navigate to an existing different scene. If you create a new Scene Heading while focused, the new scene becomes the focus so you can keep writing. Leave scene focus at the current writing position, not where you entered. The mode is not carried into another draft. If no scene contains the caret, there is nothing to focus.

Select All and Find/Replace operate only within the focused scene; a selection or navigation command must not put the caret in hidden text. Undo and Redo still use the draft's history; if a step needs to change hidden text, leave scene focus rather than edit it invisibly. Saving, backup and export still use the full draft.

### Open an existing backup on this machine

When connecting a populated private GitHub backup from another machine, Tir offers to clone it instead of sending the writer to a terminal. Show the repository and destination and wait for explicit confirmation. Use the current library folder if it is empty or contains only unused Tir setup state; if it contains local work, other files or meaningful Git state, ask for a separate new or empty folder through the native picker. Never overwrite, merge into or push from the original library as part of cloning.

Keep the private-repository and readable-library checks. After success, open the clone as the library and use the same repository for backup. If switching libraries requires a restart, disclose it before confirmation and handle it from Tir. Cancellation, a refused repository, a failed download or an unsafe destination must not switch the active library or damage either location. Connecting an empty private repository to back up the current library is unchanged.

## Known limits and verification gaps

- **Final Draft:** FDX exchange is implemented; neither opening and editing a Tir export in desktop Final Draft nor exact pagination has been verified there. Story Architect import, Tir round trips and PDF reconstruction do not substitute. The [two independent checks](findings.md#final-draft-verification) are deferred until access is available. Fountain export's loss reporting was checked in Tir; output from that trial was not opened in another Fountain app.
- **PDF:** Right-to-left and shaping-dependent text are deliberately unsupported, and font coverage is not all Latin or all Cyrillic in every style. See [PDF export](#pdf-export).
- **Installed UI:** The v1.0.0 package passed an isolated WebKitGTK smoke check on X11 at 1440 px and 900 px and a narrow-window check under nested Wayland. Checked top-bar fitting, keyboard focus, caret and zoom near the status bar, autocomplete and spelling on X11, populated Projects, save on close and reopen, and PDF export through the native picker. The writer has not yet tried this look in their usual Hyprland session. A scene row's time of day is not dimmed as in the prototype.
- **Accessibility:** Native Orca/AT-SPI checks covered suggestions and the inline spelling cue, including generated audio for the latter. No human listening check, other screen reader or broader accessibility audit is recorded.
- **Storage and backup:** Filesystem evidence covers local Btrfs and disposable VFAT; no power-loss, exFAT or network-filesystem verification. Very large Git histories can make draft dates fall back to file times. Packaged v1.0.0 passed backup, close–pull–reopen between two isolated clones, and opening an older draft in a separate library. In-app sync passed in isolated WebKitGTK dev trials, two Tir trials and a plain clone sharing a local bare repository: bringing the other machine's draft in before it opens at launch, reloading a clean draft on regaining focus, the banner with F6, Escape and **Load**, and, after offline edits to the same draft on both, both versions kept under the decided names with the copy staying on screen (caret and undo kept), the dialog closing on Escape, the other trial taking the combined history as a fast-forward, an open draft renamed and then deleted elsewhere (followed, then closed to Projects), and the same project folder made on both (two projects). Not checked natively: a combination interrupted by a real crash (automated tests cover it). The combine dialog uses Tir's message box, which shows an error icon. The Git remote was local; the public GitHub API response was observed separately. Live authenticated backup and Git Credential Manager remain unverified.
