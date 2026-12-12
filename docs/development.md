# Tir: development

Setup, test helpers, isolated native trials, editor measurement and continuous integration. Check commands are in [AGENTS.md](../AGENTS.md#checks); production-code conventions are in [architecture](architecture.md#conventions).

## Setting up a machine

On x86-64 NixOS enable `nix-command`, `flakes` and `programs.nix-ld.enable = true` for mise's prebuilt tools. Put `mise`, `git` and `gh` (for CI status) on `PATH`, then follow [checkout setup](../AGENTS.md#setup-and-ui). The [release install](../README.md#install) doesn't need mise.

[mise.toml](../mise.toml) pins Node, pnpm and Rust. `mise run dev` and `mise run check` enter `nix develop`; run direct native builds in that shell. `mise run fmt` applies Biome's safe fixes and `cargo fmt` without it. For blank windows or EGL/DRI errors, compare the GTK/WebKitGTK stack pinned by `flake.lock` with the host graphics driver.

Update the lock in the first session of each month, or sooner for a WebKitGTK security release. Keep one prepared isolated trial and capture `mise run trial flow surfaces <before> --pictures` before `nix flake update nixpkgs`; repeat with `<after>` and compare with `mise run trial diff <before> <after>`. Run `nix build --no-link .#tir` and `mise run check` with the new lock. If the fetch hash changes, commit the new `pnpmDeps` hash with the lock. Release only once both checks pass and every native difference is explained by the GTK or WebKitGTK change; otherwise keep the previous lock and record why in [Desktop stack](findings.md#desktop-stack).

Nix's Git flake cannot see untracked files. Install dependencies separately in a trial worktree; sharing `node_modules` lets pnpm rewrite its links.

## Test helpers

### TypeScript

- TypeScript tests run in Node unless they opt into Happy DOM. Its focus behaviour when a control disables differs from WebKit; see [`backup-panel.test.ts`](../src/ui/backup-panel.test.ts). Its selectors match nothing for `:enabled`; write `:not(:disabled)`. Its `WheelEvent` ignores modifier keys in its init; define `ctrlKey` on the event. It reflects `autofocus` only on inputs. Setting a selection in a focused script fires `selectionchange` at each step, so ProseMirror reads back a collapsed selection between them that WebKit does not report; `fixtures/selection.ts` `readNoSelectionBack` stops those events.
- Build elements, seeded scripts and clippings (`wholeElements`, `textPiece`) with [core fixtures](../src/core/fixtures/scripts.ts) and empty title pages with `model.ts` `emptyTitlePage`. Spell out expected reader output as literals.
- [Editor harness](../src/ui/editor-harness.ts): `stateOf` and `show` use `|` for the caret or `{` and `}` for selection ends; `elementStart` and `textStart` give an element's position and its text's first position. `press` (e.g. `Ctrl-Alt-d`) and `type` drive `scriptState`'s plugins on a fake one-line, left-to-right view. `handled: false` leaves a key to the absent view plugins, `mountEditor` props or browser. Only `pause` advances transaction time for undo grouping. For `beforeinput` with WebKit target ranges, mount the editor as in [editor.test.ts](../src/ui/editor.test.ts).
- [UI fixtures](../src/ui/fixtures/): use `keys.ts` for keydowns (`pressKey`, Tab and Escape), `dialogs.ts` for WebKit focus behaviour and `waits.ts` for a macrotask (`flush`), ten (`settled`) or a frame followed by a timer (`painted`). `saving.ts`'s `inTemporaryLibrary` isolates files and timers. `projects.ts` builds listings and manifests; `workers.ts` runs or fails a worker on the test thread; `dictionary.ts` reads the bundled dictionary; `views.ts` applies transactions to a plugin view; `window.ts` stubs the window's size and status bar and clears them; `mounted-editor.ts` mounts the editor in a window of fixed size with a stubbed caret box, and records its scrolls; `popups.ts` lays out a script frame for the autocomplete and spelling popups and reads their rows and places.
- Tools: `tools/fixtures/` starts a process with a given environment (`waiting-process.ts`) and puts a stand-in `hyprctl` first on `PATH` (`hyprctl.ts`); `tools/trial/fixtures/empty-kit.ts` loads the kit's modules against an empty temporary folder, never the real `tir-trial/`.

### Rust

Run [timing-sensitive groups](../AGENTS.md#gotchas) alone. `backup/tests.rs` allows 10 s per `wait_until`; the GitHub cancellation test must finish in under 900 ms. `git/runner.rs` gives date queries 2 s including setup.

- [Shared builders](../src-tauri/src/test_support.rs): add cross-subsystem helpers here. Use `TempDir` and `snapshot` for files, `library_in` for a project, `manifest_by_path` for v1 or `manifest_by_id` for v2. `initialised` has no commit; `recorded` has one. `github_with` supplies private/public bare remotes and `laptop` the other machine.
- `TempDir` makes its folders in `TIR_TEST_DIR` if set, else in `$XDG_RUNTIME_DIR` if it is a folder, else in the system's temporary folder, so every check, mutation and Nightly takes the same rule (T145). On the desktop the runtime folder is a 1.2 GB tmpfs, where a whole-crate run used at most 2 MiB. `TMPDIR` no longer moves them. A killed run leaves its `tir-test-<pid>-*` folders there until logout; remove them once that process has gone.
- `SimulatedVolume` intercepts `files.rs` moves, exchanges, links, spelling aliases and directory syncs, **not** plain `fs::rename`. Use `racing` just before publication, removal, staging or sweep; `refusing_renames` with `the_second_rename_to` for a failed swap back; `failing_syncs` for durability failures; `folding_case` for aliases. `after_each_write` and `stopping_after_write` interrupt incoming work in `library/apply.rs`.
- `library::` uses [library fixtures](../src-tauri/src/library/fixtures.rs): `Trial::with_rewrite` adds a second draft, and `SALT_TO_TIDE` illustrates the `<WAS>_TO_<NOW>` manifest changes. For `git::`, [Git fixtures](../src-tauri/src/git/fixtures.rs) expose Tir's Git to tests outside the module; `elsewhere` simulates another program.
- `sync::` covers validation and moves. Use `backup::` for forward, describe and combine. In [backup tests](../src-tauri/src/backup/tests.rs), `connected` sets up the remote, `start` starts backup and `backed_up` waits for the first push. To prove no fetch, count `github_asks` behind a `now()` barrier: `last_asked` precedes transfer and a sleep can end before publication. `failing_at` counts reads from arming; recount with a logging `wrapped` Git if the sequence changes.
- A test can't reliably run a file this process wrote: a child that another test thread forked while the file was open for writing holds it until that child execs, and running the file meanwhile fails with `ETXTBSY` (T144). `wrapped` writes its script from a child process; write any other executable a test expects to run the same way.

### Case-folding volume

The `library::` tests of case-only renames and incoming case aliases also run with `TIR_TEST_DIR` on an isolated VFAT volume, so their writes meet a volume that folds case; add `--include-ignored` there for the test that needs one. The rest of `library::` needs links and non-UTF-8 names that VFAT lacks, so filter to `library::apply::` and the case-only tests there. `mkfs.vfat` on a small image file, then `udisksctl loop-setup` and `udisksctl mount`, make one without root; `udisksctl unmount` and `loop-delete` remove it. With it mounted at `<mount>`: `TIR_TEST_DIR=<mount> nix develop --command cargo test --manifest-path src-tauri/Cargo.toml --locked -- library::apply:: case_only --include-ignored` (17 tests).

### Mutation check

`mise run mutate <mutations.json>` takes a JSON list of `{ name, file, find, replace, test }`. `find` must occur exactly once in `file`. Each distinct shell command runs from the repository root once unmutated, then once per matching mutation. The tool restores the file after each attempt and on SIGINT, SIGTERM or SIGHUP. Only a killed mutation counts as success. A Cargo filter or a vitest `-t` pattern matching no test passes (`-t` takes a regular expression over the full name, with ` > ` between a `describe` and its tests: escape the `+` of `Ctrl+F`); a second path such as an earlier lock can also mask a change. Check the filter and isolate what the test depends on before blaming the test.

It rewrites the files it mutates, so run nothing else on the tree meanwhile. A Rust mutation builds twice, about 13 s each, so run a batch in the background; a TypeScript one, tested with `mise exec -- pnpm exec vitest run <file> -t '<test name>'`, takes a second or two. Give each mutation a command that runs one test (`-- --exact backup::tests::<name>`, or `-t`), since a killed result doesn't say which test failed. When a Rust file's tests repeat the production line a mutation targets, anchor `find` on a neighbouring line.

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

`MISE_DATA_DIR` preserves the pinned runtimes despite the new XDG data directory. Keep fixtures and output inside `"$trial"`; the library is `"$trial/Screenplays"`. If port 1420 is occupied, do not stop someone else's server. For a release trial, replace `mise run dev` with `nix profile add --profile "$trial/profile" .#tir && "$trial/profile/bin/tir"`.

This isolates Tir, not the desktop. The kit inherits `HOME`, `XDG_CONFIG_HOME`, `XDG_STATE_HOME` and the D-Bus session. In the `drafts` flow's five Save dialogs GTK wrote recent files under the trial's `XDG_DATA_HOME`, leaving the host's recent files and GTK dconf unchanged.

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

This replaces the kit's working trial with a short draft, opens it on the writer's Hyprland session and checks Find, formatting and spelling with real keys. It fails if the check or the close fails. The window opens on the current workspace and takes focus. Prepare afresh for each run, because a run changes its draft; for the kit's two projects instead, use `trial=$(mise run trial reset)`. Between `launch` and `close`, `editor-placement "$trial"` and `editor-timing "$trial"` attach to the same window. Run them after `editor-checking`: `editor-timing` loads its own fixtures, and `editor-placement` checks the open script unless `--fixture` names one.

For anything else, drive it from a throwaway Node script under `tir-trial/` that imports `TRIAL` from `tools/trial/trial.ts`, `Page` from `tools/inspector.ts`, `dispatch` and `sendKey` from `tools/hyprland.ts`, and `sleep` from `tools/waits.ts`; dev builds expose the editor view as `globalThis.tirView`. `sendKey` takes XKB key names and modifiers (`sendKey(window, "Tab", "SHIFT")`) and reaches the window focused or not; Hyprland cannot send keysyms such as `ISO_Left_Tab`. For a narrow window, `dispatch` `hl.dsp.window.float({ action = "set", window = "address:…" })`, then `hl.dsp.window.resize({ x = 600, y = 700, window = "address:…" })`; at 600 px every top-bar fold applies. For a picture of the viewport, `page.picture()` returns `Page.snapshotRect`'s PNG.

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

`mise run trial <command>`:

- `prepare` builds the pristine trial: Salt Line (two drafts, with identities) and Tide Line (one draft, version 1), each draft with its Fountain copy; settings that open Salt Line; `out/` for exports; and an empty bare repository for `git@github.com:you/screenplays.git` with both [backup trial](#backup-trial) Git settings. Run it once per task, before editing: it writes the files with the working tree's core.
- `reset` copies it to `tir-trial/trial`, the same path every run, so paths on screen match, sets the library's file times to 1 March 2025, and prints the path. It refuses while a process runs there.
- `display start|stop` starts and stops the [Xvfb display](#xvfb-placement-trial). The kit finds its processes by their `TIR_TRIAL_DISPLAY` variable, not pid files. `start` restarts a display that half stopped; `stop` refuses while Tir runs in the trial.
- `launch [--hyprland]` runs `mise run dev` in the background on that display, or with `--hyprland` as a Wayland window in the first running Hyprland session, with the isolated-trial environment, `TIR_CONFIG_DIR` set to the kit's `trial` folder and the inspector on port 9339, and returns once the page has loaded and set `globalThis.tirView`, allowing 10 minutes for a build; its output goes to `tir-trial/dev.log`. It refuses while Tir runs there or another process holds the inspector's port, and stops what it started if the page does not load.
- `close` closes the trial's window as its close button does, so Tir saves first, and waits up to a minute until every process in the trial, the dev server included, has exited. When Tir has no window to close, as after an interrupted `launch`, cannot be asked to close, as once the display has gone, or still runs a minute after its window closed, as behind an open native dialog, it stops those processes and fails, since Tir did not close as its close button does. When it could not be asked, the failure shows `wmctrl`'s, Nix's or `hyprctl`'s error as its cause. It finds the screen from the `DISPLAY` Tir was launched with.
- `capture <run> <step> [--picture] [<selector>…]` waits up to 10 s for finite animations, the toast and every visible spinner (a save, backup or check in progress) to end, and until the settings file has not changed for half a second, then writes `runs/<run>/<NN>-<step>/`, numbered on from the steps already there, so start each run under a new name (a run or step name holding `/` or `..` is refused): `page.txt` with the viewport, the `html` element's attributes (the classes such as `title-page-shown` that stylesheets select on), the focused element, the selection and each selector's markup (default `body`) with sorted attributes and form values; with `--picture`, `picture.png` from `Page.snapshotRect`, taken with the caret hidden so that its blinking leaves no difference; `files/` with the library, settings and exports, each PDF inflated, its binary streams hashed and its dates, lengths and cross-references dropped; and `history.txt` with each ref's subjects, changed files and tree in the library's and the remote's Git.
- `commands <run>` runs a fixed script of library commands through `/src/ui/ipc.ts` `call`, so no page-side wrapper such as `library.ts` runs, refusals included, and records each result or `messages.ts` `errorMessage`, masking folder versions and times, then the same files. Native message boxes are out of the inspector's reach, so this is how failure messages compare. It changes the library: run it last, or after a reset.
- `flow <flow> <run> [--pictures]` (one run before and one after a change is enough) resets the trial, runs the flow's `prepare`, launches Tir, drives the flow, closes Tir and records the files closing saved, under a run name not used before. `drafts` switches, forks, renames, deletes and exports every format, then saves; `projects` adds the unreadable "Broken Reel" folder, then opens, renames, creates, imports and deletes projects down to an empty library; `sidebar` gives Salt Line's first draft 30 scenes, then clicks scenes, edits a heading, adds a page break, focuses a scene, collapses and shows the sidebar, and reaches a scene by F6, Tab and Enter; `surfaces` pictures the writing window, paper, zoom, Go to page, find, the shortcuts sheet, the title page, focus mode, the spelling menu, a formatting finding, autocomplete, the fold menus in a narrow window, the backup panel, connecting to the trial's remote and the sync banner; `sync` connects, then brings in the other machine's change to a draft not on screen, takes its change to the draft on screen through the banner's Load, closes the project it deleted under the draft on screen, and brings in a change with no draft open. `--pictures` pictures every step, for comparing stylesheet changes; otherwise only the steps a flow chooses. A flow that fails still closes Tir as `close` does, reports its own error and keeps its partial run; rerun it under a new name.
- `other <path> [<file>]` is the stand-in other machine: after Tir's first push, it clones the remote into `trial/other`, refuses a path that is the clone's own folder, outside it or through a `.git` folder, writes the file (by default a non-Tir text), adds it with `git add -f`, since Tir's `.gitignore` ignores everything but its own files, and pushes with fixed dates.
- `diff <run> <run>` prints every difference and exits 0 only when there is none. It runs Git outside any repository, without the global or system configuration and without an external diff, so the writer's Git settings don't change its output. A run that doesn't exist, which Git would report as a difference, exits 2.

For a flow, start with the kept ones in `tools/trial/flows/` and the `flow` command. Add a flow that later tasks will repeat there, in `main.ts` `FLOWS`, driving it through `flows/driver.ts` `Driver` (`xdotool` keys, typing, clicks and window sizes, native dialogs, exports, counted identities, and per step a capture and the focused element in the run's `notes.txt`). Steps more than one flow takes, such as saving, connecting the backup and loading the other machine's change from the sync banner, are in `flows/steps.ts`, and the shown, hidden and open checks they wait on in `flows/conditions.ts`. For a one-off, write a throwaway driver under `tir-trial/` and run it with `mise exec -- node` from the repository root. It imports `Run` from `tools/trial/capture.ts`, `glanceUntil`, `pushFromOtherMachine`, `deleteFromOtherMachine`, `REMOTE_ADDRESS` and `TRIAL` from `tools/trial/trial.ts`, `Page` and `until` from `tools/inspector.ts`, and `waitFor` from `tools/waits.ts`, by absolute path, and captures after each step, Escape and F6. Start the display once, run each run as `mise run trial reset && mise run trial launch && mise exec -- node <driver> <run>; mise run trial close`, compare two with `diff`, then stop the display. To record what closing saves, the driver calls `close` from `tools/trial/launch.ts` itself, then `Run.filesOnly`.

- When the change is to the kit itself, run the "before" flows from HEAD's copy in a folder beside `tools/` (`mkdir tools-head && git archive HEAD tools | tar -x -C tools-head --strip-components=1`, then `mise exec -- node tools-head/trial/main.ts flow …`): its relative imports and `WORKING_TREE` still resolve to the repository, so you can edit while they run. Delete the folder before committing.
- Capture before editing: Vite serves the working tree live. For a missed baseline, use a separate HEAD worktree with its own dependencies, not a stash of the active tree. Keep it outside `tir-trial/trial`, which `reset` deletes.
- For Rust-only changes, keep a copy of the old debug binary (`nix develop --command cargo build --manifest-path src-tauri/Cargo.toml --locked --bin tir`). Run each binary in [launch's environment](../tools/trial/launch.ts) with one `mise exec -- pnpm exec vite` serving both. Start Vite outside the trial environment so `reset` doesn't see it as a trial process.
- On the kit's display, `xdotool` from the dev shell (`nix develop --command sh -c 'command -v xdotool'`, with `DISPLAY=:77`; `Driver` takes the same package from the flake's nixpkgs) sends trusted keys, typing and clicks: find the window with `search --name '^Tir$'`, and `mousemove --window <id> <x> <y>` takes CSS pixels. Otherwise drive the page through `Page.evaluate`: `element.click()`, a `KeyboardEvent` `keydown` dispatched on `document.activeElement` for a key such as F6 or Escape (it reaches Tir's key handlers but not default actions such as Tab's focus move or typed text), an `input` event after setting a field, edits through `globalThis.tirView`, and `import("/src/ui/<module>.ts")` to call a module directly, such as `pdf-export.ts` `makePdf`; `performance.getEntriesByType("resource")` lists the worker modules that loaded. Two PDFs made in the page differ in their timestamp.
- Projects' **Import…** opens the native file chooser, which the inspector cannot reach: have the driver replace `tirScreen.side.projects.side.pick` with an async function returning `{ name, text }`, a `.fountain` or `.fdx` name and its text.
- A new draft or project takes a random identity (`library.ts` `newId`, 16 bytes from `crypto.getRandomValues`), so runs that fork, create or import differ in their files. Before the first step, have the driver replace `crypto.getRandomValues` for a `Uint8Array` of 16 bytes only, filling it from a counter. A constant, or replacing every call, breaks Tauri's IPC callbacks, which draw their ids from it too.
- When only command code changes and the page does not, `commands` replaces panel captures. A change to a command's name or arguments changes `tools/trial/commands.ts` with it, so take the "before" run with HEAD's copy (`git archive HEAD src tools`).
- A resize can fail to apply: `Driver.resize` waits up to 5 s for the page's `innerWidth` and `innerHeight` to match and throws otherwise, so a throwaway driver checks them the same way and retries.
- After `other` pushes, Tir hears of it only when it asks GitHub, and it ignores `glance_at_github` within 30 s of its last ask: `glanceUntil(page, description, condition)` asks every 3 s until the condition holds, about 30 s after the last ask.
- To keep an export inside the trial, send Ctrl+A to the native Save dialog and type an absolute path under `out/`; onto an existing file, GTK asks before replacing it, and only Replace (Alt+R) reaches Tir's refusal. After the dialog closes, wait until no element is `inert` before the next click: the draft action can still hold the window.

### Core comparisons

For a pure `src/core/` refactor, compare outputs instead of launching Tir. Extract `git archive HEAD src tools tsconfig.json vite.config.ts package.json` into a temporary folder and link `node_modules` (and `calibration` for layout) into it. From the **repository root**, run `mise exec -- node script.ts <root>` against each tree. Hash the outputs over the same seeded inputs, including values earlier versions wrote (such as conflict-copy identities) before removing a seemingly unreachable guard. For PDF, fix `globalThis.Date` first. Size the probe to finish in seconds and give the reviewer the script and result. Copy new tests to the temporary tree and run `mise exec -- pnpm exec vitest run --root <folder> <file>` from the repository root.

## Desktop UI checks

Use an [isolated native trial](#isolated-native-trial) for dialogs, clipboard, caret, accessibility and sizing. On affected panels check visible focus, F6 cycling and Escape/focus return.

- **Depth-0 selections:** Double-click below the last paragraph, in its text column, for a `TextSelection` at `doc.content.size`. For one between elements, end the script with a speech and double-click below it in the left margin: aim 40 px right of the last paragraph's box left, since the box spans the paper; WebKit resolves that to the gap before the speech's cue. Paragraph boxes touch, so a double-click on the line between two selects a word. Check both. `caretInText` moves either into text at once: to see the gap itself, wrap the state's `applyTransaction` in the page and record each root transaction's selection. The [editor harness](../src/ui/editor-harness.ts) builds them with `belowTheLastElement(doc)` and `betweenElementsBefore(doc, index)`.
- **Cross-page selection:** Open `?fixture=spike`: in the kit's trial, `tools/inspector.ts` `load(TRIAL, "?fixture=spike")` reloads the page with it. Drag from script text toward each edge and scroll with the button held. Check the anchor, release/Escape and Copy of offscreen text. Record the input device.
- **Focused-scene reflow:** At about 390 px window height, focus a scene with a forced break before a 25-line Action, a one-line Action and a 27-line General. Select forward into General; remove the break with Ctrl+Enter. The active end must stay above the status bar on the page it reports.
- **Find, F8, F7 and F6:** Run the [scripted Hyprland check](#scripted-hyprland-check).
- **Orca without a session bus:** Set `AT=$(nix build --no-link --print-out-paths nixpkgs#at-spi2-core)`. Start `dbus-daemon --config-file="$AT/share/defaults/at-spi2/accessibility.conf" --address="unix:path=$trial/a11y-bus" --nofork` and `"$AT/libexec/at-spi2-registryd"` separately. Set `AT_SPI_BUS_ADDRESS=unix:path=$trial/a11y-bus` for the registry, Tir and Orca; give Orca trial-local `HOME` and XDG directories. Move focus away and back. Orca's `SPEECH OUTPUT:` log alone does not prove playback.
- **Spelling announcement without Orca:** On the same bus, an AT-SPI listener (`gi` `Atspi.EventListener` registered for `object:announcement`) receives the status text, with `detail1` 1 (polite), from the frame named Tir. Tir announces only while its window is active.

## Measuring the editor

Launch the kit's trial [on Hyprland](#scripted-hyprland-check) or its private display and pass its path as `"$trial"`. A launch by hand needs `WEBKIT_INSPECTOR_HTTP_SERVER=127.0.0.1:9339`, and its absolute path.

- **Layout and hit-testing:** `mise run editor-placement "$trial" --fixture spike --zoom 1` on Hyprland or the [kit display](#xvfb-placement-trial). Every line must start where the engine puts it, every character of a line with tabs or text beyond ASCII end on its cell, a click on a line's first or last character or in the blank part of a dual column land there, every element show the engine's text, and every printed mark and page number sit in its place. Without `--fixture` it checks the script that is open. A short script can miss long-script drift; at 125%, `--fixture every` reports two dual cues a pixel off ([whole-pixel boxes](findings.md#editor)).
- **Typing (Hyprland):** `mise run editor-timing "$trial"` loads its own fixtures and sends keys to the trial window. *Layout* is the time from `keydown` until the key's effect is in the page and a layout of the editor has been forced, *frame* until a zero-delay timer set in the next animation frame, and *busy* the main thread's blocked time in the 70 ms after a key, or 150 ms after one of the window's. `--page-boundary` times only the disappearing-page transition, then checks the page count, caret and undo across it with real keys. A pair is one run before and one after on the same machine; compare with the [recorded baseline](findings.md#typing-baseline), and repeat only a row that differs beyond a few milliseconds. Core pagination timing does not measure editor responsiveness.
- **Page code of these two tools** is a module, such as `tools/editor-timing/in-page.ts`, which the trial's own dev server gives the page: `tools/page-module.ts` `pageModule` calls its exports by name, passing arguments and results as JSON. It may import from `src/`, where it meets the app's own modules, but not from Node. Use one for new page code too. Elsewhere, the conditions `editor-checking` and the trial kit wait on are strings for `until`, and `capture.ts` sends its typed `pageState` as source.

## Continuous integration

Lint workflow changes with `nix shell --inputs-from . nixpkgs#actionlint nixpkgs#shellcheck --command actionlint`. Pin actions by commit. A push can test a throwaway branch's own trigger; `schedule`, `workflow_dispatch` and `workflow_run` need the workflow on `main`. Use stand-in branches when testing promotion.

- [Checks](../.github/workflows/checks.yml) runs the TypeScript checks and the release build on pull requests and pushes to `main`. Keep the release build's Nix store fresh: a cached `tir-pnpm-deps` could mask a stale hash.
- [Stable](../.github/workflows/stable.yml) alone has write access. After successful push checks it fast-forwards `stable` to the checked commit, skips commits already included and refuses divergence. Revert on `main` to undo an [install](../README.md#install). GitHub can refuse promotion with HTTP 403 if a newer workflow change leaves the checked workflow files matching no branch tip; the next passing push can advance both.
- [Nightly](../.github/workflows/nightly.yml) runs the full check including Rust. At 11:23 UTC it skips the check if the previous run passed on the same commit; `gh workflow run nightly.yml` always requests it. Rerun a [timing-sensitive failure](#rust) once with `gh run rerun --failed <run id>` before diagnosing it. Its read-only contents token can list past runs only while the repository is public. GitHub notifies the last editor of the cron line on failure. After 60 days of inactivity restore the schedule with `gh workflow enable nightly.yml`.
