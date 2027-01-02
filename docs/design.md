# Tir visual design

The app is the reference for composition, colour, spacing and type: [theme.css](../src/ui/theme.css) holds the palette and interface sizes, and [app.css](../src/ui/app.css) loads the component styles in cascade order. At 1440 × 900 the Projects header is 60 px high, the content 1152 px wide and the featured project 290 px high, as tall as its 232 px wide cover. The writing header is 52 px, the sidebar 280 px and the footer 42 px.

**Protect the printed page.** At 100% a Letter sheet measures 816 × 1056 CSS px with 16 px rows. Preserve a fixed zoom across resizes and recalculate a fit. The script uses the [shared layout engine](architecture.md#the-editor). Use transform-based zoom for the script: [CSS zoom drifts on long drafts](findings.md#placement-and-text). PDF output stays black on white. Typewriter scrolling's room below the last page is desk, never paper, and nothing prints differently.

**Widths.** CSS breakpoints use the space available after scrollbars. In WebKitGTK [a 12 px scrollbar](findings.md#placement-and-text) can make a 670 px rule apply at 682 px. The two-row header, status label and docked scene list use **window width** instead, so adding a scrollbar cannot reverse the layout change.

## Type

| Use | Face | Rules |
| --- | --- | --- |
| Projects headings, wordmark | TeX Gyre Adventor Bold | Heading tracking −0.02em at 25 px and above, −0.01em at 18–21 px. The wordmark is kerned by hand in [projects-screen.css](../src/ui/projects-screen.css); letters must not touch. |
| Controls and text | Inter (variable) | 13 px interface text, 12 px secondary controls, 16 px project name in the writing header, at the Standard [interface text](#interface-text). Tabular digits for changing counts. |
| Title page, sheet and dialog headings | Inter (variable) | 600 at 19 px, tracking −0.02em. |
| Cover lettering | Newsreader 460 | Tracking −0.02em. Shown only when the face has every character of the name. |
| Script, title-page preview | Courier Prime with its Cyrillic companion | Existing fonts and metrics, unchanged. |

- **Names outside Latin.** Headings fall back to Inter Bold for Cyrillic and Greek. [Cover lettering](#covers) never falls back: decide coverage from [the bundled face's character set](../src/ui/cover-face.ts), not from what the webview draws.
- **Bundle every face.** Keep the [fonts and licences](../src/ui/fonts/) together. Adventor Bold comes from nixpkgs `gyre-fonts` (GUST Font License, LPPL 1.3c terms), Inter Variable from nixpkgs `inter` (OFL 1.1). The [Italic button and Format menu](../src/ui/toolbar.ts) use bundled Newsreader. The script itself stays in Courier Prime.

### Interface text

Every interface size follows `--ui-scale` on the root ([theme.css](../src/ui/theme.css)): type in proportion, rounded to whole pixels; controls in proportion, rounded to even pixels so 16 px icons stay on whole pixels; bars as the control height plus today's padding, so short windows lose as little height as possible. Paper, script, title preview, covers and icons keep their size, and widths stay fixed unless a rule below changes them. See the [measurements](findings.md#interface-text-sizes).

Offer three sizes in the [zoom menu](#status-bar): **Standard**, 13 px and the default, **Large**, 14 px, and **Larger**, 15 px. Refuse 16 px: at 390 px Find's query shrinks to a sliver and Close leaves the window, and at 390 × 300 the bars take half the window, so Find with Load cannot keep the match clear, even in Focus mode.

| Rule | Standard | Large | Larger |
| --- | --- | --- | --- |
| [Two rows](#two-rows) at window widths up to | 586 px | 629 px | 660 px |
| [Status label](#status-bar) hides at window widths up to | 520 px | 540 px | 559 px |
| Scene index column | 22 px | 25 px | 27 px |
| Compact zoom value, 670 px and below | 36 px | 36 px | 39 px |
| Earlier versions list before scrolling, 7.5 rows | 224 px | 233 px | 248 px |
| Suggestions drop title and key hint below | 130 px | 137 px | 144 px |

- **Measured as now.** The header keeps measuring where labels drop and Format folds. The title form pins only when it fits, and Scenes docks at the chosen width plus 860 px.
- **Two rows** start where one row overflowed with a scrollbar, in writing, the worst case. The status label keeps the 60 px that 520 px leaves beyond the widest measured footer, with Go to scene open.
- **Second row.** Where it would overflow, at 399 px and below at Large and 419 px at Larger, Format shows its bold letter in place of its word, keeping its name, and Back to script and Back to writing drop their Esc caps, keeping the key. Reading at Larger needs the latter from 408 px.
- **Go to fields.** At Large and Larger, with the status label hidden, an open Go to page or Go to scene hides the formatting count until it closes. Standard keeps it: its footer holds with Go to scene open down to 380 px.
- **Larger only.** In the short Find and Load layout, up to 380 px high, Find's and Load's controls stay 32 px. The connect dialog's example address may break anywhere.

## Palette

Use the Dark, Light and E-ink values in [theme.css](../src/ui/theme.css) throughout the window, including paper, preview, menus and dialogs.

**E-ink** looks like an E-ink page on an ordinary screen: grey-white paper, near-black ink and accent, no hue, no depth and no fades. Menus, panels, dialogs, banners and toasts take a 1 px border in the field border's colour in place of a shadow, and covers show in greyscale. Only danger keeps a hue, a dark red, so a failed save never reads as a backup problem; warning is ink, darker than the secondary text of a healthy state. A filled button pales on hover, since black can't usefully brighten. Don't imitate grain, dithering or a refresh flash: they would distract from the script.

- **Accent** marks the primary action, focus, the caret, the current scene stripe and the current find match (solid accent, text on accent). With focus in the script the current match is the selection, so it shows in selection colour inside its 1 px accent ring. Reserve the filled accent button for Resume writing on Projects and the primary action of a dialog, panel, form or banner.
- **Selected background** is for hover, pressed and current controls in the frame and sidebar, never on paper. In E-ink, reverse the pressed pane choice and Context to paper on ink, and underline enabled, pressed controls in the header so hovering another can't hide which is active. Give fields and the featured project a paper background with a fine edge. Use the script's grey selection throughout the window.
- **Selection on paper** fills selected script text. **Find match** fills the other matches and adds a 2 px accent underline, so a match inside a selection still shows. A misspelling keeps its spelling underline, unless Focus mode hides it. Underlines run through descenders, as in the PDF. Check [what WebKitGTK paints](findings.md#selection-and-input), not just computed styles.
- **Suggested text** is the rest of the highlighted suggestion, drawn after the caret and not part of the script until accepted. On paper it is 4.67:1 in Dark, 4.59:1 in Light and 4.68:1 in E-ink, equally legible in each and quieter than secondary text (7.3:1, 6.8:1 and 8.4:1) and typed text (11.6:1, 14.1:1 and 16.9:1).
- **Advisory mark** is for marks on the page that never print: spelling underlines and the formatting margin mark. It does not appear in the bars.
- **Secondary text** on paper draws the forced-break mark and its explanation: page furniture, not a finding, so never the advisory mark.
- **Warning** is for backup problems and unreadable projects, always with text. **Danger** is for a failed local save and destructive actions only. The formatting count in the status bar stays in secondary text with its own glyph.
- Disabled controls use 50% opacity.

Contrast ratios (WCAG, dark, light then E-ink): text on paper 11.6, 14.1 and 16.9; secondary text on frame 8.3, 5.8 and 7.7; paper against desk 1.22, 1.36 and 1.32; selected background against frame 1.37, 1.25 and 1.28; selection against paper 2.19, 1.65 and 2.08; warning on frame 8.7, 5.6 and 15.6; danger on frame 8.1, 6.1 and 7.7; disabled control on frame 3.1, 2.1 and 2.4. Re-measure in the native window before changing a value.

## Shape and controls

- Controls and fields have a 4 px radius. Menus, panels, dialogs, banners, toasts and the formatting tooltip have 8 px. Halve both radii in E-ink. Covers, the featured card and sheets are square.
- Icons sit in a minimum 32 px target with a visible 2 px accent focus outline.
- Preserve keyboard access and meaningful accessible names when labels collapse. Verify visible focus, text contrast and unclipped menus with actual content in the native window.
- Distinguish destructive actions in text as well as colour.

## Projects

- Put Import and New project beside the heading. Feature the open project once: [cover](#covers), name, active draft, draft count, page count and edit date when available, Resume writing. List the others most recently edited first with thumbnails and the same details. Make the whole card or row clickable, with a separate More button and distinct keyboard targets.
- **Layout.** Above 1040 px, up to three other projects sit beside the feature; with more, the feature spans the width and the others flow below in three columns. At 1040 px and below the others always sit below the feature in two columns, and in one at 670 px and below. Without an open project show the same columns with no feature, no Resume and no “Other projects” heading. With a single open project show the feature alone.
- **Featured project.** In every layout its cover is 232 px wide, or 40% of the card where that is less, and never cropped. The cover sets the card's height, 290 px at that width, at any [interface text](#interface-text) size while the text beside it fits with 16 px above and below. At Standard, in windows from 670 px wide, that holds for a two-line name with a folder line. The card grows for longer or larger text, so the name and details always show whole. The name is 36 px from 1200 px up, 3% of the width below that and never under 25 px, before interface text scales it.
- Count readable projects only (“12 projects”). A duplicate name shows its folder on a third line. Unreadable entries come last with a dashed placeholder, an explanation in warning colour with an icon, and a More button that offers deletion only.
- With readable projects, put **Filter projects** after New project, just before the first result in Tab order. Use the Scenes filter at the actions’ 38 px height, 240 px wide or a full row at 850 px and below. Lay out only visible rows, retaining unreadable entries after the matches or the “No matching projects” notice.
- An empty library shows the heading, both actions, “No projects yet” and the library location when known. A failed listing shows “Tir could not read the library” with the reason and must never look empty.

## Writing header

Above 586 px, one row of three columns, `minmax(0, 1fr) auto minmax(0, 1fr)`, so the centre group never moves with the names. At 586 px and below, [two rows](#two-rows).

- **Left:** Scenes toggle, Projects, project name, draft menu. Truncate the project name first. Keep the draft name visible, with an ellipsis beyond `18ch` or where space runs out. To protect it the app drops the branch icon at 640 px and the project name at 586 px. The menu lists dated drafts, then Duplicate draft, Rename, [Screenplay overview](#supporting-views), [Compare with](#compare-with), [Earlier versions](#earlier-versions) and Delete draft. **Duplicate draft…** asks for a name inline. Explain that the copy opens and the drafts can be edited independently.
- **Centre:** Undo and Redo, one rule, then bold, italic, underline and dual dialogue. Show a background only on hover, keyboard focus or active formatting. Fold the four formats into one quiet Format menu, removing the rule. In short windows a fold menu scrolls and opens at the checked row. Back to script replaces this group during title editing and while a [version, comparison or overview](#supporting-views) shows; Back to writing replaces it while [reading](#supporting-views).
- **Right:** Export (PDF, Final Draft and Fountain), Find, Reading mode, Focus, keyboard shortcuts and theme. Keep the keyboard icon even in a half-width window. The theme switch goes from Dark to Light to E-ink and round again; name it for the theme it switches to and show that theme's sun, e-reader or moon. At 586 px and below remove the gaps so all six buttons fit.
- **Order of collapse:** Drop the Scenes, Projects and Export labels before folding the formats. Neither labels nor buttons return as the window narrows. The app measures the available room with fixed name widths so the centre group never shifts with the names. On the title page hide labels at 1040 px.

### Two rows

At 586 px and below the header is 84 px high: two rows of 32 px controls, 4 px apart. The [status bar](#status-bar) keeps its label down to 521 px. Just above, the six buttons still fit one row: at worst, at 599 px with a scrollbar and 587 px without, the right group fills its column exactly and the theme switch keeps the header's 8 px inside the window's edge.

- **First row:** Scenes, Projects and the draft menu. The draft name drops its `18ch` limit and ends in an ellipsis only where the row does.
- **Second row:** Undo, Redo and Format at left, or Back to script during title editing, a version preview, a comparison or the overview, or Back to writing while reading; Export, Find, Reading mode, Focus, keyboard shortcuts and theme at right.
- The project name stays hidden and Format stays folded even where there is room: nothing returns as the window narrows.
- Larger [interface text](#interface-text) moves this breakpoint and the rows' height.

### Earlier versions

The draft menu's **Earlier versions** discloses its section in place below it, chevron turned up. Closing the menu collapses it. The section's lines, in order: the count (“12 recorded versions”), or instead the spinner with “Looking up recorded versions…”, “No versions of this draft are recorded yet.” or “Tir found no versions to list.”; one line per kind of incomplete history; the list; then when Tir records, under a list or none yet. A failed lookup shows its reason alone.

- Use the draft rows' columns: text and dates start at the draft names, and the spinner and triangle sit in the check column. The count, lookup and recording lines are 12 px secondary text. Incomplete history and failures are 12 px ink with the triangle, like the PDF warnings, not the warning colour.
- Each version is a 13 px ink row with tabular digits, as high as a draft row: “Dec 14, 3:42 PM”, with the year outside the current one and seconds where a neighbour would read the same. A date out of range reads “Date unknown” and keeps its place. Keep Tir's order, which is the order versions are read by. Each row is a button with the selected background on hover; choosing one closes the menu and [previews that version](#supporting-views).
- The list scrolls on its own after seven and a half rows, 224 px, or 40% of the window height if less. It is one Tab stop between Earlier versions and Delete draft, on the row focused last. Up and Down go row by row and on round the menu; Page keys move a listful and Home and End to either end of the list, scrolling it. Escape closes the whole menu.

### Compare with

**Compare with**, between Screenplay overview and Earlier versions, discloses the project's other drafts in place below it, chevron turned up, as Earlier versions does; closing the menu collapses it. Each draft is a 13 px ink row as high as a draft row, its name at the draft names' column, with the selected background on hover, in the menu's order. Up and Down go through them and on round the menu. Choosing one closes the menu and shows the [comparison](#supporting-views). For a project's only draft the item is disabled, with “No other draft to compare with” in 12 px secondary text in the chevron's place.

## Scene list

Title page above Scenes. Each row shows the scene index, the heading on up to two lines and the starting page as “p. 3”. Dim the time of day and keep its dash with it on one line, using [no-break characters](findings.md#placement-and-text) rather than `white-space: nowrap` or a box of its own. End a heading longer than two lines, or a time longer than its line, in an ellipsis. Keep the left stripe on the current scene. Dock the list when there is room, otherwise overlay it and dismiss it after a jump.

In the 47 px head, **Scenes** and **Dialogue** are 32 px high, 14 px Inter 600, with 4 px between. The pressed choice has ink on the selected background. They stay in one row at every pane width: at Large and Larger, a pane too narrow for their 10 px sides gives them 8 px.

Right-click or Shift+F10 on a scene row opens Move scene, without adding a Tab stop to every row. Use the standard dialog, “Move scene 3” above the full heading in secondary text. List the other scenes by number, “Before scene 4” above the heading in 12 px secondary, then **End of script**. Use radio choices with 7 px vertical and 8 px horizontal padding, 2 px apart, selected background on hover and on the current choice. Scroll the choices within 360 px or 45% of the window height, whichever is less. Start at the existing position with **Move** disabled.

While a scene is dragged, dim its row to 50% opacity, show the closed-hand pointer and draw a 2 px accent line, as wide as the rows, in the gap where the scene would land: along the first row's top for the start, under the last row for the end. Show no line over the scene's own place or outside the list. Scroll within 32 px of the list's top and foot, faster nearer the edge and at full speed beyond it while level with the pane, as a dragged selection scrolls the script. A drag that moves nothing puts the list's scroll back.

In Dialogue, match the 35 px scene rows: speaker left, secondary tabular count right. The back row has a left chevron and the chosen speaker in ink at weight 600. Keep this row to one line, with an ellipsis and the full name accessible. Below it, separate speeches with a 1 px rule. Give each 9 px above and below and 8 px either side. Scene and page sit at opposite edges, or page alone at right. Use 12 px secondary text for those and the dual note, ink for the 12 px semibold cue and 13 px words, with 1.5 line height. Wrap the full text in the lists, including long unbroken names.

Keep **Context** at the right of the back row, 32 px high, with the same pressed treatment as Dialogue. **Current scene** sits between them, 4 px from each, a 32 px square with the 16 px locate icon and Context's hover, named by its tooltip and accessible name: an icon rather than a word keeps the name's room at a 220 px pane. While it hides, the name takes its room and Context keeps its place. When the speaker doesn't speak in that scene, its message follows **Rename character…** in 12 px secondary text, inset as the row text and 4 px above the two offers: 32 px buttons in 12 px semibold with 8 px sides, a 16 px chevron before **Scene 29** and after **Scene 35**, 4 px apart and wrapping, with the selected background on hover; the list follows 5 px below. Everything under the back row scrolls together in a window too short for the message and offers, so the offers scroll into view as Tab reaches them; at 390 × 300 they still show only in part. Each speech is one button. Give the current speech the same selected background and 2 px accent stripe as the current scene. Set the surrounding exchange in 12 px secondary text, up to three lines above and below; the dual partner’s words under the note are not clipped.

**Rename character…** sits 5 px below the back row and 5 px above the list or Current scene's message: a quiet 32 px button in 12 px semibold secondary text with 8 px sides, its label inset as the row text, as wide as its label, with ink on the selected background on hover. A text button below the head rather than a fourth control in it keeps the name's room at a 220 px pane. It scrolls with the message and offers, and hides with the note actions. Its centred **Rename character** dialog follows **Move or rename library**: the **New name** field, selected on opening, with any refusal under it in 12 px ink beside the triangle; **From**, **To** and **Changes** as a two-column list in 12 px, labels muted, **To** in printed capitals or an em dash while refused; the scope in secondary text; Cancel and the filled **Rename**.

A 36 × 32 px bookmark switch follows Dialogue: the 16 px bookmark icon, centred on the labels' line and named Bookmarks and notes, with the same pressed treatment.

In Bookmarks and notes, put the 12 px secondary privacy reminder, **Add or edit a note…** and the rows 8 px apart in one scrolling pane. Keep the reminder and button inset as the row text is. Separate rows by a 1 px rule. The jump button has a speech's padding and type, scene and page in 12 px secondary at opposite edges, or page alone at right, then its element's text from shortly before the passage in 13 px ink with the marked words at weight 600, up to three lines. A 32 px remove button with the close icon sits 4 px from the row's top. Hovering either gives it the selected background. A detached row shows “Detached: its text was deleted” and its full last text instead of a jump. With none, the empty message takes the rows' place in 12 px secondary text.

Wrap the full note below the passage in 13 px secondary text, with **Edit note…** and, if detached, **Attach to selection** below in 12 px semibold. The note dialog repeats the privacy reminder, then quotes the passage in 13 px ink, keeping its line breaks, 10 px inside a 2 px rule at its left and 16 px above a five-line field. A detached note's quotation follows “Detached: its text was deleted” in 12 px secondary text, 4 px above it. While reading, hide note actions and keep the space for the hidden remove buttons. Over the title page or a version preview, hide note actions too, since their dialog edits a script out of view; remove buttons stay.

A 32 px filter field sits 8 px above the first row, as wide as the rows, styled as Find's field, with a 14 px secondary magnifier 9 px inside its left edge. Once it holds text a 26 px clear button sits 3 px inside its right edge; Tab skips it. While filtering, the count, “8 of 108” in 12 px secondary tabular digits, ends 4 px before the clear button, in room for its widest form for the current list, “108 of 108” for 108 scenes, so a changing count never shifts the typed text, which ends 6 px before that room. Without a match “No matching scenes” takes the rows' place in 12 px secondary text.

A scene's [preview](brief.md#scene-sidebar) is a 280 px panel with the formatting tooltip's background, border, 8 px radius and shadow, 8 px and 10 px of padding and no animation. Scene and page sit at opposite edges in 12 px secondary, as on a speech; then the heading in 13 px ink at weight 600, or “Empty heading” in secondary at 400; the Action in 13 px ink; the speakers in 12 px secondary. Action and speakers each sit 3 px below the line before. Where the window has room beside the pane, docked or overlaid, put it 6 px right of the pane's edge, level with its row and at least 8 px inside the window's top and foot. Otherwise, as in the 390 px overlay, put it 6 px under its row at the row's left, or over a row in the window's lower half, no taller than that side allows. It never covers its own row.

Use secondary text for the time of day at 86% opacity in Dark and 93% in Light and E-ink. On a hovered or current row in Light and E-ink use full opacity: the contrast against the selected background is 4.68:1 in Light, down to 3.61:1 at 86%, and 6.0:1 in E-ink.

Dock from the [chosen width](brief.md#scene-sidebar) plus 860 px of window, independent of zoom: 816 px for the paper at 100%, 16 px either side and 12 px to [reserve the scrollbar](findings.md#placement-and-text). At the default 280 px that is 1140 px. The overlay leaves at least 48 px of window to its right.

Centre a 6 px wide vertical separator on the dock's right edge, after the list in Tab order. On hover, focus or drag show a 2 px accent line down its centre instead of a focus rectangle. Keep the ordinary rule otherwise.

## Status bar

Between minus and plus, a 52 × 32 px button shows the current percentage and a chevron. At 670 px and below put the chevron under the percentage in 36 px so the page number and element picker keep their room. The [zoom menu](brief.md#page-position) opens upwards, 144 px wide. Use the element picker's check and accent on the selected row. A fixed step other than 100% leaves all three unchecked. Below a rule, the **Interface text** group: its name as a 12 px secondary heading, then Standard, Large and Larger with the same check, one always checked. Opened by key, the menu still starts on paper zoom's checked row, or 100%. Include a fit in the tooltip and accessible name, e.g. “Zoom 87% · Fit width”.

Zoom at left, the page number centred between previous and next arrows, then the formatting count, save and backup status, and the current element at right. The element picker opens upwards. Hide the formatting count at zero. At 670 px and below hide the arrows; the app shortens the page number to “118 / 120” and keeps Go to Page available. Go to scene replaces the page number with the same field, reading “Scene 12 of 40”. At a window width of 520 px or less, or [larger text](#interface-text)'s width, hide the status label but keep the glyph.

Use one clickable status in the writing footer and Projects header, even with an empty library. Keep the healthy state muted, without a success toast or pulsing indicator. Give the button an accessible name and tooltip spelling out both local and remote state. Open the [backup panel](#supporting-views) from it.

| State | Glyph | Label | Colour |
| --- | --- | --- | --- |
| Saved and backed up | Cloud with check | Saved | Secondary |
| Local write | Clock | Saving… | Secondary |
| Saved with work pending or sending | Cloud with clock | Saved | Secondary |
| Checking GitHub at launch | Cloud with clock | Checking… | Secondary |
| No repository | Slashed cloud | Saved locally | Secondary |
| Offline | Slashed cloud | Offline | Secondary |
| Incoming or diverged | Cloud with down arrow | Update waiting, plus the Load banner when appropriate; Updating… while Tir brings changes in | Secondary |
| Backup problem | Triangle | Not backed up, Backup paused or Backup failing | Warning |
| Failed local write | Circle with exclamation | Not saved, weight 600 | Danger |

Priority: failed local save, backup problem, local write, then other backup states. Reserve the width of the label a save swaps in so nothing beside it moves. The status and recovery messages live in [backup.ts](../src/ui/backup.ts).

## Supporting views

### Title page

Pair [structured fields](brief.md#title-page) with a true-size preview in the theme's paper and ink. At the writer's zoom allow 260–340 px for fields beside the page (at least 1140 px of desk at 100%). Keep them in place while the page scrolls only if the whole form fits vertically. In narrower windows stack fields first, centred up to 520 px wide. Let a wider preview scroll sideways from its left edge. Keep Focus, zoom, page controls and the formatting count when applicable; hide the element picker. **Use project title** sits at the right of Title's label row, ending at the field's edge: 12 px semibold secondary text with 6 px sides, exactly as high as the label line, so the field and those below never move as it comes and goes, and the selected background with ink on hover. It precedes Title in Tab order, as on screen: Shift+Tab from Title reaches it. Its tooltip names the project, “Copy “Salt Line” into Title”.

### Version preview

Choosing an earlier version covers the script, as the title page does, with the version's title page and script on paper at the writer's zoom, 30 px apart, centred under a caption as wide as the paper: the version's date and time as the 19 px heading, then 13 px secondary text, “Recorded version of “First Draft”. Read-only: your draft stays as you left it.” **Compare with current draft** and **Restore as new draft…** sit right of the heading as 32 px bordered buttons, 8 px apart. Wrap the pair below the date and then onto separate lines when space runs out. Restore opens a naming step under the note, as wide as the caption, leaving the buttons' space empty so nothing above the step moves: the new draft name field, prefilled with “First Draft (from Dec 14)”, or “First Draft (from Dec 14, 3:42 PM)” when a draft already has the day's name, and selected, then Cancel as plain text and a filled Restore, dressed as a dialog's, with “Copies this version into a new draft and opens it. “First Draft” stays as you left it.” below in 12 px secondary text. Esc or Cancel closes the step and returns to the button; Esc then leaves the preview. Restoring closes the preview and opens the new draft at its start; a failure keeps both, with focus in the field. Apart from the naming field there is no caret and nothing to type into; text can be selected, Ctrl+A outside the field selects the version's text, and copying follows the script's. Back to script in the header and Esc leave it. Zoom, save and backup status and Focus stay; the element picker hides, and the page position and formatting count keep their space but hide (`visibility: hidden`), leaving the Tab and F6 order, since they describe the draft. Find, Go to Page, Go to Scene, scene jumps, Go back, the spelling and formatting-finding jumps (F7 and F8), Export and another draft leave the preview first and act on the draft; typed element and format keys do nothing there. A version Tir can't read is explained in a dialog, “Tir could not show this version”, with the reason, and the draft stays on screen.

### Comparing a recording

Use “Version from Dec 14, 3:42 PM” in place of the other draft's name, including any year or seconds from the version list. Put **Back to version** beside the heading, wrapping below it when necessary. It returns focus to the preview. Keep Escape for the script.

### Comparison

Covers the script as a version preview does, under its caption without Restore: “Compared with “Early Pages”” as the heading, then “Changes from “Early Pages” to “First Draft” as it is on screen. Read-only: both drafts stay as you left them.” Caption and list are as wide as the paper at 100%, 816 px, whatever the zoom, keeping the 16 px sides in a narrower window. Below the caption the [filters](brief.md#comparing-drafts) wrap as needed, with the chosen button underlined in accent on the selected background. The count below, “2 of 3 changes”, is 12 px secondary text with tabular digits. At zero matches it adds “No changes match this filter.” Without changes, “No changes: both scripts have the same words and elements.” replaces filters and count.

- Each change follows a 1 px rule with 12 px above and below: its kind in 13 px ink at weight 600, then each draft's side 8 px lower. Alongside Changed, Added and Removed, **Moved** and **Moved and changed** show both whole scenes. **Ambiguous match** lists each candidate as a separate side, other draft first, without word marks. A side's label is 12 px secondary text, the quoted draft name, scene number and heading, or “Before the first scene”, at left and “p. 4” at right, then its elements in 13 px ink at 1.5 line height, keeping their line breaks, or, for the draft without the passage, “Not in this draft” in 13 px secondary text, labelled where it would be. Headings and cues are weight 600; parentheticals and dialogue are inset 16 px. Changed words are weight 600, underlined in the draft on screen and struck through in the other, never coloured. Esc, Back to script and the version preview's other exits leave it, and Ctrl+A selects the visible results, not the filters.
- A standard **Go to change** button sits at the right of each current passage, with 12 px clear to its left. Its name distinguishes the scene and element; copying the results omits the buttons. The caption points to **Back to comparison** in the draft menu, just above Compare with after a jump. Return puts focus back on the button, or on the comparison with an explanation beside the count if the passage has gone.

### Screenplay overview

Covers the script as a comparison does, as wide and without Restore, under “Screenplay overview” as the heading, then “Figures for “First Draft” as it is on screen. Read-only: your draft stays as you left it.” **Script**, a 14 px heading at weight 600, starts a list up to 360 px wide at Standard text, in proportion to it: 13 px labels in ink at left, counts at right at weight 600 in tabular digits, and dialogue's and action's shares in a column of their own after them, gone when there are none, in 13 px secondary text. Rows have 7 px above and below, with a 1 px rule between them. A list rather than tiles keeps the figures aligned at every width and leaves the view quiet. Below it, as wide as the caption, 12 px secondary text says what counts as a word and what the percentages compare. **Scenes** follows 32 px below: the average and the longest in the same list, their values with the unit, and under the longest each scene that ties, in 12 px secondary with its page at right. Its explanation comes before the lengths, not after a hundred rows. Each length is one row as wide as the caption, with the same padding and rules: the number at right in secondary, the heading in ink on as many lines as it needs, the page in 12 px secondary, a bar, then the count at weight 600 and its unit. Bars are 8 px high in the field-border colour (4.2:1 on the desk in Dark, 3.1:1 in Light), level with the heading's first line, in a 224 px column whose full width is the longest scene, square at the start and rounded at the end; at 670 px and below the bar goes under the heading, across the row. Not accent, which marks the current thing, and no tooltip, since the row already says it all. **Characters** follows 32 px below, its explanation and any count of nameless words first in 12 px secondary. Each character is a row as wide as the caption with the same padding and rules: the name in ink, then words and speeches at right as the lengths' counts are. Under them a line spans the row 4 px below, between the first and last scene numbers in 12 px secondary: 1 px high where the character is silent and 8 px where they speak, both in the bars' colour, square at both ends and at least 2 px wide, so at 390 px and 108 scenes a gap of one scene still shows. The scenes and the longest silence follow in 12 px secondary, and a range such as 41–62 never breaks across lines. The layout is the same at every width. **Locations** follows 32 px below in the rows of **Characters** without the line: its explanation, then a line each for empty headings and those without a location, in 12 px secondary; the location in ink with its scenes counted at right, and the scenes' numbers under it in 12 px secondary. It has no bars, since the rank and the count already compare. **Length changes** follows 32 px below: a line of explanation, then the other drafts as bordered buttons 8 px apart, wrapping as needed, a long name ending in an ellipsis with the whole name as its tooltip. The chosen one is dressed as a comparison's chosen filter and keeps focus while its result appears below, so nothing above moves. The count is 13 px ink, the note on the columns 12 px secondary, then a table as wide as the caption with the lengths' padding and rules. It is a table because its three figures need column names: Scene, Was, Now and Change, in 12 px secondary. Numbers align right in tabular digits, a change at weight 600 with a true minus and “0” in secondary, so what changed stands out by weight as well as sign. “New”, “Removed” and “Ambiguous” take the change's place in 12 px secondary. Where a scene came from goes under its heading, likewise. No rule divides the scenes of one ambiguous match, which share one “Ambiguous”. No colour marks longer or shorter, since neither is better. Ctrl+A selects all the sections, without the draft buttons.

### Reading mode

The script keeps its paper and page, with no caret. The header's Reading mode button, an open book, shows pressed: its icon in accent on the selected background. Back to writing, dressed as Back to script with its Esc cap, takes the centre group's place and the element picker hides. Both bars and a docked Scenes pane show, from Focus mode too, without moving the page up or down, though a returning pane recentres it; Focus stays in place at half opacity, takes no hover background and does nothing. Find keeps its field, count, arrows and options but hides the replacement toggle and row. A selection, across pages too, takes the script's selection colour. The writing aids go: spelling underlines, formatting and forced-break marks and the spelling status, and the formatting count keeps its place hidden so the status bar doesn't shift; printed continuations and page numbers stay. The Page keys, Space, Home and End turn pages, landing each page's top just below the header at the gap the desk shows above page 1 at the start; a page taller than the usable height comes a screen less a line at a time. Scrolling is instant.

### Keyboard shortcuts

Three columns, two from 1040 px down and one from 700 px down. Three hold Elements and Window, Format and Editing, then Finding alone; two hold Elements, Format and Editing, then Finding and Window; one runs Elements, Format, Editing, Finding, Window, the order a screen reader follows at every width. At 1440 × 900 with Standard text the whole sheet shows without scrolling: it is 805 px of the 826 px there, so another row under Elements or Window would scroll. Key caps take the frame's colour with text in ink, as Back to script's Esc does; menu rows keep their quieter caps.

### Find

Use a 620 px upper-right overlay, narrowing with the window, with count, arrows, match case, whole word and a **Find in** menu showing the scope. Choosing a scope returns focus to the query. Put **Current scene** after **Entire script**. If a boundary disappears, replace the count with **Scene lost** and explain how to choose again in a toast and the count's tooltip. The button before the query opens the replacement row and focuses it. Remember whether the row is open. At 610 px and below put the scope at the start of the second row, beside the replacement when open. Let the count and a longer scope name take two lines inside their rows to leave room for both fields without adding a third row above Load.

### Revealing a match

Never reflow the page. Scroll only to uncover a match, centring it vertically in the space below Find and any Load banner. If the page cannot scroll far enough, move Find 4 px below the match. If that would push Load off screen or the revealed header covers the first line, allow extra desk above the paper until Find closes. Only a displaced bar follows the match on scroll, including on the way back. Restore it when its usual position is clear, the next match allows it or Find closes.

### Forced breaks

A page a forced break starts shows a dashed rule 0.25 in long and 1.5 px thick, three 6 px dashes, at the text column's left edge (1.5 in), centred on the page number's row; it scales with the page. Its explanation sits 8 px to its right as 12 px secondary Inter with no box, always 12 px on screen, wrapping below about 90% so it stays inside the top margin, at most 5 in wide on the page. Hovering the mark or a collapsed caret in the page's first element shows it; the mark takes the pointer only within its 8 px-tall box, so a double click elsewhere in the margin still selects the first word below; hovering another mark hides the caret's. Neither takes focus nor prints.

### Writing aids

Show up to five 32 px suggestion rows beside the caret, with scrolling and a short key hint. The highlighted row has the selected background and an accent stripe, and stays in view as the arrow keys move. Where the popup fits neither below nor above its line, it takes the side with more room and shows fewer rows; with less than 130 px it drops its title and key hint. Long names wrap in a narrow window. Keep proposed text out of the manuscript until accepted. A formatting finding's tooltip opens just below its line, so the flagged text and the caret stay in view. In Focus mode the one mark F7, F8 or a right click landed on shows as it does outside it, with every other spelling underline and formatting mark hidden; forced-break marks stay.

### Backup panel

Open above the footer status or below the Projects status, up to 360 px wide. Use a 16 px heading beside the [state's coloured icon](#status-bar). Explain the state and any queued work, then show right-aligned values for local saving, last backup when known, connected repository, library and how saving works. Under the library's value quiet 28 px **Show in folder** and **Move or rename…** share their own line, right-aligned with the value's text and wrapping if narrow; Tab reaches them before the actions, and opening still focuses the first action. Align actions right, the filled one last; Tab goes from it to Change repository when available. In a short window scroll with arrows, Page keys, Home and End; keep actions visible at the foot.

### Load banner

Centre it over the script 12 px below the header, or below the window's top in Focus mode while the header is hidden. With Find open it sits 8 px below the Find bar and moves with it, and Find keeps the current match clear of both. It keeps that place while Focus mode has faded the bar, so it doesn't jump as the header comes back. At heights up to 380 px with both open, use 4 px gaps and 32 px fields. Tighten the vertical padding further outside Focus mode to clear the footer.

### Load message

Cap it at 25vh, or in that short layout with Find open at 4.5em in Focus mode and 2.5em otherwise. Only clipped text scrolls and takes a Tab stop before Load, with a 2 px accent outline against the edge of the text box. F6 still goes to Load. Shift+Tab reaches the clipped message; scroll as in the backup panel. Return focus to Load when the message fits again.

### Panels and dialogs

Anchor transient choices to their controls. Centre new project, rename, [change cover](#change-cover), import, export options, **Move or rename library** and destructive confirmations. Fill the confirming button with accent, or danger for deletion. Cancel is plain text beside it. Keep recovery actions and failures visible. List the PDF options' warnings under the choices in ink, each with the triangle: the warning colour stays for [backup and unreadable projects](#palette). Each is a row that goes to what it names, with a muted arrow and the selected background on hover, as a refusal's notes are; its text keeps the 16 px spacing.

### Move or rename library

The name field, selected on opening, with any refusal under it in 12 px ink beside the triangle. Below, **Location** and **New path** as a two-column list in 12 px, labels muted, values wrapping anywhere, the path an em dash while the name is refused; then the explanation. A quiet 28 px **Choose…** ends the Location row, its box on the right edge the field and confirm share, the location wrapping beside it; Tab goes from the name to **Choose…**, then Cancel and the confirm. The confirm reads **Rename and restart** while the location is unchanged, otherwise **Move and restart**. While the folder picker is open the confirm, Cancel and **Choose…** disable, the name is read-only and Escape does nothing; afterwards focus returns to **Choose…**. While moving, a spinner line says what Tir is doing, or that it is waiting for the backup, the confirm, Cancel and **Choose…** disable and Escape does nothing. A failure before backup stops shows in that line with the triangle and gives the name field back. Closing returns focus as closing the backup panel does.

### Toasts

Show export success briefly 12 px above the status bar, over an open Scenes overlay. Its **Show in folder** button follows the Load banner's; the toast then stays 6 s, and while the pointer rests on the button. The Export menu keeps the action below a rule for keyboard use. Move above a menu, panel or suggestion list already occupying the space if there is room below the header. Otherwise, or if opened later, the popup may cover the toast in the writing window. On Projects the toast stays on top.

## Covers

Projects gives each project [local, text-free artwork](../src/ui/covers/), shown there only: no per-script generation, uploads, network calls or changes to exports. Projects must work even if an asset fails to load. A library reaches eight projects before a new one repeats a cover. Older projects, and projects made on two computers before their work met, can still share one.

- **Identity.** Use the project `id` or, for older manifests, the in-memory `legacy:<folder>` [identity](../src/core/project-file.ts). A [chosen cover](brief.md#covers) stored in the project file comes before it; one Tir doesn't bundle falls back to it. No read-time migration. Creating or importing a new project assigns a cover and stores nothing for it. Importing a draft, duplicating it, switching, renaming, reordering or restoring from backup keeps it. Duplicate names can have different covers.
- **Assignment.** [Cover selection](../src/core/covers.ts) scores each key against that identity. Highest wins; earlier key breaks ties. The [test vectors](../src/core/covers.test.ts) pin choices, including non-ASCII identities.
- **New projects.** [Making a project](../src/ui/library.ts) draws its random `id` until the cover that identity scores is one no readable project in a fresh listing shows, so the manifest holds nothing new. It counts a chosen cover in place of the identity's and an older project by its folder's, and ignores unreadable entries and the filter. Once all eight show, the first draw stands. So does the 256th: with one cover free that happens less than once in 10¹⁴ projects.
- **Growing the set.** Append to `COVERS`; never rename, reorder or remove keys. Only projects that prefer the new cover change, about 1 in (*n* + 1) for *n* existing covers. Add the WebP and its smaller copies (below) and import the copies in [cover-artwork.ts](../src/ui/cover-artwork.ts).
- **Lettering.** Centre the project name as plain text 16% down the large cover in an area 84% wide and 22% high. Try 10, 8, 7 and 6% of the cover width as the font size. Omit the lettering if it still overflows or [the face lacks a character](#type). Keep the full name beside the cover. Thumbnails have no lettering. Hide the decorative cover from assistive technology.

### Change cover

**Change cover…** sits between Rename and Delete in a readable project's menu and opens a centred dialog 720 px wide, or 94% of a narrower window. Under an explanation in secondary text naming the project, a large preview with its lettering stands left of the choices.

- **Preview:** 254 × 318 px, and never wider than 38% of the dialog's content or 48% of the window's height. It keeps its place, 24 px below the dialog's top, while the choices scroll.
- **Choices:** eight radios in [cover order](../src/core/covers.ts), each with a 56 × 70 px thumbnail and its name in ink, in two columns, or one where two can't hold “Lighthouse” unbroken at the [interface text](#interface-text) size. At 760 px and below thumbnails are 40 × 50 px and the gap beside the preview 16 px instead of 24 px. Padding, spacing, hover and the selected background are Move scene's, from one rule in [controls.css](../src/ui/controls.css).
- **State:** the current cover says “Current” under its name in 12 px secondary text and starts selected and focused, with the filled **Change cover** disabled, as Move scene's **Move** is, until another is selected. A name and a radio, never the picture or colour alone, tell each choice and the selected one, so the dialog works without artwork.

### Artwork

All eight covers were made for Tir. Road, lighthouse and cinema were generated with an AI image model, which then removed their printed titles. Desert, bridge, mountain, fairground and forest were drawn as [SVG](covers/) in the same style: a sky gradient kept dark in the title area, a pale disc, two birds, flat silhouettes, grain and a spine highlight. To change one, edit its SVG, render it in Chromium at 1121 × 1403 px and convert to WebP at quality 86.

The app bundles only two smaller copies of each original in `src/ui/covers/`: [featured](../src/ui/covers/featured/) at 508 × 635 px and [thumbnails](../src/ui/covers/thumbnails/) at 144 × 180 px, each twice the largest size it is drawn, in [Change cover](#change-cover)'s preview and on Projects, because [WebKitGTK reduces large images without filtering](findings.md#desktop-stack). Make them with ImageMagick from the flake's nixpkgs, in `src/ui/covers/`: `magick road.webp -strip -resize '508x635!' -quality 90 featured/road.webp` and `magick road.webp -strip -resize '144x180!' -quality 90 thumbnails/road.webp`.

A new cover needs a 4:5 portrait at 1121 × 1403 px, a hue the set lacks, and at least 3:1 contrast between `#fff9e9` and the lightest part of the area 5% to 27% down. The eight measure between 3.9:1 and 8.6:1 there.
