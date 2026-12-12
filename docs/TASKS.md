# Tasks: Tir code quality

Rules: [refactoring](refactoring.md).

## Status

- Next: T153
- Last done: T123 (`931877f`)
- Last review: `a736aa8`
- The first scheduled [Nightly](development.md#continuous-integration) passed at `06d8dc7` (started 04:18 UTC on 2026-12-12, not 11:23: GitHub runs schedules late). That commit predates T145, so check the next one: it is the first to run the Rust tests with T145's `TempDir` on GitHub's runner, which uses `$XDG_RUNTIME_DIR` only if that is a folder. If tests fail creating `tir-test-*` folders there, set `TIR_TEST_DIR` in `nightly.yml`.
- Outside Tir: the writer will delete T123's disposable repository `tir-t123-trial` on GitHub; its deploy key is already removed.
- Outside Tir: the writer will switch Hermes's `tir.url` to `github:phagmaier/tir/stable` in Hermes.

## Checked, don't redo

### Editor

- `commands.ts` treats a lone parenthesis as typed text for Tab and Backspace; `selection-reach.ts` treats it as blank for paste.
- After Select All on a scene of one empty heading, Ctrl+4 leaves the caret between the new parentheses, as on any empty element, rather than a whole-element selection: the writer's choice (2026-12-11), in the brief's scene-focus limit and `scene-focus.test.ts`. A non-empty Select All stays whole through any type change.
- `key-records.ts` `pressed` matches exact modifiers and any letter case; a record's `shifted` character (Ctrl++, Ctrl+?) counts with or without Shift. "Close · Esc", the popups' hint lines and the autocomplete and spelling keymaps keep their own key names (T125): escape.ts offers Esc with any modifier, the hints abbreviate the arrows, and autocomplete runs different commands for Enter and Tab, so no record would share their binding.
- `selection-reach.ts` `caretInText` moves a caret at a gap into text, so no key handler or input path sees one (the writer's choice, 2026-12-11). Only code builds a selection with one end at a gap ([findings](findings.md#editor)); typing over one that covers no text, such as from an element's text end to the gap after it, starts a new element of that type there rather than continuing it. For remapped Select All, `scene-focus.ts` `sceneSelectionWhileWhole` checks whether the whole scene is still selected.
- A third marked speech in a row can come from paste, deletion or either reader. Layout and PDF treat it as unpaired. **Dual dialogue** stays pressed there and on the preceding speech so the shortcut can clear the mark. Page break still applies.
- `dual-dialogue.ts` looks past forced breaks to refuse a command and runs on each keystroke; don't replace its local checks with `format.ts`'s whole-script functions. `dual-dialogue.test.ts` compares against pagination.
- `editor-model.ts` must preserve spans ending inside surrogate pairs; the writers' `characterStyles` uses the first unit instead.
- ProseMirror View 1.44 skips `handleKeyDown` during composition. The autocomplete popup needs no second guard. WebKitGTK on the tested desktop doesn't take ProseMirror's iOS path.
- Keep the toolbar caches separate: history availability, pressed element and formatting state invalidate at different times. `fitTopBar` already zeros the margin before each fold measurement.
- Projection mutations: the node comparison finds changed elements even without widening to touched steps. `sameLaterLines` checks overlap because rewrapping changes several coordinates together; removing all four loses parenthetical redraws. Read decoration attributes through their spec.
- Other expected mutation survivors: removing the only empty parenthetical gets a default Action anyway; an existing break can't split paired speech; `scene-focus.ts` `changesOutside` sees single-step insertions at scene edges.
- `viewport.ts` `scriptFloor` reads `#statusbar` and the body's `focus` class from the DOM on each call: the autocomplete and spelling menus are state plugins with no path to the `Viewport`, so the floor is not injected through `setCovered` (T129).
- `===` in text pasted outside Tir is Fountain's forced page break, as the brief's plain-Fountain copy requires (`fountain/write.ts`); automatic breaks are never copied. `?fixture=spike` forces one before every scene after the first, so a several-page copy from it holds one per page (T064, 2026-12-11).
- The writer's [cross-page selection check](development.md#desktop-ui-checks) passed at `a736aa8` on the desktop (Hyprland, isolated `?fixture=spike`, 2026-12-12), as at T064's baseline and after T064 (M10 review).
- `scene-focus.ts` `SceneSelection.map` checks `deletedAcross` only when empty. A whole-scene selection becomes an empty one on the next scene's empty heading only through a deletion that sets no selection, which only code makes: Cut, Backspace, Delete, typing and paste set theirs, and undo goes through `SceneBookmark` (M10 review).
- `commands.ts` `allCentred` and `toggleCentred` read a selection touching no element as all centred: only a code-built caret at a gap touches none (T059, T137). `togglePageBreak` and `hasPageBreak` keep their depth-0 checks for Select All's `AllSelection` outside scene focus, which `commands.test.ts`'s whole-script tests pin.
- `drag-selection.test.ts` keeps its 800×600 `SMALL_WINDOW` and its own editor mount rather than `laidOutEditor`: its pointer, cover and wheel numbers are set against that window, and it needs `posAtCoords` hits, frame stubs and a `scrollBy` that stops at 0. Its Esc in "none once the editor is destroyed" only probes for a drag that must not exist, so ignoring Esc survives there (T140).
- `list-popup.ts`'s `label` names the hidden spelling list, which `spelling-menu.test.ts` pins. `clipping-edits.ts` `paste` and `cut` answer ProseMirror's dry run, as every command does; `scene-focus.test.ts` asks `cut`'s. `dual-dialogue.test.ts` pins its sweep's marked and cleared counts so a fixture change that stops reaching either shows (M10 review).

### Core and interface

- Fountain: `tokenise` carries a note-only line's omissions to the next line without a column. `LineScanner.next` keeps a space before a mid-line note or boneyard only for a following word (possibly after emphasis or an opening quote/bracket). `Rain [[n]].` reads `Rain.`; `*Rain [[n]]*` stays italic. `writeSpeech` can rely on a paragraph starting with `@` reading back as a cue.
- `decode_fdx` leaves the UTF-8 BOM for the XML reader. Find drops a match ending inside a grapheme changed by NFC: it has no replaceable contiguous source range.
- [T122](findings.md#final-draft-verification): keep nested FDX dual dialogue, separate styled runs and explicit breaks despite other readers' losses. New Act → Action is reported. Keep Starc's exported `(MORE)`, repeated cues, fragments and empty paragraphs verbatim: the XML doesn't distinguish them from authored text. Its reconstructed page starts aren't Final Draft evidence.
- `LayoutCache` can share non-speech entries across columns: only dual speeches get a column from pagination. `oneLetterEditApart` rejects non-letter edits that spelling's `editDistance` can't distinguish.
- A project without an identity writes v1; its drafts have no identities either. Keep `legacy:…` strings in sync moves: v2 manifests persist them. Project names can repeat, but folders must be unique after `file-names.ts` `uniqueName`'s case folding. Don't share conflict-copy date formatting with backup display dates.
- Spell check: `afterBoth` retains only in-flight checks; the fallback settles worker failures. Keep the focus guard and explicit decoration sort rather than relying on undocumented order.
- `runDraftAction` and sync refuse each other rather than queueing; close waits for the draft action alone before going inert. `openBackup` keeps the editor locked on success because the app restarts.
- `fate.ts` is covered beside the builders in `sync.test.ts` and `combining.test.ts`. Trial flows check the close-time settings write. Keep the warning assertion in `library-saves.test.ts`: only it checks forwarding `tell`.
- Trial flows and Happy DOM tests cover the same steps, but only the tests assert outcomes and only the flows run WebKitGTK with Rust. `backup::` stays in every whole-crate run: its combine, journal and publication scenarios are where cross-stack changes break. No dedup or tiering (T121).
- `PROJECT_VERSION` is exported for the Rust agreement check in `sync.test.ts`. Types in exported signatures stay exported. Sharing the two `draftName` calls via `saving.ts` would load it in the draft menu. “just now” and “Just now” differ by sentence position.

### Files and backup

- `publish_if` puts an unreadable displaced file back: Tir can't prove it held the checked version. `git/commit.rs` `stage` has a stale-spelling path that needs a case-folding volume.
- `Anonymous::sees` maps sandboxed `ls-remote` failures to `Seen::Nothing` only for trials. Coverage checks *visible* entries (including names with a backslash) and answers unknown on failed reads.
- `Tips::as_far_as_known` leaves differing readings on a failed read so the worker asks again. `report_brought_in` can leave **Update waiting** until `BranchMoved` reads strictly. `ask_github` sends a failed `usable` read to `problem` and `record_at`; `mended` retries.
- A failed checkout record leaves the download unswept. Install cleans up in place even if moving the record failed; a sweep must claim the staging folder first. After handover the stage holds the original folder, not the recorded checkout: only `as_tir_exited` observes the `Drop` guard.
- Wait for the first push before swapping a library folder: Git still writes tracking refs and reflogs by path. The launch-push test spells out startup to observe that first status.
- `stable.yml` has no concurrency group: two promotions in a race can leave a red run, refused as not a fast-forward, with `stable` at the newer commit, never behind (M10 review).

## M5 — Bugs

Each task: reproduce with a failing test first. If you can't reproduce it, record the finding under "Checked, don't redo" and drop it. A suspected bug comes before other open work, because its regression test protects later moves.

- [ ] T153 — The parity reader keeps wrapped headings, numbered indented headings and a hyphen at a page break
  - Files: `tools/parity/line-kinds.ts`, `building.ts`, `action-breaks.ts`, `rebuild.test.ts`
  - Problem: three misreadings found in T148 and older than it. The second line of a wrapped scene heading reads as a General element, so the heading loses its end (`…HALL VESTIBULE -` | `LATER`); in the calibration PDFs 11 headings have a General directly under them (After the Hunt 7, Babygirl 3, Queer 1). Action whose page ends in a broken word (`self-` | `respecting`) loses the hyphen and gains a line break, since `settleActionBreaks` drops the character before the join as if it were a separator. A heading indented a column with a scene number inside the right margin reads as centred action, number included: the number widens the line until its middle meets the page's.
  - Done when: a failing test for each passes; `mise run parity` still runs on the calibration PDFs, and [calibration](findings.md#calibration)'s two figures and date are updated if they change.

## M11 — Diagnostic tools

Convert every comment under `tools/` ([Comments](refactoring.md#comments)) and share what the tools repeat. `tools/trial/` carries none already.

- [ ] T149 — Convert the rest of the parity tool and the pagination timer
  - Files: `tools/parity/compare.ts`, `pdf-text.ts`, `main.ts` (with its stale "task 0.8"), `write-pdf.ts` (its `POINTS` is `format.ts`'s `POINTS_PER_INCH`), `parity.test.ts`; `tools/pagination-timing.ts`
  - Change: `compare` and `compareLocally` each judge whether a page is the same; keep one rule. Replace `report`'s optional parameters that select behaviour. Convert the comments.
  - Done when: no comment is left in those files; `mise run parity --all` and `--show` print what HEAD prints for the calibration PDFs; `vitest tools/parity`, `tsc` and `biome` pass.

- [ ] T150 — Split and convert `tools/inspector.ts`; the trial kit's two lenient checks
  - Files: `tools/inspector.ts`, its importers, `tools/trial/display.ts`, `tools/trial/trial.ts`
  - Change: separate the Hyprland window helpers, finding a trial's processes, and the inspector's `Page`. Convert the comments. `display.ts` `closeTirWindowOf` reports any `wmctrl` failure as no window to close: let a failure show as itself. `trial.ts` `otherMachineFile` accepts `.`, which then fails writing a folder: refuse it.
  - Done when: no comment is left; the two failures say what went wrong; a `flow surfaces` run from HEAD's kit and one from the new kit have no differences; [development](development.md) names the modules its drivers import.

- [ ] T151 — One launch for a tool's trial, on the kit's display or Hyprland
  - Depends on: T150
  - Files: `tools/trial/launch.ts`, `tools/trial/main.ts`, `tools/editor-checking.ts`, `docs/development.md`
  - Change: keep the Hyprland launch that T064, T065 and T139 each wrote in `/tmp`, sharing `launch.ts`'s environment, wait and close. Convert `editor-checking.ts`'s comments and split its one long `check` by surface.
  - Done when: one documented command launches an isolated trial that `editor-timing`, `editor-placement` and `editor-checking` can attach to on Hyprland, and one closes it; `editor-checking` passes there; no comment is left in `editor-checking.ts`.

- [ ] T152 — Convert `tools/editor-timing/` and `tools/editor-placement.ts`
  - Depends on: T151
  - Files: `tools/editor-timing/main.ts`, `tools/editor-placement.ts`
  - Change: share option parsing, finding an element's position in the page, and putting the window's settings back. Split `main.ts` into its page scripts, scenarios and report. Convert the comments; what they say of WebKit goes to [findings](findings.md#editor) unless it is there.
  - Done when: no comment is left; `editor-placement --fixture spike` reports no misses and the same counts as HEAD; `editor-timing --pairs 2` prints every row and `--page-boundary` passes.

- [ ] M11-review — Review M11
  - Range: `a736aa8`..HEAD
