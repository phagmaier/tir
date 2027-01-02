# Tir: development

[Setup](#setting-up-a-machine) · [Test helpers](#test-helpers) · [Isolated trial](#isolated-native-trial) · [Trial kit](#before-and-after-a-change) · [Changing the UI](#changing-the-ui) · [Desktop checks](#desktop-ui-checks) · [Editor measurement](#measuring-the-editor) · [CI](#continuous-integration)

## Setting up a machine

On x86-64 NixOS enable `nix-command`, `flakes` and `programs.nix-ld.enable = true` for mise's prebuilt tools. Put `mise`, `git` and `gh` (CI status) on `PATH`, then follow [checkout setup](../AGENTS.md#setup-and-ui). The [release install](../README.md#install) doesn't need mise.

Run commands from the root. [mise](../mise.toml) supplies Node, pnpm and Rust. Its `dev` and `check` tasks enter the [Nix shell](../flake.nix) for native libraries. The shell doesn't supply Rust: direct `cargo` commands below assume mise's shims on `PATH`. For blank windows or EGL/DRI errors, compare the pinned GTK/WebKitGTK stack with the host graphics driver. See [NixOS development shell](findings.md#nixos-development-shell) for linker and loader failures.

- Install dependencies separately in each worktree. Never run `pnpm exec` in a temporary tree sharing `node_modules`: it can reinstall the original tree's dependencies against the temporary store.
- If the release build misses a new source, check Git tracks it and the flake's `fileset` includes it. Git flakes can't see untracked files.
- Update nixpkgs in the first session each month or sooner for a WebKitGTK security release. Follow the [surfaces comparison](#before-and-after-a-change), running `nix flake update nixpkgs` between captures. Run `nix build --no-link .#tir` and `mise run check` with the new lock. Commit any changed `pnpmDeps` hash with it. Release only if both pass and GTK or WebKitGTK explains every native difference. Otherwise keep the previous lock and record why in [Desktop stack](findings.md#desktop-stack).

## Test helpers

Use the [focused checks](../AGENTS.md#checks). Happy DOM tests assert outcomes; [native flows](#before-and-after-a-change) compare WebKitGTK and Rust together, including writes on close. Keep both even when the steps overlap.

### TypeScript

Tests run in Node unless they opt into Happy DOM. In Happy DOM:

- Focus when a control disables differs from WebKit ([example](../src/ui/backup-panel.test.ts)). Only inputs reflect `autofocus`. Use `:not(:disabled)` instead of `:enabled`, which matches nothing. Define `ctrlKey` on a `WheelEvent` itself: the constructor ignores modifiers.
- `setRangeText` puts an `"end"` caret at the end of the value, not the replacement, so [Desk](../src/ui/desk.ts) sets it explicitly. Setting a selection in a focused script fires `selectionchange` at each step. Use [readNoSelectionBack](../src/ui/fixtures/selection.ts) to stop ProseMirror reading an intermediate collapse that WebKit never reports.

Choose fixtures by what the test needs:

- [Core](../src/core/fixtures/scripts.ts) builds elements, seeded scripts and clippings. Use [emptyTitlePage](../src/core/model.ts) for a blank page; `newTitlePage` includes “Written by”. Spell out expected reader output as literals.
- [Editor harness](../src/ui/editor-harness.ts): mark the caret with `|` or a selection with `{…}` in `stateOf` and `show`. `press` (e.g. `Ctrl-Alt-d`) and `type` drive state plugins on a fake one-line, left-to-right view. `handled: false` leaves the key to view plugins, mount props or the browser. Only `pause` advances transaction time for undo grouping. For `beforeinput` with WebKit target ranges, [mount the editor](../src/ui/editor.test.ts).
- [UI fixtures](../src/ui/fixtures/): `dialogs.ts` simulates WebKit focus; `index-markup.ts`'s `fromIndex` copies an element from `index.html`; `identities.ts`'s `drawIdentities` gives the next projects and drafts identities the test names, such as [one for each cover or a seeded run](../src/core/fixtures/identities.ts); `saving.ts`'s `inTemporaryLibrary` isolates files and timers; `mounted-editor.ts` stubs caret geometry and records scrolls; its `scrollsAsLaidOut` moves the frame with the window's scroll and sets the page's width for views and pans. In `waits.ts`, `flush` waits one macrotask, `settled` ten and `painted` a frame then a timer. Keep [drag-selection tests](../src/ui/drag-selection.test.ts) on their own 800×600 mount: hits, covers, wheel distances and the scroll limit depend on it.
- For `fate.ts` run [sync](../src/ui/sync.test.ts) and [combining](../src/ui/combining.test.ts). The former also checks format versions against Rust. Both sides read [annotated-drafts.json](../src/core/fixtures/annotated-drafts.json) and [covered-projects.json](../src/core/fixtures/covered-projects.json), so add a case there when a format changes. [Library saves](../src/ui/library-saves.test.ts) checks project creation warnings.
- Use [tool fixtures](../tools/fixtures/) for process environments and a stand-in `hyprctl`. Load trial modules through [inAnEmptyKit](../tools/trial/fixtures/empty-kit.ts) so they don't touch the real `tir-trial/`.

### Rust

```sh
nix develop --command cargo clippy --manifest-path src-tauri/Cargo.toml --locked --all-targets -- -D warnings
nix develop --command cargo fmt --manifest-path src-tauri/Cargo.toml --check
```

Run `backup::`, `github::tests::stops_a_request_that_outlasts_its_time`, `git::dates`, `git::versions::tests::stops_at_one_deadline_for_the_whole_lookup`, `library::versions::tests::a_save_completes_while_git_is_held_mid_listing` and whole-crate checks without competing checks or busy agents. The limits are 10 s per `wait_until`, under 900 ms for cancellation, 2 s per date query including setup and 5 s for a version lookup given a 500 ms deadline. Keep `backup::` in full checks: it exercises combination, journalling and publication together.

- [Shared builders](../src-tauri/src/test_support.rs): `TempDir` uses `TIR_TEST_DIR`, else `$XDG_RUNTIME_DIR` if it's a directory, else the system temporary directory. If creation of `tir-test-<pid>-*` fails, set `TIR_TEST_DIR` to writable scratch space; `TMPDIR` won't override a runtime directory. Clean up a killed run only after its process exits.
- `SimulatedVolume` intercepts `files.rs` moves, exchanges, links, spelling aliases and directory syncs, **not** plain `fs::rename`. Use `racing` before publication, removal, staging or sweep; `refusing_renames` with `the_second_rename_to` for a failed swap back; `failing_syncs` for durability failures; `folding_case` for aliases. `after_each_write` and `stopping_after_write` interrupt incoming work in `library/apply.rs`.
- Use [library fixtures](../src-tauri/src/library/fixtures.rs) for manifest changes, [Git fixtures](../src-tauri/src/git/fixtures.rs) for Tir's Git and `elsewhere` for another program. Write executables from a child as `wrapped` does: another test's fork can inherit an open writer and cause `ETXTBSY` until it execs. `failing_at` counts reads from arming; recount with a logging `wrapped` Git if the sequence changes.
- `sync::` covers validation and moves. For forward, describe and combine use [backup tests](../src-tauri/src/backup/tests.rs). Wait for `backed_up` before swapping a library directory: the first push still writes tracking refs and reflogs by path. To prove no extra fetch, count `github_asks` behind a `now()` barrier: `last_asked` precedes transfer and a sleep can end before publication.

### Case-folding volume

Use an isolated VFAT volume for case-only renames and incoming case aliases. Other `library::` tests need links and non-UTF-8 names VFAT lacks. Use `mkfs.vfat` on a small image, then `udisksctl loop-setup` and `udisksctl mount`. With the volume mounted at `$mount`:

```sh
TIR_TEST_DIR="${mount:?Set mount to the VFAT mount point}" nix develop --command cargo test --manifest-path src-tauri/Cargo.toml --locked -- library::apply:: case_only --include-ignored
```

Afterwards use `udisksctl unmount` and `udisksctl loop-delete`.

### Mutation check

Run nothing else on the tree while [mutate](../tools/mutate.ts) rewrites files. `mise run mutate <mutations.json>` takes a list of `{ name, file, find, replace, test }`. Make `find` unique; include a neighbouring line if a Rust test repeats the production line. Each distinct shell command runs once unmutated, then once per matching mutation. The tool restores the file after each attempt and on SIGINT, SIGTERM or SIGHUP. Only `killed` counts as success.

Target one test: `-- --exact backup::tests::<name>` after Cargo's options, or `mise exec -- pnpm exec vitest run <file> -t '<test name>'`. A kill doesn't identify which test failed. A filter matching no test can pass; Vitest matches a regex against the full name with ` > ` separators, so escape the `+` in `Ctrl+F`. Check the filter and whether another path, such as an earlier lock, masked the change.

## Diagnostics

`mise run parity` compares page breaks with ignored [calibration](findings.md#calibration) inputs. It's diagnostic, not an acceptance check. Neither it nor `mise run pagination-timing` needs the Nix shell. Core timing doesn't measure [editor responsiveness](#measuring-the-editor).

## Isolated native trial

**Start with fresh settings and storage.** A valid `library` setting overrides the default even with `TIR_CONFIG_DIR`. Never copy the writer's settings or point the picker at their library. Keep fixtures, imports, exports and remotes inside the trial. This isolates Tir, not the desktop: `HOME`, `XDG_CONFIG_HOME`, `XDG_STATE_HOME` and the D-Bus session are inherited.

For repeatable checks use the [trial kit](#before-and-after-a-change). For a blank trial in a graphical session:

```sh
trial=$(mktemp -d) &&
  (
    export MISE_DATA_DIR="${MISE_DATA_DIR:-${XDG_DATA_HOME:-$HOME/.local/share}/mise}" \
      TIR_CONFIG_DIR="$trial" XDG_DATA_HOME="$trial/data" XDG_CACHE_HOME="$trial/cache"
    mise run dev
  )
```

`MISE_DATA_DIR` preserves the pinned runtimes despite the new XDG data directory. Expect `settings.json`, `Screenplays/` and `Downloads/` under `"$trial"`. If Vite port 1420 is occupied, leave the other server alone. For a release trial replace `mise run dev` **inside the subshell** with `nix profile add --profile "$trial/profile" .#tir && "$trial/profile/bin/tir"`. The release wrapper disables the inspector.

### Backup trial

Prefer the kit's [local remote](../tools/trial/trial.ts). For a hand-built trial:

1. Make a local bare repository with initial branch `main` at `"$trial/remotes/OWNER/NAME.git"`. In `"$trial/gitconfig"` configure `[url "<absolute trial path>/remotes/"]` with separate `insteadOf = git@github.com:` and `insteadOf = https://github.com/` entries.
2. Map HTTPS to a separate `public/` tree in `"$trial/gitconfig-anonymous"`. Only repositories reachable there count as public.
3. Use a second clone of the **local bare repository** for the other machine. Tir's [trial transfers](../src-tauri/src/git/transfer.rs) are file-only; a shell `git push` to the library's GitHub-shaped `origin` doesn't inherit Tir's rewrites.

### Xvfb placement trial

`mise run trial display start` starts [the kit display](../tools/trial/display.ts) on `:77`: Xvfb at 1440×900 and 96 DPI, xsettingsd with unhinted text and Openbox, from the flake's nixpkgs. This gives WebKit a device pixel ratio of 1; defaults cause [false placement failures](findings.md#placement-and-text). Logs go to `tir-trial/display/` in the temporary folder. For a hand launch unset `WAYLAND_DISPLAY` and export `DISPLAY=:77 GDK_BACKEND=x11` inside the subshell. The kit's `launch` already does this.

### Driving and closing a trial

Close the window normally before stopping dev or display processes so Tir can save. For the kit, use `mise run trial close` on either screen, then `mise run trial display stop` if using Xvfb. `close` waits up to a minute for trial processes including Vite. If it can't close or processes remain, it stops them and fails. It also fails if a trial process crashes as Tir closes, naming the `coredumpctl info` to run, and waits up to two minutes more for the dump to be written. With core dumps turned off it can miss a crash. Check for a native dialog or lost display. A startup message with no main window can leave `launch` waiting ten minutes: on the kit display dismiss it with `DISPLAY=:77 xdotool key Return`.

For a hand launch target the trial window, not just its title or PID: another Tir can have the same title and a native dialog shares its PID. Use [trialWindows and closeWindow](../tools/hyprland.ts) by address on Hyprland, or `wmctrl -i -c <window-id>` on the private display under Openbox. Use an isolated display for pointer input and captures; scale CSS coordinates for `xdotool` if the device pixel ratio isn't 1. On bare Xvfb keep the pointer inside the window for keys.

### Scripted Hyprland check

This takes focus on the first Hyprland session. It replaces the kit's working trial with a short draft and changes it, so prepare afresh each time:

```sh
trial=$(mise run editor-checking --prepare) &&
  mise run trial launch --hyprland &&
  { mise run editor-checking; checked=$?; mise run trial close && (exit "$checked"); }
```

[The check](../tools/editor-checking.ts) exercises Find, F6, F8 formatting, a cue being entered beside its suggestions and F7 spelling with real keys. To [measure the editor](#measuring-the-editor) in the same window, run the probes after checking but before closing. For the kit's two projects instead see [manual runs](#manual-runs).

[sendKey](../tools/hyprland.ts) takes XKB names and modifiers (`sendKey(window, "Tab", "SHIFT")`) and targets the window even unfocused; `ISO_Left_Tab` doesn't work. To narrow the window, `dispatch` `hl.dsp.window.float({ action = "set", window = "address:…" })` then `hl.dsp.window.resize({ x = 600, y = 700, window = "address:…" })`.

### Before and after a change

**One kit at a time, across worktrees.** All use `tir-trial/` in the temporary folder, display `:77`, Vite port 1420 and inspector port 9339. `prepare` replaces the pristine copy. Every `flow` resets the working trial, launches on `:77`, drives Tir, closes it and snapshots the files saved on close. Choose new run names, even after a partial run. Capture before editing: Vite serves the working tree live.

```sh
mise run trial prepare
mise run trial display start
mise run trial flow surfaces before --pictures
# Edit, then use the same pristine copy.
mise run trial flow surfaces after --pictures
mise run trial display stop
mise run trial diff before after
```

- Choose [surfaces](../tools/trial/flows/surfaces.ts) for the writing window, menus, backup panel and the title page at 390 and 586 × 300, [drafts](../tools/trial/flows/drafts.ts) for draft actions, exports, a comparison and the screenplay overview, [versions](../tools/trial/flows/versions.ts) for earlier versions, restore and a drag below the preview's foot, [pdf](../tools/trial/flows/pdf.ts) for a 120-page export, [projects](../tools/trial/flows/projects.ts) for library changes, imports and Filter projects, [sidebar](../tools/trial/flows/sidebar.ts) for scene navigation or [sync](../tools/trial/flows/sync.ts) for incoming changes and Find with Replace beside Load at 390 × 400 and 390 × 300.
- `--pictures` captures every step, not just selected steps. `--light` or `--eink` starts in that theme instead of dark. `surfaces` goes round all three, naming each switch capture for the theme shown. Compare like themes: every snapshot includes settings.
- `--bookmarked` adds a bookmark and the note “Quartz private” to the first word of each prepared or incoming draft through [bookmarked.ts](../tools/trial/bookmarked.ts). Run `mise run trial compare-bookmarked <plain> <bookmarked>` on paired runs of `drafts`, `versions` or `sync`. It checks every step's `files/`, expecting exact draft bytes including both identities and ranges (shifted by the text typed before exports), and identical copies, exports, settings and manifests. Use `diff` separately for history, markup, focus and pictures.
- `diff` compares run folders without global or system Git config or external diff. Exit 0 means identical, 1 different, 2 a missing run. Check `files/` and `history.txt` as well as focus in `notes.txt`, markup in `page.txt` and pictures. The pointer stays at its last click and can change hover. [PDF snapshots](../tools/trial/capture.ts) normalise dates, streams, lengths and cross-references in `files/Downloads/*.pdf.txt`. Copy the actual PDF from `trial/Downloads/` **before the next reset or flow**.

#### Earlier versions

Between `prepare` and `display stop` above, use the same pristine copy for both runs:

```sh
mise run trial flow versions before-dark --pictures
# Edit.
mise run trial flow versions after-dark --pictures
mise run trial diff before-dark after-dark
```

When the change touches colour, add a `before-light` and `after-light` pair with `--light` and a `before-eink` and `after-eink` pair with `--eink`.

Tir records on each close, offline. Compare `history.txt` at each `closed` step, then the menu dates and preview: Harbour Draft should list its revision above the First Draft recording. Escape leaves the revision intact. Restoring the older version opens Early Pages. After restart, check both title pages, scripts and histories against `files/Screenplays/Salt Line/`: the rename keeps the identity in `project.json`, Early Pages gets its own and only the earlier text, and neither draft replaces the other.

#### Manual runs

For a visible window on Hyprland:

```sh
mise run trial prepare && trial=$(mise run trial reset) && mise run trial launch --hyprland
```

Inspect or measure, then `mise run trial close`. For the private display, start it first, omit `--hyprland` and [stop it after closing](#driving-and-closing-a-trial). `reset` prints the trial path and fixes library timestamps. It refuses while processes have that `TIR_CONFIG_DIR`. `launch` sets the [isolated environment](../tools/trial/launch.ts), logs to `tir-trial/dev.log` and waits for `globalThis.tirView`.

The pristine copy opens Salt Line (two drafts with identities) alongside Tide Line (v1), with Fountain copies and an empty local remote for `git@github.com:you/screenplays.git`. While Tir runs, use `mise run trial` with:

- `capture <run> <step> [--picture] [<selector>…]` — append to `runs/<run>/<NN>-<step>/`. Names can't be `.` or contain `/` or `..`. After animations, toasts and spinners settle, record viewport, root attributes, focus, selection and markup with sorted attributes and form values (default `body`), optionally a caretless PNG. Files and Git history follow once settings settle.
- `commands <run>` — record [library commands](../tools/trial/commands.ts) through `ipc.ts` in `commands.json`, including refusals normally shown in native dialogs, masking versions and times. It records locally, lists First Draft's versions and reads the newest from that listing. This changes the library: run on a fresh `reset` and `launch`, then `close`. Capture before changing command names or arguments on either side.
- `other <path> [<file>]` — after Tir's first push, push from `trial/other` using fixed commit dates. Use a relative path inside the clone, outside `.git`. It force-adds even ignored files; omit `<file>` for non-Tir text.

#### Extending a trial

Register reusable flows in [FLOWS](../tools/trial/main.ts). Reuse [Driver](../tools/trial/flows/driver.ts), [steps](../tools/trial/flows/steps.ts) and [wait conditions](../tools/trial/flows/conditions.ts).

For a one-off, prepare the pristine copy and start the private display. Put a Node driver under `tir-trial/`, **outside** `trial/` (reset deletes it). Import [oneOff](../tools/trial/one-off.ts) by absolute path and run `mise exec -- node <driver> <run>` from the root. Before the full run, run each phase once at one setting and check that every failure test flags a case you know fails.

- `oneOff(run, { theme, prepare }, use)` resets, sets the theme, calls `prepare` and launches. Keep Salt Line open at startup: `Driver.start` waits for that title. Use [withSaltLineFirstDraft](../tools/trial/flows/flow.ts) to change its script. `?fixture=<name>` opens an unplaced script without Export; follow the [pdf flow](../tools/trial/flows/pdf.ts) to export a fixture.
- `use` receives `{ driver, page, run, check, log, picture }`. `check` and `log` write to `notes.txt`. Use `driver.step` after actions, Escape and F6. For a toast use `picture(name)` while visible: `step` waits for it to disappear. Move the pointer off the toast action first if waiting for dismissal: hover pauses its timer.
- A false `check` or collected page error fails the run without skipping the final file snapshot. If the driver throws, the harness tries to close Tir but skips that snapshot.
- **Measure in minutes.** Check a rule on either side of its width instead of bisecting. Resize with the window's `xdo("windowsize", …)` and wait two animation frames rather than `driver.resize`'s half-second settle. Open pointer surfaces and read their bounds in one in-page `async` function; `driver.json` awaits its promise. Send trusted keys only where input matters, and take pictures of failures. Three interface text sizes, with restarts, rules, surfaces and short windows, fit in a five-minute run this way.
- On either display use [Page.open](../tools/inspector.ts) with the absolute trial path. Close each connection before opening another ([inspector limits](findings.md#desktop-stack)). `load` focuses a Hyprland window only after navigation succeeds so a focus failure doesn't look like a loading page. Dev builds expose [editor and window handles](../src/ui/development.ts) including `globalThis.tirView`.

#### Trial pitfalls

**Comparing revisions**

- Missed a baseline? Use a separate HEAD worktree with its own dependencies, outside `tir-trial/trial`. For kit changes alone, `mkdir tools-head && git archive HEAD tools | tar -x -C tools-head --strip-components=1`, then `mise exec -- node tools-head/trial/main.ts flow <flow> <run>`. Relative imports and `WORKING_TREE` still resolve. Remove your `tools-head` afterwards.
- For Rust-only changes save the old debug binary (`nix develop --command cargo build --manifest-path src-tauri/Cargo.toml --locked --bin tir`). Run each binary in [launch's environment](../tools/trial/launch.ts) with one `mise exec -- pnpm exec vite` outside the trial environment so `reset` won't see it as a trial process. Launch runs Tir inside `nix develop`: run such a driver there too, as `nix develop --command env TMPDIR=/tmp mise exec -- node driver.ts`, or a native file or folder picker aborts Tir for want of GSettings schemas. The shell moves `TMPDIR`, which would hide the kit.
- Flows and one-offs already make project and draft identities deterministic. Limit the counter to 16-byte `Uint8Array` requests: replacing every random draw breaks IPC callbacks. A new project takes every count up to the first whose [cover is unused](design.md#covers), then one for its draft.
- A flow's `reopen` steps each get a fresh driver after a normal close, without resetting the trial. For these multi-launch flows the kit fixes Git dates one day apart starting at the reset date and offsets the identity counter's first byte by launch index. If relaunching by hand, pass the zero-based launch index as the fourth argument to `Driver.start` so new drafts don't reuse earlier identities.

**Input and focus**

- On `:77` use [TirWindow](../tools/trial/window.ts) for trusted input. Create it while Tir shows; it finds the window by title. `window.xdo("key", "ctrl+g")` passes arguments to `xdotool`; `window.pointAt(x, y)` takes CSS pixels. Synthetic `keydown` can reach handlers but won't move focus with Tab or type text. `driver.key("dead_acute", "e")` and `driver.key("Multi_key", "quotedbl", "u")` compose in the script.
- For Escape **during** a drag, use `window.xdo("key", "Escape")`. `driver.key` uses `--clearmodifiers`, which releases the held mouse button before the key reaches WebKit.
- `clickOn` scrolls to the nearest edge where a bar can take the click. Centre script paragraphs first with `scrollIntoView({ block: "center" })` and check `document.activeElement`. [Desk buttons](../src/ui/desk.ts) cancel `mousedown` to keep the caret. Reach them with F6 and Tab to test focus returning to a button after a dialog.
- The `projects` flow has twice timed out waiting for “one match” after typing `keeper’s`, on the first run after `prepare` and `display start`; each next run passed. The cause is unknown.
- To compare a key on a button and in the script, start both presses from the same text **and selection**. Allow 600 ms between edits for separate undo steps and undo back to one resting `doc.toJSON()`. Undo restores the selection the edit began with.
- For middle-click paste offer `xclip -selection primary -t 'text/plain;charset=utf-8'` on `:77`; [the default target doesn't paste](findings.md#selection-and-input).
- `tirSaver.editTitlePage` changes what exports check but not the title page's fields, which then refuse to select past their old text. Before going to a title field, edit through the field: set its `value` and dispatch `input`.

**Native operations**

- To make cover artwork fail to load, append `<meta http-equiv="Content-Security-Policy" content="img-src 'none'">` to the page's head, then `tirScreen.relist()`: WebKitGTK blocks every later image request, already loaded or not, until the next launch.
- For **Import…**, use `await driver.nativeDialog()`, Ctrl+L, the trial file's path and Return. If a folder picker starts on Recent, choose Home first. To bypass the chooser as the [projects flow](../tools/trial/flows/projects.ts) does, replace `tirScreen.side.projects.side.pick` with an async function returning `{ name, text }` for a `.fountain` or `.fdx` file. With Projects visible, `tirScreen.relist()` refreshes it after filesystem changes.
- After an export or native dialog use `await driver.idle()` before clicking. Dismiss a PDF refusal with Escape before the driver can fail: Tir finishes the export, and so waits to close, only once the writer leaves its list. Failed saves and loading a draft changed on both machines leave a native message instead: `await driver.nativeDialog()` then Return. With the drafts folder read-only, the first failed autosave shows one; a close request made while it shows doesn't reach Tir.
- **Show in folder** can reach the desktop file manager through D-Bus. To isolate it run the driver under `env -u WAYLAND_DISPLAY DISPLAY=:77 GDK_BACKEND=x11 dbus-run-session --`. If `ShowItems` activates Nautilus, quit it on that private bus with `gdbus call --session --dest org.gnome.Nautilus --object-path /org/gnome/Nautilus --method org.gtk.Actions.Activate quit [] {}`. Run `dbus-monitor` under `stdbuf -oL` to read its log during the run; otherwise it writes only when it exits. Read it after the Nautilus window appears: in T244's runs the call was still missing after 60 s of polling done before looking for the window.
- To record or fail IPC wrap `globalThis.fetch` in the page, not `__TAURI_INTERNALS__.invoke` (not writable). Look for `ipc://localhost/<command>`. Return a `Response` with `Tauri-Response: error` and a JSON body; rejecting switches Tauri to `postMessage` for the rest of the run.
- After `other` pushes, `driver.glanceUntil(description, condition)` asks every 3 s. Tir ignores glances within 30 s of its last ask. `other notes.txt` pauses backup once detected. So does the first incoming change once Tir has pushed the `projects` flow's Broken Reel, a [known limit](brief.md#known-limits-and-verification-gaps): delete that entry before `connectBackup`.
- To stall the remote, use `git config --file "$trial/gitconfig" remote.origin.uploadpack 'sleep 5; git-upload-pack'` with Tir closed or running; unset it to recover. Push a draft's `.fountain` copy along with its `.tir`: Tir repairs a stale copy when it opens the draft, and **Saved** then shows a clock for three quiet minutes.
- For **Offline** or **Backup failing**, use `git config --file "$trial/gitconfig"` to set both `remote.origin.receivepack` and `remote.origin.uploadpack` to `echo 'ssh: Could not resolve hostname github.com' >&2; exit 1; :` or `echo 'remote: Repository not found.' >&2; exit 1; :` respectively. Choose **Back up now**; unset both keys to recover. In the disposable trial, `chmod 555` on the open project's `drafts` fails the next save; on the library's `.git` it gives **Not backed up** at the next **Back up now**. Restore permissions before reset.

### Core comparisons

For pure `src/core/` changes, extract `git archive HEAD src tools tsconfig.json vite.config.ts package.json` into a temporary folder and link `node_modules` (and `calibration` for layout) into it. Run both commands from the **original repository root**, [never the linked copy](#setting-up-a-machine):

- `mise exec -- node script.ts <root>` against each tree. Hash outputs for the same seeded inputs, including values earlier versions wrote (such as conflict-copy identities). For PDF fix `globalThis.Date` first. Keep the probe to seconds and give the reviewer the script and result.
- `mise exec -- pnpm exec vitest run --root <folder> <file>` after copying new tests into the temporary tree.

## Changing the UI

Preserve copy, keys, focus and Escape order, refusals, stored data and page breaks unless the change names them. Follow [refactoring](refactoring.md) for moves.

- **Before editing**, capture the affected [trial flows](#before-and-after-a-change) with `--pictures`. When the change touches colour (palette tokens, `[data-theme]` rules or anything judged by contrast), also capture each with `--light` and `--eink` under separate names; the themes [share geometry](findings.md#interface-text-sizes). Repeat afterwards from the same pristine copy and compare like themes with `mise run trial diff`, accounting for every difference, particularly under `files/` and in `history.txt`. Use a [one-off driver](#extending-a-trial) for cases the flows miss.
- **Measure in WebKitGTK** against the [design doc](design.md): bounds at the affected widths, computed colours in every theme, and sampled pixels for selection and Find highlights, since [paint can differ](findings.md#selection-and-input).
- Reuse Tir's builders, [command](../src/ui/command-records.ts) and [key records](../src/ui/key-records.ts) and messages. Search `tools/` for selectors and text a markup or copy change affects; update drivers and docs in the same commit.
- Exercise keyboard and pointer, F6 and Escape, and the affected [regression cases](regression-cases.md). Add reusable cases there and new gaps to the brief's [known limits](brief.md#known-limits-and-verification-gaps).

## Desktop UI checks

Use an [isolated native trial](#isolated-native-trial) for dialogs, clipboard, caret, accessibility and sizing. On affected panels check visible focus, F6 cycling and Escape/focus return. For Find, F8, F7 and F6 use the [scripted Hyprland check](#scripted-hyprland-check).

- **Depth-0 selections:** Double-click below the last paragraph in its text column for a `TextSelection` at `doc.content.size`. Then end the script with a speech and double-click below it in the left margin, 40 px right of the paragraph box's left edge. The box spans the paper; WebKit resolves this to the gap before the cue. Paragraph boxes touch, so between two paragraphs selects a word. Check both gaps. `caretInText` repairs them immediately: wrap `applyTransaction` to record each root transaction's selection. The [editor harness](../src/ui/editor-harness.ts) builds them with `belowTheLastElement` and `betweenElementsBefore`.
- **Cross-page selection:** In the kit use [load](../tools/inspector.ts) with `load(TRIAL, "?fixture=spike")`. Drag from script text toward each edge and scroll with the button held. Check the anchor, release/Escape and Copy of offscreen text. Record the input device. Expect `===` between scenes in external paste: [spike](../src/ui/development.ts) forces those breaks.
- **Sizing and colour:** Vary scrollbar presence when testing [header folding](../src/ui/top-bar.ts): [media queries exclude its width](findings.md#placement-and-text), but the two-row breakpoint uses `innerWidth`. Cover every [interface text](design.md#interface-text) size in one launch with `tirDesk.set({ interfaceText: "large" })`, the call the zoom menu makes; setting `data-interface-text` yourself skips keeping the script in place and saving. Light and Dark share geometry, so measure bounds in one theme. On `:77`, `page.picture()` returns a viewport PNG in CSS pixels; use `getBoundingClientRect()` directly. `nix shell --inputs-from . nixpkgs#imagemagick --command magick shot.png -crop 60x12+860+640 -format %c histogram:info:-` counts a region's colours; `-format '%[hex:p{870,645}]' info:-` reads a pixel.
- **Orca without a session bus:** Set `AT=$(nix build --no-link --print-out-paths nixpkgs#at-spi2-core)`. Start `dbus-daemon --config-file="$AT/share/defaults/at-spi2/accessibility.conf" --address="unix:path=$trial/a11y-bus" --nofork` and `"$AT/libexec/at-spi2-registryd"` separately. Set `AT_SPI_BUS_ADDRESS=unix:path=$trial/a11y-bus` for the registry, Tir and Orca; give Orca trial-local `HOME` and XDG directories. Move focus away and back. `SPEECH OUTPUT:` alone doesn't prove playback.
- **Without Orca:** On that bus a `gi` `Atspi.EventListener` for `object:announcement` should receive the misspelling at the caret and the finding F8 landed on, each with `detail1` 1 (polite), from the frame named Tir. Tir announces only while active.

## Measuring the editor

Use a [manual kit launch](#manual-runs) and pass `"$trial"` before closing. For a hand-launched dev build set `WEBKIT_INSPECTOR_HTTP_SERVER=127.0.0.1:9339` and pass the trial's absolute path.

- **Layout and hit-testing:** `mise run editor-placement "$trial" --fixture spike --zoom 1` works on Hyprland or the [kit display](#xvfb-placement-trial). Expect zero misses for line placement, cells in lines with tabs or non-ASCII text, clicks (including blank dual columns), element text, marks and page numbers. Without `--fixture` it checks the open script. Short scripts can miss drift; at 125%, `--fixture every` reports two dual cues a pixel off ([whole-pixel boxes](findings.md#placement-and-text)).
- **Typing (Hyprland):** `mise run editor-timing "$trial"` loads its own fixtures and sends real keys. `--page-boundary` isolates a disappearing page and [checks](../tools/editor-timing/page-boundary.ts) page count, heading, caret and undo/redo against independent expectations. *Layout* runs from `keydown` to the key's effect and forced layout, *frame* through a timer in the next animation frame, *busy* sums main-thread gaps over 1 ms during a 70 ms probe (150 ms for window keys). Compare one run before and one after on the same machine against the [recorded baseline](findings.md#typing-baseline). Repeat only a row that differs beyond a few milliseconds.
- **Extending the probes:** Use [pageModule](../tools/page-module.ts) for page code such as [in-page.ts](../tools/editor-timing/in-page.ts). The dev server serves it to the page, so import from `src/`, not Node. Pass serialisable arguments and results. Use `until` for simple conditions.

## Continuous integration

Lint workflow changes with `nix shell --inputs-from . nixpkgs#actionlint nixpkgs#shellcheck --command actionlint`. Pin actions by commit. A push can test a throwaway branch's own trigger; `schedule`, `workflow_dispatch` and `workflow_run` need the workflow on `main`. Use stand-in branches when testing promotion.

- [Checks](../.github/workflows/checks.yml) gates promotion with TypeScript checks, Rust tests and the release build, **not Clippy or rustfmt**. It runs on pull requests and pushes to `main`. Keep the release build's Nix store fresh: a cached `tir-pnpm-deps` can mask a stale hash.
- GitHub refuses to delete or force-push `main` and `stable`.
- [Stable](../.github/workflows/stable.yml) alone has write access. After successful push checks it fast-forwards `stable` to the checked commit, skips commits already included and refuses divergence. Revert on `main` to undo an [install](../README.md#install). If promotions race, check whether `stable` already includes the rejected commit; never force it backwards. A newer workflow change can leave the checked files matching no branch tip and cause HTTP 403; the next passing push can advance both.
- [Nightly](../.github/workflows/nightly.yml) runs `mise run check`, the only CI run of Clippy and rustfmt. A scheduled run can start late and skips the check if the preceding run passed on the same commit. `gh workflow run nightly.yml` always requests it. In either workflow, rerun a [timing-sensitive failure](#rust) once with `gh run rerun --failed <run id>` before diagnosing. The read-only contents token relies on public run history. After 60 days of inactivity restore the schedule with `gh workflow enable nightly.yml`.
