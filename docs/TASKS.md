# Tasks: Tir code quality

Rules: [refactoring](refactoring.md).

## Status

- Next: [T122](#verification-after-m10).
- Last done: T142 (`02627a6`)
- Last review: `a736aa8`
- From 11:23 UTC on 2026-12-12, verify the first scheduled [Nightly](development.md#continuous-integration): check “Last run passed on…” in the “Due unless…” job log. It is also the first to run the Rust tests with T145's `TempDir` on GitHub's runner, which uses `$XDG_RUNTIME_DIR` only if that is a folder: if tests fail creating `tir-test-*` folders there, set `TIR_TEST_DIR` in `nightly.yml`.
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

## Verification (after M10)

Evidence for the open gaps in the [brief's known limits](brief.md#known-limits-and-verification-gaps). These tasks change no code and record their results in [findings](findings.md); a Tir defect they find becomes an M5 task. They come after M10 so as not to interrupt its trial baselines, and before M11 because the M11 diagnostic tools are the lowest priority. Third-party apps, parsers, sample files and outputs stay outside Git, as `calibration/` does.

- [ ] T122 — Final Draft check against Story Architect
  - The reference is Story Architect (Starc) 0.8.4 (the writer's decision, 2026-12-12): the installed app for behaviour, and its source in `~/Code/starc-0.8.4` to explain each result. Starc is not Final Draft: agreement shows that a second FDX implementation reads Tir's files the same way. It never closes the brief's "Desktop Final Draft" limit; only a matched pair from (d) is Final Draft evidence.
  - Files: findings.md ("Final Draft verification"); brief.md's "Interchange" limit, if a gap closes
  - Licences: Story Architect and Beat are GPL-3.0, scripttool AGPL-3.0 and Trelby GPL. Read their source as research only, citing it in findings.md as "FDX import structure" does, and copy no code or logic into Tir. Don't edit or build in the Starc folder. It has no Git metadata, so cite version, path and SHA-256.
  - Where to look in Starc, under `src/corelib/` (comments are in Russian):
    - `business_layer/import/screenplay/screenplay_fdx_importer.cpp` and `business_layer/export/screenplay/screenplay_fdx_exporter.cpp`: FDX in and out;
    - `business_layer/document/screenplay/text/screenplay_text_corrector.cpp`: `correctPageBreaks` (keeps and splits) and `breakDialogue` (`(MORE)` and the repeated cue);
    - `templates/screenplay/us`: the US Letter template, with margins in mm as left, top, right, bottom; a block's margins are measured from the page margins;
    - `business_layer/import/abstract_fountain_importer.cpp`: the only one of the two routes that brings in dual dialogue;
    - `data_layer/storage/settings_storage.cpp`: defaults. `kComponentsScreenplayEditorCorrectTextOnPageBreaksKey` is on and `kComponentsScreenplayEditorContinueDialogueKey` off.
  - Seeded from Starc's source (read 2026-12-12, not yet run; confirm each in the app). These are Starc's limits, not Tir defects:
    - FDX import reads only `Type`, `Text` and run `Style` from each direct child of `Content`. It drops `TitlePage`, `Alignment`, `StartsNewPage`, `PageLayout` and `ElementSettings`; General becomes Action; an empty `Text` becomes a space;
    - Tir's `DualDialogue` wrapper has no `Text` of its own, so a dual pair should arrive as one empty Action with both speeches lost;
    - Starc has no authored page breaks: its Fountain import skips `===` too. Leave explicit breaks out of page comparisons;
    - FDX export writes no `DualDialogue`, no strikeout, and margins that are not points. It doesn't filter page-break corrections, so `(MORE)`, repeated cues and split speeches may come out as ordinary paragraphs; export with that setting on and off;
    - the `us` template matches `format.ts` on page size, page margins, Dialogue and space before a Scene Heading. It differs on full width (6.0 in, 60 cells against 61), Parenthetical (right edge 6.0 in against 5.5, no hanging indent), Character (right edge 7.5 in against 7.25), Transition (1.5–7.0 in against 5.5–7.1), Shot (one row before against two) and Scene Heading (bold);
    - `(MORE)` takes a row inside the page, where Tir can use the row below. Speeches and Action split only after `. ! ? : ; …`, with at least two lines left behind.
  - Seeded (verified 2026-12-11):
    - the three Final Draft `.fdx` samples that findings.md cites are still published (183 KB, 105 KB and 5.6 KB). None has a matching Final Draft PDF. `cullvox/bluemetal` is MIT, `darrenprx/azkript` GPL-3.0 and `unclebob/ScriptSchedule` has no licence: research inputs only;
    - `wildwinter/screenplay-tools` (MIT, pushed 2026-12-09) has JavaScript and Python FDX parsers. Run it from outside the repository; it doesn't become a dependency;
    - Story Architect 0.8.4 is installed through Hermes (nixpkgs' `starc` AppImage) and keeps the writer's settings in `~/.config/Story Apps`. Run it with `HOME` and the XDG folders inside the trial, and check that the writer's folder is unchanged;
    - Story Architect paginates by its own rules. Its page starts are a third opinion, never a reason to change `format.ts`, which changes only with new Final Draft evidence (findings.md).
  - Steps, one session at most each:
    - (a) Interchange, both ways. **Tir → Starc:** import `writeFdx` exports of `featureScript(150)` and of focused cases (every element type, emphasis including adjacent and overlapping styles, centred text, dual dialogue, title page, explicit breaks, `&`/`<`/quotes, non-ASCII text). Compare element order, types, text and styles with Tir's model. **Final Draft → both:** open the three samples in Starc and with `readFdx`, and compare the same things. **Starc → Tir:** export FDX from Starc, with and without a title page, and read it with `readFdx`; check that nothing is lost without an import warning. Explain every difference from the raw XML and both programs' source: Tir's defect (an M5 task with the XML), Starc's limit, or an ambiguity in the format.
    - (b) Pages: copy Starc's `us` template and set it as close to `format.ts`'s Final Draft values as it allows, recording any value it cannot set. Export PDFs from Starc and record page starts beside Tir's and, for the calibration scripts, Final Draft's, as diagnostics only. Use Fountain to bring in dual dialogue. Attribute the first differing page to a width, spacing, `(MORE)`, split or keep rule; later pages inherit its shift. Where Tir and Starc disagree and a calibration PDF shows the case, record which one Final Draft agrees with.
    - (c) Third parser: read the samples and Tir's exports with screenplay-tools, chiefly for what Starc drops: dual dialogue, title page and explicit breaks. Triage as in (a).
    - (d) Search public sources for scripts published both as `.fdx` and as a PDF exported from it by Final Draft's default template. Record where you looked even if nothing qualifies, and add any pair to `calibration/` and `mise run parity`.
  - Done when: "Final Draft verification" records each tool's version and settings, each input by URL and SHA-256, the results of (a) to (d), and which seeded Starc limits the app confirmed; each Tir-side difference is an M5 task or a "Checked, don't redo" entry; `git status` shows only the doc changes. Final Draft has no Linux build; a trial copy or VM is the writer's decision, not part of this task.

- [ ] T123 — Live GitHub backup trial
  - Files: findings.md ("GitHub"); brief.md's "Storage and backup" limit, if verified
  - Account (the writer's decision, 2026-12-11): the writer's one GitHub account, the one the `gh` CLI uses. Make a disposable private repository under it with `gh repo create`; never use the writer's backup repository. Give the trial only credentials limited to that repository: a deploy key with write access (`gh repo deploy-key add --allow-write`) for SSH, and for HTTPS a fine-grained token for that repository alone, which the writer makes on GitHub's website (ask them at that step). The writer's own keys and `gh` token can reach the repository too, so a flow proves only what the isolation below shows it used. Delete the repository, the token and the key afterwards.
  - Seeded (verified 2026-12-11):
    - brief.md lists "live authenticated GitHub and Git Credential Manager" as unverified; findings.md's GitHub section has the anonymous API probe and local bare repositories only;
    - the trial kit cannot reach GitHub. With `TIR_CONFIG_DIR` set, `paths.rs` `Paths::git` is `Git::sandboxed`, whose network commands run with `GIT_ALLOW_PROTOCOL=file` (`git/transfer.rs` `network_with`), and `Paths::anonymous` probes through sandboxed Git, not GitHub's API. So run without `TIR_CONFIG_DIR`: set `HOME`, `XDG_CONFIG_HOME` (Tauri's settings folder for `dev.tir.desktop`), `XDG_DATA_HOME` and `XDG_CACHE_HOME` inside the trial, and confirm Tir's settings file appears there before connecting;
    - OpenSSH ignores `HOME`: under a trial `HOME`, `ssh -v` still loaded `/home/phagmaier/.ssh/id_rsa`, and the session's `SSH_AUTH_SOCK` is inherited, so the SSH path would sign in with the writer's keys. Tir runs `ssh` from `PATH` (`UNATTENDED_SSH`), and its `GIT_SSH_COMMAND` overrides `core.sshCommand`. Put an `ssh` wrapper first on the trial's `PATH` that passes `-F <trial>/ssh_config -o IdentityAgent=none -o IdentitiesOnly=yes` and the deploy key, unset `SSH_AUTH_SOCK`, and show with `ssh -v` that no other key is offered;
    - there is no `/etc/gitconfig` on the desktop; HTTPS credentials come from the trial `HOME`'s `.gitconfig`, a `store` helper holding the token.
  - Flows: connect over HTTPS, and over SSH in a fresh trial; refusal of a public repository through the real API; first push and **Backed up**; offline work with the network cut, then reconnection; another machine's push brought in; open an existing backup from a second trial.
  - Done when: findings.md's GitHub section records the date, the Git and OpenSSH versions, each flow's result and what stays unverified (Git Credential Manager, if not tried); the writer's settings folder and library show the same file times before and after.

## M11 — Diagnostic tools (outline)

Detail when work reaches `tools/`: survey and split `parity/rebuild.ts`; replace its `POINTS` and `LINE` and `parity/write-pdf.ts`'s `POINTS` with `format.ts`'s `POINTS_PER_INCH` and `LINE_PT`; review `inspector.ts` and share trial setup across `editor-checking.ts`, `editor-timing/`, `editor-placement.ts` and `trial/`, including a kept Hyprland launch for `editor-timing` (T064, T065 and T139 each wrote one in `/tmp`). Timing and placement attach to a running dev app; typing needs Hyprland. Convert every comment under `tools/` ([Comments](refactoring.md#comments)), including `parity/compare.ts`, `parity/pdf-text.ts`, `parity/main.ts` (with its stale "task 0.8"), `parity/parity.test.ts` and `pagination-timing.ts`. Trial kit (M10 review): `display.ts` `closeTirWindowOf` reports any `wmctrl` failure as no window to close, and `trial.ts` `otherMachineFile` accepts `.`, which then fails writing a folder.
