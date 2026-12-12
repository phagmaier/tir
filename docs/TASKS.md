# Tasks: Tir code quality

Rules: [refactoring](refactoring.md).

## Status

- Next: [T135](#m5--bugs), then T136. T137 needs the writer's decision before returning to [M10](#m10--editor-surface).
- Last done: T134 (`c835e74b9a`)
- Last review: `80e87ffc19`
- T064 and M10-review need the writer present for the cross-page drag-selection checks.
- From 11:23 UTC on 2026-12-12, verify the first scheduled [Nightly](development.md#continuous-integration): check “Last run passed on…” in the “Due unless…” job log.
- Outside Tir: the writer will switch Hermes's `tir.url` to `github:phagmaier/tir/stable` in Hermes.

## Checked, don't redo

### Editor

- `commands.ts` treats a lone parenthesis as typed text for Tab and Backspace; `selection-reach.ts` treats it as blank for paste. Below the last element Ctrl+E handles the key without changing anything. `allCentred` answers true there, but no control shows it.
- Undo after typing between elements restores the document, not the gap: the text bookmark resolves forward. For remapped Select All, `scene-focus.ts` `sceneSelectionWhileWhole` checks whether the whole scene is still selected.
- A third marked speech in a row can come from paste, deletion or either reader. Layout and PDF treat it as unpaired. **Dual dialogue** stays pressed there and on the preceding speech so the shortcut can clear the mark. Page break still applies.
- `dual-dialogue.ts` looks past forced breaks to refuse a command and runs on each keystroke; don't replace its local checks with `format.ts`'s whole-script functions. `dual-dialogue.test.ts` compares against pagination.
- `editor-model.ts` must preserve spans ending inside surrogate pairs; the writers' `characterStyles` uses the first unit instead.
- ProseMirror View 1.44 skips `handleKeyDown` during composition. The autocomplete popup needs no second guard. WebKitGTK on the tested desktop doesn't take ProseMirror's iOS path.
- Keep the toolbar caches separate: history availability, pressed element and formatting state invalidate at different times. `fitTopBar` already zeros the margin before each fold measurement.
- Projection mutations: the node comparison finds changed elements even without widening to touched steps. `sameLaterLines` checks overlap because rewrapping changes several coordinates together; removing all four loses parenthetical redraws. Read decoration attributes through their spec.
- Other expected mutation survivors: removing the only empty parenthetical gets a default Action anyway; an existing break can't split paired speech; `scene-focus.ts` `changesOutside` sees single-step insertions at scene edges.

### Core and interface

- Fountain: `tokenise` carries a note-only line's omissions to the next line without a column. `LineScanner.next` keeps a space before a mid-line note or boneyard only for a following word (possibly after emphasis or an opening quote/bracket). `Rain [[n]].` reads `Rain.`; `*Rain [[n]]*` stays italic. `writeSpeech` can rely on a paragraph starting with `@` reading back as a cue.
- `decode_fdx` leaves the UTF-8 BOM for the XML reader. Find drops a match ending inside a grapheme changed by NFC: it has no replaceable contiguous source range.
- `LayoutCache` can share non-speech entries across columns: only dual speeches get a column from pagination. `oneLetterEditApart` rejects non-letter edits that spelling's `editDistance` can't distinguish.
- A project without an identity writes v1; its drafts have no identities either. Keep `legacy:…` strings in sync moves: v2 manifests persist them. Project names can repeat, but folders must be unique by `nameKey`. Don't share conflict-copy date formatting with backup display dates.
- Spell check: `afterBoth` retains only in-flight checks; the fallback settles worker failures. Keep the focus guard and explicit decoration sort rather than relying on undocumented order.
- `runDraftAction` and sync refuse each other rather than queueing; close waits for the draft action alone before going inert. `openBackup` keeps the editor locked on success because the app restarts.
- `fate.ts` is covered beside the builders in `sync.test.ts` and `combining.test.ts`. Trial flows check the close-time settings write. Keep the warning assertion in `library-saves.test.ts`: only it checks forwarding `tell`.
- `PROJECT_VERSION` is exported for the Rust agreement check in `sync.test.ts`. Types in exported signatures stay exported. Sharing the two `draftName` calls via `saving.ts` would load it in the draft menu. “just now” and “Just now” differ by sentence position.

### Files and backup

- `publish_if` puts an unreadable displaced file back: Tir can't prove it held the checked version. `git/commit.rs` `stage` has a stale-spelling path that needs a case-folding volume.
- `Anonymous::sees` maps sandboxed `ls-remote` failures to `Seen::Nothing` only for trials. Coverage checks *visible* entries (including names with a backslash) and answers unknown on failed reads.
- `Tips::as_far_as_known` leaves differing readings on a failed read so the worker asks again. `report_brought_in` can leave **Update waiting** until `BranchMoved` reads strictly. `ask_github` sends a failed `usable` read to `problem` and `record_at`; `mended` retries.
- A failed checkout record leaves the download unswept. Install cleans up in place even if moving the record failed; a sweep must claim the staging folder first. After handover the stage holds the original folder, not the recorded checkout: only `as_tir_exited` observes the `Drop` guard.
- Wait for the first push before swapping a library folder: Git still writes tracking refs and reflogs by path. The launch-push test spells out startup to observe that first status.

## M5 — Bugs

Each task: reproduce with a failing test first. If you can't reproduce it, record the finding under "Checked, don't redo" and drop it. A suspected bug comes before other open work, because its regression test protects later moves.

- [ ] T135 — Copy takes a whole element that a selection from a gap covers only in part
  - Probe: in `[action("The bell rings."), cue("MARA")]`, `TextSelection.create(doc, gap, gap + 3)` selects "MA" from the depth-0 gap. `clippingOf` gives "MARA" (`openEnd` true), while Cut leaves "RA". In `selection-reach.ts`, `reach` gives `firstIndex === lastIndex` with `within` false, and `clippingOf` pushes `r.first` whole regardless of coverage. Starting inside an element and ending at the gap after it reaches the same branch.
  - Before changing behaviour, extend the [left-margin double-click](development.md#desktop-ui-checks) with Shift+click and Shift+Right in WebKitGTK. Typing at a gap continues the element above (`clipboard.ts` `readyToType`).
  - Done when: the visible selection, Copy and removal agree for a selection with either end at a depth-0 gap, and selections of whole elements across a gap still copy whole elements. Reproduce first with a failing test. Check `clipboard.test.ts`, `scene-focus.test.ts`, `tsc`, `biome src/ui` and the isolated native gesture.

- [ ] T136 — Select All then Ctrl+4 keeps the whole element only when the heading ends with ")"
  - Probe: focus a scene `[heading("|HI"), heading("After")]`, Ctrl+A, Ctrl+4. `commands.ts` `setElementType` closes the parenthetical through `insertTextAfterTextSelectionEndsThere`, which sets a plain `TextSelection`, so Copy gives the text "HI" (open) and Cut leaves "()". With `HI)` no ")" is added, the `SceneSelection` maps through the "(" insertion, and Copy gives the whole "(HI)" while Cut removes the element. Ctrl+B keeps the `SceneSelection` in both. See [Scene focus](brief.md#scene-sidebar).
  - Decided by the writer (2026-12-11): an element type change keeps Select All's whole element, as Ctrl+B does.
  - Done when: after Select All, an element type change leaves Copy and Cut covering the whole element for a heading with and without a closing parenthesis. Reproduce first with a failing test. Check `commands.test.ts`, `scene-focus.test.ts`, `tsc` and `biome src/ui`.

- [ ] T137 — Enter at a caret between elements throws
  - Blocked: the writer chooses what Enter does at a gap, and whether paste, Tab and the element shortcuts act there too.
  - Probe (T134): at the selection a double-click in the left margin leaves between two elements (`editor-harness.ts` `betweenElementsBefore`), or below the last element, `commands.ts` `enter` throws "Inserted content deeper than insertion position" (`splitInTwoOfItsType`); above the first element, "There is no position before the top-level node". In the WebKitGTK trial's Salt Line the window gets that `error` event, then WebKit's own Enter inserts an empty Action at the gap with the caret at the start of the cue below, or below the last element an empty Action after it with the caret in it. At a gap, Tab, Shift+Tab, Ctrl+2 and Backspace or Delete are handled but change nothing, and a paste is refused (`clipboard.test.ts` pins that below the last element), though the brief says inline paste behaves like typing, which continues the element above since T134.
  - Options for Enter: as at the end of the element above (a new element of the type that follows it), as typing does; or as at the start of the element below.
  - Done when: Enter at any gap raises no error and does what the writer chose, and the brief says so. Reproduce first with a failing test. Check `commands.test.ts`, `clipboard.test.ts`, `tsc`, `biome src/ui` and the isolated native gesture with an error listener.

## M10 — Editor surface

The riskiest milestone, saved for last. Typing probes and WebKitGTK checks apply to every task here.

- [ ] T064 — Editor mount decomposition
  - Files: `src/ui/editor.ts`, new drag-selection and viewport modules
  - Seeded: `dragSelection` is a closure of about 200 lines over shared mutable state. `mountEditor`'s `dispatchTransaction` mixes relayout, restyle, scroll preservation, the heading switch and focus. `revealDelta`, `revealAcross` and `caretBounds` overlap with `setZoom`. `editableRoot`, `mountEditor` and the paragraph view build elements by hand rather than with `dom.ts` `el`. (T065) The `"pointer"` transaction meta is a bare string in three places: `dragSelection`'s `updateHead` and `scene-focus.ts` `clearEmptySceneSelection` set it, and `dispatchTransaction` reads it so their selections don't cancel a drag.
  - Done when: the cross-page selection and focused-scene reflow [desktop UI checks](development.md#desktop-ui-checks) pass, and `editor-placement` and the paired typing probes show no regression. `vitest src/ui`, `tsc`, `biome src/ui`.

- [ ] T125 — Window key records
  - Split from T059, which gave every key of the editor's keymaps that has a label one record in `command-records.ts` (elements, Enter and Tab, formats, Undo and Redo).
  - Files: `src/ui/command-records.ts` or a sibling, `shortcuts.ts`, `desk.ts`, `find-bar.ts`, `page-position.ts`, `formatting-check.ts`, `spell-check.ts`, `spelling-menu.ts`, `opening.ts`, `editor.ts`, `index.html`
  - Seeded (verified at T059):
    - `shortcuts.ts` `COLUMNS` writes 16 of its 35 rows' key labels as literals: five under Editing, all five under Finding and six under Window;
    - `desk.ts` writes zoom out, zoom in, Focus mode and Keyboard shortcuts three times each: the tooltip ("… · Ctrl+Shift+F"), `aria-keyshortcuts` ("Control+Shift+F") and the match in `deskKey`. It does not use `command-records.ts` `SHORTCUTS_SHEET`, which holds "Keyboard shortcuts" and `Mod-/` for the fold menus and the sheet;
    - Find and replace is in `desk.ts` (tooltip, `aria-keyshortcuts`) and twice in `find-bar.ts` (`"Mod-f"` and a match on `event.key`); Go to page three times in `page-position.ts` (tooltip, `aria-keyshortcuts`, `"Mod-g"`); F8 three times in `formatting-check.ts` (tooltip, `aria-keyshortcuts`, a match on `event.key`); F7 in `spell-check.ts` `isBareF7`; Ctrl+O twice in `index.html` beside `opening.ts` `fileKey`;
    - `editor.ts` writes `aria-keyshortcuts` "F6 Shift+F6", and `desk.ts`'s two toasts name F6, Esc and Ctrl+Shift+F;
    - `find-bar.ts`'s tooltips "Previous match · Shift+Enter" and "Close · Esc", and the popups' hint lines in `autocomplete.ts` and `spelling-menu.ts` ("Enter accepts · ↑↓ choose · Esc"), are copy about several keys: decide whether a record helps.
  - `deskKey` and `fileKey` match `event.key` (`=` or `+`, `/` or `?`), not prosemirror-keymap names, and the sheet shows "Ctrl+−" with a minus sign, so a record needs a label of its own where `keyLabel(key)` isn't it.
  - Done when: each window key's tooltip, `aria-keyshortcuts`, binding and sheet row come from one record, and `shortcuts.ts` holds no key literal. `vitest src/ui`, `tsc`, `biome src/ui`. The `surfaces` flow's captures are unchanged.

- [ ] T129 — One floor for the script
  - Files: `src/ui/status-bar.ts`, `editor.ts`, `desk.ts`, `list-popup.ts`, `find-bar.ts`
  - Seeded (T060): where the script's visible area ends above the status bar is computed twice. `status-bar.ts` `scriptFloor` reads `#statusbar`'s `getBoundingClientRect().top`, or the window's `clientHeight` while the body has class `focus`; `list-popup.ts` `ListPopup` places the autocomplete popup and the spelling menu against it (T061), and `find-bar.ts` scrolls a match above it. `editor.ts` takes `clientHeight - covered.bottom` for the caret's reveal and the drag's edge scrolling, where `desk.ts` sets `covered.bottom` to `statusBar.offsetHeight`, or 0 in focus mode.
  - First check that the two agree, at fractional zoom and display scales included: `offsetHeight` is rounded and the rectangle is not. Then give the popups and the find bar the editor's floor, or the editor `scriptFloor`.
  - After T064, which splits `editor.ts`'s viewport code.
  - Done when: one computation, and a WebKitGTK check shows the popups, the spelling menu, a match and the caret's reveal stop at the same line as before, in and out of focus mode. `vitest src/ui`, `tsc`, `biome src/ui`.

- [ ] T130 — One list of element flags
  - Files: `src/core/model.ts`, `draft-file.ts`, `src/ui/editor-model.ts`
  - Seeded (T060): `draft-file.ts` `FLAGS` and `editor-model.ts` `flags` both write `["centred", "dual", "pageBreakBefore"]`, the optional `true` fields of `model.ts` `Element`. `FLAGS` sets the order in which a draft file writes them (`elementLine`), so a shared list keeps that order. No test spells out a line holding two flags (T060 found none): add one first.
  - Compare [core outputs](development.md#core-comparisons) and [worker sizes](refactoring.md#checks): `draft-file.ts` ships in the draft-texts worker.
  - Done when: one exported list that both use. `vitest src/core/draft-file.test.ts src/ui/editor-model.test.ts`, `tsc`, `biome src/core src/ui`.

- [ ] T131 — Find's select flag
  - Files: `src/ui/find.ts`, `find-bar.ts`, `scene-focus.test.ts`, `find.test.ts`
  - Comments: `find.test.ts`'s.
  - Seeded (T060): `find.ts` `setFindQuery(query, selectMatch = true)` takes a boolean that selects behaviour, whether the first match at or after the selection becomes the selection. `find-bar.ts` threads it through `search(select = true)`: `flushQuery` calls `search(false)` before scene focus changes, and `searchSoon` passes `search` to `setTimeout`, which calls it with no argument. `scene-focus.test.ts` passes `false`.
  - Done when: no boolean parameter selects the behaviour, as two commands or a named option. `vitest src/ui/find.test.ts src/ui/find-bar.test.ts src/ui/scene-focus.test.ts`, `tsc`, `biome src/ui`.

- [ ] M10-review — Review M10
  - Range: Last review (see [Status](#status)) through HEAD.

- [ ] T121 — Test friction audit
  - With M10-review, once its fixes land. This measures; it removes no test.
  - Files: development.md (a check-durations table); new tasks in TASKS.md
  - Check [timing-sensitive Rust tests](development.md#rust) and possible overlap between Happy DOM and native flows: `sidebar.test.ts` and `sidebar`, `sync-banner.test.ts` and `sync-wiring.test.ts` and `sync`, `projects-screen.test.ts` and `projects`. Measure actual cases, not test declarations.
  - Measure on an idle desktop: the median of three runs of each AGENTS.md check and of `mise run check`; the 20 slowest vitest files and Rust tests; every test a commit message since `c9a85c3` calls flaky, retried or timed out; test lines changed against production lines changed for each M9 and M10 task; and, for each kept trial flow, the unit tests that assert the same outcome.
  - Protected whatever the numbers say: byte-exact format pins, layout and pagination expectations, file-publication, journal and sync-combine scenarios, and the tests of WebKitGTK quirks in `src/ui/`.
  - Done when: development.md holds the measured table; each dedup or tiering proposal (such as running the slow `backup::` group only at milestones) is its own task, citing the measurement that shows redundancy or cost, or the audit records that none is warranted. No line-count targets.

## Verification (after M10)

Evidence for the open gaps in the [brief's known limits](brief.md#known-limits-and-verification-gaps). These tasks change no code and record their results in [findings](findings.md); a Tir defect they find becomes an M5 task. They come after M10 so as not to interrupt its trial baselines, and before M11 because the M11 diagnostic tools are the lowest priority. Third-party apps, parsers, sample files and outputs stay outside Git, as `calibration/` does.

- [ ] T122 — Final Draft differential check
  - Files: findings.md ("Final Draft verification"); brief.md's "Interchange" limit, if a gap closes
  - Licences: Story Architect and Beat are GPL-3.0, scripttool AGPL-3.0 and Trelby GPL. Read their source as research only, citing it in findings.md as "FDX import structure" does, and copy no code or logic into Tir.
  - Seeded (verified 2026-12-11):
    - the three Final Draft `.fdx` samples that findings.md cites are still published (183 KB, 105 KB and 5.6 KB). None has a matching Final Draft PDF. `cullvox/bluemetal` is MIT, `darrenprx/azkript` GPL-3.0 and `unclebob/ScriptSchedule` has no licence: research inputs only;
    - `wildwinter/screenplay-tools` (MIT, pushed 2026-12-09) has JavaScript and Python FDX parsers. Run it from outside the repository; it doesn't become a dependency;
    - Story Architect 0.8.4 is installed through Hermes (nixpkgs' `starc` AppImage) and keeps the writer's settings in `~/.config/Story Apps`. Run it with `HOME` and the XDG folders inside the trial, and check that the writer's folder is unchanged;
    - Story Architect paginates by its own rules. Its page starts are a third opinion, never a reason to change `format.ts`, which changes only with new Final Draft evidence (findings.md).
  - Steps, one session at most each:
    - (a) Structure: read each sample, and Tir's `writeFdx` export of `featureScript(150)` and of focused cases (dual dialogue, emphasis, title page, explicit breaks), with `readFdx` and with screenplay-tools. Diff element types, text and styles, and triage each difference against the raw XML: Tir's defect (an M5 task with the XML), the other parser's, or an ambiguity in the format.
    - (b) Interchange: import Tir's exports into Story Architect, with its template as close to `format.ts`'s Final Draft values as it allows, recording any value it cannot set. Check element types, emphasis, dual dialogue and title fields; export its PDF and record its page starts beside Tir's and, for the calibration scripts, Final Draft's, as diagnostics only.
    - (c) Search public sources for scripts published both as `.fdx` and as a PDF exported from it by Final Draft's default template. Record where you looked even if nothing qualifies, and add any pair to `calibration/` and `mise run parity`.
  - Done when: "Final Draft verification" records each tool's version and settings, each input by URL and SHA-256, and the results of (a) to (c); each Tir-side difference is an M5 task or a "Checked, don't redo" entry; `git status` shows only the doc changes. Final Draft has no Linux build; a trial copy or VM is the writer's decision, not part of this task.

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

Detail when work reaches `tools/`: survey and split `parity/rebuild.ts`; replace its `POINTS` and `LINE` and `parity/write-pdf.ts`'s `POINTS` with `format.ts`'s `POINTS_PER_INCH` and `LINE_PT`; review `inspector.ts` and share trial setup across `editor-checking.ts`, `editor-timing/`, `editor-placement.ts` and `trial/`. Timing and placement attach to a running dev app; typing needs Hyprland.
