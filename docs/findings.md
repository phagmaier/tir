# Tir: technical findings

Evidence that is expensive to reconstruct from code. Read the affected section only. [Product limits and open verification](brief.md#known-limits-and-verification-gaps) are separate from these observations.

## Final Draft's default screenplay format

`ElementSettings`, `PageLayout` and `MoresAndContinueds` broadly agreed across three Final Draft FDX documents (file versions 1, 5 and 6: `unclebob/ScriptSchedule/script.fdx`, `cullvox/bluemetal/Docs/Maginvox.fdx`, `darrenprx/azkript/examples/sample.fdx`, read 2026-11-26). FDX stores settings per document: custom tabs, margins, spacing and styles are not evidence of defaults. The table is the reference used for Tir; widths are measured from the [PDF corpus](#calibration), not calculated from the printed cell.

| Element | Left (in) | Right (in) | Width (cells) | Space before (rows) | Alignment | Capitals | Return | Tab on blank |
| --- | ---: | ---: | ---: | ---: | --- | --- | --- | --- |
| Scene Heading | 1.50 | 7.50 | 61 | 2 | Left | Yes | Action | Action |
| Action | 1.50 | 7.50 | 61 | 1 | Left | No | Action | Character |
| Character | 3.50 | 7.25 | 38 | 1 | Left | Yes | Dialogue | Transition |
| Parenthetical | 3.00 (2.90 first) | 5.50 | 25 (26 first) | 0 | Left | No | Dialogue | Dialogue |
| Dialogue | 2.50 | 6.00 | 35 | 0 | Left | No | Action | Parenthetical |
| Transition | 5.50 | 7.10 | 16 | 1 | Right | Yes | Scene Heading | Scene Heading |
| Shot | 1.50 | 7.50 | 61 | 2 | Left | Yes | Action | — |
| General | 1.50 | 7.50 | 61 | 0 | Left | No | General | — |

The reference is US Letter with 1 in top and bottom margins, 0.5 in header/footer, 12 pt Courier, 10 characters and six rows per inch. Default sentence breaking and dialogue continuations are on; scene continuations are off. Page numbers generally end with a period; not all samples do.

### FDX import structure

Root `Content` contains typed `Paragraph` elements with `Text` runs. Dual dialogue uses a `DualDialogue` inside a paragraph. `ScriptNote` can be anchored among runs or unanchored; `RevisionID="0"` is unrevised. `TitlePage/Content` is positioned text, not named fields; Story Architect also uses `General` for title paragraphs and emits margin values that are not points. Final Draft run `Style` appears to replace, not supplement, `FontSpec` style; not tested in the app. Sources: [example-file comparison](https://github.com/NoJuanNobody/scriptcraft/blob/fce1d3c57a1964742d989d6488df638fc97f089d/docs/fdx-format.md) and [Story Architect exporter](https://github.com/story-apps/starc/blob/1caa60f03b2f907ceaf3a9772b9f1596151eae10/src/corelib/business_layer/export/screenplay/screenplay_fdx_exporter.cpp).

## Final Draft's keys

Final Draft's element shortcuts insert a new paragraph unless the current one is blank; Tir intentionally switches the current selection instead. In Final Draft, Tab after a named cue starts a parenthetical unless the character extension option is enabled; a blank cue goes to Transition. Windows Dual Dialogue uses Ctrl+Alt+D; alignment and Insert Page Break have no defaults. Source: Final Draft 13 Windows User Guide (Element Shortcuts, Tab Key, SmartType and Dual Dialogue) and Final Draft's keyboard shortcut tables, read 2026-11-26.

## Final Draft's SmartType

The bundled defaults derive from `<SmartType>` in `rsdoiel/fdx`'s `testdata/sample-01.fdx` (older document version 3); the Final Draft 13 tutorial additionally offers I/E. Its Tab workflow supplies a period and space after the scene intro and ` - ` before the time. Tir's extensions, prefixes and ranking are product choices, not a promise of identical SmartType behaviour. See [Autocomplete](brief.md#autocomplete).

## Line widths

Final Draft breaks as if cells were about 7.08 pt wide, but prints at 7.2 pt. Action commonly fits 61 and dialogue 35. Breaks can follow a word hyphen, not an em dash; a hyphen can hang one cell past the width. The inferred rules matched wraps in 6,874 of 6,888 single-page elements. Some 36-character dialogue lines rich in narrow letters still differ; cue widths have few borderline examples. Evidence: seven [calibration PDFs](#calibration), 2026-11-26.

## Pagination

The corpus shows 54 body rows. `(MORE)` can use the row below and a repeated cue takes the row above the next page's first line. Sentence splits typically leave at least two lines on each side; a parenthetical can precede `(MORE)`. No page in the comparison started with a transition or ended with a heading. Shot keeps are less certain: Superman has probable shots just before page breaks ahead of headings. Long repeated cues, automatic `(CONT'D)` triggers and dual dialogue crossing a page boundary need matched Final Draft examples. No dual dialogue block in the corpus crosses a page.

## Dual dialogue

Left and right columns are 1.5–4.375 in and 4.625–7.5 in. Dialogue fits 29 cells; the cues are centred before adding automatic continuations. Parentheticals start 0.25 in into the column and fit about 23 cells, with few borderline samples. Measured in Babygirl, After the Hunt, Queer, Heretic and The Fire Inside (dual rows only).

## Calibration

`mise run parity` uses ignored `calibration/` inputs; source scripts never enter Git. The working corpus is seven Final Draft 10–13 PDFs exported on a Mac on US Letter without locked revisions. Sources (retrieved 2026-11-26):

- [A Real Pain](https://assets.debut.disney.com/documents/A%20REAL%20PAIN_Shooting%20Script%20FINAL%20copy.pdf), [After the Hunt](https://amazonmgmstudiosguilds.com/app/uploads/2025/08/After_The_Hunt_Screenplay_FIN.pdf), and [Superman](https://www.superman.com/script/supermanscript.pdf).
- A24 awards PDFs: `https://a24awards.com/assets/<name>-screenplay.pdf`, with `Babygirl`, `Heretic`, `Queer` and `Sing-Sing`.

On 2026-11-29, 582 of 605 reseeded page ends matched after excluding ambiguous pages; from page 1 without reseeding, 270 of 722 page starts matched. The denominators differ. This diagnoses local layout mismatches; it does not establish [page parity](brief.md#page-parity).

### Reading screenplay PDFs

A PDF cannot distinguish a split action from two paragraphs at a page boundary, authored breaks from layout breaks, or an empty element from vertical spacing. A shot can look like action at the top of a page; image gaps and custom templates can make reconstruction misleading. Read the tool's extraction warnings; do not treat all mismatches as layout defects or pass a parity check on reseeded comparisons.

### Final Draft verification

If desktop Final Draft becomes available, use original fixtures and record the app version, template and settings for each check:

1. **Final Draft → Tir:** save FDX and export its matching PDF from Final Draft (default US Letter feature template, Normal spacing). Compare the first script line of every page from page 1 and the page count, without reseeding. Include a feature-length draft and focused cases for sentence splits, automatic/repeated cues, dual dialogue at a page break and borderline widths. Use the FDX to separate authored breaks from layout.
2. **Tir → Final Draft:** open and edit Tir's exported FDX. Check title fields, element types, emphasis, dual dialogue, explicit breaks and default layout settings. Tir reading its own export is not this check, and this check does not prove page parity.

## Title page conventions

Spec-script guides place the title in capitals about a third down, credit and authors below, optional source below that and contact at bottom left. Final Draft distinguishes spec scripts (no draft date) from assignments that may show one. Source: Final Draft's title-page articles, No Film School and StudioBinder guides, read 2026-11-26.

## Courier Prime

Bundled OFL Courier Prime advances 1228/2048 em, about 7.195 pt at 12 pt; the engine's grid is 7.2 pt. Disable `liga` in editor and PDF: the italic faces collapse fi/fl into one cell otherwise. Courier Final Draft is proprietary and not bundled. Advances match across the two bundled families, but glyph availability can differ by face, e.g. the Cyrillic Bold Italic lacks Ө/ө. Test the actual style and draw positions. A standalone combining comma below has zero advance; a pasted accent that composes into a supported glyph is not the same case. WebKit can fall back through the CSS font list; fallback on screen is not proof of printable coverage.

The Cyrillic companion is Ivan Gladkikh's 2016 OFL release, bundled as unmodified TrueType files. The original workshop site's `courierprime.zip` is in the Wayback Machine's 2024-09-01 snapshot (SHA-256 `353116b9f47e81c0eca7854bfbf02ef2fe4f73d1d5b93d4e788511c85ff552cd`); Story Architect's copies differ by a glyph in each face. Keep [the bundled notices](../src/ui/fonts/) with the fonts.

### Mixed-direction text

In a WebKitGTK and PDF probe with the [original fixture](../src/core/fixtures/mixed-direction.fountain) (2026-11-28), pinning a mono font supported the cells of unpointed Hebrew, but still needed paragraph bidi resolution and per-line visual reordering. PDF readers reordered wrapped numbers and Hebrew differently from stored text; `/ActualText` alone did not fix extraction. Arabic `سلام` shaped to three glyphs and 21.67 pt rather than four cells and 28.8 pt; vowel marks used positioned zero-advance glyphs. The PDF library's subset path reads glyph IDs but does not apply the shaper's offsets. Adding a fallback font cannot fix ordering, shaping, extraction or caret mapping. Keep logical offsets, resolve visual runs per line, and measure shaped clusters before choosing breaks if expanding support.

## Fountain

The [Fountain 1.1 syntax](https://fountain.io/syntax/) cannot directly express Shot and General types, forced dialogue/parentheticals, arbitrary speech breaks and centring, or an empty line inside a title field. Tir uses `[[tir:type]]` notes for some distinctions; other apps may ignore them. Crossing or touching inline styles inside a word can fail to round-trip. Escaping must avoid accidentally opening `/*` or `[[`. An exactly two-space line can encode an empty line inside an element. Use writer/readback coverage and the explicit loss report rather than assuming a textual round trip is lossless.

## PDF libraries

PDF placement and text extraction are independent checks; use `unpdf` (pdf.js) for both text and coordinates. `pdf-lib`'s `drawText` expands or strips control characters and can silently emit a missing glyph; fontkit's accent handling at style boundaries can be wrong. Tir preflights and sets text itself. Setting `font` on every `drawText` call duplicates page resources; use face changes. Bookmark and page-label dictionaries follow PDF 1.7 §§12.3.3 and 12.4.2. Keep subset names and Unicode maps valid for PDF readers.

## Spell check

The bundled dictionary is SCOWL US English Hunspell release `2026.02.25`, size 60, accents stripped. Keep its [notice](../src/ui/dictionary/README_en_US.txt) with the data. The small checker supports this dictionary's directives, not arbitrary Hunspell dictionaries. A same-file comparison with Hunspell 1.7.5 accepted all 109,922 enumerated words; 54 of 4.42 million candidate forms differed in case handling. Keep dictionary and suggestion work in the worker. Vite must not inline the small `.aff` file as a `data:` URL: the release CSP disallows that fetch. Keep `?url&no-inline` on both files.

## Editor

Native WebKitGTK 2.54 observations; Chromium alone misses these cases:

- Scroll the document, not an overflow container; keep the script frame in block flow. A flex **column of non-shrinking paragraphs inside** the editable root made page-removal layout faster. A native outline on the script or broad touch/wheel handlers introduce whole-draft work. Scale from the top left with a transform: CSS `zoom` drifted 22.6 px by page 121 at 110% and sent clicks to wrong lines.
- Native focus can restore the old selection and scroll despite `preventScroll`; focus before moving selection and restoring scroll. At a line break, use the native endpoint rather than position-derived coordinates; Up/Down across page gaps can skip a line. ProseMirror can reuse an equal paragraph at a new position, so reapply its geometry.
- A tab needs a separate span at `tab-size: 0` to consume exactly one cell off the paragraph's grid. Break/indent decorations must attach to one edge even when emphasis or Find splits a grapheme; noneditable break widgets trapped Left. A trailing line feed alone opens no row for a generated `(CONT'D)`; a zero-width space after it does.
- Mapping a decoration set through many edit steps scales poorly. For Find, paint passive matches with CSS Custom Highlights where available and keep an inline current match. WebKit paints ranges via the originating elements' highlight rule, not just the root. Batch Replace all text edits by element; rebuild decoration sets when mapping would be more expensive.
- Native middle paste fires `paste` with regular clipboard text; the subsequent cancelable `beforeinput` carries PRIMARY. Native drag can change selection and modifier state before drop; capture source and intent at drag start. Check dead keys and composition in the native window.
- WebKitGTK exposes an external popup's selected option through the editable root's `aria-controls` and `aria-activedescendant` once the option exists. A live region alone did not announce inline spelling in Orca 51.1; retain the ATK notification with the finding in the accessibility tree. See [desktop checks](architecture.md#desktop-ui-checks).

### Typing baseline

Isolated Hyprland/WebKitGTK 2.54.2 at 100% zoom with the 120-page spike, 2026-11-27–28: ordinary typing took 10–12 ms median to layout and 17–19 ms through a frame and timer; page removal after its fix took 19 ms layout and 26 ms through the frame and timer. Ordinary typing does not reliably fit a 60 Hz frame. These are reference points, not budgets. For a change use paired, short same-machine [probe runs](architecture.md#measuring-the-editor); force layout on the affected subtree (the body's height misses fixed subtrees). The inspector Timeline and Hyprland key event timestamps were unusable; the probes use `performance.now()`. At 150%, pixel snapping can move some measured boxes about 1.2 px; check hit-testing separately. Avoid lookbehind in hot Fountain code: in one script sample JavaScriptCore took 8 ms with it vs under 1 ms without it.

## Library on disk

Portable names avoid Windows reserved device names and trailing dots/spaces. The cap accounts for temporary suffixes below the filesystem's entry length. `flock` locks the directory inode, even via another path; an explicit unlock avoids a transient inherited descriptor delaying release during a concurrent fork. Git checkout times are not edit times; use history when available and fall back to file times when it is not.

On disposable VFAT (Linux 7.3.6), case-only `rename` returned success without changing stored spelling. A two-hop rename changes spelling, but a crash between hops must leave a valid manifest and reachable draft. Git on VFAT kept the old index spelling with `core.ignorecase=true`; setting it false alone staged both paths. Stage the stored spelling and remove the stale index entry without touching the worktree. `RENAME_NOREPLACE` can publish on VFAT, where hard links cannot. Btrfs supported `RENAME_EXCHANGE`; on a filesystem without it, a check followed by rename is not atomic against external changes. These were interruption/failure probes, not power-loss tests.

## GitHub

GitHub's anonymous REST endpoint returns `200` and `private: false` for a public repo (observed with `/repos/git/git`, 2026-11-29). A private or missing repo can return `404`; rate limits and unexpected responses do not establish privacy. Anonymous Git transport is not equivalent: public HTTPS can demand credentials during unusual traffic. The app's refusal and backup flows were tested separately against local bare repositories. See [Backup](architecture.md#backup).

## Desktop stack

Use the Rust-side close handshake. Tauri's JS close listener can outlive a page reload, and JS `destroy` requires a capability Tir does not grant. Invoke blocking GTK picker calls off the main thread; plugin permissions govern JS commands, not native calls. A test reporting `Gtk-CRITICAL` during path entry still completed the picker; observe the result. Release WebKit's environment inspector is independent of the Tauri devtools flag, so keep the wrapper unsetting both inspector variables.

## NixOS development shell

Rust's bundled LLD bypasses the Nix linker wrapper, which records GTK and WebKit store paths. Without `-Clinker-features=-lld`, the app built but failed to find `libgdk-3.so.0` at launch. Tauri's prebuilt Node CLI binding also needs `liblzma.so.5`; the shell supplies it even under Nix Node. The GTK schema path is needed for Wayland scaling and dialogs. Keep these in mind when changing Rust, Node or nixpkgs.
