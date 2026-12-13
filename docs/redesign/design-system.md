# Tir visual design

Use [study.css](study.css) for colours, spacing and type. At 1440 × 900 the Projects header is 60 px high and the content is 1152 px wide. The featured cover is about 337 × 421 px. The writing header is 52 px, the sidebar 280 px and the footer 42 px. At 720 px the other projects move below the feature and Scenes overlays the desk. Preserve the writer's zoom across resizes.

Use TeX Gyre Adventor for Projects headings, Inter for controls, Newsreader for cover lettering and Courier Prime with its Cyrillic companion for scripts. The study uses installed Adventor and Inter. During implementation confirm font availability in the packaged environment and check redistribution terms before bundling any new font. Keep the existing screenplay fonts and metrics.

**Protect the printed page.** At 100% a Letter sheet measures 816 × 1056 CSS px with 16 px rows. The draft design's variable paper height, browser wrapping, automatic heading bold and text-size zoom would change what writers see. Keep the [shared layout engine](../architecture.md#the-editor), ProseMirror projection and transform-based zoom. Never port the study's approximate pagination, CSS zoom or sample script to the app. Keep PDF output black on white.

## Palette

| Role | Dark | Light |
| --- | --- | --- |
| Frame | `#1d1e21` | `#e7e7e3` |
| Desk | `#16171a` | `#d6d7d5` |
| Sidebar | `#202125` | `#e2e3e0` |
| Paper | `#27282c` | `#eeeee9` |
| Text | `#e3e4e6` | `#25272c` |
| Secondary text | `#b4b7bf` | `#54575f` |
| Divider | `#41434a` | `#bfc1c2` |
| Control border | `#777b85` | `#737781` |
| Accent | `#a6b9ff` | `#2948a5` |
| Text on accent | `#161d30` | `#f3f2ee` |
| Selected background | `#2e3549` | `#d8dfed` |
| Warning | `#e0ab97` | `#813d2e` |

## Controls

The [study](index.html) uses 13 px interface text, 12 px secondary controls and a 16 px project name in the writing header. Icons sit in a minimum 32 px target with a visible 2 px focus outline. Use tabular digits for changing counts. Reserve the filled accent for Resume writing on the populated Projects screen.

Keep local save and remote backup distinguishable in both themes. Pair warnings with text. Preserve keyboard access and meaningful accessible names when labels collapse. Verify visible focus, text contrast and unclipped menus with actual content in the native window.

## Writing controls

Keep Undo and Redo visible. Separate them from the bold, italic, underline and dual dialogue buttons with one rule. Show the background only on hover, focus or active formatting. Collapse the four formatting actions together into Format when space is tight. The study switches at 1040 px. Production should measure available room with actual project and draft names. Keep the keyboard icon in the normal header even at half width. Use Ctrl+/ and the icon to open the same grouped shortcut sheet.

Keep scene numbers, starting pages and time of day secondary. Preserve the left stripe on the current scene. The draft menu groups drafts with dates, fork and rename, exports and finally Delete draft. Distinguish destructive actions in text as well as colour.

## Saving and backup

Use one clickable status in the writing footer and Projects header. Keep the healthy state muted, without a success toast or pulsing indicator. The text and icon together convey status. Give the button an accessible name and tooltip spelling out both local and remote state. The panel shows both states, last successful backup when known, queued work, repository, library and applicable actions.

| State | Compact presentation |
| --- | --- |
| Saved and backed up | Checked cloud and Saved |
| Local write | Clock and Saving… |
| Saved with work pending or sending | Cloud with clock and Saved |
| No repository | Slashed cloud and Saved, explain local-only storage in the panel |
| Offline | Slashed cloud and Offline, with queued changes in the panel |
| Incoming work | Update waiting and the existing Load banner when appropriate |
| Paused or failing | Amber warning and the specific backup problem |
| Failed local write | Persistent red Not saved, taking priority over every remote state |

Keep the existing retry, conflict, connect and handover logic. Show the actual state from the application. The study's example timestamps, repository and recovery messages are fixtures.

## Supporting views

- **Title page.** Pair structured fields with a white print preview. Stack them with the fields first at narrow widths. Draft and date start hidden.
- **Find.** Use an upper-right overlay with count, arrows, match case and whole word. Expand the second row for replacement. Keep the match in view without reflowing the page.
- **Writing aids.** Show up to five suggestion rows beside the caret, with scrolling and a short key hint. Keep proposed text out of the manuscript until accepted. Use subtle spelling underlines and margin marks. Hide the formatting count at zero.
- **Panels and dialogs.** Anchor transient choices to their controls. Centre creation, rename, import, export options and destructive confirmations. Show export success briefly near the bottom. Preserve recovery actions and keep failures visible.
