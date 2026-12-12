# Tir: technical findings

Evidence that is expensive to reconstruct from code. Read the affected section only. [Product limits and open verification](brief.md#known-limits-and-verification-gaps) are separate from these observations.

## Final Draft's default screenplay format

Default-format reference used by Tir, inferred from three Final Draft FDX files (versions 1, 5 and 6: `unclebob/ScriptSchedule/script.fdx`, `cullvox/bluemetal/Docs/Maginvox.fdx`, `darrenprx/azkript/examples/sample.fdx`; inspected 2026-11-26). FDX stores per-document settings, not proof of defaults. Widths come from the [PDF corpus](#calibration).

| Element | Left (in) | Right (in) | Width (cells) | Space before (rows) | Alignment | Capitals |
| --- | ---: | ---: | ---: | ---: | --- | --- |
| Scene Heading | 1.50 | 7.50 | 61 | 2 | Left | Yes |
| Action | 1.50 | 7.50 | 61 | 1 | Left | No |
| Character | 3.50 | 7.25 | 38 | 1 | Left | Yes |
| Parenthetical | 3.00 (2.90 first) | 5.50 | 25 (26 first) | 0 | Left | No |
| Dialogue | 2.50 | 6.00 | 35 | 0 | Left | No |
| Transition | 5.50 | 7.10 | 16 | 1 | Right | Yes |
| Shot | 1.50 | 7.50 | 61 | 2 | Left | Yes |
| General | 1.50 | 7.50 | 61 | 0 | Left | No |

The reference is US Letter with 1 in top and bottom margins, 0.5 in header/footer, 12 pt Courier, 10 characters and six rows per inch. Default sentence breaking and dialogue continuations are on; scene continuations are off. Page numbers generally end with a period; not all samples do.

`src/core/format.ts` holds these values and the [line widths](#line-widths), [pagination](#pagination) and [dual dialogue](#dual-dialogue) settings below; change one only with new evidence recorded here.

### FDX import structure

Root `Content` contains typed `Paragraph` elements with `Text` runs. Dual dialogue uses a `DualDialogue` inside a paragraph. `ScriptNote` can be anchored among runs or unanchored; `RevisionID="0"` is unrevised. `TitlePage/Content` is positioned text, not named fields; Story Architect also uses `General` for title paragraphs and emits margin values that are not points. Final Draft run `Style` appears to replace, not supplement, `FontSpec` style; not tested in the app. Sources: [example-file comparison](https://github.com/NoJuanNobody/scriptcraft/blob/fce1d3c57a1964742d989d6488df638fc97f089d/docs/fdx-format.md) and [Story Architect exporter](https://github.com/story-apps/starc/blob/1caa60f03b2f907ceaf3a9772b9f1596151eae10/src/corelib/business_layer/export/screenplay/screenplay_fdx_exporter.cpp).

## Line widths

Final Draft breaks as if cells were about 7.08 pt wide, but prints at 7.2 pt. Action commonly fits 61 and dialogue 35. Breaks can follow a word hyphen, not an em dash; a hyphen can hang one cell past the width. The inferred rules matched wraps in 6,874 of 6,888 single-page elements. Some 36-character dialogue lines rich in narrow letters still differ; cue widths have few borderline examples. Evidence: seven [calibration PDFs](#calibration), 2026-11-26.

## Pagination

The corpus shows 54 body rows. `(MORE)` can use the row below and a repeated cue takes the row above the next page's first line. With smart quotes on, its default, Final Draft prints `(CONT’D)` with a curly apostrophe. Sentence splits typically leave at least two lines on each side; a parenthetical can precede `(MORE)`. No page in the comparison started with a transition or ended with a heading. Shot keeps are less certain: Superman has probable shots just before page breaks ahead of headings. Long repeated cues, automatic `(CONT'D)` triggers and dual dialogue crossing a page boundary need matched Final Draft examples. No dual dialogue block in the corpus crosses a page.

## Dual dialogue

Left and right columns are 1.5–4.375 in and 4.625–7.5 in. Dialogue fits 29 cells; the cues are centred before adding automatic continuations. Parentheticals start 0.25 in into the column and fit about 23 cells, with few borderline samples. Measured in Babygirl, After the Hunt, Queer, Heretic and The Fire Inside (dual rows only).

## Calibration

`mise run parity` uses ignored `calibration/` inputs; source scripts never enter Git. The working corpus is seven Final Draft 10–13 PDFs exported on a Mac on US Letter without locked revisions. Sources (retrieved 2026-11-26):

- [A Real Pain](https://assets.debut.disney.com/documents/A%20REAL%20PAIN_Shooting%20Script%20FINAL%20copy.pdf), [After the Hunt](https://amazonmgmstudiosguilds.com/app/uploads/2025/08/After_The_Hunt_Screenplay_FIN.pdf), and [Superman](https://www.superman.com/script/supermanscript.pdf).
- A24 awards PDFs: `https://a24awards.com/assets/<name>-screenplay.pdf`, with `Babygirl`, `Heretic`, `Queer` and `Sing-Sing`.

On 2026-11-29, 582/605 reseeded page ends matched after ambiguity exclusions; without reseeding, 270/722 page starts matched from page 1. This diagnoses local layout mismatches, not [page parity](brief.md#page-parity).

### Reading screenplay PDFs

Extraction cannot distinguish split Action from two paragraphs, authored from layout breaks, or empty elements from spacing. Shots at page starts, images and custom templates muddy reconstruction. The diagnostic retains ambiguous new-cue suffixes and discards only repeated cues at page breaks. Read extraction warnings before changing layout to fit a PDF.

### Final Draft verification

If desktop Final Draft becomes available, use original fixtures and record the app version, template and settings for each check:

1. **Final Draft → Tir:** save FDX and export its matching PDF from Final Draft (default US Letter feature template, Normal spacing). Compare the first script line of every page from page 1 and the page count, without reseeding. Include a feature-length draft and focused cases for sentence splits, automatic/repeated cues, dual dialogue at a page break and borderline widths. Use the FDX to separate authored breaks from layout.
2. **Tir → Final Draft:** open and edit Tir's exported FDX. Check title fields, element types, emphasis, dual dialogue, explicit breaks and default layout settings. Tir reading its own export is not this check, and this check does not prove page parity.

## Courier Prime

Bundled OFL Courier Prime advances 1228/2048 em, about 7.195 pt at 12 pt; the engine's grid is 7.2 pt. Disable `liga` in editor and PDF: the italic faces collapse fi/fl into one cell otherwise. Courier Final Draft is proprietary and not bundled. Advances match across the two bundled families, but glyph availability can differ by face, e.g. the Cyrillic Bold Italic lacks Ө/ө. Test the actual style and draw positions. A standalone combining comma below has zero advance; a pasted accent that composes into a supported glyph is not the same case. WebKit can fall back through the CSS font list; fallback on screen is not proof of printable coverage.

The Cyrillic companion is Ivan Gladkikh's 2016 OFL release, bundled as unmodified TrueType files. The original workshop site's `courierprime.zip` is in the Wayback Machine's 2024-09-01 snapshot (SHA-256 `353116b9f47e81c0eca7854bfbf02ef2fe4f73d1d5b93d4e788511c85ff552cd`); Story Architect's copies differ by a glyph in each face. Keep [the bundled notices](../src/ui/fonts/) with the fonts.

### Mixed-direction text

In a WebKitGTK and PDF probe with the [original fixture](../src/core/fixtures/mixed-direction.fountain) (2026-11-28), pinning a mono font supported the cells of unpointed Hebrew, but still needed paragraph bidi resolution and per-line visual reordering. PDF readers reordered wrapped numbers and Hebrew differently from stored text; `/ActualText` alone did not fix extraction. Arabic `سلام` shaped to three glyphs and 21.67 pt rather than four cells and 28.8 pt; vowel marks used positioned zero-advance glyphs. The PDF library's subset path reads glyph IDs but does not apply the shaper's offsets. Adding a fallback font cannot fix ordering, shaping, extraction or caret mapping. Keep logical offsets, resolve visual runs per line, and measure shaped clusters before choosing breaks if expanding support.

## Fountain

The [Fountain 1.1 syntax](https://fountain.io/syntax/) cannot directly express Shot and General types, forced dialogue/parentheticals, arbitrary speech breaks and centring, or an empty line inside a title field. Tir uses `[[tir:type]]` notes for some distinctions; other apps may ignore them. Crossing or touching inline styles inside a word can fail to round-trip. Escaping must avoid accidentally opening `/*` or `[[`. An exactly two-space line can encode an empty line inside an element. Use writer/readback coverage and the explicit loss report rather than assuming a textual round trip is lossless.

### Character cues and other readers

The 2026-12-07 comparison used 43 original inputs across Tir, fountain-js 1.2.4, screenplain 0.12.0 and jouvence 0.4.2. It did not cover Highland, Beat, Fade In or Final Draft's Fountain reader.

- Fountain-js and screenplain read `MAYA`, `MAYA (V.O.)`, `@WEIß` and `**MA**YA` over Dialogue as cues. A lone `@MAYA` reads as Action in both; jouvence rejects it. Tir reads the lone forced cue as a cue, as the [reference parser's source](https://github.com/nyousefi/Fountain/blob/c09b65e9d4bf6cb1c672501f793b9b3f2becd452/Fountain/FastFountainParser.m) suggests it would; that parser was not run.
- Plain `CUT TO:` over Dialogue disagreed across readers; a bare standalone `CUT TO:` read as Transition in Tir, fountain-js and screenplain. Unmarked multiline Action starting with `מאיה` and a top-of-file cue `TITLE: RAY` were also misread by fountain-js. In those three cases `@CUT TO:`, `!מאיה` and `@TITLE: RAY` kept type and text in Tir, fountain-js and screenplain.
- Tir now forces cues whose names have no uppercase or titlecase letters (`@מאיה` over Dialogue); that output was not retested in other readers. Jouvence also misreads plain `R2D2`, `TOMÁS`, `O’BRIEN` and dual cues. The reference parser's unforced cue rule would reject lowercase extensions other than `(cont'd)`.
- Markers are not a universal fix: fountain-js can retain `!` before leading spaces, and screenplain can still interpret `@TITLE: RAY` as metadata if the Dialogue also looks like a title field. Tir's loss check cannot detect disagreement with another reader.

### Clipboard fragments and other apps

Isolated WebKitGTK 2.54.2 on Xvfb, 2026-12-08: X11 clients received `text/plain` and `UTF8_STRING`; Tir's private type was inside `org.webkitgtk.WebKit.custom-pasteboard-data`. `xclip` simulated an app returning only text.

Copy from a Transition typed `cut to:` and paste within Tir kept the typed fragment inline. After text-only transfer or middle click, `CUT TO:` inserted a Transition; explicit plain `!CUT TO:` pasted inline text. That is a parser result, not an identifiable clipboard origin. Other syntax lookalikes can also change type or shed a marker (`.38 revolver`, `!Stop`); adding a forcing marker to copied fragments would expose it in other apps.

## PDF libraries

PDF placement and text extraction are independent checks; use `unpdf` (pdf.js) for both text and coordinates. `pdf-lib`'s `drawText` expands or strips control characters and can silently emit a missing glyph; fontkit's accent handling at style boundaries can be wrong. Tir preflights and sets text itself. Setting `font` on every `drawText` call duplicates page resources; use face changes. `pdf-lib` has no outline or page-label API, so Tir writes those dictionaries itself, following PDF 1.7 §§12.3.3 and 12.4.2. Keep subset names (six capitals and `+`, different for each subset in a file, §9.6.4) and Unicode maps valid for PDF readers.

## Spell check

The bundled dictionary is SCOWL US English Hunspell release `2026.02.25`, size 60, accents stripped. Keep its [notice](../src/ui/dictionary/README_en_US.txt) with the data. The small checker supports this dictionary's directives, not arbitrary Hunspell dictionaries. A same-file comparison with Hunspell 1.7.5 accepted all 109,922 enumerated words; 54 of 4.42 million candidate forms differed in case handling. Keep dictionary and suggestion work in the worker. Vite must not inline the small `.aff` file as a `data:` URL: the release CSP disallows that fetch. Keep `?url&no-inline` on both files.

SCOWL's compound rules build only ordinals such as `21st`, so the checker leaves words holding a digit unchecked and skips `COMPOUNDMIN` and `COMPOUNDRULE`; it finds words itself, so it skips `WORDCHARS`. Suggestions try every word two edits away only for words of up to ten letters, and only when fewer than three suggestions have been found by then: that work grows with the square of the word's length, to about a tenth of a second at ten letters. Repeated candidates cost a lookup each, less than remembering every string tried.

## Editor

Native WebKitGTK 2.54 observations; Chromium alone misses these cases:

- Scroll the document, not an overflow container; keep the script frame in block flow. A flex **column of non-shrinking paragraphs inside** the editable root made page-removal layout faster. A native outline on the script or broad touch/wheel handlers introduce whole-draft work. Scale from the top left with a transform: CSS `zoom` drifted 22.6 px by page 121 at 110% and sent clicks to wrong lines.
- Bare Xvfb at 100 DPI gave `devicePixelRatio` 1.0398, drifting 47.29 CSS px vertically by page 120; a one-line draft passed. 96 DPI removed vertical drift, but text still advanced 10 CSS px instead of 9.6 until unhinted XSettings restored a 9.594 px advance. Use the [Xvfb launch](development.md#xvfb-placement-trial) before diagnosing placement.
- Native focus can restore the old selection and scroll despite `preventScroll`; focus before moving selection and restoring scroll. At a line break, use the native endpoint rather than position-derived coordinates; Up/Down across page gaps can skip a line. ProseMirror can reuse an equal paragraph at a new position, so reapply its geometry.
- A tab needs a separate span at `tab-size: 0` to consume exactly one cell off the paragraph's grid. Break/indent decorations must attach to one edge even when emphasis or Find splits a grapheme; noneditable break widgets trapped Left. CSS capitals print `ß` as `SS` and push the rest of the line along, so the editor keeps such characters as typed. A trailing line feed alone opens no row for a generated `(CONT'D)`; a zero-width space after it does.
- Mapping a decoration set through many edit steps scales poorly, and creating one costs time for each element times each decoration, so the editor patches its set after an edit. For Find, paint passive matches with CSS Custom Highlights where available and keep an inline current match. WebKit paints ranges via the originating elements' highlight rule, not just the root. ProseMirror replaces text nodes even for a change of decorations alone, which leaves static ranges on detached text: repaint them on each mutation of the editable root. Batch Replace all text edits by element; rebuild decoration sets when mapping would be more expensive.
- WebKit dispatches `copy` and `cut` for a collapsed selection. `TextSelection.eq` ignores the `SceneSelection` subclass, so normal clicks must explicitly clear a whole-scene selection even when the caret stays put. See the [remaining keyboard limit](brief.md#known-limits-and-verification-gaps).
- Native middle paste fires `paste` with regular clipboard text; the subsequent cancelable `beforeinput` carries PRIMARY. Native drag can change selection and modifier state before drop; capture source and intent at drag start. Check dead keys and composition in the native window.
- Register drag start after ProseMirror ends its pointer gesture or mouseup can reset the drop caret. WebKitGTK can report Ctrl on a copy-only drop even for a move. Track drag end on the source itself: a redraw can detach it. A dead key can report key code 229 before native composition replaces the selection.
- Applying plain typing and deletion directly avoids a second layout and editing-state calculation in WebKit. Use the browser's deletion range and leave composition native. At a caret between two elements (a `TextSelection` at depth 0), WebKitGTK 2.54.2 aims typing at the start of the element below in `beforeinput`'s target range, though below the last element at its end, so typing there follows the selection instead; a dead key there reports key code 229 first, so its composition starts in the element above too.
- With the primary button held over editable text, WebKitGTK can deliver wheel events without scrolling the document. A wheel listener scoped to the selection gesture avoids that stall without adding a broad wheel listener to the mounted editor.
- WebKitGTK exposes an external popup's selected option through the editable root's `aria-controls` and `aria-activedescendant` once the option exists. A live region alone did not announce inline spelling in Orca 51.1; retain the ATK notification with the finding in the accessibility tree. gtk-rs 0.18 binds no `AtkLive`, so the `notification` signal takes its politeness as a `gint` (polite is 1). See [desktop checks](development.md#desktop-ui-checks).
- A caret's `coordsAtPos` box is its font's height centred on its line, not the line's box: the autocomplete popup and spelling menu find the line's top from that centre and the zoomed line height (`list-popup.ts` `lineAt`).
- Laying out the scene list in an edit's own frame made a page-adding keystroke about 10 ms slower on 120 scenes, since every later scene's page number can change; the list redraws after the frame (`dom.ts` `afterNextPaint`). Its rows are flex boxes: a grid laid them out alike at twice the cost.
- A press on a disabled button's content gets only `pointerdown` and `pointerup`, no `mousedown`, `mouseup` or `click`, and still moves focus out of the editor. Cancelling `pointerdown` keeps focus where it is, and on an enabled button `click` still follows.
- Focus mode fades the bars with `opacity` and `pointer-events` and leaves them focusable, so a bar holding focus shows again; making the sidebar `inert` instead made turning focus mode on or off 12 to 16 ms slower.
- `showModal()` focuses the dialog's first focusable control, or its `autofocus` one, and closing the dialog gives focus back to what had it before, before the `close` event fires.
- WebKitGTK reports Shift+Tab with `key` "Unidentified" (`code` "Tab", `keyCode` 9); Shift+Enter keeps `key` "Enter". Match editor keys by prosemirror-keymap's names (`keydownHandler`), which fall back to `keyCode`, not by `event.key`; outside the editor, as in the toolbar's fold menus, match Tab by `code`. `editor-harness.ts` reports Shift+Tab the same way.

### Typing baseline

Isolated Hyprland/WebKitGTK 2.54.2, 120-page `spike`, 100% zoom, 2026-11-27–28: median ordinary typing took 10–12 ms to layout and 17–19 ms through frame and timer; page removal took 19 and 26 ms. Reference points, not budgets. [Pair short probes](development.md#measuring-the-editor) on the same machine; force layout on the affected subtree, not body height. At 150%, snapping can shift boxes by about 1.2 px; check hits separately. In one JavaScriptCore sample, Fountain lookbehind cost 8 ms versus under 1 ms without it.

## Library on disk

Portable names avoid Windows reserved device names and trailing dots/spaces. The cap accounts for temporary suffixes below the filesystem's entry length. `flock` locks the directory inode, even via another path, and two opens of one folder in one process exclude each other as two processes do. The system lets the lock go when the process ends, however it ends, so a crashed Tir leaves no stale lock; an explicit unlock avoids a transient inherited descriptor delaying release during a concurrent fork. Git checkout times are not edit times; use history when available and fall back to file times when it is not. Temporary files request mode `0600`; a filesystem without Unix modes, such as VFAT, applies its mount permissions instead.

On disposable VFAT (Linux 7.3.6), case-only `rename` returned success without changing stored spelling. A two-hop rename changes spelling, but a crash between hops must leave a valid manifest and reachable draft. Git on VFAT kept the old index spelling with `core.ignorecase=true`; setting it false alone staged both paths. Stage the stored spelling and remove the stale index entry without touching the worktree. `RENAME_NOREPLACE` can publish on VFAT, where hard links cannot. Btrfs supported `RENAME_EXCHANGE`; on a filesystem without it, a check followed by rename is not atomic against external changes. These were interruption/failure probes, not power-loss tests.

`renameat2` returns `EINVAL` for a flag the filesystem lacks; Tir also treats `ENOSYS` (no such call) and `EOPNOTSUPP` as unsupported. Without `RENAME_NOREPLACE`, a folder moves over an empty one Tir has just made, and a file moves once its new name is checked free, which is not atomic.

Git 2.56 does not signal absence consistently. `merge-base --is-ancestor` exits 1 only for a commit that is not an ancestor, and 128 for an unknown commit or an unborn `HEAD`; `rev-parse -q --verify NAME^{commit}` exits 1 for either, and also for a ref naming an object the repository lacks. Without `^{commit}`, that ref verifies, which is how Tir tells a damaged ref from an absent one; a loose ref file Git cannot parse still reads as absent. `log -g` prints nothing and exits 0 for a missing, empty, unreadable or malformed reflog. `log -- PATH` with `--diff-merges=separate` follows both parents of a merge that matches one of them, with or without `--full-history`; without `--diff-merges`, a merge shows no change of its own.

## GitHub

GitHub's anonymous REST endpoint returns `200` and `private: false` for a public repo (observed with `/repos/git/git`, 2026-11-29). A private or missing repo can return `404`; rate limits and unexpected responses do not establish privacy. Anonymous Git transport is not equivalent: public HTTPS can demand credentials during unusual traffic. The app's refusal and backup flows were tested separately against local bare repositories. See [Backup](architecture.md#backup).

libsoup's session timeout counts each I/O step on its own and does not cover resolving the name, so `github.rs` cancels the anonymous API request with a timer of its own over the whole request.

## Desktop stack

Use the Rust-side close handshake. Tauri's JS close listener can outlive a page reload, and JS `destroy` requires a capability Tir does not grant. Invoke blocking GTK picker calls off the main thread; plugin permissions govern JS commands, not native calls. A synchronous Tauri command runs on the GTK main thread, so only such a command may touch GTK widgets, as `announce_spelling` does; an `async` one shares Tauri's runtime threads, so backup work that may wait minutes for GitHub goes to `spawn_blocking`. rfd 0.17.2's GTK backend passes a message dialog's body to GTK as a printf format and every dialog string as a C string, so Tir doubles `%` and shows a NUL as U+FFFD. Tauri's JSON IPC carries bytes as a list of numbers and a header holds only ASCII, so `exportPdf` sends the PDF as the raw request body and its name percent-encoded in `tir-name`. A test reporting `Gtk-CRITICAL` during path entry still completed the picker; observe the result. Release WebKit's environment inspector is independent of the Tauri devtools flag, so keep the wrapper unsetting both inspector variables. While a native message dialog is open, GTK ignores a window manager's close request for the main window (Xvfb with Openbox, 2026-12-07): during the backup-open confirmation, only ending the session or killing Tir quits it. `crypto.getRandomValues`, which makes project and draft identities (`library.ts` `newId`), is available in the custom-protocol webview as well as in the development server.

## NixOS development shell

Rust's bundled LLD bypasses the Nix linker wrapper, which records GTK and WebKit store paths. Without `-Clinker-features=-lld`, the app built but failed to find `libgdk-3.so.0` at launch. Tauri's prebuilt Node CLI binding also needs `liblzma.so.5`; the shell supplies it even under Nix Node. The GTK schema path is needed for Wayland scaling and dialogs. Keep these in mind when changing Rust, Node or nixpkgs.
