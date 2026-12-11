# Tasks: Tir code quality

Rules: [refactoring](refactoring.md).

## Status

- Next: T127
- Last done: T126 (`84032ae91c`)
- Last review: `80e87ffc19`
- Notes for the next session: T127 is a suspected bug T126 found, so it comes before the M10 tasks. It starts with a question for the writer, because which cue Dual dialogue marks is writing behaviour. After it, T060. The writer moves Hermes's `tir.url` to `github:phagmaier/tir/stable` in a Hermes session; until then Hermes still builds `main`. The nightly's `schedule` path has run only in a trial that swapped it for a push trigger: in the first session after 11:23 UTC on 2026-12-12, read the scheduled run's "Due unless…" job log ("Last run passed on…") to confirm it.

## Checked, don't redo

Each entry is intended behaviour or a verified non-bug.

- `styled-text.ts` `characterStyles`, which both writers use, handles surrogate pairs correctly.
- `fountain/read.ts` `tokenise` carries a note-only line's omissions onto the next line, without a column, on purpose.
- `backup-panel.ts` `openBackup` leaves the editor locked after success: `open_existing_backup` restarts the app.
- "just now" (`backup.ts`, mid-sentence) and "Just now" (`projects-list.ts`, standalone) differ on purpose. Don't unify date copy.
- `github.rs` `Anonymous::sees` maps any `Failed` from the sandboxed `ls-remote` to `Seen::Nothing`: only isolated trials use that probe, and Git exits 128, not 1, for a repository it cannot read.
- `ui/spelling.ts` `spellCheck`'s `answered = Promise.all([answered, check])` doesn't grow: only checks in flight hold superseded links, and every check settles because `spell-checker.ts` falls back to the interface thread when the worker fails. Measured flat under `node --expose-gc` to 100,000 checks.
- `dialogs/import.rs` `decode_fdx` passes a UTF-8 byte order mark on, and saxes skips a leading U+FEFF. `fdx/read.test.ts` pins the reader's half.
- `files.rs` `publish_if`'s `known_held(&displaced, ..)`: a displaced file Tir cannot read is not known to be the one it checked, so it goes back and the save is refused as changed, then retried.
- `backup_open/` `Staged::clean_up` and `Stage::remove` share only `Cleanup::remove_record`: install removes the emptied original folder in place and tries the staging folder even when the record could not be moved, while a sweep claims the whole staging folder first. Merging them changes what is left on disk.
- `fountain/write.ts` `writeSpeech`: a paragraph whose first line starts with `@` always reads back as a cue (`read.ts` `elementsByFirstLine`), so `cueRead` holds the cue and `elementLines(..)[0]` exists. The random-script tests cover it.
- `core/find.ts` `finder` drops a match that ends inside a grapheme NFC contracts, expands or reorders: no contiguous range of stored text could be replaced. Pinned under "canonical equivalents" in `find.test.ts`.
- `combine.ts` `numbered` may repeat a project name (names need not be unique, `projects-list.ts` `repeated`); its folder comes from `projectFolder` → `uniqueName` by `nameKey`, so no on-disk name collides by case.
- `backup/tests.rs` `records_and_pushes_nothing_from_a_folder_put_in_place_of_the_library` swaps the folder only after the first backup finishes: Git checks the folder when a command starts, and `git push` still writes the remote-tracking ref and its reflog by path, which flaked.
- prosemirror-view 1.44 never takes WebKitGTK for iOS: that needs an "Apple Computer" vendor plus `Mobile/` in the user agent, or `navigator.maxTouchPoints > 2`. WebKitGTK 2.54.2 on GTK reports 0 touch points; a tablet chassis gets an Android user agent.
- `backup/report.rs` `Tips::as_far_as_known` swallows a failed read by name: in `heard_behind` the two tip readings then differ, so the check publishes nothing and asks again after `first_retry`; `describe` remembers a pause only when both tips are known.
- `backup/mod.rs` `report_brought_in` reads the standing with `.ok()`: a failed read only leaves **Update waiting** on show instead of **Backed up**, and the `BranchMoved` check it sends reads the standing strictly.
- `sync/moves.rs` `anchored` keeps `"legacy:…"` identities as strings, not an enum: `project-file.ts` `withProjectIdentities` persists them in v2 manifests.
- `git/commit.rs` `stage` stays one function: its stale-spelling branch needs a case-folding filesystem, which no test has, so T076 moved none of it.
- `backup/mod.rs` `check_out_backup`'s `if let Ok(tracked) = recordable` and `backup_open/` `Staged::record`'s `let _ = self.write_record(..)`: a failure only skips the checkout's record, so the abandoned download is kept rather than swept (brief, "Retained downloads").
- `backup/mod.rs` `Backup::coverage` guards names with `names::is_visible_entry`, not the stricter `is_entry`: a listed project folder whose name holds `\` is still read from Git rather than answered **unknown**, so its Delete dialog keeps saying no backup was found. Pinned by `reads_git_for_any_one_visible_entry_and_answers_unknown_otherwise`.
- `backup/mod.rs` `Backup::coverage` answers `Coverage::Unknown` for any failed read: it labels a draft's backup state and claims nothing it could not read.
- `backup/worker.rs` `ask_github` sends a failed `usable` read to `problem` and `record_at`, not to `check_failed`, and `mended` asks again.
- `backup_open/mod.rs` `Drop for Staged` skips the sweep once `install` has handed the download over, but a sweep then would remove nothing: the record names the download's checkout, and the stage now holds the original folder. Only `as_tir_exited` observes the guard, so mutating it survives `an_install_that_cannot_put_the_original_folder_back_keeps_it_where_its_message_says` and fails the module's other tests.
- `backup/tests.rs` `pushes_what_waits_at_launch_and_each_commit_after` writes out `connected`, `start` and the first-push wait rather than calling `backed_up_with` (T089): the launch push and the status right after it are what it tests.
- `layout.ts` `LayoutCache` keys layouts by format object, so a non-speech element laid out with a column shares the entry without one: the layouts are equal, and `paginate` passes a column only for dual speeches.
- `core/formatting-check.ts` `oneLetterEditApart` stays apart from `core/spelling.ts` `editDistance`: it also refuses an edit to anything but a letter, which a distance cannot report (T049).
- `fountain/read.ts` `LineScanner.next` keeps the space before a mid-line note or boneyard only when a word follows it directly, after any `*`, `_`, `"`, opening bracket or initial quote (T096). Before a space, a line end, punctuation, a closing emphasis marker, `'`, a tab or an emoji the note takes its space with it, so `Rain [[n]].` reads `Rain.` and `*Rain [[n]]*` keeps its italics.
- `project-file.ts` `writeProject` writes a project without an identity as version 1, which drops any draft identities: nothing makes a project whose drafts have identities while it has none (T071).
- `core/spelling.ts` `Dictionary.suggest`'s `names` and `words` default to empty only for tests, which call it 31 times with a word alone (M8 review).
- `writing-window.ts` `runDraftAction` keeps its own `draftAction` promise rather than running in `projects.ts` `exclusive`: a draft action refuses while sync runs (`syncing`) and sync refuses while one runs (`busy`), so a queue would only add waiting, and close waits for a draft action alone before the window goes inert (`closeAfterDraftAction`), not for sync (T109).
- `fate.ts` has no test file: `fateOf` is tested in `sync.test.ts` and `fateUnder` and `replaces` in `combining.test.ts`, beside the `change` and `planFor` builders their inputs need (M9 review).
- `core/combine.ts` `DAY` and `ui/backup.ts` `DAY` stay apart: combine's names a conflict copy on disk (brief, "Saving and backup"), backup's is display copy that may change alone.
- `core/project-file.ts` `PROJECT_VERSION` is exported for `sync.test.ts`'s check that the Rust side declares the same version.
- Types in an exported signature stay exported, though only their own module names them: `backup.ts` `IndicatorView`, `PanelView` and `BackupState`, `sync.ts` `SyncSide` and `Moment`, `sync-banner.ts` `SyncBannerSide`, `library.ts` `Unreadable`.
- `writing-window.ts` `showDraft` and `draft-menu.ts` `setPlace` each write `place ? draftName(place.project.info, place.file) : undefined`: a helper beside `saving.ts` `Place` would make the draft menu load `saving.ts`.
- `main.ts`'s close side (`projects.idle`, then `settingsFile.written`, then `close_window`) has no unit test: every kept trial flow ends by closing Tir and recording the settings file closing wrote.
- `tools/trial/launch.ts` `trialEnvironment` passes `HOME`, `XDG_CONFIG_HOME`, `XDG_STATE_HOME` and the D-Bus session through: during a `drafts` flow with five native Save dialogs the writer's dconf `/org/gtk/` and `~/.local/share/recently-used.xbel` did not change, and GTK wrote its recent files to the trial's `XDG_DATA_HOME` (T114).
- `commands.ts` `removeEmptyParenthetical`'s `childCount === 1` branch and `togglePageBreak`'s `!node.attrs.pageBreakBefore &&` survive mutation on purpose: deleting the script's only element makes ProseMirror fill in the same empty Action, and `breakWouldPartSpeechesSideBySide` is never true for an element that has a break. Both say what happens rather than leave it to fall out (T059).
- `dual-dialogue.ts` `cueOfSpeechHolding`, `cueDirectlyAfterSpeech` and `noBreakKeepsFromSpeechBefore` stay apart from `format.ts` `speechAt` and `speechPairedWith` (T101 review): the commands look past a forced break to find the speech and then refuse, and they run on every keystroke for the top bar, where the core functions take the whole script as an array. `dual-dialogue.test.ts` pins them against `paginate-cuts.ts` `toBlocks` over every script of up to four elements (T059).
- `editor-harness.ts` reports Shift+Tab with `key` "Unidentified", as WebKitGTK does, though no test fails without it: it is there for code that would match `event.key` (findings, "Editor").
- `top-bar.ts` `fitTopBar` leaves the tools' margin at 0 when even every fold leaves no room: the loop sets it before each measurement, so no branch for the last level is needed (T059).
- `library-saves.test.ts` "makes a project for a new script, named for its title, on a first draft" keeps its warning assertion beside `library.test.ts`'s `createProjectTellingWarning` tests: it is the only test that `librarySaves` passes its `tell` on (T115).
- A dual mark the page ignores, such as a third marked speech in a row, is kept: a paste after a pair, deleting the speech between two pairs, and both readers all leave one, and the page sets that speech alone (`format.ts` `speechPairedWith`), as the PDF refusal does (T105). `dual-dialogue.ts` `inDual` shows **Dual dialogue** pressed on such a cue because Ctrl+Alt+D there clears the mark. Page break applies there (T126).

## M5 — Bugs

Each task: reproduce with a failing test first. If you can't reproduce it, record the finding under "Checked, don't redo" and drop it. A suspected bug comes before other open work, because its regression test protects later moves.

- [ ] T127 — Dual dialogue refuses marks the page would set
  - Files: `src/ui/dual-dialogue.ts` (`cueToMarkOrClear`, `toggleDual`, `inDual`), `dual-dialogue.test.ts`
  - Evidence (T126, a throwaway probe over the scripts of up to four elements that `dual-dialogue.test.ts` builds; notation: `C` cue, `D` cue marked dual, `/` forced break): Dual dialogue refuses at 27,632 carets. At 812 of them, marking one unmarked cue would set the caret's speech beside a neighbour and keep every pair `toBlocks` sets.
    - 746 hold a mark the page ignores. For example, `cueToMarkOrClear` refuses after any marked cue: in `D C` with the caret in the second cue, the first has nothing before it, so marking the second would pair them. It also takes a marked cue after the next speech for a third side by side even when a break keeps it apart: `C C /D`, caret in the first cue.
    - In the other 66, marking the caret's own cue would pair it with the speech before, but the command tries only the speech after. `C C /C` and `C C C D` refuse with the caret in the second cue, though marking that cue sets it beside the first. With the caret in the first cue, the same pair can be made.
  - Same cause as T126: the commands read marks, where the page pairs a run of marked speeches from its first (`pageSetsBesideSpeechBefore`).
  - Which cue the button marks is writing behaviour, so ask the writer whether these refusals are wrong before changing them. If they are, check every refusal against `toBlocks` beside "Dual dialogue can apply exactly where it then changes a mark": no one mark sets the caret's speech beside a neighbour without parting a pair. Keep `inDual`'s pressed state on an ignored mark ("Checked, don't redo", T126) unless the writer decides otherwise.
  - Done when: a test reproduces it and passes after the fix, or the finding moves to "Checked, don't redo". `vitest src/ui/dual-dialogue.test.ts src/ui/commands.test.ts`, `tsc`, `biome src/ui`.

## M10 — Editor surface

The riskiest milestone, saved for last. Typing probes and WebKitGTK checks apply to every task here.

- [ ] T060 — Small editor duplications
  - Files: `src/ui/find.ts`, `projection.ts`, `jump.ts`, `formatting-check.ts`, `page-position.ts`, `editor-model.ts`, `commands.ts`, `clipboard.ts`, `status-bar.ts`
  - Comments: `clipboard.ts`'s are T063's and `projection.ts`'s T065's.
  - Seeded:
    - `find.ts` rebuilds the private `positionsOf` from `projection.ts`;
    - the spot-to-pixel conversion is written three times, including a magic `96`;
    - the "element holds nothing" rule repeats in `commands.ts` (`holdsNothingTyped`) and `clipboard.ts`;
    - (T059) six modules cast `node.attrs.type as ElementType`, 11 times (`autocomplete.ts`, `spelling.ts`, `find.ts`, `projection.ts`, `formatting-check.ts`, `editor.ts`), where `editor-model.ts` now exports `elementTypeOf`;
    - `fromNode` and `toNode` duplicate the span logic;
    - `formattingCheck` takes seven positional parameters;
    - `status-bar.ts` holds only `scriptFloor`;
    - `page-position.ts` builds its elements by hand rather than with `dom.ts` `el` and `button`.
  - Done when: one implementation of each. `vitest src/ui`, `tsc`, `biome src/ui`. `mise run editor-placement` passes.

- [ ] T061 — One list popup and the fold menu
  - Files: `src/ui/autocomplete.ts` (`PopupView`), `spelling.ts` (`MenuView`), `toolbar.ts` (`FoldMenu`)
  - Comments: `spelling.ts`'s are T062's.
  - Seeded: `PopupView` and `MenuView` duplicate placement against `scriptFloor`, `aria-activedescendant` and the `completion-*` classes. `MenuView` builds its list and rows by hand, where `autocomplete.ts` uses `dom.ts` `el`. `FoldMenu` is about 150 lines inside `toolbar.ts`, whose `show` methods repeat their caching and gating.
  - First add behaviour tests for the autocomplete popup, which has none.
  - Done when: one `ListPopup` and a separate fold-menu module. In WebKitGTK, placement, focus and the Orca announcements behave the same. `vitest src/ui`, `tsc`, `biome src/ui`.

- [ ] T062 — Spelling interface split
  - Files: `src/ui/spelling.ts`, `spell-checker.ts`, `spelling.worker.ts`, `dictionary.ts`
  - Seeded: `spelling.ts` (740 lines) holds squiggles, dictionary words, the menu, the plugin and `Live`. The `workerChecker` fallback re-implements the worker's request handling. `spellCheck` builds its status element by hand rather than with `dom.ts` `el`. (T054) `worker-calls.ts` `WorkerCalls` and `answerCalls` are the request and answer protocol, with its fallback to the interface thread, that saves and the PDF use; `workerChecker` and `spelling.worker.ts` write their own. (M9 review) `spell-checker.test.ts` defines its own `FailingWorker` beside `fixtures/workers.ts`'s.
  - Done when: modules split along those seams, and one `answer(dictionary, request)` is used by both the worker and its fallback. `vitest src/ui/spelling.test.ts src/ui/spell-checker.test.ts`, `tsc`, `biome src/ui`. `mise run editor-checking` passes on a prepared trial.

- [ ] T063 — Clipboard split
  - Files: `src/ui/clipboard.ts`
  - Seeded: the file mixes selection reach (`reach`), clipping edits (`placeElements`, `replaceElements`, `insertClipping`, `removeAcross`, `clearAcross`, `typeAcross`) and the plugin with its WebKit workarounds. `removeAcross` and `replaceElements`, to which it passes it, take an optional `typing` parameter that selects behaviour.
  - First add a test for drop ordering against `ownStep`, if one is missing.
  - Done when: selection reach, clipping edits and the plugin are separate modules. `vitest src/ui/clipboard.test.ts src/ui/commands.test.ts`, `tsc`, `biome src/ui`. A WebKitGTK trial covers copy, paste and drag, including the middle-click paste.

- [ ] T064 — Editor mount decomposition
  - Files: `src/ui/editor.ts`, new drag-selection and viewport modules
  - Seeded: `dragSelection` is a closure of about 200 lines over shared mutable state. `mountEditor`'s `dispatchTransaction` mixes relayout, restyle, scroll preservation, the heading switch and focus. `revealDelta`, `revealAcross` and `caretBounds` overlap with `setZoom`. `editableRoot`, `mountEditor` and the paragraph view build elements by hand rather than with `dom.ts` `el`.
  - Done when: the cross-page selection and focused-scene reflow [desktop UI checks](development.md#desktop-ui-checks) pass, and `editor-placement` and the paired typing probes show no regression. `vitest src/ui`, `tsc`, `biome src/ui`.

- [ ] T065 — Projection records and scene focus
  - Files: `src/ui/projection.ts`, `scene-focus.ts`, `sheets.ts`
  - Seeded:
    - flat stride-4 `number[]` tuples are read by index arithmetic; replace them with typed records only if measurement shows no cost;
    - `!` fields are public;
    - `sheetOf` writes through `this.printedElements`;
    - `place` carries a fallback for "a broken engine";
    - `changesOutside(…, history: boolean)` takes a flag;
    - `sheets.ts` builds its elements by hand rather than with `dom.ts` `el`;
    - (T058) `TAB`'s doc names `app.css`, which now only imports `script.css`, where the `.tab` rule is.
  - Done when: `editor-placement` passes and typing probes don't regress. `vitest src/ui/projection.test.ts src/ui/scene-focus.test.ts`, `tsc`, `biome src/ui`.

- [ ] T125 — Window key records
  - Split from T059, which gave every key of the editor's keymaps that has a label one record in `command-records.ts` (elements, Enter and Tab, formats, Undo and Redo).
  - Files: `src/ui/command-records.ts` or a sibling, `shortcuts.ts`, `desk.ts`, `find-bar.ts`, `page-position.ts`, `formatting-check.ts`, `spelling.ts`, `opening.ts`, `editor.ts`, `index.html`
  - Seeded (verified at T059):
    - `shortcuts.ts` `COLUMNS` writes 16 of its 35 rows' key labels as literals: five under Editing, all five under Finding and six under Window;
    - `desk.ts` writes zoom out, zoom in, Focus mode and Keyboard shortcuts three times each: the tooltip ("… · Ctrl+Shift+F"), `aria-keyshortcuts` ("Control+Shift+F") and the match in `deskKey`. It does not use `command-records.ts` `SHORTCUTS_SHEET`, which holds "Keyboard shortcuts" and `Mod-/` for the fold menus and the sheet;
    - Find and replace is in `desk.ts` (tooltip, `aria-keyshortcuts`) and twice in `find-bar.ts` (`"Mod-f"` and a match on `event.key`); Go to page three times in `page-position.ts` (tooltip, `aria-keyshortcuts`, `"Mod-g"`); F8 three times in `formatting-check.ts` (tooltip, `aria-keyshortcuts`, a match on `event.key`); F7 in `spelling.ts`; Ctrl+O twice in `index.html` beside `opening.ts` `fileKey`;
    - `editor.ts` writes `aria-keyshortcuts` "F6 Shift+F6", and `desk.ts`'s two toasts name F6, Esc and Ctrl+Shift+F;
    - `find-bar.ts`'s tooltips "Previous match · Shift+Enter" and "Close · Esc", and the popups' hint lines in `autocomplete.ts` and `spelling.ts` ("Enter accepts · ↑↓ choose · Esc"), are copy about several keys: decide whether a record helps.
  - `deskKey` and `fileKey` match `event.key` (`=` or `+`, `/` or `?`), not prosemirror-keymap names, and the sheet shows "Ctrl+−" with a minus sign, so a record needs a label of its own where `keyLabel(key)` isn't it.
  - Done when: each window key's tooltip, `aria-keyshortcuts`, binding and sheet row come from one record, and `shortcuts.ts` holds no key literal. `vitest src/ui`, `tsc`, `biome src/ui`. The `surfaces` flow's captures are unchanged.

- [ ] M10-review — Review M10
  - Range: M9-review commit..HEAD.

- [ ] T121 — Test friction audit
  - With M10-review, once its fixes land. This measures; it removes no test.
  - Files: development.md (a check-durations table); new tasks in TASKS.md
  - Seeded (2026-12-11): 1,117 TypeScript tests in 64 files (20,842 lines, beside 19,622 lines of production TypeScript) and 340 Rust `#[test]`s; no commit since M9 records how long a check took; AGENTS.md Gotchas name three timing-sensitive Rust groups; 18 `src/ui/` test files run under Happy DOM, and some share a subject with a kit flow (`sidebar.test.ts` and `sidebar`, `sync-banner.test.ts` and `sync-wiring.test.ts` and `sync`, `projects-screen.test.ts` and `projects`), so overlap is likely but unmeasured.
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

Goal: apply the same rules to `tools/`: `parity/` (`rebuild.ts` is 799 lines), `editor-timing/`, `editor-placement.ts`, `editor-checking.ts` and `inspector.ts`. They are diagnostic, so lowest priority. Rough tasks: survey and split `tools/parity/rebuild.ts`; move the editor tools' trial setup onto `tools/trial/` (T079 moved `editor-checking.ts` `prepare` and `until`; `editor-timing` and `editor-placement` still launch on their own trials); replace `parity/rebuild.ts` `POINTS` and `LINE` and `parity/write-pdf.ts` `POINTS` with `format.ts` `POINTS_PER_INCH` and `LINE_PT` (T102 review). Detail this milestone when work reaches it.
