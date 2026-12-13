# Tir visual design

The [study](index.html) is the reference for composition, colour, spacing and type; its values live in [study.css](study.css) and [panels.css](panels.css). At 1440 × 900 the Projects header is 60 px high and the content is 1152 px wide. The featured cover is about 337 × 421 px. The writing header is 52 px, the sidebar 280 px and the footer 42 px. Preserve the writer's zoom across resizes.

**Protect the printed page.** At 100% a Letter sheet measures 816 × 1056 CSS px with 16 px rows. Keep the [shared layout engine](../architecture.md#the-editor), ProseMirror projection and transform-based zoom. Never port the study's approximate pagination, CSS zoom, browser wrapping or sample script to the app. Keep PDF output black on white.

## Type

| Use | Face | Rules |
| --- | --- | --- |
| Projects headings, wordmark | TeX Gyre Adventor Bold | Tracking −0.02em at 25 px and above, −0.01em at 19–21 px. Letters must not touch. Kern the wordmark by hand as the study does. |
| Controls and text | Inter (variable) | 13 px interface text, 12 px secondary controls, 16 px project name in the writing header. Tabular digits for changing counts. |
| Title page, sheet and dialog headings | Inter (variable) | 600 at 19 px, tracking −0.02em. |
| Cover lettering | Newsreader 460 | Tracking −0.02em. Shown only when the face has every character of the name. |
| Script, title-page preview | Courier Prime with its Cyrillic companion | Existing fonts and metrics, unchanged. |

- **Names outside Latin.** Adventor and Newsreader have no Cyrillic or Greek. A heading falls back to Inter Bold through the font list `"TeX Gyre Adventor", Inter, sans-serif`. A cover never falls back: omit the lettering instead, as for a name that does not fit. Decide coverage from the bundled font's character set, not from what the webview draws.
- **Bundle every face.** Ship `texgyreadventor-bold.otf` (nixpkgs `gyre-fonts`, GUST Font License, the LPPL 1.3c terms) and `InterVariable.ttf` (nixpkgs `inter`, OFL 1.1) in [src/ui/fonts](../../src/ui/fonts/) with their licence texts; `flake.nix` installs every licence there. The app must not depend on installed fonts; the study still does.
- The study's Italic button uses an installed serif. In the app draw it with bundled Courier Prime Italic.

## Palette

| Role | Dark | Light |
| --- | --- | --- |
| Frame | `#1d1e21` | `#e7e7e3` |
| Desk | `#16171a` | `#d6d7d5` |
| Sidebar | `#202125` | `#e2e3e0` |
| Paper | `#27282c` | `#f9f8f4` |
| Text | `#e3e4e6` | `#25272c` |
| Secondary text | `#b4b7bf` | `#54575f` |
| Suggested text | `#8e9199` | `#6e717a` |
| Divider | `#41434a` | `#bfc1c2` |
| Control border | `#777b85` | `#737781` |
| Accent | `#a6b9ff` | `#2948a5` |
| Text on accent | `#161d30` | `#f3f2ee` |
| Selected background | `#2e3549` | `#c5d0ea` |
| Selection on paper | `#535b76` | `#bbc3dc` |
| Find match | `#3e4252` | `#d4d8e6` |
| Advisory mark | `#e0ab97` | `#813d2e` |
| Warning | `#e6b450` | `#7a5200` |
| Danger | `#ff9897` | `#9e262b` |

Each colour has one job:

- **Accent** marks the primary action, focus, the caret, the current scene stripe and the current find match (solid accent, text on accent). With focus in the script the current match is the selection, so it shows in selection colour inside its 1 px accent ring. Reserve the filled accent button for Resume writing on Projects and the confirming button of a dialog or panel.
- **Selected background** is for hover, pressed and current controls in the frame and sidebar, never on paper.
- **Selection on paper** fills selected script text. **Find match** fills the other matches and adds a 2 px accent underline, so a match inside a selection still shows. The app may draw matches with `::highlight`, which accepts only colour, background and text decoration: use an underline there. Underlines on the page run through descenders, as the PDF draws them, and a match on a misspelling keeps the spelling underline.
- **Suggested text** is the rest of the highlighted suggestion, drawn after the caret and not part of the script until accepted. On paper it is 4.67:1 in Dark and 4.59:1 in Light, equally legible in both and quieter than secondary text (7.3:1 and 6.8:1) and typed text (11.6:1 and 14.1:1).
- **Advisory mark** is for marks on the page that never print: spelling underlines and the formatting margin mark. It does not appear in the bars.
- **Warning** is for backup problems and unreadable projects, always with text. **Danger** is for a failed local save and destructive actions only. The formatting count in the status bar stays in secondary text with its own glyph.
- Disabled controls use 50% opacity.

Measured in the study (WCAG contrast ratio, dark then light): text on paper 11.6 and 14.1; secondary text on frame 8.3 and 5.8; paper against desk 1.22 and 1.36; selected background against frame 1.37 and 1.25; selection against paper 2.19 and 1.65; warning on frame 8.7 and 5.6; danger on frame 8.1 and 6.1; disabled control on frame 3.1 and 2.1. Re-measure in the native window before changing a value.

## Shape and controls

- Controls and fields have a 4 px radius. Menus, panels, dialogs, banners, toasts and the formatting tooltip have 8 px. Covers, the featured card and sheets are square.
- Icons sit in a minimum 32 px target with a visible 2 px accent focus outline.
- Preserve keyboard access and meaningful accessible names when labels collapse. Verify visible focus, text contrast and unclipped menus with actual content in the native window.
- Distinguish destructive actions in text as well as colour.

## Projects

- Feature the open project: cover, name, active draft and page count, draft count and edit date, Resume writing. List the others most recently edited first as rows with a thumbnail, the same details and a separate More button. The whole row opens the project; the row and More are separate keyboard targets.
- **Layout.** Above 1040 px, up to three other projects sit beside the feature; with more, the feature spans the width and the others flow below in three columns. At 1040 px and below the others always sit below the feature in two columns, and in one at 670 px and below. Without an open project show the same columns with no feature, no Resume and no “Other projects” heading. With a single open project show the feature alone.
- Count and name the items as projects: “12 projects”, “No projects yet”.
- A duplicate name shows its folder on a third line. An unreadable entry keeps its row with a dashed placeholder, the explanation in warning colour with an icon, and a More button that offers deletion only.
- An empty library shows the heading, both actions, “No projects yet” and where the library lives. A failed listing shows “Tir could not read the library” with the reason and must never look empty.

## Writing header

Above 520 px, one row of three columns, `minmax(0, 1fr) auto minmax(0, 1fr)`, so the centre group never moves with the names. At 520 px and below, [two rows](#two-rows).

- **Left:** Scenes toggle, Projects, project name, draft menu. The toggle sits on the side where the sidebar opens. Under pressure the project name truncates first. In one row the draft name is at most `18ch` wide (about 18 characters) and ends in an ellipsis when longer; it never collapses to an icon and stays visible at every width. Below the study's 720 px the draft menu drops its branch icon (640 px down), then the project name goes (586 px down), so the draft name keeps its room.
- **Centre:** Undo and Redo, one rule, then bold, italic, underline and dual dialogue. Show a background only on hover, focus or active formatting. Fold the four formatting actions into one Format menu when they do not fit: the study switches at 1040 px, production measures the room with both names at a set width, so the group never moves with them. The rule goes with the buttons, and Format is as quiet as they are. In a window too short for a fold menu, the menu scrolls and opens at its checked row. Hide script formatting during title editing and show Back to script there.
- **Right:** Export, Find, Focus, keyboard shortcuts, theme. Export opens PDF, Final Draft and Fountain. Its buttons sit edge to edge from 586 px down, where one row is otherwise too narrow for all five. The theme switch is an icon whose name says what it switches to. Keep the keyboard icon even in a half-width window; Ctrl+/ opens the same sheet.
- The draft menu holds drafts with dates, then Fork and Rename, then Delete draft. Keep the draft name visible. Drop the Scenes, Projects and Export labels before folding the format buttons. Neither labels nor buttons return as the window narrows. The study drops labels at 1167 px when writing; the app measures the space. At 1040 px and below, hide the labels on the title page too.

### Two rows

At 520 px and below the header is 84 px high: two rows of 32 px controls, 4 px apart. The [status bar](#status-bar) changes at the same width.

- **First row:** Scenes, Projects and the draft menu. The draft name drops its `18ch` limit and ends in an ellipsis only where the row does.
- **Second row:** Undo, Redo and Format at left, or Back to script during title editing; Export, Find, Focus, keyboard shortcuts and theme at right.
- The project name stays hidden and Format stays folded even where there is room: nothing returns as the window narrows.

## Scene list

Title page above Scenes. Each row shows the scene index, the heading on up to two lines and the starting page as “p. 3”. Dim the time of day and keep its dash with it on one line (`white-space: nowrap`; a no-break space after a hyphen still allows a break). Keep the left stripe on the current scene. Dock the list when there is room, otherwise overlay it and dismiss it after a jump.

Use secondary text for the time of day at 86% opacity in Dark and 93% in Light. On a hovered or current row in Light use full opacity: the contrast against the selected background is 4.68:1, down to 3.61:1 at 86%.

The study docks from 1128 px: 280 px for the list, 816 px for the paper at 100% and 16 px either side. The app docks from a window width of 1140 px to [reserve the scrollbar](../findings.md#placement-and-text), independent of zoom.

## Status bar

Zoom at left, the page number centred between previous and next arrows, then the formatting count, save and backup status, and the current element at right. The element picker opens upwards. Hide the formatting count at zero. From 670 px down the arrows hide and the page number, which still opens Go to Page, shortens to “118 / 120”. From 520 px down the status keeps its glyph and drops its label.

Use one clickable status in the writing footer and Projects header. Keep the healthy state muted, without a success toast or pulsing indicator. Give the button an accessible name and tooltip spelling out both local and remote state. The panel shows both states, last successful backup when known, queued work, repository, library and applicable actions; its heading icon takes the state's colour.

| State | Glyph | Label | Colour |
| --- | --- | --- | --- |
| Saved and backed up | Cloud with check | Saved | Secondary |
| Local write | Clock | Saving… | Secondary |
| Saved with work pending or sending | Cloud with clock | Saved | Secondary |
| No repository | Slashed cloud | Saved locally | Secondary |
| Offline | Slashed cloud | Offline | Secondary |
| Incoming work | Cloud with down arrow | Update waiting, plus the Load banner when appropriate; Updating… while Tir brings it in | Secondary |
| Paused or failing | Triangle | The specific backup problem | Warning |
| Failed local write | Circle with exclamation | Not saved, bold, above every remote state | Danger |

Saving… shows over every backup state except a problem, which stays in view while Tir writes. The label keeps the width of the one a save swaps in, so saving moves nothing beside it. Keep the existing retry, conflict, connect and handover logic. Show the actual state from the application. The study's timestamps, repository and recovery messages are fixtures.

## Supporting views

- **Title page.** Pair structured fields with a print preview on the theme's paper and ink, like the script page. Stack them with the fields first at narrow widths. Draft and date start hidden. In the app the preview keeps the page's true size at the writer's zoom, so they sit side by side only where 260 px of fields fit beside it: 1140 px of desk at 100%, which a 1440 px window with Scenes docked has. The fields widen to 340 px beside the preview and stay in place while it scrolls; stacked, they are up to 520 px wide and centred, and a preview wider than the desk scrolls sideways from its left edge.
- **Keyboard shortcuts.** Three columns, two from 1040 px down and one from 700 px down. Key caps take the frame's colour with text in ink, as Back to script's Esc does; menu rows keep their quieter caps.
- **Find.** Use an upper-right overlay with count, arrows, match case and whole word. The button before the query expands the second row for replacement and moves typing there; the row stays as the writer left it. The bar keeps one width, so a changing count moves nothing. Keep the match in view without reflowing the page: scroll only when the match is out of sight or under the bar, to the middle of the space below the bar. Where the page is at its top and the match is still under the bar, as on page 1 at low zoom or in Focus mode, the bar moves to 4 px below the match instead; it follows the match as the script moves or scrolls, and returns for the next match clear of its place, once the script is clear of it and when Find closes. Scrolling a match under the bar in its place leaves the bar there.
- **Writing aids.** Show up to five 32 px suggestion rows beside the caret, with scrolling and a short key hint. The highlighted row has the selected background and an accent stripe, and stays in view as the arrow keys move. Where the popup fits neither below nor above its line, it takes the side with more room and shows fewer rows; with less than 130 px it drops its title and key hint. Long names wrap in a narrow window. Keep proposed text out of the manuscript until accepted. A formatting finding's tooltip opens just below its line, so the flagged text and the caret stay in view.
- **Backup panel.** Open it from the status, above it in the footer and below it on Projects, 360 px wide. A 16 px heading beside the state's icon, the explanation, then rows with their values at right: on this machine, last backup when known, repository, library and how saving works. The actions are at the right, the filled one last; Tab still goes from it to Change repository. In a short window the panel scrolls, by the arrow, page, Home and End keys too, and its actions stay in view at its foot.
- **Load banner.** Centre it over the script 12 px below the header, or below the window's top in Focus mode while the header is hidden. With Find open it sits 8 px below the Find bar and moves with it, and Find keeps the current match clear of both. It keeps that place while Focus mode has faded the bar, so it doesn't jump as the header comes back.
- **Panels and dialogs.** Anchor transient choices to their controls. Centre creation, rename, import, export options and destructive confirmations. The confirming button is filled: accent, or danger for a deletion. Cancel is plain text beside it. Show export success briefly near the bottom, 12 px above the status bar. A toast shows over an open Scenes overlay, and above a menu, panel or suggestion list that is already open where it would be. With no room between that and the header, or when the popup opens later, the popup may cover the toast in the writing window; on Projects the toast stays on top. Preserve recovery actions and keep failures visible.
