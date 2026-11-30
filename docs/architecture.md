# Tir: architecture and maintenance

## Design rules

1. **One layout engine.** The editor, PDF, scene map and page counts use the same line and page breaks. The browser never wraps script text. Tir editor/PDF agreement is not evidence of Final Draft parity.
2. **The script model is authoritative.** A `.tir` draft stores text as typed, with element types and formatting. Fountain, FDX and PDF are interchange or presentation formats.
3. **Pure TypeScript core, native I/O.** `src/core/` has no DOM, ProseMirror, Tauri or Node dependencies in production. Biome's import rules and the core's own `tsconfig.json` enforce this. The UI owns editor state; Rust owns settings, file access, Git, native dialogs and window close. Spelling decisions stay in TypeScript; native GTK can relay an announcement to assistive technology.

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

The default is `~/Screenplays` (under `TIR_CONFIG_DIR` for a trial). Project folder and draft file names are derived from display names but are not identities to recompute after a rename. `src/core/file-names.ts` and Rust validation enforce portable entries. The manifest, draft file and settings schemas live in the core's format readers/writers. Refuse a project or draft the current version cannot read rather than rewriting it. Raise its format version if older readers would misinterpret the change. Keep stable field ordering and one element per line for meaningful Git diffs.

Publish a project manifest only after the files it names are ready; remove superseded draft paths only after the new manifest is durable. Once a change is visible, the UI and saver must follow the published location even when directory sync or cleanup fails. A case-only rename on a case-insensitive volume needs a recoverable intermediate location; a direct rename can report success without changing the spelling. See [filesystem findings](findings.md#library-on-disk).

Tir locks the settings directory and the library directory it opens. The lock excludes another Tir, not other programs. Rust checks the library identity and uses expected file or project state before replacing or deleting data. The swap-based check narrows a race on supported filesystems; it cannot exclude every concurrent write or directory replacement. Close Tir before pulling, moving or editing library data outside it.

## The draft file

`src/core/draft-file.ts` serializes the logical model. Formatting offsets are UTF-16 ranges into stored text, not printed cells. A draft's name is in `project.json`, not in the `.tir` file. Derive the Fountain copy from the draft; never read it as authoritative text.

## Writing files

Rust writes an exclusive temporary file beside the destination, syncs it, publishes it, then syncs the directory. Never reuse or clean up a temporary path another process owns. Export uses no-replace rename or a hard-link fallback, and refuses when neither can protect the destination. A sync error after publication can leave a complete file. Do not turn that into an overwrite on retry.

## File access

Tir writes only in the library or its own settings file, except for a new export file chosen in the native Save dialog. Import sources are read-only. The webview cannot pass an arbitrary path to read or write; library operations use Rust-validated names and dialogs keep paths on the Rust side. Keep the release capability and CSP narrow; no general filesystem or dialog IPC, no release devtools or environment-enabled WebKit inspector. Development fixtures and harness globals are not release features.

## Saving and opening

Keep saves serialized and bounded during continuous typing; settle the current snapshot before switching or closing. Save the `.tir` before its Fountain copy. If interrupted between the two, repair the copy from the matching `.tir` on opening. Keep serialization in the worker where available; a stale-file refusal is a conflict, not an ordinary retry. On close, settle the UI's draft and settings work, finish in-flight library commands, then finish backup before releasing the instance locks.

## Backup

`backup.rs` owns scheduling, sync and status; `git.rs` owns the Git command boundary; `github.rs` owns destination parsing and the privacy check. Recording is serialized with library writes, but network operations do not hold the library command lock. A save during a sync stays pending. Only Tir-owned paths belong in commits or outgoing history, not merely paths matched by `.gitignore`. Tir keeps a writer's existing `.gitignore`, so a successful push is not proof of a whole backup: report **Backed up** only when GitHub's snapshot holds every draft its project records name. Do not use backup to finish an in-progress Git operation or accept an unrelated repository. Tir never merges a draft's text, rebases or force-pushes.

In-app sync (`sync.rs`, `src/ui/sync.ts`): the webview decides when, Rust decides whether it is safe, since only the webview knows the saver's state. The backup thread never changes the work tree; it publishes **behind** when GitHub is strictly ahead, with the drafts GitHub changed (`incoming`), and keeps checking. The page settles the saver and calls `bring_in` at launch before opening the last draft (waiting at most about 3 s for the first check), when the window regains focus (which asks for a check at most every 30 s), when backup's status changes, and on the banner's **Load**. Under the library command lock, `bring_in` records first and brings nothing in if that gives this machine commits of its own. It refuses non-Tir paths, entries that are not plain files, and draft or project files whose format this build cannot read (`sync.rs` keeps the newest versions; a test checks them against the readers). It then writes GitHub's files by the library's write rules, never over a file that has changed or a local file at a new path, and moves the branch to the tracking commit, so the next push is a fast-forward. It holds everything back if that would change the draft the page asked it to keep, or delete it unless the page lets it go: the page replaces the draft on screen only at launch, on regaining focus with no unsaved edits, or on Load, closes one deleted elsewhere when it has no unsaved edits, and otherwise shows the banner. The draft on screen takes no edits until what came in is shown. Statuses carry a `version` so the page can drop one that arrived late.

When both machines have commits (**diverged**), the page combines them by file. The rules are pure functions in `src/core/combine.ts` (`combineProject`, `unionWords`, `combine`), not Rust: Rust's `describe_divergence` records first and lists each path either side changed since the merge base, with blob ids on each side, the texts of the affected `project.json` files and of a dictionary both changed, the drafts-folder and library entries for unique names, and the hostname for copy names. The page's plan names, for each path that differs from this machine's, a side's file, a text it made, or deletion; `combine` checks that the plan writes only Tir paths, that project texts are a readable format, and that HEAD, the tracking ref and the work tree are as described. It writes with the library's write rules and records one commit with this machine's and GitHub's commits as parents (`commit-tree`, no hooks or signing), which pushes as a fast-forward. The plan is journaled in `.git/tir-combine.json` before any file is written and removed after the commit. Backup records nothing while it exists, and the next describe returns it to apply again, so an interrupted combination finishes as planned without a second copy. If a planned file has changed from both this machine's and the planned version, or GitHub's branch no longer holds the planned commit, the journal is dropped and the page plans afresh. The plan writes this machine's copy before GitHub's version replaces the draft. Saves are held from describing to applying; the draft on screen follows its copy like a rename, keeping caret, scroll and undo. Backup pauses with the reason only for what Tir refuses: non-Tir files, a newer format, an unreadable file, or a plan the page refuses, such as a `.gitignore` both changed, until either history moves.

The supported remote is private GitHub over SSH or HTTPS, using unattended authentication via OpenSSH or supported Git credential settings. Check the actual fetch/push destination and verify privacy before uploading. The anonymous REST check is a public-visibility test, not proof of identity or existence; a `404` needs the separate authenticated Git check. Do not weaken this boundary to support a credential helper. See [GitHub findings](findings.md#github).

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

Settings are in `$XDG_CONFIG_HOME/dev.tir.desktop/settings.json` (`~/.config` by default), or `$TIR_CONFIG_DIR/settings.json` in a trial. A custom `library` is set by editing the settings file while Tir is closed; use an absolute or `~/` path. Runtime changes to the library path are not supported. Development and release builds use the same locations unless isolated.

## Fountain

Fountain is also the external clipboard format. The internal clipboard has a typed Tir representation; do not replace it with ProseMirror's default copy. Paste treats the text as body, not title-page metadata, and must complete clipboard writes synchronously. Explicit Fountain export checks what its own writer retains before offering to save; the automatic copy does not prompt. See [format notes](findings.md#fountain) before changing round-trip rules.

## Final Draft files

FDX import uses a bounded, resolver-free XML parser. Keep import limits and DOCTYPE refusal; fail rather than silently truncating input or omission reports. The reader uses conventional title-page positions for unlabelled input. Tir's exported attributes preserve details on its own round trip that another writer may discard. Tir keeps its own layout and reports unsupported input settings instead of silently claiming full fidelity. For notes anchored inside an element split over pages, report the page of the offset, not just the element's start.

## PDF

PDF calls the same layout engine as the editor. `pdf.ts` owns faithful placement and preflight, not a second line-breaking pass. Keep the editor and PDF on the same fonts, title-page metrics and character grid; style boundaries must not split the drawn glyph. Preserve refusal before the native picker for text or geometry the writer cannot represent. Keep export generation off the interface thread where workers are available. See [font and PDF findings](findings.md#courier-prime).

## The editor

One ProseMirror view edits the draft. `projection.ts` applies engine breaks and positions; `sheets.ts` draws page numbers and generated continuations outside the editable root. Use the native selection endpoint for caret scrolling: the same model offset can be on either side of a visual break. Clear the status bar using `status-bar.ts`'s `scriptFloor` for popups and match scrolling. Keep the editor mounted when showing Projects or the title page. Opening a different draft starts fresh editor history.

Use shared command records to change keys, pressed states, tooltips and the shortcut sheet. Preserve plugin order so suggestion menus take their own keys first. Avoid whole-draft DOM or model work per keystroke. Scroll the document, keep the editor frame in block flow and scale the script with a top-left transform, not CSS `zoom`. [Native editor findings](findings.md#editor) record why and what to retest.

### Desktop UI checks

Exercise the changed flow in an [isolated native trial](#isolated-native-trial) when it depends on WebKitGTK, native dialogs, clipboard, caret, screen readers or window sizing. A Chromium preview is useful for composition, not substitute evidence. Check visible keyboard focus, F6, and Escape/focus return for affected panels; don't convey state by colour alone. Use the [visual references](prototype/index.html) only for the affected surface.

For the Find/F8/F7 regression, prepare `trial=$(mise run editor-checking --prepare)` instead of `mktemp -d`, use the [inspector launch](#measuring-the-editor), then run `mise run editor-checking "$trial"` once the draft opens.

If the session's accessibility bus is unavailable, use a trial-local one for Orca. Take `AT` from `nix build --no-link --print-out-paths nixpkgs#at-spi2-core`. In separate processes, run `dbus-daemon --config-file="$AT/share/defaults/at-spi2/accessibility.conf" --address="unix:path=$trial/a11y-bus" --nofork` and `"$AT/libexec/at-spi2-registryd"`. Set `AT_SPI_BUS_ADDRESS=unix:path=$trial/a11y-bus` for the registry, Tir and Orca. Give Orca a trial-local `HOME` and XDG directories. Move focus away and back before checking; Orca's `--debug-file` `SPEECH OUTPUT:` lines do not by themselves prove playback.

## Working here

### Setting up a machine

Use x86-64 NixOS with `nix-command` and `flakes` enabled, `mise` and `git` on `PATH`, and `programs.nix-ld.enable = true` for mise's prebuilt tools. A graphical session is needed for native checks. In a trusted checkout:

```sh
mise trust
mise install
mise run install
```

`mise.toml` pins Node, pnpm and Rust; `flake.lock` pins the GTK/WebKitGTK system stack. `mise run dev` and `mise run check` enter `nix develop` automatically. Run direct native builds inside that shell; otherwise linker flags and runtime libraries differ. For blank windows or EGL/DRI errors, compare the system's NixOS revision with `flake.lock` before debugging UI code. The release is installed from the source checkout as described in the [README](../README.md#install).

### Running and checking

- Default to focused checks. TypeScript behaviour: `mise exec -- pnpm exec vitest run <test-files>`. Types: `mise exec -- pnpm exec tsc -p tsconfig.json`; also `-p src/core/tsconfig.json` for core boundaries. Style: `mise exec -- pnpm exec biome check <paths>`. Rust example: `nix develop --command cargo test --manifest-path src-tauri/Cargo.toml --locked library::tests`.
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

For backup trials, make a local bare repository at `"$trial/remotes/OWNER/NAME.git"`. In `"$trial/gitconfig"`, configure `[url "$trial/remotes/"]` with `insteadOf = git@github.com:` and `insteadOf = https://github.com/`. Use `"$trial/gitconfig-anonymous"` to map HTTPS to `"$trial/public/"`; a bare repository reachable there represents a public one. Trial Git is file-only. A second clone can simulate the other machine; a failing `remote.origin.receivepack` or `uploadpack` in trial Git config can simulate transport errors.

Close only the trial window normally so it can save, then stop the dev process you started. Use the address-targeted Hyprland helpers in `tools/inspector.ts`, which identify windows by `TIR_CONFIG_DIR`, not title. Pointer input and screenshots are desktop-wide; use an isolated display for them.

### Measuring the editor

For inspector tools, use the isolated launch with `WEBKIT_INSPECTOR_HTTP_SERVER=127.0.0.1:9339 mise run dev` in the subshell. Pass the absolute `"$trial"` path to each tool; the inspector listener must belong to that trial. The dev fixtures include `sample`, `every` (elements, emphasis, continuations, tabs and non-ASCII geometry), `spike` and `feature` (long drafts, with and without forced breaks). Use `mise run editor-placement "$trial"` for layout and hit-testing, and `mise run editor-timing "$trial"` for native editing, with `--page-boundary` to limit the timing probe. Consult their options and the [baseline](findings.md#typing-baseline); prefer paired short runs on the same machine. Timing the pagination core alone is not a measurement of the typing experience.
