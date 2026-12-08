# Tir: architecture and maintenance

Start at the affected subsystem below, or jump to [development commands](#working-here). [Repository invariants](../AGENTS.md#invariants) and the [product brief](brief.md) define what must stay true.

The webview owns editor state. Rust owns settings, file access, Git, dialogs and window close. Biome and the core's `tsconfig.json` enforce the core boundary. Spelling decisions stay in TypeScript; native GTK can relay announcements.

## Repository layout

| Path | Start here for |
| --- | --- |
| `src/core/` | `model.ts`, `format.ts`, `layout.ts`, `paginate.ts`, `script-map.ts`; versioned readers, interchange codecs, PDF and checks |
| `src/ui/` | `main.ts` composition; `editor.ts`, `projection.ts`, `sheets.ts` for script rendering; `saving.ts`, `opening.ts`, `library.ts` for persistence and IPC |
| `src-tauri/src/` | `library.rs`, `files.rs`, `settings.rs`, `instance.rs`, `dialogs.rs`; `backup.rs`, `git.rs`, `github.rs` and `closing.rs` |
| `tools/` | Parity diagnostics and native editor checks; task entry points in `mise.toml` |
| `flake.nix`, `mise.toml` | Release, development shell and pinned tools |

Tests live beside TypeScript code or in the relevant Rust module. Use original fixtures.

## Library on disk

```text
Screenplays/
  dictionary.txt                 # Custom dictionary, one word per line
  Salt Line/
    project.json                 # Project name, drafts and active draft
    drafts/
      First Draft.tir            # Authoritative draft and title page
      First Draft.fountain       # Generated copy
```

The default is `~/Screenplays` (under `TIR_CONFIG_DIR` in a trial). Names derive from display names; version 2 manifests store stable project and draft IDs separately. The first path change on a version 1 manifest anchors IDs to the old paths. Matching content alone does not prove an older client's rename. Update both machines before using version 2 manifests.

`src/core/file-names.ts` and Rust enforce portable names. Refuse unreadable data rather than rewriting it. Bump the format version if old readers would misinterpret a change. Preserve field order and one element per line for useful Git diffs.

Publish a project manifest only after the files it names are ready; remove superseded draft paths only after the new manifest is durable. Once a change is visible, the UI and saver must follow the published location even when directory sync or cleanup fails. A case-only rename on a case-insensitive volume needs a recoverable intermediate location; a direct rename can report success without changing the spelling. See [filesystem findings](findings.md#library-on-disk).

Tir locks the settings directory and the library directory it opens. The lock excludes another Tir, not other programs. Rust checks the library identity and uses expected file or project state before replacing or deleting data. The swap-based check narrows a race on supported filesystems; it cannot exclude every concurrent write or directory replacement. Close Tir before pulling, moving or editing library data outside it.

## The draft file

`src/core/draft-file.ts` serializes the logical model. Formatting offsets are UTF-16 ranges into stored text, not printed cells. A draft's name is in `project.json`, not in the `.tir` file. Derive the Fountain copy from the draft; never read it as authoritative text.

## Writing files

Rust writes an exclusive temporary file beside the destination, syncs it, publishes it, then syncs the directory. Never reuse or clean up a temporary path another process owns. Export uses no-replace rename or a hard-link fallback, and refuses when neither can protect the destination. A sync error after publication can leave a complete file. Do not turn that into an overwrite on retry.

## File access

The webview never supplies arbitrary paths. Rust validates library names and keeps native picker paths on its side. Keep release capabilities and CSP narrow: no general filesystem or dialog IPC, devtools, inspector or test harness globals.

## Saving and opening

Keep saves serialized and bounded during continuous typing; settle the current snapshot before switching or closing. Save the `.tir` before its Fountain copy. If interrupted between the two, repair the copy from the matching `.tir` on opening. Keep serialization in the worker where available; a stale-file refusal is a conflict, not an ordinary retry. On close, settle the UI's draft and settings work, finish in-flight library commands, then finish backup before releasing the instance locks.

## Backup

`backup.rs` schedules backup, `git.rs` owns Git commands, and `github.rs` owns destination parsing and privacy checks. Recording is serialized with library writes; network calls do not hold the library command lock. A save during sync stays pending. Only Tir-owned paths belong in outgoing history, regardless of `.gitignore`. Preserve an existing `.gitignore` and report **Backed up** only if the remote contains every draft named in the manifests. Refuse unrelated repositories and in-progress Git operations.

`sync.rs` applies incoming work; `src/ui/sync.ts` uses saver state to decide when to replace the on-screen draft. The backup thread fetches without touching the work tree; versioned statuses let the UI ignore stale notifications. `bring_in` records local changes under the library command lock unless recovering an existing transaction. Validate the incoming tree and all manifest-referenced drafts, then journal before touching the work tree. Resolve work tree, branch and index before recording again. A pending journal is not a local edit. Follow a rename on screen only when manifest IDs prove identity.

For diverged history, `describe_divergence` describes both sides and `src/core/combine.ts` plans the file-level combination. Rust validates the plan against disk and Git objects and journals it in `.git/tir-combine.json` before writing files. Write the conflict copy before replacing the original. Stage every planned file and validate manifest coverage before the two-parent commit. Keep an obstructed journal and never record a half-applied result as local work. This path also handles incoming case-only changes on folding volumes; the saver waits for reconciliation.

The supported remote is private GitHub over SSH or HTTPS, using unattended authentication via OpenSSH or supported Git credential settings. Check the actual fetch/push destination and verify privacy before uploading. The anonymous REST check is a public-visibility test, not proof of identity or existence; a `404` needs the separate authenticated Git check. Do not weaken this boundary to support a credential helper. See [GitHub findings](findings.md#github).

To open a populated backup, Tir downloads and validates the default branch in a private temporary folder beside the destination. The native picker and confirmation keep paths on the Rust side. Tir settles the open draft and settings before handover, locks the clone, and publishes it by atomic directory exchange (the destination filesystem must support it). A separate destination updates the library setting without carrying over the last-open project. The original library is not merged or backed up on this restart.

After each completed Git write phase, Tir records the private checkout only if its entries fit the outputs of that phase and the selected backup tree. Git inherits the staging folder's lock and receives `SIGKILL` when Tir exits; a helper it started may outlive it and keeps the lock until it ends. Each open sweeps beside its destination and beside the current library. The sweep skips locked folders and requires the entire checkout to match its recorded names, identities and metadata. It moves entries into a fresh private removal directory and verifies them there instead of deleting recursively by an old path. A replacement is left alone; if its original name is taken before Tir can put it back, it is kept in the private removal directory. Nothing sweeps removal directories. Unrecorded downloads, downloads with any trace of an unfinished Git phase (even a removed temporary file changes its folder's times) and library folders left by a failed exchange stay.

### Recover a draft from backup history

Recover into a separate library, not the working one. Use the private backup's clone URL. A version that never reached backup cannot be recovered this way.

```sh
backup_url='git@github.com:OWNER/REPOSITORY.git'
recovery=$(mktemp -d "$HOME/tir-recovery.XXXXXXXX") &&
  git clone --no-checkout -- "$backup_url" "$recovery/history" &&
  git -C "$recovery/history" -c core.quotePath=false log --all --name-status -- '*.tir'
```

Pick a commit **containing** the draft, not the commit that removed it. Use the project folder at that commit; verify its draft path before extracting.

```sh
commit='COMMIT_ID'
project='Salt Line'
git -C "$recovery/history" -c core.quotePath=false --literal-pathspecs \
  ls-tree -r --name-only "$commit" -- "$project"
```

Copy the whole project so its manifest, drafts and copies agree. If a step fails, start in a fresh directory. The recovery library has no backup remote.

```sh
mkdir -- "$recovery/Screenplays" &&
  git -C "$recovery/history" --literal-pathspecs archive --format=tar \
    --output="$recovery/project.tar" "$commit" -- "$project" &&
  tar --extract --keep-old-files --file="$recovery/project.tar" \
    --directory="$recovery/Screenplays" &&
  TIR_CONFIG_DIR="$recovery" XDG_DATA_HOME="$recovery/data" \
    XDG_CACHE_HOME="$recovery/cache" tir
```

Open the recovered project and select the draft in Tir; the `.tir` keeps details the Fountain copy may lose. To bring it back into the working library without overwriting anything, export FDX from the recovery window and import it as a new draft or project in the normal window. Keep the recovery directory while needed.

## Settings

Settings are in `$XDG_CONFIG_HOME/dev.tir.desktop/settings.json` (`~/.config` by default), or `$TIR_CONFIG_DIR/settings.json` in a trial. A custom `library` is set by editing the settings file while Tir is closed; use an absolute or `~/` path. Tir changes it only when [opening a backup](#backup) into a separate folder, and restarts to apply it; the page cannot change the library path. Development and release builds use the same locations unless isolated.

## Fountain

Use the typed Tir clipboard representation internally, not ProseMirror's default copy. Clipboard writes must complete synchronously. Explicit Fountain export checks writer losses before offering to save; the automatic copy cannot prompt. See [format findings](findings.md#fountain) before changing round trips.

## Final Draft files

FDX import uses a bounded, resolver-free XML parser. Keep import limits and DOCTYPE refusal; fail rather than silently truncating input or omission reports. The reader uses conventional title-page positions for unlabelled input. Tir's exported attributes preserve details on its own round trip that another writer may discard. Tir keeps its own layout and reports unsupported input settings instead of silently claiming full fidelity. For notes anchored inside an element split over pages, report the page of the offset, not just the element's start.

## PDF

PDF calls the same layout engine as the editor. `pdf.ts` owns faithful placement and preflight, not a second line-breaking pass. Keep the editor and PDF on the same fonts, title-page metrics and character grid; style boundaries must not split the drawn glyph. Preserve refusal before the native picker for text or geometry the writer cannot represent. Keep export generation off the interface thread where workers are available. See [font and PDF findings](findings.md#courier-prime).

## The editor

`projection.ts` positions engine breaks in the ProseMirror view; `sheets.ts` draws page numbers and generated cues outside the editable root. Use the native selection endpoint for caret scrolling: one model offset can have two visual positions at a break. Finish applying paragraph positions before measuring that endpoint, even when the view requests a scroll during its update. Use `status-bar.ts`'s `scriptFloor` for popups and match scrolling. Keep the editor mounted over Projects and title-page transitions; a different draft gets fresh history.

Use shared command records for keys, pressed states, tooltips and the shortcut sheet. Preserve plugin order so suggestions get first use of their keys. Avoid whole-draft DOM or model work per keystroke. See [editor findings](findings.md#editor) before changing the document scroller, block flow or top-left transform.

The document scrollbar takes space only when needed; the status bar ends above the horizontal scrollbar. Use the root's `clientHeight` and `clientWidth` for viewport edges so the scrollbar gutters don't count as visible script.

### Desktop UI checks

Use an [isolated native trial](#isolated-native-trial) for WebKitGTK, dialogs, clipboard, caret, accessibility or sizing effects. Chromium is composition evidence only. For affected panels, check visible focus, F6 and Escape/focus return; don't signal state by colour alone.

For cross-page selection, open `?fixture=spike` in an isolated native trial. Hold the primary button from inside script text, drag toward each window edge, and try scrolling while holding the button. Check that the anchor stays put, that motion after release or Escape does not extend the selection, and that Copy includes the selected text on offscreen pages. Record whether the trial used a mouse, trackpad or emulated pointer.

For focused-scene reflow, use a short isolated window (about 390 px high). In a scene with a forced break before a 25-line Action, followed by a one-line Action and a 27-line General element, turn on Scene focus. Select forward from the first Action into General and press Ctrl+Enter to remove the break. Check the active end of the selection, not its start: it stays visible above the status bar on the page the bar reports.

For the Find, F8 and F7 regression, prepare `trial=$(mise run editor-checking --prepare)` instead of `mktemp -d`, use the [inspector launch](#measuring-the-editor), then run `mise run editor-checking "$trial"` once the draft opens. It checks the F6 route with the sidebar in its current state and checks that moving into an empty scene hides its finding even before a pending edit check runs.

If the session's accessibility bus is unavailable, use a trial-local one for Orca. Take `AT` from `nix build --no-link --print-out-paths nixpkgs#at-spi2-core`. In separate processes, run `dbus-daemon --config-file="$AT/share/defaults/at-spi2/accessibility.conf" --address="unix:path=$trial/a11y-bus" --nofork` and `"$AT/libexec/at-spi2-registryd"`. Set `AT_SPI_BUS_ADDRESS=unix:path=$trial/a11y-bus` for the registry, Tir and Orca. Give Orca a trial-local `HOME` and XDG directories. Move focus away and back before checking; Orca's `--debug-file` `SPEECH OUTPUT:` lines do not by themselves prove playback.

## Working here

### Setting up a machine

Use x86-64 NixOS with `nix-command` and `flakes` enabled, `mise` and `git` on `PATH`, and `programs.nix-ld.enable = true` for mise's prebuilt tools. A graphical session is needed for native checks. In a trusted checkout:

```sh
mise trust
mise install
mise run install
```

`mise.toml` pins Node, pnpm and Rust; `flake.lock` pins GTK/WebKitGTK. `mise run dev` and `mise run check` enter `nix develop`; run direct native builds in that shell. For blank windows or EGL/DRI errors, compare the workstation's NixOS revision with `flake.lock`. See [README](../README.md#install) for the release install.

### Running and checking

- Default to focused checks. TypeScript behaviour: `mise exec -- pnpm exec vitest run <test-files>`. Tests run in Node; a test that needs a DOM opts in with `// @vitest-environment happy-dom` as its first line. Happy DOM keeps focus on a control that becomes disabled, which WebKit does not, so such a test moves focus itself (see `src/ui/backup-panel.test.ts`). Types: `mise exec -- pnpm exec tsc -p tsconfig.json`; also `-p src/core/tsconfig.json` for core boundaries. Style: `mise exec -- pnpm exec biome check <paths>`. Rust example: `nix develop --command cargo test --manifest-path src-tauri/Cargo.toml --locked library::tests`.
- `mise run check` is the aggregate command for changes spanning the stack when narrow checks cannot cover them. `mise run fmt` applies formatting and safe fixes repo-wide; use focused checks for focused edits. Docs-only changes need a review of claims and links, not an app build.
- Nix's Git flake cannot see untracked files. For an isolated test of a change in another Git worktree, install dependencies there; sharing the main `node_modules` lets pnpm rewrite its links into the throwaway worktree.
- `mise run parity` compares Tir with PDFs in ignored `calibration/`; it is diagnostic, not an acceptance check. See [calibration inputs and limitations](findings.md#calibration). Neither parity nor `mise run pagination-timing` needs the Nix shell.

### Isolated native trial

Start with fresh settings and storage. Never copy in the writer's settings: a `library` field would override isolation.

```sh
trial=$(mktemp -d) &&
  (
    export MISE_DATA_DIR="${MISE_DATA_DIR:-${XDG_DATA_HOME:-$HOME/.local/share}/mise}" \
      TIR_CONFIG_DIR="$trial" XDG_DATA_HOME="$trial/data" XDG_CACHE_HOME="$trial/cache"
    mise run dev
  )
```

Set `MISE_DATA_DIR` before changing `XDG_DATA_HOME` to reuse the pinned runtimes. The library is `"$trial/Screenplays"`. Keep import fixtures and export destinations in the trial. Vite uses port 1420; don't stop someone else's server to take the port. For a release trial, replace `mise run dev` in the subshell with `nix profile add --profile "$trial/profile" .#tir && "$trial/profile/bin/tir"`. Never use the writer's profile for a trial.

For backup trials, make a local bare repository at `"$trial/remotes/OWNER/NAME.git"`. In `"$trial/gitconfig"`, configure `[url "$trial/remotes/"]` with `insteadOf = git@github.com:` and `insteadOf = https://github.com/`. Use `"$trial/gitconfig-anonymous"` to map HTTPS to `"$trial/public/"`; a bare repository reachable there represents a public one. Trial Git is file-only. A second clone can simulate the other machine; a failing `remote.origin.receivepack` or `uploadpack` in trial Git config can simulate transport errors, and `uploadpack = "sleep 25; git-upload-pack"` a slow GitHub.

For editor placement on Xvfb, create `trial=$(mktemp -d)` first and reuse that path in the launch subshell above. Pick an unused display, then start Xvfb at 96 DPI and run an XSettings daemon with unhinted text:

```sh
xvfb=$(nix build --no-link --print-out-paths nixpkgs#xvfb)
"$xvfb/bin/Xvfb" :77 -screen 0 1440x900x24 -dpi 96 -nolisten tcp &
xvfb_pid=$!
```

After the X server is ready:

```sh
xsettings=$(nix build --no-link --print-out-paths nixpkgs#xsettingsd)
cat > "$trial/xsettings" <<'EOF'
Xft/Antialias 1
Xft/HintStyle "hintnone"
Xft/Hinting 0
Xft/RGBA "none"
EOF
DISPLAY=:77 "$xsettings/bin/xsettingsd" -c "$trial/xsettings" &
xsettings_pid=$!
```

Start the isolated dev launch only after `DISPLAY=:77 "$xsettings/bin/dump_xsettings"` lists those settings. In the launch subshell, unset `WAYLAND_DISPLAY` and export `DISPLAY=:77 GDK_BACKEND=x11`. In this setup WebKit reports `devicePixelRatio === 1`; the default DPI and font settings give different [placement failures](findings.md#editor).

Close only the trial window normally so it can save, then stop the dev process you started. Use the address-targeted Hyprland helpers in `tools/inspector.ts`, which identify windows by `TIR_CONFIG_DIR`, not title. On Xvfb, run `nixpkgs#openbox` on the same display and close the trial window by ID with `nixpkgs#wmctrl` (`wmctrl -i -c`), then stop the Openbox, XSettings and Xvfb processes you started. `Page.open` finds the trial by its inspector on any display; `sendKey` and `closeWindow` need Hyprland.

Pointer input and screenshots are desktop-wide; use an isolated display for them. If `devicePixelRatio` is not 1, scale CSS coordinates before passing them to `xdotool`. Without a window manager, keyboard focus follows the pointer; keep it inside the window when sending keys. GTK's folder picker opens on Recent, where a typed path does nothing: click Home, then press Ctrl+L, type the path with a trailing slash, and press End and Return.

### Measuring the editor

For inspector tools, add `WEBKIT_INSPECTOR_HTTP_SERVER=127.0.0.1:9339` to the isolated dev launch. Pass the absolute `"$trial"` path and use only that trial's listener. Use `mise run editor-placement "$trial"` with `every` for layout and hit-testing, and `mise run editor-timing "$trial"` with a long fixture such as `spike` for paired typing probes against the [baseline](findings.md#typing-baseline). Use `--page-boundary` when only testing that transition. Core pagination timing does not measure editor responsiveness.

To verify an Xvfb setup, run `mise run editor-placement "$trial" --fixture spike` at the default 100% editor zoom. A short draft can pass even when placement drifts across a long script.
