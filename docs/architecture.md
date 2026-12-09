# Tir: architecture and maintenance

Use the subsystem map for refactors and [Working here](#working-here) for commands. [Repository invariants](../AGENTS.md#invariants) and [product decisions](brief.md) define what must stay true.

The webview owns editor state and spelling decisions; Rust owns trusted paths, settings, Git, dialogs and window close. GTK relays native accessibility announcements.

## Repository layout

| Path | Start here for |
| --- | --- |
| `src/core/` | `model.ts`, `format.ts`, `layout.ts`, `paginate.ts`, `script-map.ts`; versioned readers, interchange codecs, PDF and checks |
| `src/ui/` | `main.ts` composition; `editor.ts`, `projection.ts`, `sheets.ts` for script rendering; `saving.ts`, `opening.ts`, `library.ts` for persistence; `ipc.ts`, the one typed table of Rust commands and events |
| `src-tauri/src/` | `lib.rs` launch and commands; `paths.rs`, `library/`, `files.rs`, `settings.rs`, `instance.rs`, `dialogs/`, `accessibility.rs`; `backup/`, `git/`, `github.rs` and `closing.rs` |
| `tools/` | Parity diagnostics and native editor checks; task entry points in `mise.toml` |
| `flake.nix`, `mise.toml` | Release, development shell and pinned tools |

Tests live beside TypeScript code and in the Rust modules.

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

`project.json` v2 stores stable IDs independently of display-name-derived paths. The first path change to a v1 manifest anchors IDs to the old paths. Matching content alone does not prove a rename. Update both machines before using v2 manifests.

`src/core/file-names.ts` and Rust enforce portable names. Refuse unreadable data rather than rewriting it. Bump the format version if old readers would misinterpret a change. Preserve field order and one element per line for useful Git diffs.

Publish the manifest after its named files and remove superseded paths only once it is durable; a file no manifest names harms nothing. A new project appears in the library only once its files and folders are durable. After publication, the UI and saver follow the new location even if sync or cleanup fails. A draft rename whose manifest write fails but leaves Tir's manifest in place, as when another program's version could not be put back, counts as published; when Tir cannot tell which manifest is in place, it keeps the renamed files. Use a recoverable intermediate location for case-only renames on folding filesystems; see [filesystem findings](findings.md#library-on-disk).

Settings and library locks exclude another Tir, not other programs. Tir claims both before it makes its window (`create: false` in `tauri.conf.json`), so a refused Tir shows only its message. Rust checks library identity and expected file or project state before mutations; even the swap-based check cannot exclude every concurrent change. Close Tir before external edits, moves or pulls. Library commands run one at a time; listing reads Git's draft dates after releasing that lock, so no save waits for Git. Each of those reads stops after two seconds and never refreshes the index or fetches objects. Tir never packs the repository, so it walks history once and afterwards only the commits added since the last walk; a walk that fails drops every cached date and is not retried for the same HEAD. Delete removes a project only as listed: the listing takes each folder's version before reading it, and Delete compares that version before and after moving the folder aside.

## The draft file

`src/core/draft-file.ts` serializes the logical model. Format ranges are UTF-16 offsets into stored text, not displayed cells. The draft name belongs to `project.json`.

## Writing files

Create an exclusive temporary file beside the destination, sync it, publish, then sync the directory. Do not reuse another process's temporary paths. Export uses no-replace rename or hard link and refuses without either. A directory sync error after publication can leave a complete file; retry must not overwrite it, and a retry that finds the write already done still syncs the directory. Where the volume supports `RENAME_EXCHANGE`, a checked replace never discards another program's file: one put in its place after the check is swapped back or, failing that, kept under the temporary name its error gives. Elsewhere, one put there between the check and the rename is replaced unseen. Tir removes a draft, a project folder or a file an incoming change removes only by moving it aside and checking it there; one that changed is put back, never deleted. A deleted or renamed draft's Fountain copy is generated, so Tir removes it unchecked, as a save replaces it unchecked.

## File access

The webview never supplies arbitrary paths. Rust validates library names and keeps native picker paths on its side. Keep release capabilities and CSP narrow: no general filesystem or dialog IPC, devtools, inspector or test harness globals.

## Saving and opening

Serialize saves and keep them bounded under continuous typing. Settle the current snapshot before switching or closing. Publish `.tir` before its Fountain copy; opening repairs the derived copy without rewriting the draft. Use a worker for serialization where available. A stale-file refusal is a conflict, not a retry. A library command that may have changed files tells backup, even when it fails part way. A save or copy repair refused because the draft changed wrote nothing, so it does not tell backup of a change; otherwise each retry would put the backup off again. Once the page can save, Rust holds each request to close the window and sends it to the page again as `tir://close`, for a page that missed one while loading; a request 5 s or more after the first held one closes the window, so a hung or gone page cannot keep it open, though the page's own message box may outlast that wait. Close settles draft and settings work, in-flight library commands, then backup before releasing locks, so the next Tir cannot race this one's last push.

## Backup

`backup/` schedules: `mod.rs` answers the page, `worker.rs` runs backup's thread and `report.rs` keeps the status it publishes; `git/` runs Git; `github.rs` validates the remote. Git runs with the library as its work tree and the library's own `.git` folder as its repository, whatever the environment names, with empty input, no prompts or optional locks, C-locale messages Tir can match, and a time limit. Write Tir's `.gitignore` before making the library a repository, so no commit is made without it. Serialize recording with library writes, not network calls; saves during sync stay pending. Connect one repository at a time, on backup's thread, so no push to the one it replaces is under way. Read what GitHub's history would bring in outside the library lock, and publish it only if neither branch moved meanwhile. A Git read that fails fails the check: back off, say why, keep a pause. Never take it for an answer such as no remote, nothing waiting or no refusal; keep showing what was last read, and still check after recording, on closing too, when Tir could not read whether anything waits. Once closing, take no request but the close, whose time limit counts from the request, not from the end of a check under way. Only Tir-owned paths enter outgoing history, regardless of `.gitignore`; preserve the writer's ignore file. Report **Backed up** only when the remote contains the drafts named by manifests. Refuse unrelated repos, in-progress operations, conflicts no operation marks (staging would take them as resolved) and repository settings outside the subset Tir supports. Object ids reach Git only once checked as hexadecimal, so none can be read as an option.

`sync/` applies incoming work: `validate.rs` decides what may come in, reading drafts and manifests in `format.rs` by the rules of `draft-file.ts` and `project-file.ts` (change them together); `forward.rs` brings GitHub's work in when it is simply ahead, `describe.rs` and `combine.rs` handle divergence, and `moves.rs` follows renames. `src/ui/sync.ts` uses saver state and versioned notifications to reconcile the open draft. Fetch does not touch the work tree. `bring_in` records local changes unless recovering, and recovery does not ask the page again about the draft on screen; validate incoming trees and drafts, journal before applying, then reconcile work tree, branch and index before recording again. A change to a path that is not Tir's, a deletion included, refuses the whole of it. A pending journal is not a local edit. A journal, not the branch, marks unfinished work, and one Tir cannot look for counts as pending. Removing a finished forward journal syncs its folder only as best effort: replaying one a crash brings back is harmless. Follow renames only with proven manifest identity. An incoming name counts as another spelling of an old entry only when found before the first write and journaled, and only when that entry is among the planned removals. Applying (`library/apply.rs`) removes those aliases and then their old project folders first, then creates and replaces files, writes manifests, removes files and removes manifests last; a replay accepts each path only in its before or after state.

For divergence, `describe_divergence` feeds `src/core/combine.ts`; Rust validates its plan, journals to `.git/tir-combine.json`, writes conflict copies before replacing originals, and validates staged manifest coverage before committing. New paths are checked against the ignore rules the plan leaves, nested ignore files and `.git/info/exclude` included, without writing to the work tree: a planned `.gitignore` is checked in a probe folder under `.git`. The staged tree must differ from ours in exactly the planned paths and bytes, and its commit is journaled before it is published; a journal whose commit is published is cleared when next read, so removing it after publishing may fail harmlessly. Keep obstructed journals; never record a half-applied combination as local work. The saver waits for reconciliation, including case-only moves.

Private GitHub over SSH or HTTPS uses unattended authentication with only the machine's or the user's credential settings; only a trial's settings may rewrite GitHub's address, to a local repository. Check the actual fetch/push destination and privacy before upload. Anonymous REST `404` is not proof a repo exists or is private; keep the authenticated Git check. See [GitHub findings](findings.md#github).

Opening a backup stages the validated default branch beside the destination. Rust owns picker paths, settles draft and settings, locks the clone and publishes by atomic directory exchange. A new library setting does not inherit the last-open project. `backup_open/` does this: `mod.rs` chooses the destination, stages and installs; `record.rs` defines what a checkout's record holds and which files each Git phase may leave; `sweep.rs` names staging folders and removes abandoned ones.

Record a checkout only after a completed Git write phase, against its expected outputs and backup tree. A Git child or helper can hold the staging lock after Tir exits. Cleanup skips locked checkouts and requires recorded names, identities and metadata to match. Move entries to private removal storage and verify them there before deletion. Never delete a replacement or sweep a prior removal directory. See [retained downloads](brief.md#known-limits-and-verification-gaps).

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

Settings are in `$XDG_CONFIG_HOME/dev.tir.desktop/settings.json` (`~/.config` by default), or `$TIR_CONFIG_DIR/settings.json` in a trial. A custom `library` is set by editing the settings file while Tir is closed; use an absolute or `~/` path. Tir changes it only when [opening a backup](#backup) into a separate folder, and restarts to apply it; the page cannot change the library path. Development and release builds use the same locations unless isolated. A reader takes the fields it knows from any settings version and the default for the rest, so raise the version only when a field changes meaning.

## Fountain

Clipboard writes are synchronous and use Tir's typed representation internally, not ProseMirror's default copy. Preserve explicit export's loss preflight; the automatic copy cannot prompt. See [round-trip findings](findings.md#fountain). A clipping is open at its start when its first element is the end of one, which a paste joins to the text before the caret, and open at its end when its last is the start of one, which takes in the text after the caret; text from within one element is open at both ends.

## Final Draft files

Keep bounded, resolver-free XML parsing and DOCTYPE refusal. Do not truncate input or omission reports. Fountain and Final Draft imports share `import-report.ts`'s `OmissionBudget`, kept apart from the script's limits because each omission becomes a row of the import report. Unlabelled title fields use conventional positions; custom export attributes are only guaranteed on Tir's own round trip. Report unsupported layout settings. For an anchored note on a split element, use the page of its offset.

## PDF

`pdf.ts` places and preflights the shared layout. Match editor fonts, title metrics and grid; do not split drawn glyphs across style boundaries. Refuse unsupported output before the native picker; keep export work in the worker where available. See [font findings](findings.md#courier-prime).

## The editor

`projection.ts` applies engine breaks; `sheets.ts` draws generated cues and page numbers outside the editable root. Measure native selection endpoints after positioning paragraphs; model offsets can have two visual positions at breaks. `status-bar.ts`'s `scriptFloor` bounds popups and match scrolling. Use `clientHeight` and `clientWidth` for viewport edges, excluding scrollbar gutters.

Keep the editor mounted over Projects and title-page transitions. Use shared command records for bindings, pressed states, tooltips and shortcut help; plugin order gives suggestions first use of keys. Avoid whole-draft work per keystroke. Check [editor findings](findings.md#editor) before changing the document scroller, block flow or top-left transform.

### Desktop UI checks

Use an [isolated native trial](#isolated-native-trial) for dialogs, clipboard, caret, accessibility and sizing. On affected panels check visible focus, F6 cycling and Escape/focus return.

- **Cross-page selection:** Open `?fixture=spike`. Drag from script text toward each edge and scroll with the button held. Check the anchor, release/Escape and Copy of offscreen text. Record the input device.
- **Focused-scene reflow:** At about 390 px window height, focus a scene with a forced break before a 25-line Action, a one-line Action and a 27-line General. Select forward into General; remove the break with Ctrl+Enter. The active end must stay above the status bar on the page it reports.
- **Find, F8, F7 and F6:** Use `trial=$(mise run editor-checking --prepare)` instead of `mktemp -d`; [launch with inspector](#measuring-the-editor), then run `mise run editor-checking "$trial"` on Hyprland after the draft opens.
- **Orca without a session bus:** Set `AT=$(nix build --no-link --print-out-paths nixpkgs#at-spi2-core)`. Start `dbus-daemon --config-file="$AT/share/defaults/at-spi2/accessibility.conf" --address="unix:path=$trial/a11y-bus" --nofork` and `"$AT/libexec/at-spi2-registryd"` separately. Set `AT_SPI_BUS_ADDRESS=unix:path=$trial/a11y-bus` for the registry, Tir and Orca; give Orca trial-local `HOME` and XDG directories. Move focus away and back. Orca's `SPEECH OUTPUT:` log alone does not prove playback.
- **Spelling announcement without Orca:** On the same bus, an AT-SPI listener (`gi` `Atspi.EventListener` registered for `object:announcement`) receives the status text, with `detail1` 1 (polite), from the frame named Tir. Tir announces only while its window is active.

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

| Scope | Command from repo root |
| --- | --- |
| TypeScript behaviour and callers | `mise exec -- pnpm exec vitest run <test-files>` |
| TypeScript types | `mise exec -- pnpm exec tsc -p tsconfig.json`; also `-p src/core/tsconfig.json` for core boundaries |
| Style | `mise exec -- pnpm exec biome check <paths>` |
| Rust module | `nix develop --command cargo test --manifest-path src-tauri/Cargo.toml --locked library::` (substitute the affected module) |
| Cross-stack change not covered by focused checks | `mise run check` |

TypeScript tests run in Node unless they opt into Happy DOM. Its focus behaviour when a control disables differs from WebKit; see [`backup-panel.test.ts`](../src/ui/backup-panel.test.ts).

Core tests build elements with `el` or the per-type `heading`, `action`, `cue`, `paren`, `dialogue`, `transition` and `shot`, and random scripts with `seededRandom` and `pick`, all from `src/core/fixtures/scripts.ts`, and an empty title page with `model.ts` `emptyTitlePage`. Interface tests press Tab with `src/ui/fixtures/keys.ts`. Interface code builds elements with `src/ui/dom.ts` `el` and `button`, which are not the core test builder, and draws icons from its one `icon` registry; failure copy uses `src/ui/messages.ts` `errorMessage`, `sentence` and `couldNotSave`. The page reaches Rust only through `src/ui/ipc.ts`: `call` over its `Commands` table, `onEvent` and `exportPdf`; a new command needs a table entry whose argument names are the Rust parameters in camelCase. Commands and library functions fail with `src-tauri/src/error.rs` `Error`, which reaches the page as `{ kind, message }`; `ipc.ts` rejects with it as a `CommandError`, and the page branches on `kind` (`changed` means the file changed on disk since Tir read it), never on message text. Sync's checks stop with `sync::Halt`: a refusal, which pauses backup, or a failure.

A `backup/tests.rs` test that must show GitHub was not asked counts fetches with `github_asks` behind a `now()` barrier; a status read after a short sleep can pass before a check publishes, and the worker's `last_asked` is set before it fetches and pushes, so never time a window from the test's side. Its `failing_once`, `failing_at` and `failing_while` make Git fail on one argument: once, on its nth use, or while a file exists. A `failing_at` count runs from when the test arms it, so a change to the reads a check makes can move the read it fails; recount from a wrapped Git that logs its arguments. Each `wait_until` allows 10 s, and some tests take 7 s on an idle machine, so run `backup::` with no other checks alongside. Library tests sit beside each `src-tauri/src/library/` module and build on `library/fixtures.rs`: `Trial`, the project and draft texts, `delete_as_listed`, `pull_when_tir_commits`, the folder-tree `snapshot` and the long-name builders; `library::` runs them all. Git tests sit beside each `src-tauri/src/git/` module and build on `git/fixtures.rs` (`library`, `connected`, `edit`, `within_a_minute_of_now`) and `test_support` (`sandboxed`, `wrapped` for a Git that misbehaves on cue, `github`, `elsewhere`); `git::` runs them all. Sync tests sit beside each `src-tauri/src/sync/` module and build `project.json` values with `test_support` `manifest_by_path` (version 1) and `manifest_by_id` (version 2); `sync::` runs them. A library removal that must keep a changed entry goes through `library::set_aside_and_check`. Tauri commands compile as `pub(crate)`.

The `library::` tests of case-only renames and incoming case aliases also run with `TMPDIR` on an isolated VFAT volume, where they find aliases on disk instead of injecting them; add `--include-ignored` there for the test that needs a case-folding volume. The rest of `library::` needs links and non-UTF-8 names that VFAT lacks, so filter to `library::apply::` and the case-only tests there. `mkfs.vfat` on a small image file, then `udisksctl loop-setup` and `udisksctl mount`, make one without root; `udisksctl unmount` and `loop-delete` remove it.

Nix's Git flake cannot see untracked files. Install dependencies separately in a trial worktree; sharing `node_modules` lets pnpm rewrite its links.

`mise run parity` uses ignored `calibration/` inputs and is diagnostic, not an acceptance check. See [calibration](findings.md#calibration). Neither it nor `mise run pagination-timing` needs the Nix shell.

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

`MISE_DATA_DIR` preserves the pinned runtimes despite the new XDG data directory. Keep fixtures and output inside `"$trial"`; the library is `"$trial/Screenplays"`. If port 1420 is occupied, do not stop someone else's server. For a release trial, replace `mise run dev` with `nix profile add --profile "$trial/profile" .#tir && "$trial/profile/bin/tir"`.

**Backup trial:** Make a local bare repository at `"$trial/remotes/OWNER/NAME.git"`. In `"$trial/gitconfig"`, configure `[url "<absolute trial path>/remotes/"]` with separate `insteadOf = git@github.com:` and `insteadOf = https://github.com/` entries. Map HTTPS to a separate `public/` tree in `"$trial/gitconfig-anonymous"`; only repositories reachable there count as public. Trial Git is file-only. Use a second clone to stand in for the other machine.

**Xvfb placement trial:** Create `trial` before starting Xvfb; reuse it instead of allocating a new directory in the dev launch. Pick an unused display (here `:77`); use 96 DPI and unhinted text:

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

Wait until `DISPLAY=:77 "$xsettings/bin/dump_xsettings"` lists those settings. In the launch subshell, unset `WAYLAND_DISPLAY` and export `DISPLAY=:77 GDK_BACKEND=x11`. This setup gives WebKit a device pixel ratio of 1; defaults can cause false [placement failures](findings.md#editor).

Close the trial window normally before stopping its dev and display processes. On Hyprland, use address-targeted helpers in `tools/inspector.ts`; on Xvfb, use Openbox and `wmctrl -i -c` with the trial window ID. `Page.open` uses the inspector on either display; `sendKey` and `closeWindow` require Hyprland.

**Scripted Hyprland check:** Prepare a fresh `trial=$(mise run editor-checking --prepare | tail -1)` for each run, because a run changes its draft. Launch with the [inspector](#measuring-the-editor) and wait for port 9339. Drive it from a throwaway Node script inside `"$trial"` that imports `Page`, `dispatch`, `sendKey`, `closeWindow` and `sleep` from `tools/inspector.ts`; dev builds expose the editor view as `globalThis.tirView`. `sendKey` takes XKB key names and modifiers (`sendKey(window, "Tab", "SHIFT")`); Hyprland cannot send keysyms such as `ISO_Left_Tab`. For a narrow window, `dispatch` `hl.dsp.window.float({ action = "set", window = "address:…" })`, then `hl.dsp.window.resize({ x = 600, y = 700, window = "address:…" })`; at 600 px every top-bar fold applies. For a picture, send `Page.snapshotRect` (`{ x, y, width, height, coordinateSystem: "Viewport" }`) through `Page`'s private `call`, which returns a PNG data URL. Close the window with `closeWindow`, then stop the launch and delete `"$trial"`.

**Before and after a refactor:** capture the "before" run before editing, because the dev server serves the working tree live. For a Rust-only change, keep a copy of the debug binary built before editing (`cargo build --bin tir` in the Nix shell) and run each copy directly, with one `pnpm exec vite` serving the page to both. Prepare one trial folder with fixed project names and file times, keep a pristine copy, and restore it to the same path for each run, so paths and dates on screen match. Record each panel's `outerHTML` with sorted attributes, a `Page.snapshotRect` picture and `document.activeElement` after each Escape and F6, then diff the runs. A resize can fail to apply, so check the size in `trialWindows` and retry. A focused field's blinking caret leaves a 1-pixel-wide difference, and a popover or toast caught mid-fade a larger one. To keep an export inside the trial, send Ctrl+A to the native Save dialog and type an absolute path under `"$trial"`; onto an existing file, GTK asks before replacing it, and only Replace (Alt+R) reaches Tir's refusal. After the dialog closes, wait until no element is `inert` before the next click: the draft action can still hold the window. An exported PDF carries its creation and modification dates inside a compressed stream, so two runs' PDFs can differ in bytes and by a byte in size; compare them with both dates zeroed.

Use an isolated display for pointer input and captures. Scale CSS coordinates for `xdotool` if the device pixel ratio differs from 1. On bare Xvfb, keep the pointer inside the window for key input. If the GTK folder picker starts on Recent, choose Home before entering the folder with Ctrl+L.

### Measuring the editor

Add `WEBKIT_INSPECTOR_HTTP_SERVER=127.0.0.1:9339` to the isolated dev launch; use only the trial listener and pass the absolute `"$trial"` path.

- **Layout and hit-testing:** `mise run editor-placement "$trial" --fixture spike` at 100% zoom. A short script can miss long-script drift.
- **Typing:** `mise run editor-timing "$trial"` on a long fixture such as `spike`; `--page-boundary` isolates the disappearing-page transition. Use paired probes on the same machine and compare with the [recorded baseline](findings.md#typing-baseline). Core pagination timing does not measure editor responsiveness.
