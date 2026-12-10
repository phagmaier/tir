# Tasks: Tir code quality

Rules: [refactoring](refactoring.md). Each task names its files and checks ([shorthands](../AGENTS.md#checks)); read those, plus the architecture section for them.

## Status

- Next: T080
- Last done: T076 (`bbf9993902`)
- Last review: `715df30536`
- Notes for the next session: T080–T087 are the M7 review's follow-ups, kept in M7 so the Rust work stays together; M8-review's range starts at the review commit and covers them. Do T080 first: T081 and T082 build their tests on its shared builders.

## Checked, don't redo

Each entry is intended behaviour or a verified non-bug.

- `fdx/write.ts` `elementRuns` handles surrogate pairs correctly.
- `fountain/read.ts` `splitLines` carries a note-only line's omissions onto the next line on purpose; its shadowed `text` is a readability issue, not a bug.
- `library/draft.rs` `delete_draft`'s `publish_project(&folders.dir, project, was)` argument order is correct.
- `backup-panel.ts` `openBackup` leaves the editor locked after success: `open_existing_backup` restarts the app.
- "just now" (`backup.ts`, mid-sentence) and "Just now" (`projects.ts`, standalone) differ on purpose. Don't unify date copy.
- `backup/worker.rs` `Worker::sync` returns `Synced::LeftForTheOpenedBackup` when a library switch skips the push; `heard` publishes nothing and the skipped commits stay in `waiting`, so **Backed up** never shows. Pinned by `a_push_skipped_for_the_opened_backup_is_never_reported_backed_up`.
- `github.rs` `Anonymous::sees` maps any `Failed` from the sandboxed `ls-remote` to `Seen::Nothing`: only isolated trials use that probe, and Git exits 128, not 1, for a repository it cannot read.
- `spelling.ts` `spellCheck`'s `answered = Promise.all([answered, check])` doesn't grow: only checks in flight hold superseded links, and every check settles because `spell-checker.ts` falls back to the interface thread when the worker fails. Measured flat under `node --expose-gc` to 100,000 checks.
- `dialogs/import.rs` `decode_fdx` passes a UTF-8 byte order mark on, and saxes skips a leading U+FEFF. `fdx/read.test.ts` pins the reader's half.
- `files.rs` `publish_if`'s `known_held(&displaced, ..)`: a displaced file Tir cannot read is not known to be the one it checked, so it goes back and the save is refused as changed, then retried.
- `backup_open/` `Staged::clean_up` and `Stage::remove` share only `Cleanup::remove_record`: install removes the emptied original folder in place and tries the staging folder even when the record could not be moved, while a sweep claims the whole staging folder first. Merging them changes what is left on disk.
- `fountain/write.ts` `writeSpeech`: a paragraph whose first line starts with `@` always reads back as a cue (`read.ts` `classify`), so `cueRead` holds the cue and `elementLines(..)[0]` exists. The random-script tests cover it.
- `core/find.ts` `finder` drops a match that ends inside a grapheme NFC contracts, expands or reorders: no contiguous range of stored text could be replaced. Pinned under "canonical equivalents" in `find.test.ts`.
- `combine.ts` `numbered` may repeat a project name (names need not be unique, `projects.ts` `repeated`); its folder comes from `projectFolder` → `uniqueName` by `nameKey`, so no on-disk name collides by case.
- `backup/tests.rs` `records_and_pushes_nothing_from_a_folder_put_in_place_of_the_library` swaps the folder only after the first backup finishes: Git checks the folder when a command starts, and `git push` still writes the remote-tracking ref and its reflog by path, which flaked.
- prosemirror-view 1.44 never takes WebKitGTK for iOS: that needs an "Apple Computer" vendor plus `Mobile/` in the user agent, or `navigator.maxTouchPoints > 2`. WebKitGTK 2.54.2 on GTK reports 0 touch points; a tablet chassis gets an Android user agent.
- `backup/report.rs` `Tips::as_far_as_known` swallows a failed read by name: in `heard_behind` the two tip readings then differ, so the check publishes nothing and asks again after `first_retry`; `describe` remembers a pause only when both tips are known.
- `backup/mod.rs` `report_brought_in` reads the standing with `.ok()`: a failed read only leaves **Update waiting** on show instead of **Backed up**, and the `BranchMoved` check it sends reads the standing strictly.
- `sync/moves.rs` `anchored` keeps `"legacy:…"` identities as strings, not an enum: `project-file.ts` `withProjectIdentities` persists them in v2 manifests.
- `library/project.rs` `readable_format` counts a `project.json` Tir cannot open or parse as declaring no format, so Delete treats the folder as a damaged project, as `library.ts` `deleteProject` says. Pinned by `a_project_file_tir_cannot_open_counts_as_declaring_no_format`.
- `git/commit.rs` `stage` stays one function: its stale-spelling branch needs a case-folding filesystem, which no test has, so T076 moved none of it.
- `backup/mod.rs` `check_out_backup`'s `if let Ok(tracked)` and `backup_open/` `Staged::record`'s `let _ = self.write_record(..)`: a failure only skips the checkout's record, so the abandoned download is kept rather than swept (brief, "Retained downloads"). T086 keeps the first, named as intended.
- `backup/mod.rs` `Backup::coverage` answers `Coverage::Unknown` for any failed read: it labels a draft's backup state and claims nothing it could not read.
- `backup/worker.rs` `ask_github` sends a failed `usable` read to `problem` and `record_at`, not to `check_failed`, and `mended` asks again.
- `library/apply.rs` `retire`'s `NotPutBack` gives the bare I/O error without naming where the changed file is: the aside is the journaled `retiring_path(path, n)`, and the next bring-in resumes from it, checks it again and puts a changed file back. Naming it would be a copy change.

## M5 — Confirm suspected bugs

Each task: reproduce with a failing test first. If you can't reproduce it, record the finding under "Checked, don't redo" and drop it. A suspected bug goes here and comes before other open work, because its regression test protects later moves.

## M7 — Rust backend structure

Follow-ups from the M7 review (`715df30536`); M8-review's range covers them.

- [ ] T080 — Shared Rust test builders
  - Files: `src-tauri/src/test_support.rs`, `git/fixtures.rs`, `library/fixtures.rs`, and the tests in `backup/`, `backup_open/`, `git/`, `paths.rs` and `library/commands.rs`; [Test helpers](development.md#rust)
  - Seeded (M7 review):
    - `edit` is in both `git/fixtures.rs` and `backup/tests.rs`. "Library, init, commit" is written out in `git/mod.rs` (three times), `git/commit.rs` (three), `git/config.rs` and `library/commands.rs`, where `backup/tests.rs` has `recorded`. The laptop clone repeats in `git/transfer.rs`, `git/tree.rs` `merged_on_the_laptop` and `backup/tests.rs` `laptop`; `push_from_the_laptop` is `push_files(dir, &laptop(dir, bare), &[("dictionary.txt", Some("Tomás\n"))])`;
    - nine T077/T078 tests repeat `backed_up`'s body with another Git, and six tests, one in `library/commands.rs`, build `Backup::start(Setup { … })` by hand, each differing in one field: add `backed_up_with(dir, git, timing)` and `setup(dir, git) -> Setup`;
    - `paths.rs` `a_trial_reaches_github_only_through_its_own_git_settings` rebuilds `backup/tests.rs` `github_with`, and `backup/tests.rs` `anonymous` repeats `Paths::anonymous`;
    - `backup_open/tests.rs` `entries` copies `TempDir::names`; `removal_storage`, `backup/tests.rs` `staged_folders` and an inline `starts_with(".tir-open-backup-")` list a folder's entries by prefix three ways; 11 `backup_open/tests.rs` tests repeat `TempDir`, `Screenplays` and `Destination::choose(…, || panic!("picker"))`;
    - `library/fixtures.rs` `snapshot` and `backup/tests.rs` `library_files` both walk a folder tree, and `git/fixtures.rs` `within_a_minute_of_now` and a `library/listing.rs` test both compute now in milliseconds;
    - `project_fixture(name, 2)` and `manifest_by_id` build the same `project.json` shape apart;
    - `a_standing_git_could_not_read_is_not_taken_for_both_having_changes` hand-rolls a counting wrapper; `failing_at(&dir, &armed, "-g", 5)` should replace it (counted by reading, so confirm with a mutation);
    - `git/tree.rs` `after_a_walk_that_failed_at` builds `DraftDates`' private state by hand; fail a walk through `wrapped`, as the neighbouring test does;
    - `settings::library_in` and `test_support::library_in` share a name for different things.
  - Done when: each builder exists once, in `test_support` or a fixtures module, and development.md lists the shared ones; a `cargo test -- --list` diff shows no test lost; each rewritten test fails under `mise run mutate`. `cargo-test` (whole crate), `clippy`.

- [ ] T081 — Pin the incoming-work journals and sync's untested refusals
  - Files: `src-tauri/src/sync/forward.rs`, `sync/combine.rs`, `library/apply.rs`, `backup/tests.rs`
  - Seeded (M7 review):
    - no test reads a literal `tir-forward.json` or `tir-combine.json`. Journals are an on-disk format, so a renamed field would leave the previous build's journal unreadable ("Tir cannot read the unfinished incoming changes") with no test failing;
    - `apply_application`'s directory sync for a write a previous run already finished has no test; `failing_syncs` can fail `files::create_new`'s sync after it publishes. Architecture states the rule only under Export; state it under Incoming work too;
    - `recover_forward_here`'s "another git operation or branch is active" refusal, and its rejection of a journal whose `from` equals `to` or is not an ancestor of `to`, have no test;
    - `planned_writes`' "writes … more than once" refusal and its "is not in the history Tir planned from" failure have no test.
  - Done when: one test per journal recovers from literal bytes and fails when a field is renamed, and each path above has a test that fails under `mise run mutate`. `cargo-test backup:: sync:: library::`, `clippy`.

- [ ] T082 — Untested fallbacks in drafts, backup opening, ignore checks and start-up
  - Files: `library/draft.rs`, `backup_open/mod.rs`, `git/ignore.rs`, `dialogs/message.rs` and their tests
  - Seeded (M7 review):
    - `draft.rs`: `withdraw_unpublished`'s `Ok(true)` (counts as published), keeping the renamed files when the manifest cannot be read, syncing `drafts` before publishing the manifest on a plain rename (only the ignored VFAT test covers it), and `delete_draft`'s sync-failure and re-name-failure branches;
    - `backup_open/mod.rs` `Staged::install`: a failed put-back ("…could not put the original folder back. It is kept at …") and the Drop path where the download was handed over and is not swept; `refusing_renames` can refuse the second exchange;
    - `git/ignore.rs`: architecture says new paths are checked against `.git/info/exclude`, with or without a planned `.gitignore`, but no test writes that file;
    - `dialogs/message.rs` `refuse_start` builds four visible messages that only a WebKitGTK trial has checked; extract a pure `refusal(&Refused, &Paths)` giving title, body and exit code, and pin each.
  - Done when: each guarantee has a test that fails under `mise run mutate`, and no production path gains a `cfg(test)` branch. `cargo-test library:: backup_open:: git:: dialogs::`, `clippy`.

- [ ] T083 — Test-only hooks in sync's and apply's signatures
  - Files: `sync/forward.rs`, `sync/combine.rs`, `library/apply.rs`, `backup/mod.rs`, `backup/tests.rs`, `files.rs`, `test_support.rs`
  - Seeded (M7 review):
    - `after: impl FnMut(usize) -> io::Result<()>` runs through `fast_forward_with`, `forward`, `ForwardPlan::apply`, `combine_with`, `combine_here` and `apply_application`. Production always passes `|_| Ok(())`, and `fast_forward_with` and `combine_with` are `pub(crate)` only for `backup/tests.rs`. T075 moved library's per-function closures onto the `SimulatedVolume` seam; stopping after the nth publish could go the same way;
    - `fast_forward_with` runs `recover_forward` again, though its one production caller, `backup/mod.rs` `bring_in_here`, has just run it under the same lock;
    - incoming case-alias discovery (`apply.rs` `DiskNames::locate` and `stored_spelling`, and the `Alias` arms of `exact`) runs only on the manual VFAT pass, because `alias_application` injects aliases elsewhere. It restates the rule `files::spelling_alias` holds, which `folding_case` drives.
  - Done when: no production signature carries `after`; the interruption tests and `incoming_changes_remove_aliases_first_and_manifests_last` still stop at the same writes; a normal-suite test shows `prepare_application` recording an alias it finds on disk and refusing one that is not among the planned removals. `cargo-test backup:: sync:: library::`, `clippy`; the case-alias tests also on VFAT.

- [ ] T084 — Error kinds the page reads
  - Files: `src-tauri/src/error.rs`, `dialogs/`, `library/`, `settings.rs`, `accessibility.rs`, `git/mod.rs`; `src/ui/ipc.ts`; architecture's Conventions
  - Seeded (M7 review): Rust sends `changed`, `refused`, `taken` and `other`, but the page reads only `changed` (`library.ts` `withSaveFailures`), and like refusals land in different kinds: export's "already exists … Tir won't replace it" and the import refusals are `other`, library's "already in the library" is `taken`, the NUL announcement and `keeps_library` are `refused`, and `git::Error::Refused` becomes `other`. In Rust, only `listing.rs` `project_file_problem` matches `Refused`, and only tests match `Taken`.
  - Change: send only the kinds the page reads, keeping Rust's variants for its own matching, or classify every refusal the same way.
  - Done when: each wire kind has a page reader or is gone, `error.rs`'s serialisation test pins every remaining kind, visible messages are unchanged, and Conventions names the kinds. `cargo-test`, `clippy`, `vitest src/ui`, `tsc`.

- [ ] T085 — Crate-wide shared types and conventions
  - Files: `files.rs`, `library/mod.rs`, `library/commands.rs`, `library/apply.rs`, `git/commit.rs`, `instance.rs`, `backup/mod.rs`, `lib.rs`, and the modules that mix visibilities
  - Seeded (M7 review):
    - `library::Folder` and `git/commit.rs` `FileIdentity` are the same `{device, inode}`, and `instance.rs` `same_folder`, `files.rs` `is_open_file` and `Disk::spelling_alias`, and `apply.rs` `stored_spelling` compare `(dev, ino)` by hand. `backup_open/record.rs` `Stamp.identity` stays `(u64, u64)`: it is part of the pinned `checkout.v1` bytes;
    - `Library` and `backup::Setup` both carry `root`, `held` and `busy`, copied in `lib.rs` `launch`, and "the root or why there is none, then `still_held`" is written in `backup::held_root` and `library::commands::attempt`;
    - `.lock().unwrap_or_else(|poisoned| poisoned.into_inner())` is in `backup::lock` and six other modules;
    - `pub` and `pub(crate)` mix within `git/`, `sync/`, `settings.rs`, `instance.rs` and `backup_open/mod.rs`. Every module is private, so use `pub(crate)` throughout and let the `unreachable_pub` lint keep it.
  - Done when: one identity type, one library handle that commands and backup share, one poison policy, and one visibility convention a lint enforces. `cargo-test`, `clippy`.

- [ ] T086 — Git's boundary and `git/tree.rs`
  - Files: `git/tree.rs` → `git/{tree,dates,coverage}.rs`; `backup/mod.rs` (`check_out_backup`, `plain_name`); `backup_open/record.rs` `Footprint::add_checkout`; `library/names.rs`; `sync/validate.rs`
  - Seeded (M7 review):
    - `check_out_backup` makes the only `git.run` call outside `git/` (`ls-tree -r --name-only -z`), and `add_checkout` splits its output on NUL, copying `git/mod.rs` `paths`. Add a `Git` method that returns the tracked names as bytes, and keep the swallowed failure at the call site, named as intended;
    - `git/tree.rs` (1,350 lines) holds `DraftDates` and `draft_commit_dates`, used only by `library/listing.rs`, and the coverage reads, used only by `Backup::coverage`: move them out;
    - `backup/mod.rs` `plain_name` is a looser copy of `names.rs` `is_entry` that also accepts `\`, NUL and names over 255 bytes. Sharing `is_entry` changes `Backup::coverage` only for names Tir never makes (Unknown instead of a Git read); decide whether that is behaviour;
    - `sync/validate.rs` `Checked::of` spells the `.tir` suffix that `names::is_draft_path` holds, and is a third type named `Checked`, beside `library::Checked` and `backup::Checked`.
  - Done when: no `git.run` outside `git/`; `a_checkout_record_keeps_the_v1_format_the_next_open_reads` passes unchanged; a test covers a tracked name that is not UTF-8; `cargo test -- --list` shows no test lost in the split. `cargo-test git:: backup:: backup_open:: library::`, `clippy`.

- [ ] T087 — Library write outcomes
  - Files: `library/draft.rs`, `library/project.rs`, `library/commands.rs`, `files.rs`
  - Seeded (M7 review):
    - `publish_draft_rename` and `withdraw_unpublished` return `Result<Option<Error>, Error>`, where `Ok(Some(e))` means published but not cleaned up; `remove_unchanged` returns a bare `bool`; `Writes::save` takes `Result<bool, Error>`, so `write_draft` adapts with `.map(|()| true)`; and about eight functions take adjacent `was` and `project` strings. Name the outcomes, and pair the manifests as one `ManifestChange { was, now }`;
    - `project.rs` `move_to_trash` re-implements `files::rename_over_claimed_folder` with a plain `fs::rename`, outside the `Volume` seam. Building it like `stage_project` lets `refusing_renames` test a failed set-aside, but on a volume with `RENAME_NOREPLACE` its transient empty folder no longer appears; check that nothing recognises that folder.
  - Done when: messages and write order are unchanged, `.deleting.<pid>-<n>.tmp` names are unchanged, and the crash-interruption tests pass. `cargo-test library::`, `clippy`; the case-only tests also on VFAT.

## M8 — TypeScript core

- [ ] T046 — Pagination
  - Files: `src/core/paginate.ts`, new `paginate-cuts.ts`
  - Seeded: block grouping and cut finding (`toBlocks`, `hasContinued`, `splitPoints`, `speechCuts`, `head`, `tail`) share a file with the `Pager` placement. `placeSpeech` repeats the `if (!cut)` fallback. `cuts` and `speechCuts` repeat the `minSplitLines` filter.
  - Done when: breaks are identical and `pagination-timing` doesn't regress. If `calibration/` is present, `mise run parity` shows no difference from before. `vitest src/core/paginate.test.ts src/core/script-map.test.ts src/core/pdf.test.ts src/core/layout.test.ts`, `tsc`, `biome src/core`.

- [ ] T047 — Layout and the script map
  - Files: `src/core/layout.ts`, `script-map.ts`, `format.ts`, `fixtures/scripts.ts`
  - Seeded:
    - `wrap` runs about 70 lines;
    - `place` takes six parameters, and `element` is used only for `centred`;
    - the `LayoutCache` key uses `ELEMENT_TYPES.indexOf` on every call;
    - `graphemeCount` and `graphemeStarts` repeat the complex-script check;
    - `pageAt` reads pairs by index with `as number` casts;
    - the constructor mixes page scanning with scene collection;
    - no other task owns `format.ts`, which holds the capitals rule since T033, or the shared test fixtures; their comments are this task's.
  - Done when: layout is identical and `pagination-timing` doesn't regress. `vitest src/core/layout.test.ts src/core/script-map.test.ts src/core/paginate.test.ts`, `tsc`, `biome src/core`.

- [ ] T048 — Combining divergent libraries
  - Files: `src/core/combine.ts`, `combine.test.ts`
  - Seeded:
    - `combine` (about 165 lines) holds three branches: project clash, draft clash and root files;
    - `combineProject` re-keys identities inline;
    - `copyName` and `unionWords` are exported only for tests;
    - `topFile`'s doc says `.gitignore` is combined, but only `dictionary.txt` is merged, which is all the brief asks: fix the doc, not the code;
    - (T042) the module comment still names `src-tauri/src/sync.rs`; the plan is now applied by `src-tauri/src/sync/combine.rs`;
    - (M7 review) `unionWords`' doc names `library.rs`, now `src-tauri/src/library/`.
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
  - Files: `src/core/fountain/read.ts`, `inline.ts`, `write.ts`, `losses.ts`, `syntax.ts`
  - Seeded: `splitLines` and `classify` mix tokenising, notes and boneyard, and classification. `parseInline` mutates a `positions` out-parameter. `Styled` and `StyledText` are two shapes for one idea. A test-local `visibleStyles` shadows the export.
  - Done when: a separate tokenise step returns lines plus omissions. A test pins an omission column after a note-only line. `vitest src/core/fountain src/core/import-report.test.ts src/core/clipping.test.ts`, `tsc`, `biome src/core`.

- [ ] T052 — FDX reader and the shared span walk
  - Files: `src/core/fdx/read.ts`, `fdx/write.ts`, `fdx/format.ts`, `fountain/inline.ts`
  - Seeded: `lostFormatting` mutates `settings.seenFontAttributes`. `readTitlePage` packs about 110 lines of heuristics. `elementRuns` repeats the span walk from `fountain/inline.ts` `styleSets`.
  - Done when: imports and reports are unchanged, and there is one span-walk helper. `vitest src/core/fdx src/core/fountain src/core/import-report.test.ts`, `tsc`, `biome src/core`.

- [ ] T071 — Project file versions and identities
  - Files: `src/core/project-file.ts`, `project-file.test.ts`; UI callers of `withNewDraft` (`library.ts`)
  - Seeded (T032's review): `readDraftInfo(…, identified: boolean)` and `withNewDraft(…, id?)` select behaviour through a flag or an optional parameter; `readData`'s `version === 2` and `writeProject`'s literal `1` are unnamed versions.
  - Done when: the version 1 and version 2 paths are named, not flagged, and `project.json` output is unchanged. `vitest src/core/project-file.test.ts src/ui/drafts.test.ts src/ui/projects.test.ts`, `tsc`, `biome src/core src/ui`.

- [ ] M8-review — Review M8
  - Range: M7-review commit..HEAD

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
  - Files: `src/ui/sync.ts`, `combining.ts`, `backup.ts`, `status-indicator.ts`
  - Seeded:
    - `combining.ts` `atLaunch` and `Sync.combine` both run describe → `planFor` → combine → retry on stale;
    - `after()` and `combine()` repeat the arrival tail;
    - `Fate`/`fateOf` overlaps `PlannedFate`/`fateUnder`;
    - two different `waiting` functions share a name;
    - the "The library changed during Load…" literal is inline;
    - `backupHalf` and `backupPanel` switch separately over the same states, which should become one `STATE_COPY` table;
    - T034 left the comments in `status-indicator.ts`, which draws `backup.ts`'s indicator;
    - (T042) the module comments of `combining.ts` and `sync.ts` still name `src-tauri/src/sync.rs`, now split into `src-tauri/src/sync/`;
    - (T041) Rust never publishes `paused` without `refused`, so `BackupStatus.refused`'s "null when this machine has commits of its own too" and `backup.ts`'s two `?? NOT_BROUGHT_IN` fallbacks are dead;
    - (M7 review) `backup.ts`'s module comment names `backup.rs`, now `src-tauri/src/backup/`;
    - (M7 review) `ipc.ts` `bring_in` still sends `{ keep, mayDelete }`, so `lib.rs` `bring_in` turns a flag back into `sync::forward::Keep`: send the `Keep` shape from the page.
  - Done when: there is one retry loop and one arrival tail. `vitest src/ui/sync.test.ts src/ui/combining.test.ts src/ui/backup.test.ts`, `tsc`, `biome src/ui`.

- [ ] T054 — Saver, title-page fields and worker fallback
  - Files: `src/ui/saving.ts`, `title-page.ts`, `src/core/model.ts`, `pdf-export.ts`, `pdf-fonts.ts`, `draft-texts*.ts`, `pdf.worker.ts`
  - Seeded:
    - `saving.ts` holds `Saver`, `closer`, `backupOpener`, `textsInWorker`, the save plugin and `sameTitlePage`;
    - `sameTitlePage` lists the fields by hand and `title-page.ts` `TEXT_FIELDS` repeats them, so they belong in one `TITLE_PAGE_FIELDS` in core;
    - `textsInWorker` and `makePdf` share one worker-with-fallback pattern and one error conversion;
    - `DraftChanged`'s doc says `SaveSide.write` rejects with it; since T035, `reconcileCopy` does too.
  - Done when: a test shows that a change to each title-page field marks the draft dirty, and there is one worker helper. `vitest src/ui/saving.test.ts src/ui/pdf-export.test.ts src/ui/drafts.test.ts`, `tsc`, `biome src/ui src/core`.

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
    - (T041) `resume_backup` and `back_up_now` both run `Backup::now`: make the page's resume call `back_up_now`, drop `resume_backup` from `lib.rs` and `ipc.ts`, and include the backup panel's Resume in the trial;
    - (M7 review) `dev-fixtures.ts`'s module comment points to architecture's "Measuring the editor", now in development.md.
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
    - `sceneSidebar` mixes list rendering with its plugin, and builds its elements by hand rather than with `dom.ts` `el` and `button`;
    - (M7 review) comments in `file-names.ts` name `git.rs` and `library.rs`, and `library.ts`'s module comment names `src-tauri/src/library.rs`; both are now folders.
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
  - Range: M9-review commit..HEAD. Also run `mise run check`, then retire this file if nothing is open.

## M11 — Diagnostic tools (outline)

Goal: apply the same rules to `tools/`: `parity/` (`rebuild.ts` is 799 lines), `editor-timing/`, `editor-placement.ts`, `editor-checking.ts` and `inspector.ts`. They are diagnostic, so lowest priority. Rough tasks: survey and split `tools/parity/rebuild.ts`; move the editor tools' trial setup onto T079's kit. Detail this milestone when work reaches it.
