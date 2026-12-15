# Tir: development

[Setup](#setting-up-a-machine) · [Test helpers](#test-helpers) · [Isolated trial](#isolated-native-trial) · [Trial kit](#before-and-after-a-refactor) · [Desktop checks](#desktop-ui-checks) · [Editor measurement](#measuring-the-editor) · [CI](#continuous-integration)

## Setting up a machine

On x86-64 NixOS enable `nix-command`, `flakes` and `programs.nix-ld.enable = true` for mise's prebuilt tools. Put `mise`, `git` and `gh` (for CI status) on `PATH`, then follow [checkout setup](../AGENTS.md#setup-and-ui). The [release install](../README.md#install) doesn't need mise.

[mise.toml](../mise.toml) pins Node, pnpm and Rust. `mise run dev` and `mise run check` enter `nix develop`. The shell supplies native libraries, not Rust: direct `cargo` commands below assume mise's shims on `PATH`. `mise run fmt` applies Biome's safe fixes and `cargo fmt` without the Nix shell. For blank windows or EGL/DRI errors, compare the GTK/WebKitGTK stack pinned by `flake.lock` with the host graphics driver.

Update the lock in the first session of each month, or sooner for a WebKitGTK security release. Keep one prepared isolated trial and capture `mise run trial flow surfaces <before> --pictures` before `nix flake update nixpkgs`; repeat with `<after>` and compare with `mise run trial diff <before> <after>`. Run `nix build --no-link .#tir` and `mise run check` with the new lock. If the fetch hash changes, commit the new `pnpmDeps` hash with the lock. Release only once both checks pass and every native difference is explained by the GTK or WebKitGTK change; otherwise keep the previous lock and record why in [Desktop stack](findings.md#desktop-stack).

Nix's Git flake cannot see untracked files. If the [release build](../AGENTS.md#invariants) misses a new source file, check whether Git tracks it. Install dependencies separately in each worktree. Never run `pnpm exec` in a temporary tree sharing `node_modules`: it can reinstall the original tree's dependencies against the temporary store.

## Test helpers

Use the [focused commands](../AGENTS.md#checks). Happy DOM tests assert outcomes; the [trial flows](#before-and-after-a-refactor) compare WebKitGTK with Rust, including writes on close. Keep both even where the steps overlap.

### TypeScript

- TypeScript tests run in Node unless they opt into Happy DOM. Its focus behaviour when a control disables differs from WebKit; see [`backup-panel.test.ts`](../src/ui/backup-panel.test.ts). Its selectors match nothing for `:enabled`; write `:not(:disabled)`. Its `WheelEvent` ignores modifier keys in its init; define `ctrlKey` on the event. It reflects `autofocus` only on inputs. Its `setRangeText` puts an `"end"` caret at the end of the value, not after the replacement, so [desk.ts](../src/ui/desk.ts) sets the caret itself. Setting a selection in a focused script fires `selectionchange` at each step, so ProseMirror reads back a collapsed selection between them that WebKit does not report; `fixtures/selection.ts` `readNoSelectionBack` stops those events.
- Build elements, seeded scripts and clippings (`wholeElements`, `textPiece`) with [core fixtures](../src/core/fixtures/scripts.ts) and empty title pages with `model.ts` `emptyTitlePage`. Spell out expected reader output as literals.
- [Editor harness](../src/ui/editor-harness.ts): `stateOf` and `show` use `|` for the caret or `{` and `}` for selection ends; `elementStart` and `textStart` give an element's position and its text's first position. `press` (e.g. `Ctrl-Alt-d`) and `type` drive `scriptState`'s plugins on a fake one-line, left-to-right view. `handled: false` leaves a key to the absent view plugins, `mountEditor` props or browser. Only `pause` advances transaction time for undo grouping. For `beforeinput` with WebKit target ranges, mount the editor as in [editor.test.ts](../src/ui/editor.test.ts).
- [UI fixtures](../src/ui/fixtures/): `dialogs.ts` simulates WebKit focus. In `waits.ts`, `flush` waits one macrotask, `settled` ten and `painted` a frame then a timer. `saving.ts`'s `inTemporaryLibrary` isolates files and timers. `mounted-editor.ts` stubs caret geometry and records scrolls. Keep [drag-selection tests](../src/ui/drag-selection.test.ts) on their own 800×600 mount: pointer hits, covers, wheel distances and the scroll limit depend on it.
- For `fate.ts` run [sync](../src/ui/sync.test.ts) and [combining](../src/ui/combining.test.ts). The former also checks format versions against Rust. [Library saves](../src/ui/library-saves.test.ts) checks that a project creation warning reaches the writer.
- Use [tool fixtures](../tools/fixtures/) for process environments and a stand-in `hyprctl`. Load kit modules through [inAnEmptyKit](../tools/trial/fixtures/empty-kit.ts) to isolate them from the real `tir-trial/`.

### Rust

For lint and formatting, run from the root:

```sh
nix develop --command cargo clippy --manifest-path src-tauri/Cargo.toml --locked --all-targets -- -D warnings
nix develop --command cargo fmt --manifest-path src-tauri/Cargo.toml --check
```

Run `backup::`, `github::tests::stops_a_request_that_outlasts_its_time`, `git::dates` and whole-crate checks without competing checks or busy agents. The respective limits are 10 s per `wait_until`, under 900 ms for cancellation and 2 s per date query including setup. Keep `backup::` in full checks: it exercises combination, journalling and publication together.

- [Shared builders](../src-tauri/src/test_support.rs): add cross-subsystem helpers here. Use `TempDir` and `snapshot` for files, `library_in` for a project, `manifest_by_path` for v1 or `manifest_by_id` for v2. `initialised` has no commit; `recorded` has one. `github_with` supplies private/public bare remotes and `laptop` the other machine.
- `TempDir` uses `TIR_TEST_DIR` if set, otherwise `$XDG_RUNTIME_DIR` if it is a directory, otherwise the system temporary directory. Changing `TMPDIR` won't override a runtime directory. If a runner can't create `tir-test-<pid>-*` there, set `TIR_TEST_DIR` to a writable scratch directory. Remove a killed run's folders only after its process exits.
- `SimulatedVolume` intercepts `files.rs` moves, exchanges, links, spelling aliases and directory syncs, **not** plain `fs::rename`. Use `racing` just before publication, removal, staging or sweep; `refusing_renames` with `the_second_rename_to` for a failed swap back; `failing_syncs` for durability failures; `folding_case` for aliases. `after_each_write` and `stopping_after_write` interrupt incoming work in `library/apply.rs`.
- `library::` uses [library fixtures](../src-tauri/src/library/fixtures.rs): `Trial::with_rewrite` adds a second draft, and `SALT_TO_TIDE` illustrates the `<WAS>_TO_<NOW>` manifest changes. For `git::`, [Git fixtures](../src-tauri/src/git/fixtures.rs) expose Tir's Git to tests outside the module; `elsewhere` simulates another program.
- `sync::` covers validation and moves. Use `backup::` for forward, describe and combine. In [backup tests](../src-tauri/src/backup/tests.rs), `connected` sets up the remote, `start` starts backup and `backed_up` waits for the first push. To prove no fetch, count `github_asks` behind a `now()` barrier: `last_asked` precedes transfer and a sleep can end before publication. `failing_at` counts reads from arming; recount with a logging `wrapped` Git if the sequence changes.
- Wait for the first push before swapping a library directory: Git still writes tracking refs and reflogs by path.
- Write executable fixtures from a child process as `wrapped` does. Otherwise a child forked by another test thread can inherit the open writer and cause `ETXTBSY` until it execs.

### Case-folding volume

Use an isolated VFAT volume for case-only renames and incoming case aliases. Other `library::` tests need links and non-UTF-8 names VFAT lacks. Use `mkfs.vfat` on a small image, then `udisksctl loop-setup` and `udisksctl mount`; afterwards `udisksctl unmount` and `udisksctl loop-delete`. With the volume mounted at `<mount>`:

`TIR_TEST_DIR=<mount> nix develop --command cargo test --manifest-path src-tauri/Cargo.toml --locked -- library::apply:: case_only --include-ignored`

### Mutation check

`mise run mutate <mutations.json>` takes a JSON list of `{ name, file, find, replace, test }`. `find` must occur exactly once in `file`. Each distinct shell command runs from the repository root once unmutated, then once per matching mutation. The tool restores the file after each attempt and on SIGINT, SIGTERM or SIGHUP. Only a killed mutation counts as success. A Cargo filter or a vitest `-t` pattern matching no test passes (`-t` takes a regular expression over the full name, with ` > ` between a `describe` and its tests: escape the `+` of `Ctrl+F`); a second path such as an earlier lock can also mask a change. Check the filter and isolate what the test depends on before blaming the test.

Run nothing else on the tree while the tool rewrites files. Target one test (`-- --exact backup::tests::<name>` after Cargo's options, or `mise exec -- pnpm exec vitest run <file> -t '<test name>'`): a killed result doesn't say which test failed. If a Rust test repeats the production line, anchor `find` on a neighbouring line.

## Diagnostics

`mise run parity` compares page breaks with ignored `calibration/` inputs; it is diagnostic, not an acceptance check. See [calibration](findings.md#calibration). Neither it nor `mise run pagination-timing` needs the Nix shell.

## Isolated native trial

Start with fresh settings and storage. Never copy in the writer's settings: a `library` field overrides `TIR_CONFIG_DIR`'s default library. For the tools and scripted checks, the [trial kit](#before-and-after-a-refactor) launches and closes one trial, on [Hyprland](#scripted-hyprland-check) or a private display. For any other manual check, launch one in a graphical session:

```sh
trial=$(mktemp -d) &&
  (
    export MISE_DATA_DIR="${MISE_DATA_DIR:-${XDG_DATA_HOME:-$HOME/.local/share}/mise}" \
      TIR_CONFIG_DIR="$trial" XDG_DATA_HOME="$trial/data" XDG_CACHE_HOME="$trial/cache"
    mise run dev
  )
```

`MISE_DATA_DIR` preserves the pinned runtimes despite the new XDG data directory. Keep fixtures and output inside `"$trial"`; the library is `"$trial/Screenplays"` and exports go to `"$trial/Downloads"`. If port 1420 is occupied, do not stop someone else's server. For a release trial, replace `mise run dev` with `nix profile add --profile "$trial/profile" .#tir && "$trial/profile/bin/tir"`.

This isolates Tir, not the desktop. The kit inherits `HOME`, `XDG_CONFIG_HOME`, `XDG_STATE_HOME` and the D-Bus session.

### Backup trial

Make a local bare repository at `"$trial/remotes/OWNER/NAME.git"`. In `"$trial/gitconfig"`, configure `[url "<absolute trial path>/remotes/"]` with separate `insteadOf = git@github.com:` and `insteadOf = https://github.com/` entries. Map HTTPS to a separate `public/` tree in `"$trial/gitconfig-anonymous"`; only repositories reachable there count as public. Trial Git is file-only. Use a second clone to stand in for the other machine; the [trial kit](#before-and-after-a-refactor)'s `other` does this.

### Xvfb placement trial

`mise run trial display start` starts a private X display, `:77`: Xvfb at 1440×900 and 96 DPI, xsettingsd with unhinted text, and Openbox, from the flake's nixpkgs, logging under `tir-trial/display/` in the temporary folder. `mise run trial display stop` stops it. In the launch subshell, unset `WAYLAND_DISPLAY` and export `DISPLAY=:77 GDK_BACKEND=x11`; the [trial kit](#before-and-after-a-refactor)'s `launch` does this. This setup gives WebKit a device pixel ratio of 1; defaults can cause false [placement failures](findings.md#editor).

### Driving and closing a trial

Close the trial window normally before stopping its dev and display processes. For the kit's trial, `mise run trial close` closes it on either screen and waits for the dev server to exit; `mise run trial display stop` then stops the private display. For another trial, use `trialWindows` and `closeWindow` from `tools/hyprland.ts` on Hyprland, which target a window by its address, since a native dialog shares Tir's process and the title "Tir" is not unique, and `wmctrl -i -c` (`nix build --inputs-from . nixpkgs#wmctrl`) with the window's ID on Xvfb under Openbox. `Page.open` uses the inspector on either display; `sendKey` and `closeWindow` require Hyprland.

Use an isolated display for pointer input and captures. Scale CSS coordinates for `xdotool` if the device pixel ratio differs from 1. On bare Xvfb, keep the pointer inside the window for key input. If the GTK folder picker starts on Recent, choose Home before entering the folder with Ctrl+L.

### Scripted Hyprland check

```sh
trial=$(mise run editor-checking --prepare) &&
  mise run trial launch --hyprland &&
  { mise run editor-checking; checked=$?; mise run trial close && (exit $checked); }
```

This replaces the kit's working trial with a short draft, takes focus on Hyprland and checks Find, formatting and spelling with real keys. It fails if the check or close fails. Prepare afresh each run: the check changes the draft. To [measure the editor](#measuring-the-editor) in the same window, run the probes after `editor-checking` but before `close`; timing loads its own fixtures. For the kit's two projects instead, run `mise run trial prepare` then `trial=$(mise run trial reset)`.

For anything else, drive it from a throwaway Node script under `tir-trial/` that imports `TRIAL` from `tools/trial/trial.ts`, `Page` from `tools/inspector.ts`, `dispatch` and `sendKey` from `tools/hyprland.ts`, and `sleep` from `tools/waits.ts`; dev builds expose the editor view as `globalThis.tirView`. `sendKey` takes XKB key names and modifiers (`sendKey(window, "Tab", "SHIFT")`) and reaches the window focused or not; Hyprland cannot send keysyms such as `ISO_Left_Tab`. For a narrow window, `dispatch` `hl.dsp.window.float({ action = "set", window = "address:…" })`, then `hl.dsp.window.resize({ x = 600, y = 700, window = "address:…" })`. For a picture of the viewport, `page.picture()` returns `Page.snapshotRect`'s PNG.

### Before and after a refactor

The [trial kit](../tools/trial/main.ts) shares `tir-trial/` in the temporary folder and display `:77`. Don't run two kits at once. Pick new run names; `prepare` replaces the pristine copy and `reset` replaces the working trial. For example, for writing-window changes:

```sh
mise run trial prepare
mise run trial display start
mise run trial flow surfaces before --pictures
# Edit, then use the same pristine copy.
mise run trial flow surfaces after --pictures
mise run trial display stop
mise run trial diff before after
```

Use `mise run trial <command>` from the repository root:

- `prepare` builds the pristine copy with Salt Line (two drafts with identities) selected, Tide Line (v1), Fountain copies and an empty [local remote](#backup-trial) for `git@github.com:you/screenplays.git`. It doesn't launch Tir.
- `flow <flow> <run> [--pictures] [--light]` resets from that copy, prepares the scenario, launches on the private display, drives it, closes and records the files saved on close. Choose [drafts](../tools/trial/flows/drafts.ts) for draft actions and exports, [pdf](../tools/trial/flows/pdf.ts) for the 120-page spike exported from a project, [projects](../tools/trial/flows/projects.ts) for library changes and imports, [sidebar](../tools/trial/flows/sidebar.ts) for scene navigation, [surfaces](../tools/trial/flows/surfaces.ts) for the writing window, menus and backup panel, or [sync](../tools/trial/flows/sync.ts) for incoming changes. `--pictures` captures every step instead of selected steps; `--light` starts in the light theme instead of dark, so `surfaces` step 02, `light theme`, shows dark. A failure keeps the partial run; use a new name. A run's `files/Downloads/*.pdf.txt` is each exported PDF with dates, streams, lengths and cross-references normalised; the PDF itself stays in the trial's `Downloads/` until the next reset or flow, and its bytes change with every export's creation date.
- `diff <before> <after>` compares run folders without global or system Git config or external diff. Exit 0 means identical, 1 different, 2 for a missing run.

#### Manual runs

- `reset` replaces `tir-trial/trial`, sets library timestamps to 1 March 2025 and prints the path. It refuses while a process runs there.
- `display start` and `display stop` manage the [private display](#xvfb-placement-trial) by `TIR_TRIAL_DISPLAY`, not pid files. Start recovers a partially stopped display. Stop refuses while Tir runs in the trial.
- `launch [--hyprland]` starts `mise run dev` on the private display or the first Hyprland session. It sets the [isolated environment](../tools/trial/launch.ts) and inspector port 9339, logs to `tir-trial/dev.log` and waits up to ten minutes for `globalThis.tirView`. It refuses a running trial or occupied inspector port and stops a failed launch.
- `capture <run> <step> [--picture] [<selector>…]` appends to `runs/<run>/<NN>-<step>/`. Names cannot be `.` or contain `/` or `..`. After animations, toasts and spinners settle, it records viewport, root attributes, focus, selection and sorted markup with form values (default `body`) in `page.txt`, optionally `picture.png` with the caret hidden. It waits for settings to settle before copying library, settings and exports into `files/` and writing local and remote Git history to `history.txt`. [PDF comparison](../tools/trial/capture.ts) normalises timestamps, streams, lengths and cross-references.
- `commands <run>` calls [library commands](../tools/trial/commands.ts) through `ipc.ts` without page wrappers. It records results and refusal messages in `commands.json`, masking folder versions and times, plus files and history. Use this for errors normally shown in native dialogs. It changes the library: run it last or after a reset.
- `other <path> [<file>]` pushes from `trial/other` after Tir's first push. Use a relative path inside the clone, outside `.git`. It force-adds even ignored files and uses fixed commit dates; omit `<file>` for non-Tir text.
- `close` requests normal window closure and waits up to a minute for trial processes, including the server, to exit. If it can't close the window or processes remain, it stops them and fails. Check for an open native dialog or a lost display before retrying.

#### Extending a trial

Register reusable flows in [FLOWS](../tools/trial/main.ts). `inspector.ts` `navigate` keeps its own poll rather than `waitFor` because it returns the page it opened; `load` focuses the Hyprland window only afterwards, so failing to focus it does not look like a page still loading. [Driver](../tools/trial/flows/driver.ts) handles trusted input, resizing, native dialogs, deterministic identities, captures and focus notes. Reuse [steps](../tools/trial/flows/steps.ts) and [wait conditions](../tools/trial/flows/conditions.ts).

For a one-off, run `mise run trial prepare` and `mise run trial display start` if needed. A page script can't record IPC calls such as `announce`: `__TAURI_INTERNALS__`'s functions are neither writable nor configurable. Put a Node driver under `tir-trial/`, **outside** `trial/` (reset deletes it). Import [oneOff](../tools/trial/one-off.ts) by absolute path and run `mise exec -- node <driver> <run>` from the root.

- `oneOff(run, { theme, prepare }, use)` needs a new run name. It resets, calls `prepare` on the fresh trial and launches Tir. Keep Salt Line open at startup: `Driver.start` waits for that title. To change its script use [withSaltLineFirstDraft](../tools/trial/flows/flow.ts).
- `use` receives `{ driver, page, run, check, log, picture }`. `check` and `log` write to `notes.txt` for `trial diff`. Use `driver.step` after actions, Escape and F6; for a toast use `picture(name)` while visible, since `step` waits for it to disappear.
- A false `check` or collected page error fails the run without skipping the final file snapshot. If the driver throws, the harness tries to close Tir but skips that snapshot.

#### Trial pitfalls

- For kit changes, run the baseline from a sibling of `tools/` (`mkdir tools-head && git archive HEAD tools | tar -x -C tools-head --strip-components=1`, then `mise exec -- node tools-head/trial/main.ts flow <flow> <run>`). Relative imports and `WORKING_TREE` still resolve to the repository. Delete `tools-head` before committing.
- Capture before editing: Vite serves the working tree live. For a missed baseline, use a separate HEAD worktree with its own dependencies, not a stash of the active tree. Keep it outside `tir-trial/trial`, which `reset` deletes.
- For Rust-only changes, keep a copy of the old debug binary (`nix develop --command cargo build --manifest-path src-tauri/Cargo.toml --locked --bin tir`). Run each binary in [launch's environment](../tools/trial/launch.ts) with one `mise exec -- pnpm exec vite` serving both. Start Vite outside the trial environment so `reset` doesn't see it as a trial process.
- On the kit's display, [TirWindow](../tools/trial/window.ts) sends trusted keys, typing and clicks: `window.xdo("key", "ctrl+g")` passes its arguments to `xdotool`, and `window.pointAt(x, y)` takes CSS pixels. Create it while Tir shows, since it finds the window by its title. Otherwise drive the page through `Page.evaluate`: `element.click()`, a `KeyboardEvent` `keydown` dispatched on `document.activeElement` for a key such as F6 or Escape (it reaches Tir's key handlers but not default actions such as Tab's focus move or typed text), an `input` event after setting a field, edits through `globalThis.tirView`, and `import("/src/ui/<module>.ts")` to call a module directly, such as `pdf-export.ts` `makePdf`; `performance.getEntriesByType("resource")` lists the worker modules that loaded. Two PDFs made in the page differ in their timestamp.
- To show a key does on a button what it does in the script, press it from both, each time from the same text and selection: undo back to one resting `doc.toJSON()` between presses, and wait 600 ms after an edit so the next one is its own undo step. Undo restores the selection the undone edit began with, so compare selections only between presses that started alike. `driver.key("dead_acute", "e")` and `driver.key("Multi_key", "quotedbl", "u")` compose in the script on the kit's display.
- `clickOn` scrolls its target only as far as the nearest window edge, where the header or status bar can cover it and take the click: for a paragraph of the script, call `scrollIntoView({ block: "center" })` in the page first, and check `document.activeElement` afterwards.
- Projects' **Import…** opens the native file chooser, which the inspector cannot reach: have the driver replace `tirScreen.side.projects.side.pick` with an async function returning `{ name, text }`, a `.fountain` or `.fdx` name and its text. On the kit's display the chooser itself takes keys: after `driver.nativeDialog()`, Ctrl+L, the file's path and Return.
- To record or fail a native command, wrap `globalThis.fetch` in the page: Tauri posts each to `ipc://localhost/<command>` with its arguments in the body, and assigning to `__TAURI_INTERNALS__.invoke` intercepts nothing. Fail one by returning a `Response` with the header `Tauri-Response: error` and a JSON body; a rejected fetch makes Tauri fall back to `postMessage` for the rest of the run.
- For a middle click into the script, offer the selection as `xclip -selection primary -t 'text/plain;charset=utf-8'`: the default `UTF8_STRING` [is not pasted there](findings.md#selection-and-input).
- **Show in folder** in a trial reaches the desktop's own file manager through the inherited D-Bus session. To keep it on the kit's display, run the driver under `env -u WAYLAND_DISPLAY DISPLAY=:77 GDK_BACKEND=x11 dbus-run-session --`, where `ShowItems` activates Nautilus on `:77`; quit it with `gdbus call --session --dest org.gnome.Nautilus --object-path /org/gnome/Nautilus --method org.gtk.Actions.Activate quit [] {}`. `dbus-monitor` writing to a file buffers its lines until it exits.
- A launch that ends in a native message and no window, as a library folder without permissions does, leaves `launch` waiting ten minutes: dismiss the message with `xdotool key Return`.
- `Driver.start` already makes project and draft identities deterministic for flows and one-offs. Keep the counter limited to 16-byte `Uint8Array` requests: replacing every random draw breaks Tauri IPC callbacks.
- For command name or argument changes, capture `commands` before editing either the app or `tools/trial/commands.ts`.
- `TirWindow.resize` waits up to 5 s for `innerWidth` and `innerHeight` to match. When probing [header folding](../src/ui/top-bar.ts), vary scrollbar presence: [media queries exclude its width](findings.md#placement-and-text), but the two-row breakpoint uses `innerWidth`.
- `tirScreen.relist()` shows each state of Projects from one launch, after the driver changes the library's folders or their permissions.
- After `other` pushes, Tir hears of it only when it asks GitHub, and it ignores `glance_at_github` within 30 s of its last ask: `glanceUntil(page, description, condition)` asks every 3 s until the condition holds, about 30 s after the last ask.
- For backup states the kit's flows don't reach, set `remote.origin.receivepack` and `remote.origin.uploadpack` in the trial's `gitconfig` (`git config --file`) to `echo 'ssh: Could not resolve hostname github.com' >&2; exit 1; :` for Offline, or to `echo 'remote: Repository not found.' >&2; exit 1; :` for Backup failing, then choose **Back up now**; unset both to recover. `chmod 555` on the open project's `drafts` folder fails the next save, the same on the library's `.git` gives Not backed up at the next **Back up now**, and `other notes.txt` pauses backup. A failed save, and a draft changed on both machines when **Load** brings it in, each raise a native message that takes every click until dismissed: `driver.nativeDialog()`, then Return.
- Desk's icon buttons (Scenes, zoom, Find, Focus, Keyboard shortcuts and the theme switch) cancel `mousedown` to keep the caret ([desk.ts](../src/ui/desk.ts) `buttonKeepingTheCaret`), so after a click focus stays in the script, and closing the shortcut sheet returns it there. To test focus returning to a button, reach it with F6 and Tab.
- After an export or native dialog, use `await driver.idle()` before the next click. The draft action can still hold the window. A PDF refusal holds it until its list closes: dismiss the list before a driver can fail, or the kit's close waits 60 s and stops Tir.
- `?fixture=<name>`, which `editor-placement --fixture` loads, opens an unplaced script with no draft menu or Export button, so it cannot be exported. To export another [development fixture](../src/ui/development.ts), copy the [pdf flow](../tools/trial/flows/pdf.ts), which saves one as Salt Line's First Draft before launch.
- To measure painted colours, save `page.picture()`: on `:77` its pixels are CSS pixels, so `getBoundingClientRect()` boxes index it directly. Crop and sample it with ImageMagick from the flake's nixpkgs: `nix shell --inputs-from . nixpkgs#imagemagick --command magick shot.png -crop 60x12+860+640 -format %c histogram:info:-` counts a region's colours, and `-format '%[hex:p{870,645}]' info:-` reads one pixel.

#### The redesign baseline

T171 compared the redesign against `~/.local/share/tir-redesign-baseline/e824141/` (T151, before it): `files/`, `history.txt` and the exports of all six runs matched, the PDF in all but its two dates, and placement exactly. T151–T153 also name older tooling tasks; use `git log 5f4472d.. --grep T151` for the redesign.

- `runs/baseline-<flow>` with pictures for `surfaces`, `drafts`, `pdf`, `projects`, `sidebar` and `sync`, and `Salt-Line.pdf` from the `pdf` run
- `placement.txt`: `editor-placement --fixture spike --zoom 1`, 120 pages, 4,200 lines, no misses
- `pristine/`, the kit's pristine copy the runs started from, and `kit.log`, the terminal output of the run that made them

To compare, copy a run into `/tmp/tir-trial/runs/` and run `mise run trial diff baseline-<flow> <run>`.

**Expected differences.** Compare `files/`, `history.txt`, `notes.txt` and the exports, not `page.txt` or pictures:

- `surfaces` step 02 is `light theme`: rename `02-white paper` in the copied baseline run before `trial diff`, or that step's `files/` shows as removed and added. Step 16 narrows the window to 520 px and opens the Format menu, which now shows from about 914 px down, under a header that takes two rows at that width. In `notes.txt`, the top bar's first control reads `Scenes` with class `bar-button`.
- In the `projects` run's `notes.txt`, focus is on “Resume writing” instead of the open project's row, after a rename it is on that project's **More**, and after the import report's **Done** it is on **Import…**, which opened it.
- `drafts` fills in every title field before its exports, so from step 09 the second draft, its Fountain copy and the exports hold them where the baseline has only “Written by”. It exports each title page choice by keyboard, then by pointer, and cancels twice, so steps 09–18 replace the baseline's 09 and 10 and later steps are numbered eight higher. Before saving it blanks the title and authors to show the PDF options' warnings, exports once more and puts the fields back, which adds four steps and a PDF.
- In `sidebar`, the focused scene rows in `notes.txt` show the page with its “p. ” prefix.
- Wherever `notes.txt` names them, the status button reads the one label on show (`Saved`, `Update waiting`) instead of every label, Draft has class `bar-button`, a listed project's button holds only its name, and an empty library's **New project** has class `btn` without `primary`.

**Already in the baseline, so not regressions:**

- In `surfaces` 13 the character autocomplete covers the right end of the formatting finding's tooltip.
- At 600 px (`surfaces` 14) the paper is wider than the desk and is cut off at the window's right edge, tooltip too.
- A formatting finding's tooltip covers the line below its element (`drafts` 09–16, `sidebar` 04–05).
- The pointer stays where the last click landed, so pictures show its hover, such as scene 4 in the sidebar in `pdf` 02; moving controls under it changes that.
- `dev.log` on `:77` warns `MESA-EGL: … Could not get DRI3 device`, since Xvfb has no DRI3.

If the folder is lost, regenerate the captures in a fresh worktree. Move aside any `baseline-*` in `/tmp/tir-trial/runs/` first. Copy the PDF immediately: the next flow's reset deletes it.

```sh
(
  set -e
  export TMPDIR=/tmp
  out=~/.local/share/tir-redesign-baseline/e824141
  mkdir -p "$out/runs"
  git worktree add ../tir-e824141 e824141
  cd ../tir-e824141
  mise trust
  mise install
  mise run install
  mise run trial prepare
  mise run trial display start
  trap 'mise run trial display stop' EXIT
  for flow in surfaces drafts pdf projects sidebar sync; do
    mise run trial flow "$flow" "baseline-$flow" --pictures
    if [ "$flow" = pdf ]; then cp /tmp/tir-trial/trial/Downloads/Salt-Line.pdf "$out/"; fi
  done
  trial=$(mise run trial reset)
  mise run trial launch
  trap 'mise run trial close; mise run trial display stop' EXIT
  mise run editor-placement "$trial" --fixture spike --zoom 1 > "$out/placement.txt"
  cp -a /tmp/tir-trial/runs/baseline-* "$out/runs/"
  cp -a /tmp/tir-trial/pristine "$out/"
)
```

After a successful run, `git worktree remove ../tir-e824141` from the original checkout.

### Core comparisons

For a pure `src/core/` refactor, compare outputs instead of launching Tir. Extract `git archive HEAD src tools tsconfig.json vite.config.ts package.json` into a temporary folder and link `node_modules` (and `calibration` for layout) into it. Run both commands from the **original repository root**, [never the linked copy](#setting-up-a-machine):

- `mise exec -- node script.ts <root>` against each tree. Hash outputs for the same seeded inputs, including values earlier versions wrote (such as conflict-copy identities). For PDF, fix `globalThis.Date` first. Size the probe to finish in seconds and give the reviewer the script and result.
- `mise exec -- pnpm exec vitest run --root <folder> <file>` after copying new tests into the temporary tree.

## Desktop UI checks

Use an [isolated native trial](#isolated-native-trial) for dialogs, clipboard, caret, accessibility and sizing. On affected panels check visible focus, F6 cycling and Escape/focus return.

- **Depth-0 selections:** Double-click below the last paragraph, in its text column, for a `TextSelection` at `doc.content.size`. For one between elements, end the script with a speech and double-click below it in the left margin: aim 40 px right of the last paragraph's box left, since the box spans the paper; WebKit resolves that to the gap before the speech's cue. Paragraph boxes touch, so a double-click on the line between two selects a word. Check both. `caretInText` moves either into text at once: to see the gap itself, wrap the state's `applyTransaction` in the page and record each root transaction's selection. The [editor harness](../src/ui/editor-harness.ts) builds them with `belowTheLastElement(doc)` and `betweenElementsBefore(doc, index)`.
- **Cross-page selection:** In the kit's trial, use `tools/inspector.ts` `load(TRIAL, "?fixture=spike")`. Drag from script text toward each edge and scroll with the button held. Check the anchor, release/Escape and Copy of offscreen text. Record the input device. Expect `===` between scenes in external paste: [spike](../src/ui/development.ts) forces those breaks. The [page-boundary probe](../tools/editor-timing/page-boundary.ts) keeps an independent expected page count to catch fixture drift.
- **Find, F8, F7 and F6:** Run the [scripted Hyprland check](#scripted-hyprland-check).
- **Orca without a session bus:** Set `AT=$(nix build --no-link --print-out-paths nixpkgs#at-spi2-core)`. Start `dbus-daemon --config-file="$AT/share/defaults/at-spi2/accessibility.conf" --address="unix:path=$trial/a11y-bus" --nofork` and `"$AT/libexec/at-spi2-registryd"` separately. Set `AT_SPI_BUS_ADDRESS=unix:path=$trial/a11y-bus` for the registry, Tir and Orca; give Orca trial-local `HOME` and XDG directories. Move focus away and back. Orca's `SPEECH OUTPUT:` log alone does not prove playback.
- **Announcements without Orca:** On the same bus, an AT-SPI listener (`gi` `Atspi.EventListener` registered for `object:announcement`) receives the misspelling at the caret and the finding F8 landed on, each with `detail1` 1 (polite), from the frame named Tir. Tir announces only while its window is active.

## Measuring the editor

Launch the kit's trial [on Hyprland](#scripted-hyprland-check) or its private display and pass its path as `"$trial"`. A launch by hand needs `WEBKIT_INSPECTOR_HTTP_SERVER=127.0.0.1:9339`, and its absolute path.

- **Layout and hit-testing:** `mise run editor-placement "$trial" --fixture spike --zoom 1` on Hyprland or the [kit display](#xvfb-placement-trial). Every line must start where the engine puts it, every character of a line with tabs or text beyond ASCII end on its cell, a click on a line's first or last character or in the blank part of a dual column land there, every element show the engine's text, and every printed mark and page number sit in its place. Without `--fixture` it checks the script that is open. A short script can miss long-script drift; at 125%, `--fixture every` reports two dual cues a pixel off ([whole-pixel boxes](findings.md#editor)).
- **Typing (Hyprland):** `mise run editor-timing "$trial"` loads its own fixtures and sends keys to the trial window. *Layout* is the time from `keydown` until the key's effect is in the page and a layout of the editor has been forced, *frame* until a zero-delay timer set in the next animation frame, and *busy* the main thread's blocked time in the 70 ms after a key, or 150 ms after one of the window's. `--page-boundary` times only the disappearing-page transition, then checks the page count, caret and undo across it with real keys. A pair is one run before and one after on the same machine; compare with the [recorded baseline](findings.md#typing-baseline), and repeat only a row that differs beyond a few milliseconds. Core pagination timing does not measure editor responsiveness.
- **Page code of these two tools** is a module, such as `tools/editor-timing/in-page.ts`, which the trial's own dev server gives the page: `tools/page-module.ts` `pageModule` calls its exports by name, passing arguments and results as JSON. It may import from `src/`, where it meets the app's own modules, but not from Node. Use one for new page code too. Elsewhere, the conditions `editor-checking` and the trial kit wait on are strings for `until`, and `capture.ts` sends its typed `pageState` as source.

## Continuous integration

Lint workflow changes with `nix shell --inputs-from . nixpkgs#actionlint nixpkgs#shellcheck --command actionlint`. Pin actions by commit. A push can test a throwaway branch's own trigger; `schedule`, `workflow_dispatch` and `workflow_run` need the workflow on `main`. Use stand-in branches when testing promotion.

- [Checks](../.github/workflows/checks.yml) runs the TypeScript checks and the release build on pull requests and pushes to `main`. Keep the release build's Nix store fresh: a cached `tir-pnpm-deps` could mask a stale hash.
- [Stable](../.github/workflows/stable.yml) alone has write access. After successful push checks it fast-forwards `stable` to the checked commit, skips commits already included and refuses divergence. Revert on `main` to undo an [install](../README.md#install). If promotions race, check whether `stable` already includes the rejected commit; never force it backwards. GitHub can refuse promotion with HTTP 403 if a newer workflow change leaves the checked workflow files matching no branch tip; the next passing push can advance both.
- [Nightly](../.github/workflows/nightly.yml) runs the full check including Rust. Scheduled runs can start late and skip the check if the previous run passed on the same commit; `gh workflow run nightly.yml` always requests it. Rerun a [timing-sensitive failure](#rust) once with `gh run rerun --failed <run id>` before diagnosing it. Its read-only contents token relies on public run history. After 60 days of inactivity restore the schedule with `gh workflow enable nightly.yml`.
