# Tasks: Tir code quality

Rules: [refactoring](refactoring.md).

## Status

- Next: T097
- Last done: T071 (`2121535`)
- Last review: `0c6d6205e0`
- Notes for the next session: T097–T100 are bugs the M8 review reproduced; each task's evidence is a test that failed on HEAD. T101–T104 are the review's follow-ups, kept in M8; M9-review's range starts at the review commit and covers them. T102 builds on T097's quoting, so do T097 first.

## Checked, don't redo

Each entry is intended behaviour or a verified non-bug.

- `styled-text.ts` `characterStyles`, which both writers use, handles surrogate pairs correctly.
- `fountain/read.ts` `tokenise` carries a note-only line's omissions onto the next line, without a column, on purpose.
- `backup-panel.ts` `openBackup` leaves the editor locked after success: `open_existing_backup` restarts the app.
- "just now" (`backup.ts`, mid-sentence) and "Just now" (`projects.ts`, standalone) differ on purpose. Don't unify date copy.
- `github.rs` `Anonymous::sees` maps any `Failed` from the sandboxed `ls-remote` to `Seen::Nothing`: only isolated trials use that probe, and Git exits 128, not 1, for a repository it cannot read.
- `spelling.ts` `spellCheck`'s `answered = Promise.all([answered, check])` doesn't grow: only checks in flight hold superseded links, and every check settles because `spell-checker.ts` falls back to the interface thread when the worker fails. Measured flat under `node --expose-gc` to 100,000 checks.
- `dialogs/import.rs` `decode_fdx` passes a UTF-8 byte order mark on, and saxes skips a leading U+FEFF. `fdx/read.test.ts` pins the reader's half.
- `files.rs` `publish_if`'s `known_held(&displaced, ..)`: a displaced file Tir cannot read is not known to be the one it checked, so it goes back and the save is refused as changed, then retried.
- `backup_open/` `Staged::clean_up` and `Stage::remove` share only `Cleanup::remove_record`: install removes the emptied original folder in place and tries the staging folder even when the record could not be moved, while a sweep claims the whole staging folder first. Merging them changes what is left on disk.
- `fountain/write.ts` `writeSpeech`: a paragraph whose first line starts with `@` always reads back as a cue (`read.ts` `elementsByFirstLine`), so `cueRead` holds the cue and `elementLines(..)[0]` exists. The random-script tests cover it.
- `core/find.ts` `finder` drops a match that ends inside a grapheme NFC contracts, expands or reorders: no contiguous range of stored text could be replaced. Pinned under "canonical equivalents" in `find.test.ts`.
- `combine.ts` `numbered` may repeat a project name (names need not be unique, `projects.ts` `repeated`); its folder comes from `projectFolder` → `uniqueName` by `nameKey`, so no on-disk name collides by case.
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
- `formatting-check.ts` `oneLetterEditApart` stays apart from `spelling.ts` `editDistance`: it also refuses an edit to anything but a letter, which a distance cannot report (T049).
- `fountain/read.ts` `LineScanner.next` keeps the space before a mid-line note or boneyard only when a word follows it directly, after any `*`, `_`, `"`, opening bracket or initial quote (T096). Before a space, a line end, punctuation, a closing emphasis marker, `'`, a tab or an emoji the note takes its space with it, so `Rain [[n]].` reads `Rain.` and `*Rain [[n]]*` keeps its italics.
- `project-file.ts` `writeProject` writes a project without an identity as version 1, which drops any draft identities: nothing makes a project whose drafts have identities while it has none (T071).
- `spelling.ts` `Dictionary.suggest`'s `names` and `words` default to empty only for tests, which call it 31 times with a word alone (M8 review).

## M5 — Bugs

Each task: reproduce with a failing test first. If you can't reproduce it, record the finding under "Checked, don't redo" and drop it. A suspected bug comes before other open work, because its regression test protects later moves.

- [ ] T097 — The PDF refusal quotes a blank first line
  - Files: `src/core/pdf-preflight.ts` `whatRunsPastFoot`, `pdf.test.ts`
  - Evidence (M8 review): an element that runs past the page foot is quoted by its first line even when that line is blank. `refusalOf(pastTheFoot(""), noTitlePage)` in `pdf.test.ts` gives `Page 1: the text from “” runs past the foot of the page. Shorten it.` The import report's `fountain/losses.ts` `opening` quotes the first line that holds text.
  - Done when: a test that failed first shows that refusal quoting `beat 1.`, the first line with text, as `opening` would. `vitest src/core/pdf.test.ts`, `tsc`, `biome src/core`.

- [ ] T098 — A word in mixed capitals is never offered its small-letter spelling
  - Files: `src/core/spelling.ts` `Dictionary.suggest`, `spelling.test.ts`
  - Evidence (M8 review): `suggest` excludes the typed word's small-letter form (`offers.exclude(lower)`) from every candidate source, so the obvious correction never comes. With SCOWL, `suggest("wATER")` gives `waters`, `watery`, `waster`… but not `water`, and `suggest("hOUSE")` gives `House` but not `house`.
  - Done when: a test that failed first shows `water` offered first for `wATER`, and the existing suggestion tests pass unchanged. `vitest src/core/spelling.test.ts src/ui/spelling.test.ts src/ui/spell-checker.test.ts`, `tsc`, `biome src/core`.

- [ ] T099 — Autocomplete lists a name twice when its accent is stored two ways
  - Files: `src/core/suggestions.ts` `tallyKey`, `Tally`, `suggestions.test.ts`
  - Evidence (M8 review): `tallyKey` does not normalise, so a cue `JOSÉ` stored precomposed and another `JOSE\u0301` decomposed are two entries. With a speech by each, typing `jo` on a cue offers `[["JOSÉ", 1], ["JOSÉ", 1]]`. The formatting check (`cueName`) and Find normalise to NFC and count them as one name. Normalising changes a key's length, and `tallyKey` keeps each key as long as its text so that the completion follows what is typed (`suggestions.test.ts`, the `İPEK` case).
  - Done when: a test that failed first shows one option holding both uses, and the existing completion tests pass unchanged. `vitest src/core/suggestions.test.ts`, `tsc`, `biome src/core`.

- [ ] T100 — A replay does not sync the folder above one the stopped run made
  - Files: `src-tauri/src/library/apply.rs` `place`, its tests; architecture's [Incoming work](architecture.md#incoming-work)
  - Evidence (M8 review): `place` syncs a folder's parent only when `create_dir` makes the folder. If the stopped run made it and then failed to sync the parent, the replay finds the folder there and never syncs the parent, so after a power loss a new incoming project's folder can be lost once the journal is gone. In `apply.rs`'s tests, this fails on the replay with `Ok(())`:
    ```rust
    let trial = Trial::new();
    let root = &trial.root;
    let writes = [sync_write("Tide Line/project.json", None, Some(TIDE))];
    let application = prepare_application(root, &writes).unwrap();
    for run in ["stopped", "replay"] {
        let library = root.clone();
        let result = failing_syncs(
            move |dir| dir == library,
            || apply_application(root, &writes, &application),
        );
        assert!(matches!(result, Err(Error::Io(_))), "{run}: {result:?}");
    }
    ```
  - Done when: that test passes beside `a_replay_syncs_the_folder_of_a_file_the_stopped_run_wrote`, and architecture's Apply order names folders the replay finds made. `cargo-test library::apply::`, `clippy`.

## M8 — TypeScript core

Follow-ups from the M8 review (`0c6d6205e0`); M9-review's range covers them.

- [ ] T101 — One speech and dual-pair rule
  - Files: `src/core/paginate-cuts.ts` `toBlocks`, `fdx/write.ts`, `fountain/write.ts`, `format.ts`
  - Seeded (M8 review): which elements make a speech (a cue, then its parentheticals and dialogue up to a forced page break) and when a dual cue pairs with the speech before it are written three times: `toBlocks`' `speechAt` with its inline `next?.type === "character" && next.dual && !next.pageBreakBefore`, `fdx/write.ts` `speechEnd` with `pairsWithSpeechBefore`, and `fountain/write.ts` `speechEnd`, which T051 copied from the FDX writer. If one changes, an export can group a speech or a dual pair differently from the page. Check first that the three agree.
  - Done when: one core helper used by all three; pages, FDX and Fountain output are unchanged over seeded random scripts, and `mise run pagination-timing` shows no regression. `vitest src/core`, `tsc`, `biome src/core`.

- [ ] T102 — Notes lists, quotes and PDF cells
  - Files: `src/core/pdf-preflight.ts`, `fountain/losses.ts`, `pdf.ts`, `layout.ts`, `layout.test.ts`, `format.ts`, `fdx/format.ts`
  - Seeded (M8 review):
    - `pdf-preflight.ts` `Misprints` and `fountain/losses.ts` `Losses` each note a thing once, count its other places, list six (`NOTES_LISTED`, `LISTED_KINDS`) in the same words and end "…and N more."; both quote 30 graphemes, as `QUOTED_LENGTH` and `OPENING_LENGTH`. After T097 they also pick the quoted line the same way;
    - `pdf.ts` `setText` (`graphemeStarts(…) ?? Array.from(…)`) and `styleEdges` restate `layout.ts` `Cells`' one cell per code unit for plain text: share one cell-starts helper, make `graphemeStarts` private, and replace `layout.test.ts`'s assertion that it returns `null`, which pins a shortcut, with the cell starts;
    - `losses.ts` `startingPages` rebuilds `ScriptMap`'s first page of each element;
    - `POINTS_PER_INCH` and `LINE_PT` are defined in both `pdf.ts` and `fdx/format.ts`, while `format.ts` holds the other page units.
  - Done when: one notes list, one cell-starts rule and one copy of each constant; PDF bytes (dates zeroed), refusals and import reports are unchanged over seeded random scripts, and `mise run pagination-timing` shows no regression if `layout.ts` changed. `vitest src/core`, `tsc`, `biome src/core`.

- [ ] T103 — Pin the FDX import report's page-layout, note and revision entries
  - Files: `src/core/fdx/read.ts`, `fdx/read.test.ts`
  - Seeded (T052): mutation survivors in code T052 did not move: `headerAndFooterDiffer`, `lostPageLayout`'s scene breaks, `differs`, `noteText` and `revisionReporter`.
  - Done when: after `mise run mutate` over those functions, each survivor is tested, dropped as unreachable, or named in the commit as a shortcut. `vitest src/core/fdx`, `tsc`, `biome src/core`.

- [ ] T104 — Rust test builders T080 left
  - Files: `src-tauri/src/test_support.rs`, `backup/tests.rs`, `git/dates.rs`, `git/fixtures.rs`, `git/ignore.rs`, `library/listing.rs`; [Test helpers](development.md#rust)
  - Seeded (M8 review):
    - `backup/tests.rs` `opening_backup_rejects_public_unreadable_and_failed_downloads` clones the bare repository and commits and pushes twice by hand, which `laptop` and `push_files` do;
    - `library/listing.rs`'s two date tests clone by hand, write out `git/dates.rs` `commit_dated` and repeat the `JANUARY` and February values, which `library/` cannot reach from `git/fixtures.rs`: move the dated fixture into `test_support`;
    - `git/dates.rs` `failing_log` is `backup/tests.rs` `failing_while(dir, armed, "log")`: move `failing_when`, `failing_while`, `failing_once` and `failing_at` into `test_support`;
    - `test_support` `committed(&git, &root)` is a free function beside the `Git` methods `subjects`, `staged` and `head_id`;
    - `is_not_backed_up_while_githubs_snapshot_lacks_a_draft_its_project_names` (a 300 ms sleep) and `says_both_have_commits_and_merges_nothing_by_itself` (400 ms) time a window from the test's side, which development.md's Backup guidance rules out: wait on `backup.now()` instead.
  - Done when: each builder exists once and development.md lists the shared ones; a `cargo test -- --list` diff shows no test lost; each rewritten test fails under `mise run mutate`. `cargo-test` (whole crate), `clippy`.

## M9 — UI shell and persistence

- [ ] T079 — Shared before/after trial kit
  - Files: new `tools/trial/`, `mise.toml`; `tools/editor-checking.ts` `prepare`; [Before and after a refactor](development.md#before-and-after-a-refactor)
  - Seeded (T045 retro): T034, T035, T044 and T045 each wrote a fixture preparer, a driver and a markup capture in `/tmp`, then deleted them. T045 rebuilt T035's from the archive and still restarted twice. Build them once:
    - `prepare` makes a pristine trial: two projects with drafts, settings, a local bare backup remote with both gitconfig files, and fixed file times. `reset` copies it back to one fixed path;
    - `capture` writes named panels' markup with sorted attributes, `document.activeElement`, and the messages of command failures into a run folder. Native message boxes are out of the inspector's reach, so the failures are probed in the dev page through `/src/ui/ipc.ts` `call` and `messages.ts` `errorMessage`;
    - `diff` compares two runs;
    - the stand-in other machine adds a non-Tir file with `git add -f`, since Tir's `.gitignore` ignores everything but its own files. Settings text needs `"format": "tir-settings"`, or `write_settings` takes it as naming no library.
    - (T075) `capture` also records a scripted run of library commands through `ipc.ts` `call`, the probe [Before and after a refactor](development.md#before-and-after-a-refactor) describes for command-side changes.
  - Done when: two runs of an unchanged tree differ in nothing, and [Before and after a refactor](development.md#before-and-after-a-refactor) points to the kit instead of listing the steps. `tsc`, `biome tools`.

- [ ] T053 — Sync policy and backup view model
  - Files: `src/ui/sync.ts`, `combining.ts`, `backup.ts`, `status-indicator.ts`; `src/core/project-file.ts`, `combine.ts`
  - Seeded:
    - `combining.ts` `atLaunch` and `Sync.combine` both run describe → `planFor` → combine → retry on stale;
    - `after()` and `combine()` repeat the arrival tail;
    - `Fate`/`fateOf` overlaps `PlannedFate`/`fateUnder`;
    - two different `waiting` functions share a name;
    - the "The library changed during Load…" literal is inline;
    - `backupHalf` and `backupPanel` switch separately over the same states, which should become one `STATE_COPY` table;
    - T034 left the comments in `status-indicator.ts`, which draws `backup.ts`'s indicator;
    - (T041) Rust never publishes `paused` without `refused`, so `BackupStatus.refused`'s "null when this machine has commits of its own too" and `backup.ts`'s two `?? NOT_BROUGHT_IN` fallbacks are dead;
    - (M7 review) `ipc.ts` `bring_in` still sends `{ keep, mayDelete }`, so `lib.rs` `bring_in` turns a flag back into `sync::forward::Keep`: send the `Keep` shape from the page;
    - (M8 review) `combining.ts` `DRAFT_PATH` repeats `combine.ts`'s `DRAFT` rule, and `combining.ts`, `sync.ts` and `main.ts` write `${folder}/project.json` inline where `combine.ts` has `manifestOf`: export both path helpers from `project-file.ts`.
  - Done when: there is one retry loop and one arrival tail. `vitest src/ui/sync.test.ts src/ui/combining.test.ts src/ui/backup.test.ts src/core/combine.test.ts`, `tsc`, `biome src/ui src/core`.

- [ ] T054 — Saver, title-page fields and worker fallback
  - Files: `src/ui/saving.ts`, `title-page.ts`, `src/core/model.ts`, `draft-file.ts`, `fdx/format.ts`, `fountain/read.ts`, `pdf.ts`, `pdf-export.ts`, `pdf-fonts.ts`, `draft-texts*.ts`, `pdf.worker.ts`
  - Seeded:
    - `saving.ts` holds `Saver`, `closer`, `backupOpener`, `textsInWorker`, the save plugin and `sameTitlePage`;
    - `sameTitlePage` lists the fields by hand and `title-page.ts` `TEXT_FIELDS` repeats them, so they belong in one `TITLE_PAGE_FIELDS` in core; `fdx/format.ts` `TITLE_FIELDS` lists them too (T052), and so do `draft-file.ts` `TITLE_PAGE_TEXT_KEYS`, `model.ts` `emptyTitlePage` and `TITLE_FIELD_NAMES` (M8 review);
    - (M8 review) `pdf.ts` `CENTRED_BELOW_TITLE` and `fdx/format.ts` `CENTRED_FIELDS` both say which fields are centred; `fountain/read.ts` `TITLE_FIELDS` is a map from Fountain keys typed `keyof TitlePage`, not an array of `TitleField` like fdx's: rename it;
    - `textsInWorker` and `makePdf` share one worker-with-fallback pattern and one error conversion;
    - `DraftChanged`'s doc says `SaveSide.write` rejects with it; since T035, `reconcileCopy` does too.
  - Done when: a test shows that a change to each title-page field marks the draft dirty, and there is one worker helper. `vitest src/ui/saving.test.ts src/ui/pdf-export.test.ts src/ui/drafts.test.ts src/core`, `tsc`, `biome src/ui src/core`.

- [ ] T055 — The composition root
  - Files: `src/ui/main.ts`, new launch, backup-wiring and sync-wiring modules; `desk.ts`, `sync-banner.ts`, `scene-focus.ts`, `opening.ts`, `settings-file.ts`, `dev-fixtures.ts`
  - Seeded:
    - `main.ts` mixes launch, development hooks, saver, sync and backup wiring, opening, focus and closing;
    - `?.` guards exist only because objects are built after the wiring that uses them;
    - the development globals `tirView`, `tirDesk`, `tirSaver` and `tirScreen` should live in one development-only module;
    - `SyncBanner.onHidden` is assigned after construction;
    - `sceneFocusControl` sits in `desk.ts`;
    - the toast is re-declared in several sides;
    - `sync-banner.ts` builds its elements by hand rather than with `dom.ts` `el` and `button`;
    - T034 left the comments in `opening.ts`, which holds `openAtLaunch`, and T035 those in `settings-file.ts`, which loads the settings at launch and saves them;
    - (T041) `resume_backup` and `back_up_now` both run `Backup::now`: make the page's resume call `back_up_now`, drop `resume_backup` from `lib.rs` and `ipc.ts`, and include the backup panel's Resume in the trial.
  - Done when: `main.ts` only composes, and callbacks fire in the same order. `vitest src/ui`, `tsc`, `biome src/ui`. A WebKitGTK trial covers launch, opening the last draft, save, close with unsaved work, and an incoming sync.

- [ ] T056 — Popovers, dialogs and Escape
  - Files: new popover/dialog helper; `projects-screen.ts`, `draft-menu.ts`, `backup-panel.ts`, `title-page.ts`, `desk.ts`, `shortcuts.ts`, `toolbar.ts`, `find-bar.ts`
  - Seeded: outside-click close, Escape and positioning are rewritten in four or more components. There are five or more form-dialog builders. Escape listeners attach to `window`, `document` or the element, in capture or bubble phase, inconsistently. Up/Down menu navigation is written three times (`toolbar.ts` `FoldMenu`, `draft-menu.ts`, `projects-screen.ts`). Only the Projects row menu moves focus in when no item has it (after a click in its padding, or `screen.focus()`). It also closes on Tab and Shift+Tab itself, with focus going on from its More button, because it sits at the end of the screen rather than after its button (T070). Keep those `projects-screen.test.ts` cases passing.
  - First add behaviour tests for the `draft-menu` and `title-page` Escape and focus return, which have none.
  - Done when: one popover helper and one form-dialog builder. Escape order and focus return are identical in WebKitGTK on every affected panel, along with F6 cycling. `vitest src/ui`, `tsc`, `biome src/ui`.

- [ ] T057 — Projects screen and draft actions
  - Files: `src/ui/projects-screen.ts`, `projects.ts`, `drafts.ts`, `library.ts`, `sidebar.ts`, `src/core/import-report.ts`, `src/core/file-names.ts`
  - Seeded:
    - `projects-screen.ts` (814 lines) holds the list, dialogs, the import report and an embedded backup panel;
    - `importReport` computes scenes, characters and pages in view code, and that computation belongs in core;
    - `exclusive` and `queue` in `projects.ts` duplicate sequencing with different error policies;
    - `changeDraft` mixes state changes with exports and discriminates on `"opening" in result`;
    - `Project.files` and `edited` are maintained by hand in three `library.ts` functions;
    - `sceneSidebar` mixes list rendering with its plugin, and builds its elements by hand rather than with `dom.ts` `el` and `button`.
  - Done when: the view renders only. There is one queue with an explicit error policy. `vitest src/ui/projects.test.ts src/ui/drafts.test.ts src/core/import-report.test.ts`, `tsc`, `biome src/ui src/core`. A WebKitGTK trial covers Projects, import with a report, rename and delete.

- [ ] T058 — Stylesheet
  - Files: `src/ui/app.css`, `theme.css`
  - Change: remove selectors that nothing uses (grep each one across `src/` and `index.html`), merge the repeated `body.focus` rules, and drop prototype-reference comments. Keep cascade order. Split by surface only if the result is clearly easier to navigate.
  - Done when: screenshots before and after in a WebKitGTK trial (Projects, writing window, focus mode, every dialog and popover, backup panel) show no difference. `biome src/ui`.

- [ ] M9-review — Review M9
  - Range: M8-review commit..HEAD

## M10 — Editor surface

The riskiest milestone, saved for last. Typing probes and WebKitGTK checks apply to every task here.

- [ ] T059 — Key and command records; one plugin list
  - Files: `src/ui/commands.ts`, `shortcuts.ts`, `toolbar.ts`, `top-bar.ts`, `undo.ts`, `editor.ts`, `editor-harness.ts`
  - Seeded:
    - `editor.ts` `statePlugins` and the harness `stateOf`/`keyPlugins` write the plugin order twice, and the harness omits some plugins;
    - `SHORTCUTS` hard-codes key labels that the records already hold;
    - `ELEMENT_NAMES` lives in `toolbar.ts`;
    - `commands.ts` mixes the commands, the `FORMATS`/`ELEMENT_KEYS` records, `keyLabel` and the dual-dialogue rules;
    - `retype` returns step indices that its caller maps;
    - `editor-harness.ts` writes out per-type element builders that `src/core/fixtures/scripts.ts` exports.
  - Done when: one ordered plugin list is used by both the editor and the tests, and every key label comes from a record. `vitest src/ui`, `tsc`, `biome src/ui`. The WebKitGTK shortcut sheet is unchanged.

- [ ] T060 — Small editor duplications
  - Files: `src/ui/find.ts`, `projection.ts`, `jump.ts`, `formatting-check.ts`, `page-position.ts`, `editor-model.ts`, `commands.ts`, `clipboard.ts`, `status-bar.ts`
  - Seeded:
    - `find.ts` rebuilds the private `positionsOf` from `projection.ts`;
    - the spot-to-pixel conversion is written three times, including a magic `96`;
    - the "element holds nothing" rule repeats in `commands.ts` and `clipboard.ts`;
    - `fromNode` and `toNode` duplicate the span logic;
    - `formattingCheck` takes seven positional parameters;
    - `status-bar.ts` holds only `scriptFloor`;
    - `page-position.ts` builds its elements by hand rather than with `dom.ts` `el` and `button`.
  - Done when: one implementation of each. `vitest src/ui`, `tsc`, `biome src/ui`. `mise run editor-placement` passes.

- [ ] T061 — One list popup and the fold menu
  - Files: `src/ui/autocomplete.ts` (`PopupView`), `spelling.ts` (`MenuView`), `toolbar.ts` (`FoldMenu`)
  - Seeded: `PopupView` and `MenuView` duplicate placement against `scriptFloor`, `aria-activedescendant` and the `completion-*` classes. `MenuView` builds its list and rows by hand, where `autocomplete.ts` uses `dom.ts` `el`. `FoldMenu` is about 150 lines inside `toolbar.ts`, whose `show` methods repeat their caching and gating.
  - First add behaviour tests for the autocomplete popup, which has none.
  - Done when: one `ListPopup` and a separate fold-menu module. In WebKitGTK, placement, focus and the Orca announcements behave the same. `vitest src/ui`, `tsc`, `biome src/ui`.

- [ ] T062 — Spelling interface split
  - Files: `src/ui/spelling.ts`, `spell-checker.ts`, `spelling.worker.ts`, `dictionary.ts`
  - Seeded: `spelling.ts` (729 lines) holds squiggles, dictionary words, the menu, the plugin and `Live`. The `workerChecker` fallback re-implements the worker's request handling. `spellCheck` builds its status element by hand rather than with `dom.ts` `el`.
  - Done when: modules split along those seams, and one `answer(dictionary, request)` is used by both the worker and its fallback. `vitest src/ui/spelling.test.ts src/ui/spell-checker.test.ts`, `tsc`, `biome src/ui`. `mise run editor-checking` passes on a prepared trial.

- [ ] T063 — Clipboard split
  - Files: `src/ui/clipboard.ts`
  - Seeded: the file mixes selection reach (`reach`), clipping edits (`placeElements`, `replaceElements`, `insertClipping`, `removeAcross`, `clearAcross`, `typeAcross`) and the plugin with its WebKit workarounds. `removeAcross` and `clearAcross` take an optional `typing` parameter that selects behaviour.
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
    - `sheets.ts` builds its elements by hand rather than with `dom.ts` `el`.
  - Done when: `editor-placement` passes and typing probes don't regress. `vitest src/ui/projection.test.ts src/ui/scene-focus.test.ts`, `tsc`, `biome src/ui`.

- [ ] M10-review — Review M10
  - Range: M9-review commit..HEAD.

## M11 — Diagnostic tools (outline)

Goal: apply the same rules to `tools/`: `parity/` (`rebuild.ts` is 799 lines), `editor-timing/`, `editor-placement.ts`, `editor-checking.ts` and `inspector.ts`. They are diagnostic, so lowest priority. Rough tasks: survey and split `tools/parity/rebuild.ts`; move the editor tools' trial setup onto T079's kit. Detail this milestone when work reaches it.
