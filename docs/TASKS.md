# Tasks: Tir code quality

Rules: [refactoring](refactoring.md).

## Status

- Next: T108
- Last done: T055 (`55e7f4e`)
- Last review: `0c6d6205e0`
- Notes for the next session: none beyond the task entries.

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

## M9 — UI shell and persistence

- [ ] T108 — The trial kit runs its own display and launch
  - Files: `tools/trial/main.ts`, `trial.ts`, `capture.ts`; [Before and after a refactor](development.md#before-and-after-a-refactor), [Xvfb placement trial](development.md#xvfb-placement-trial)
  - Seeded (T054, T055): each session hand-writes a script that starts Xvfb, xsettingsd and Openbox from `nix build` store paths, and another that launches `mise run dev` with the isolated-trial environment and the inspector, then closes the window with a `wmctrl` it also has to build. T055 also lost runs to three limits the kit leaves to each driver: `capture` does not wait for the settings file, Tir ignores `glance_at_github` within 30 s of its last ask, and `mise run dev` exits only once the window closes.
  - Change: add `display start|stop` (pids under `tir-trial/`), `launch` (background, returns once the inspector answers and the page has loaded) and `close` (closes the window and waits until it and the dev server are gone) to `mise run trial`; make `capture` wait until the settings file stops changing; export a helper that glances at GitHub every few seconds until a page condition holds. Then replace the hand-written steps in development.md with the commands.
  - Done when: a fresh session can run a before/after trial with `mise run trial` commands and a driver alone; a `diff` of two runs of one driver on unchanged code shows nothing but push timing. `tsc`, `biome tools`.

- [ ] T056 — Popovers, dialogs and Escape
  - Files: new popover/dialog helper; `projects-screen.ts`, `draft-menu.ts`, `backup-panel.ts`, `title-page.ts`, `desk.ts`, `shortcuts.ts`, `toolbar.ts`, `find-bar.ts`
  - Seeded: outside-click close, Escape and positioning are rewritten in four or more components. There are five or more form-dialog builders. Escape listeners attach to `window`, `document` or the element, in capture or bubble phase, inconsistently. Up/Down menu navigation is written three times (`toolbar.ts` `FoldMenu`, `draft-menu.ts`, `projects-screen.ts`). Only the Projects row menu moves focus in when no item has it (after a click in its padding, or `screen.focus()`). It also closes on Tab and Shift+Tab itself, with focus going on from its More button, because it sits at the end of the screen rather than after its button (T070). Keep those `projects-screen.test.ts` cases passing.
  - First add behaviour tests for the `draft-menu` and `title-page` Escape and focus return, which have none, and for `desk.ts` `Desk`'s Esc to the script and its one-time toast on first reaching a bar (T055). happy-dom has no layout, so F6's reachability needs the WebKitGTK trial.
  - Done when: one popover helper and one form-dialog builder. Escape order and focus return are identical in WebKitGTK on every affected panel, along with F6 cycling. `vitest src/ui`, `tsc`, `biome src/ui`.

- [ ] T057 — Projects screen and draft actions
  - Files: `src/ui/projects-screen.ts`, `projects.ts`, `drafts.ts`, `writing-window.ts`, `library.ts`, `sidebar.ts`, `src/core/import-report.ts`, `src/core/file-names.ts`
  - Seeded:
    - `projects-screen.ts` (814 lines) holds the list, dialogs, the import report and an embedded backup panel;
    - `importReport` computes scenes, characters and pages in view code, and that computation belongs in core;
    - `exclusive` and `queue` in `projects.ts` duplicate sequencing with different error policies;
    - `changeDraft` mixes state changes with exports, and `writing-window.ts` `runDraftAction` discriminates its result on `"opening" in result`;
    - `Project.files` and `edited` are maintained by hand in three `library.ts` functions;
    - (T055) `library.ts` now holds the saver's side, `librarySaves`, and `createProjectTellingWarning`, and imports `FIRST_DRAFT`, `projectName` and `UNTITLED` from `opening.ts`, which imports its types: give the saver's side a home of its own if that reads better;
    - `sceneSidebar` mixes list rendering with its plugin, and builds its elements by hand rather than with `dom.ts` `el` and `button`;
    - (T079) `tools/trial/commands.ts` rebuilds `library.ts` `renameDraft`'s checkpoint: change both together. The pristine trial holds nothing to import, so the import trial needs a Fountain or Final Draft file, which `tools/trial/trial.ts` `prepare` could write.
  - Done when: the view renders only. There is one queue with an explicit error policy. `vitest src/ui/projects.test.ts src/ui/drafts.test.ts src/core/import-report.test.ts`, `tsc`, `biome src/ui src/core`. A WebKitGTK trial covers Projects, import with a report, rename and delete.

- [ ] T058 — Stylesheet
  - Files: `src/ui/app.css`, `theme.css`
  - Change: remove selectors that nothing uses (grep each one across `src/` and `index.html`), merge the repeated `body.focus` rules, and drop prototype-reference comments. Keep cascade order. Split by surface only if the result is clearly easier to navigate.
  - Done when: screenshots before and after in a WebKitGTK trial (Projects, writing window, focus mode, every dialog and popover, backup panel) show no difference. `biome src/ui`.

- [ ] T106 — One builder for an initialised library
  - Files: `src-tauri/src/test_support.rs`, `git/commit.rs`, `git/ignore.rs`, `git/mod.rs`, `git/transfer.rs`, `git/tree.rs`, `git/dates.rs`; [Test helpers](development.md#rust)
  - Seeded (T104): eight tests write out `sandboxed(&dir)`, `library_in(&dir.0)` and `git.init(&root)` in turn (`commit.rs` twice, `ignore.rs` three times, `mod.rs`, `transfer.rs`, `tree.rs`), `git/dates.rs` `dated_library` starts the same way, and `test_support` `recorded_in` does it before its first commit.
  - Done when: one `test_support` builder makes a library repository with no commit, `recorded_in` builds on it, and development.md lists it; a `cargo test -- --list` diff shows no test lost. `cargo-test git:: backup::`, `clippy`.

- [ ] T107 — `bring_in` takes what to keep as one value
  - Files: `src-tauri/src/lib.rs`, `sync/forward.rs`; `src/ui/ipc.ts`, `sync.ts`, `sync-wiring.ts`, `launch.ts`; `tools/trial/commands.ts`
  - Seeded (T053): `bring_in(keep: Option<String>, may_delete: bool)` takes a flag that matters only with a draft to keep, which `lib.rs` maps onto `sync::forward::Keep`; `sync.ts` `Keeping` mirrors the pair, and its `mayDelete` also says whether the editor holds. (T079) The trial kit's `commands` probes library commands only: first add `bring_in`, `describe_divergence` and `combine` to `tools/trial/commands.ts`, or drive them from a page that `other` has put behind.
  - Done when: one tagged value says what to keep on both sides, and a WebKitGTK trial shows the same incoming change, Load and remote deletion before and after. `vitest src/ui/sync.test.ts`, `tsc`, `biome src/ui tools`, `cargo-test sync:: backup::`, `clippy`.

- [ ] M9-review — Review M9
  - Range: M8-review commit..HEAD

## M10 — Editor surface

The riskiest milestone, saved for last. Typing probes and WebKitGTK checks apply to every task here.

- [ ] T059 — Key and command records; one plugin list
  - Files: `src/ui/commands.ts`, `shortcuts.ts`, `toolbar.ts`, `top-bar.ts`, `undo.ts`, `editor.ts`, `editor-harness.ts`
  - Comments: `editor.ts`'s are T064's and `toolbar.ts`'s T061's.
  - Seeded:
    - `editor.ts` `statePlugins` and the harness `stateOf`/`keyPlugins` write the plugin order twice, and the harness omits some plugins;
    - `SHORTCUTS` hard-codes key labels that the records already hold;
    - `ELEMENT_NAMES` lives in `toolbar.ts`;
    - `commands.ts` mixes the commands, the `FORMATS`/`ELEMENT_KEYS` records, `keyLabel` and the dual-dialogue rules;
    - `retype` returns step indices that its caller maps;
    - `editor-harness.ts` writes out per-type element builders that `src/core/fixtures/scripts.ts` exports;
    - (T101 review) `cueOf`, `nextCue` and `sitsBeside` restate `format.ts` `speechAt` and `speechPairedWith` over nodes, and `sitsBeside`'s doc still points at `paginate.ts`'s `toBlocks`: share the rule or name it.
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
  - Seeded: `spelling.ts` (729 lines) holds squiggles, dictionary words, the menu, the plugin and `Live`. The `workerChecker` fallback re-implements the worker's request handling. `spellCheck` builds its status element by hand rather than with `dom.ts` `el`. (T054) `worker-calls.ts` `WorkerCalls` and `answerCalls` are the request and answer protocol, with its fallback to the interface thread, that saves and the PDF use; `workerChecker` and `spelling.worker.ts` write their own.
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

Goal: apply the same rules to `tools/`: `parity/` (`rebuild.ts` is 799 lines), `editor-timing/`, `editor-placement.ts`, `editor-checking.ts` and `inspector.ts`. They are diagnostic, so lowest priority. Rough tasks: survey and split `tools/parity/rebuild.ts`; move the editor tools' trial setup onto `tools/trial/` (T079 moved `editor-checking.ts` `prepare` and `until`; `editor-timing` and `editor-placement` still launch on their own trials); replace `parity/rebuild.ts` `POINTS` and `LINE` and `parity/write-pdf.ts` `POINTS` with `format.ts` `POINTS_PER_INCH` and `LINE_PT` (T102 review). Detail this milestone when work reaches it.
