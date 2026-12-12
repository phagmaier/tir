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

The reference is US Letter with 1 in top and bottom margins, 0.5 in header/footer, 12 pt Courier, 10 characters and six rows per inch. Sentence breaking and dialogue continuations **across pages** are on; scene continuations are off. Page numbers generally end with a period; not all samples do.

Record new evidence here before changing [layout settings](../src/core/format.ts) or their [FDX equivalents](../src/core/fdx/format.ts). The latter include the footer margin and distinguish a repeated cue at a page break from `AutomaticCharacterContinueds`, which Tir exports as `No`.

### FDX import structure

The root's `Content` contains typed `Paragraph` elements with `Text` runs. Dual dialogue uses a `DualDialogue` inside a paragraph. `ScriptNote` can be anchored among runs or unanchored; `RevisionID="0"` is unrevised. Final Draft run `Style` appears to replace, not supplement, `FontSpec` style; inferred from [example files](https://github.com/NoJuanNobody/scriptcraft/blob/fce1d3c57a1964742d989d6488df638fc97f089d/docs/fdx-format.md), not tested in Final Draft.

`TitlePage/Content` is positioned text, not named fields. The [Story Architect exporter](https://github.com/story-apps/starc/blob/1caa60f03b2f907ceaf3a9772b9f1596151eae10/src/corelib/business_layer/export/screenplay/screenplay_fdx_exporter.cpp) also uses `General` for title paragraphs and emits margin values that are not points.

Title rows in the published [v1 and v5 samples](#story-architect-084-t122-2026-12-12) have `LeftIndent="1.00" RightIndent="7.50"`, or 1.25 and -1.25 when right-aligned, so their centred rows sit around the paper's middle. Tir's rows are 1.50–7.50. An import from Final Draft can therefore report **title page indents** even if nobody changed them. Tir reports them once per file and ignores rows without text, which lose nothing visible (T146). It reports differing `SpaceBefore`, `Spacing` or `Leading` the same way, as **title page spacing** (T147). Those samples' title rows have Tir's values, so neither gets that warning.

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

On 2026-11-29, starting each page on Final Draft's first script line (reseeding), 582/605 page ends matched after ambiguity exclusions. Paginating from page 1 without reseeding, only 270/722 page starts matched. Use the first comparison to isolate local layout differences, not to claim [page parity](brief.md#page-parity).

### Reading screenplay PDFs

Extraction cannot distinguish split Action from two paragraphs, authored from layout breaks, or empty elements from spacing. Shots at page starts, images and custom templates muddy reconstruction. Final Draft prints a scene's `CONTINUED:` and `(CONTINUED)` in the margins, two rows outside the page's lines. The diagnostic retains ambiguous `(CONT’D)` suffixes on new cues but drops cues repeated at page breaks. Read extraction warnings before changing layout to fit a PDF.

### Final Draft verification

If desktop Final Draft becomes available, use original fixtures and record the app version, template and settings for each check:

1. **Final Draft → Tir:** save FDX and export its matching PDF from Final Draft (default US Letter feature template, Normal spacing). Compare the first script line of every page from page 1 and the page count, without reseeding. Include a feature-length draft and focused cases for sentence splits, automatic/repeated cues, dual dialogue at a page break and borderline widths. Use the FDX to separate authored breaks from layout.
2. **Tir → Final Draft:** open and edit Tir's exported FDX. Check title fields, element types, emphasis, dual dialogue, explicit breaks and default layout settings. Tir reading its own export is not this check, and this check does not prove page parity.

#### Story Architect 0.8.4 (T122, 2026-12-12)

**The plain feature survives; the formats are not interchangeable without loss.** Starc read every element of Tir's feature. It lost both voices of dual dialogue, title text and authored breaks. In the other direction, turn off **Correct text on page breaks** before exporting editable FDX from Starc: otherwise it writes pagination into the story. Tir missed a warning for title-page indents, fixed in T146. None of this verifies desktop Final Draft.

Trial: Tir `4d9208a`, Node 24.22.2, NixOS x86-64, installed Starc AppImage, embedded fonts, private Xvfb (1280×900, 96 DPI), Openbox, private D-Bus, `HOME`, temporary and XDG directories. Starc created `Story Apps/Story Architect.conf` under the trial config. Before and after, the sorted names, types, sizes, modification/change times and file hashes of the writer's `~/.config/Story Apps` hashed identically (`81c713b30ed5a0903cdd3c39833dae8c53f5d43f12030a4fce71193a4f84a8a3`).

**Use copies and Import documents, not Open.** Opening the disposable `salt.fdx` directly produced a format prompt and autosaved 301 bytes of Fountain over the XML. For the comparisons, used fresh copies, **Import documents → Screenplay → Import script text** only, including for Fountain. All six input hashes stayed unchanged. Compared the saved `.starc` SQLite `documents.content` XML (screenplay text and title, types 10104 and 10101) before export, not screenshots or a lossy round trip. Decoded Starc's escaped text, translated U+2028 to LF, restored the delimiters it removes from Parenthetical and merged adjacent spans of the same style. Compared ordered types, text and bold/italic/underline ranges.

**(a) Interchange.** [Tir's writer](../src/core/fdx/write.ts) emits separate `Text` runs for style changes, `Alignment="Center"` and `StartsNewPage="Yes"` on paragraphs and a `TitlePage` outside the body. Starc's `importScreenplays` reads direct `Content` children, their `Type` and direct `Text` siblings with run `Style`. It doesn't apply those placement attributes, title, `PageLayout` or `ElementSettings`. An unknown type falls back to Action. A present empty `Text` adds one space; no `Text` adds nothing. Observed:

- [Fixtures](../src/core/fixtures/scripts.ts): `featureScript(150)` with empty title, all 1,970 matched. `everyFormat` (Salt Line), 15 → 11. `<Paragraph><DualDialogue>…</DualDialogue></Paragraph>` became **one empty Action** instead of two cues, a parenthetical and two speeches. The separate empty Action became one space. General became Action; the centred ending lost centring, the second scene lost its break and the title document was empty. The hard lines and remaining emphasis survived.
- Nine-element probe: ordinary cue, parenthetical and speech survived, as did `A&B < "é" 'Ж' — Ω` and `ABCDEFGHIJKL` with half-open bold 0–4 and 6–10, italic 4–8, underline 5–11. Only the break before `End.` disappeared. A control changing page width to 6.50, top margin to 180, font size to 20 and adding `Style="Strikeout"` to `End.` stored strikeout 0–4. Starc exported A4, without the 20 pt setting or strikeout. The two LEE cues stayed bare.
- Published samples below are FDX inputs, not proof of which program authored them. [Tir's reader](../src/core/fdx/read.ts) joins all runs, keeps explicit breaks, expands the nested pair, flags its second cue and infers unlabelled title fields by position. Starc stored empty titles for all three. Only the v6 sample lacked a title in the XML.

| Input (pinned source) | Tir / Starc elements | Differences and Tir report |
| --- | ---: | --- |
| [ScriptSchedule v1](https://github.com/unclebob/ScriptSchedule/blob/f9bbe667cb4885bea8aea00e3ac4dabeccd75ee7/script.fdx) | 666 / 666 | Starc converted 11 General, inserted a space in 11 empty runs and lost seven breaks (20 paragraphs affected). Tir reported 171 scene numbers, title underline, continuations and header/footer. |
| [Maginvox v5](https://github.com/cullvox/bluemetal/blob/6c368c41e80e5313a4cbe56229cf17fad921d870/Docs/Maginvox.fdx) | 52 / 52 | Same body, including three paragraphs without `Text`. Both mapped New Act to Action. Tir reported that type, inherited bold, highlighting, Shot alignment and spacing, title underline and continuations. |
| [azkript v6](https://github.com/darrenprx/azkript/blob/2e4072babb8fc3512b4283df8396c4f7f7fd50c7/examples/sample.fdx) | 13 / 10 | Even with `Type="DualDialogue"` on the wrapper, Starc replaced four nested paragraphs with one empty Action. Both kept the italic run elsewhere. No Tir omissions. |

**Starc → Tir.** Used **Export screenplay → FDX**, text only except the title run. Starc writes version 1. Compared each direct paragraph and all its runs with `readFdx`, including the extra paragraphs below. No body type, text or supported emphasis disappeared. `writeLine` emits bold/italic/underline, not strikeout. The Fountain pair below exported as two serial speeches between empty General paragraphs, no wrapper or dual flag. Tir kept all eight paragraphs including the bold heading and reported General indents, spacing and page margins. There is no reliable way to recover dual intent or distinguish a generated cue from authored text here.

- Default `world_cp` (A4, Courier Prime), **Continue dialogue** off. With page-break correction on, the feature returned **2,086** paragraphs: 59 empty, 14 `(MORE)` and 14 repeated `(CONT'D)` cues typed Character, and 15 additional Action and 14 additional Dialogue fragments. `createDocument` passes the preferences to the corrector; `writeContent` walks the resulting blocks, including corrections. Tir reported General indents and spacing, page size and margins. With correction off: **1,970**, exact source match, only page size and margins reported.
- Starc's `writeSettings` scales inches by 76 and splits the result 2:1. A4 gave 47.874/23.937 for top/header; US Letter gave 50.6667/25.3333, not 72/36. These are not evidence for changing Tir's point values.
- Nine-element control with and without Starc's own title (opened Title page to initialise its template): same body, same size/margin warnings. All six nonempty lines survived as title, credit, author, source and two contact lines. Underline was reported. **Silent loss, fixed in T146:** title rows 20, 24, 27, 32, 55 and 56 had explicit `LeftIndent="0" RightIndent="7.44323"`. `readTitlePage` used alignment and grouping, not those indents; even a single such row without style or page settings returned an empty report. Field inference is still ambiguous.

**(b) Page starts, not a parity target.** Exported text-only PDFs (Qt 6.11.2; measured words with Poppler 26.11 `pdftotext -bbox`), correction on, Continue dialogue off. The settings pane wasn't visible on the private display. Set `components/screenplay/editor/correct-text-on-page-breaks` and `default-template` under the same prefix in the trial config between launches, using Starc's hex-encoded keys. Used the installed `us` (byte-identical to source), then a trial-local copy selected as default `tir`. Letter 612×792 pt, page margins L/T/R/B 38.1/25.4/25.4/25.4 mm, Courier Prime 12, single spacing, Dialogue 2.5–6 in, two blank rows before Scene Heading. Changes from stock, block margins relative to the page margins:

| Block | Stock → fitted | PDF evidence |
| --- | --- | --- |
| Scene Heading / Shot | bold → regular heading; one → two rows before Shot | Bold font disappeared from grid PDF; preceding baseline to Shot went from two to three rows. |
| Character | right inset 0 → 6.35 mm | 40 characters fit stock; fitted broke before character 38, which Tir fits. |
| Parenthetical | right inset 38.1 → 50.8 mm; half-page L/R 6.35 mm each | 29 interior characters fit stock, 25 on fitted first line. Contrary to the prediction, stock **does** hang the opening `(`: x=208.42 pt, text x=216.38. Starc draws delimiters outside the text; no independent first-line cell setting. |
| Transition | L/R 0/12.7 → 101.6/10.16 mm | 22-character transition on one line → two, right aligned. |

A 61-character Action (59 letters, space, letter) broke before the last word on both, unlike Tir; Dialogue fit 35. Matching physical edges doesn't set the cell budget. Single spacing measured 12.177 pt, **53** body rows (first word top 71.6, last 704.8), not 54. `fixed` 4.233333 mm measured 14.640 pt; Starc crashed during the 3.4699 trial before a PDF was saved. No exact 12 pt result. Kept single for the comparisons. No independent setting tested for Tir's hanging continuation rows or centred dual cues.

The separate Fountain `===` control printed Before and After on one page with no intervening element. `MAX` / `ZOE ^` produced native first/second-column markers and simultaneous printed lines. No explicit breaks in the page comparisons. In variable-length and 20-line controls Starc split both Action and speech after each of `. ! ? : ; …`, not the comma control. The shortest retained fragment was two lines. The source also requires a following character other than a straight quote; not a test of all punctuation contexts. `(MORE)` reached row 53 **inside** the body; the repeated cue used the first row of the next page. A one-line speech fragment before a separate parenthetical is possible (Heretic); the two-line test applies to splitting a paragraph.

Ran [rebuild](../tools/parity/rebuild.ts) on the seven PDFs above. Sent the same elements to Tir and, via `writeFdx`, to Starc, except scripts with dual cues went via `writeFountain`. From page 1, no reseeding. Located Starc's first body text in the reconstruction by unique uppercase letters/digits with following context (8–48 characters), skipping a cue repeated after `(MORE)`. Resolved five ambiguous starts by context: After the Hunt 1, 17 and 55 (opening stars, a carried `(MORE)` and a repeated heading), Babygirl 79 and Queer 100 (columns). Compared source positions, not complete line strings. **Fountain is a confounder:** for After the Hunt, Babygirl, Heretic and Queer the 5/13/2/1 dual cues gave 11/35/5/1 native splitter starts; line and type changes can precede pagination.

Pages and first differing starts are in **Final Draft / Tir / Starc** order. Starts are one-based source element plus zero-based character offset, excluding the title and repeated cue. Last column counts same-number starts matching Final Draft (**Tir / Starc**), not independent break tests.

| Input | Pages | First Tir–Starc difference | Cause at that boundary | Matches |
| --- | --- | --- | --- | --- |
| Feature | – / 121 / 124 | p2: – / 18+82 / 17 | Tir used rows 52–54 and `(MORE)` below; Starc moved the whole speech. Only starts 1, 3, 4, 5 agreed. | – |
| A Real Pain | 100 / 100 / 103 | p2: 21 / 21 / 19 | Same rows through 48. Cue plus four lines would need row 54; Starc moved the speech. | 69 / 1 |
| After the Hunt | 98 / 98 / 100 | p4: 58 / 65 / 63 | Element 60 wrapped to six lines instead of five; Starc moved the cue. Both already missed the PDF's p2 start (14 vs 24). | 1 / 1 |
| Babygirl | 90 / 90 / 92 | p2: 24+165 / 24+165 / 24 | Earlier Action wrapping and General → Action spacing left too little room to split the Action. | 74 / 2 |
| Heretic | 124 / 119 / 125 | p2: 25 / 25 / 23 | Fountain split a hard line into two Actions, adding a row; Starc put `(MORE)` before the parenthetical. | 25 / 4 |
| Queer | 102 / 101 / 104 | p2: 19+168 / 19+168 / 19+84 | Two available Action rows instead of three; earlier sentence cut. | 22 / 1 |
| Sing-Sing | 76 / 76 / 77 | p2: 16+93 / 16+93 / 16 | Only one row available after spacing; Starc kept the Action whole. | 67 / 1 |
| Superman | 132 / 132 / 135 | p2: 19 / 19 / 18+156 | A 61-character Action wrapped to two lines; the last Action then split. | 12 / 1 |

Final Draft agreed with Tir at six of those seven calibration boundaries, neither at the other. It agreed with Starc alone on Babygirl 6 and Heretic 71, 73 and 74. Later pages inherit earlier shifts. These are reconstructed inputs, not grounds to change [format.ts](../src/core/format.ts).

**(c) Independent parser.** Ran the MIT [screenplay-tools 0.0.11 Python FDX parser](https://github.com/wildwinter/screenplay-tools/blob/82cc8f39c15bb95f005cd4be0fe2fd4172b13206/python/src/screenplay_tools/fdx/parser.py) from source under Python 3.14.10 outside Tir, fresh `Parser().parse` per file. It reads only the **first** `Text` of each direct paragraph. Feature matched; Salt Line returned 11, its styled Action reduced to `The`, probe 9 with `ABCD` instead of `ABCDEFGHIJKL`. ScriptSchedule returned 666 but truncated 112 multi-run paragraphs; Maginvox 52 with three Shots as headings; azkript 10 with truncated dialogue. Both dual wrappers became empty Actions. No title entries, breaks, centring or emphasis; General and New Act became Action. Character extensions and parentheses are stored separately; spacing around extensions need not survive. These are parser limitations, not evidence that Tir should flatten its files.

**(d) Matched-pair search.** Searched Final Draft's [sample material](https://www.finaldraft.com/blog/10-screenplay-examples-you-can-learn-from), public script downloads, GitHub code (`FinalDraft extension:fdx`) and sibling PDFs, including all three sample repositories (no PDF there). Required the same text/revision, an identifiable Final Draft export and evidence of the ordinary US Letter feature template at Normal spacing. **No qualifying pair**; nothing added to `calibration/` or `mise run parity`.

- [Jumpcut's public corpus](https://github.com/SimonGZ/jumpcut/tree/f33f0549812220188bdbd2dcdde2643244e7f8c7/tests/fixtures/corpus/public): Big Fish, its numbered variant, Little Women and Mostly Genius have Final Draft 11 PDFs, but the FDX and embedded PDF fonts are Courier Prime, not Courier Final Draft.
- [The War Is Over](https://github.com/regosen/Phil-Ochs-screenplay/tree/1379263af2a6f1682679f54e9a7630dfcf2f2214): the tip changed the FDX without the PDF. Checked both PDF revisions. Final Draft 13, Letter, Normal, but both print outline material. The 47-page revision has 46 Outline 1 and 53 Summary paragraphs with Arial `HiddenText` defaults. Not a clean default screenplay comparison.
- [ScreenQt](https://github.com/jwitz544/screenqt/tree/00ac6a9ff840bfb489af3cfb247fd778a54d2586/qa/FinalDraftCompare) and [Sketches](https://github.com/ms-liz-zhang/Sketches/tree/31332ea98d9ccef5a8a6b4c0452c97ac67283e28): Microsoft Print to PDF doesn't establish the exporting app or settings. ScreenQt's FDX also declares a DOCTYPE, refused by design. Other candidates identified Word, Fade In, ReportLab, Method Storyteller, betterfountain/PDFKit or jsPDF, or lacked creator evidence.

<details>
<summary>T122 sources and input SHA-256</summary>

Starc 0.8.4, GPL-3.0, research only. Paths relative to the read-only `~/Code/starc-0.8.4/src/corelib/` (no Git metadata). The separate screenplay-tools `parser.py` linked above: `9623ed1ede245bc90d56af16228f9dba1ced3b7ed0e5d0729e7c9ea58ee7b3a6`.

```text
483e9bac0b76614f8387a5934c81e019fdb4191e35ff41ffb590e86c1623655c  business_layer/import/screenplay/screenplay_fdx_importer.cpp
2a9f35a86d100194c3632628f2cdda2a71aec72b226d7cdc592c438cb7a779e9  business_layer/export/screenplay/screenplay_fdx_exporter.cpp
098e98d5ee4ccb1bc972450109a0011e65bbdac60b8c12bb27567206300e0327  business_layer/export/screenplay/screenplay_exporter.cpp
efa3f7e32a7aeae2932fae671604eabfc1e82087fd8eefd78100a7ff20ec15e2  business_layer/export/screenplay/screenplay_pdf_exporter.cpp
2b86fce49da88dc579f1e6bdae29e8ed95f9d6254a8f2e7fa4a623dd257b9a40  business_layer/document/screenplay/text/screenplay_text_corrector.cpp
d6b7b92c5918aed21b6c1b88c9bb4a3299115326f849cecca1276ae2fc00205d  business_layer/import/abstract_fountain_importer.cpp
d362242b7d68479b814b8f57bffc732efdc901a13c43ad4e23f558eff49b8abe  business_layer/templates/templates_facade.cpp
b422518666f00dc803ced12148dea3df03099f3f54e77d627389c84de000d2b3  business_layer/templates/text_template.cpp
f1aa1f59e25c3d77e6d2a629225438d33651c2cdd1631ae0f7a14f8f363abe89  templates/screenplay/us
98592a4c5f0806d8024a1b6aafb6e8435933fd39e880c98d53e924f5873b46b2  data_layer/storage/settings_storage.cpp
ebe602ab6b3415eb8090a378045fb2605f4fc0fffb775fb5ef73f8a081f06a4d  data_layer/storage/settings_storage.h
```

Inputs to Starc. Public URLs for `script`, `Maginvox` and `sample` are in (a); the other files were generated locally. `feature`, `salt` and `probe` used `writeFdx` as described above; probe order was `INT. YARD - DAY`, the two test Actions, LEE, (softly), Café?, LEE, Again., End. `variant` is the layout/strikeout control. `grid` tested widths, `two` and `break` the Fountain routes. `punct`, `splits` and `speech` used numbered lines with repeated letters and a single delimiter per paragraph (eight, 14–17 and 20 lines respectively). A, After, Babygirl, Heretic, Queer, Sing and supermanscript are reconstructions, not published source files.

```text
253cfb919e4913c132c92abe5407fef97cd93fe1a9ea95e85abb01fbb2d3daa6  A.fdx
b2f49f169a42f3234171ee09904e86a72c113a827d24b60fa9229a84ef03a3be  After.fountain
9da662d85e3a5bfab544246f8b5c2ff6e00c933cde65d5e1b8810c71d5343ea8  Babygirl.fountain
b50b553e81e886037d32650ddc3755bab6d10465f412ffbc3f576fabcf1cdc90  Heretic.fountain
23a078485c2b6a131d781910a26630ec42d07e75f5068da0e0957636c6dcf2d8  Maginvox.fdx
329b7a3ec0663a714db56608dbd331d0e3c3e39fbc5cc5dbf4dea349e46e9344  Queer.fountain
b36a4758ca940d1f36be64d49fd206245dc17182d23c509d8f2d39c6d0ec91a4  Sing.fdx
8b64eeb585ee96e422fc60ed2e5d1b05e242fcbb184d15197083b59d424b7ad9  break.fountain
069aaccb16346a392ec2996c60bb8c7c88af6e4fb9b0203c8c45e6785b2e241e  feature.fdx
46e9dbd7a2a69c2516731fd50994cf2a23b9fa7ebab572718ae24eefa3d17b4d  grid.fdx
34711008ab3cb11f60983082b908fc1cde45e73af6ab15fb3e182855f436c6bb  probe.fdx
e3fa4127f06a7202c891478fe1acd63799da5f1bc7df09ea760ed76f80f714c9  punct.fdx
b99117d3f7da714d5b0dca82d266a13b0da32c5f430490dee6a303d50122fc36  salt.fdx
6264c68cbe59047f0c8f20a47e961de14e968db05569694fc6381a6e1ea0aa54  sample.fdx
a00715288c7020e5a546df90ce31fc11002d9a1ae609a722109a816fecfb105c  script.fdx
d10125afffa0cab9903b4a22c7912173aeaa2543b72f29f8691d148f319d34fb  speech.fdx
7a214eb65da3903f850a12d492772e6de7c6258b2cbd991fc35ed0974626bdef  splits.fdx
e990f46fe52dff474c64dc1b69b15d289f152c6040ec49a81bf5bc263b7a8029  supermanscript.fdx
1dbddeeb47eac7df283dd33f13a45e1ada554aac76d65be513130f56539b1332  two.fountain
4a035a8a317ee909206d07ff20774503024953126723eb72a71e4df7fa68d376  variant.fdx
```

Starc FDX read by Tir: A4 feature correction on/off, A4 variant plain/with title, US dual. The last file is the minimal title test, not an app export.

```text
8fa0310ca527eaba2c2db30df2423946c58011ac580bbe470ae75ef35f1c6119  dual.fdx
f93bd69fd34ce2c729b33957802e98bf7aca09bc34aac98435fa8934ced9697f  off.fdx
68e495885f1796ad4eb1d9decbb996e575cb23bf653b02f546c4c7110eacdc80  on.fdx
f062e87a60fd9c03c6524effa368ec9adf7e0273b5e340f4d1016b428d68611a  plain.fdx
5e28480cfcffc00bb1ae163f828b429ad42954ccfa31d664206275603abbfb14  title.fdx
afc6718d9313694c49022eb5b94773366aa82adbc01066680f2131691670e93f  single.fdx (T146 reduction)
```

Original PDFs ([URLs](#calibration)); fitted single-spaced template `799689e107a6e90c3d373b06c73f9fdb6e75e33e4f10f2ae3dcac908b80880be`. The two fixed-spacing trials were `2d4fc5163014c8ac72a1f5fd8e31126a464fd024d15be51f24ad40a8e57cdb51` and `f0f3b01933a25b1db28e4f424dbfff3383216bae815b7414754ad021b95f4c94` respectively.

```text
1af6c3efc71db14c20e7f02495d4dfffd7f8bb44a603d16d421273e2671d742d  A_REAL_PAIN_Shooting_Script_FINAL_copy.pdf
7c3632c1a997d38b0070f9cb4c85d8a9ada2aff2fa81f6c4df146ff9087ff806  After_The_Hunt_Screenplay_FIN.pdf
85363de18ff149fa41f9dace5e9fc5666354b4e533ada5326dcc949d73e41744  Babygirl-screenplay.pdf
49752052c314c457af8b723552cc4263821160a065e26ff0d48a84fc5d473053  Heretic-screenplay.pdf
c83f8f5f4d5cdcbc69f3272dc554e4dcdf05d983d01dcb421ef8cf994cd5769f  Queer-screenplay.pdf
2928f8ab4495c13fe76dc91408f1c7fa8c48307692bf333b86869cbc0d93ba40  Sing-Sing-screenplay.pdf
ae6aa341f89e90ae7ddee6b0ce3ba276751c6db72e12be421f1a89b7fc95bcd6  supermanscript.pdf
```

</details>

<details>
<summary>Rejected pair candidates: pinned FDX and PDF downloads and SHA-256</summary>

- [regosen/The War Is Over.fdx @ 3a6d7c5](https://raw.githubusercontent.com/regosen/Phil-Ochs-screenplay/3a6d7c53be82419cb2475333c2dd6c06595ed73a/The%20War%20Is%20Over.fdx) `879e18462ef8bebe4d6c66b4697857756875bfae332819d3ca3e2fe7acd5db78` · [PDF](https://raw.githubusercontent.com/regosen/Phil-Ochs-screenplay/3a6d7c53be82419cb2475333c2dd6c06595ed73a/The%20War%20Is%20Over.pdf) `45ce1814c3a4f3aab04522bdd45df4030e7d349a72210b83c349468e862e3b9c`
- [LazyBumFilmaker/Who you are.fdx @ 538e11b](https://raw.githubusercontent.com/LazyBumFilmaker/DaysOff/538e11b1e7c09c441201616e5b4933b6e80ddd65/Content/Creative%20Writing/Who%20you%20are.fdx) `df57f04fd19fd6bfcf567d432e9673c9846e3087bec2fae9202d0d16cccc1e79` · [PDF](https://raw.githubusercontent.com/LazyBumFilmaker/DaysOff/538e11b1e7c09c441201616e5b4933b6e80ddd65/Content/Creative%20Writing/Who%20you%20are.pdf) `6bd048c0ca73df3f9eafe449faca124172ff2acb80ae050c75b4733aafb689ec`
- [vilcans/Big-Fish.fdx @ ce77b42](https://raw.githubusercontent.com/vilcans/screenplain/ce77b428e47b5dfb4653928c62f956bc2be210b0/examples/Big-Fish.fdx) `41b50a957fde9e378710574d0009b72a31d83ecb17dd89c6aa9a1eda1826e3dd` · [PDF](https://raw.githubusercontent.com/vilcans/screenplain/ce77b428e47b5dfb4653928c62f956bc2be210b0/examples/Big-Fish.pdf) `dc40f054772572146270a5ed044f1f3742c32d3371a764c19fcb666b38c3df4e`
- [method-production-suite/field-station.fdx @ e51cf04](https://raw.githubusercontent.com/method-production-suite/method-storyteller/e51cf042fbd38292b611c61d2122f1381c10c0a2/examples/field-station.fdx) `8e1fb1a1986fa391b23bfe4b4d7ae2207de116924d9a5da8e7059299f79dc2f2` · [PDF](https://raw.githubusercontent.com/method-production-suite/method-storyteller/e51cf042fbd38292b611c61d2122f1381c10c0a2/examples/field-station.pdf) `ea5da5bf8c3b3ede5e73b55c52a60e100312b11c2d0bd391d5941d4a63bd3d56`
- [ms-liz-zhang/Close up magic.fdx @ 31332ea](https://raw.githubusercontent.com/ms-liz-zhang/Sketches/31332ea98d9ccef5a8a6b4c0452c97ac67283e28/Classes/In%20Sketch%20Mode/Close%20up%20magic.fdx) `59f51a1101fa396ae333607f0cf133e7e411bf2a70d2fdac72c87730e6b47499` · [PDF](https://raw.githubusercontent.com/ms-liz-zhang/Sketches/31332ea98d9ccef5a8a6b4c0452c97ac67283e28/Classes/In%20Sketch%20Mode/Liz%20Zhang%20-%20Close%20up%20magic.pdf) `9db6f175f4217510b2c3364b30215d47401e8a9c595e9a7792ef9125725675fc`
- [juliannevillecorrea/The Half Portion.fdx @ 9494cfe](https://raw.githubusercontent.com/juliannevillecorrea/scripts/9494cfe52b36813da6b1d6f1304d4158d4aa5e44/The%20Half%20Portion.fdx) `2092ebb49b592ae51410ac497dcd8d5f81eef2fee3c88189ef9317d36981eeff` · [PDF](https://raw.githubusercontent.com/juliannevillecorrea/scripts/9494cfe52b36813da6b1d6f1304d4158d4aa5e44/The%20Half%20Portion(MOTHER,FATAK,BILAL,+2).pdf) `f94ed8ef00cbf64407506daafa449dbfcc516a028ce790b1511854e6c3400ac5`
- [jwitz544/short.fdx @ 00ac6a9](https://raw.githubusercontent.com/jwitz544/screenqt/00ac6a9ff840bfb489af3cfb247fd778a54d2586/qa/FinalDraftCompare/short.fdx) `f0cd60a8892cc18325e44fe5265d88fe0175cb912a77680b4fc4db80a8b142d3` · [PDF](https://raw.githubusercontent.com/jwitz544/screenqt/00ac6a9ff840bfb489af3cfb247fd778a54d2586/qa/FinalDraftCompare/finaldraft-short.pdf) `e4bbe5fa2863123e5c24b45e01031349913269ecfef534b62eeef4fbcb08d389`
- [saikishorr/PRIME-TIME.fdx @ d05533b](https://raw.githubusercontent.com/saikishorr/screenplay/d05533be142cfe222f88487566d7193c2ba4b358/scripts/PRIME-TIME.fdx) `21148c31b1426b6d62d5a0571d9562722aa3ba57e410e32f9fd082c9344dafc7` · [PDF](https://raw.githubusercontent.com/saikishorr/screenplay/d05533be142cfe222f88487566d7193c2ba4b358/scripts/PRIME-TIME.pdf) `356596effb64dcac67b7d681a4796d4c580daddae840a1c5b0aa6eca124e6511`
- [ms-liz-zhang/Coffee.fdx @ 31332ea](https://raw.githubusercontent.com/ms-liz-zhang/Sketches/31332ea98d9ccef5a8a6b4c0452c97ac67283e28/Classes/Sketch%202/Coffee.fdx) `bf421c3d70664246b19ffc1b5cddc71b194bd538fcbd0fad641cb28f8e70bd5c` · [PDF](https://raw.githubusercontent.com/ms-liz-zhang/Sketches/31332ea98d9ccef5a8a6b4c0452c97ac67283e28/Classes/Sketch%202/Coffee.pdf) `8b711018bfae6ab5f1161eb14bcdd1a6f0969b9aae40229fff5e523dfba0b1ca`
- [badastro/photosynthesis-fresh-ground.fdx @ 617e2c2](https://raw.githubusercontent.com/badastro/photosynthesiscartoon.github.io/617e2c2ff3c8a8d347bac0ce4a0076ff0a36c96f/episodes/fresh-ground/photosynthesis-fresh-ground.fdx) `9946961bb2f11e15c875f89f6a86fb15ec28ffe16cc1aaf9e650cf89da507fe9` · [PDF](https://raw.githubusercontent.com/badastro/photosynthesiscartoon.github.io/617e2c2ff3c8a8d347bac0ce4a0076ff0a36c96f/episodes/fresh-ground/photosynthesis-fresh-ground.pdf) `cc01ec2b6fd35302276cefbdd9268da5499bf0fc480567ec4fa5e6f997a8df6a`
- [badastro/photosynthesis-greenlight.fdx @ 617e2c2](https://raw.githubusercontent.com/badastro/photosynthesiscartoon.github.io/617e2c2ff3c8a8d347bac0ce4a0076ff0a36c96f/episodes/greenlight/photosynthesis-greenlight.fdx) `52665b19197332b02fd1ad554e28b3a026422426650290bc496619d71c8fad66` · [PDF](https://raw.githubusercontent.com/badastro/photosynthesiscartoon.github.io/617e2c2ff3c8a8d347bac0ce4a0076ff0a36c96f/episodes/greenlight/photosynthesis-greenlight.pdf) `124ca493b4abafcfae632cdd2ee76b651e7c36cab6bfe15c0cf5aaf7590361e2`
- [SimonGZ/source.fdx @ f33f054](https://raw.githubusercontent.com/SimonGZ/jumpcut/f33f0549812220188bdbd2dcdde2643244e7f8c7/tests/fixtures/corpus/public/big-fish/source/source.fdx) `4b9269b70a433c8d15986c894d5be5689d0eb9aa9d9e1df6de8a492e9d6ae007` · [PDF](https://raw.githubusercontent.com/SimonGZ/jumpcut/f33f0549812220188bdbd2dcdde2643244e7f8c7/tests/fixtures/corpus/public/big-fish/source/source.pdf) `3d262d0f5f48f49048c960ae322f606fca230dea089de1523038ebc7fec50ff7`
- [SimonGZ/source.fdx @ f33f054](https://raw.githubusercontent.com/SimonGZ/jumpcut/f33f0549812220188bdbd2dcdde2643244e7f8c7/tests/fixtures/corpus/public/little-women/source/source.fdx) `823fd47b73a0ec73a7e6aadf26eba5edf89e31ee18e4d5c3bca5c5a9c2b175b0` · [PDF](https://raw.githubusercontent.com/SimonGZ/jumpcut/f33f0549812220188bdbd2dcdde2643244e7f8c7/tests/fixtures/corpus/public/little-women/source/source.pdf) `6ad19538b9faeae1a266f7e7acf785397d9dc328f9fa3123d24ba4fcaae85122`
- [method-production-suite/book.fdx @ 3909985](https://raw.githubusercontent.com/method-production-suite/method-reader/39099854d5af7ec33aaf28366e11c261a682a86c/rust/oracle/screenplay/book.fdx) `2d20bcee09bb051427aa57afef29aa11401598feea546cfaf243898be7d67eec` · [PDF](https://raw.githubusercontent.com/method-production-suite/method-reader/39099854d5af7ec33aaf28366e11c261a682a86c/tests/fixtures/screenplay.pdf) `2343af83c264ad33c4a9bf1b01289b9c22578925ef1cba97d5463507f92e673a`
- [SimonGZ/source.fdx @ f33f054](https://raw.githubusercontent.com/SimonGZ/jumpcut/f33f0549812220188bdbd2dcdde2643244e7f8c7/tests/fixtures/corpus/public/big-fish-scene-numbers/source/source.fdx) `c2c32fd9094e01632420aa4b4d12de5e06b39476519a07ebd94079f74398f11e` · [PDF](https://raw.githubusercontent.com/SimonGZ/jumpcut/f33f0549812220188bdbd2dcdde2643244e7f8c7/tests/fixtures/corpus/public/big-fish-scene-numbers/source/source.pdf) `9adab341cde27f9aaac319d066b3f13c9e5238331466fc24ec347022d1855364`
- [SimonGZ/source.fdx @ f33f054](https://raw.githubusercontent.com/SimonGZ/jumpcut/f33f0549812220188bdbd2dcdde2643244e7f8c7/tests/fixtures/corpus/public/mostly-genius/source/source.fdx) `c3e72174457e88bbce0368edbce51f41d99dea394c58a948ddea82dbaa1fd40c` · [PDF](https://raw.githubusercontent.com/SimonGZ/jumpcut/f33f0549812220188bdbd2dcdde2643244e7f8c7/tests/fixtures/corpus/public/mostly-genius/source/sanitized-source.pdf) `632336336f9860221ab33b3a144a0415933b8234c397564db6b45fc03190643e`
- [badastro/Photosynthesis.fdx @ 617e2c2](https://raw.githubusercontent.com/badastro/photosynthesiscartoon.github.io/617e2c2ff3c8a8d347bac0ce4a0076ff0a36c96f/film/Photosynthesis.fdx) `fa828b26e7c62ebee8ee33068f4c1efe5ac195ba5b83283cfd5fd453b0aec520` · [PDF](https://raw.githubusercontent.com/badastro/photosynthesiscartoon.github.io/617e2c2ff3c8a8d347bac0ce4a0076ff0a36c96f/film/Photosynthesis.pdf) `0e82fe121a23a9c6c6243302fd72a41587fa14fd4169d3d741421cecd9c4e958`
- [badastro/photosynthesis-picture-perfect.fdx @ 617e2c2](https://raw.githubusercontent.com/badastro/photosynthesiscartoon.github.io/617e2c2ff3c8a8d347bac0ce4a0076ff0a36c96f/episodes/picture-perfect/photosynthesis-picture-perfect.fdx) `208df64458fdafb6722ab10aa3bb753fa884f0e438e7a89a911e9f2843389e8f` · [PDF](https://raw.githubusercontent.com/badastro/photosynthesiscartoon.github.io/617e2c2ff3c8a8d347bac0ce4a0076ff0a36c96f/episodes/picture-perfect/photosynthesis-picture-perfect.pdf) `41301c28395de920281650c59f65f78ebe060d629ae3c3403f2a0dea64e4220e`
- [regosen/The War Is Over.fdx @ 1379263](https://raw.githubusercontent.com/regosen/Phil-Ochs-screenplay/1379263af2a6f1682679f54e9a7630dfcf2f2214/The%20War%20Is%20Over.fdx) `51eb8deab1fd5f953c3902f86575f4289863017e5b87de5152118ff38c6b3ebc` · [PDF](https://raw.githubusercontent.com/regosen/Phil-Ochs-screenplay/1379263af2a6f1682679f54e9a7630dfcf2f2214/The%20War%20Is%20Over.pdf) `45ce1814c3a4f3aab04522bdd45df4030e7d349a72210b83c349468e862e3b9c`
- [regosen/The War Is Over.fdx @ 7e5f248](https://raw.githubusercontent.com/regosen/Phil-Ochs-screenplay/7e5f2486f3c088173f45d86215420be412c42197/The%20War%20Is%20Over.fdx) `41df48e1038fb7f9815990d75bb05cc89d025e15082bbfa60bf26cc570dd1619` · [PDF](https://raw.githubusercontent.com/regosen/Phil-Ochs-screenplay/7e5f2486f3c088173f45d86215420be412c42197/The%20War%20Is%20Over.pdf) `b916bfe697808bb7f71b338897583ce34389733729bb954ebadf0d3bc30d5ca2`

</details>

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

Keep dictionary and suggestion work in the worker when available. Vite must not inline the small `.aff` file as a `data:` URL: the release CSP disallows that fetch. Keep `?url&no-inline` on both [dictionary imports](../src/ui/dictionary.ts).

SCOWL's compound rules build only ordinals such as `21st`, so the checker leaves words holding a digit unchecked and skips `COMPOUNDMIN` and `COMPOUNDRULE`; it finds words itself, so it skips `WORDCHARS`. Generating two rounds of single edits grows quadratically, to about a tenth of a second at ten letters. Tir tries the second round only up to that length and with fewer than three suggestions so far. This limit does not apply to comparing known names and words. Repeated candidates cost a lookup each, less than remembering every string tried.

## Editor

Native WebKitGTK 2.54 observations; Chromium alone misses these cases:

- Scroll the document, not an overflow container; keep the script frame in block flow. A flex **column of non-shrinking paragraphs inside** the editable root made page-removal layout faster. A native outline on the script or broad touch/wheel handlers introduce whole-draft work. Scale from the top left with a transform: CSS `zoom` drifted 22.6 px by page 121 at 110% and sent clicks to wrong lines.
- Bare Xvfb at 100 DPI gave `devicePixelRatio` 1.0398, drifting 47.29 CSS px vertically by page 120; a one-line draft passed. 96 DPI removed vertical drift, but text still advanced 10 CSS px instead of 9.6 until unhinted XSettings restored a 9.594 px advance. Use the [Xvfb launch](development.md#xvfb-placement-trial) before diagnosing placement.
- Native focus can restore the old selection and scroll despite `preventScroll`; focus before moving selection and restoring scroll. A command can set ProseMirror's selection correctly while WebKit leaves focus or the selection elsewhere, so a native check reads `document.activeElement` and `getSelection()`. At a line break, use the native endpoint rather than position-derived coordinates; Up/Down across page gaps can skip a line. ProseMirror can reuse an equal paragraph at a new position, so reapply its geometry.
- A tab needs a separate span at `tab-size: 0` to consume exactly one cell off the paragraph's grid. Break/indent decorations must attach to one edge even when emphasis or Find splits a grapheme; noneditable break widgets trapped Left. CSS capitals print `ß` as `SS` and push the rest of the line along, so the editor keeps such characters as typed.
- A trailing line feed alone opens no row; a zero-width space after it does. Where an element splits across pages, the editor shows only the last typed line break of the white space the engine drops there. Tir [positions generated cues separately](architecture.md#the-editor), without adding characters to the script.
- Mapping a decoration set through many edit steps scales poorly, and creating one costs time for each element times each decoration, so the editor patches its set after an edit. For Find, paint passive matches with CSS Custom Highlights where available and keep an inline current match. WebKit paints ranges via the originating elements' highlight rule, not just the root. ProseMirror replaces text nodes even for a change of decorations alone, which leaves static ranges on detached text: repaint them on each mutation of the editable root. Batch Replace all text edits by element; rebuild decoration sets when mapping would be more expensive.
- WebKit dispatches `copy` and `cut` for a collapsed selection. `TextSelection.eq` ignores the `SceneSelection` subclass, so normal clicks must explicitly clear a whole-scene selection even when the caret stays put. See the [remaining keyboard limit](brief.md#known-limits-and-verification-gaps).
- Native middle paste fires `paste` with regular clipboard text; the subsequent cancelable `beforeinput` carries PRIMARY. See [text-only transfers](#clipboard-fragments-and-other-apps).
- Register drag start after ProseMirror ends its pointer gesture or mouseup can reset the drop caret. Capture source and intent at drag start: selection can change and WebKitGTK can report Ctrl on a copy-only drop even for a move. Track drag end on the source itself: a redraw can detach it.
- Applying plain typing and deletion directly avoids a second layout and editing-state calculation in WebKit. Restyling unchanged paragraphs before ProseMirror redraws lets WebKit lay the script out once per edit: each layout that moves the rest of the script costs time for every paragraph it moves. Use the browser's deletion range and leave composition native.
- At a depth-0 `TextSelection` between elements, WebKitGTK 2.54.2 targets the start of the element **below** in `beforeinput`; below the last element it targets that element's end. Since T137 `selection-reach.ts` `caretInText` moves such a caret into text in an appended transaction, so ProseMirror writes the moved caret to the DOM and WebKit [types at the end of the element above](../src/ui/editor.test.ts). A dead key can report key code 229 before native composition replaces the selection; clear a cross-element selection then, before the text arrives. Check both cases in the native window.
- The depth-0 caret comes from ProseMirror View 1.44's double-click word selection (`getWordAt`), which returns a collapsed `TextSelection` where the click misses text. In the trial (2026-12-11) the moved caret, not the gap, reached the DOM and every key; the root transaction still carried the gap. Shift+click, Shift+arrows and Shift+double-click from it go through `TextSelection.between`, which moves the depth-0 end into text, so only code builds a selection with one end at a gap (T135).
- With the primary button held over editable text, WebKitGTK can deliver wheel events without scrolling the document. A wheel listener scoped to the selection gesture avoids that stall without adding a broad wheel listener to the mounted editor.
- WebKitGTK exposes an external popup's selected option through the editable root's `aria-controls` and `aria-activedescendant` once the option exists. A live region alone did not announce inline spelling in Orca 51.1; retain the ATK notification with the finding in the accessibility tree. gtk-rs 0.18 binds no `AtkLive`, so the `notification` signal takes its politeness as a `gint` (polite is 1). See [desktop checks](development.md#desktop-ui-checks).
- WebKitGTK reports character boxes on whole pixels: a cue centred at 262.8 px reads 262, and a zoomed box can round a whole pixel off. A tab or a fallback glyph off its cell misses by most of a cell, so a pixel's tolerance still shows it. `innerText` applies CSS capitals and leaves out line breaks drawn as generated content, but ends with a line feed for ProseMirror's trailing break.
- To force a layout of the script, read the editor's own `getBoundingClientRect`: `document.body.offsetHeight` may skip a fixed-position subtree.
- A caret's `coordsAtPos` box is its font's height centred on its line, not the line's box: the autocomplete popup and spelling menu find the line's top from that centre and the zoomed line height (`list-popup.ts` `lineAt`).
- Laying out the scene list in an edit's own frame made a page-adding keystroke about 10 ms slower on 120 scenes, since every later scene's page number can change. A grid gave the same row layout as flex at twice the cost.
- A press on a disabled button's content gets only `pointerdown` and `pointerup`, no `mousedown`, `mouseup` or `click`, and still moves focus out of the editor. Cancelling `pointerdown` keeps focus where it is, and on an enabled button `click` still follows.
- Focus mode fades the bars with `opacity` and `pointer-events` and leaves them focusable, so a bar holding focus shows again; making the sidebar `inert` instead made turning focus mode on or off 12 to 16 ms slower.
- `showModal()` focuses the dialog's first focusable control, or its `autofocus` one, and closing the dialog gives focus back to what had it before, before the `close` event fires.
- WebKitGTK reports Shift+Tab with `key` "Unidentified" (`code` "Tab", `keyCode` 9); Shift+Enter keeps `key` "Enter". Match editor keys by prosemirror-keymap's names (`keydownHandler`), which fall back to `keyCode`, not by `event.key`; outside the editor, as in the toolbar's fold menus, match Tab by `code`. `editor-harness.ts` reports Shift+Tab the same way.

### Typing baseline

Isolated Hyprland/WebKitGTK 2.54.2, 120-page `spike`, 100% zoom, 2026-12-12 (T139): median ordinary typing took 16 ms to layout and 27 ms through frame and timer; page removal took 18 and 30 ms; a zoom step 73 and 85 ms. Reference points, not budgets. [Pair short probes](development.md#measuring-the-editor) on the same machine; force layout on the affected subtree, not body height. At 150%, snapping can shift boxes by about 1.2 px; check hits separately. In one JavaScriptCore sample, Fountain lookbehind cost 8 ms versus under 1 ms without it.

## Library on disk

Generated names avoid Windows reserved device names and trailing dots/spaces. Leave room for temporary suffixes within the filesystem's entry length. Temporary files request mode `0600`; a filesystem without Unix modes, such as VFAT, applies its mount permissions instead.

With `flock`, two independent opens of one directory inode contend for the same lock, even via another path or in the same process. Closing the last descriptor releases the lock even after a crash; [explicit unlock](../src-tauri/src/instance.rs) avoids waiting on a copy inherited during a concurrent fork.

On disposable VFAT (Linux 7.3.6), case-only `rename` returned success without changing stored spelling. A two-hop rename changes spelling, but a crash between hops must leave a valid manifest and reachable draft. Git on VFAT kept the old index spelling with `core.ignorecase=true`; setting it false alone staged both paths. Stage the stored spelling and remove the stale index entry without touching the worktree. `RENAME_NOREPLACE` can publish on VFAT, where hard links cannot. Btrfs supported `RENAME_EXCHANGE`; on a filesystem without it, a check followed by rename is not atomic against external changes. These were interruption/failure probes, not power-loss tests.

`renameat2` can return `EINVAL` for a flag the filesystem lacks; Tir also treats `ENOSYS` (no such call) and `EOPNOTSUPP` as unsupported. For **library moves** without `RENAME_NOREPLACE`, a folder moves over an empty one Tir has just made, and a file moves once its new name is checked free, which is not atomic. [Export](architecture.md#writing-files) must never use that fallback.

Git checkout times are not edit times. For an unchanged draft with history, [draft dates](../src-tauri/src/git/dates.rs) take the earlier of the file's modification time and the last change's author time. A changed draft or one without usable history keeps its file time.

Git 2.56 observations:

- `merge-base --is-ancestor` exits 1 for a non-ancestor, 128 for an unknown commit or an unborn `HEAD`.
- `rev-parse -q --verify NAME^{commit}` exits 1 for an unknown commit, an unborn `HEAD` or a ref naming a missing object. Without `^{commit}`, that last ref verifies, which is how Tir tells it from an absent ref. A loose ref file Git cannot parse still reads as absent.
- `log -g` prints nothing and exits 0 for a missing, empty, unreadable or malformed reflog.
- `log --diff-merges=separate -- PATH` follows both parents of a merge that matches one of them, with or without `--full-history`; without `--diff-merges`, a merge shows no change of its own.

## GitHub

GitHub's anonymous REST endpoint returned `200` and `private: false` for the public repo `/repos/git/git` (2026-11-29). A private or missing repo can return `404`; rate limits and unexpected responses do not establish privacy. Anonymous Git transport is not equivalent: public HTTPS can demand credentials during unusual traffic. See [backup checks](architecture.md#backup) and [verification limits](brief.md#known-limits-and-verification-gaps).

libsoup's session timeout counts each I/O step on its own and does not cover resolving the name, so `github.rs` cancels the anonymous API request with a timer of its own over the whole request.

### Live backup trial

T123, 2026-12-12: the debug build at `b539beb` with Git 2.56.1, OpenSSH 10.6p2 and gh 2.106.1 against a disposable private repository, without `TIR_CONFIG_DIR`, so Tir used `Git::system` and the real API. No Tir defect found.

| Flow | SSH | HTTPS |
| --- | --- | --- |
| Public repository (`git/git`) | Refused as public, nothing written | The same, from the SSH trial without an HTTPS sign-in |
| No credentials | Not tried | Refused without a prompt; Git said "Unable to get password from user" |
| Connect | Empty repository, first push, **Backed up** | Library already holding the branch tip, **Backed up** |
| Edit, then **Back up now** | Pushed after reconnecting | Pushed |
| Network cut, edit, **Back up now** | Committed locally, "Offline, 1 waiting" | Committed locally, Offline |
| Reconnection | Backed up by itself at the 30 s retry | Backed up by itself at the 30 s retry |
| Another machine's push | Draft not on screen brought in; draft on screen through **Load** | Draft not on screen brought in |
| Close with changes pending | Pushed before exit | Pushed before exit |
| Open an existing backup from a second trial | Confirmed, restarted, same files, no staging folder left | Not tried |

- **Isolation:** trial `HOME` and `XDG_*` folders, in a user, mount and network namespace with empty folders over the writer's `.ssh`, Git and gh settings, Tir settings and library. Tir's settings file appeared in the trial before connecting. All 2,512 entries in the writer's library and Tir's settings, data and cache folders kept their sizes and times.
- **SSH sign-in:** a deploy key for that repository alone, through an `ssh` wrapper first on `PATH` passing `-F`, `IdentityAgent=none` and `IdentitiesOnly=yes`, since OpenSSH ignores `HOME`; `ssh -v` offered no other key.
- **HTTPS sign-in:** `gh auth git-credential` with the writer's keyring sign-in (their choice, 2026-12-12), through a helper that answered only for that repository. Its log shows no other request from Tir, and Tir ran no `ssh`.
- **Cutting the network:** `pasta` (nixpkgs `passt`) connected the namespace, so taking its interface down cut off Tir alone. The host's `nscd` socket must be hidden too, or names still resolve.
- **Still unverified:** Git Credential Manager, SSH agents and keys with a passphrase, GitHub's rate limit and a connection lost during a transfer.

## Desktop stack

- **Closing:** Tauri's JS close listener can outlive a page reload, and JS `destroy` requires a capability Tir does not grant. Use the [Rust-side handshake](../src-tauri/src/closing.rs). With the native backup-open confirmation showing, GTK ignored the window manager's close request for the main window (Xvfb with Openbox, 2026-12-07). A session exit or kill can still interrupt it.
- **Threads:** A synchronous Tauri command runs on the GTK main thread, as `announce_spelling` needs for widget access. Invoke blocking picker calls off that thread; plugin permissions govern JS commands, not native calls. An `async` command shares Tauri's runtime threads, so backup work that may wait minutes for GitHub goes to `spawn_blocking`.
- **Dialogs:** rfd 0.17.2's GTK backend passes a message dialog's body to GTK as a printf format and every dialog string as a C string. Tir [doubles `%` in the body and shows NUL as U+FFFD](../src-tauri/src/dialogs/message.rs). A `Gtk-CRITICAL` during path entry did not prevent the picker completing; check the result. On Hyprland, `wtype`'s named keys did not arrive in a GTK file dialog; use `tools/hyprland.ts` `sendKey`. `hyprctl dispatch` exits 0 with only a warning when its window is gone, so `dispatch` there takes nothing but `ok` as done.
- **Remote inspector:** WebKitGTK's inspector reaches the page only through `Target.sendMessageToTarget`, and answers in `Target.dispatchMessageFromTarget` events. `Runtime.evaluate` returns a promise only as a reference, to pass to `Runtime.awaitPromise`. While one connection is open, the next is not told the page's target, so close each before opening another.
- **PDF transfer:** Tauri's JSON IPC carries bytes as a list of numbers and the header must be ASCII. `exportPdf` sends the PDF as the raw request body and its name percent-encoded in `tir-name`.
- **Release:** WebKit's environment inspector is independent of Tauri's devtools flag. Keep the [wrapper](../flake.nix) unsetting `WEBKIT_INSPECTOR_SERVER` and `WEBKIT_INSPECTOR_HTTP_SERVER`. `crypto.getRandomValues`, used for project and draft identities, is available in the custom-protocol webview as well as on the development server.

## NixOS development shell

Rust's bundled LLD bypasses the Nix linker wrapper, which records GTK and WebKit store paths. Without `-Clinker-features=-lld`, the app built but failed to find `libgdk-3.so.0` at launch. Tauri's prebuilt Node CLI binding also needs `liblzma.so.5`; the shell supplies it even under Nix Node. The GTK schema path is needed for Wayland scaling and dialogs. Keep these in mind when changing Rust, Node or nixpkgs.
