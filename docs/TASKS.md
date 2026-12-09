# Tasks: Tir code quality

Spec: [Refactoring rules](refactoring.md). [Product decisions](brief.md), [architecture](architecture.md) and the [repository invariants](../AGENTS.md#invariants) still apply. Each task names its files and checks. Read only those, plus the architecture section for them.

## Status

- Next: T029
- Last done: T067 (`e9b80a00e0`)
- Last review: `c4725d3` (survey baseline)
- Notes for the next session: the seeded findings come from read-only surveys at `c4725d3`, so verify each before acting on it. Bug tasks (M5) come first because their regression tests protect later moves. When a refactor turns up a bug, add a task under M5 rather than fixing it inline. The writer left T029's and T066's decisions to the agent; they are recorded in each task. T068 needs a WebKitGTK window that reports touch points: check `navigator.maxTouchPoints` there before changing any code.

## Checked, don't redo

- `fdx/write.ts` `elementRuns` handles surrogate pairs correctly.
- `fountain/read.ts` `splitLines` carries omissions from a note-only line onto the next line on purpose. Its shadowed `text` is a readability issue, not a bug.
- `library.rs` `delete_draft`'s `publish_project(&dir, project, was)` argument order is correct.
- `backup-panel.ts` `openBackup` leaves the editor locked after success on purpose: `open_existing_backup` restarts the app.
- `combine.ts` `topFile`'s doc says `.gitignore` is combined, but only `dictionary.txt` is merged. The brief asks only that the dictionary keep all words, so the code is right. Drop the claim when T049 removes the comments.
- "just now" (`backup.ts`, mid-sentence) and "Just now" (`projects.ts`, standalone) differ on purpose. Don't unify date copy.
- `backup.rs` `Worker::sync` returns `Pushed::Done` when a library switch skips the push, and `heard` then sets `State::BackedUp`, but the skipped commits stay counted in `waiting`, so the page shows **Backup pending**, never **Backed up**. `a_push_skipped_for_the_opened_backup_is_never_reported_backed_up` pins it.
- `github.rs` `Anonymous::sees` maps any `Failed` from the sandboxed `ls-remote` to `Seen::Nothing` on purpose: only isolated trials use that probe, and Git exits 128, not 1, for a repository it cannot read.
- `spelling.ts` `spellCheck`'s `answered = Promise.all([answered, check])` doesn't grow while the view lives: only checks still in flight hold superseded links, and every check settles because `spell-checker.ts` falls back to the interface thread when the worker fails. Under `node --expose-gc`, the first link was collected and the heap was the same after 1,000 and 100,000 settled checks.
- `dialogs.rs` `decode_fdx` passes a UTF-8 byte order mark on, and saxes skips a leading U+FEFF. `fdx/read.test.ts` pins the reader's half.
- `files.rs` `publish_if`'s `held(&temporary, ..).unwrap_or(false)` is intended: a displaced file Tir cannot read is not known to be the one it checked, so it goes back and the save is refused as changed, then retried. `backup_open.rs` `Staged::install`'s is best-effort cleanup after the library is installed, like the `let _ = fs::remove_file` beside it; a read error leaves only the staging folder. T031 and T043 should make each read as intended.
- `fountain/write.ts` `writeSpeech`: a paragraph whose first line starts with `@` always reads back as a cue first (`read.ts` `classify`), never as a title page, so `cueRead` always holds the cue and `elementLines(..)[0]` always exists. The random-script tests check that every element's shape survives.
- `core/find.ts` `finder` drops a match that ends inside a grapheme NFC contracts, expands or reorders, on purpose: no contiguous range of stored text could be replaced. Two `find.test.ts` cases under "canonical equivalents" pin it.
- `combine.ts` `numbered` names the combined copy's project, and project names need not be unique (`projects.ts` `repeated`). Its folder comes from `projectFolder` → `uniqueName`, which compares by `nameKey`, so no on-disk name collides by case.
- `backup.rs` `records_and_pushes_nothing_from_a_folder_put_in_place_of_the_library` flaked because it swapped the folder as soon as GitHub's branch moved, while `git push` was still writing `refs/remotes/origin/main` and its reflog by path: strace showed the push making `.git/logs/refs/remotes/origin` in the new folder. `Worker::record` → `prepare` → `git init` was not involved. Git commands, like library commands, check the folder before they start, not while they write ([Library on disk](architecture.md#library-on-disk)), so the test now swaps once the first backup has finished. A swap while GitHub was still answering left nothing in the new folder: there, the push could not find the objects to write the remote-tracking ref, and Tir's own `update-ref` found no `.git`.

## M5 — Confirm suspected bugs

Each task: reproduce with a failing test first. If you can't reproduce it, record the finding under "Checked, don't redo" and drop it.

- [ ] T029 — Settings write failures
  - Decided (the writer left it to the agent): report a failed settings write, and keep opening a backup. `settings-file.ts` `settingsSaver` logs a failed write and drops it, so the writer never learns that zoom, theme, focus mode, the sidebar or the project to reopen were not kept. Show a toast through `desk.toast` on the first failure, and again only after a later write has succeeded, so repeated preference changes don't repeat it. Keep the console log with the reason. Proposed copy: "Tir could not save its settings, so it may reopen with an older look or project." `backupOpener` keeps going after `settingsWritten()`: the draft is settled first, and when a backup opens into a separate folder `backup_open.rs` `Staged::install` already refuses if its own settings write fails.
  - Done when: a new `src/ui/settings-file.test.ts` shows one report for consecutive failures and another after a success in between, and `saving.test.ts` still shows the opener going on. The brief's Storage section states the behaviour. `vitest src/ui/settings-file.test.ts src/ui/saving.test.ts`, `tsc`, `biome src/ui`. A WebKitGTK trial with a read-only settings folder shows the toast once.

- [ ] T066 — Shift+Enter and Shift+Tab over a suggestion menu
  - Decided (the writer left it to the agent): with either menu open, Shift+Enter and Shift+Tab do exactly what Enter and Tab do. Character cues are typed in capitals, so Shift is often still down when the writer accepts a name. Today, with the spelling menu open, `spelling.ts` `handleKeyDown` takes only unshifted Enter and Tab, as `autocomplete.ts` does for its popup. Shift+Tab is bound to a no-op in `commands.ts`, and Shift+Enter is bound nowhere and cancelled by prosemirror-view 1.44 (`captureKeyDown`), so both do nothing and leave the menu open. That is read from the code, not checked in WebKitGTK. Shift with the arrows still extends the selection (`editor.ts` `crossPageGap`), and nothing changes while no menu is open.
  - Done when: tests in `commands.test.ts` ("autocomplete") and `spelling.test.ts` show Shift+Enter and Shift+Tab accepting the highlighted suggestion as the unshifted keys do. The brief's Autocomplete and Spell check sections and the shortcut sheet (`shortcuts.ts`) say so. `vitest src/ui`, `tsc`, `biome src/ui`. A WebKitGTK trial shows both keys accepting in both menus.

- [ ] T068 — ProseMirror may take WebKitGTK on a touchscreen for iOS
  - prosemirror-view 1.44 sets `ios` when `navigator.vendor` contains "Apple Computer" and `navigator.maxTouchPoints > 2`, and `mac` whenever `ios` is set. WebKitGTK reports that vendor. If it also reports more than two touch points, Enter waits for a DOM change or a 200 ms fallback instead of being handled on keydown, and unbound Ctrl keys take ProseMirror's Mac meanings, such as Ctrl+H as Backspace. Check `navigator.maxTouchPoints` in WebKitGTK with a real or simulated touchscreen first.

- [ ] M5-review — Review M5
  - Range: `c4725d3`..HEAD

## M6 — Shared foundations

Low-risk consolidation that later chunks build on.

- [ ] T030 — Rust test support module
  - Files: new `src-tauri/src/test_support.rs` (`#[cfg(test)]`); `files.rs`, `git.rs`, `library.rs`, `backup.rs`, `github.rs`, `settings.rs`, `instance.rs`, `dialogs.rs` test modules
  - Change: move `files::tests::TempDir` and the `git::tests` helpers that other modules import (`sandboxed`, `library_in`, `committed`, `draft_fixture`, `project_fixture`, `elsewhere`, `missing`, `subjects`, `wrapped`) into `test_support`. `files` and `git` drop `pub mod tests`. Give the repeated `create_project(&root, "Salt Line", …)` setup in `library.rs` tests a shared builder.
  - Done when: no test module imports another module's `tests`. The same tests run under the same names. `cargo-test` (whole crate), `clippy`.

- [ ] T031 — Filesystem primitives in `files.rs`
  - Files: `src-tauri/src/files.rs`, `library.rs`, `dialogs.rs`, `backup_open.rs`
  - Seeded:
    - the "first free numbered name" loop is copied in `files::create_temporary`, `library::claim_hidden_dir`, `library::set_aside` and `library::stage_project`;
    - no-replace moves are written three ways: `files::publish_new`, `library::move_project_dir` and `library::move_noreplace`;
    - the lossy name helper exists three times: `files::name`, `library::name_of` and `dialogs::file_name`;
    - `O_NOFOLLOW|O_NONBLOCK` opens and `create_new` + `0o600` creates are duplicated;
    - the `#[cfg(test)]` hooks `race` and `no_exchange` sit on production paths.
  - Change: one helper each in `files.rs`. Move the test hooks behind one injected seam. Every on-disk name format stays byte-identical.
  - Done when: each primitive has one implementation. The name formats are unchanged, and a test pins each format. `cargo-test files:: library:: dialogs:: backup_open:: instance:: settings::`, `clippy`.

- [ ] T032 — Core file-format plumbing and one empty title page
  - Files: new `src/core/json-file.ts`; `draft-file.ts`, `project-file.ts`, `settings.ts`, `clipping.ts`, `model.ts`, `fountain/read.ts`
  - Seeded:
    - `Refusal`, `damaged`, unknown-key rejection and the newer-version check are duplicated in `draft-file.ts` and `project-file.ts`;
    - an empty title page is defined three times: `model.ts` `newTitlePage`, `clipping.ts` `NO_TITLE_PAGE` and `fountain/read.ts` `emptyTitlePage`;
    - the `"dictionary.txt"` literal appears in both `combine.ts` and `project-file.ts`;
    - `draft-file.ts` `TOP_KEYS` claims to set the write order but is used only for reading.
  - Done when: one implementation of each. Error messages are unchanged. `vitest src/core/draft-file.test.ts src/core/project-file.test.ts src/core/settings.test.ts src/core/clipping.test.ts src/core/fountain/read.test.ts`, `tsc`, `biome src/core`.

- [ ] T033 — Core shared rules and test builders
  - Files: `src/core/format.ts`, `fountain/read.ts`, `fdx/read.ts`, `core/spelling.ts`, `fountain/write.ts`, `fdx/write.ts`; UI callers `autocomplete.ts`, `spelling.ts`, `find.ts`, `editor.ts`; `src/core/fixtures/`
  - Seeded:
    - `ELEMENT_FORMATS[type].capitals ? capitals(x) : x` is repeated in about six places; it becomes `displayedText(type, text)` in `format.ts`;
    - `MAX_OMISSIONS`, `MAX_OMISSION_TEXT` and the import budget are duplicated in the Fountain and FDX readers, and only Fountain has `ImportBudget`;
    - the test builder `el(type, text, more)` is copied in the layout, paginate, script-map and pdf tests;
    - the seeded `random` is copied in two Fountain tests.
  - Done when: one implementation of each, and user-visible limit messages are unchanged. `vitest src/core src/ui/find.test.ts src/ui/spelling.test.ts`, `tsc`, `biome src/core src/ui`.

- [ ] T034 — UI DOM primitives
  - Files: new `src/ui/dom.ts`; `toolbar.ts`, `find-bar.ts`, `autocomplete.ts`, `shortcuts.ts`, `formatting-check.ts`, `projects-screen.ts`, `draft-menu.ts`, `backup-panel.ts`, `desk.ts`, `status-indicator.ts`, `opening.ts`, `projects.ts`, `drafts.ts`
  - Seeded:
    - `el` and `button` are copied in at least six files;
    - six `svg` or `icon` builders have different signatures and become one icon registry;
    - `message(error)` or `error instanceof Error ? …` appears in four or more places;
    - the "Tir could not save “…”" text appears in `main.ts`, `saving.ts` and `projects.ts`;
    - `sentence` duplicates the `/[.!?]$/` check in `saving.ts`.
  - Done when: one helper each. Markup, `title` and `aria-*` are unchanged. `vitest src/ui`, `tsc`, `biome src/ui`. A WebKitGTK trial shows toolbars, the find bar, Projects, the draft menu and the backup panel unchanged.

- [ ] T035 — Typed command boundary between the page and Rust
  - Files: new `src/ui/ipc.ts`; `library.ts`, `main.ts`, `settings-file.ts`, `drafts.ts`, `projects.ts`, `saving.ts`; `src-tauri/src/library.rs` (`commands`), `lib.rs` (`generate_handler!`)
  - Seeded:
    - `invoke` is called directly from `library.ts`, `main.ts` and `settings-file.ts`, with command strings and result types declared inline at each call site;
    - `write_draft` takes `text: Option<String>`, where `None` means reconcile the copy only, so it should become two commands;
    - `read_draft(shown: bool)` is called through `readDraftText` and `readDraftToCount`;
    - `Option` parameters are always `Some` from their commands.
  - Change: one typed table of command, arguments and result. All `invoke` and `listen` calls go through `ipc.ts`. Split the flag-selected commands on both sides.
  - Done when: `invoke` is imported only by `ipc.ts`. The argument names match the Rust signatures. `vitest src/ui`, `tsc`, `biome src/ui`, `cargo-test library::`, `clippy`. A WebKitGTK trial covers open, edit, save, rename, delete, export and the backup panel.

- [ ] M6-review — Review M6
  - Range: M5-review commit..HEAD

## M7 — Rust backend structure

- [ ] T036 — Split `library.rs` into modules
  - Files: `src-tauri/src/library.rs` → `library/{mod,listing,project,draft,dictionary,names,commands}.rs`. Leave the sync-application code in `mod.rs` for T037.
  - Change: a pure move, with tests beside the code they cover. Use the narrowest visibility that compiles.
  - Done when: no behaviour change, and every test still runs. `cargo-test library::`, `cargo-test` (whole crate), `clippy`.

- [ ] T037 — Sync-application phases
  - Files: `library/apply.rs` (new, holding `Write`, `Application`, `DiskNames`, `DiskSpelling`, `prepare_application`, `check_application`, `apply_application`, `retire`); `sync.rs` and `git.rs` imports
  - Seeded: `apply_application` buckets writes into `[Vec<usize>; 7]` by magic numbers. `if order == 2` hides the alias-folder cleanup and a second `DiskNames::new`.
  - Change: a `Phase` enum with named variants, and alias cleanup as an explicit step between phases. The write order stays identical.
  - Done when: the `incoming_*` and `case_only_*` tests pass unchanged. `cargo-test library:: backup::`, `clippy`.

- [ ] T038 — Library write paths and their tests
  - Files: `library/project.rs`, `library/draft.rs`, tests
  - Seeded:
    - `delete_project` and `delete_draft` each hand-roll "move aside, check, put back";
    - `write_draft`, `check_draft` and `reconcile_copy` repeat `checked_copy_path`, `existing_draft` and `taken_away`;
    - tests assert hop-by-hop internal names such as `"Tir rename.tir"` from `CASE_STAGE`;
    - `std::mem::take` blanks volatile fields before comparing a whole `Listing`.
  - Done when: there is one move-aside primitive. Tests assert observable end states and keep the crash-interruption cases. `cargo-test library::`, `clippy`.

- [ ] T039 — Split `git.rs` into modules
  - Files: `src-tauri/src/git.rs` → `git/{mod,runner,config,tree,transfer,ignore,commit}.rs`
  - Change: a pure move, with tests beside their code.
  - Done when: no behaviour change. `cargo-test git:: backup::`, `clippy`.

- [ ] T040 — Git runner and tree parsing
  - Files: `git/*`
  - Seeded:
    - three `ls-tree -z` record parsers live in `changes`, `entry` and `missing_drafts`, and `changes` mixes two formats behind `from: Option<&str>`;
    - "exit code 1 means absent" is matched by hand four or more times;
    - `incoming` and `gone` duplicate their diff, filter and sort;
    - the `command_in` + `apply_settings` pairing and the `Tir`/`tir@localhost` identity are repeated;
    - `ignored_write` is a 70-line closure.
  - Change: a shared `TreeRecord` parser, split `diff_changes` from `tree_changes`, one exit-1 helper, one drafts-diff helper, `command_with_identity`, and a decomposed `IgnoreProbe` that still never touches the real work tree.
  - Done when: parsing is byte-for-byte identical, with tests for a non-UTF-8 path and a path containing a tab. `cargo-test git:: backup::`, `clippy`.

- [ ] T041 — Backup scheduler
  - Files: `src-tauri/src/backup.rs` → `backup/{mod,worker,report,tests}.rs`
  - Seeded:
    - `Shutdown { requested, switching: bool }` should be an enum;
    - `Report.refused` is an unnamed `(String, String, String)` and should become a `Refusal` struct;
    - the `here` + `lock(&busy)` preamble repeats about eight times and should become `with_library`;
    - `.map_err(|e| failure("…", &e))` repeats;
    - `failure("", &git::Error::Missing)` passes a misleading empty argument;
    - an incomplete-drafts refusal is built as `git::Error::Failed { code: None, … }` instead of `Refused`;
    - `#[cfg(test)]` fields and blocks sit in `Backup` and `finish`;
    - `(git.head(..).ok().flatten(), git.heard(..).ok().flatten())` repeats; decide on purpose whether to swallow or propagate;
    - `sync` reports a push skipped for a library switch as `Pushed::Done`; give it a named outcome that does not claim a push. Keep `a_push_skipped_for_the_opened_backup_is_never_reported_backed_up` passing;
    - `ask_github(resuming: bool, …)` takes a flag.
  - Done when: each item is fixed or dropped with a reason. The page sees identical status and messages. `cargo-test backup::`, `clippy`.

- [ ] T042 — Sync and move detection
  - Files: `src-tauri/src/sync.rs` (no test module of its own; covered through `backup::`), `sync_moves.rs`
  - Seeded:
    - `forward` and `recover_forward_here` repeat the tail `changes` → `forward_refusal` → `between` → `forward_writes` → `apply_forward`;
    - `sync_moves::manifest` parses `project.json` apart from `sync::project_drafts`, including the v1/v2 `has_ids` difference;
    - `manifests` and `between` both build `Blobs`;
    - `"legacy:…"` identity strings should become an enum, unless those strings are persisted;
    - `fast_forward(…, may_delete: bool)` takes a flag.
  - Consider splitting `sync.rs` into `sync/{validate,forward,combine}.rs` if the seams hold.
  - Done when: there is one manifest reader, recovery still skips the `after` hook, and `sync_moves` has tests for v1 and v2 manifests. `cargo-test backup:: sync_moves:: library::`, `clippy`.

- [ ] T043 — Opening a backup: staging and cleanup
  - Files: `src-tauri/src/backup_open.rs` (split into `backup_open/` if it helps)
  - Seeded:
    - the flags `Stamp::of(check_ctime)`, `Tree::read(checkout)` and `unused(allow_ignore)` should be named enums, and `Cleanup::remove` infers checkout mode implicitly;
    - the `Staged.ours: bool` ownership flag is read in `Drop`;
    - two private-folder creators exist, `private_folder` and `Cleanup::new` with `mkdtemp`;
    - `Staged::install` duplicates the removal steps of `sweep`;
    - `Footprint::contains` should be a `GitObjects` type.
  - Done when: the names that `staging_name` and `sweep` recognise are unchanged and pinned by tests, and the Drop paths behave the same. `cargo-test backup_open:: backup::`, `clippy`.

- [ ] T044 — App setup and dialogs
  - Files: `src-tauri/src/lib.rs`, `dialogs.rs`, new `paths.rs` and `accessibility.rs`, `Cargo.toml`
  - Seeded:
    - the sandbox, settings-folder and home branching is recomputed in `write_settings`, `open_existing_backup`, `find_library`, `find_git`, `find_anonymous` and `library_place`;
    - `setup` is about 70 lines;
    - `announce_spelling` (GTK/ATK) sits in `lib.rs`;
    - `dialogs.rs` mixes export, import and GTK workarounds for rfd;
    - `Cargo.toml` comments cite task IDs.
  - Done when: the instance claim still precedes window creation. A WebKitGTK trial covers launch, the second-instance refusal, export, open and the spelling announcement. `cargo-test dialogs:: settings:: instance::`, `clippy`.

- [ ] T045 — Typed errors across Rust and the page
  - Files: Rust commands and the slice-wide error types (`git::Error`, `io::Error`, `Box<dyn Error>`, `String`, `Option<String>` refusals); `src/ui/ipc.ts` and the callers that branch on message text
  - Change: an error enum that serialises as `{ kind, message }` (for example `Changed`, `Refused`, `Taken`, `ProjectChanged` and `Other`). The page branches on `kind`, never on message text. `library::Changed` stops being found by downcasting.
  - Done when: no UI code matches Rust message text. Visible messages are unchanged. `cargo-test`, `clippy`, `vitest src/ui`, `tsc`. A WebKitGTK trial covers a stale-file conflict and a backup refusal.

- [ ] M7-review — Review M7
  - Range: M6-review commit..HEAD

## M8 — TypeScript core

- [ ] T046 — Pagination
  - Files: `src/core/paginate.ts`, new `paginate-cuts.ts`
  - Seeded: block grouping and cut finding (`toBlocks`, `hasContinued`, `splitPoints`, `speechCuts`, `head`, `tail`) share a file with the `Pager` placement. `placeSpeech` repeats the `if (!cut)` fallback. `cuts` and `speechCuts` repeat the `minSplitLines` filter.
  - Done when: breaks are identical and `pagination-timing` doesn't regress. If `calibration/` is present, `mise run parity` shows no difference from before. `vitest src/core/paginate.test.ts src/core/script-map.test.ts src/core/pdf.test.ts src/core/layout.test.ts`, `tsc`, `biome src/core`.

- [ ] T047 — Layout and the script map
  - Files: `src/core/layout.ts`, `script-map.ts`
  - Seeded:
    - `wrap` runs about 70 lines;
    - `place` takes six parameters, and `element` is used only for `centred`;
    - the `LayoutCache` key uses `ELEMENT_TYPES.indexOf` on every call;
    - `graphemeCount` and `graphemeStarts` repeat the complex-script check;
    - `pageAt` reads pairs by index with `as number` casts;
    - the constructor mixes page scanning with scene collection.
  - Done when: layout is identical and `pagination-timing` doesn't regress. `vitest src/core/layout.test.ts src/core/script-map.test.ts src/core/paginate.test.ts`, `tsc`, `biome src/core`.

- [ ] T048 — Combining divergent libraries
  - Files: `src/core/combine.ts`, `combine.test.ts`
  - Seeded:
    - `combine` (about 165 lines) holds three branches: project clash, draft clash and root files;
    - `combineProject` re-keys identities inline;
    - `copyName` and `unionWords` are exported only for tests;
    - `topFile`'s doc misdescribes it (see "Checked, don't redo").
  - Done when: one handler per branch, and the write order in the plan is unchanged. `vitest src/core/combine.test.ts src/ui/combining.test.ts src/ui/sync.test.ts`, `tsc`, `biome src/core`.

- [ ] T049 — Spelling suggestions, normalising and formatting rules
  - Files: `src/core/spelling.ts`, `suggestions.ts`, `find.ts`, `formatting-check.ts`
  - Seeded:
    - `Dictionary.suggest` mixes candidate generation with ranking through numeric `Offer.kind` values 0–6;
    - three different `fold` or `straight` normalisers exist; name each one for its use, or merge the ones that match;
    - `checkFormatting` runs six rules over shared mutable locals;
    - `oneNameEdit` overlaps `editDistance`.
  - Done when: suggestion order and findings are unchanged. `vitest src/core/spelling.test.ts src/core/suggestions.test.ts src/core/find.test.ts src/core/formatting-check.test.ts`, `tsc`, `biome src/core`.

- [ ] T050 — PDF writer and preflight
  - Files: `src/core/pdf.ts`, new `pdf-preflight.ts`
  - Seeded: the preflight (`pageText`, `overflow`, `Misprints`, `describeCharacters`) lives inside the writer. `writePdf` mixes font setup, page drawing, outline and labels. `setText` builds an ad-hoc `Piece` shape. `FONT_FACES` is exported only for tests.
  - Done when: PDF output and refusals are unchanged. `vitest src/core/pdf.test.ts src/ui/pdf-export.test.ts`, `tsc`, `biome src/core`.

- [ ] T051 — Fountain reader and inline styles
  - Files: `src/core/fountain/read.ts`, `inline.ts`, `write.ts`, `losses.ts`
  - Seeded: `splitLines` and `classify` mix tokenising, notes and boneyard, and classification. `parseInline` mutates a `positions` out-parameter. `Styled` and `StyledText` are two shapes for one idea. A test-local `visibleStyles` shadows the export.
  - Done when: a separate tokenise step returns lines plus omissions. A test pins an omission column after a note-only line. `vitest src/core/fountain src/core/import-report.test.ts src/core/clipping.test.ts`, `tsc`, `biome src/core`.

- [ ] T052 — FDX reader and the shared span walk
  - Files: `src/core/fdx/read.ts`, `fdx/write.ts`, `fountain/inline.ts`
  - Seeded: `lostFormatting` mutates `settings.seenFontAttributes`. `readTitlePage` packs about 110 lines of heuristics. `elementRuns` repeats the span walk from `fountain/inline.ts` `styleSets`.
  - Done when: imports and reports are unchanged, and there is one span-walk helper. `vitest src/core/fdx src/core/fountain src/core/import-report.test.ts`, `tsc`, `biome src/core`.

- [ ] M8-review — Review M8
  - Range: M7-review commit..HEAD

## M9 — UI shell and persistence

- [ ] T053 — Sync policy and backup view model
  - Files: `src/ui/sync.ts`, `combining.ts`, `backup.ts`
  - Seeded:
    - `combining.ts` `atLaunch` and `Sync.combine` both run describe → `planFor` → combine → retry on stale;
    - `after()` and `combine()` repeat the arrival tail;
    - `Fate`/`fateOf` overlaps `PlannedFate`/`fateUnder`;
    - two different `waiting` functions share a name;
    - the "The library changed during Load…" literal is inline;
    - `backupHalf` and `backupPanel` switch separately over the same states, which should become one `STATE_COPY` table.
  - Done when: there is one retry loop and one arrival tail. `vitest src/ui/sync.test.ts src/ui/combining.test.ts src/ui/backup.test.ts`, `tsc`, `biome src/ui`.

- [ ] T054 — Saver, title-page fields and worker fallback
  - Files: `src/ui/saving.ts`, `title-page.ts`, `src/core/model.ts`, `pdf-export.ts`, `draft-texts*.ts`, `pdf.worker.ts`
  - Seeded:
    - `saving.ts` holds `Saver`, `closer`, `backupOpener`, `textsInWorker`, the save plugin and `sameTitlePage`;
    - `sameTitlePage` lists the fields by hand and `title-page.ts` `TEXT_FIELDS` repeats them, so they belong in one `TITLE_PAGE_FIELDS` in core;
    - `textsInWorker` and `makePdf` share one worker-with-fallback pattern and one error conversion.
  - Done when: a test shows that a change to each title-page field marks the draft dirty, and there is one worker helper. `vitest src/ui/saving.test.ts src/ui/pdf-export.test.ts src/ui/drafts.test.ts`, `tsc`, `biome src/ui src/core`.

- [ ] T055 — The composition root
  - Files: `src/ui/main.ts`, new launch, backup-wiring and sync-wiring modules; `desk.ts`, `sync-banner.ts`, `scene-focus.ts`
  - Seeded:
    - `main.ts` mixes launch, development hooks, saver, sync and backup wiring, opening, focus and closing;
    - `?.` guards exist only because objects are built after the wiring that uses them;
    - the development globals `tirView`, `tirDesk`, `tirSaver` and `tirScreen` should live in one development-only module;
    - `SyncBanner.onHidden` is assigned after construction;
    - `sceneFocusControl` sits in `desk.ts`;
    - the toast is re-declared in several sides.
  - Done when: `main.ts` only composes, and callbacks fire in the same order. `vitest src/ui`, `tsc`, `biome src/ui`. A WebKitGTK trial covers launch, opening the last draft, save, close with unsaved work, and an incoming sync.

- [ ] T056 — Popovers, dialogs and Escape
  - Files: new popover/dialog helper; `projects-screen.ts`, `draft-menu.ts`, `backup-panel.ts`, `title-page.ts`, `desk.ts`, `shortcuts.ts`, `toolbar.ts`, `find-bar.ts`
  - Seeded: outside-click close, Escape and positioning are rewritten in four or more components. There are five or more form-dialog builders. Escape listeners attach to `window`, `document` or the element, in capture or bubble phase, inconsistently. Up/Down menu navigation is written three times (`toolbar.ts` `FoldMenu`, `draft-menu.ts`, `projects-screen.ts`), and only the Projects row menu moves focus in when no item has it; keep that case passing in `projects-screen.test.ts`.
  - First add behaviour tests for the `draft-menu` and `title-page` Escape and focus return, which have none.
  - Done when: one popover helper and one form-dialog builder. Escape order and focus return are identical in WebKitGTK on every affected panel, along with F6 cycling. `vitest src/ui`, `tsc`, `biome src/ui`.

- [ ] T057 — Projects screen and draft actions
  - Files: `src/ui/projects-screen.ts`, `projects.ts`, `drafts.ts`, `library.ts`, `sidebar.ts`, `src/core/import-report.ts`
  - Seeded:
    - `projects-screen.ts` (814 lines) holds the list, dialogs, the import report and an embedded backup panel;
    - `importReport` computes scenes, characters and pages in view code, and that computation belongs in core;
    - `exclusive` and `queue` in `projects.ts` duplicate sequencing with different error policies;
    - `changeDraft` mixes state changes with exports and discriminates on `"opening" in result`;
    - `Project.files` and `edited` are maintained by hand in three `library.ts` functions;
    - `sceneSidebar` mixes list rendering with its plugin.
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
  - Files: `src/ui/commands.ts`, `shortcuts.ts`, `toolbar.ts`, `editor.ts`, `editor-harness.ts`
  - Seeded:
    - `editor.ts` `statePlugins` and the harness `stateOf`/`keyPlugins` write the plugin order twice, and the harness omits some plugins;
    - `SHORTCUTS` hard-codes key labels that the records already hold;
    - `ELEMENT_NAMES` lives in `toolbar.ts`;
    - `commands.ts` mixes the commands, the `FORMATS`/`ELEMENT_KEYS` records, `keyLabel` and the dual-dialogue rules;
    - `retype` returns step indices that its caller maps.
  - Done when: one ordered plugin list is used by both the editor and the tests, and every key label comes from a record. `vitest src/ui`, `tsc`, `biome src/ui`. The WebKitGTK shortcut sheet is unchanged.

- [ ] T060 — Small editor duplications
  - Files: `src/ui/find.ts`, `projection.ts`, `jump.ts`, `formatting-check.ts`, `page-position.ts`, `editor-model.ts`, `commands.ts`, `clipboard.ts`, `status-bar.ts`
  - Seeded:
    - `find.ts` rebuilds the private `positionsOf` from `projection.ts`;
    - the spot-to-pixel conversion is written three times, including a magic `96`;
    - the "element holds nothing" rule repeats in `commands.ts` and `clipboard.ts`;
    - `fromNode` and `toNode` duplicate the span logic;
    - `formattingCheck` takes seven positional parameters;
    - `status-bar.ts` holds only `scriptFloor`.
  - Done when: one implementation of each. `vitest src/ui`, `tsc`, `biome src/ui`. `mise run editor-placement` passes.

- [ ] T061 — One list popup and the fold menu
  - Files: `src/ui/autocomplete.ts` (`PopupView`), `spelling.ts` (`MenuView`), `toolbar.ts` (`FoldMenu`)
  - Seeded: `PopupView` and `MenuView` duplicate placement against `scriptFloor`, `aria-activedescendant` and the `completion-*` classes. `FoldMenu` is about 150 lines inside `toolbar.ts`, whose `show` methods repeat their caching and gating.
  - First add behaviour tests for the autocomplete popup, which has none.
  - Done when: one `ListPopup` and a separate fold-menu module. In WebKitGTK, placement, focus and the Orca announcements behave the same. `vitest src/ui`, `tsc`, `biome src/ui`.

- [ ] T062 — Spelling interface split
  - Files: `src/ui/spelling.ts`, `spell-checker.ts`, `spelling.worker.ts`
  - Seeded: `spelling.ts` (729 lines) holds squiggles, dictionary words, the menu, the plugin and `Live`. The `workerChecker` fallback re-implements the worker's request handling.
  - Done when: modules split along those seams, and one `answer(dictionary, request)` is used by both the worker and its fallback. `vitest src/ui/spelling.test.ts src/ui/spell-checker.test.ts`, `tsc`, `biome src/ui`. `mise run editor-checking` passes on a prepared trial.

- [ ] T063 — Clipboard split
  - Files: `src/ui/clipboard.ts`
  - Seeded: the file mixes selection reach (`reach`), clipping edits (`placeElements`, `replaceElements`, `insertClipping`, `removeAcross`, `clearAcross`, `typeAcross`) and the plugin with its WebKit workarounds. `removeAcross` and `clearAcross` take an optional `typing` parameter that selects behaviour.
  - First add a test for drop ordering against `ownStep`, if one is missing.
  - Done when: selection reach, clipping edits and the plugin are separate modules. `vitest src/ui/clipboard.test.ts src/ui/commands.test.ts`, `tsc`, `biome src/ui`. A WebKitGTK trial covers copy, paste and drag, including the middle-click paste.

- [ ] T064 — Editor mount decomposition
  - Files: `src/ui/editor.ts`, new drag-selection and viewport modules
  - Seeded: `dragSelection` is a closure of about 200 lines over shared mutable state. `mountEditor`'s `dispatchTransaction` mixes relayout, restyle, scroll preservation, the heading switch and focus. `revealDelta`, `revealAcross` and `caretBounds` overlap with `setZoom`.
  - Done when: the cross-page selection and focused-scene reflow [desktop UI checks](architecture.md#desktop-ui-checks) pass, and `editor-placement` and the paired typing probes show no regression. `vitest src/ui`, `tsc`, `biome src/ui`.

- [ ] T065 — Projection records and scene focus
  - Files: `src/ui/projection.ts`, `scene-focus.ts`
  - Seeded:
    - flat stride-4 `number[]` tuples are read by index arithmetic; replace them with typed records only if measurement shows no cost;
    - `!` fields are public;
    - `sheetOf` writes through `this.printedElements`;
    - `place` carries a fallback for "a broken engine";
    - `changesOutside(…, history: boolean)` takes a flag.
  - Done when: `editor-placement` passes and typing probes don't regress. `vitest src/ui/projection.test.ts src/ui/scene-focus.test.ts`, `tsc`, `biome src/ui`.

- [ ] M10-review — Review M10
  - Range: M9-review commit..HEAD. Also run `mise run check`, then retire this file if nothing is open.

## M11 — Diagnostic tools (outline)

Goal: apply the same rules to `tools/`: `parity/` (`rebuild.ts` is 799 lines), `editor-timing/`, `editor-placement.ts`, `editor-checking.ts` and `inspector.ts`. They are diagnostic, so lowest priority. Rough tasks: survey and split `tools/parity/rebuild.ts`; share the inspector and trial setup across the editor tools. Detail this milestone when work reaches it.
