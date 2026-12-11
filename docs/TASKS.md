# Tasks: Tir code quality

Rules: [refactoring](refactoring.md).

## Status

- Next: T117
- Last done: T114 (`e1fb510`)
- Last review: `80e87ffc19`
- Notes for the next session: T117–T120 come before T115; see [Release safety](#release-safety). The writer chose a `stable` install branch (T119).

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

## M5 — Bugs

Each task: reproduce with a failing test first. If you can't reproduce it, record the finding under "Checked, don't redo" and drop it. A suspected bug comes before other open work, because its regression test protects later moves.

- [ ] T117 — The release build's pnpm dependency hash
  - Files: `flake.nix` (`pnpmDeps` `hash`), `AGENTS.md` (the lockfile invariant)
  - Seeded (verification session, 2026-12-11):
    - `878053d` (T020, 2026-12-08) added `happy-dom` to `package.json` and `pnpm-lock.yaml`, but `fetchPnpmDeps`'s `hash` last changed in `4fb8191` (2026-11-28) (`git log -G'hash = "sha256-' -- flake.nix`). `nix build --no-link .#tir` at `3bc5b85` fails: hash mismatch in `tir-pnpm-deps`, specified `sha256-UBLxjLm9EClT/HogApRd5edUuDFKOIBGkRAo9Uycw5U=`, got `sha256-+V8RnYxpJHiJCLgjubPkWnY+zyqOt35bo8pCyIra8T0=`. A store that still holds the old output for the specified hash reuses it and builds without complaint, so check with that path absent;
    - `fetchPnpmDeps` runs `pnpm install --force`, which fetches every platform's optional binaries (Biome's for Windows, macOS and Android among them) so that the hash is the same on every machine. Whether pnpm's `supportedArchitectures` can narrow that under `fetchPnpmDeps` is unchecked: read the current pnpm and nixpkgs documentation, and if it can, make it its own task, since it changes the hash;
    - this is how Tir blocks the writer's NixOS updates. The writer's system flake (`~/Hermes`) takes `tir.url = "github:phagmaier/tir/main"`, and `hermes-update` runs `nix flake update` on every input, then `nh os switch`, and restores the old lock when the switch fails. Hermes's lock moved almost daily until `8612906` (2026-12-08 02:10), which pins Tir `ba12d7f`, the last commit before `878053d`; it has not moved since. Hermes's nixpkgs input (`nixos-unstable`, `c555305`) does not reach Tir's build, which uses Tir's own `flake.lock`.
  - Reproduce: `nix build --no-link .#tir` fails on the fixed-output hash as above; if `main` has moved, record the new got hash in the commit.
  - Done when: `nix build --no-link .#tir` succeeds from a clean tree with the hash Nix reports; one line beside AGENTS.md's lockfile invariant says a change to `pnpm-lock.yaml` updates `pnpmDeps` `hash` in the same commit, checked with `nix build --no-link .#tir`; the session report tells the writer the next `hermes-update` can pick Tir up (don't run it, and don't touch Hermes). No app code changes, so no app checks.

## Release safety

`main` is the release channel: README installs `github:phagmaier/tir/main#tir`, and the writer's system flake builds that branch on every system update, so a commit that fails `nix build .#tir` reaches installs and stops the writer's NixOS updates (T117). These tasks come before T115 for that reason. They change no app code.

- [ ] T118 — CI fast lane on GitHub
  - Files: new `.github/workflows/`; [development](development.md) (a CI section)
  - Seeded (verified 2026-12-11):
    - `phagmaier/tir` is public, with Actions enabled (`allowed_actions: all`), no `.github/`, and no branch protection or rulesets. GitHub-hosted standard runners cost nothing for public repositories;
    - every one of the 347 commits was pushed straight to `main`, and no pull request has been opened, so a check on push reports after the fact; T119's `stable` branch keeps failures from installs;
    - `biome`, `tsc` and `vitest` need Node and pnpm alone (AGENTS.md shorthands). `vitest run` also takes `tools/**/*.test.ts`, and `src/core/purity.test.ts` spawns `tsc`. No test reads the ignored `calibration/`, and a fresh clone has none. `mise install` would also fetch the pinned Rust, so install only `node` and `pnpm` in this lane;
    - only building the flake catches T117's breakage, and only when the runner's store lacks the old `tir-pnpm-deps` output: a cache restored from an earlier run would reuse it under a stale hash, so don't carry that path between runs, or build it with `--rebuild` when `pnpm-lock.yaml` or `flake.nix` changes. On the desktop the build took 19 min and stopped at the hash, before the Rust build, mostly waiting on one npm download throttled to about 1 KB/s, so measure the lane's time on the runner;
    - candidate actions, all maintained in December 2026: `jdx/mise-action`; `cachix/install-nix-action` or `DeterminateSystems/nix-installer-action`; for the store between runs `DeterminateSystems/magic-nix-cache-action` or `nix-community/cache-nix-action`. Read their current documentation before choosing, and pin each by commit;
    - AGENTS.md Gotchas: `backup::`, `github::tests::stops_a_request_that_outlasts_its_time` and `git::dates` are timing-sensitive, so the whole crate runs only in the nightly lane, never on every push.
  - Done when: on each push to `main` and each pull request, one job on `ubuntu-latest` runs `pnpm install --frozen-lockfile`, `biome check .`, both `tsc` projects and `vitest run` through mise, and a second runs `nix build --no-link .#tir`; a scheduled nightly job, also started by hand (`workflow_dispatch`), runs `nix develop --command mise run check` when `main` has moved since its last run; every workflow grants `contents: read` only. A green run of each job on `main`, and a red run of each fast job on a throwaway branch (one Biome error, one wrong `pnpmDeps` `hash`), deleted afterwards. development.md's CI section says what each lane runs, its measured time, and that a nightly failure in a timing-sensitive test is rerun once before it is diagnosed. Workflow files pass `actionlint` (from nixpkgs).

- [ ] T119 — Installs follow a `stable` branch
  - The writer chose this on 2026-12-11 over a failure email alone (a broken `main` still reaches installs) and over requiring checks on `main` (every session would push a branch and wait for CI before moving `main`). Pushes to `main` stay as they are.
  - Files: a new workflow in `.github/workflows/`, README ("Install"), development.md's CI section; Hermes's `flake.nix` `tir.url` is the writer's, changed in a Hermes session under Hermes's own rules
  - Seeded (verified 2026-12-11):
    - README installs and upgrades from `main`. The writer installs Tir only through Hermes (`tir.url = "github:phagmaier/tir/main"`, on both hosts); `nix profile list` is empty on the desktop;
    - the gh login on the desktop has admin rights on the repository, so a session can create the branch and its ruleset.
  - Build: a workflow that runs when T118's workflow completes on `main` (`workflow_run`), and only when both fast jobs passed, fast-forwards `stable` to that run's commit. It refuses anything but a fast-forward, so an older run finishing late never moves `stable` back. It alone has `contents: write`. A ruleset on `stable` blocks force pushes and deletion. `stable` starts at the first commit after T117 whose fast jobs pass.
  - Done when: on a throwaway pair of branches standing in for `main` and `stable`, a commit that fails a fast job leaves the stand-in for `stable` where it was and a passing one moves it, after which the workflow is pointed back at `main` and `stable` and both branches are deleted; README installs `github:phagmaier/tir/stable#tir` and says `main` is development; development.md says how `stable` moves; the session report gives the writer the exact Hermes line, `tir.url = "github:phagmaier/tir/stable";`. Workflow files pass `actionlint`.

- [ ] T120 — Monthly `flake.lock` bump
  - Files: `flake.lock`, `flake.nix` (the nixpkgs comment, and `pnpmDeps` `hash` if the bump changes it), development.md ("Setting up a machine")
  - Seeded (verified 2026-12-11):
    - `flake.lock` has not changed since `c9a85c3` (2026-11-26). It pins `nixos-26.11` at `2786a2a` (2026-11-21); that branch has moved 5,405 commits since;
    - `flake.nix` says the lock pins the same nixpkgs revision as the writer's NixOS system, so that WebKitGTK's Mesa matches the graphics driver. That no longer holds, by the writer's choice: Hermes follows `nixos-unstable` (`c555305`, 2026-12-01) and builds Tir with Tir's own lock ("Keep Tir on the nixpkgs revision its GTK/WebKitGTK stack was tested with"). The installed Tir links `mesa-libgbm` 26.1.3 under the system's Mesa 26.3.1 driver and runs;
    - a bump can change `pnpmDeps` `hash`, since the hash covers what nixpkgs' pnpm and `fetchPnpmDeps` fetch;
    - a scheduled workflow that opens the bump as a pull request isn't worth it: the repository uses no pull requests, a pull request opened with a workflow's `GITHUB_TOKEN` starts no workflow runs, so it would get no checks, and a bump needs a WebKitGTK comparison CI cannot make.
  - Done when: one commit holds `nix flake update nixpkgs` and any hash change; `nix build --no-link .#tir` and `check` pass; the trial kit's `surfaces` flow with `--pictures`, run before and after the bump, is compared with `mise run trial diff`, and each difference is explained by the GTK or WebKitGTK change, or the bump is held back with the reason in findings.md ("Desktop stack"); development.md says the lock is bumped in the first session of each month, and sooner for a WebKitGTK security release, with these checks; `flake.nix`'s comment states that policy.

## M9 — UI shell and persistence

Follow-ups from the M9 review (`80e87ffc19`); M10-review's range covers them.

- [ ] T115 — Interface test builders
  - Files: `src/ui/fixtures/projects.ts`, `fixtures/saving.ts`, `fixtures/keys.ts`, and the tests below; [Test helpers](development.md#typescript)
  - Seeded (M9 review):
    - a `Project` is written out by hand in the `opening`, `draft-menu`, `library-saves`, `sync-wiring`, `writing-window`, `backup-wiring` (an inline `Place`), `launch` (its listing), `drafts` and `library` tests and `fixtures/saving.ts` `project` (exported, used only by `salt`), with `version` `""`, `"1"`, `"v1"` or `"… as listed"`: build each with `fixtures/projects.ts` `listedProject`, given the files or version a test needs;
    - the Escape recorder (`escapesPassedOn`, a document capture listener never removed) and `pressEscape` are written out in the `find-bar`, `draft-menu`, `backup-panel`, `title-page`, `shortcuts` and `projects-screen` tests: share them from `fixtures/keys.ts`;
    - `projects-screen.test.ts`'s `shown()` and `showing()` each build the recording fake `projects` and their own `button` and wait helpers (`flush`, `settled`), and `showing`'s `source` shadows the module's;
    - `sidebar.test.ts` and `scene-focus-control.test.ts` each build a fake `EditorView` that mounts `plugin.spec.view` and fakes `dispatch`;
    - `library-saves.test.ts` repeats `library.test.ts`'s create-project warning and packs the `untitled` case into the same test.
  - Done when: each builder exists once in `src/ui/fixtures/` and development.md's TypeScript test helpers name it; `vitest list src/ui` names the same tests before and after, apart from the merged duplicate. `vitest src/ui`, `tsc`, `biome src/ui`.

- [ ] T116 — Pin the backup panel's actions, the desk's settings and worker answers
  - Files: `src/ui/backup-panel.ts`, `backup-panel.test.ts`, `desk.ts`, `desk.test.ts`, `worker-calls.ts`
  - Seeded (M9 review):
    - `backup-panel.ts` `ask`: only "Up to date on GitHub." and "Backup resumed…" are tested. The "Still offline…" toast, both paused toasts (Resume's `status.reason ?? …`), "The backup did not finish…", the `status.problem` early return, a rejected `backUpNow` taken as nothing, Back up now disabled while `busy`, the empty-address note and Done's second press closing with the connected toast have no test;
    - `desk.ts` `Desk.set` and `show`: only the keys are tested; zoom, theme and sidebar changes, no save when nothing changed, entering focus mode (`enteredFocusMode`, then `focusScript`) and `keepScriptInPlace`'s scroll make-up are trial-covered only;
    - `worker-calls.ts`: no test has two calls in flight, so `const id = 0` survives.
  - Done when: after `mise run mutate` over those branches, each survivor is tested, dropped as unreachable, or named in the commit as a shortcut. `vitest` on the test files touched, `tsc`, `biome src/ui`.

## M10 — Editor surface

The riskiest milestone, saved for last. Typing probes and WebKitGTK checks apply to every task here.

- [ ] T059 — Key and command records; one plugin list
  - Files: `src/ui/commands.ts`, `shortcuts.ts`, `toolbar.ts`, `top-bar.ts`, `undo.ts`, `editor.ts`, `editor-harness.ts`
  - Comments: `editor.ts`'s are T064's and `toolbar.ts`'s T061's; T059 converts `commands.test.ts`'s and `shortcuts.test.ts`'s.
  - Seeded:
    - `editor.ts` `statePlugins` and the harness `stateOf`/`keyPlugins` write the plugin order twice, and the harness omits some plugins;
    - `SHORTCUTS` hard-codes key labels that the records already hold;
    - `ELEMENT_NAMES` lives in `toolbar.ts`;
    - `commands.ts` mixes the commands, the `FORMATS`/`ELEMENT_KEYS` records, `keyLabel` and the dual-dialogue rules;
    - `retype` returns step indices that its caller maps;
    - `editor-harness.ts` writes out per-type element builders that `src/core/fixtures/scripts.ts` exports;
    - (T101 review) `cueOf`, `nextCue` and `sitsBeside` restate `format.ts` `speechAt` and `speechPairedWith` over nodes, and `sitsBeside`'s doc still points at `paginate.ts`'s `toBlocks`, which is `paginate-cuts.ts`'s now: share the rule or name it;
    - (T058) `top-bar.ts` `FOLDS`'s doc names `app.css`, which now only imports `top-bar.css`, where the fold rules are, and no test pins the order in which the bar folds;
    - (M9 review) `top-bar.ts` `topBarCover`, which the editor's `topOverlay` reads, has no test.
  - Done when: one ordered plugin list is used by both the editor and the tests, and every key label comes from a record. `vitest src/ui`, `tsc`, `biome src/ui`. The WebKitGTK shortcut sheet is unchanged.

- [ ] T060 — Small editor duplications
  - Files: `src/ui/find.ts`, `projection.ts`, `jump.ts`, `formatting-check.ts`, `page-position.ts`, `editor-model.ts`, `commands.ts`, `clipboard.ts`, `status-bar.ts`
  - Comments: `clipboard.ts`'s are T063's and `projection.ts`'s T065's.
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
