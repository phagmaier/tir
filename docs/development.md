# Tir: development

Setup, test helpers, isolated native trials and editor measurement. Check commands are in [AGENTS.md](../AGENTS.md#checks); production-code conventions are in [architecture](architecture.md#conventions).

## Setting up a machine

Use x86-64 NixOS with `nix-command` and `flakes` enabled, `mise` and `git` on `PATH`, and `programs.nix-ld.enable = true` for mise's prebuilt tools. A graphical session is needed for native checks. In a trusted checkout:

```sh
mise trust
mise install
mise run install
```

`mise.toml` pins Node, pnpm and Rust; `flake.lock` pins GTK/WebKitGTK. `mise run dev` and `mise run check` enter `nix develop`; run direct native builds in that shell. For blank windows or EGL/DRI errors, compare the workstation's NixOS revision with `flake.lock`. See [README](../README.md#install) for the release install.

Nix's Git flake cannot see untracked files. Install dependencies separately in a trial worktree; sharing `node_modules` lets pnpm rewrite its links.

## Test helpers

### TypeScript

- TypeScript tests run in Node unless they opt into Happy DOM. Its focus behaviour when a control disables differs from WebKit; see [`backup-panel.test.ts`](../src/ui/backup-panel.test.ts). Its selectors match nothing for `:enabled`; write `:not(:disabled)`. It reflects `autofocus` only on inputs.
- Core tests build elements with `el` or the per-type `heading`, `action`, `cue`, `paren`, `dialogue`, `transition` and `shot`, and random scripts with `seededRandom` and `pick`, all from `src/core/fixtures/scripts.ts`, and an empty title page with `model.ts` `emptyTitlePage`. Fountain and Final Draft tests spell out the elements a reader returns as literals.
- Interface tests press Tab with `src/ui/fixtures/keys.ts`, and open and close dialogs as WebKit focuses them after `src/ui/fixtures/dialogs.ts` `focusDialogsAsWebKitDoes`. Saving tests build on `src/ui/fixtures/saving.ts`: `inTemporaryLibrary` (a library folder and fake timers for each test), `DiskSide`, `editing`, `gate`, `Heard`, `harbour` and `salt`. `src/ui/fixtures/workers.ts` `inProcessWorker` runs a worker module on the test's thread; `FailingWorker` fails like one whose module cannot load. `src/ui/fixtures/projects.ts` `listedProject` makes a project as the library lists it.

### Rust

- **Shared:** `test_support` holds every builder that tests in more than one subsystem use, apart from the `Git` methods in `git/fixtures.rs`; add one there rather than a copy. Folders: `TempDir`, `names_in`, `entries_starting_with` for entries named by prefix, and `snapshot` (or `snapshot_where`, skipping names) for a folder tree's bytes. Library: `library_in` for a library with one project, `edit` for its first draft, the `draft_fixture` and `project_fixture` texts, `manifest_by_path` and `manifest_by_id`, `pull` for another program's rewrite of a file, and `milliseconds_now`. Git: `sandboxed` and `anonymous`, a trial's two Git settings through `paths.rs` `Paths::trial`, or `Paths::at_home` for a run outside a trial from a given home folder, `missing`, `wrapped` for a Git that misbehaves on cue (`failing_once`, `failing_at` and `failing_while` make one fail on one argument: once, on its nth use, or while a file exists), `initialised` (or `initialised_in`, under another folder) for a library repository with no commit, `recorded` (or `recorded_in`) for one with its first commit, `elsewhere` (or `elsewhere_with`, adding environment variables), `commit_dated` for another program's commit at a given date, such as `JANUARY_DATE` or `FEBRUARY_DATE`, whose times are `JANUARY` and `FEBRUARY`, `github` for a bare remote, `github_with` for GitHub addresses of private and public repositories, and `laptop` for another machine's clone, pulling into it when it exists, and `push_files` for its pushes. Backup: `setup` for a `backup::Setup` on the library, changed one field at a time.
- **Files:** in tests, `files.rs`'s no-replace moves, exchanges, hard links, directory syncs and spelling-alias checks go through `test_support` `SimulatedVolume`; a plain `fs::rename` does not. `racing` makes another program's change just before a checked write publishes, a removal sets its file aside, or opening a backup stages a folder or sweeps one, `without_exchange`, `without_noreplace` and `without_hard_links` take away what a volume may lack, `refusing_renames` fails the moves and exchanges it picks, such as a move back or, with `the_second_rename_to`, a swap back onto the name the first one wrote, `failing_syncs` fails the directory syncs it picks, and `folding_case` makes a name another spelling of another, as a case-folding volume does. `after_each_write` runs a hook after each write `library/apply.rs` makes to bring in incoming work, where an error stops Tir there, and `stopping_after_write` stops it after the nth.
- **Library:** tests sit beside each `src-tauri/src/library/` module and build on `library/fixtures.rs`: `Trial` (or `Trial::with_rewrite`, which adds the Rewrite draft), the project and draft texts, the `ManifestChange` between two of them named `<WAS>_TO_<NOW>` (such as `SALT_TO_TIDE`), `delete_as_listed`, `pull_when_tir_commits` and the long-name builders; `library::` runs them all.
- **Git:** tests sit beside each `src-tauri/src/git/` module and build on `test_support` and `git/fixtures.rs`: `connected_to_bare`, `within_a_minute_of_now`, and the `Git` methods any test may call, `with_program`, `subjects`, `staged`, `head_id`, `committed`, `add_remote`, `set_push_url`, `unset_push_url`, `detach_head` and `check_out_branch`. `Git::run` is private to `git/`, so outside it these methods are how a test uses Tir's own Git; `elsewhere` is another program's. `git::` runs them all.
- **Sync:** `sync/validate.rs` and `sync/moves.rs` have tests of their own, which `sync::` runs; `forward.rs`, `describe.rs` and `combine.rs` are covered by `backup::`. Tests build `project.json` values with `manifest_by_path` (version 1) and `manifest_by_id` (version 2).
- **Backup:** `backup/tests.rs` `connected` connects the library to a GitHub address, `start` starts a backup on it, and `backed_up` or `backed_up_with` (another Git or timing) one that has made its first push. A test that must show GitHub was not asked counts fetches with `github_asks` behind a `now()` barrier; a status read after a short sleep can pass before a check publishes, and the worker's `last_asked` is set before it fetches and pushes, so never time a window from the test's side. A `test_support` `failing_at` count runs from when the test arms it, so a change to the reads a check makes can move the read it fails; recount from a wrapped Git that logs its arguments.

### Case-folding volume

The `library::` tests of case-only renames and incoming case aliases also run with `TMPDIR` on an isolated VFAT volume, so their writes meet a volume that folds case; add `--include-ignored` there for the test that needs one. The rest of `library::` needs links and non-UTF-8 names that VFAT lacks, so filter to `library::apply::` and the case-only tests there. `mkfs.vfat` on a small image file, then `udisksctl loop-setup` and `udisksctl mount`, make one without root; `udisksctl unmount` and `loop-delete` remove it.

### Mutation check

`mise run mutate <mutations.json>` takes a JSON list of `{ name, file, find, replace, test }`, where `find` occurs exactly once in `file` and `test` is a shell command run from the repository root. It runs each `test` once unmutated, then breaks the file, runs `test` again and restores the file, also when stopped by a signal. Each mutation is reported as killed, survived, did not build, did not finish, fails unmutated, or a missing or repeated pattern; anything but killed exits 1. A cargo filter that matches no test passes, so read a survivor's output. A survivor can also mean another code path covers what the mutation broke, such as a second lock taken earlier; break what the test alone depends on before blaming the test.

It rewrites the files it mutates, so run nothing else on the tree meanwhile. A Rust mutation builds twice, about 25 s each, so run a batch in the background; a TypeScript one, tested with `mise exec -- pnpm exec vitest run <file> -t '<test name>'`, takes a second or two. Give each mutation a command that runs one test (`-- --exact backup::tests::<name>`, or `-t`), since a killed result doesn't say which test failed. When a Rust file's tests repeat the production line a mutation targets, anchor `find` on a neighbouring line.

## Diagnostics

`mise run parity` compares page breaks with ignored `calibration/` inputs; it is diagnostic, not an acceptance check. See [calibration](findings.md#calibration). Neither it nor `mise run pagination-timing` needs the Nix shell.

## Isolated native trial

Start with fresh settings and storage. Never copy in the writer's settings: a `library` field would override isolation.

```sh
trial=$(mktemp -d) &&
  (
    export MISE_DATA_DIR="${MISE_DATA_DIR:-${XDG_DATA_HOME:-$HOME/.local/share}/mise}" \
      TIR_CONFIG_DIR="$trial" XDG_DATA_HOME="$trial/data" XDG_CACHE_HOME="$trial/cache"
    mise run dev
  )
```

`MISE_DATA_DIR` preserves the pinned runtimes despite the new XDG data directory. Keep fixtures and output inside `"$trial"`; the library is `"$trial/Screenplays"`. If port 1420 is occupied, do not stop someone else's server. For a release trial, replace `mise run dev` with `nix profile add --profile "$trial/profile" .#tir && "$trial/profile/bin/tir"`.

### Backup trial

Make a local bare repository at `"$trial/remotes/OWNER/NAME.git"`. In `"$trial/gitconfig"`, configure `[url "<absolute trial path>/remotes/"]` with separate `insteadOf = git@github.com:` and `insteadOf = https://github.com/` entries. Map HTTPS to a separate `public/` tree in `"$trial/gitconfig-anonymous"`; only repositories reachable there count as public. Trial Git is file-only. Use a second clone to stand in for the other machine; the [trial kit](#before-and-after-a-refactor)'s `other` does this.

### Xvfb placement trial

`mise run trial display start` starts a private X display, `:77`: Xvfb at 1440×900 and 96 DPI, xsettingsd with unhinted text, and Openbox, from the flake's nixpkgs, logging under `tir-trial/display/` in the temporary folder. `mise run trial display stop` stops it. In the launch subshell, unset `WAYLAND_DISPLAY` and export `DISPLAY=:77 GDK_BACKEND=x11`; the [trial kit](#before-and-after-a-refactor)'s `launch` does this. This setup gives WebKit a device pixel ratio of 1; defaults can cause false [placement failures](findings.md#editor).

### Driving and closing a trial

Close the trial window normally before stopping its dev and display processes. On Hyprland, use address-targeted helpers in `tools/inspector.ts`; on Xvfb, `mise run trial close` closes the kit's trial, and `wmctrl -i -c` (`nix build --inputs-from . nixpkgs#wmctrl`) another trial's window by its ID under Openbox. `Page.open` uses the inspector on either display; `sendKey` and `closeWindow` require Hyprland.

Use an isolated display for pointer input and captures. Scale CSS coordinates for `xdotool` if the device pixel ratio differs from 1. On bare Xvfb, keep the pointer inside the window for key input. If the GTK folder picker starts on Recent, choose Home before entering the folder with Ctrl+L.

### Scripted Hyprland check

Prepare a fresh `trial=$(mise run editor-checking --prepare)` for each run, because a run changes its draft. Launch with the [inspector](#measuring-the-editor) and wait for port 9339. Drive it from a throwaway Node script inside `"$trial"` that imports `Page`, `dispatch`, `sendKey`, `closeWindow` and `sleep` from `tools/inspector.ts`; dev builds expose the editor view as `globalThis.tirView`. `sendKey` takes XKB key names and modifiers (`sendKey(window, "Tab", "SHIFT")`); Hyprland cannot send keysyms such as `ISO_Left_Tab`. For a narrow window, `dispatch` `hl.dsp.window.float({ action = "set", window = "address:…" })`, then `hl.dsp.window.resize({ x = 600, y = 700, window = "address:…" })`; at 600 px every top-bar fold applies. For a picture of the viewport, `page.picture()` returns `Page.snapshotRect`'s PNG. Close the window with `closeWindow`, then stop the launch and delete `"$trial"`.

### Before and after a refactor

`mise run trial <command>` (`tools/trial/`) runs every trial from one pristine copy and compares the runs. Its folders are under `tir-trial/` in the temporary folder.

- `prepare` builds the pristine trial: Salt Line (two drafts, with identities) and Tide Line (one draft, version 1), each draft with its Fountain copy; settings that open Salt Line; `out/` for exports; and an empty bare repository for `git@github.com:you/screenplays.git` with both [backup trial](#backup-trial) Git settings. Run it once per task, before editing: it writes the files with the working tree's core.
- `reset` copies it to `tir-trial/trial`, the same path every run, so paths on screen match, sets the library's file times to 1 March 2025, and prints the path. It refuses while a process runs there.
- `display start|stop` starts and stops the [Xvfb display](#xvfb-placement-trial). The kit finds its processes by their `TIR_TRIAL_DISPLAY` variable, not pid files. `start` restarts a display that half stopped; `stop` refuses while Tir runs in the trial.
- `launch` runs `mise run dev` in the background on that display, with the isolated-trial environment, `TIR_CONFIG_DIR` set to the kit's `trial` folder and the inspector on port 9339, and returns once the page has loaded and set `globalThis.tirView`, allowing 10 minutes for a build; its output goes to `tir-trial/dev.log`. It refuses while Tir runs there or another process holds the inspector's port, and stops what it started if the page does not load.
- `close` closes the trial's window as its close button does, so Tir saves first, and waits up to a minute until every process in the trial, the dev server included, has exited. When Tir shows no window, as after an interrupted `launch`, it stops those processes instead.
- `capture <run> <step> [--picture] [<selector>…]` waits up to 10 s for finite animations, the toast and every visible spinner (a save, backup or check in progress) to end, and until the settings file has not changed for half a second, then writes `runs/<run>/<NN>-<step>/`, numbered on from the steps already there, so start each run under a new name: `page.txt` with the viewport, the focused element, the selection and each selector's markup (default `body`) with sorted attributes and form values; with `--picture`, `picture.png` from `Page.snapshotRect`, taken with the caret hidden so that its blinking leaves no difference; `files/` with the library, settings and exports, each PDF inflated, its binary streams hashed and its dates, lengths and cross-references dropped; and `history.txt` with each ref's subjects, changed files and tree in the library's and the remote's Git.
- `commands <run>` runs a fixed script of library commands through `/src/ui/ipc.ts` `call`, so no page-side wrapper such as `library.ts` runs, refusals included, and records each result or `messages.ts` `errorMessage`, masking folder versions and times, then the same files. Native message boxes are out of the inspector's reach, so this is how failure messages compare. It changes the library: run it last, or after a reset.
- `flow <flow> <run> [--pictures]` resets the trial, runs the flow's `prepare`, launches Tir, drives the flow, closes Tir and records the files closing saved, under a run name not used before. `drafts` switches, forks, renames, deletes and exports every format, then saves; `projects` adds the unreadable "Broken Reel" folder, then opens, renames, creates, imports and deletes projects down to an empty library; `sidebar` gives Salt Line's first draft 30 scenes, then clicks scenes, edits a heading, adds a page break, focuses a scene, collapses and shows the sidebar, and reaches a scene by F6, Tab and Enter; `surfaces` pictures the writing window, paper, zoom, Go to page, find, the shortcuts sheet, the title page, focus mode, the spelling menu, a formatting finding, autocomplete, the fold menus in a narrow window, the backup panel, connecting to the trial's remote and the sync banner; `sync` connects, then brings in the other machine's change to a draft not on screen, takes its change to the draft on screen through the banner's Load, closes the project it deleted under the draft on screen, and brings in a change with no draft open. `--pictures` pictures every step, for comparing stylesheet changes; otherwise only the steps a flow chooses. A flow that fails keeps its partial run; rerun it under a new name.
- `other <path> [<file>]` is the stand-in other machine: after Tir's first push, it clones the remote into `trial/other`, writes the file (by default a non-Tir text), adds it with `git add -f`, since Tir's `.gitignore` ignores everything but its own files, and pushes with fixed dates.
- `diff <run> <run>` prints every difference and exits 0 only when there is none.

For a flow, start with the kept ones in `tools/trial/flows/` and the `flow` command. Add a flow that later tasks will repeat there, in `main.ts` `FLOWS`, driving it through `driver.ts` `Driver` (`xdotool` keys, typing, clicks and window sizes, native dialogs, exports, counted identities, and per step a capture and the focused element in the run's `notes.txt`). For a one-off, write a throwaway driver under `tir-trial/` and run it with `mise exec -- node` from the repository root. It imports `Run` from `tools/trial/capture.ts`, `glanceUntil`, `pushFromOtherMachine`, `deleteFromOtherMachine`, `REMOTE_ADDRESS` and `TRIAL` from `tools/trial/trial.ts`, and `Page`, `until` and `waitFor` from `tools/inspector.ts`, by absolute path, and captures after each step, Escape and F6. Start the display once, run each run as `mise run trial reset && mise run trial launch && mise exec -- node <driver> <run>; mise run trial close`, compare two with `diff`, then stop the display. To record what closing saves, the driver calls `close` from `tools/trial/launch.ts` itself, then `Run.filesOnly`.

- Capture the "before" run before editing, because the dev server serves the working tree live. To take one you missed, `git stash push -u`, run it, then `git stash pop`, while nothing else (a mutation run, a subagent) edits the tree. For a Rust-only change, keep a copy of the debug binary built before editing (`cargo build --bin tir` in the Nix shell) and run each copy directly in `launch`'s environment (the isolated-trial variables, `TIR_CONFIG_DIR` set to the kit's `trial` folder, `WEBKIT_INSPECTOR_HTTP_SERVER=127.0.0.1:9339`, `WAYLAND_DISPLAY` unset and `DISPLAY=:77 GDK_BACKEND=x11`), with one `pnpm exec vite`, started outside the trial's environment so that `reset` does not refuse, serving the page to both. Without one, build HEAD from `git archive HEAD` extracted under `"$trial"`, with its own `CARGO_TARGET_DIR`; the working tree stays as it is.
- On the kit's display, `xdotool` from the dev shell (`nix develop --command sh -c 'command -v xdotool'`, with `DISPLAY=:77`; `Driver` takes the same package from the flake's nixpkgs) sends trusted keys, typing and clicks: find the window with `search --name '^Tir$'`, and `mousemove --window <id> <x> <y>` takes CSS pixels. Otherwise drive the page through `Page.evaluate`: `element.click()`, a `KeyboardEvent` `keydown` dispatched on `document.activeElement` for a key such as F6 or Escape (it reaches Tir's key handlers but not default actions such as Tab's focus move or typed text), an `input` event after setting a field, edits through `globalThis.tirView`, and `import("/src/ui/<module>.ts")` to call a module directly, such as `pdf-export.ts` `makePdf`; `performance.getEntriesByType("resource")` lists the worker modules that loaded. Two PDFs made in the page differ in their timestamp.
- Projects' **Import…** opens the native file chooser, which the inspector cannot reach: have the driver replace `tirScreen.side.projects.side.pick` with an async function returning `{ name, text }`, a `.fountain` or `.fdx` name and its text.
- A new draft or project takes a random identity (`library.ts` `newId`, 16 bytes from `crypto.getRandomValues`), so runs that fork, create or import differ in their files. Before the first step, have the driver replace `crypto.getRandomValues` for a `Uint8Array` of 16 bytes only, filling it from a counter. A constant, or replacing every call, breaks Tauri's IPC callbacks, which draw their ids from it too.
- When only command code changes and the page does not, `commands` replaces panel captures. A change to a command's name or arguments changes `tools/trial/commands.ts` with it, so take the "before" run with HEAD's copy (`git archive HEAD src tools`).
- A resize can fail to apply: `Driver.resize` waits up to 5 s for the page's `innerWidth` and `innerHeight` to match and throws otherwise, so a throwaway driver checks them the same way and retries.
- After `other` pushes, Tir hears of it only when it asks GitHub, and it ignores `glance_at_github` within 30 s of its last ask: `glanceUntil(page, description, condition)` asks every 3 s until the condition holds, about 30 s after the last ask.
- To keep an export inside the trial, send Ctrl+A to the native Save dialog and type an absolute path under `out/`; onto an existing file, GTK asks before replacing it, and only Replace (Alt+R) reaches Tir's refusal. After the dialog closes, wait until no element is `inert` before the next click: the draft action can still hold the window.
- A `src/core/` change needs no trial. Extract `git archive HEAD src tools tsconfig.json vite.config.ts package.json` into a temporary folder and link `node_modules` (and `calibration` for layout) into it. One throwaway script, run as `node script.ts <root>` (Node strips the types), imports the modules from that folder or the working tree and hashes their output over seeded random inputs; for a PDF, replace `globalThis.Date` with a fixed one first. Size the inputs to finish in seconds (`Dictionary.suggest` on SCOWL takes about 30 ms a call, so a few hundred words), and give the reviewer the script and its result. From the repository root, `mise exec -- pnpm exec vitest run --root <folder> <file>` runs a new test file copied into the folder against HEAD's code.

## Desktop UI checks

Use an [isolated native trial](#isolated-native-trial) for dialogs, clipboard, caret, accessibility and sizing. On affected panels check visible focus, F6 cycling and Escape/focus return.

- **Cross-page selection:** Open `?fixture=spike`. Drag from script text toward each edge and scroll with the button held. Check the anchor, release/Escape and Copy of offscreen text. Record the input device.
- **Focused-scene reflow:** At about 390 px window height, focus a scene with a forced break before a 25-line Action, a one-line Action and a 27-line General. Select forward into General; remove the break with Ctrl+Enter. The active end must stay above the status bar on the page it reports.
- **Find, F8, F7 and F6:** Use `trial=$(mise run editor-checking --prepare)` instead of `mktemp -d`; [launch with inspector](#measuring-the-editor), then run `mise run editor-checking "$trial"` on Hyprland after the draft opens.
- **Orca without a session bus:** Set `AT=$(nix build --no-link --print-out-paths nixpkgs#at-spi2-core)`. Start `dbus-daemon --config-file="$AT/share/defaults/at-spi2/accessibility.conf" --address="unix:path=$trial/a11y-bus" --nofork` and `"$AT/libexec/at-spi2-registryd"` separately. Set `AT_SPI_BUS_ADDRESS=unix:path=$trial/a11y-bus` for the registry, Tir and Orca; give Orca trial-local `HOME` and XDG directories. Move focus away and back. Orca's `SPEECH OUTPUT:` log alone does not prove playback.
- **Spelling announcement without Orca:** On the same bus, an AT-SPI listener (`gi` `Atspi.EventListener` registered for `object:announcement`) receives the status text, with `detail1` 1 (polite), from the frame named Tir. Tir announces only while its window is active.

## Measuring the editor

Add `WEBKIT_INSPECTOR_HTTP_SERVER=127.0.0.1:9339` to the isolated dev launch; use only the trial listener and pass the absolute `"$trial"` path.

- **Layout and hit-testing:** `mise run editor-placement "$trial" --fixture spike` at 100% zoom. A short script can miss long-script drift.
- **Typing:** `mise run editor-timing "$trial"` on a long fixture such as `spike`; `--page-boundary` isolates the disappearing-page transition. Use paired probes on the same machine and compare with the [recorded baseline](findings.md#typing-baseline). Core pagination timing does not measure editor responsiveness.
