# Tir: product brief

What the product should do, as the user has decided it. Points marked
*(agent-selected)* were delegated to the agent and can be reopened; all other
decisions are the user's and change only when the user changes them.
[Findings](findings.md) holds the outside-world facts these rest on. "Tir" is
a working name taken from the project directory.

## Purpose

A personal desktop screenwriting application for one writer, the user, so
they do not have to pay for one. It must be production-ready for real
writing: simple, clean, elegant, pleasant and not distracting. It runs on the
user's own machine first, which runs NixOS; portability to other systems is a
later bonus, not a V1 requirement.

The user writes in Story Architect today and has used Arc Studio and Celtx.
The user does not have Final Draft, so no Final Draft output can come from
them.

## Scope

Only feature-film screenplays. No TV, stage plays, comics, novels, or other
document types.

V1 must have:

- **Real script rendering.** The editor shows the script as it will print,
  not Fountain or markdown source.
- **Final Draft page parity**, as [Page parity](#page-parity) defines it.
- **Multiple projects**, each a screenplay, as [Projects](#projects)
  describes.
- **Drafts**, as [Drafts](#drafts) describes.
- **Scene sidebar** listing every scene for navigation, as
  [Scene sidebar](#scene-sidebar) describes.
- **Element switching** (scene heading, action, character, and so on) from a
  top bar and from keybindings, covering every element a professional
  screenwriting application provides for film, as
  [Elements and keys](#elements-and-keys) describes. Every element and
  format can be picked with the mouse; no feature needs a remembered key.
- **Keyboard shortcuts** shown in each control's tooltip and in one sheet
  of every key, as [Elements and keys](#elements-and-keys) describes
  *(the user's addition, 2026-11-29)*.
- **Find and replace**, as [Find and replace](#find-and-replace) describes.
- **Formatting check**, as [Formatting check](#formatting-check) describes.
- **Spell check** with a US English dictionary, as [Spell check](#spell-check)
  describes.
- **Title page**, as [Title page](#title-page) describes.
- **Autocomplete** for character names, cue extensions such as (V.O.) and
  (O.S.), scene heading prefixes (INT., EXT.), locations already used, times
  of day, and common transitions.
- **Copy and paste**, as [Copy and paste](#copy-and-paste) describes, and
  undo and redo.
- **Page position**: "Page 14 of 108" in the status bar, and Go to page, as
  [Page position](#page-position) describes.
- **Focus mode**: one key hides the sidebar, the top bar and the status bar.
- **Zoom** for the page.
- **Dark and light themes**, dark by default. Both keep the same dark
  frame; the theme changes only the page: dark paper in the dark theme,
  white paper in the light theme. See [Look](#look).
- **Import report**: when an imported file holds something Tir does not
  keep, such as Fountain notes, Tir lists what it left out. *(Agent-selected,
  task 7.3c: it also lists, once each, the file's layout and formatting
  that Tir sets its own way, such as margins, indents, fonts and
  highlighting, and gives a note the page it sits on.)*
- **Fountain import and export.**
- **Final Draft (`.fdx`) import and export.** Submissions go out as PDF;
  `.fdx` is for people who need to edit or produce the script, and it is
  the cleanest route for bringing scripts over from Story Architect.
- **PDF export**, as [PDF export](#pdf-export) describes.
- **GitHub backup**, as [Saving and backup](#saving-and-backup) describes.

## Not in V1

No features beyond a good screenwriting application. Extras wait until after
V1.

- Merging or comparing drafts.
- Forking a draft from an earlier point in its history.
- Browsing or restoring backup history inside the app; GitHub holds it.
- Reordering scenes by dragging them in the sidebar.
- Scene numbers and other production features: revision colours, locked
  pages.
- Notes and comments.
- Index cards and outlines.
- Reports and statistics.
- Automatic fixes for formatting-check findings.
- Right-to-left and other shaped text in PDF export. Tir keeps the
  [existing PDF coverage and refusal](#pdf-export).

The user has said the V1 list above is everything they need.

## Elements and keys

- **Elements**, Final Draft's film set: Scene Heading, Action, Character,
  Parenthetical, Dialogue, Transition, Shot, General. General is rarely
  written but keeps `.fdx` files exact *(the user kept it, 2026-11-29)*.
- **Formats**: dual dialogue, centred text, forced page break, and bold,
  italic and underline.
- **Shortcuts**, as in Final Draft: Ctrl+1 to Ctrl+7 for Scene Heading,
  Action, Character, Parenthetical, Dialogue, Transition, Shot; Ctrl+0 for
  General. Like the top bar, they change the element holding the caret, or
  every element a selection touches *(agent-selected: Final Draft's keys add
  a new paragraph unless the current one is blank; the brief asks for
  switching)*.
- **Enter** ends the element and starts the next one by Final Draft's
  Return column in [findings](findings.md#final-drafts-default-screenplay-format):
  Scene Heading → Action, Character → Dialogue, Dialogue → Action,
  Transition → Scene Heading. Inside the text it splits the element into two
  of its type, and at its start it opens an empty one of its type above
  *(agent-selected)*.
- **Tab** on an empty element changes its type by Final Draft's Tab column:
  Action → Character → Transition → Scene Heading, and Dialogue ↔
  Parenthetical. At the end of an element's text, Tab starts a new element by
  the same column, except that a cue with a name gives a Parenthetical, as
  Final Draft does ([findings](findings.md#final-drafts-keys)); elsewhere it
  does nothing. Neither Tab nor Shift+Tab moves focus out of the script
  *(agent-selected)*.
- **Top bar** shows the eight elements as one segmented control, then four
  formats: bold, italic, underline and dual dialogue *(the user's choices,
  2026-11-29: every element and format visible, from
  [prototype piece 9](prototype/09-formats-and-keys.html?v=A); then
  [piece 10](prototype/10-look.html), which took Centre and Page break out
  of the bar: "these are things almost never needed in scripts … keep as
  bindings just in case but they don't need a visual cue")*. Centre and
  Page break keep their keys and their rows in the keyboard shortcuts.
  The current element's button is highlighted, and a format's shows
  pressed where the selection has it; a click does what the button's key
  does, and the caret stays where it was. A format that cannot apply where
  the caret is, as dual dialogue outside a speech, shows dimmed and its
  tooltip says why. Every button's tooltip names its key. The buttons sit
  over the page's centre, or as near it as the title and the right end
  allow. The right end holds buttons for find and replace, focus mode and
  the keyboard shortcuts. The bar is never scrolled: as the window
  narrows, it gives up one thing at a time rather than overlap, first the
  elements' long names, then the draft's name, then the buttons' padding,
  then the format buttons for a Format menu, then the element buttons for
  a menu naming the current one; each menu lists the keys.
  *(agent-selected: that order, and folding rather than scrolling. With
  "Salt Line" and a draft named "Rewrite, Nov 2026", every button shows
  in a window 940 px wide or wider, and both menus only below 880 px.)*
- **Status bar**, along the window's bottom *(the user's choice,
  2026-11-29: "i like bar 2 with the status below")*: the paper switch and
  the zoom control at the left; the page position, the formatting count
  and the saved and backed-up indicator at the right. The backup panel
  opens above the indicator. *(agent-selected: below 720 px, "N / M" for
  the page position and the backup icon without its label.)*
- **Keyboard shortcuts**: Ctrl+/, the top bar's keyboard button, or the
  last item of the Element and Format menus opens a sheet listing every
  key Tir has, in groups; Esc closes it *(the user asked for it,
  2026-11-29; Ctrl+/ agent-selected, and Ctrl+?, GNOME's key for an app's
  shortcuts, works too)*.
- **Format keys**: Ctrl+B, Ctrl+I and Ctrl+U for bold, italic and
  underline, and Ctrl+Alt+D for dual dialogue, as in Final Draft for
  Windows. Final Draft has no key for centring or a page break: Ctrl+E
  centres and Ctrl+Enter forces a page break *(agent-selected, as word
  processors do)*. Dual dialogue, as Final Draft's, puts the speech holding
  the caret beside the speech after it, or, when none follows, beside the one
  before *(that fallback agent-selected)*; on a speech already beside
  another it puts both back in one column. Centring applies to every element
  a selection touches.
  A forced page break starts the element holding the caret on a new page,
  and the key again removes it, as Final Draft's Page Break does.
  *(agent-selected: a forced break keeps two speeches apart, so dual
  dialogue refuses to pair speeches a break parts, and the break key
  refuses to part speeches side by side.)*
- **Automatic**: capitals in scene headings, character cues, transitions
  and shots; parentheses around parentheticals; (MORE) and (CONT'D) where
  dialogue crosses a page break; (CONT'D) on a cue when the same character
  speaks again after action, as Final Draft does by default. The script
  keeps the text as typed; capitals are only how it shows and prints. A
  parenthetical gains its parentheses when it becomes one and loses them
  when it stops being one; typing ")" before the closing one steps over it,
  and Backspace in an empty one removes it, or makes it an empty Action
  when it is the script's only element *(agent-selected)*.
- **Autocomplete**: while the writer types at the end of a character cue,
  scene heading or transition, a popup below the line lists what continues
  the part being typed, ignoring case, most used in the script first, and
  grey ghost text after the caret shows the rest of the highlighted one
  (prototype piece 5). A cue offers character names, and after a "(" cue
  extensions; a scene heading offers its prefix (INT., EXT., INT./EXT.,
  I/E., EST.), after the prefix and a space the locations already used, and
  after " - " the times of day; a transition offers transitions, and an
  empty Transition lists them all before anything is typed *(2026-11-29:
  the user leaned to it, and it was recommended)*. Extensions, times and
  transitions start from Final Draft's lists
  ([findings](findings.md#final-drafts-smarttype)), and transitions also
  offer SMASH CUT TO: *(the user's addition, 2026-11-29)*.
  Enter or Tab accepts the highlighted suggestion *(Tab: the user's choice,
  2026-11-26)*, the arrows choose and Esc closes; with the popup closed these
  keys do what this section says above. In an empty Transition, Tab still
  changes the element as on any empty element, while Enter, the arrows and a
  click choose *(agent-selected)*. Accepting a prefix adds the space after
  it and accepting a location adds " - ", so the popup goes on to the next
  part, as Final Draft's Tab does. Only typing, deleting, or changing the
  caret's empty element to a Transition opens the popup; moving the caret
  closes it and opens none, even into an empty Transition. *(agent-selected: an accepted
  suggestion is written as the script writes it most often, or as Final
  Draft's list does; a part that already matches a suggestion in full opens
  nothing, so Enter after a whole name starts the dialogue; the arrows wrap
  round; at most ten suggestions show; a click on one accepts it; SMASH CUT
  TO: comes after Final Draft's transitions.)*
- **Undo and redo**: Ctrl+Z undoes, Ctrl+Shift+Z and Ctrl+Y redo, and each
  puts the caret back at the change. A burst of typing is one step, and an
  element change is one step. *(agent-selected: a burst ends at a pause of
  more than half a second or when the typing moves elsewhere. Enter, and Tab
  that starts an element, begin a step that the typing straight after joins.
  Every other change is a step of its own, apart from the typing before and
  after it: an element change by key, Tab or the top bar, a format by key
  or the top bar, an accepted autocomplete suggestion, a paste and a cut.
  So Ctrl+Z after accepting a suggestion gives back what was typed, and
  Enter, Tab and a name take three presses to undo. Undo and redo open no
  autocomplete popup.)*
- **Window keys**: Ctrl+= (or Ctrl++) zooms in and Ctrl+− zooms out, as
  Final Draft's Zoom In and Zoom Out (Cmd++ and Cmd+− on a Mac,
  [findings](findings.md#final-drafts-keys)); no key resets the zoom, since
  Ctrl+0 is General. Ctrl+Shift+F turns focus mode on and off, and Esc
  leaves it, as Esc leaves Final Draft's Focus Mode, which has no key of
  its own *(Ctrl+Shift+F agent-selected, from prototype piece 5)*. F8 goes
  to the next formatting finding *(agent-selected: Final Draft's Format
  Assistant has no key; F8 is the next problem in code editors)*. F7 goes
  to the next misspelling and opens its spellings *(agent-selected: F7 is
  the spelling check in Word)*. Ctrl+F opens
  [find and replace](#find-and-replace) *(agent-selected, from prototype
  piece 5)*.
- **Moving round the window**: F6 goes from the script to the top bar,
  then to the sidebar, then to the status bar, then back, and Shift+F6
  the other way; Tab and
  Shift+Tab then move between a bar's controls, which show a focus ring,
  and Esc on one goes back to the script, before it leaves focus mode.
  The script tells a screen reader which autocomplete suggestion or
  spelling is highlighted. *(Agent-selected, task 7.3e: F6 moves between a
  window's panes in GTK, browsers and Windows, and no key of Tir's or of
  [Final Draft's](findings.md#final-drafts-keys) takes it; it lands on a
  bar's first control, or the sidebar's current scene, and passes over a
  hidden sidebar. The first F6 shows a toast naming F6 and Esc. Tab keeps
  its screenplay use in the script.)*
- **File keys**: Ctrl+O opens and Ctrl+S saves, as Final Draft's Open and
  Save ([findings](findings.md#final-drafts-keys)). Ctrl+O shows the
  Projects screen, where projects open ([Projects](#projects)). Saving is
  automatic, so Ctrl+S only saves at once what is waiting
  *(agent-selected)*; no key saves to a file picked anew.

## Formatting check

Flags:

- a character cue with no dialogue under it;
- dialogue or a parenthetical with no character cue above it;
- a scene heading that does not start with INT., EXT., INT./EXT. or
  EXT./INT. (with or without a space after the slash), I/E. or EST.
  *(EXT./INT.: the user's choice, 2026-11-27)*;
- an empty element, which adds stray blank lines;
- a scene heading with nothing under it before the next scene heading;
- near-duplicate character names, such as JHON beside JOHN.

Each finding shows as a small mark in the margin beside its element, never
printed or exported, with an explanation on hover or when the cursor is in
the element. The status bar shows the number of findings, and F8 jumps to the
next one. What the editor already enforces, such as capitals, is never
flagged. *(agent-selected, from prototype piece 1)* An empty element the
writer has just made or emptied is not flagged while the caret stays in
it.

## Spell check

The script is checked against a US English dictionary as the writer
writes, once they pause, and each misspelled word gets a squiggle on the
paper, never printed or exported.

- **The script teaches it.** Each word of a character's name, as the cues
  give it, and of a location, as the scene headings give it, is spelled
  right anywhere in the script, in any capitals, and so is its possessive
  ("Okafor's"). A typo in a cue or heading is therefore not marked *(kept
  by the user's choice, 2026-11-27)*; the formatting check asks about a
  one-off cue one letter from a recurring name.
- **Suggestions.** A right click on a squiggle, or F7 for the next one,
  selects the word and opens a menu of spellings, the script's own names
  among them, then "Add to dictionary". Choosing a spelling replaces the
  word as one undo step. *(agent-selected: the menu is autocomplete's
  popup, with its keys.)*
- **The writer's words.** An added word is spelled right in any capitals,
  and kept in the library, so it is backed up with the scripts. A
  possessive is added as its word ("Okafor"). *(agent-selected: the file
  is `dictionary.txt`, one word a line, which the writer may edit.)*
- *(agent-selected)* A word is checked as the page shows it, in capitals
  where its element shows capitals. CONT'D, POV, PRE-LAP, SFX, VFX, FX,
  MOS, MCU, OTS, OFFSCREEN, VOICEOVER, SLO-MO and WALKIE-TALKIE, which
  screenplays use and the dictionary lacks, are words. A word holding a
  digit ("21st") is not checked. A word the caret ends is not marked until
  the caret leaves it, since it may still be being typed. The dictionary
  is US English and has no accents, so British spellings ("harbour") are
  marked and an accented word is right when the dictionary has it without
  its accents ("café").

## Title page

A form with a live preview of the printed page, not free text, so the layout
stays correct and the fields map directly onto Fountain and FDX title pages.

| Field | Position | Default |
| --- | --- | --- |
| Title | centred, a third of the way down, in capitals | |
| Credit | centred below the title | "Written by" |
| Author(s) | centred below the credit | |
| Source | centred below the authors | empty, optional |
| Contact | bottom left | |
| Draft and date | bottom right | off |

The draft date is off by default because spec scripts omit it. The title page
is outside the page numbering. The script starts at page 1, which, by
screenplay convention, shows no number.

## Projects

- On launch Tir opens the last project on its active draft: the project
  last shown on this machine *(the user's choice, 2026-11-27)*. With an
  empty library, or when that draft cannot be read, it shows the Projects
  screen instead: the empty library, or the list *(the user's choice,
  2026-11-27)*. A project or draft Tir cannot read is explained in a
  message box and left as it is.
- A **Projects** screen (Ctrl+O, or a click on the project's name in the
  top bar) lists every project with its title, active draft, page count,
  number of drafts and last edit, most recent first (prototype piece 6).
  From it the user creates, opens, renames and deletes projects. Deleting
  asks for confirmation. For the project or draft being deleted, Tir
  distinguishes a matching backup, a different version at the path,
  no backup found at the path, and a backup it could not verify. Do not
  promise recovery for the last three cases. Deletion cannot be undone
  in Tir. *(Agent-selected, task 7.3i4: a draft whose saved version is in
  the known backup history of its project counts as matching even if it
  was backed up under a different name.)* *(Agent-selected: the screen
  covers the writing window, and Esc, or a click on the open project, goes back to
  the script as it was left; while it shows, the writing window's keys do
  nothing. A project's last edit is the newest of the edit dates in its
  [draft menu](#drafts); its pages are its active draft's. A folder Tir
  cannot read as a project is listed last, with why, and its menu offers
  only Delete. A new project's title page starts empty. Deleting the
  project on screen leaves the screen up with no script open.)*
  *(Agent-selected, task 7.3b: a project whose name another shares shows
  its folder, which no two share, in its row, its Delete confirmation and
  Import's list of projects.)*
  *(Agent-selected, task 7.3h4: Delete removes a folder Tir cannot read
  only when its project file says it is Tir's, or it holds a draft and
  nothing Tir does not make in a project. Otherwise Tir refuses and
  names what it found, so the writer can move that out of a damaged
  project and delete it again; a folder of another program stays
  untouched.)*
  *(Agent-selected, task 7.3h6: Delete refuses a project whose folder
  changed after the list was shown, as a `git pull` changes it, and says
  to look at it again in the list; deleting the draft on screen refuses
  one that changed on disk since Tir opened it.)*
- **Import…** uses the system's Open dialog. A Fountain file that is not
  UTF-8 text is refused, not guessed at.
- **Import** reads a Fountain or FDX file into either a new project (the
  default) or a new draft of a chosen project (the current project is
  preselected), for example when a co-writer sends back an edited `.fdx`.
- **Tir edits only files it owns.** An import makes Tir's own copy in the
  library; the original file is never modified, moved or deleted. Exports
  likewise write new files and never overwrite an import's source.
- **Export Fountain…** in the draft menu writes the draft on screen to a
  new file chosen in the system's Save dialog. *(Agent-selected, task
  7.3g2: Fountain cannot hold everything a draft can, such as a line break
  in a character cue, centring in a speech, spaces starting a line outside
  action, an empty line in a title-page field, or bold and italic crossing
  inside a word. When the draft holds any of these, Tir first lists each
  kind with the page or title-page field where it first appears and asks
  whether to export anyway (Export Fountain or Cancel). The draft keeps
  everything, and so does Export Final Draft…. A tab, which prints as one
  space, is written as a space.)*
- Scripts come over from Story Architect by exporting each one as FDX there
  and importing it into Tir as a new project.

## Scene sidebar

Each scene shows its number in order (on screen only, never printed), its
heading on one line, cut short with "…" where it is too long, and the page
it starts on. The scene containing the cursor is
highlighted, and clicking a scene jumps to it. The sidebar collapses, and
focus mode hides it. A toggle at the top bar's left end collapses the
sidebar and brings it back ([piece 8](prototype/08-sidebar-collapse.html?v=A),
A, chosen over a rail on 2026-11-26); the page centres in the space left.

*(agent-selected)* Every Scene Heading element is a scene, an empty one
included, which shows only its number and page; elements before the first
heading belong to no scene. Headings show in capitals, as they print. A
click puts the caret at the start of the heading, keeps focus in the
script, and scrolls the heading to where page 1's first line sits when the
script opens. A long list scrolls on its own and keeps the current scene in
view.

## Page position

"Page N of M" sits at the right of the status bar ("N / M" where the
window is narrow). N follows the page in view as the writer scrolls without
moving the caret. Editing or moving the caret in the script shows the
caret's page. M is the script's page count.

**Go to page**: Ctrl+G *(agent-selected: Final Draft's key,
[findings](findings.md#final-drafts-keys))*, or a click on "Page N of M",
turns N into a field in place holding the current page
([piece 7](prototype/07-go-to-page.html?open=1), A; the user's choice,
2026-11-26). Enter puts the caret at the start of that page's first line
and scrolls the page's top to where page 1's sits when the script opens;
Esc goes back to the script with the caret where it was. *(agent-selected:
a number past the last page goes to the last page; anything but a number
leaves the field open; clicking elsewhere closes it without moving;
switching to another window leaves it open for the return.)*

## Zoom, focus mode and the paper

- **Zoom** scales the pages from 50% to 200%, in steps of 50, 60, 70, 80,
  90, 100, 110, 125, 150, 175 and 200% *(agent-selected, as browsers
  step)*, from the window keys or the − and + at the status bar's left
  end, beside the zoom shown. Every line stays where it prints at any
  zoom. A zoom step keeps the caret's line where it is in the window, or
  the window's middle when the caret is out of sight, and the autocomplete
  popup keeps the interface's size at any zoom *(agent-selected)*.
- **Focus mode** fades out the sidebar, the top bar and the status bar,
  and the page
  centres in the whole window, staying where it was in height. Entering it,
  or opening Tir in it, shows "Focus mode · Ctrl+Shift+F or Esc to leave"
  at the top of the window for a moment (piece 5). Esc closes the
  autocomplete popup or the Go to page field first, when one is open.
  *(agent-selected: Go to page still works, showing the status bar while
  its field is open.)*
- **The paper switch** at the status bar's left end turns the page between dark
  and white paper, the dark and light themes ([Look](#look)).
- Clicking these controls keeps the caret and focus in the script.
- Tir remembers the zoom, the paper, focus mode and whether the sidebar is
  collapsed, and opens as it was left. It keeps them for each machine in
  its own settings file outside the library *(the user's choice,
  2026-11-26)*, so each screen keeps its own zoom and no setting becomes a
  backup commit ([architecture](architecture.md#settings)).

## Find and replace

Works within the active draft, with match case and whole word options,
Replace and Replace all. Matches are highlighted on the page, and Replace all
undoes as one step. Renaming a character with whole word and match case
changes cues and mentions in action alike, leaving extensions such as (V.O.)
intact.

*(agent-selected, from prototype piece 5)* The find bar opens under the top
bar's right end, with its query selected, or with the script's selection as
the query when that lies on one line. Match case and whole word start off.
Typing finds as it goes, from the caret; Enter and Shift+Enter go to the next
and previous match, which is selected in the script and scrolled into view,
and the bar counts the matches ("3 of 12"). Replace replaces the selected
match and selects the next, each replacement an undo step of its own. A
message gives Replace all's count, and one Ctrl+Z, in the script or on one
of the bar's buttons, undoes it. Esc closes the bar and returns to the
script with the current match selected. Opening another draft closes it.

*(agent-selected)* Find reads the text as the page shows it, so match case
finds a cue typed in small letters by its capitals. A word is letters,
accents and digits in any script: an apostrophe or a hyphen ends one, so
whole word finds ELLIS in ELLIS'S but not Tom in Tomás. A straight and a
curly apostrophe match each other.

## Copy and paste

- Within Tir, pasted text keeps its element types exactly.
- Copying to another application gives plain text laid out as Fountain, so a
  scene still reads as a script.
- Text pasted from elsewhere is read as Fountain, so a scene from a Fountain
  file or a plain-text script arrives as elements; anything ambiguous becomes
  Action.
- *(agent-selected)* A selection within one element copies text. One across
  elements copies the elements it covers whole and the part it covers of an
  element at either end, each with its type and formats; a part from an
  element's middle leaves its forced page break and dual with the element's
  start. A parenthetical's parentheses go with it.
- *(agent-selected)* Text, copied from within an element or a single
  paragraph of action from elsewhere such as a line of prose, goes in at the
  caret as typing does, and the element there keeps its type. Elements go
  in whole: in place of an empty element at the caret, before an element
  from its start, after it from its end, and inside its text splitting it as
  Enter does. A copied part of an element joins the text it is pasted
  beside, so cutting and then pasting in the same place restores the
  script. Pasting over a selection puts what is pasted where it was.
- *(agent-selected)* Cutting removes what copying takes: elements the
  selection covers whole go entirely, an element it covers in part keeps the
  rest and its type, and when both ends are covered in part, what is left of
  them joins, as Backspace joins it.
- *(Agent-selected, task 7.3e)* Backspace, Delete and typing over a
  selection across elements remove what Cut removes, so text left in an
  element keeps its type. Typing goes into what is left of an element the
  selection covers in part, the first one when both are; over whole
  elements only, the typed text takes the first one's place and type. Each
  joins the typing around it for undo.
- *(agent-selected)* A paste is part of a script, so it reads no title page
  and never changes the title page: a block of `Key: value` lines arrives as
  script. What an import would leave out (notes, boneyard, sections,
  synopses, scene numbers) is left out, without a report. A paste closes the
  autocomplete popup.

## PDF export

- The title page, included by default, then the script pages exactly as the
  editor shows them.
- **Export PDF…** in the draft menu first asks, in a dialog, whether to
  include the title page, ticked each time *(the user's choice,
  2026-11-27)*; then the system's Save dialog picks a new file. Like
  Export Fountain…, it exports the draft on screen.
- Page numbers at the top right from page 2.
- Courier Prime embedded, with Courier Prime's own Cyrillic for Cyrillic
  letters: Russian, Ukrainian, Belarusian, Bulgarian, Serbian, Macedonian,
  Kazakh and Azerbaijani print in the script's typewriter design, as the
  editor shows them. *(The user's choice, 2026-11-28, over also printing
  Greek, Vietnamese and other Latin letters in Liberation Mono, a plainer
  design.)*
- One PDF bookmark per scene, for the viewer's sidebar; invisible on paper.
  *(agent-selected: a bookmark reads as its heading prints, and an empty
  heading as "Scene 2"; a viewer numbers the pages as they print, the
  title page outside the numbering.)*
- File name "Title - Draft.pdf": the project's name and the draft's.
- Accented Latin prints as Courier Prime's own letters, whether typed whole
  or pasted as a letter and a separate accent. *(Agent-selected, task
  7.3d: a tab in the script's text takes one character's width on screen
  and on paper, as a space does; title-page tabs keep their eight-character
  stops.)*
- Tir makes no PDF that would print differently from the screen. When the
  script holds a character neither Courier Prime nor its Cyrillic has
  (Greek, emoji, Hebrew, Arabic, Chinese, accented letters outside Western
  and Central European Latin, a Cyrillic letter with a stress mark) or a
  hidden one such as a soft hyphen, dual dialogue longer than a page, or a
  title-page line wider or taller than the paper, the export stops before
  the Save dialog with a message listing each problem by page and word, or
  by title-page field. *(Agent-selected, task 7.3d: the existing export
  error message box; Tir has no other fallback font, and the writer changes
  the text.)*

## Look

- The editor shows **separate paper sheets**, exactly as they will print,
  with page numbers and (MORE) and (CONT'D) where they fall, rather than a
  continuous scroll with break lines.
- **Courier Prime** for the script, on screen and in the PDF: free, made for
  screenplays, and Courier's width, so pages match. Final Draft's own font
  cannot be bundled. Cyrillic letters take Courier Prime's own Cyrillic
  ([PDF export](#pdf-export)).
- **Paper follows the theme.** In the dark theme the page is dark with
  light text; in the light theme it is white with black text. PDFs and
  printing are always black on white. The user first accepted white paper
  in both themes, then reversed it on seeing the prototype: white paper was
  blinding in dark mode.
- The scene sidebar is on the left. The top bar holds the project and
  draft name at the left, the element and format buttons over the page,
  and the find, focus mode and keyboard shortcuts buttons at the right.
  The status bar along the bottom holds the paper switch and zoom at the
  left, and the page position, finding count and saved/backed-up indicator
  at the right.
- **The page moves no more than it must.** It scrolls sideways only when
  it is wider than the room beside the sidebar, and then no further than
  its own edges and a 16 px margin; little empty desk lies under the last
  page. *(The user, 2026-11-29: "i'm given way too much freedom to like
  move the actual writing page around". Agent-selected: the amounts.)*
- Aesthetic references the user likes: iA Writer, Highland and Arc Studio.
- The [prototype index](prototype/index.html) leads to the chosen visual
  references. The brief governs behaviour; demo behaviour and rejected
  variants are historical.
- **Direction: A, "Desk"** ([piece 1](prototype/01-writing-window.html?variant=A)).
  The user chose it over B "Ink" and C "Studio": attached panels, a
  full element toolbar, and a serif project title.
- **Colours: "Ink & Brass"** ([piece 2](prototype/02-desk-colours.html?palette=brass)).
  Deep blue-black surfaces, muted brass accent and coral warnings.
- **Dark paper: "Night"** ([piece 3](prototype/03-dark-paper.html?paper=night)).
  The [light theme](prototype/04-light-theme.html?light=frame)
  uses white paper with the same dark frame. On-screen marks follow the paper.
- **Finish: "Refined"** ([piece 10](prototype/10-look.html?look=A&bar=2),
  look A with bar 2; 2026-11-29). The user found the first finished app
  "a little amateurish and or unpolished" and chose this over a neutral
  "Quiet" and a higher-contrast "Layered": Ink & Brass on one system of
  four text sizes and two corner radii, a darker desk so the Night page
  lifts from it, and panels and menus that fade in. The app holds the
  colours and sizes in [theme.css](../src/ui/theme.css).
- **[Writing window](prototype/05-writing-window.html)**: the approved Desk,
  including the Title page preview and backup panel.
- **[Projects screen](prototype/06-projects.html?variant=list)**: the chosen
  list, not the shelf. See [Projects](#projects) for behaviour.
- See [Page position](#page-position) and [Scene sidebar](#scene-sidebar)
  for their chosen focused views.

## Page parity

One page in Tir is one page in Final Draft: **every page starts on the same
line** that it would in Final Draft. Matching only the total page count does
not meet this.

The [calibration tool](findings.md#calibration) compares rebuilt scripts
with public Final Draft PDFs. A PDF shows printed positions, not the
original element boundaries or authored breaks, so those comparisons
are diagnostic. These copyrighted PDFs stay out of version control.
[Tir editor/PDF agreement](history.md#task-3-2) is a separate check.
Tir is not tested in Final Draft itself: the user has no copy and chose to
ship V1 with parity implemented but unverified *(the user's choice,
2026-11-28: "mark it as not tested on final draft but that it's
implemented and should work")*. The [controlled comparison](plan.md#final-draft-evidence)
with matched original FDX and PDF files would verify it if access appears.
The same applies to Final Draft opening Tir's `.fdx` export.

## Drafts

- **Fork** creates a new draft from the active draft as it stands now. The
  user names it, for example "Rewrite, Dec 2026", and it becomes active. The
  original draft is left unchanged.
- Drafts are independent after a fork. Nothing links them back together.
- Each draft has its own title page, copied at the fork, so a new draft can
  show a new draft label and date.
- The top bar shows the active draft's name. From it the user switches,
  renames or deletes drafts; deleting asks for confirmation.
- The draft menu shows each draft's last edit. After a clone or pull the
  date can come from its last commit, not when it reached this machine.
  A newer local edit shows when it was saved here.
- Each project reopens on its last active draft.

## Saving and backup

- **Saving is automatic**, a moment after the user pauses typing. Ctrl+S
  requests an immediate save. *(agent-selected: a second after the last
  change, or three seconds after the first unsaved change when typing
  goes on without that pause, so an abrupt exit loses only the last few
  seconds; and at once before another script takes the screen and before
  the window closes, each save writing the draft and its Fountain copy.)*
- **The saved half of the indicator** reads "Saved", "Saving…" from the
  first change until the draft holds it, or "Not saved" in the warning
  colour when a save failed, with why in its tooltip. A save that fails is
  tried again; a message box says why once, until a save succeeds. When
  closing cannot save, Tir stays open and asks whether to close without
  saving (Close without saving or Cancel) *(agent-selected)*. A second
  request to close, five or more seconds after the first, closes Tir even
  if it has not saved, so a Tir that stops answering can still be closed
  *(the user's choice, 2026-11-27)*.
- **One Tir at a time per settings directory and per library.** A second
  launch with the same settings shows "Tir is already open" and no second
  window, so it cannot save over another instance's work. One with other
  settings naming a library another Tir has open shows "The library is
  already open" and no window. An isolated trial with its own settings
  and library can run beside it *(agent-selected, tasks 2.7 and 7.3h5)*.
- **One private GitHub repository** holds the whole library. Tir runs the
  system `git` with the user's existing GitHub login and stores no tokens.
  The user gives Tir the repository URL once. *(agent-selected, task 6.1:
  the repository records only Tir's own files, the projects' files,
  drafts and Fountain copies and the dictionary, so nothing else put in
  the library reaches GitHub; and Tir makes a library a repository only
  when it holds nothing but those. Task 7.3h5: and, unless the user
  connects a repository, only once it holds one of them, so a backup can
  be cloned into the empty library Tir makes at launch.)*
- After a few minutes without changes *(agent-selected: three)*, and when
  the app closes, Tir commits the changes and pushes them. A **Back up
  now** command does the same on demand.
- **Offline is normal**, not an error: the user is often offline. Commits
  accumulate locally and push when GitHub is reachable again, with automatic
  retry and no nagging.
- **A small top-bar indicator** shows both states at a glance: whether the
  work is saved, and whether it is backed up to GitHub or waiting to be.
  It opens the backup panel, with Back up now, Resume backup and the
  connect dialog (prototype piece 5). *(agent-selected, task 6.3: besides
  the prototype's states, "Backing up…" while a push runs, "Backup
  failing" in the warning colour when GitHub refuses a push for a reason
  other than being unreachable, and "Not backed up" in the warning colour,
  with why, when Tir cannot use git in the library. The connect dialog
  also refuses a repository that already holds commits the library
  lacks, such as a README GitHub made.)*
- If a background check finds GitHub has changes this machine lacks, Tir
  pauses backup and tells the user. Tir still commits locally and never
  merges. The startup check may finish after writing starts. When the
  changes include the draft on screen, a message box names it as soon as
  the check finishes, or when such a draft is opened, once a session for
  each draft: editing it here would mean merging the two versions later,
  so bring the changes in first *(the user's choice, 2026-11-28)*.
  Offline, no check runs and writing goes on.
- **The other machine's work arrives with Tir closed** *(the user's
  choice, 2026-11-27)*: close Tir, run the backup panel's `git pull`
  command in the actual library, then reopen Tir. A save refuses a draft
  found to have changed since Tir read or last wrote it. Pulling while
  Tir is open can put all edits since the last successful save at risk.
  *(Agent-selected, task 7.3b: the refusal says that saving again cannot
  fix it, and how to keep what is on screen: Export Final Draft… in the
  draft menu, close without saving, reopen, and Import… the file as a new
  draft. Task 7.3g2 chose Final Draft's format, which keeps all of the
  draft, over Fountain.)*
  *(Agent-selected, task 7.3h6: a save, a change to a project and adding
  a word are refused, not written over, when the file changes on disk in
  the moment Tir replaces it; and when the library folder is moved,
  replaced or deleted while Tir is open, Tir reads and writes nothing
  there, backup included, and a save says so with the same advice, until
  Tir is opened again.)*

## Stack

- **Tauri 2** desktop app: a web interface in the system's web engine, with
  a small Rust side for files and the operating system.
- **TypeScript** for the interface and all script logic.
- **ProseMirror** as the editor: a script is a sequence of typed paragraphs,
  which is what ProseMirror models.
- **Our own layout engine**, in plain TypeScript with no interface code. It
  supplies line wrapping and page breaks for the screen, PDF and page
  counts. The [architecture](architecture.md#design-rules) has the
  layout constraints.
- **Our own spell checker** on a standard Hunspell dictionary, so it behaves
  the same everywhere and can learn the script's character names and
  locations.
- Tooling as in the user's other projects: pnpm, Vitest, Biome, mise.
- **NixOS:** the development setup must work on NixOS. Tauri needs system
  libraries (WebKitGTK and others) that mise cannot supply, so the project
  needs a Nix development shell for them.

The user accepted this as the agent's recommendation. Rejected alternatives
are in [findings](findings.md#rejected-designs).

## Storage

- A **library** folder holds every project: `~/Screenplays/`, unless Tir's
  settings file names another folder, which the writer sets by editing
  that file; Tir has no control for it *(the user's choice, 2026-11-27)*.
- Each **project** is a folder in the library, with one file per **draft**.
  *(agent-selected: a project's folder and a draft's file are named from
  their names, accents kept and characters other systems refuse left out,
  and follow a rename.)*
- Draft files use Tir's own format, which records every element's type
  explicitly, so a script reopens exactly as it was saved.
- Every save also writes a `.fountain` copy of each draft beside it. Tir
  never reads these copies; they keep the scripts readable on GitHub and
  usable without Tir.
- Fountain is otherwise an import and export format only.

The user accepted this as the agent's recommendation.

## Terms

- **Library**: the folder holding all of the user's projects. It is also the
  backed-up git repository.
- **Project**: one feature screenplay, stored as a folder in the library.
- **Draft**: one version of a project's screenplay, stored as one file, with
  its own title page.
- **Active draft**: the draft a project reopens for editing.
- **Fork**: create a new draft as a copy of the active draft's current state.
- **Element**: one paragraph of the script with a type, such as Scene
  Heading, Action, Character or Dialogue.
- **Saved** means the draft and its Fountain copy are written on this
  machine. **Backed up** means pushed to GitHub. The indicator shows
  them separately.
