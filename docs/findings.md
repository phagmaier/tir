# Tir: technical findings

Evidence that is expensive to reconstruct from code. Dated measurements apply to the builds and inputs tested, not necessarily the current build. See [product limits and open verification](brief.md#known-limits-and-verification-gaps).

## Final Draft's default screenplay format

Tir's [layout](../src/core/format.ts) and [FDX settings](../src/core/fdx/format.ts) are inferred from [three published FDX files](#published-fdx-samples) (versions 1, 5 and 6; inspected 2026-11-26) and widths measured in the [PDF corpus](#calibration). FDX stores per-document settings, not proof of defaults or of the authoring app.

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

The reference is US Letter with 1 in top and bottom margins, 0.5 in header/footer, 12 pt Courier, 10 characters and six rows per inch. Sentence breaking and dialogue continuations **across pages** are on; scene continuations are off. Page numbers generally end with a period; not all samples do.

### FDX import structure

The root's `Content` contains typed `Paragraph` elements with `Text` runs. Dual dialogue uses a `DualDialogue` inside a paragraph. `ScriptNote` can be anchored among runs or unanchored; `RevisionID="0"` is unrevised. Final Draft run `Style` appears to replace, not supplement, `FontSpec` style; inferred from [example files](https://github.com/NoJuanNobody/scriptcraft/blob/fce1d3c57a1964742d989d6488df638fc97f089d/docs/fdx-format.md), not tested in Final Draft.

`TitlePage/Content` is positioned text, not named fields. Field inference is ambiguous. The v1 and v5 samples use left/right indents of 1.00/7.50 in (1.25/−1.25 on right-aligned rows), not Tir's 1.50/7.50. Both match Tir's `SpaceBefore`, `Spacing` and `Leading`. Expect **title page indents**, not **title page spacing**, even without deliberate customisation. [Import tests](../src/core/fdx/read.test.ts) distinguish visible losses from differences on blank rows.

## Line widths

Final Draft breaks as if cells were about 7.08 pt wide, but prints at 7.2 pt. Action commonly fits 61 and dialogue 35. Breaks can follow a word hyphen, not an em dash; a hyphen can hang one cell past the width. The inferred rules matched wraps in 6,874 of 6,888 single-page elements. Some 36-character dialogue lines rich in narrow letters still differ; cue widths have few borderline examples. Evidence: seven [calibration PDFs](#calibration), 2026-11-26.

## Pagination

The corpus shows 54 body rows. `(MORE)` can use the row below and a repeated cue takes the row above the next page's first line. With smart quotes on, its default, Final Draft prints `(CONT’D)` with a curly apostrophe. Sentence splits typically leave at least two lines on each side; a parenthetical can precede `(MORE)`. No page in the comparison started with a transition or ended with a heading. Shot keeps are less certain: Superman has probable shots just before page breaks ahead of headings. Long repeated cues, automatic `(CONT'D)` triggers and dual dialogue crossing a page boundary need matched Final Draft examples. No dual dialogue block in the corpus crosses a page.

## Dual dialogue

Left and right columns are 1.5–4.375 in and 4.625–7.5 in. Dialogue fits 29 cells; the cues are centred before adding automatic continuations. Parentheticals start 0.25 in into the column and fit about 23 cells, with few borderline samples. Tir uses 23 on the first line and 22 after the hanging indent. Measured in Babygirl, After the Hunt, Queer, Heretic and, for dual rows only, The Fire Inside.

## Calibration

With no files named, `mise run parity` reads the PDFs directly in the ignored `calibration/` folder, not its subfolders. The seven reference PDFs were exported from Final Draft 10–13 on a Mac on US Letter without locked revisions. Sources (retrieved 2026-11-26):

- [A Real Pain](https://assets.debut.disney.com/documents/A%20REAL%20PAIN_Shooting%20Script%20FINAL%20copy.pdf), [After the Hunt](https://amazonmgmstudiosguilds.com/app/uploads/2025/08/After_The_Hunt_Screenplay_FIN.pdf), and [Superman](https://www.superman.com/script/supermanscript.pdf).
- A24 awards PDFs: `https://a24awards.com/assets/<name>-screenplay.pdf`, with `Babygirl`, `Heretic`, `Queer` and `Sing-Sing`.

On 2026-11-29, starting each page on Final Draft's first script line (reseeding), 582/605 page ends matched after ambiguity exclusions. Paginating from page 1 without reseeding, only 270/722 page starts matched. [The diagnostic](../tools/parity/compare.ts) compares element and offset, not whole lines. Use reseeding to isolate local layout differences, not to claim [page parity](brief.md#page-parity).

### Reading screenplay PDFs

Extraction cannot distinguish split Action from two paragraphs, authored from layout breaks, or empty elements from spacing. Shots at page starts, images and custom templates muddy reconstruction. Final Draft prints a scene's `CONTINUED:` and `(CONTINUED)` in the margins, two rows outside the page's lines. The diagnostic retains ambiguous `(CONT’D)` suffixes on new cues but drops cues repeated at page breaks. Read extraction warnings before changing layout to fit a PDF.

### Final Draft verification

Two independent gaps remain. **Final Draft → Tir** needs an FDX and matching PDF from the same revision, app version and default US Letter feature template at Normal spacing. Only the FDX distinguishes authored breaks from layout. Compare every page start and the page count from page 1 without reseeding. **Tir → Final Draft** needs opening and editing Tir's export there, including title fields, types, emphasis, dual dialogue, breaks and settings. Neither Tir's own round trip nor another reader verifies this.

No qualifying public pair found (2026-12-12). The three FDX sample repositories had no matching PDF. Closest candidates:

- [Jumpcut's public corpus](https://github.com/SimonGZ/jumpcut/tree/f33f0549812220188bdbd2dcdde2643244e7f8c7/tests/fixtures/corpus/public): Big Fish, its numbered variant, Little Women and Mostly Genius have Final Draft 11 PDFs, but the FDX and embedded PDF fonts are Courier Prime, not Courier Final Draft.
- [The War Is Over](https://github.com/regosen/Phil-Ochs-screenplay/tree/1379263af2a6f1682679f54e9a7630dfcf2f2214): the tip changed the FDX without the PDF. Checked both PDF revisions. Final Draft 13, Letter, Normal, but both print outline material. The 47-page revision has 46 Outline 1 and 53 Summary paragraphs with Arial `HiddenText` defaults. Not a clean default screenplay comparison.
- [ScreenQt](https://github.com/jwitz544/screenqt/tree/00ac6a9ff840bfb489af3cfb247fd778a54d2586/qa/FinalDraftCompare) and [Sketches](https://github.com/ms-liz-zhang/Sketches/tree/31332ea98d9ccef5a8a6b4c0452c97ac67283e28): Microsoft Print to PDF doesn't establish the exporting app or settings. ScreenQt's FDX also declares a DOCTYPE, refused by design. Other candidates identified Word, Fade In, ReportLab, Method Storyteller, betterfountain/PDFKit or jsPDF, or lacked creator evidence.

## FDX interoperability

Comparison on 2026-12-12: Tir `4d9208a`, Story Architect (Starc) 0.8.4 and [screenplay-tools 0.0.11](https://github.com/wildwinter/screenplay-tools/blob/82cc8f39c15bb95f005cd4be0fe2fd4172b13206/python/src/screenplay_tools/fdx/parser.py). Source and input hashes, including the calibration PDFs and rejected pairs, are in `docs/findings.md` at `ba3769c`. These results explain reader differences, not Final Draft behaviour.

**Starc's Open overwrote a disposable FDX with 301 bytes of Fountain after a format prompt.** Import documents → Screenplay → Import script text left all six input copies unchanged. Comparisons used the saved `.starc` SQLite `documents.content` XML before re-export, normalising escaped text, U+2028 line breaks, implied parentheses and adjacent spans of the same style.

### Published FDX samples

Counts are Tir / Starc body elements. Starc imported no titles; only v6 lacked one in the input.

| Input | Count | Differences |
| --- | ---: | --- |
| [ScriptSchedule v1](https://github.com/unclebob/ScriptSchedule/blob/f9bbe667cb4885bea8aea00e3ac4dabeccd75ee7/script.fdx) | 666 / 666 | Starc converted 11 General to Action, inserted spaces in 11 empty runs and lost seven breaks (20 paragraphs affected). |
| [Maginvox v5](https://github.com/cullvox/bluemetal/blob/6c368c41e80e5313a4cbe56229cf17fad921d870/Docs/Maginvox.fdx) | 52 / 52 | Same body, including three paragraphs without `Text`. Both mapped New Act to Action; Tir reported the unsupported type. |
| [azkript v6](https://github.com/darrenprx/azkript/blob/2e4072babb8fc3512b4283df8396c4f7f7fd50c7/examples/sample.fdx) | 13 / 10 | Even with `Type="DualDialogue"` on the wrapper, Starc replaced four nested paragraphs with one empty Action. Both kept a separate italic run. |

### Tir → other readers

Both readers matched all 1,970 elements of [the plain feature](../src/core/fixtures/scripts.ts) (`featureScript(150)`, empty title). Both reduced `everyFormat` (Salt Line) from 15 to 11: the nested dual pair's five paragraphs became one empty Action.

- Starc kept hard lines and surviving emphasis, including overlapping bold, italic and underline in a separate nine-element probe. It lost the title, centring and forced break, read General as Action and turned an empty `Text` into a space. It stored a probe's strikeout but re-exported neither that nor a custom 20 pt size.
- Screenplay-tools read only the **first** `Text` of each direct paragraph. Salt Line's styled Action became `The`, the probe's `ABCDEFGHIJKL` became `ABCD` and 112 ScriptSchedule paragraphs were truncated despite an unchanged count. Three Maginvox Shots became headings. No title entries, breaks, centring or emphasis survived. These losses do not justify flattening [Tir's styled runs, nested dialogue or breaks](../src/core/fdx/write.ts).

### Story Architect → Tir

**Correct text on page breaks** changed editable FDX, not just print layout. With default `world_cp` (A4, Courier Prime) and **Continue dialogue** off:

- Correction off: exact 1,970-element feature, only page size and margin warnings.
- Correction on: 2,086 paragraphs, including 59 empty ones, 14 `(MORE)` and 14 repeated `(CONT'D)` cues typed Character, plus 15 extra Action and 14 extra Dialogue fragments. No XML distinction from authored text. [Tir's reader](../src/core/fdx/read.ts) kept them verbatim.
- The [Starc exporter](https://github.com/story-apps/starc/blob/1caa60f03b2f907ceaf3a9772b9f1596151eae10/src/corelib/business_layer/export/screenplay/screenplay_fdx_exporter.cpp) scaled inches by 76 and split the result 2:1. Top/header were 47.874/23.937 on A4 and 50.6667/25.3333 on Letter, not point values of 72/36 on Letter. Six nonempty General title rows with indents 0/7.44323 survived as title, credit, author, source and two contact lines.
- Fountain `MAX` / `ZOE ^` printed simultaneously in Starc but exported to FDX as serial speeches between empty General paragraphs, without wrapper or dual flag. Tir kept all eight paragraphs; dual intent was unrecoverable. Fountain `===` left Before and After on one printed page.

### Story Architect pagination

Fitting Starc's US Letter template to Tir's physical edges (Courier Prime 12, single spacing, correction on) did **not** match the grid. PDF baselines were 12.177 pt apart, 53 body rows. Fixed spacing of 4.233333 mm measured 14.640 pt; a 3.4699 mm trial crashed before export. A 61-character Action (59 letters, space, letter) wrapped on both stock and fitted templates; Dialogue fit 35. The fitted cue broke before character 38. Stock hung the parenthesis at x=208.42 pt with text at 216.38; narrowing the right edge reduced the first line from 29 interior characters to 25.

Starc split Action and speech after `. ! ? : ; …` but not a comma in the controls. The shortest split fragment was two lines; a one-line speech before a separate parenthetical was possible. `(MORE)` used row 53 **inside** the body and the cue repeated on the next page's first row. The plain feature ran 124 pages to Tir's 121: already on page 1 Starc moved a speech Tir split using rows 52–54 and `(MORE)` below.

The comparison used [reconstructed](../tools/parity/rebuild.ts) page starts from page 1, excluding repeated cues. **Fountain confounds four inputs:** Starc lost dual dialogue via FDX, so After the Hunt, Babygirl, Heretic and Queer went via Fountain. Their 5/13/2/1 dual cues produced 11/35/5/1 column starts; types and lines could change before pagination.

| Input | Pages: Final Draft / Tir / Starc | Same-number starts matching Final Draft: Tir / Starc | First Tir–Starc difference |
| --- | --- | --- | --- |
| A Real Pain | 100 / 100 / 103 | 69 / 1 | p2: cue and four lines needed row 54. |
| After the Hunt | 98 / 98 / 100 | 1 / 1 | p4: six lines instead of five moved a cue. Both missed the PDF's p2 start. |
| Babygirl | 90 / 90 / 92 | 74 / 2 | p2: Action wrapping and General → Action spacing left too little room for a split. |
| Heretic | 124 / 119 / 125 | 25 / 4 | p2: Fountain turned a hard line into two Actions. |
| Queer | 102 / 101 / 104 | 22 / 1 | p2: two available Action rows instead of three meant an earlier sentence cut. |
| Sing-Sing | 76 / 76 / 77 | 67 / 1 | p2: one row left; Starc moved the whole Action. |
| Superman | 132 / 132 / 135 | 12 / 1 | p2: a 61-character Action wrapped and the last Action split. |

Final Draft agreed with Tir at six of those first differences, neither at the other. Later pages inherit earlier shifts; these are not independent break tests.

## Courier Prime

Bundled OFL Courier Prime advances 1228/2048 em, about 7.195 pt at 12 pt; the engine's grid is 7.2 pt. Courier Final Draft is proprietary and not bundled. With ligatures enabled the italic faces can collapse `fi`/`fl` into one cell. The [PDF writer](../src/core/pdf.ts) disables `liga` and compensates for the advance with character spacing. Check both pairs in the editor too; [script CSS](../src/ui/script.css) does not explicitly disable ligatures.

Advances match across the two bundled Courier Prime families, but coverage varies by face: Cyrillic Bold Italic lacks Ө/ө. Test the actual style and draw positions. A standalone combining comma below has zero advance; a pasted accent that composes into a supported glyph is not the same case. WebKit can fall back through the CSS font list; fallback on screen is not proof of printable coverage.

The Cyrillic companion is Ivan Gladkikh's 2016 OFL release, bundled as unmodified TrueType files. The original workshop site's `courierprime.zip` is in the Wayback Machine's 2024-09-01 snapshot (SHA-256 `353116b9f47e81c0eca7854bfbf02ef2fe4f73d1d5b93d4e788511c85ff552cd`); Story Architect's copies differ by a glyph in each face. Keep [the bundled notices](../src/ui/fonts/) with the fonts.

### Mixed-direction text

In a WebKitGTK and PDF probe with the [original fixture](../src/core/fixtures/mixed-direction.fountain) (2026-11-28), pinning a mono font supported the cells of unpointed Hebrew, but still needed paragraph bidi resolution and per-line visual reordering. PDF readers reordered wrapped numbers and Hebrew differently from stored text; `/ActualText` alone did not fix extraction. Arabic `سلام` shaped to three glyphs and 21.67 pt rather than four cells and 28.8 pt; vowel marks used positioned zero-advance glyphs. The PDF library's subset path reads glyph IDs but does not apply the shaper's offsets. Adding a fallback font cannot fix ordering, shaping, extraction or caret mapping. Keep logical offsets, resolve visual runs per line, and measure shaped clusters before choosing breaks if expanding support.

## Fountain

The [Fountain 1.1 syntax](https://fountain.io/syntax/) cannot directly express Shot and General types, forced dialogue/parentheticals, arbitrary speech breaks and centring, or an empty line inside a title field. Tir uses notes such as `[[tir:shot]]` for some distinctions; other apps may ignore them. Crossing or touching inline styles inside a word can fail to round-trip. Escaping must avoid accidentally opening `/*` or `[[`. An exactly two-space line can encode an empty line inside an element. See [how Tir checks for loss](architecture.md#fountain).

### Character cues and other readers

The 2026-12-07 comparison used 43 original inputs across Tir, fountain-js 1.2.4, screenplain 0.12.0 and jouvence 0.4.2. It did not cover Highland, Beat, Fade In or Final Draft's Fountain reader.

- Fountain-js and screenplain read `MAYA`, `MAYA (V.O.)`, `@WEIß` and `**MA**YA` over Dialogue as cues. A lone `@MAYA` reads as Action in both; jouvence rejects it. Tir reads the lone forced cue as a cue, as the [reference parser's source](https://github.com/nyousefi/Fountain/blob/c09b65e9d4bf6cb1c672501f793b9b3f2becd452/Fountain/FastFountainParser.m) suggests it would; that parser was not run.
- Plain `CUT TO:` over Dialogue disagreed across readers; a bare standalone `CUT TO:` read as Transition in Tir, fountain-js and screenplain. Unmarked multiline Action starting with `מאיה` and a top-of-file cue `TITLE: RAY` were also misread by fountain-js. In those three cases `@CUT TO:`, `!מאיה` and `@TITLE: RAY` kept type and text in Tir, fountain-js and screenplain.
- Tir's [cue rules](brief.md#projects) produce `@מאיה` over Dialogue; that output was not retested in the other readers. Jouvence also misreads plain `R2D2`, `TOMÁS`, `O’BRIEN` and dual cues. The reference parser's unforced cue rule would reject lowercase extensions other than `(cont'd)`.
- Markers are not a universal fix: fountain-js can retain `!` before leading spaces, and screenplain can still interpret `@TITLE: RAY` as metadata if the Dialogue also looks like a title field. Tir's loss check cannot detect disagreement with another reader.

### Clipboard fragments and other apps

Isolated WebKitGTK 2.54.2 on Xvfb, 2026-12-08: X11 clients received `text/plain` and `UTF8_STRING`; Tir's private type was inside `org.webkitgtk.WebKit.custom-pasteboard-data`. `xclip` simulated an app returning only text.

Copy from a Transition typed `cut to:` and paste within Tir kept the typed fragment inline. After text-only transfer or middle click, `CUT TO:` inserted a Transition; explicit plain `!CUT TO:` pasted inline text. That is a parser result, not an identifiable clipboard origin. Other syntax lookalikes can also change type or shed a marker (`.38 revolver`, `!Stop`); adding a forcing marker to copied fragments would expose it in other apps.

## PDF libraries

PDF placement and text extraction are independent checks; the [PDF tests](../src/core/pdf.test.ts) use `unpdf` (pdf.js) for text and coordinates. `@cantoo/pdf-lib`'s `drawText` expands or strips control characters and can silently emit a missing glyph; `@cantoo/fontkit`'s accent handling at style boundaries can be wrong. Setting `font` on every `drawText` call duplicates page resources; switch only on face changes.

No high-level outline or page-label API was found in the PDF library, so Tir writes those dictionaries directly, following PDF 1.7 §§12.3.3 and 12.4.2. Keep subset names (six capitals and `+`, different for each subset in a file, §9.6.4) and Unicode maps valid for PDF readers.

## Spell check

The bundled dictionary is SCOWL US English Hunspell release `2026.02.25`, size 60, accents stripped. Keep its [notice](../src/ui/dictionary/README_en_US.txt) with the data. The small checker supports this dictionary's directives, not arbitrary Hunspell dictionaries. A same-file comparison with Hunspell 1.7.5 accepted all 109,922 enumerated words; 54 of 4.42 million candidate forms differed in case handling.

SCOWL's compound rules build only ordinals such as `21st`, so the checker leaves words holding a digit unchecked and skips `COMPOUNDMIN` and `COMPOUNDRULE`; it finds words itself, so it skips `WORDCHARS`. Generating two rounds of single edits grows quadratically, to about a tenth of a second at ten letters. Tir tries the second round only up to that length and with fewer than three suggestions so far. This limit does not apply to comparing known names and words. Repeated candidates cost a lookup each, less than remembering every string tried.

## Editor

Native WebKitGTK 2.54 observations. Chromium alone misses these cases; see [desktop checks](development.md#desktop-ui-checks).

### Placement and text

- CSS `zoom` drifted 22.6 px by page 121 at 110% and sent clicks to the wrong lines; a top-left transform avoided that drift.
- Bare Xvfb at 100 DPI gave `devicePixelRatio` 1.0398, drifting 47.29 CSS px vertically by page 120; a one-line draft passed. 96 DPI removed vertical drift, but text still advanced 10 CSS px instead of 9.6 until [unhinted XSettings](development.md#xvfb-placement-trial) restored a 9.594 px advance.
- Character boxes round to whole pixels: a cue centred at 262.8 px reads 262. At 150% snapping can shift boxes about 1.2 px; a misplaced tab or fallback glyph can miss by most of a cell. `coordsAtPos` measures the font centred on the line, not the line box.
- A tab off the paragraph's grid needed a separate span at `tab-size: 0` to consume one cell. CSS capitals expand `ß` to `SS`, shifting later text. `innerText` applies CSS capitals, omits generated breaks and includes a final line feed for ProseMirror's trailing break.
- A trailing line feed alone opens no row; a zero-width space after it does. At a page split [projection](../src/ui/projection.ts) shows only the last typed line break in discarded whitespace. Noneditable break widgets trapped Left. Emphasis and Find can split a grapheme across decorations.
- Media queries in WebKitGTK measured the window without its 12 px vertical scrollbar: `(max-width: 670px)` began to match at a 682 px `innerWidth`. Straddle a breakpoint 12 px up when measuring it.
- CSS anchor positioning worked on fixed elements: `top: calc(anchor(--find-bar bottom, <fallback>) + 8px)` kept the Load banner 8 px below the Find bar as the bar moved, and took the fallback while the bar was hidden.
- The dev server serves nested CSS rules as written; `vite build` lowers them to flat selectors, splitting a parent list around `:has()`. For [desk.css](../src/ui/desk.css)'s `&#topbar ~ #sync-banner`, the built selectors matched in the same states as the nested rule. Read the built rule from `mise exec -- pnpm exec vite build --outDir <temporary folder>` when nesting under a selector list.
- Docking Scenes from a media query oscillated at 1134 × 1310 px with one page at 110%: docking added a horizontal scrollbar, which brought the vertical one back, changing the available width from 1134 to 1122 px and undocking Scenes. Use `innerWidth` and reserve the 12 px even without a scrollbar.

### Selection and input

- Focus can restore the old selection and scroll despite `preventScroll`. A correct ProseMirror selection doesn't prove `document.activeElement` or `getSelection()` followed it. At a line break the native endpoint disambiguates the caret's row; native Up/Down can skip a line across a page gap.
- ProseMirror View 1.44's double-click `getWordAt` can return a collapsed depth-0 `TextSelection` when the click misses text. Between elements WebKitGTK 2.54.2 targeted the **next** element's start in `beforeinput`; below the last it targeted that element's end. With [caret normalisation](../src/ui/selection-reach.ts), only the root transaction carried the gap. The DOM and subsequent keys saw [the preceding element's end](../src/ui/editor.test.ts) in both cases.
- Shift+click, Shift+arrows and Shift+double-click moved a gap endpoint into text via `TextSelection.between`. Only code produced a range ending at a gap. Typing over one from text end to the following gap starts a new element of the same type despite covering no text. A depth-0 `AllSelection` from whole-script Select All is reachable and distinct.
- **Focus on a button does not isolate the script** (2026-12-13). With a script caret and focus on a bar button via F6, Tab or `focus()`, uncancelled arrows, Home and End, alone or with Ctrl or Shift, moved the DOM caret, focused and scrolled the script and closed the Scenes overlay. ProseMirror restored its selection, so the state's caret stayed put. Ctrl+A also focused the script. Typing, Backspace and Delete edited it **without moving focus**. Page keys and Alt+Down only scrolled the window, or the scene list from a scene row.
- Nothing reached the script before the first click in it, with a selection in a field such as Find's, with no DOM selection, or with the pages inert under the title page. Cancelling `keydown` stopped every arrow, Page, Home and End key; [the bar handler](architecture.md#keys-and-redraws) cancels those and sends typing and editing keys to the script.
- **Modal dialogs** (2026-12-13). Navigation keys scrolled the window behind a button, the Export checkbox and even the shortcut sheet after Tab put focus on the body. In Rename draft, Page Up/Down and Ctrl+Up/Down scrolled the window without moving the field's caret, but plain Up/Down took it to the start/end and Shift+Up/Down extended the selection. [Dialog](../src/ui/dialog.ts) listens on the window while open so it still gets the keys after Tab.
- **What reached the script from a button** (2026-12-13, bar button, menu row or backup panel button, script caret or range). `keydown` and `keypress` went to the button, so no screenplay binding ran, but the native action went to the script's selection: typed characters, Backspace and Delete edited it without moving focus; Ctrl+Backspace and Shift+Backspace deleted and focused it; Ctrl+V, Shift+Insert, Ctrl+X and Shift+Delete fired `paste` and `cut` on it; Ctrl+B and Ctrl+I sent `formatBold` and `formatItalic` `beforeinput`, which changed nothing but focused it over a range. Undo, Redo, Ctrl+U, Ctrl+E, Ctrl+Enter, Ctrl+Alt+D and the element keys did nothing. After `focus()` on the script inside the button's `keydown`, WebKitGTK sent `keypress` and the native action to the script, once.
- A dead key or Compose on a button is not composed: `keydown` reports `key` “Dead” or “Compose”, `keyCode` 0, with no composition events, and the keys after it arrive bare, even once focus has moved to the script. In the script the same keys report “Unidentified”, 229 and compose. `xdotool key dead_acute e` and `xdotool key Multi_key quotedbl u` show both on the kit's display. Nothing in `keydown`, `keyup`, `keypress` or `beforeinput` marks where the lost sequence ends: its keys look like the ordinary letter after it. [Desk](../src/ui/desk.ts) drops one typed key after a lost dead key. After Compose it drops two, then goes on while [the keys so far leave GTK composing](../src/ui/compose-sequences.ts), so `Multi_key minus minus minus` from Scenes leaves nothing where it left a hyphen.
- That list was measured in the script on the kit's display (2026-12-13, GTK 3.24.52), not copied. The candidates were the 186 two- and three-key starts of longer sequences in libX11 1.8.14's `en_US.UTF-8/Compose` typed with ASCII, `´`, `¯` and `¸`. After `Multi_key` and the keys of 165, GTK was still composing with the raw keys as its preedit, the last `compositionupdate`'s `data`. It had ended 14 with nothing typed or only the last key (`- .`, `L L`, `( 5 0`). For 7 it showed a character that a further key replaces or follows: `( c` is ©, `( c )` typed ⓒ and `( c x` typed ©x; Desk stops at two there, so from Scenes the `)` is typed. Measure again after a GTK update, since a start listed wrongly swallows the next letter: in a [one-off driver](development.md#extending-a-trial) with focus in the script, `driver.key("Multi_key", …)` each start, read whether `compositionend` has come and the preedit, then press Escape. A dead key after the lost one composes with the keys that follow: from Scenes `dead_acute dead_circumflex a` left â and `Multi_key dead_acute e` left é.
- **Keys that correct or cancel a sequence** (2026-12-13 and 14, kit display, caret after `abq` at the end of the script, moved for Delete, Right, End, Down and Page Down so that each had something to act on). In the script GTK took each of these itself, as `keydown` “Unidentified”, 229. Backspace, with Shift or without, removed the last key of a Compose sequence, which went on: `Multi_key minus minus BackSpace minus minus` typed —, and after `Multi_key minus BackSpace` an `x` became the first key. Straight after `Multi_key` or `dead_acute`, or once it had removed the only key, Backspace ended the composition and deleted nothing; the Backspace after that deleted the `q`. After `Multi_key minus minus`, each of Escape, Return, Tab, Delete, Home and End, with Shift or without, the four arrows, Shift+Left, Shift+Up, Page Up, Page Down, F6, Shift+F6, F7 and Insert ended it without acting: text, caret, focus and scroll stayed, and the next `x` was typed where the caret had been. Straight after `Multi_key`, Escape, Return, Tab, Left, Home, Delete, Shift+Delete and F6 did the same, and Shift+Delete sent no `cut`. After `dead_acute` those eight ended it without acting but left the bare `´`. A key held with Ctrl or Alt (Ctrl+A, B, Z, F, Left, Home, Backspace and Escape, Alt+X) did nothing at all and the sequence went on: `Multi_key minus minus ctrl+z minus` typed — and undid nothing, and Ctrl+Escape sent no `keydown` and left Find open. A second `Multi_key` ended it without starting another, so `Multi_key Multi_key minus minus minus` typed `---`. For a sequence lost on a button, [Desk](../src/ui/desk.ts) drops Backspace and takes back the last key it dropped, or ends the sequence when there is none, and drops Escape, Enter, Tab, Delete, the arrows, Home, End and the Page keys once to end it; after a dead key it leaves no accent. It cancels through [escape.ts](../src/ui/escape.ts) as the last thing opened, because Find's taker, registered on the window before the sequence began, would otherwise close Find on the same Escape: with Find open, `Multi_key minus minus Escape` left it open from the script and from Scenes, and the next Escape closed it. Every other key acts at once and ends the dropping: F6 and the other function keys and Insert, which GTK swallows, and a key held with Ctrl or Alt, which GTK ignores, Escape included: with Find open, `Multi_key minus ctrl+Escape` from Scenes closed it. The writer chose this for F6 and the held keys (2026-12-14), since from a button no preedit shows that a sequence is open, and a swallowed F6 or Ctrl+S would only look lost. A second `Multi_key` arrives as “Unidentified” and composes in the script, typing —.
- WebKit dispatches `copy` and `cut` even for a collapsed selection: twice for Ctrl+C, Ctrl+X and Shift+Delete, once for Ctrl+Insert.
- **Keys that type a control character** (2026-12-13, kit display). Shift+Delete at a caret sent `cut`, `keypress` with `key` “Delete” and character code 127, `cut` again, then `beforeinput` `insertText` with U+007F. Over a range it sent one `cut` and no `keypress`. `keypress` also carried 127 for Alt+Delete and Alt+Shift+Delete, 8 for Alt+Backspace, 11 for Clear and 10 for Linefeed, with no `beforeinput`; but over a selection across elements ProseMirror View 1.44 types the `keypress` character itself, so Clear replaced the selection with U+000B and Alt+Shift+Delete with U+007F. Shift+Backspace deleted as Backspace does, Shift+Insert pasted, and Insert and Escape sent only `keydown`. Both routes end in `handleTextInput`, where [clipboard](../src/ui/clipboard.ts) refuses text holding a control character. One typed earlier stayed in the draft, its Fountain copy and FDX, and PDF export refused it, naming the page and word, until the readers began to [drop them](brief.md#storage). An input or textarea received the same from Shift+Delete at a caret: `cut`, `keypress` with 127, `cut`, then a cancelable `beforeinput` `insertText` with U+007F, which it kept after `ab` (Find's field, the title page's Title) until [Desk](../src/ui/desk.ts) cancelled it; over a selection one `cut` and `deleteByCut`. Clear, Alt+Shift+Delete, Alt+Delete, Alt+Backspace and Linefeed sent a field only `keypress`, and Ctrl with H, J, M, K, D, T, L, `[`, `\` or Space typed nothing. A paste delivered one to an input or a textarea as a cancelable `beforeinput` `insertFromPaste` with the text in `data`, by Ctrl+V, Shift+Insert, Ctrl+Shift+V and a middle click alike, and the field kept it until Desk began to cancel that too and put in the rest; [find.ts](../src/ui/find.ts) also drops it on the way into the script. WebKitGTK's own paste into a one-line input drops the line breaks at the end of the text and makes each other one a space, CR LF counting as one, where `setRangeText` would only remove them; into a textarea each becomes a line feed, and `data` already holds CR LF as one. Go to page's field takes letters as well as digits. A drop was not tried.
- [Find](../src/ui/find.ts) draws the current match with `.find-current` and other matches with `::highlight(tir-find-hit)` or the `.find-hit` fallback. For the Custom Highlight use text colour, background colour and text decoration, not the fallback's box shadow or radius. Check painted pixels as well as computed styles, especially where selection or spelling overlaps a match.
- WebKit draws an opaque `::selection` background as the translucent colour that would give it over white: on dark paper `#535b76` came out `#19213d`, and on light paper `#bbc3dc` came out `#b9c0d8`. A background with any transparency is drawn as given, so [script.css](../src/ui/script.css) mixes the selection colour at 99.8%. Over a Custom Highlight the selection hid its background but not its underline (2026-12-12).
- A Custom Highlight's underline replaced the text's own underline and took its offset and `text-decoration-skip-ink` from the text, not the highlight: a find match on a misspelling lost the squiggle until `.misspelled::highlight(…)` drew it again, and the match underline broke around descenders until the script turned skip-ink off (2026-12-12).
- ProseMirror View 1.44 skips `handleKeyDown` during composition. A dead key can report key code 229 **before** native composition replaces a cross-element selection. Shift+Tab gave `key` “Unidentified”, `code` “Tab”, `keyCode` 9; Shift+Enter kept `key` “Enter”.
- Middle paste fired `paste` with regular clipboard text, then cancelable `beforeinput` with PRIMARY. See [text-only transfers](#clipboard-fragments-and-other-apps). Of the two targets tried (2026-12-13, kit display), the `beforeinput` came for a selection offered as `text/plain;charset=utf-8`. With one offered as `UTF8_STRING` alone, `xclip`'s default, the script got `mousedown`, `mouseup`, `auxclick` and `paste` and nothing was pasted; Find's field took the same selection. [Clipboard](../src/ui/clipboard.ts) pastes from the `beforeinput`, the only event that carries PRIMARY.
- During a drag, selection can change and WebKitGTK can report Ctrl on a copy-only drop even for a move. Mouseup can reset the drop caret if ProseMirror's pointer gesture hasn't ended; redraw can detach the drag source before drag end.
- With the primary button held over text, wheel events could arrive without document scrolling. A gesture-scoped listener avoided the stall. The [cross-page selection check](development.md#desktop-ui-checks) passed on Hyprland with `?fixture=spike` (2026-12-12). `===` in a plain-text copy is expected: [that fixture](../src/ui/development.ts) forces a break before every scene after the first. Automatic page boundaries add none.

### Mutation checks

Why apparently redundant guards survived individual mutations:

- In [projection](../src/ui/projection.ts), node identity alone found changed elements in the tested cases without widening to touched steps. Rewrapping often changes several of `start`, `xIn`, `gapAbovePx` and `endBefore` together. Dropping **all four** comparisons lost [parenthetical redraws outside the edit](../src/ui/projection.test.ts).
- Removing the sole empty Parenthetical still produced a default Action. A saved break between the cues prevents pairing, but one below the second cue leaves the cues paired and the rest of that speech on the next page, unpaired. [Pairing tests](../src/ui/dual-dialogue.test.ts) compare the whole speeches, not just their cues. A third marked speech after a pair can arrive through paste, deletion or import; it stays unpaired even though the mark can be cleared.
- A caret touching no element, which makes “all centred” vacuously true, required constructing a gap in code.

### Redraw and performance

- A flex column of non-shrinking paragraphs inside the editable root sped up page removal. A native outline on the script or broad touch/wheel handlers caused whole-draft work. `document.body.offsetHeight` can skip a fixed-position subtree; the editor's own `getBoundingClientRect()` forced its layout.
- Direct typing and deletion avoided a second layout and editing-state calculation. Restyling unchanged paragraphs before redraw allowed one layout per edit. ProseMirror can reuse an equal paragraph at a new position and call `revealCaret` **inside** `updateState`, before the caller resumes.
- Mapping decorations through many steps was costly; creating a set cost work per element per decoration. Decoration changes alone can replace text nodes, leaving Find's static ranges detached. WebKit painted CSS Custom Highlights via the originating elements' rule, not just the root's.
- Updating the scene list in the edit frame added about 10 ms to a page-adding keystroke on 120 scenes; every later page number can change. Grid cost twice as much as flex for the same rows. An `inert` sidebar added 12–16 ms to toggling focus mode compared with fading the bars and disabling pointer events.

### Focus and accessibility

- Pressing a disabled button's content fired `pointerdown` and `pointerup` but no `mousedown`, `mouseup` or `click`, yet took focus from the editor. Cancelling `pointerdown` retained focus without losing enabled clicks.
- `showModal()` focused the first focusable control or the `autofocus` control. Closing restored prior focus before `close` fired. Tab from the last control left the modal dialog for the page body, and a second Tab focused the dialog itself; the shortcut sheet, whose only control is Close, shows this.
- `aria-controls` and `aria-activedescendant` exposed an external popup's selected option once it existed. A live region alone did not announce inline spelling in Orca 51.1. The [ATK notification](../src-tauri/src/accessibility.rs) uses `gint` politeness (1 for polite); gtk-rs 0.18 had no `AtkLive` binding.

### Typing baseline

Isolated Hyprland/WebKitGTK 2.54.2, 120-page `spike`, 100% zoom, 2026-12-12: median ordinary typing took 16 ms to layout and 27 ms through frame and timer; page removal took 18 and 30 ms; a zoom step 73 and 85 ms. Reference points for [same-machine comparisons](development.md#measuring-the-editor), not budgets. In one JavaScriptCore sample, Fountain lookbehind cost 8 ms versus under 1 ms without it.

## Library on disk

Temporary files request mode `0600`; VFAT applies its mount permissions instead.

With `flock`, two independent opens of one directory inode contend for the same lock, even via another path or in the same process. Closing the last descriptor releases the lock even after a crash; [explicit unlock](../src-tauri/src/instance.rs) avoids waiting on a copy inherited during a concurrent fork.

On disposable VFAT (Linux 7.3.6), case-only `rename` returned success without changing stored spelling. A two-hop rename changed it. Git kept the old index spelling with `core.ignorecase=true`; setting it false alone staged both paths. The [stale index entry](../src-tauri/src/git/commit.rs) needs a case-folding volume to reproduce. `RENAME_NOREPLACE` could publish on VFAT, where hard links could not. Btrfs supported `RENAME_EXCHANGE`. These were interruption/failure probes, not power-loss tests.

`renameat2` can return `EINVAL` for a flag the filesystem lacks; Tir also treats `ENOSYS` (no such call) and `EOPNOTSUPP` as unsupported. For **library moves** without `RENAME_NOREPLACE`, a folder moves over an empty one Tir has just made, and a file moves once its new name is checked free, which is not atomic. [Export](architecture.md#writing-files) must never use that fallback.

Git checkout times are not edit times; see [draft listing](architecture.md#library-on-disk). Git can still write tracking refs and reflogs by path until a push finishes, even if the library directory moves.

Git 2.56 observations:

- `merge-base --is-ancestor` exits 1 for a non-ancestor, 128 for an unknown commit or an unborn `HEAD`.
- `rev-parse -q --verify NAME^{commit}` exits 1 for an unknown commit, an unborn `HEAD` or a ref naming a missing object. Without `^{commit}`, that last ref verifies, which is how Tir tells it from an absent ref. A loose ref file Git cannot parse still reads as absent.
- `log -g` prints nothing and exits 0 for a missing, empty, unreadable or malformed reflog.
- `log --diff-merges=separate -- PATH` follows both parents of a merge that matches one of them, with or without `--full-history`; without `--diff-merges`, a merge shows no change of its own.

## GitHub

GitHub's anonymous REST endpoint returned `200` and `private: false` for the public repo `/repos/git/git` (2026-11-29). A private or missing repo can return `404`; rate limits and unexpected responses do not establish privacy. Anonymous Git transport is not equivalent: public HTTPS can demand credentials during unusual traffic. See [backup checks](architecture.md#backup) and [verification limits](brief.md#known-limits-and-verification-gaps).

libsoup's session timeout counts each I/O step on its own and does not cover resolving the name, so `github.rs` cancels the anonymous API request with a timer of its own over the whole request.

### Live backup trial

2026-12-12, isolated debug build `b539beb`, Git 2.56.1, OpenSSH 10.6p2 and gh 2.106.1. A disposable private repository exercised real GitHub API and system Git paths. Both protocols rejected public `git/git` without writing.

- **SSH** with a repository deploy key: connected to an empty remote, pushed, loaded a remote change to the open draft through **Load**, and opened the existing backup in another instance with matching files and no staging folder left.
- **HTTPS** with a repository-scoped gh credential helper: connected with the branch tip already present. Without credentials it refused without a prompt.
- **Both** pushed edits, committed locally while offline, caught up automatically on the 30 s retry, brought in a remote change to an offscreen draft and pushed pending changes before exit. This did not cover credential managers other than the tested helper, SSH agents, passphrase prompts, rate limits or mid-transfer disconnects.

Isolation pitfalls: overriding `HOME` alone did not isolate OpenSSH, and the host's `nscd` socket could still resolve names after cutting the trial namespace's network.

## Desktop stack

- **Closing:** Tauri's JS close listener can outlive a page reload, and JS `destroy` requires a capability Tir does not grant. Use the [Rust-side handshake](../src-tauri/src/closing.rs). With the native backup-open confirmation showing, GTK ignored the window manager's close request for the main window (Xvfb with Openbox, 2026-12-07). A session exit or kill can still interrupt it.
- **Threads:** A synchronous Tauri command runs on the GTK main thread, as `announce` needs for widget access. Invoke blocking picker calls off that thread; plugin permissions govern JS commands, not native calls. An `async` command shares Tauri's runtime threads, so backup work that may wait minutes for GitHub goes to `spawn_blocking`.
- **Dialogs:** rfd 0.17.2's GTK backend passes a message dialog's body to GTK as a printf format and every dialog string as a C string. Tir [doubles `%` in the body and shows NUL as U+FFFD](../src-tauri/src/dialogs/message.rs). A `Gtk-CRITICAL` during path entry did not prevent the picker completing; check the result.
- **Hyprland:** `wtype`'s named keys did not arrive in a GTK file dialog; use [sendKey](../tools/hyprland.ts). `hyprctl dispatch` exited 0 with only a warning when its window was gone, so `dispatch` accepts only `ok`.
- **Remote inspector:** WebKitGTK's inspector reaches the page only through `Target.sendMessageToTarget`, and answers in `Target.dispatchMessageFromTarget` events. `Runtime.evaluate` returns a promise only as a reference, to pass to `Runtime.awaitPromise`. While one connection is open, the next is not told the page's target, so close each before opening another.
- **PDF transfer:** Tauri's JSON IPC carries bytes as a list of numbers and the header must be ASCII. `exportPdf` sends the PDF as the raw request body and its name percent-encoded in `tir-name`.
- **Images:** WebKitGTK reduces a large image without filtering it first. At a device pixel ratio of 1 a 1121 px cover drawn 72 px wide had jagged edges as a background, an `img`, with `image-rendering: high-quality` and on a canvas with high-quality smoothing (Xvfb, 2026-12-12). At 337 px thin lines suffered: the bridge cover's evenly weighted cables came out alternately dark and faint; drawn from a 674 px file they matched each other. Ship a file at about twice the drawn size.
- **Release:** WebKit's environment inspector is independent of Tauri's devtools flag. Keep the [wrapper](../flake.nix) unsetting `WEBKIT_INSPECTOR_SERVER` and `WEBKIT_INSPECTOR_HTTP_SERVER`. `crypto.getRandomValues`, used for project and draft identities, is available in the custom-protocol webview as well as on the development server.

## NixOS development shell

Rust's bundled LLD bypasses the Nix linker wrapper, which records GTK and WebKit store paths. Without `-Clinker-features=-lld`, the app built but failed to find `libgdk-3.so.0` at launch. Tauri's prebuilt Node CLI binding also needs `liblzma.so.5`; the shell supplies it even under Nix Node. The GTK schema path is needed for Wayland scaling and dialogs. Keep these in mind when changing Rust, Node or nixpkgs.
