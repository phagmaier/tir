# Tir: technical findings

Evidence that is expensive to reconstruct from code: platform, format, library, Git and WebKitGTK behaviour behind non-obvious code and rejected alternatives. Measurements apply to the component versions named. The full pre-cleanup record, with sources, hashes and run details, is `git show b9ef987:docs/findings.md`. See also [product limits and open verification](brief.md#known-limits-and-verification-gaps).

## Final Draft's default screenplay format

Tir's [element dimensions and grid](../src/core/format.ts) and [FDX settings](../src/core/fdx/format.ts) are inferred from [three published FDX files](#published-fdx-samples) (versions 1, 5 and 6) and [PDF measurements](#calibration). FDX records document settings, **not** proof of defaults or even of the authoring app.

The reference is US Letter, 12 pt Courier, ten characters and six rows per inch, with sentence breaks and dialogue continuations **across pages**, not scene continuations. Not all samples end page numbers with a period.

### FDX import structure

The root's `Content` contains typed `Paragraph` elements with `Text` runs. Dual dialogue uses a `DualDialogue` inside a paragraph. `ScriptNote` can be anchored among runs or unanchored; `RevisionID="0"` is unrevised. In [example files](https://github.com/NoJuanNobody/scriptcraft/blob/fce1d3c57a1964742d989d6488df638fc97f089d/docs/fdx-format.md), run `Style` appears to replace, not supplement, `FontSpec` style.

The published `TitlePage/Content` is positioned text, not named fields, so inferring fields is ambiguous; [Tir's own export](../src/core/fdx/write.ts) adds `TirTitleField`. The v1 and v5 samples use left/right indents of 1.00/7.50 in (1.25/−1.25 on right-aligned rows), not Tir's 1.50/7.50, but match Tir's `SpaceBefore`, `Spacing` and `Leading`. Expect [**title page indents**, not **title page spacing**](../src/core/fdx/read.test.ts), on nonblank rows even without deliberate customisation.

## Line widths

Final Draft breaks as if cells were about 7.08 pt wide, but prints at 7.2 pt. Action commonly fits 61 and dialogue 35. Breaks can follow a word hyphen, not an em dash; a hyphen can hang one cell past the width. These rules matched wraps in 6,874 of 6,888 single-page elements of the [calibration PDFs](#calibration). Some 36-character dialogue lines rich in narrow letters still differ; cue widths have few borderline examples.

## Pagination

The corpus shows 54 body rows. `(MORE)` can use the row below and a repeated cue the row above the next page's first line. With smart quotes on, Final Draft prints `(CONT’D)` with a curly apostrophe. Sentence splits typically leave at least two lines on each side; a parenthetical can precede `(MORE)`. No page started with a transition or ended with a heading. Shot keeps are less certain: Superman has probable shots just before page breaks ahead of headings. Long repeated cues, automatic `(CONT'D)` triggers and dual dialogue across pages lack matched examples.

## Dual dialogue

Left and right columns are 1.5–4.375 in and 4.625–7.5 in. Dialogue fits 29 cells; the cues are centred before adding automatic continuations. Parentheticals start 0.25 in into the column and fit about 23 cells, with few borderline samples. Tir uses 23 on the first line and 22 after the hanging indent.

## Calibration

With no files named, `mise run parity` reads the PDFs directly in the ignored `calibration/` folder, not its subfolders. The seven reference PDFs were exported from Final Draft 10–13 on US Letter without locked revisions: [A Real Pain](https://assets.debut.disney.com/documents/A%20REAL%20PAIN_Shooting%20Script%20FINAL%20copy.pdf), [After the Hunt](https://amazonmgmstudiosguilds.com/app/uploads/2025/08/After_The_Hunt_Screenplay_FIN.pdf), [Superman](https://www.superman.com/script/supermanscript.pdf), and `https://a24awards.com/assets/<name>-screenplay.pdf` with `Babygirl`, `Heretic`, `Queer` and `Sing-Sing`.

[The diagnostic](../tools/parity/compare.ts) compares the element and offset of each page's first script line. From page 1 only 270 of 722 page starts matched, because one shift moves every later page. Reseeding each page at Final Draft's start, 582 of 605 page ends matched. Use reseeding to isolate local differences, not to claim [page parity](brief.md#page-parity).

### Reading screenplay PDFs

Extraction cannot reliably distinguish split Action from two paragraphs, authored from layout breaks, or empty elements from spacing, so [Action reconstruction](../tools/parity/action-breaks.ts) uses Tir's own line and sentence cuts to choose between readings. Shots at page starts, images and custom templates add uncertainty. Read extraction warnings before changing layout to fit a PDF.

Final Draft prints a scene's `CONTINUED:` and `(CONTINUED)` in the margins, two rows outside the body. [Reconstruction](../tools/parity/rebuild.ts) keeps ambiguous `(CONT’D)` suffixes on new cues but skips a continued cue at the top after `(MORE)` or above the body.

For a direct comparison, use an FDX and PDF from the same revision, Final Draft version and template; take authored breaks from the FDX and compare every page start and the page count from page 1 without reseeding. Opening and editing Tir's FDX in Final Draft is a separate interoperability check.

## FDX interoperability

Compared with Story Architect (Starc) 0.8.4 and screenplay-tools 0.0.11. The results explain reader differences, not Final Draft behaviour. Starc's Open overwrote a disposable FDX with Fountain after a format prompt; its Import leaves the input unchanged.

### Published FDX samples

[ScriptSchedule v1](https://github.com/unclebob/ScriptSchedule/blob/f9bbe667cb4885bea8aea00e3ac4dabeccd75ee7/script.fdx), [Maginvox v5](https://github.com/cullvox/bluemetal/blob/6c368c41e80e5313a4cbe56229cf17fad921d870/Docs/Maginvox.fdx) and [azkript v6](https://github.com/darrenprx/azkript/blob/2e4072babb8fc3512b4283df8396c4f7f7fd50c7/examples/sample.fdx). Tir read every body element, including paragraphs without `Text`; it reads New Act as Action and reports the type as unsupported. Starc imported no titles, read General as Action, put spaces in empty runs, lost breaks and, even with `Type="DualDialogue"` on the wrapper, replaced nested dual paragraphs with one empty Action.

### Other readers

- Both kept all 1,970 elements of `featureScript(150)` ([fixtures](../src/core/fixtures/scripts.ts)) and both reduced `everyFormat`'s nested dual pair to one empty Action. Starc lost the title, centring, forced breaks, General, strikeout and custom sizes; screenplay-tools reads only the **first** `Text` of each paragraph and keeps no title, breaks, centring or emphasis. These losses do not justify flattening [Tir's styled runs, nested dialogue or breaks](../src/core/fdx/write.ts).
- Starc's **Correct text on page breaks** writes `(MORE)`, repeated `(CONT'D)` cues and split fragments into the FDX as ordinary paragraphs, indistinguishable from authored text; [Tir's reader](../src/core/fdx/read.ts) keeps them verbatim. Its [exporter](https://github.com/story-apps/starc/blob/1caa60f03b2f907ceaf3a9772b9f1596151eae10/src/corelib/business_layer/export/screenplay/screenplay_fdx_exporter.cpp) scales inches by 76, so its margins are not point values, and writes Fountain dual dialogue as serial speeches without a wrapper.
- Starc's pagination does not follow Final Draft even with its template fitted to Tir's edges: 53 body rows, `(MORE)` inside the body, and a 61-character Action wraps. On the calibration scripts it ran one to five pages longer than Final Draft; at the first page where Tir and Starc differed, Final Draft agreed with Tir in six of seven scripts.

## Courier Prime

Bundled OFL Courier Prime advances 1228/2048 em, about 7.195 pt at 12 pt; the engine's grid is 7.2 pt. Courier Final Draft is proprietary and not bundled. With ligatures the italic faces can collapse `fi`/`fl` into one cell. The [PDF writer](../src/core/pdf.ts) disables `liga` and compensates for the advance with character spacing. Check both pairs in the editor too; [script CSS](../src/ui/script.css) does not explicitly disable ligatures.

Advances match across the two bundled families, but coverage varies by face: Cyrillic Bold Italic lacks Ө/ө. Test the actual style and draw positions. A standalone combining comma below has zero advance; a pasted accent that composes into a supported glyph is not the same case. WebKit can fall back through the CSS font list, so fallback on screen is not proof of printable coverage.

The Cyrillic companion is Ivan Gladkikh's 2016 OFL release, bundled unmodified from the original workshop site's `courierprime.zip` (Wayback Machine, 2024-09-01); Story Architect's copies differ by a glyph in each face. Keep [the bundled notices](../src/ui/fonts/) with the fonts.

### Mixed-direction text

Probed with the [original fixture](../src/core/fixtures/mixed-direction.fountain): a pinned mono font gives unpointed Hebrew its cells, but needs paragraph bidi resolution and per-line visual reordering. PDF readers reordered wrapped numbers and Hebrew differently from stored text, and `/ActualText` alone did not fix extraction. Arabic `سلام` shaped to three glyphs and 21.67 pt rather than four cells and 28.8 pt, with vowel marks as positioned zero-advance glyphs whose offsets the PDF library's subset path ignores. A fallback font cannot fix ordering, shaping, extraction or caret mapping. To expand support, keep logical offsets, resolve visual runs per line, and measure shaped clusters before choosing breaks.

## Fountain

The [Fountain 1.1 syntax](https://fountain.io/syntax/) cannot directly express Shot and General types, forced dialogue/parentheticals, arbitrary speech breaks and centring, or an empty line inside a title field. Tir uses notes such as `[[tir:shot]]` for some distinctions; other apps may ignore them. Crossing or touching inline styles inside a word can fail to round-trip. Escaping must avoid accidentally opening `/*` or `[[`. An exactly two-space line can encode an empty line inside an element. See [how Tir checks for loss](architecture.md#fountain).

### Character cues and other readers

Compared on 43 original inputs with fountain-js 1.2.4, screenplain 0.12.0 and jouvence 0.4.2; Highland, Beat, Fade In and Final Draft were not covered.

- A lone `@MAYA` over Dialogue reads as Action in fountain-js and screenplain and is rejected by jouvence. Tir reads it as a cue, as the [reference parser's source](https://github.com/nyousefi/Fountain/blob/c09b65e9d4bf6cb1c672501f793b9b3f2becd452/Fountain/FastFountainParser.m) suggests (not run); its unforced cue rule would reject lowercase extensions other than `(cont'd)`.
- Plain `CUT TO:` over Dialogue disagreed across readers. Fountain-js misread multiline Action starting with `מאיה` and a top-of-file cue `TITLE: RAY`; `@CUT TO:`, `!מאיה` and `@TITLE: RAY` kept type and text in Tir, fountain-js and screenplain. Jouvence misreads plain `R2D2`, `TOMÁS`, `O’BRIEN` and dual cues.
- Markers are not a universal fix: fountain-js can retain `!` before leading spaces, and screenplain can read `@TITLE: RAY` as metadata if the Dialogue looks like a title field. Tir's [cue rules](brief.md#projects) produce `@מאיה`, untested elsewhere, and its loss check cannot detect disagreement with another reader.

### Clipboard fragments and other apps

In WebKitGTK 2.54 on X11, other clients receive `text/plain` and `UTF8_STRING`; Tir's private type is inside `org.webkitgtk.WebKit.custom-pasteboard-data`. A copied Transition fragment `cut to:` pastes inline within Tir, but after a text-only transfer or middle click `CUT TO:` becomes a Transition, since the parser cannot know the origin. Other lookalikes can also change type or shed a marker (`.38 revolver`, `!Stop`); adding a forcing marker to copied fragments would expose it in other apps.

## PDF libraries

Placement and text extraction are independent checks; the [PDF tests](../src/core/pdf.test.ts) use `unpdf` (pdf.js) for text and coordinates. `@cantoo/pdf-lib`'s `drawText` expands or strips control characters and can silently emit a missing glyph; `@cantoo/fontkit`'s accent handling at style boundaries can be wrong. Setting `font` on every `drawText` call duplicates page resources; switch only on face changes.

The library has no outline or page-label API, so Tir writes those dictionaries directly (PDF 1.7 §§12.3.3, 12.4.2). Keep subset names (six capitals and `+`, different for each subset in a file, §9.6.4) and Unicode maps valid.

## Spell check

With [SCOWL US English](../src/ui/dictionary/README_en_US.txt) (size 60, accents stripped), Tir and Hunspell 1.7.5 accepted all 109,922 enumerated words; 54 of 4.42 million candidate forms differed in case handling. This does not establish support for arbitrary Hunspell dictionaries. Keep the notice with the data.

[The bundled compound rules](../src/ui/dictionary/en_US.aff) build only ordinals such as `21st`, irrelevant when skipping words with digits. Tir finds words itself, so it ignores `WORDCHARS`. Two rounds of single edits grow quadratically, reaching about 100 ms at ten letters; that motivates [limiting the second round](../src/core/spelling.ts). Looking up repeated candidates costs less than remembering every string tried.

## Editor

Native WebKitGTK 2.54 with ProseMirror View 1.44. Chromium alone misses these cases; see [desktop checks](development.md#desktop-ui-checks).

### Placement and text

- CSS `zoom` drifts (22.6 px by page 121 at 110%) and sends clicks to the wrong lines; a top-left transform does not.
- Bare Xvfb at 100 DPI gives `devicePixelRatio` 1.0398 and drifts; at 96 DPI text still advances 10 CSS px instead of 9.6 until [unhinted XSettings](development.md#xvfb-placement-trial) give 9.594 px.
- Character boxes round to whole pixels: a cue centred at 262.8 px reads 262, and at 150% snapping shifts boxes about 1.2 px. `coordsAtPos` measures the font centred on the line, so its top is one unzoomed pixel above the engine's row top; a driver comparing caret boxes needs that slack.
- A tab off the paragraph's grid needs a separate span at `tab-size: 0` to consume one cell. CSS capitals expand `ß` to `SS`, shifting later text. `innerText` applies CSS capitals, omits generated breaks and includes a final line feed for ProseMirror's trailing break.
- A trailing line feed alone opens no row; a zero-width space after it does. At a page split [projection](../src/ui/projection.ts) shows only the last typed line break in discarded whitespace. Noneditable break widgets trapped Left. Emphasis and Find can split a grapheme across decorations.
- Media queries measure the window without its 12 px vertical scrollbar: `(max-width: 670px)` matches from a 682 px `innerWidth`. Docking Scenes from a media query oscillated, as docking added a horizontal scrollbar that brought the vertical one back. Use `innerWidth`, reserve the 12 px even without a scrollbar, and straddle a breakpoint 12 px up when measuring it.
- CSS anchor positioning works on fixed elements: `top: calc(anchor(--find-bar bottom, <fallback>) + 8px)` keeps the Load banner below the moving Find bar and takes the fallback while it is hidden.
- `vite build` flattens nested CSS, splitting a parent list around `:has()`, while the dev server serves it as written. When nesting under a selector list, inspect the built CSS: `mise exec -- pnpm exec vite build --outDir "$out"` with `out` an absolute temporary directory.
- A `white-space: nowrap` span after a space can overrun its line by a few pixels instead of wrapping, clipping its last letter; `<wbr>` before it doesn't help. As an inline block, flex or grid it wraps, but `-webkit-line-clamp: 2` then adds an ellipsis to complete two-line text, which only a picture shows; as an inline table it clips text longer than a line. No-break spaces with U+2060 beside punctuation wrap and clamp correctly. U+2060 is needed because a no-break space after a hyphen still allows a break.
- Scroll positions are whole pixels and `scrollBy` drops the fraction, so zoom anchoring from the position reached creeps; carry the exact target. Without focus in the script a zoom anchors on `coordsAtPos`, which at the end of a wrapped line measures the next line's start.

### Selection and input

Check the DOM selection and `document.activeElement` as well as ProseMirror state. Focus can restore the old selection and scroll despite `preventScroll`. At a line break the native endpoint disambiguates the caret's row; native Up/Down can skip a line across a page gap.

#### Gaps and invisible selections

- ProseMirror's double-click `getWordAt` can leave a collapsed depth-0 `TextSelection` outside text. Between elements WebKitGTK aimed `beforeinput` at the **next** element's start; below the last, at that element's end. With [normalisation](../src/ui/selection-reach.ts) only the root transaction holds the gap, and the DOM and later keys see [the preceding element's end](../src/ui/editor.test.ts).
- Shift+click, Shift+arrows and Shift+double-click move a gap endpoint into text via `TextSelection.between`; only code produces a range ending at a gap. Replacing the span from a text end to the following gap started a new element. Whole-script Select All gives a depth-0 `AllSelection`.
- A zero-width space selected alone paints no highlight. In a one-row Title textarea, `setSelectionRange` on the second line leaves `scrollTop` at 0; focus **after** setting the range, blurring an already focused field first. A private note's five rows and a long Go to number behave the same. See [title page](../src/ui/title-page.ts) and [field history](../src/ui/field-history.ts).

#### Keyboard focus

**Find beside Load:** opening and closing a native `<select>` by pointer in WebKitGTK sent `blur` and `focus` to the window. With an update waiting, that focus triggered [catch-up](architecture.md#incoming-work), replacing the clean draft and closing Find without choosing Load. Use an in-page menu for the search scope.

**A focused button does not isolate the script.** With a script selection and focus on a button, menu row or panel button, `keydown` and `keypress` go to the button but uncancelled native actions still reach the script: arrows, Home, End and Ctrl+A move the DOM caret, focus the script and close the Scenes overlay; page keys and Alt+Down scroll the window; typing, Backspace and Delete edit, and Ctrl+Backspace and Shift+Backspace also focus the script; Ctrl+V, Ctrl+X, Shift+Insert and Shift+Delete fire `paste` or `cut`; Ctrl+B and Ctrl+I send `formatBold`/`formatItalic` `beforeinput`. Undo, Redo and element keys do nothing: WebKit keeps undo steps for text typed in a field or composed in the script, but Ctrl+Z and Ctrl+Shift+Z don't run them, even in that field. Behind Projects `execCommand("undo")` used them up without changing the inert script or the closed title page. Nothing reaches the script before its first click, with a field selection, without a DOM selection or with inert pages. **Hiding the script with `visibility` isolates nothing.** While Projects only hid it, letters, Backspace, Ctrl+Backspace, paste, cut, Ctrl+B, Compose and dead keys reached it from the screen, its buttons, menu and backup panel, and the page body, though Delete and arrows did nothing; one Backspace left one empty element of 161. Modal dialogs and focus in a field did isolate it, as `inert` does. Cancelling `keydown` stops navigation; focusing the script during the button's `keydown` sends the native action there once. See [key routing](architecture.md#keys-and-redraws).

**Field undo:** without Tir handling the keys, Ctrl+Z, Ctrl+Shift+Z and Ctrl+Y left the typed text and caret unchanged in both filters, both Go to prompts, a private note, the repository address and every project, draft, character and library name field. Clicking Replace all left focus on its button, where Find's own Ctrl+Z reversed both replacements in one step, as it did after Enter.

**Modal dialogs:** navigation keys scroll the window behind buttons and a checkbox, even after Tab moves focus to the body, so [Dialog](../src/ui/dialog.ts) listens on the window. In a text field, Page Up/Down and Ctrl+Up/Down scroll without moving the caret; plain and shifted Up/Down move or extend to start/end.

**Bar fields:** in the Scenes filter and Find's field, Page Up/Down and Alt+↑/↓ scroll the window, keeping focus and the script's caret. Tir leaves these keys to the field.

#### Held keys

If a key's release goes to another window, WebKitGTK reports `repeat` on the next fresh press of that key too. Measured with Enter on `:77`, minimising Tir while it was down. Don't let a held-key rule swallow a press whose loss the writer would notice.

#### Dead keys and Compose

On a button a dead key or Compose reports `Dead` or `Compose`, key code 0, with no composition events. Later keys arrive bare even after focus moves to the script, and no event marks the sequence's end. In the script the same keys report `Unidentified`, 229 and composed. ProseMirror skips `handleKeyDown` during composition; 229 can precede native replacement of a cross-element selection. Shift+Tab reports `Unidentified` with `code` `Tab`; Shift+Enter keeps `Enter`.

[Desk](../src/ui/desk.ts) drops one typed key after a lost dead key, two after Compose and more only for [measured prefixes](../src/ui/compose-sequences.ts); a wrong prefix swallows the next letter. Of 186 two- and three-key prefixes of longer sequences in libX11 1.8.14's `en_US.UTF-8/Compose` under GTK 3.24.52, 165 kept the raw keys as preedit and extend the drop. Fourteen ended with nothing or only the last key (`- .`, `L L`); seven showed a character the next key could replace (`( c` shows ©, `( c )` types ⓒ, `( c x` types ©x). See [coverage limits](brief.md#known-limits-and-verification-gaps). **Remeasure after GTK updates** on the [trial display](development.md#extending-a-trial): focus the script, send `driver.key("Multi_key", ...keys)` per prefix, record whether `compositionend` arrived and the last `compositionupdate.data`, then press Escape.

In the script GTK consumes keys during composition. Backspace takes one key back (`Multi_key minus minus BackSpace minus minus` types —); with none left it ends composition without deleting. Escape, Return, Tab, Delete, Home, End, arrows, page keys, F6, F7 and Insert end composition without acting; after `dead_acute`, Escape, Return, Tab, Left, Home, Delete and F6 leave a bare `´`. Ctrl and Alt shortcuts, Ctrl+Z included, do nothing and composition continues. A second `Multi_key` ends it: `Multi_key Multi_key minus minus minus` types `---`.

**From a button** there is no visible preedit, so Tir mirrors that: Backspace takes back a dropped key or ends the sequence, and [cancellation keys](../src/ui/key-records.ts) end it without acting. Escape goes through [the newest taker](../src/ui/escape.ts) so it cancels the sequence before Find can close. Function keys, Insert and Ctrl/Alt shortcuts act and end the drop, since silently swallowing F6 or Ctrl+S would look like a lost key.

**In title fields** WebKitGTK sends `insertCompositionText` for the preedit, then `deleteCompositionText` and `compositionend` with empty data. With Compose, `"` and `u`, a further `Unidentified` keydown and ordinary `insertText` put in `ü`. A dead acute and `e` end the same way. Escape instead stops after `compositionend`. Over a selection the deletion has already removed the selected text. Keep the selection from `compositionstart` for [field undo](architecture.md#keys-and-redraws), not the caret just before `insertText`.

#### Holds and interrupted composition

Hold the script with `setWritable(false)`; inert regions alone are not enough.

- Making the script non-editable moves focus to the body, closing an open suggestion or spelling list; ProseMirror and the DOM keep the selection. Held, Ctrl+X still fires `cut` and Ctrl+V and Shift+Insert `paste` on the script. With the regions only inert, Ctrl+X during an export cut text onto the clipboard. Typing, element, format and undo keys, middle click and the format buttons send nothing. After the Rename dialog the DOM selection has left the script.
- ProseMirror holds Compose preedit as text: `Multi_key minus minus` makes the document `--`. A hold, like `blur()`, ends neither GTK's sequence nor WebKit's composition: no `compositionend`, `--` saves, and every later `keydown` reports `isComposing` until another composition ends and replaces the stale `--` where it was typed. Moving or removing the DOM selection, `blur` then `focus`, and `execCommand("insertText", false, "")` don't end it; a pointer click on another field does.
- Cause: WebKitGTK 2.54's UI process cancels a sequence when the focused element loses input-method state, on a button press or when the view loses focus, forgetting the preedit. The web process confirms only if the selection and composition are still editable, which a non-editable script is not; `blur()` with no element taking focus clears WebKit's selection.
- **Ending it:** before holding, focus `.script` (given `tabindex="-1"` for the moment), which keeps the selection and takes the input-method state, then focus the script again in the same task. `compositionend` with `--` arrives about 27 ms later while the script is still editable, and later keys act. Holding from inside the `keydown` of a third `minus` ends with empty data and the held script refuses the dash. `dead_acute` behaves the same.
- **Title fields:** making the title page inert brings no `compositionend`; the field keeps and saves `--` or `´`, and later keys act. Focus goes to the body and the caret falls back to where the sequence began, so release must restore focus and selection to the field that held them.

#### Control characters and paste

- At a caret Ctrl+C, Ctrl+X and Shift+Delete fire `copy` or `cut` twice; Ctrl+Insert once. Shift+Delete at a caret also sends `keypress` 127 and `beforeinput` `insertText` with U+007F.
- Alt+Delete and Alt+Shift+Delete send `keypress` 127, Alt+Backspace 8, Clear 11 and Linefeed 10, without `beforeinput`; across elements ProseMirror inserts the character itself. Both routes reach [the script's `handleTextInput`](../src/ui/clipboard.ts). Fields take U+007F from Shift+Delete but not the `keypress`-only characters.
- Paste and middle click deliver control characters to fields in cancelable `beforeinput` `insertFromPaste` data. When [filtering a paste](architecture.md#keys-and-redraws), preserve native line handling: a one-line input drops trailing breaks and turns each other break into a space, unlike `setRangeText`, which drops them all; a textarea uses line feeds, counting CR LF as one.
- Middle paste into the script sends `paste` with the regular clipboard, then cancelable `beforeinput` with PRIMARY, the only event carrying the selection. With `UTF8_STRING` alone (`xclip`'s default) rather than `text/plain;charset=utf-8`, events stop at `paste` and nothing goes in. See [text-only transfers](#clipboard-fragments-and-other-apps).

#### Selection paint and dragging

- Check painted pixels, not computed styles: opaque `::selection` `#535b76` painted as `#19213d` on dark paper. A background with transparency paints as given, hence [script.css](../src/ui/script.css)'s 99.8% mix.
- Selection hides a Custom Highlight's background but not its underline, which replaces the text's own and takes its offset and `text-decoration-skip-ink` from the text. Find matches hid spelling squiggles until `.misspelled::highlight(…)` restored them, and the underline broke at descenders until the script disabled skip-ink. Use colour, background colour and text decoration, not the [fallback](../src/ui/find.ts)'s box shadow or radius.
- During drag, selection can change and WebKitGTK can report Ctrl on a copy-only drop even for a move. Mouseup can reset the drop caret if ProseMirror's pointer gesture hasn't ended; redraw can detach the source before drag end.
- In a title field WebKitGTK sent `beforeinput` for `deleteByDrag`, then for `insertFromDrop` with the deletion already made, then both `input` events with the final text but not yet the final selection. Dragging `DEEP` in `DEEPBLUE` to the end selected just `E` by the drop, leaving `DEPBLUEDEEP`. Moving it to Credit left `DEPBLUE` in Title. Take undo from `dragstart` in the source and read the selection for redo in the next task, including in a different destination field.
- An element that captures the pointer also takes `:hover` and the release's `click` from what lies under the pointer. Once capture is released mid-press, as when Escape ends a [scene drag](../src/ui/scene-drag.ts), releasing over the pressed row clicks it, so the drag swallows that click.
- When a held button's release goes to a native message or comes while the window is hidden, WebKitGTK sends no `pointerup`, and the next press arrives as a `pointermove` with `button` 0 and no `pointerdown`, its click missing the pressed row. The press after that is normal. Focusing another window alone doesn't lose the release.
- With the primary button held, another button's press or release arrives as a `pointermove` with that `button` and correct `buttons`; released first, the primary button does too, then `click`. A right press also sends `contextmenu` to the capturing element. Unless prevented, WebKit's own menu opens there and takes the pointer: capture ends, moves report `buttons` 0 while the button is still down, and its release may never arrive. Capture also keeps a middle click from pasting into the script.
- ProseMirror cancels `mousedown` even in a non-editable view, which only draws its selection into a DOM selection it already owns. Its pointer reveal stops at the first fixed ancestor, so in a [version preview](../src/ui/paper.ts) it scrolls only the preview's root.
- WebKitGTK 2.54.2's native drag selection fails in the window and the preview alike: held at an edge it doesn't scroll, and its DOM selection runs out of the script to the window's end, so highlight and Copy disagree. [Drag selection](../src/ui/drag-selection.ts) keeps the selection in the script and scrolls the right root. In the preview the script takes the DOM selection before ProseMirror handles the press, and a focusable script (`tabindex="-1"`) keeps Tab order; focusing the preview's root instead sent Tab to Restore.
- With the primary button held over text, wheel events could arrive without scrolling; a gesture-scoped listener avoids the stall. In the [cross-page check](development.md#desktop-ui-checks), `===` in a plain-text copy is expected with [`?fixture=spike`](../src/ui/development.ts), where every later scene has a forced break.

#### Caret paint and blinking

Recorded from the screen, since `page.picture()` leaves the caret out: X11 at 60 frames a second with `ffmpeg-full`'s `x11grab` (nixpkgs' plain `ffmpeg` lacks it) and Hyprland with `grim`. Both showed the late caret. The causes come from the WebKitGTK 2.54.3 source.

- When only a paragraph's padding changes, the DOM selection doesn't, so WebKit goes on painting the caret at the old place until it blinks off, for up to half a second in these recordings, and shows it at the new one only when it next blinks on. Clearing the selection and setting it again in the same task makes WebKit place the caret again at its next rendering update. The caret and the element's text then move in the same frame, focus stays and one `selectionchange` follows. Forcing layout first makes no difference.
- A selection set by script takes effect after the blink has been serviced in the same rendering update. If the caret is due to blink off in that update, the blink takes up the new place first, WebKit no longer sees a move and doesn't restart the blink, and the caret comes back at the new place about 670 ms later. Key presses had to land within some 20 ms of the 1.2 s blink to show it. Redrawing the paragraph instead of resetting the selection did the same. Taking the selection away for a frame might avoid it, but a key pressed in that frame would have nowhere to go.

### Mutation checks

- In [projection](../src/ui/projection.ts), node identity alone found the changed elements in the cases tried. Rewrapping often changes several of `start`, `xIn`, `gapAbovePx` and `endBefore` together; dropping **all four** comparisons lost [parenthetical redraws outside the edit](../src/ui/projection.test.ts).
- Removing the sole empty Parenthetical still produced a default Action. A caret touching no element (“all centred” vacuously true) required a gap constructed in code.
- [Compare whole speeches](../src/ui/dual-dialogue.test.ts), not just cues. A saved break between cues prevented pairing; one below the second cue left them paired but the rest of that speech unpaired on the next page. A third marked speech after a pair can arrive by paste, deletion or import and stay unpaired with a clearable mark.

### Redraw and performance

- A flex column of non-shrinking paragraphs inside the editable root sped up page removal; grid cost twice as much. A native outline on the script or broad touch/wheel handlers caused whole-draft work. `document.body.offsetHeight` can skip a fixed-position subtree; the editor's own `getBoundingClientRect()` forces its layout.
- Direct typing and deletion avoid a second layout; restyling unchanged paragraphs before redraw allows one layout per edit. ProseMirror can reuse an equal paragraph at a new position and call `revealCaret` **inside** `updateState`, before the caller resumes.
- Mapping decorations through many steps is costly; creating a set costs work per element per decoration. Decoration changes alone can replace text nodes, detaching Find's static ranges. WebKit paints CSS Custom Highlights via the originating elements' rule, not just the root's.
- Updating the scene list in the edit frame added about 10 ms to a page-adding keystroke on 120 scenes. An `inert` sidebar added 12–16 ms to toggling focus mode compared with fading the bars and disabling pointer events.

### Focus and accessibility

- Pressing a disabled button's content fires `pointerdown` and `pointerup` but no `mousedown`, `mouseup` or `click`, yet takes focus from the editor. Cancelling `pointerdown` retains focus without losing enabled clicks.
- Tab to a button outside its scrolling list's view scrolls it in at the next rendering update, after `focusin`, microtasks and a zero timer; the list's `scroll` event comes before that frame's animation callbacks. Place what is anchored to a focused row after `afterNextPaint`, as the [scene preview](../src/ui/scene-preview.ts) does.
- A focused control stays `document.activeElement` in the task that hides it; focus reaches the body only at the next rendering update. To tell then whether focus is about to be lost, ask whether the focused element is visible.
- After a list scrolls or is laid out again under a resting pointer, WebKitGTK dispatches `pointermove` to the element now there, at the same `screenX` and `screenY`. A hover that opened on those would show over the page as typing scrolls Scenes. Compare with the last position seen anywhere in the window: one remembered over the list alone misses the moves made over a modal dialog.
- Hiding the docked Scenes pane by its button while one of its rows has focus leaves `document.activeElement` on the body, still there when the pane is shown again. Happy DOM keeps focus on the hidden row.
- `showModal()` focuses the first focusable or `autofocus` control; closing restores prior focus before `close` fires. Tab from the last control leaves the dialog for the page body, and a second Tab focuses the dialog itself.
- `aria-controls` and `aria-activedescendant` expose an external popup's selected option once it exists. A live region alone did not announce inline spelling in Orca 51.1. The [ATK notification](../src-tauri/src/accessibility.rs) uses `gint` politeness (1 for polite); gtk-rs 0.18 has no `AtkLive` binding.

### Typing baseline

Hyprland, WebKitGTK 2.54.2, 120-page `spike` at 100%: median ordinary typing took 16 ms to layout and 27 ms through frame and timer; page removal 18 and 30 ms; a zoom step 73 and 85 ms. Reference points for [same-machine comparisons](development.md#measuring-the-editor), not budgets. In one JavaScriptCore sample, Fountain lookbehind cost 8 ms against under 1 ms without it.

## Interface text sizes

Measured in WebKitGTK 2.54 on the [kit display](development.md#xvfb-placement-trial) with `--ui-scale` at `px / 13` and long project and draft names, bisecting the window width at 900 px high. A bar fails where a group overlaps another, passes the bar's padding or spills out of its box. Dark and Light give the same geometry. The [design system](design.md#interface-text) records the resulting rules.

| Window width, px, with / without scrollbar | 13 px | 14 px | 15 px | 16 px |
| --- | --- | --- | --- | --- |
| Labels drop at | 1179 / 1167 | 1235 / 1223 | 1291 / 1279 | 1367 / 1355 |
| Format folds at | 913 / 901 | 961 / 949 | 1011 / 999 | 1139 / 1127 |
| One row overflows at and below | 586 | 629 / 617 | 660 / 648 | 719 / 707 |
| Two rows overflow at and below | 380 / 368 | 399 / 387 | 419 / 407 | 454 / 442 |
| Footer with status label overflows at and below | 394 / 382 | 410 / 398 | 424 / 412 | 444 / 432 |
| The same with Go to scene open | 460 | 480 | 499 | 524 |

One row overflows sooner in writing than on the title page or while reading. Scenes docks at the chosen width plus 860 px at every size, since the paper doesn't scale.

14 and 15 px fit with the design system's rules; WebKitGTK didn't break the connect dialog's example address under `overflow-wrap: anywhere`, but `word-break: break-all` does. 16 px was refused for the reasons the design system gives: the second row is 65 px over at 390 px, and at 390 × 300 the bars take 150 px. The forced-break explanation already runs past a 390 px window at 13 px.

## Library on disk

Temporary files request mode `0600`; VFAT applies its mount permissions instead.

With `flock`, two independent opens of one directory inode contend for the same lock, even via another path or in the same process. Closing the last descriptor releases the lock even after a crash; [explicit unlock](../src-tauri/src/instance.rs) avoids waiting on a copy inherited during a concurrent fork.

On VFAT (Linux 7.3), case-only `rename` returns success without changing stored spelling; a two-hop rename changes it. Git keeps the old index spelling with `core.ignorecase=true`; setting it false alone stages both paths. The [stale index entry](../src-tauri/src/git/commit.rs) needs a case-folding volume to reproduce. `RENAME_NOREPLACE` can publish on VFAT, where hard links cannot. Btrfs supports `RENAME_EXCHANGE`. These were interruption and failure probes, not power-loss tests.

`renameat2` can return `EINVAL` for a flag the filesystem lacks; Tir also treats `ENOSYS` and `EOPNOTSUPP` as unsupported. For **library moves** without `RENAME_NOREPLACE`, a folder moves over an empty one Tir has just made, and a file moves once its new name is checked free, which is not atomic. [Export](architecture.md#writing-files) must never use that fallback.

Git checkout times are not edit times; see [draft listing](architecture.md#library-on-disk). Git can still write tracking refs and reflogs by path until a push finishes, even if the library directory moves.

Git 2.56:

- `merge-base --is-ancestor` exits 1 for a non-ancestor, 128 for an unknown commit or an unborn `HEAD`.
- `rev-parse -q --verify NAME^{commit}` exits 1 for an unknown commit, an unborn `HEAD` or a ref naming a missing object. Without `^{commit}` that last ref verifies, which is how Tir tells it from an absent ref. A loose ref file Git cannot parse reads as absent.
- `log -g` prints nothing and exits 0 for a missing, empty, unreadable or malformed reflog.
- `log --diff-merges=separate -- PATH` follows both parents of a merge that matches one of them, with or without `--full-history`; without `--diff-merges`, a merge shows no change of its own.

### Covers and earlier readers

Every Tir reads a project file whole or refuses it, so where a stored cover goes decides what an earlier Tir does with the project. [project-file.ts](../src/core/project-file.ts) read the manifests below as it stood at Tir 1.0.0 (`c09d093`), at `155b903`, the first to read format 2, and at `ef55d93`. Neither it nor [format.rs](../src-tauri/src/sync/format.rs) changed from there through M33. T262 made format 3 with a cover the one Tir writes on **Change cover…**.

| A manifest holding | Tir 1.0.0 | Later Tir, through M33 |
| --- | --- | --- |
| format 1 or 2 as written today | reads 1, calls 2 newer | reads both |
| `"cover"` in format 1 | damaged | damaged |
| `"cover"` in format 2 | newer | damaged |
| `"cover"` on a draft in format 2 | newer | damaged |
| format 3, with or without `"cover"` | newer | newer |

Damaged reads “The project file is damaged: the file has an unexpected field "cover".” Newer reads “This project was saved by a newer version of Tir (project format 3; this version reads format 2). Update Tir to open it.”

- **Refused, never dropped.** Projects lists a refused project as an unreadable entry with that reason and offers only Delete. Every manifest writer starts from a manifest it read, and incoming work writes a blob's bytes as they are, so an earlier Tir neither keeps an unknown field through a rewrite nor loses it.
- **Backup.** Rust's `Manifest::read` allows the same keys per format. It refuses an incoming tree holding such a manifest before applying anything and pauses, leaving local files as they were. Damaged says “Open the library on your other computer and save it again”, the wrong advice for a cover; newer says “Your other computer saved this library with a newer Tir. Update Tir on this computer to keep syncing.” The combination check refuses a planned manifest the same way. Recorded versions and move matching skip a manifest they can't read.
- **Readers of any version.** [tree.rs](../src-tauri/src/git/tree.rs)'s `ManifestOfAnyVersion`, which finds drafts a manifest names and the tree lacks, and [project.rs](../src-tauri/src/library/project.rs)'s `declared_format`, which guards deletion, take the format name, project name and draft files and ignore the rest.
- **Other carriers.** A file beside the manifest stays out of the backup: [ignore.rs](../src-tauri/src/git/ignore.rs) admits only `project.json` and drafts, and Tir refuses a tree holding anything else as not a Tir file. Settings never leave the machine. Readers take any text as an identity, but kept places, move matching and recorded versions follow it.
- **Writing.** `write_project` replaces a manifest against its exact old bytes without parsing it. `readData`, `writeProject` and `combineProject` name each field; the other project changes copy the project they were given.
- **A rename that stops half way.** A format 1 project whose folder moved while its manifest stayed unwritten takes the new folder's `legacy:` identity, so its cover, kept places and move matching follow the new folder.

## Draft history

The lookup [earlier versions](brief.md#earlier-versions) uses, implemented in [versions.rs](../src-tauri/src/git/versions.rs), and the Git 2.56 behaviour it rests on.

### Git behaviour

Paths are `:(glob)*/project.json` and `:(glob)*/drafts/*.tir`.

- `log --raw --no-renames -z` gives each commit's old and new blob IDs. Without `--no-renames` a move shows as `R100`.
- `--diff-merges=separate` prints no block for a parent the merge matches, and with a custom format nothing names a block's parent. `--diff-merges=first-parent` always diffs against the first parent.
- `diff-tree --stdin -r --raw --no-renames -z -- PATHS` reads `MERGE PARENT` lines and prints `MERGE` before each non-empty diff. Two lines for one merge would be ambiguous, so it suits two-parent merges, the only kind Tir makes.
- `--full-history --sparse` lists every commit with its real parents and path-limited diffs, streaming in Git's date order. `--topo-order` and `--date-order` read every commit first, and `--parents` diffs the whole history (1.3 s for 1,000 of 20,000 loose commits, against 83 ms). The 10,000-commit walk took under a second; one `diff-tree --stdin` for 3,333 merges took 0.25 s against about 4 ms per separate call.
- A whole walk of 20,000 loose commits took 2.5 s, beyond the [date](architecture.md#library-on-disk) query's 2 s budget.
- `cat-file --batch` and `--batch-check` print `ID missing` and exit 0; `cat-file blob` exits 128. A missing blob doesn't stop `log --raw`; a missing tree or commit in the walked range makes it exit 128 after printing some records.
- A `--depth` clone, made from a `file://` URL because a plain path ignores depth, passes the [local settings check](../src-tauri/src/git/config.rs). `log` shows its boundary commits, listed in `.git/shallow`, without parents; with `--root` their diff lists the whole tree.
- `.git/info/grafts` still applies under `GIT_NO_REPLACE_OBJECTS=1`. `GIT_GRAFT_FILE=/dev/null` disables it but prints a deprecation hint on every history command unless `advice.graftFileDeprecated=false`; the [runner](../src-tauri/src/git/runner.rs) sets both.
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

The probe histories (renames, the legacy upgrade, reused paths, merges, both computers making a project, copied folders, unrecorded changes, missing objects, shallow clones, grafts and the cap) are tests in [versions.rs](../src-tauri/src/git/versions.rs). On 20,000 commits with 11 folder renames, a cap of 30,000 listed 194 versions in 12 folders, complete, and the 10,000 cap's walk stays within the deadline.

### Fixtures

- Histories: `test_support`'s `initialised`, `recorded`, `commit_dated`, `edit`, `elsewhere`, `draft_fixture`, `manifest_by_id` and `manifest_by_path`. Folder renames need other names in the manifest JSON; `edit` writes only `First Draft.tir`.
- Merges: `laptop` with `connected_to_bare`, as `coverage.rs`'s `merged_on_the_laptop` does, `elsewhere` with `commit-tree -p`, or `Git::commit_both` for a combination with a conflict copy.
- Missing objects: delete the loose file under `.git/objects`. Shallow: `clone --depth` from the bare remote's `file://` URL. Grafts: write `.git/info/grafts`. Bound: a cap of a few commits. Failure: `failing_while` on `log`. Concurrency: hold Git with `wrapped` while saving.

## Annotation anchoring

prosemirror-model 1.25, -state 1.4 and -history 1.5, for [private annotations](brief.md#private-annotations). Three ways to keep a note on its text were compared:

- **Digests** of the note's two ends, found again in the changed texts ([`keptPlace` and `restoredPlace`](../src/core/places.ts)), as notes kept per machine would be. They detach when anything in the noted element or a repeated line's neighbour changes, and move a deleted note to identical text elsewhere.
- **Mapping** the ends through each transaction, as [Go back stops](../src/ui/jump.ts) are. It survives retyping the noted word but loses notes across Undo and a scene moved by cut and paste.
- **Marks** that are not inclusive and exclude no other mark, so notes overlap. They follow edits, Undo and a move as a slice, follow copied text onto both copies, and drop when all the noted text is typed over. Tir uses the `anchor` mark in [the schema](../src/ui/editor-model.ts).

Keeping the annotation list as a document attribute (`setDocAttribute`) made adding a bookmark take about 240 ms on the 2,280-element `spike` (prosemirror-view 1.44), since the root's `sameMarkup` fails and every paragraph's DOM is rebuilt. A step that makes a new document node with the same markup, as [the annotation list](../src/ui/annotation-list.ts) does, costs about as much as typing a letter.

Tir before draft format 2 calls a v1 draft with an extra top-level field damaged and a v2 draft newer, asking the writer to update; its Rust `valid_draft` accepts only format 1's keys. A higher version pauses backup as newer (`refuses_a_draft_or_project_saved_by_a_newer_tir` and `pauses_at_launch_when_github_has_moved_on` in `backup/tests.rs`).

## GitHub

GitHub's anonymous REST endpoint returns `200` and `private: false` for a public repo such as `/repos/git/git`. A private or missing repo can return `404`; rate limits and unexpected responses do not establish privacy. Anonymous Git transport is not equivalent: public HTTPS can demand credentials during unusual traffic. See [backup checks](architecture.md#backup) and [verification limits](brief.md#known-limits-and-verification-gaps).

libsoup's session timeout counts each I/O step separately and excludes name resolution, so [the anonymous API check](../src-tauri/src/github.rs) needs a timer over the whole request.

### Live backup trial

A debug build backed up to a disposable private GitHub repository over SSH, with a repository deploy key, and HTTPS, with a repository-scoped gh credential helper (Git 2.56, OpenSSH 10.6). Both connected, pushed edits, committed offline and caught up on the 30 s retry, loaded remote changes to open and offscreen drafts, pushed before exit and opened the backup in another instance. Both rejected public `git/git` without writing, and HTTPS without credentials refused without a prompt. Not covered: other credential managers, SSH agents, passphrase prompts, rate limits and mid-transfer disconnects.

Isolation pitfalls: overriding `HOME` alone does not isolate OpenSSH, and the host's `nscd` socket can still resolve names after cutting the trial namespace's network.

## Desktop stack

- **Closing:** Tauri's JS close listener can outlive a page reload, and JS `destroy` requires a capability Tir does not grant; use the [Rust-side handshake](../src-tauri/src/closing.rs). While the native backup-open confirmation shows, GTK ignores the window manager's close request for the main window; a session exit or kill can still interrupt it.
- **Blur as the page closes:** when a focused element becomes read-only or inert, WebKitGTK 2.54.3 blurs it in its next frame and queues a task about the blur. If the window's close is already waiting behind that frame, the task runs after the page has gone and `WebKitWebProcess` segfaults in `WebPage::windowAndWebPageAreFocused`. Tir's hold did this to the script and the title page. With a 108-scene script the frame after leaving an earlier version was slow enough; blocking that frame for 400 ms crashed closes from either place, but not from Find, the Scenes filter or Projects. Tir now [blurs first](../src/ui/handover.ts), so the task is queued ahead of the close, and none of these crashed. The draft was already saved each time.
- **Threads:** synchronous Tauri commands run on the GTK main thread, as [announcements](../src-tauri/src/accessibility.rs) need for widget access. Keep blocking pickers off that thread; plugin permissions govern JS commands, not native calls. An `async` command shares Tauri's runtime threads, so [waiting on backup](../src-tauri/src/lib.rs), which can take minutes, belongs on `spawn_blocking`.
- **Dialogs:** rfd 0.17's GTK backend passes a message dialog's body to GTK as a printf format and every string as a C string, so Tir [doubles `%` in the body and shows NUL as U+FFFD](../src-tauri/src/dialogs/message.rs). A `Gtk-CRITICAL` during path entry did not prevent the picker completing; check the result.
- **Hyprland:** `wtype`'s named keys don't arrive in a GTK file dialog; use [sendKey](../tools/hyprland.ts). `hyprctl dispatch` exits 0 with only a warning when its window is gone, so `dispatch` accepts only `ok`.
- **Remote inspector:** WebKitGTK's inspector reaches the page only through `Target.sendMessageToTarget` and answers in `Target.dispatchMessageFromTarget` events. `Runtime.evaluate` returns a promise only as a reference for `Runtime.awaitPromise`. While one connection is open the next is not told the page's target, so close each before opening another.
- **PDF transfer:** Tauri's JSON IPC carries bytes as a list of numbers and headers must be ASCII. [Send raw bytes](../src/ui/ipc.ts) with the name percent-encoded in `tir-name`.
- **Images:** WebKitGTK reduces a large image without filtering it first, however it is drawn, including `image-rendering: high-quality` and canvas smoothing. A 1121 px cover drawn 72 px wide had jagged edges; from 337 px, evenly weighted thin lines came out alternately dark and faint, and again from 674 px when drawn 232 px wide, but not from 508 px. Ship a file at about twice the drawn size.
- **Release:** WebKit's environment inspector is independent of Tauri's devtools flag; keep the [wrapper](../flake.nix) unsetting `WEBKIT_INSPECTOR_SERVER` and `WEBKIT_INSPECTOR_HTTP_SERVER`. `crypto.getRandomValues`, used for project and draft identities, is available in the custom-protocol webview as on the development server.

## NixOS development shell

Rust's bundled LLD bypasses the Nix linker wrapper that records GTK and WebKit store paths: without `-Clinker-features=-lld` the app built but failed to find `libgdk-3.so.0` at launch. Even under Nix Node the prebuilt Tauri CLI binding needed `liblzma.so.5`. See [the shell hook](../flake.nix) for both workarounds and the GTK schemas needed for Wayland scaling and dialogs.
