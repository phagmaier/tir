# Tir: technical findings

Evidence that is expensive to reconstruct from code. Dated measurements apply to the builds and inputs tested, not necessarily the current build. See [product limits and open verification](brief.md#known-limits-and-verification-gaps).

## Final Draft's default screenplay format

Tir's [element dimensions and grid](../src/core/format.ts) and [FDX settings](../src/core/fdx/format.ts) are inferred from [three published FDX files](#published-fdx-samples) (versions 1, 5 and 6; inspected 2026-11-26) and [PDF measurements](#calibration). FDX records document settings, **not** proof of defaults or even of the authoring app.

The reference is US Letter, 12 pt Courier, ten characters and six rows per inch, with sentence breaks and dialogue continuations **across pages**, not scene continuations. Not all samples end page numbers with a period.

### FDX import structure

The root's `Content` contains typed `Paragraph` elements with `Text` runs. Dual dialogue uses a `DualDialogue` inside a paragraph. `ScriptNote` can be anchored among runs or unanchored; `RevisionID="0"` is unrevised. In [example files](https://github.com/NoJuanNobody/scriptcraft/blob/fce1d3c57a1964742d989d6488df638fc97f089d/docs/fdx-format.md), run `Style` appears to replace, not supplement, `FontSpec` style.

The published `TitlePage/Content` is positioned text, not named fields. Inferring fields is ambiguous; [Tir's own export](../src/core/fdx/write.ts) adds `TirTitleField`. The v1 and v5 samples use left/right indents of 1.00/7.50 in (1.25/−1.25 on right-aligned rows), not Tir's 1.50/7.50. Both match Tir's `SpaceBefore`, `Spacing` and `Leading`. Expect [**title page indents**, not **title page spacing**](../src/core/fdx/read.test.ts), on nonblank rows even without deliberate customisation.

## Line widths

Final Draft breaks as if cells were about 7.08 pt wide, but prints at 7.2 pt. Action commonly fits 61 and dialogue 35. Breaks can follow a word hyphen, not an em dash; a hyphen can hang one cell past the width. The inferred rules matched wraps in 6,874 of 6,888 single-page elements. Some 36-character dialogue lines rich in narrow letters still differ; cue widths have few borderline examples. Evidence: seven [calibration PDFs](#calibration), 2026-11-26.

## Pagination

The corpus shows 54 body rows. `(MORE)` can use the row below and a repeated cue the row above the next page's first line. With smart quotes on, Final Draft prints `(CONT’D)` with a curly apostrophe. Sentence splits typically leave at least two lines on each side; a parenthetical can precede `(MORE)`. No page started with a transition or ended with a heading. Shot keeps are less certain: Superman has probable shots just before page breaks ahead of headings.

Long repeated cues, automatic `(CONT'D)` triggers and dual dialogue across pages need matched Final Draft examples. No dual dialogue block in the corpus crosses a page.

## Dual dialogue

Left and right columns are 1.5–4.375 in and 4.625–7.5 in. Dialogue fits 29 cells; the cues are centred before adding automatic continuations. Parentheticals start 0.25 in into the column and fit about 23 cells, with few borderline samples. Tir uses 23 on the first line and 22 after the hanging indent. Measured in Babygirl, After the Hunt, Queer, Heretic and, for dual rows only, The Fire Inside.

## Calibration

With no files named, `mise run parity` reads the PDFs directly in the ignored `calibration/` folder, not its subfolders. The seven reference PDFs were exported from Final Draft 10–13 on a Mac on US Letter without locked revisions. Sources (retrieved 2026-11-26):

- [A Real Pain](https://assets.debut.disney.com/documents/A%20REAL%20PAIN_Shooting%20Script%20FINAL%20copy.pdf), [After the Hunt](https://amazonmgmstudiosguilds.com/app/uploads/2025/08/After_The_Hunt_Screenplay_FIN.pdf), and [Superman](https://www.superman.com/script/supermanscript.pdf).
- A24 awards PDFs: `https://a24awards.com/assets/<name>-screenplay.pdf`, with `Babygirl`, `Heretic`, `Queer` and `Sing-Sing`.

[The diagnostic](../tools/parity/compare.ts) compares the element and offset of the first script line, not whole lines. On 2026-11-29:

- **From page 1:** only 270/722 page starts matched. A shift can affect every later page.
- **Reseeding** each page at Final Draft's start: 582/605 page ends matched, measured by the next start. This excludes suspected image gaps and breaks where Action may continue across pages. Use it to isolate local differences, not to claim [page parity](brief.md#page-parity).

### Reading screenplay PDFs

Extraction cannot reliably distinguish split Action from two paragraphs, authored from layout breaks, or empty elements from spacing. In fact, [Action reconstruction](../tools/parity/action-breaks.ts) uses Tir's own line and sentence cuts to choose between readings. Shots at page starts, images and custom templates add uncertainty. Read extraction warnings before changing layout to fit a PDF.

Final Draft prints a scene's `CONTINUED:` and `(CONTINUED)` in the margins, two rows outside the body. [Reconstruction](../tools/parity/rebuild.ts) keeps ambiguous `(CONT’D)` suffixes on new cues but skips a continued cue at the top after `(MORE)` or above the body.

For a direct comparison, use an FDX and PDF from the same revision, Final Draft version and template. Take authored breaks from the FDX. Compare every page start and the page count from page 1 without reseeding. Opening and editing Tir's FDX in Final Draft is a separate interoperability check.

## FDX interoperability

Comparison on 2026-12-12: Tir `4d9208a`, Story Architect (Starc) 0.8.4 and [screenplay-tools 0.0.11](https://github.com/wildwinter/screenplay-tools/blob/82cc8f39c15bb95f005cd4be0fe2fd4172b13206/python/src/screenplay_tools/fdx/parser.py). For source and input hashes, including the calibration PDFs and rejected pairs, see `git show ba3769c:docs/findings.md`. These results explain reader differences, not Final Draft behaviour.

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

The comparison used [reconstructed](../tools/parity/rebuild.ts) elements from page 1, excluding repeated cues. Starc starts were located by 8–48 letters or digits of context, five by manual disambiguation. **Fountain confounds four inputs:** Starc lost dual dialogue via FDX, so After the Hunt, Babygirl, Heretic and Queer went via Fountain. Their 5/13/2/1 dual cues produced 11/35/5/1 column starts; types and lines could change before pagination.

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

With [SCOWL US English 2026.02.25](../src/ui/dictionary/README_en_US.txt) (size 60, accents stripped), Tir and Hunspell 1.7.5 accepted all 109,922 enumerated words; 54 of 4.42 million candidate forms differed in case handling. This does not establish support for arbitrary Hunspell dictionaries. Keep the notice with the data.

[The bundled compound rules](../src/ui/dictionary/en_US.aff) build only ordinals such as `21st`, irrelevant when skipping words with digits. Tir also finds words itself, so it ignores `WORDCHARS`. Generating two rounds of single edits grows quadratically, reaching about 100 ms at ten letters. That motivates [limiting the second round](../src/core/spelling.ts), not comparisons with known names and words. Looking up repeated candidates cost less than remembering every string tried.

## Editor

Native WebKitGTK 2.54 observations. Chromium alone misses these cases; see [desktop checks](development.md#desktop-ui-checks).

### Placement and text

- CSS `zoom` drifted 22.6 px by page 121 at 110% and sent clicks to the wrong lines; a top-left transform avoided that drift.
- Bare Xvfb at 100 DPI gave `devicePixelRatio` 1.0398, drifting 47.29 CSS px vertically by page 120; a one-line draft passed. 96 DPI removed vertical drift, but text still advanced 10 CSS px instead of 9.6 until [unhinted XSettings](development.md#xvfb-placement-trial) restored a 9.594 px advance.
- Character boxes round to whole pixels: a cue centred at 262.8 px reads 262. At 150% snapping can shift boxes about 1.2 px; a misplaced tab or fallback glyph can miss by most of a cell. `coordsAtPos` measures the font centred on the line, not the line box: its top was one unzoomed pixel above the engine's row top (51 px for a row at 52 px at 100%, 1.5 px above at 150%). A driver comparing a view by caret boxes needs that much slack.
- A tab off the paragraph's grid needed a separate span at `tab-size: 0` to consume one cell. CSS capitals expand `ß` to `SS`, shifting later text. `innerText` applies CSS capitals, omits generated breaks and includes a final line feed for ProseMirror's trailing break.
- A trailing line feed alone opens no row; a zero-width space after it does. At a page split [projection](../src/ui/projection.ts) shows only the last typed line break in discarded whitespace. Noneditable break widgets trapped Left. Emphasis and Find can split a grapheme across decorations.
- Media queries in WebKitGTK measured the window without its 12 px vertical scrollbar: `(max-width: 670px)` began to match at a 682 px `innerWidth`. Straddle a breakpoint 12 px up when measuring it.
- CSS anchor positioning worked on fixed elements: `top: calc(anchor(--find-bar bottom, <fallback>) + 8px)` kept the Load banner 8 px below the Find bar as the bar moved, and took the fallback while the bar was hidden.
- The dev server served nested CSS as written; `vite build` flattened it, splitting a parent list around `:has()`. For [desk.css](../src/ui/desk.css)'s `&#topbar ~ #sync-banner` the same states matched. When nesting under a selector list, inspect the built CSS in a fresh temporary directory: `mise exec -- pnpm exec vite build --outDir "$out"` with `out` set to its absolute path.
- Docking Scenes from a media query oscillated at 1134 × 1310 px with one page at 110%: docking added a horizontal scrollbar, which brought the vertical one back, changing the available width from 1134 to 1122 px and undocking Scenes. Use `innerWidth` and reserve the 12 px even without a scrollbar.
- Scroll positions are whole pixels and `scrollBy` drops the fraction. Anchoring each zoom from the position reached let the caret's line creep 74 px down over 148 Fit width refits while the window went from 1440 to 700 px and back; rounding and carrying the exact target returned it to the pixel. Without focus in the script a zoom anchors on `coordsAtPos`, which at the end of a wrapped line measures the next line's start, so the line the caret showed on moves by a line height times the zoom's change: 7.7 px choosing Fit page by keyboard from 119% to 71% with Larger text.

### Selection and input

Check the DOM selection and `document.activeElement` as well as ProseMirror state. Focus can restore the old selection and scroll despite `preventScroll`. At a line break the native endpoint disambiguates the caret's row; native Up/Down can skip a line across a page gap.

#### Gaps and invisible selections

- ProseMirror View 1.44's double-click `getWordAt` can leave a collapsed depth-0 `TextSelection` outside text. Between elements WebKitGTK 2.54.2 aimed `beforeinput` at the **next** element's start; below the last it aimed at that element's end. With [normalisation](../src/ui/selection-reach.ts), only the root transaction held the gap. The DOM and subsequent keys saw [the preceding element's end](../src/ui/editor.test.ts) in both cases.
- Shift+click, Shift+arrows and Shift+double-click moved a gap endpoint into text via `TextSelection.between`. Only code produced a range ending at a gap. Replacing the span from a text end to the following gap started a new element despite covering no text. Whole-script Select All produced a distinct depth-0 `AllSelection`.
- A zero-width space selected alone had a zero-width range and no painted highlight. In a one-row Title textarea `setSelectionRange` on the second line left `scrollTop` at 0, focused or not. Focusing **after** setting the range revealed it and the field; an already focused field needed `blur()` first. See [title page](../src/ui/title-page.ts).

#### Keyboard focus

**A focused button does not isolate the script.** With a script selection and focus moved by F6, Tab or `focus()`, `keydown` and `keypress` went to the button, not the editor bindings. But uncancelled native actions still reached the script (2026-12-13):

| Keys | Observed effect |
| --- | --- |
| Arrows, Home and End, alone or with Ctrl or Shift | Moved the DOM caret, focused and scrolled the script and closed the Scenes overlay. ProseMirror restored its own selection. Ctrl+A also focused the script. |
| Page keys, Alt+Down | Scrolled the window, or the scene list from a scene row. |
| Typing, Backspace, Delete | Edited without moving focus. Ctrl+Backspace and Shift+Backspace deleted **and** focused the script. |
| Ctrl+V, Shift+Insert, Ctrl+X, Shift+Delete | Fired `paste` or `cut` on the script. |
| Ctrl+B, Ctrl+I | Sent `formatBold` or `formatItalic` `beforeinput`; no change, but focused the script over a range. |
| Undo, Redo, Ctrl+U, Ctrl+E, Ctrl+Enter, Ctrl+Alt+D, element keys | No effect. |

Editing leaked from bar buttons, menu rows and backup panel buttons. Nothing reached the script before its first click, with a field selection, without a DOM selection or with inert pages. Cancelling `keydown` stopped navigation; focusing the script during the button's `keydown` sent `keypress` and the native action there once. See [key routing](architecture.md#keys-and-redraws).

**Modal dialogs:** Navigation keys scrolled the window behind buttons and a checkbox, even behind the shortcut sheet after Tab moved focus to the body. [Dialog](../src/ui/dialog.ts) therefore listens on the window. In Rename draft, Page Up/Down and Ctrl+Up/Down scrolled without moving the field's caret, but plain Up/Down moved to the start/end and Shift+Up/Down extended the selection.

**Bar fields:** In the Scenes filter and Find's field, Page Down and Page Up scrolled the window 702 px and Alt+↑ and Alt+↓ 91 px, keeping focus and the script's caret (2026-12-14). Tir leaves both to the field. Alt+← in the Scenes filter left its text, its caret and the window where they were. No Tir key record or ProseMirror base binding used Alt+↑ or Alt+↓ before T201, or Alt+← before T202, and the trials' Hyprland session binds Alt only with Tab and Print.

#### Dead keys and Compose

On a button a dead key or Compose reported `Dead` or `Compose`, key code 0, without composition events. Later keys arrived bare even after focus moved to the script. No key or input event marked the sequence's end. In the script the same keys reported `Unidentified`, 229 and composed. ProseMirror View 1.44 skips `handleKeyDown` during composition; 229 can precede native replacement of a cross-element selection. Shift+Tab reported `Unidentified` with `code` `Tab`, key code 9; Shift+Enter kept `Enter`.

[Desk](../src/ui/desk.ts) drops one typed key after a lost dead key, two after Compose and more only for [measured prefixes](../src/ui/compose-sequences.ts). A wrong prefix swallows the next letter. **Remeasure after GTK updates** on the [trial display](development.md#extending-a-trial): focus the script, send `driver.key("Multi_key", ...keys)` for each prefix, record whether `compositionend` arrived and the last `compositionupdate.data`, then press Escape.

On GTK 3.24.52 (2026-12-13), the candidates were 186 two- and three-key prefixes of longer sequences in libX11 1.8.14's `en_US.UTF-8/Compose`, typed with ASCII, `´`, `¯` and `¸`:

- **165** still showed the raw keys as preedit. Only these extend the drop.
- **14** ended with nothing typed or only the last key (`- .`, `L L`, `( 5 0`).
- **7** showed a character the next key could replace or follow: `( c` showed ©, `( c )` typed ⓒ and `( c x` typed ©x. From Scenes the `)` arrived as text. A second dead key could compose in the script: `dead_acute dead_circumflex a` left â and `Multi_key dead_acute e` left é. See [coverage limits](brief.md#known-limits-and-verification-gaps).

**Correction and cancellation** (2026-12-13–14). Test with room to move, delete and scroll. In the script GTK consumed these keys during composition:

- Backspace, shifted or not, took one key back. `Multi_key minus minus BackSpace minus minus` typed —. After `Multi_key minus BackSpace`, `x` became the first key. Backspace with no keys left, or straight after `dead_acute`, ended composition without deleting text; the next Backspace deleted normally.
- After `Multi_key minus minus`, Escape, Return, Tab, Delete, Home and End (also shifted), arrows, Shift+Left/Up, Page Up/Down, F6, Shift+F6, F7 and Insert ended composition without acting. Straight after `Multi_key` the same held for Escape, Return, Tab, Left, Home, Delete, Shift+Delete and F6; no `cut`. After `dead_acute` those eight left a bare `´`.
- Ctrl+A/B/Z/F, Ctrl+Left/Home/Backspace/Escape and Alt+X did nothing and composition continued. `Multi_key minus minus ctrl+z minus` typed — without undoing. Ctrl+Escape sent no `keydown` and left Find open. A second `Multi_key` ended composition: `Multi_key Multi_key minus minus minus` typed `---`.

**From a button** there is no visible preedit. Backspace takes back a dropped key or ends the sequence if none remain. [Cancellation keys](../src/ui/key-records.ts) end it without acting or leaving a bare accent. Escape must go through [the newest taker](../src/ui/escape.ts) so it cancels the sequence before Find can close; the next Escape closes Find. Function keys, Insert and Ctrl/Alt shortcuts instead act immediately and end the drop: silently swallowing F6 or Ctrl+S would look like a lost key. Ctrl+Escape closed Find from Scenes. A second `Multi_key` started native composition there, so the three hyphens typed —.

#### Holds and interrupted composition

WebKitGTK on the trial display (2026-12-16), with the script held by `setWritable(false)`, during a real Export Final Draft, and with only its regions made inert, as draft actions did before T236:

- Making the script non-editable moved focus to the body, which closed an open suggestion or spelling list. ProseMirror kept its selection and the DOM selection stayed in the script. Held, Ctrl+X still fired `cut` on the script, twice, and Ctrl+V and Shift+Insert `paste`, even with focus on the body and the script's region inert. With the regions only inert, Ctrl+X fired one `cut`, which during an export cut the text from the script onto the clipboard; Ctrl+V and Shift+Insert fired nothing. Typing, Backspace, element, format and undo keys, a middle click and the format buttons sent nothing. After the Rename dialog the DOM selection had left the script.
- During a Compose sequence ProseMirror View 1.44 already holds the preedit as text: `Multi_key minus minus` made the document `--`. Before T237 a hold, like `blur()`, ended neither GTK's sequence nor WebKit's composition. No `compositionend` came, the `--` stayed and saved as shown, and every later `keydown`, letters, Escape, F7 and Ctrl+Shift+R alike, reported `isComposing` until another composition ended. That composition replaced the stale `--` where it had been typed, even after the caret moved to another element. Collapsing or moving the DOM selection, `removeAllRanges`, `blur` then `focus` and `execCommand("insertText", false, "")` didn't end it; `execCommand` cleared only ProseMirror's `composing`. A pointer click on Find's field did: `compositionend` kept `--` and later keys acted.
- WebKitGTK 2.54's UI process cancels a sequence when the focused element loses its input-method state, on a button press or when the view loses focus, and forgets the preedit as it asks. The web process confirms it only if the selection and the composition are still editable when the request arrives. Making the script non-editable leaves neither; `blur()` with no element taking focus clears WebKit's selection.
- **Ending it** (2026-12-16): focusing `.script`, given `tabindex="-1"` for the moment, kept the selection, which it contains, and took the script's input-method state. Focusing the script again in the same task brought `compositionend` with `--` to the script 27 ms later, while it was still editable: ProseMirror stopped composing, `--` stayed and saved as shown, later keys reported `isComposing` false and acted, and `Multi_key minus minus minus` typed — at the caret in another element. Holding from inside the `keydown` of a third `minus` ended the sequence with empty data; the held script refused the dash and both the document and the page kept `--`. The same held after closing over a read-only drafts folder and cancelling the warning, and for `dead_acute`: `´` stayed and `dead_acute e` typed é at the caret.
- **Title fields** (2026-12-17): with `Multi_key minus minus` or `dead_acute` at the end of the Title field, making the title page inert, directly or by closing over a read-only drafts folder and cancelling the warning, brought no `compositionend`. The field and the title page kept `--` or `´`, which saved as shown; later keys reported `isComposing` false and acted, and the next sequence typed at the caret. Focus went to the body and the field's caret fell back to where the sequence began, so before the M25 review `x` typed after release landed before `--`, and release focused Title whichever field had held focus. Putting focus and the selection back on release made `x` follow `--`, and Credit kept focus.

#### Control characters and paste

WebKitGTK on the trial display (2026-12-13):

- At a caret Ctrl+C, Ctrl+X and Shift+Delete fired `copy` or `cut` twice; Ctrl+Insert once. Shift+Delete sent `cut`, `keypress` with character code 127, `cut` again, then `beforeinput` `insertText` with U+007F. Over a range it sent one `cut` and no `keypress`.
- Alt+Delete and Alt+Shift+Delete sent `keypress` with 127, Alt+Backspace 8, Clear 11 and Linefeed 10, without `beforeinput`. Across elements ProseMirror View 1.44 inserted the `keypress` character itself: Clear replaced the selection with U+000B and Alt+Shift+Delete with U+007F. Both input routes reach [the script's `handleTextInput`](../src/ui/clipboard.ts). Shift+Backspace deleted, Shift+Insert pasted, Insert and Escape sent only `keydown`.
- Inputs and textareas also accepted U+007F from Shift+Delete at a caret; over a selection they got `cut` and `deleteByCut`. The `keypress`-only cases above inserted nothing, nor did Ctrl with H, J, M, K, D, T, L, `[`, `\` or Space. Even Go to page accepted letters.
- Ctrl+V, Shift+Insert, Ctrl+Shift+V and middle click delivered control characters to fields in cancelable `beforeinput` `insertFromPaste` data. A drop was not tried. When [filtering a paste](architecture.md#keys-and-redraws), preserve native line handling: a one-line input drops trailing breaks and changes each other break to a space, unlike `setRangeText` which drops them all. A textarea uses line feeds. CR LF counts as one.
- Middle paste into the **script** sent `paste` with the regular clipboard, then cancelable `beforeinput` with PRIMARY, the only event carrying the selection. This worked for `text/plain;charset=utf-8`. With `UTF8_STRING` alone (`xclip`'s default), events stopped at `paste` and nothing went in; Find's field took the same selection. See [text-only transfers](#clipboard-fragments-and-other-apps).

#### Selection paint and dragging

- Check painted pixels, not just computed styles. On dark paper WebKit painted opaque `::selection` `#535b76` as `#19213d`, on light paper `#bbc3dc` as `#b9c0d8`. A background with transparency painted as given, hence [script.css](../src/ui/script.css)'s 99.8% mix.
- Selection hid a Custom Highlight's background but not its underline. The highlight underline replaced the text's own, taking its offset and `text-decoration-skip-ink` from the text. Find matches lost spelling squiggles until `.misspelled::highlight(…)` restored them; the underline broke at descenders until the script disabled skip-ink. Use colour, background colour and text decoration, not the [fallback](../src/ui/find.ts)'s box shadow or radius.
- During drag, selection can change and WebKitGTK can report Ctrl on a copy-only drop even for a move. Mouseup can reset the drop caret if ProseMirror's pointer gesture hasn't ended; redraw can detach the source before drag end.
- ProseMirror View 1.44 cancels `mousedown` even in a view that isn't editable, and such a view only draws its selection into a DOM selection it already owns. Its pointer selection asks for a reveal, which walks the ancestors and stops at the first fixed one, so in a [version preview](../src/ui/paper.ts) it scrolls only the preview's root. A `mousedown` DOM handler that returns true leaves the press to WebKitGTK 2.54.2, whose drag selection ProseMirror read back: copy then carried exactly the selected text with its element types.
- In the main script, which the window scrolls, that native drag selection misbehaved in WebKitGTK 2.54.2 (2026-12-15): held at the window's foot it didn't scroll, and its DOM selection ran out of the script to take in the whole window (192,873 characters against ProseMirror's 391). [Drag selection](../src/ui/drag-selection.ts) instead kept the selection inside the script and scrolled 1,213 px, in the editable and the [reading](brief.md#look) script alike.
- The [version preview](../src/ui/version-preview.ts) scrolls its own root, and there the same native drag selection did no better (2026-12-15): held 4 px inside the preview's top or foot it didn't scroll at all; held below the foot, over the status bar or at the window's last row, the preview scrolled but the DOM selection ran out of the script to the window's end, highlighting 29,068 characters where Copy carried the 739 ProseMirror read. Turning the wheel with the button held scrolled the preview and extended the selection within the script, and Copy matched it. Esc during the drag returned to the draft, where the still-running native drag then moved the draft's selection.
- With the preview's script taking the DOM selection before ProseMirror handles the press, and drag selection scrolling the preview's root (2026-12-15, 30-scene version on the kit display), each case above scrolled the preview at 50%, 100% and 200%: from both edges, below the foot and by wheel, 2,750–3,200 px in about two seconds held at or past an edge. The window never scrolled, the selection stayed in the script, and Copy carried exactly the highlighted letters, apart from the `[[tir:dialogue]]` note a copy starting inside a speech adds. Esc returned to the draft with its selection and scroll unchanged. With the press cancelled, a focusable script (`tabindex="-1"`) kept Tab and Shift+Tab after a click or drag going to the status bar's zoom and to Restore, as after the native click. Focusing the preview's root during the press instead made the root Tab's starting point whenever focus moved, so Tab went to Restore.
- With the primary button held over text, wheel events could arrive without scrolling. A gesture-scoped listener avoided the stall. For the [cross-page check](development.md#desktop-ui-checks), `===` in a plain-text copy is expected with [`?fixture=spike`](../src/ui/development.ts): every scene after the first has a forced break. Automatic boundaries add none.

### Mutation checks

- In [projection](../src/ui/projection.ts), node identity alone found the changed elements in the cases tried. Rewrapping often changes several of `start`, `xIn`, `gapAbovePx` and `endBefore` together. Dropping **all four** comparisons lost [parenthetical redraws outside the edit](../src/ui/projection.test.ts).
- Removing the sole empty Parenthetical still produced a default Action. A caret touching no element (“all centred” vacuously true) required a gap constructed in code.
- [Compare whole speeches](../src/ui/dual-dialogue.test.ts), not just cues. A saved break between cues prevented pairing; one below the second cue left them paired but the rest of that speech unpaired on the next page. A third marked speech after a pair can arrive by paste, deletion or import and stay unpaired with a clearable mark.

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

## Interface text sizes

Measured 2026-12-16 in WebKitGTK 2.54 on the [kit display](development.md#xvfb-placement-trial) with `--ui-scale` set to `px / 13` in a dev build, before the setting existed. Salt Line's First Draft held 152 scenes over 122 pages with a forced break, a misspelling and two formatting findings; the header showed a 55-character project name and a 26-character draft name. Breakpoints come from bisecting the window width at 900 px high, with the script's scrollbar and with the root's overflow hidden. A bar fails where a group overlaps another, passes the bar's padding or spills out of its own box. Menus, dialogs, Projects, Scenes and Dialogue were checked at 1440 × 900, 720 × 900 and 390 × 700, Projects also at 1040 and 850, Scenes at 220 px, menus also at 390, 586 and 1440 × 300, the title page at 110% at the same three short sizes and Find with Replace beside Load at 390 × 400 and 390 × 300. Overflowing elements were compared with 13 px. Dark and Light gave the same geometry: 528 of 532 reports matched, the rest differed only in when the versions lookup finished.

| Interface text | 13 px | 14 px | 15 px | 16 px |
| --- | --- | --- | --- | --- |
| Secondary, head, lead, project, title | 12, 14, 15, 16, 19 | 13, 15, 16, 17, 20 | 14, 16, 17, 18, 22 | 15, 17, 18, 20, 23 |
| Controls | 32 | 34 | 36 | 40 |
| Header, two rows, footer | 52, 84, 42 | 54, 88, 44 | 56, 92, 46 | 60, 100, 50 |
| Labels drop at window width | 1179 / 1167 | 1235 / 1223 | 1291 / 1279 | 1367 / 1355 |
| Format folds at | 913 / 901 | 961 / 949 | 1011 / 999 | 1139 / 1127 |
| One row overflows at and below | none above 586 | 629 / 617 | 660 / 648 | 719 / 707 |
| Two rows overflow at and below | 380 / 368 | 399 / 387 | 419 / 407 | 454 / 442 |
| Footer with the status label overflows at and below | 394 / 382 | 410 / 398 | 424 / 412 | 444 / 432 |
| The same with Go to scene open | 460 | 480 | 499 | 524 |
| Status glyph alone with Go to scene open | 379 | 392 | 406 | 425 |
| Title form pins from window height | 766 | 822 | 860 | 905 |
| Earlier versions rows in 224 px | 7.5 | 7.2 | 6.8 | 6.6 |
| Suggestions: two rows, title and key hint | 130 | 137 | 144 | 155 |

Widths in px, with a scrollbar / without; Go to scene with a scrollbar. One row overflows sooner in writing than on the title page (603, 636 and 692 px from 14 px) or while reading (623, 656, 713). There labels go only at the 1040 px media rule (1052 px with a scrollbar) at every size. Scenes docks at the chosen width plus 860 px at every size: the paper doesn't scale. The title form pins at 1440 px wide and 100%.

- **14 px.** The second header row overflows at 390 px: Format covers Export by 10 px. With Go to scene open at 390 px the element picker spills 4–5 px. Scene numbers from 100 spill 3 px from their 22 px column into the gap. At 220 px some headings overflow their column by 2–4 px with no visible loss.
- **15 px.** As 14 px, with the second row 30 px over. Go to page and Go to scene push the picker 10–18 px. The compact zoom value (36 px, 670 px and below) spills 3 px, and the element name truncates sooner (“Dialog…” at 390 px). Numbers spill 5 px. The connect dialog's example address overhangs its field by 4 px at 390 px. Find with Replace beside Load at 390 × 300 leaves the match 6 px under the footer; it stays clear in Focus mode and at 390 × 400. At 220 px the scene count wraps below the switches, as allowed. The keyboard shortcuts sheet scrolls 38 px at 1440 × 900.
- **16 px.** The second row is 65 px over at 390 px. Find at 390 px squeezes the query to a sliver and pushes Close 10 px off the window. Go to fields push the picker off the window. At 390 × 300 the bars take 150 px and Find with Load leaves the match covered, in Focus mode too. Numbers spill 7 px and headings clip at 1440 px. The title form stops pinning at 900 px high. Menus at this size were measured at 110% paper zoom, which changes only the title fields.
- **Every size.** Dialogs taller than the window scroll (PDF options at 390 × 700 from 14 px). Every title field stays reachable at 110% in all three short windows. Load stays in view and F6 reaches it in every Find case. The forced-break explanation stays one line inside the top margin (47–65 px of 96), but at 390 px it already runs past the window's edge at 13 px, by 83 px and by 145 px at 15 px. Projects, its More menu, New project, the import report, Filter projects, the menus and the backup panel show nothing new beyond longer scrolling.

Checked again on 2026-12-17 with the setting, each size opened after a restart, on the same script and surfaces:

- **Rules.** With and without a scrollbar, both bars hold on each side of every rule's width and at 390 px, with two rows, the status label and Format's letter switching where the [design system](redesign/design-system.md#interface-text) says. Standard reproduces 1179/1167, 913/901 and 380/368 px. Go to page and Go to scene hold at 390 px at every size, the formatting count hidden only while open at Large and Larger.
- **Fixed by T220.** While reading at Larger, Back to writing's Esc cap met Export from 408 px down; the tight second row drops the cap. At Larger and 390 px the connect dialog's address overhung its field by 4 px, as WebKitGTK didn't break it under `overflow-wrap: anywhere`; `word-break: break-all` does.
- **Unchanged.** Script and title-preview boxes match Standard's at 100%. Scene numbers from 100 fit 25 and 27 px columns; Earlier versions caps at 233 and 248 px, 7.5 rows; two suggestion rows with title and key hint take 130, 137 and 144 px. Larger's short Find and Load keep 32 px controls with the match clear. Title fields stay reachable at 110% at 390, 586 and 1440 × 300, and Filter projects by Shift+Tab at 850, 720 and 390 px. Beyond Standard only what's listed above remains: longer scrolling, 2–4 px heading clips at 220 px, “Dialog…” at 390 px and the menus' scroll in 300 px high windows.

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

## Draft history

2026-12-15, Git 2.56.1, for [earlier versions](brief.md#earlier-versions). Probes built original histories with Tir-shaped v1 and v2 manifests in a scratch directory and ran a throwaway lookup following the rule below; [results](#results) lists what it found.

### Git behaviour

Paths are `:(glob)*/project.json` and `:(glob)*/drafts/*.tir`.

- `log --raw --no-renames -z` over the paths gives each commit's old and new blob IDs. Without `--no-renames`, a move showed as `R100` instead of a deletion and an addition.
- `--diff-merges=separate` prints no block for a parent the merge matches, and with a custom format nothing names a block's parent. `--diff-merges=first-parent` always diffs against the first parent.
- `diff-tree --stdin -r --raw --no-renames -z -- PATHS` reads `MERGE PARENT` lines as a commit and its parent and prints `MERGE` before each non-empty diff. Two lines for one merge would be ambiguous, so it suits merges with two parents, the only kind Tir makes.
- `--full-history --sparse` lists every commit with its real parents and path-limited diffs. On a 20,000-commit library of loose objects, capped at 1,000 commits, it took 83 ms in Git's date order and 0.24 s with `--topo-order` or `--date-order`, which read every commit first. `--parents` rewrites parents by diffing the whole history first: 1.3 s at the same cap.
- At 10,000 commits, the walk took 0.73 s on that library and 0.97 s on one where a third of the commits were merges. There, `diff-tree --stdin` for all 3,333 merges took 0.25 s; separate calls took about 4 ms each. One `cat-file --batch` read all 232 manifest blobs of the first library in 8 ms.
- Whole walks of the first library took 2.5 s loose and 0.45 s packed; the [date](architecture.md#library-on-disk) query's own walk took 2.4 s loose, beyond its 2 s budget.
- `cat-file --batch` and `--batch-check` print `ID missing` and exit 0; `cat-file blob` exits 128. A missing blob doesn't stop `log --raw`. A missing tree or commit in the walked range makes it exit 128 (`unable to read tree`, `Failed to traverse parents`), after printing some records.
- A `--depth` clone, made from a `file://` URL because a plain path ignores depth, passes the [local settings check](../src-tauri/src/git/config.rs). `log` shows its boundary commits, listed in `.git/shallow`, without parents, as if the draft began there; with `--root` their diff lists the whole tree.
- `.git/info/grafts` still applies, with a deprecation hint, under `GIT_NO_REPLACE_OBJECTS=1`: a graft made `HEAD` a root. `GIT_GRAFT_FILE=/dev/null` or a missing file disables it, but `/dev/null` still prints the hint on every history command unless `advice.graftFileDeprecated=false`. The [runner](../src-tauri/src/git/runner.rs) sets both.
- Partial clones need `extensions.partialclone`, which the local settings check refuses before any command runs.

### Lookup rule

1. **Identity.** The page names only the open draft's folder and file. Read the project and draft identities from its manifest on disk, legacy ones anchored to their current paths as in [moves.rs](../src-tauri/src/sync/moves.rs).
2. **Start.** No `.git` means no versions yet. Read `HEAD`'s commit ID once with `Git::head`; unborn means no versions yet. Use `HEAD`'s manifest in the same folder if it holds the project identity. Otherwise, for an explicit identity whose folder is the only one on disk holding it, use the one `HEAD` manifest holding it whose folder is gone from disk: a rename not yet recorded. Read those manifests through one `cat-file --batch`. Another holder on disk or at `HEAD` makes the start uncertain. A missing, damaged or newer `HEAD` manifest in the same folder, or anywhere when none there holds the project, makes it unreadable. A draft identity missing from the chosen manifest has no versions yet.
3. **Walk.** Run `log --max-count=10000 --full-history --sparse --diff-merges=first-parent --raw --no-renames --no-abbrev --root --no-ext-diff --no-textconv -z --format=tformat:%x00%H %P %at` with `HEAD_ID -- PATHS`. Read every manifest blob it names through one `cat-file --batch`, and the second parent of every two-parent merge through one `diff-tree --stdin`. Give every Git call in the lookup one shared 10 s deadline. Order the commits children first in Tir, since Git's order is by date.
4. **Follow.** Carry the draft's folder, file, manifest blob and draft blob from each commit to each parent through that parent's diff. A parent's draft blob is the diff's old side, or the commit's own when that path didn't change; only modes `100644` and `100755` count.
   - Manifest unchanged: same file.
   - Manifest changed, old side holds the project: find the draft identity there, which follows a draft rename and the legacy upgrade. Absent: the draft begins here.
   - Manifest added or now another project's: follow a folder move only if this manifest has an explicit identity, exactly one other changed manifest held the identity before, and no other changed manifest holds it after. None: the project begins here. More: uncertain.
   - Don't follow a third parent: uncertain.
   - Where both parents of a merge hold a `legacy:` project or draft identity, find their merge base in the walked graph: the common ancestor nearest `HEAD` in children-first order, with each folder's manifest there taken from first-parent diffs. Unless its manifest at either parent's folder holds both identities, the sides were created independently: follow neither, uncertain. If the base or that manifest lies beyond the cap or a shallow boundary, or is unreadable, follow neither with that limit.
   - Children placing one parent differently: uncertain there. Judge each child's version as if that parent didn't hold the draft.
5. **Versions.** A commit is a version when the draft is in its tree and its blob differs from the blob in every parent that holds the draft, including a parent beyond the cap, whose blob the diff gives. A merge taking one side's bytes adds none; a combination's own bytes do. Date by author time, newest first, children first for equal times. Check every listed blob with `cat-file --batch-check`.
6. **Limits.** Report each that applies, or a complete list: uncertain start (step 2); older history not searched (a parent beyond the cap); uncertain (step 4); unreadable (a missing, damaged or newer manifest on the way); a shallow boundary, whose commit isn't listed; missing draft bytes, which aren't listed. The commit where uncertain or unreadable history begins is listed. A failed walk, whatever it printed, a passed deadline or a refused configuration means history could not be read.

Tir records after three quiet minutes, so 10,000 commits span many writing sessions; the cap counts commits that change no draft too.

### Exclusions

- Bytes never establish identity. Identical drafts in another project, at a reused path or in a copied folder aren't versions of this draft.
- A v2 draft at a reused path has a new identity, even if deleted and recreated within one recording. For v1, the entry missing from the parent's manifest ends the list. A v1 draft deleted and recreated within one recording continues it, and a v1 rename by Tir before identities ends it.
- A folder copied outside Tir starts its own list at the recording that added it. A folder renamed and copied within one recording is uncertain for both, recorded or not.
- A combination's conflict copy and the `combined-file:` draft left when both sides renamed one draft differently have new identities, as do duplicate and restored drafts: their lists start when first recorded. Bytes they kept remain earlier versions of the original on that side.
- When both computers made a project at one folder, the combination moves ours to a new folder. With explicit identities each keeps its own versions. With `legacy:` identities, step 4's merge base check stops the one left in place at the combination.

### Results

Each history gives the probe lookup's versions, newest first, and limits. Draft text stands for its bytes.

- **Draft and folder renames:** `four`, `three`, `two`, `one`, complete. The rename commits add none. `two` in another project lists only its own creation.
- **Legacy upgrade** with folder and draft renames in one recording: `v2-four`, `v2-three`, `v1-two`, `v1-one`, complete. A later v1 project at the old folder lists only its own.
- **Reused path:** v2 after deletion `old-life` bytes again, then `new-life`; within one recording `new-life`; v1 by older Tir `new-life`. All complete.
- **Merge:** the kept draft lists `after-merge`, `desk-edit`, `laptop-edit` and `base`; the conflict copy lists `desk-edit` from the combination. After both sides renamed one draft, the kept identity lists `desk-a`, `laptop-b` and `base`, and `combined-file:` lists `desk-a-later` and `desk-a`. All complete.
- **Both made a project:** v2 lists `laptop-one` in place and `desk-one` moved, complete. Legacy lists `laptop-two` and `laptop-one` in place, from the combination, uncertain; moved, `desk-one`.
- **Copied folder:** the copy lists `copy-edit` and `two` from its own recording; the original `two`, `one`. Both complete. Renamed and copied in one recording: `one`, uncertain.
- **Not yet recorded:** a draft or folder rename lists all four, complete. A v1 upgrade with folder rename lists `new-life`. A new draft lists nothing. A copy, with or without the original renamed, lists nothing, uncertain start.
- **Missing objects:** a missing old draft blob gives `three`, `two`, missing draft bytes. A missing old manifest gives `three` and `two` as of the rename, unreadable. A damaged manifest gives `three`, unreadable. A missing tree couldn't be read. A shallow clone gives `three`, shallow boundary. With `GIT_GRAFT_FILE` set, a grafts file changed nothing.
- **Cap** of three commits: `four`, older history not searched. On 20,000 commits with 11 folder renames, a cap of 30,000 listed 194 versions in 12 folders, complete, and 5,000 the newest 37.

### Fixtures

- Histories: `test_support`'s `initialised`, `recorded`, `commit_dated`, `edit`, `elsewhere`, `draft_fixture`, `manifest_by_id` and `manifest_by_path`. Folder renames need other names in the manifest JSON; `edit` writes only `First Draft.tir`.
- Merges: `laptop` with `connected_to_bare`, as `coverage.rs`'s `merged_on_the_laptop` does, `elsewhere` with `commit-tree -p` for a planned tree, or `Git::commit_both` for a combination with a conflict copy.
- Missing objects: delete the loose file under `.git/objects`; small test histories stay loose. Shallow: `clone --depth` from the bare remote's `file://` URL. Grafts: write `.git/info/grafts`.
- Bound: a cap of a few commits on a short history. Failure: `failing_while` on `log`. Concurrency: hold Git with `wrapped` while saving.

## Annotation anchoring

2026-12-17, prosemirror-model 1.25.13, -state 1.4.4 and -history 1.5.2, for [private annotations](brief.md#private-annotations). A throwaway Vitest probe noted three passages in a two-scene script. Note A was on “hammers” in “Rain hammers the window.”, B on “should” in the second of two identical lines “We should go.”, and C on MARA's “Not yet.”, which she says again in scene 2. Each case started from that script and was applied three ways:

- **Digests**: `places.ts`' `keptPlace` kept a note's two ends and `restoredPlace` looked for them in the changed texts. This is how notes kept per machine would be found after work arrived from elsewhere.
- **Mapping**: the ends were mapped through each transaction, as [Go back stops](../src/ui/jump.ts) are.
- **Marks**: a mark that is not inclusive and excludes no other mark, so notes can overlap.

| Case | Digests | Mapping | Marks |
|---|---|---|---|
| “hammers” typed over with “batters” | A detached | A on “batters” | A detached |
| “Rain” in A's line typed over | A detached | kept | kept |
| The next scene's heading edited | B detached | kept | kept |
| C's speech deleted | C on scene 2's “Not yet.” | C detached | C detached |
| A's element deleted, then Undo | kept | A detached | kept |
| The first scene copied to the end | kept | kept | every note on both copies |
| The first scene deleted and inserted after the second | B detached | all detached | all kept |

Notes the table doesn't name stayed on their own text. Digests fail when anything in the noted element changes, or a neighbour of a repeated line, and once the noted text is gone they re-attach the note to identical text elsewhere if only one copy is left. Marks follow edits, Undo and a move as a slice. They also follow copied text, and typing over all of a note's text drops the mark.

Where the list lives matters for speed (2026-12-17, prosemirror-view 1.44.0, WebKitGTK on the kit display, the 2,280-element `spike` fixture). Kept as a document attribute, set with `setDocAttribute`, a bookmark took 237 to 250 ms to add against 15 to 17 ms to type a letter: the root view's `sameMarkup` fails, so ProseMirror rebuilds every paragraph's DOM. A step that makes a new document node with the same markup took 12 to 22 ms. With 93 bookmarks, one spanning the whole script, `mise run editor-placement` found every line, cell and click where the engine puts it at 100% and 125%.

Tir before format 2 (`67cecde`) calls a v1 draft with an extra top-level field damaged (“the file has an unexpected field”). It calls a v2 draft newer: “This draft was saved by a newer version of Tir (draft format 2; this version reads format 1). Update Tir to open it.” Its Rust `valid_draft` accepts only format 1's keys. A higher version pauses backup as newer (`refuses_a_draft_or_project_saved_by_a_newer_tir` and `pauses_at_launch_when_github_has_moved_on` in `backup/tests.rs`).

## GitHub

GitHub's anonymous REST endpoint returned `200` and `private: false` for the public repo `/repos/git/git` (2026-11-29). A private or missing repo can return `404`; rate limits and unexpected responses do not establish privacy. Anonymous Git transport is not equivalent: public HTTPS can demand credentials during unusual traffic. See [backup checks](architecture.md#backup) and [verification limits](brief.md#known-limits-and-verification-gaps).

libsoup's session timeout counts each I/O step separately and excludes name resolution. [The anonymous API check](../src-tauri/src/github.rs) therefore needs a timer over the whole request.

### Live backup trial

2026-12-12, isolated debug build `b539beb`, Git 2.56.1, OpenSSH 10.6p2 and gh 2.106.1. A disposable private repository exercised real GitHub API and system Git paths. Both protocols rejected public `git/git` without writing.

- **SSH** with a repository deploy key: connected to an empty remote, pushed, loaded a remote change to the open draft through **Load**, and opened the existing backup in another instance with matching files and no staging folder left.
- **HTTPS** with a repository-scoped gh credential helper: connected with the branch tip already present. Without credentials it refused without a prompt.
- **Both** pushed edits, committed locally while offline, caught up automatically on the 30 s retry, brought in a remote change to an offscreen draft and pushed pending changes before exit. This did not cover credential managers other than the tested helper, SSH agents, passphrase prompts, rate limits or mid-transfer disconnects.

Isolation pitfalls: overriding `HOME` alone did not isolate OpenSSH, and the host's `nscd` socket could still resolve names after cutting the trial namespace's network.

## Speech

2026-12-17, for [reading aloud](brief.md#reading-aloud): WebKitGTK 2.54.3, GStreamer 1.28.9, PipeWire 1.6.12 with its PulseAudio server, Speech Dispatcher 0.12.1. A throwaway one-off drove `speechSynthesis` in Tir's dev build on the kit display. `pw-record --target <default sink> -P '{ stream.capture.sink = true }'` recorded what reached the default sink, read in 50 ms windows with silence below −50 dBFS.

The pinned WebKitGTK speaks with Flite 2.2, loaded at first use from its store path, so Tir's closure already holds it. The page lists four US English voices, `kal` (the default), `slt`, `rms` and `awb`, each with `localService` false though all are local. Synthesis and playback run in `WebKitWebProcess` through GStreamer. Flite renders a whole utterance before it plays: 540 characters began 280 ms after `speak()`, and page frames stayed within 17 ms. A 66-character line took 3.4 s from `start` to `end` with `kal`, 3.8 s with `slt`, 4.2 s with `rms` and 3.7 s with `awb`. No `boundary` events arrive.

- **Plugins:** Before T228 neither the release wrapper nor the dev shell gave GStreamer a plugin path, so it found only core elements. WebKit logs “GStreamer element autoaudiosink not found” and GLib criticals. The page gets `start` but neither `end` nor `error`, and `speaking` stays true in silence until `cancel()`. With gst-plugins-base and -good on `GST_PLUGIN_SYSTEM_PATH_1_0`, a PipeWire stream from `tir` with `media.role` speech peaked at −14 dBFS and closed at `end` or `cancel()`. WebKit then logs only that `pitch` (gst-plugins-bad) is missing; an utterance's `pitch` is ignored.
- **Control:** `pause()` silenced a line within one window and `resume()` continued from there. `cancel()` silenced it at once and fired `end`, not `error`.
- **Queue:** WebKit's own queue stalls. Of four utterances queued with `speak()`, the second plays but never ends; `speaking` and `pending` stay true until `cancel()` reports `canceled` for the rest. Speaking the next from the `end` handler stalls the same way. Speaking it from a new task (`setTimeout(…, 0)`) after `end` played all four, about half a second apart. After a stall and `cancel()`, the next utterance ended within 3 ms without sound; the one after played.
- **Original text, offline:** `unshare --user --map-root-user --net sh -c "ip link set lo up && exec unshare --user --map-user=$(id -u) --map-group=$(id -g) -- <command>"` leaves only loopback, under your own user ID. The kit's display check can't read processes outside the namespace, so start and stop the display inside it. There Tir spoke the line, paused, resumed and stopped as above. The recording's 10 ms envelope correlated 0.89 with `flite -voice kal` rendering the same text, against 0.53 for other text and 0.39 for `slt`; both held 3.00 s of sound.
- **Lifetime and privacy:** Speech starts no process. Closing Tir mid-utterance stopped the sound, and no Tir stream or process remained. The text stays in Tir's web process; only samples reach the sound server.
- **No sound server:** With `PULSE_SERVER` and `PIPEWIRE_REMOTE` pointing nowhere nothing played. Given the plugins by hand, `end` never came. Through the dev shell with the plugins, three runs ended 21 ms after `start` without `error`. Once, while a Nix build loaded the machine, `speak()` didn't return for 11 minutes. Events don't say why speech failed, and the page can't tell whether it was heard. By WebKit's source, a build without Flite lists no voices and one without speech has no `speechSynthesis`; neither was run.
- **Packaging:** Adding `gst_all_1.gst-plugins-base` and `gst-plugins-good` to `desktopLibraries` in the [flake](../flake.nix) puts GStreamer's core, base and good plugin folders on `GST_PLUGIN_SYSTEM_PATH_1_0` in the dev shell, through GStreamer's setup hook, and in the release wrapper, through `wrapGAppsHook3`. Speech played through that dev shell. Base is already in the closure through WebKitGTK; good adds 18 paths and 27.9 MiB to 990.3 MiB. The release binary wasn't driven: its inspector is off.
- **Licences:** Flite has Carnegie Mellon's permissive licence (nixpkgs: BSD-4-Clause). GStreamer and its base and good plugins are LGPL-2.0-or-later, loaded at run time.
- **Speech Dispatcher:** Here a socket-activated systemd user service. A first connection started `speech-dispatcher -s -t 0`, which runs until stopped, and it wrote 61,000 lines at LogLevel 3 to `$XDG_RUNTIME_DIR/speech-dispatcher/log`. It offered espeak-ng in many languages, espeak-ng-mbrola without its voices, pico (6 voices) and flite. It is GPL-2.0-or-later, exists only where the host enables it, would receive the script over its socket and is shared with Orca. Not played.
- **Bundled engines,** by closure added to Tir's: espeak-ng (GPL-3.0-or-later) 45 paths and 789 MiB, 645 MiB of it MBROLA voices; Piper 1.8.0 (GPL-3.0-only) 187 paths and 3.86 GiB with Torch. Each needs its own process and playback. Not played.

Reading aloud uses WebKitGTK's speech (T227's choice): its voices already ship, the text stays in Tir, it needs no Rust, IPC or daemon, and it paused, resumed and stopped mid-line. Its costs are four dated English voices, no word positions, the queue stall and silent failure.

T228 drove [reading aloud](brief.md#reading-aloud) the same way through the dev shell with the plugins, with only loopback, wrapping `speechSynthesis.speak` in the page to log each utterance's events. `getVoices()` listed all four voices at its first call. Seven utterances of 5 to 215 characters each ended once, 0 to 2 ms before the next `speak()`; 5 characters took 0.85 s from `start` to `end` and 215 took 14.6 s. Aligned on the first Esc, the recording was silent through a 1.5 s pause and after Esc in the script, Esc in the bar, a draft switch, Projects, a comparison and closing, with speech between at −14 to −17 dBFS. Sound followed each pause, resume and stop about 0.2 s after the driver began sending its key, xdotool's start-up included. The utterance after a `cancel()` played: the 3 ms silent end came only after a stall. After closing no speech stream or web process remained. With `PULSE_SERVER` and `PIPEWIRE_REMOTE` pointing nowhere, `start` and then `end` 6 ms later came twice: the first `speak()` returned in 211 ms and the retry in 17 ms. Tir explained and typing went on. The minutes-long `speak()` T227 saw under load didn't recur in that run, and nothing in the page can interrupt it.

## Desktop stack

- **Closing:** Tauri's JS close listener can outlive a page reload, and JS `destroy` requires a capability Tir does not grant. Use the [Rust-side handshake](../src-tauri/src/closing.rs). With the native backup-open confirmation showing, GTK ignored the window manager's close request for the main window (Xvfb with Openbox, 2026-12-07). A session exit or kill can still interrupt it.
- **Threads:** Synchronous Tauri commands run on the GTK main thread, as [announcements](../src-tauri/src/accessibility.rs) need for widget access. Keep blocking pickers off that thread; plugin permissions govern JS commands, not native calls. An `async` command shares Tauri's runtime threads. [Waiting on backup](../src-tauri/src/lib.rs) can take minutes and belongs on `spawn_blocking`.
- **Dialogs:** rfd 0.17.2's GTK backend passes a message dialog's body to GTK as a printf format and every dialog string as a C string. Tir [doubles `%` in the body and shows NUL as U+FFFD](../src-tauri/src/dialogs/message.rs). A `Gtk-CRITICAL` during path entry did not prevent the picker completing; check the result.
- **Hyprland:** `wtype`'s named keys did not arrive in a GTK file dialog; use [sendKey](../tools/hyprland.ts). `hyprctl dispatch` exited 0 with only a warning when its window was gone, so `dispatch` accepts only `ok`.
- **Remote inspector:** WebKitGTK's inspector reaches the page only through `Target.sendMessageToTarget`, and answers in `Target.dispatchMessageFromTarget` events. `Runtime.evaluate` returns a promise only as a reference, to pass to `Runtime.awaitPromise`. While one connection is open, the next is not told the page's target, so close each before opening another.
- **PDF transfer:** Tauri's JSON IPC carries bytes as a list of numbers and the header must be ASCII. [Send raw bytes](../src/ui/ipc.ts) with the name percent-encoded in `tir-name`.
- **Images:** WebKitGTK reduces a large image without filtering it first. At a device pixel ratio of 1 a 1121 px cover drawn 72 px wide had jagged edges as a background, an `img`, with `image-rendering: high-quality` and on a canvas with high-quality smoothing (Xvfb, 2026-12-12). At 337 px thin lines suffered: the bridge cover's evenly weighted cables came out alternately dark and faint; drawn from a 674 px file they matched each other. Ship a file at about twice the drawn size.
- **Release:** WebKit's environment inspector is independent of Tauri's devtools flag. Keep the [wrapper](../flake.nix) unsetting `WEBKIT_INSPECTOR_SERVER` and `WEBKIT_INSPECTOR_HTTP_SERVER`. `crypto.getRandomValues`, used for project and draft identities, is available in the custom-protocol webview as well as on the development server.

## NixOS development shell

Rust's bundled LLD bypasses the Nix linker wrapper that records GTK and WebKit store paths. Without `-Clinker-features=-lld`, the app built but failed to find `libgdk-3.so.0` at launch. Even under Nix Node the prebuilt Tauri CLI binding needed `liblzma.so.5`. See [the shell hook](../flake.nix) for both workarounds and the GTK schemas needed for Wayland scaling and dialogs.
