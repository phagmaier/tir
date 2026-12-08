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
- Capitals in headings, cues, transitions and shots are presentation, not edits to stored text. Parentheticals keep their parentheses. A forced page break cannot split a dual dialogue pair.
- Type `(CONT’D)` on the Character cue to mark a new speech after Action. Tir leaves the authored suffix in the draft and its exports. If one speech splits across pages, the editor and PDF still show `(MORE)` and a repeated cue with `(CONT’D)`.
- The top bar gives mouse access to Undo and Redo, all elements, and bold, italic, underline and dual dialogue. Centre and forced page break are keyboard-only by choice. Fold crowded controls into menus rather than scrolling the bar; Undo and Redo stay buttons at narrow widths. The keyboard shortcuts sheet (`Ctrl+/`) and control tooltips make keys discoverable; the command definitions and shortcut sheet are the binding reference.
- The Undo and Redo buttons run the active draft's history, as their keys do, and are unavailable when there is no step to take. Clicking keeps the script selection and leaves the caret ready for typing. They do not act on title-page fields or the Projects view.
- F6 cycles script, top bar, sidebar and status bar, skipping hidden regions; Shift+F6 reverses the route. Escape closes the innermost popup or dialog before returning to the script or leaving focus mode. Bars can reveal themselves for keyboard use during focus mode.

### Autocomplete

Autocomplete learns names and locations from the script and offers cue extensions, scene prefixes, times of day and transitions, including `SMASH CUT TO:`. Rank matching suggestions by use. Enter or Tab normally accepts; Tab in an empty Transition still changes element type. Moving the caret alone does not open suggestions. Accepting a suggestion is independently undoable.

## Formatting check

Formatting findings are advisory: missing dialogue below a cue, speech without a cue, unsupported scene prefixes, stray blank elements, headings with no content and near-duplicate cue names. Accept `INT.`, `EXT.`, `INT./EXT.`, `EXT./INT.`, `I/E.` and `EST.`, including a space after the slash in combined prefixes. Do not flag the blank element being written. While the caret is in a scene, including a blank element beneath its heading, do not flag that scene for having nothing under its heading; moving the caret to another scene makes the finding eligible again without an edit, and scrolling alone does not. A finding left out while writing has no mark, does not count and is not an F8 stop. Marks and the count do not alter the draft or print; F8 jumps to the next finding, so it can land on an empty scene whose finding then hides while the caret is there.

## Spell check

Use US English and the library's custom dictionary. Learn words in character names and locations from the script, including possessives; a typo there is not itself a spelling finding. Near-duplicate names are the formatting check's job. F7 offers spellings for the next finding, and applying a spelling is one undo step. Squiggles never print. Announce a finding at the caret and the highlighted correction without taking focus from the script.

## Title page

Use structured fields and a live print preview, not a free-form page. Place title, credit, authors and optional source in the centre; contact at bottom left, optional draft and date at bottom right. Draft and date are hidden by default. The title page is outside script numbering; the first script page is page 1 but prints no number.

## Projects

Reopen the last project on this machine on its active draft, falling back to the first listed project when the last is unavailable. With no project to open or an unreadable draft, show Projects; explain unreadable data and leave it unchanged. Projects is a separate view over the mounted editor: returning to the same draft preserves caret, scroll and undo. Switching drafts does not carry that undo history over.

Import Fountain or FDX as a new project or an additional draft. Report unsupported content or formatting with its location when known. Imports are read-only. Exports use the draft on screen, even if it could not be saved, and never replace a destination. Fountain can lose formatting or structure; explicit Fountain export warns before the Save dialog when it would. Prefer FDX for editable exchange and PDF for submissions.

Fountain writes Scene Headings, Character cues, Transitions and Shots in the capitals Tir prints, including cue extensions. Characters that Tir prints unchanged, such as `ß`, stay unchanged. Tir only adds type markers when needed to keep the intended element. Export Fountain does not warn about printed case alone. Importing the exported file stores the exported spelling; the original `.tir` draft keeps what was typed.

A plain Fountain cue needs an uppercase or titlecase letter and no lowercase letters in its name, before any extension. For names in scripts without capitals, Tir writes `@` to mark the cue. Unmarked text without capitals is not inferred to be a cue.

Explicit Fountain exports and generated Fountain copies also disambiguate three forms for other readers: `@` on transition-like Character cues (such as `CUT TO:` or `FADE OUT.`) and cues at the top of a file without a title page that look like title fields with a value (such as `TITLE: RAY`); `!` on multiline Action whose first line looks like a cue and has letters but none with case. A standalone Transition `CUT TO:` stays plain. These extra markers are not added to copied fragments.

FDX export enables page-break continuations but not automatic suffixes between separate speeches. Older FDX files that enable automatic suffixes still import, with a layout warning.

Deletion is not undoable in Tir. Distinguish a matching backup, a different version, no backup found and a backup that could not be verified; never imply recoverability in the last three cases. Delete Project removes only what Tir keeps in a project; when the folder also holds anything else, such as a submission PDF or research, refuse and name what to move out.

## Scene sidebar

Each Scene Heading, including an empty one, contributes a scene. Scene numbers here are navigation only, not production numbers. The sidebar shows the starting page and follows the caret's scene. Collapse it entirely, not to a rail.

**Scene focus** in the top bar shows only the scene at the caret, with its line breaks, pages and page numbers from the full draft. It is unavailable before the first heading. It is independent of regular focus mode, which only hides the bars.

Create a Scene Heading while focused to continue writing in that new scene. To navigate to an existing different scene, leave scene focus first. Leaving keeps the current writing position; switching drafts clears the mode. Select All, Find and Replace, and navigation stay in the focused scene. Select All there covers the whole scene, so Copy, Cut and Paste over it take the heading and any trailing blank element whole, also after leaving scene focus until the selection changes; a manual selection of the same text covers only text. Undo and Redo still use the draft's history and leave scene focus if the step changes hidden text. Saving, backup and export still use the full draft.

## Page position

The status bar follows the caret when editing or moving it, and the viewport when scrolling. After an edit reflows a focused scene, keep the active end of the selection visible. A highlight-only update must not jump back to the caret. Go to page edits the page number in place and moves both the caret and viewport. Zoom must not change breaks; scroll sideways only when the page does not fit.

When the page is too wide, the horizontal scrollbar sits below the status bar. The saved/backed-up indicator and formatting findings button remain clickable while the scrollbar is shown. When the page fits, there is no scrollbar strip.

## Find and replace

Find within the active draft by displayed text, with match case and whole word options. Canonically equivalent letters and straight/curly apostrophes match; replacements affect the original text ranges. Replace all is one undo step. Escape returns to the script at the current match.

## Copy and paste

Drag toward the top or bottom of the window, or scroll while holding the trackpad or mouse button, to extend the selection across pages from the original anchor. Release the button or press Escape to stop. Copy includes exactly the selected script text, even on pages no longer visible.

Within Tir, keep typed text, element types and supported formats. The external clipboard is plain Fountain, not HTML. Copied text uses printed capitals where applicable, even within part of one element, and carries no marker to say it came from within one. Pasted plain text is read as script, never as title-page fields. Only Tir's own clipboard format marks text as coming from within an element, so plain text that reads as an element arrives as one: `CUT TO:` copied from inside a Transition and copied back from another app arrives as a Transition, like an intentional Fountain Transition. Middle-click pastes the primary selection's displayed text, which is plain text too. Inline text behaves like typing. Whole elements retain their types and split the receiving element when inserted inside it. Across element boundaries, Cut, Backspace, Delete and typing over a selection use the same removal rules so surviving text keeps its type.

## Look

The approved look is Refined: Ink & Brass, restrained chrome, and Night or white paper within the same dark frame. Tools sit over the page where room allows; page position, findings and backup are along the bottom with zoom and paper controls. Focus mode hides all three bars. Moving the pointer to the window's top edge reveals the top bar over the page without moving it or taking focus from the script. The bar stays while the pointer or focus is in it or one of its menus is open, and hides again once the pointer moves away; its Focus mode button leaves the mode. Dragging a selection to the edge does not reveal it. Use the [visual references](prototype/index.html) for composition and the running app for current behaviour; prototype controls, data and variants are not part of the app.

## PDF export

Export the editor's pages, black on white, using embedded Courier Prime and its Cyrillic companion. The title page is included by default; bookmarks follow scenes. Refuse export before opening the Save dialog if Tir cannot faithfully print the draft, including unsupported glyphs or shaping, overlong dual dialogue and title fields outside the paper. The [font and shaping notes](findings.md#courier-prime) explain the coverage; do not silently substitute or clip.

## Page parity

The target is matching every page start from page 1 in Final Draft's default US Letter feature screenplay template at Normal spacing. This is separate from Tir's editor/PDF agreement and is [not verified](#known-limits-and-verification-gaps).

## Saving and backup

Save automatically, on request, and before switching the script or closing. Do not silently overwrite a changed draft. If a conflict blocks saving, preserve the draft on screen and offer recovery via FDX export followed by import as a new draft. If closing cannot save, warn before discarding; the deliberate second-close escape hatch remains.

Backup uses one private GitHub repository for the library and the machine's existing Git credentials. The saved/backed-up indicator opens the backup panel from the writing status bar or Projects top bar, including in an empty library. Offline work saves and commits locally.

Pull incoming work at launch before opening the last draft, for drafts not on screen, and for a clean draft on screen when the window regains focus. Close a remotely deleted clean draft to Projects. Never replace the draft while the writer is working in it; offer **Load** for an incoming change instead.

When both sides changed, combine whole files, not draft text. An edit beats a deletion; keep every dictionary word. For the same draft edited on both sides, GitHub's version keeps its name and the local version becomes `<Draft> (from <hostname>, <Mon D>)`. If that copy was on screen, it stays there with its caret, scroll and undo. Independently created projects at the same path both survive. Report once what was kept twice. Join history with an ordinary two-parent commit, never conflict markers, rebase or force-push.

Pause with a reason for incoming files Tir cannot accept: foreign files, newer formats or unreadable data. Close Tir before changing library files outside it; checks are not locking. No in-app history browser or restore; use [recovery into a separate library](architecture.md#recover-a-draft-from-backup-history).

## Storage

The [versioned `.tir` draft](architecture.md#the-draft-file) is authoritative; generated Fountain is a readable copy, not a second editable master. Opening an older draft refreshes an out-of-date Fountain copy without rewriting the draft, so the next backup can include the refreshed copy without edits. Settings are per machine, outside the backup.

## Agreed maintenance changes

The [implementation queue](TASKS.md) tracks rollout and review.

### Open an existing backup on this machine

When connecting a populated private GitHub backup from another machine, Tir offers to clone it instead of sending the writer to a terminal. Show the repository and destination and wait for explicit confirmation. Use the current library folder if it is empty or contains only unused Tir setup state; if it contains local work, other files or meaningful Git state, ask for a separate new or empty folder through the native picker. Never overwrite, merge into or push from the original library as part of cloning.

Tir checks the private repository’s default branch and validates its library before asking for confirmation, and says before confirmation that it will restart into the clone. It then backs up to the same repository. Cancellation, a refused repository, a failed download or an unsafe destination leaves the current library active and does not damage either location. If Tir exits while it prepares the backup or asks for confirmation, the next open removes the hidden download it left beside the current library or the chosen folder, once the Git it started has stopped and Tir can verify the download is unchanged. Tir leaves unverified files alone; [Known limits](#known-limits-and-verification-gaps) lists the downloads it keeps. Connecting an empty private repository to back up the current library is unchanged.

## Known limits and verification gaps

- **Interchange:** Desktop Final Draft editing of Tir's FDX exports and exact pagination remain unverified; see the [separate checks](findings.md#final-draft-verification). Fountain loss warnings compare the output with Tir's own reader. Cue classification was checked against fountain-js, screenplain and jouvence, not Highland, Beat, Fade In or Final Draft's Fountain import. Readers can disagree on cues with nothing under them and on unmarked names without capitals; see [Fountain cues](findings.md#character-cues-and-other-readers). PDF rejects shaping-dependent and unsupported text; see [PDF export](#pdf-export).
- **Installed UI:** v1.0.0 passed isolated WebKitGTK smoke checks on X11 at 1440 and 900 px, and a nested Wayland narrow-window check. The native trial included keyboard focus, autocomplete, spelling, Projects, save/reopen and PDF export. Scene times of day are not dimmed as in the visual reference.
- **Scene focus:** Nothing shows Select All in a scene of one empty heading. A click or typing ends it, but keys that leave the caret where it is, such as End or an arrow in scene focus, do not; a later Cut still removes the scene.
- **Accessibility:** Native Orca/AT-SPI covered suggestions and the inline spelling cue, including generated audio. No human listening check, other screen reader or broad audit.
- **Storage and backup:** Filesystem trials covered Btrfs and disposable VFAT, not power loss, exFAT or network storage. Very large Git histories may use file times for draft dates. Native sync trials used a local bare remote and covered launch and focus pulls, the **Load** banner, conflicts, renames and deletion. Crash-interrupted combination has automated but not native coverage. Live authenticated GitHub and Git Credential Manager remain unverified. A hidden download left when Tir exited stays until a later backup open beside the same library or folder. Tir keeps changed downloads, downloads it never recorded, downloads from older versions that recorded only the folder’s identity, and downloads Git was writing to when Tir exited or a Git step failed, even if Git cleaned up after itself. These stay as hidden `.tir-open-backup-*` folders beside the library or chosen folder. If Tir exits while cleaning up, or cannot put back an entry that changed, what it had moved stays in a hidden `.tir-cleanup-backup-*` folder there.
