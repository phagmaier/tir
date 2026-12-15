# Tir: architecture

Subsystem boundaries, write order and failure handling. See [product decisions](brief.md) for behaviour, [findings](findings.md) for evidence and [development](development.md) for checks.

## Repository layout

- `src/core/` owns the logical script, shared layout, file formats, checks, combination plans and the choice of project covers. Keep [its dependency boundary](../AGENTS.md#invariants) intact.
- [src/ui/main.ts](../src/ui/main.ts) assembles the editor, saver and window. `WritingWindow` gates draft actions, sync and closing. The page prepares draft, manifest and settings text and decides what to announce about spelling and formatting findings.
- [src-tauri/src/lib.rs](../src-tauri/src/lib.rs) owns launch, command registration and shutdown. Rust controls paths, locks, native dialogs, disk writes and Git. It checks the library setting independently and relays announcements through GTK.

## Conventions

- Build UI with `dom.ts` (`el`, `button`, `icon`); use `messages.ts` for error sentences, save failures and counts. Preserve `app.css` import order: `script.css` must override ProseMirror wrapping with `white-space: pre`. Reset inherited bar styles such as `nowrap` inside popovers.
- Use `?url&no-inline` for [cover artwork](../src/ui/cover-artwork.ts) and [dictionary files](../src/ui/dictionary.ts). Otherwise small assets such as `en_US.aff` can become `data:` URLs, blocked by the [release CSP](../src-tauri/tauri.conf.json).
- Cross the native boundary through `src/ui/ipc.ts`: `call` and its `Commands` table (camelCase arguments), `onEvent`, or `exportPdf` for raw bytes. `error.rs` serializes `{ kind, message }` into a page-side `CommandError`. Branch on `kind`, never text. `changed` signals a stale file or library, including a write refused or undone. Failure to undo is `other`, as are Rust's `Refused` and `Taken`.
- Keep Rust visibility private, `pub(super)` or `pub(crate)` except `lib.rs`'s `run`. Use `lib.rs`'s `lock` to recover poisoned mutexes. Keep `io::Error` for file operations, `git::Error` for Git and `instance::Refused` for startup refusals. `sync::Halt` distinguishes a refusal that pauses backup from a failed check. Backup and handover reasons are writer-facing strings.
- `WorkerCalls` runs draft serialization, PDF generation and spelling off the interface thread. If startup fails or the worker crashes, run requests locally, including outstanding ones. An error returned for one request rejects that request, not the worker.

## Library on disk

```text
Screenplays/
  dictionary.txt                 # One word per line
  Salt Line/
    project.json                 # Project and draft names, active draft, identities in v2
    drafts/
      First Draft.tir            # Script and title page
      First Draft.fountain       # Generated copy
```

**Names and identity.** Display names may repeat. `src/core/file-names.ts` generates portable names; `uniqueName` checks normalized, case-folded names, including both draft extensions. Rust independently validates path components and entry types.

`project-file.ts` writes `tir-project` v1 without IDs or v2 with IDs for the project and every draft. `src/ui/library.ts` gives new projects and drafts random IDs. Adding a draft or renaming a draft or project upgrades v1, deriving IDs for existing entries from their *old* paths. Keep `legacy:<folder>` and `legacy:<folder>/drafts/<file>` identical in `sync/moves.rs`: these strings persist in v2. Matching bytes alone never prove a move.

**Listing.** Before reading the manifest, `library/listing.rs` fingerprints names and metadata in the project and its `drafts/` folder, not file bytes. Delete checks that fingerprint before and after moving the project aside.

Query [Git dates](../src-tauri/src/git/dates.rs) *after* releasing the library mutex so saves need not wait. Extend a complete cache only across proven ancestry; otherwise walk from the new `HEAD`. A failed walk clears cached dates until `HEAD` changes. Keep queries short, without index refresh or lazy fetch. Use file times unless an unchanged draft has an earlier author date: [checkout time is not edit time](findings.md#library-on-disk).

## The draft file

`draft-file.ts` writes `tir-draft` v1. Store line breaks as `\n` and styles as end-exclusive UTF-16 ranges in typed text, not printed cells. `editor-model.ts` must preserve even a boundary inside a surrogate pair. Fountain and FDX export [the first unit's styles](../src/core/styled-text.ts) for both units. PDF rounds boundaries inside a cell up to its end.

For both drafts and manifests, preserve field order and one element or draft entry per line for Git diffs. Refuse unreadable data rather than rewriting it. The draft, Fountain and FDX readers, and so both clipboard types, drop control characters with [styled-text.ts](../src/core/styled-text.ts), which moves style ranges with the text; writers leave text as it is. Bump the version if old readers could misinterpret a change. Update Rust's [sync validator](../src-tauri/src/sync/format.rs) alongside both readers; keep the exported version constants for the [cross-language agreement check](../src/ui/sync.test.ts).

## Writing files

1. **Publish.** Create an exclusive temporary file beside the destination, write and sync it, publish, then sync the directory. In [files.rs](../src-tauri/src/files.rs), `publish` and `publish_if` leave directory sync to the caller; `replace`, `replace_if` and `create_new` include it. Export tries the next number on collision and requires no-replace rename or a hard link, never the [library move fallback](findings.md#library-on-disk). A directory sync error can leave a complete file; even a retry must not overwrite it.
2. **Checked replacement.** `files::publish_if` checks the target before publication. With `RENAME_EXCHANGE`, also check the displaced file. Restore it even when unreadable: Tir cannot prove it held the expected bytes. If restoration fails, retain it under the temporary name given in the error. Without exchange, an external change between check and rename can be lost.
3. **Local publication order.** Sync draft files before publishing their manifest; sync the manifest's folder before removing superseded files. Stage and sync a new project before moving it into the library. A project rename moves the folder before changing its manifest. Case-only renames on folding volumes use a reachable intermediate folder or a draft checkpoint with its own manifest.
4. **Partial renames.** Follow the location Rust returns even on a sync or cleanup warning. If draft rename reports a manifest write error but Tir's new manifest is in place, treat it as published. If the manifest cannot be checked, keep the new files rather than risk dangling references.
5. **Removal.** `library::set_aside_and_check` moves a draft, project or incoming removal aside, then verifies it there. Restore a changed entry or retain it under the reported hidden name. Local deletion and rename need not compare the generated Fountain copy's contents, just as a save can replace it. [Journal replay](#incoming-work) has its own order.

## File access

Rust keeps picker paths, chooses each export's folder and number, and accepts names, not arbitrary filesystem targets. It remembers each file an export wrote; `show_export` takes that record's index, never a path, and [reveal.rs](../src-tauri/src/reveal.rs) asks the file manager (`org.freedesktop.FileManager1.ShowItems`) to select it through GTK's GIO. Only when no file manager answers does it open the folder with the default handler: a slow one would otherwise show two windows. Keep release capabilities and CSP narrow: no general filesystem or dialog IPC, devtools, inspector or harness globals. Guard dynamic imports of `src/ui/development.ts` directly with `import.meta.env.DEV` or a value derived in place; hiding the check in a function can retain the module in release builds.

Claim the settings and available library folders before creating the window (`create: false` in `tauri.conf.json`). These locks exclude another Tir, not external programs. Library commands and backup share `library::Handle`: `one_at_a_time` serializes edits, recording and incoming writes; `checked_root` compares the claimed device and inode. This does not lock the path during a [Git transfer](findings.md#library-on-disk). Do not move a live library.

## Saving and opening

- **Page.** `saving.ts` mounts its plugin before `Saver` knows the script. Call `show` or `showOpened` before edits. Serialize saves, bound the delay under continuous typing and settle the latest document and title page before switching or closing. An unsuccessful copy-only repair need not trap the writer in an unchanged draft.
- **Disk.** `open_draft` records a fingerprint; `read_draft` for page counts must not reset it. Publish `.tir` before Fountain. If the second write fails, remember the new draft when confirmed on disk. `reconcile_copy` checks the draft even when the copy already matches. A `changed` failure gets conflict guidance, not a promise that retrying will fix it; scheduled attempts still check the fingerprint.
- **Notification.** `library::commands::Writes` notifies backup even after partial failure. Skip notification for a no-op copy check or a save/repair refused as `changed`, so retries cannot keep postponing backup.
- **Exclusion.** Projects serializes its work. `runDraftAction` and incoming sync decline to start during each other rather than queueing behind a potentially different draft. A finished action wakes sync. Whenever `runDraftAction` would decline, the draft and Export menus refuse to open; a catch-up or pending close also closes them and their dialogs, so nothing the writer confirms is dropped.
- **Close.** After `hold_close`, Rust forwards held requests as `tir://close`. Another request at least five seconds after the first bypasses the page; a native dialog may outlast that wait. Normal close waits for the current draft action before disabling edits, settles the saver, then waits for Projects and settings writes. Cancelling re-arms the hold. On exit Rust waits for library work, then backup, before releasing locks so the next instance cannot race the last push.

## Backup

- **Repository.** Before initializing a local library, supply `.gitignore` if absent. Preserve the writer's rules but validate outgoing paths independently. On folding volumes `git/commit.rs` must remove stale index spellings without removing the work tree file. Refuse foreign content, detached `HEAD`, Git operations in progress, unresolved conflicts even without an operation marker (staging would resolve them), and unsupported repository settings.
- **Git boundary.** `git/runner.rs` pins the library and its own `.git`, clears inherited overrides and limits execution time. Keep prompts, hooks, optional locks and lazy fetches off; keep C-locale errors. Validate object IDs as hexadecimal before using untrusted values as arguments.
- **Destination.** Serialize connections and switch the remote on the backup worker, never during a push. Verify the actual fetch/push destination, authenticated access and [anonymous privacy check](findings.md#github) before uploading. Use system/user credential settings, not repository credentials. Only sandboxed trials rewrite GitHub to local transport and interpret a failed anonymous `ls-remote` exit as invisibility.
- **Scheduling.** [The backup worker](../src-tauri/src/backup/worker.rs) records under the library mutex but releases it for network calls and incoming history inspection. Snapshot `report.rs`'s change count before staging so concurrent saves stay pending. Recheck tips under the mutex before publishing incoming status. On shutdown ignore queued work except close; its network budget starts at the request, not after the current check. Switching libraries skips the closing push.
- **Failures.** Preserve known remote and waiting information on read failure. Back off without clearing a pause. A failed repository check schedules recording; once repaired, check again unless paused. Unknown waiting work still warrants a check after recording, even on close within budget. `Tips::as_far_as_known` is provisional: differing readings trigger another look. After bringing work in, **Update waiting** can persist until `BranchMoved` gets a reliable reading.
- **Coverage.** Check manifest-named drafts after transfer. For deletion, [git/coverage.rs](../src-tauri/src/git/coverage.rs) compares a project with the last fetched tip, but looks for a draft's bytes throughout that drafts folder's fetched history. Check visible entries even when names include a backslash. A failed read means unknown, not no backup. For the open project, `backup-wiring.ts` settles saves first and reports unknown if save status changes during the check.

### Incoming work

1. **Recover first.** A journal, not branch position, marks unfinished work. Treat inability to check for one as pending. Block ordinary library access and recording so partial changes cannot become local edits. [launch.ts](../src/ui/launch.ts) calls `recover_inbound` for **fast-forward only**. An update or failure ends that launch sync attempt. Otherwise, after a bounded wait for the worker's first check, `describe_divergence` can return an [interrupted combination](#combining-divergence) to resume before opening the last draft.
2. **Protect the editor.** `src/ui/sync.ts` ignores stale status versions. Extend [launch/focus replacement rules](brief.md#saving-and-backup) for `FRESH_MS` (15 seconds) only for the same draft with no intervening edits. Blur cancels this; focus arrivals also require current focus. Settle, then hold saves across both reading and applying changes. Disable editing when the script may be replaced. Otherwise let typing continue and save it at the new location after `sync-wiring.ts` rebinds the draft. If rebinding fails, block writes to the old place.
3. **Validate.** Fetch leaves the work tree alone. Before a new fast-forward or divergence description, record local changes. `sync/validate.rs` rejects even a deletion of a foreign path and checks the target tree, including manifest coverage. `forward.rs` checks the page's requested protection against actual changes and moves before writing `.git/tir-forward.json`.
4. **Apply.** Accept a spelling alias only if discovered before writing, journaled and scheduled for removal under the old spelling. `library/apply.rs` removes old alias manifests, alias files and old project folders first. Then create files, replace files, write manifests, remove files and finally remove manifests.
5. **Replay.** Accept only before or after bytes at each path. Re-sync completed non-alias entries' folders unless removal took the folder too. Sync the parent of every directory on the write path, even existing ones: a previous run may have created them without syncing. Reconcile work tree, branch and index before recording again. Keep obstructed journals. Syncing `.git` after removing the completed forward journal is best effort because replay is safe.

### Combining divergence

- `sync/describe.rs` sends changed paths' blob IDs, affected manifest texts and dictionary texts when both sides changed it. `src/core/combine.ts` plans file by file; `combine-project.ts` merges manifest fields. Avoid copy-name collisions on either branch and on disk. Conflict-copy dates become names on disk; keep their formatting independent of backup display dates.
- `src/ui/combining.ts` makes at most three attempts on stale plans. Reuse an interrupted plan. Ignore legacy moves without `changed` in its notes: they were guessed from matching bytes, not verified identities.
- Rust checks the resulting tree and whether Git would ignore new paths, including nested rules and `.git/info/exclude`. Probe a planned `.gitignore` under `.git` without changing the work tree. Journal to `.git/tir-combine.json` before applying; create conflict copies before replacing originals.
- Require the staged diff against ours to match the planned paths and bytes exactly. Journal the two-parent commit before publishing it. If removing the journal fails, the next read recognizes its published commit.

### Opening a backup

1. `handover.ts` waits for draft and Projects work, disables editing, settles the saver and waits for settings writes. Restore editing on failure or cancellation, not success: the app restarts.
2. [backup/mod.rs](../src-tauri/src/backup/mod.rs) serializes opening with connection changes. `backup_open/` locks and stages a checkout beside the destination. Validate the default branch before checkout and recheck privacy after confirmation. Hold the settings-switch and library locks across installation.
3. Exchange directories atomically, verify both the installed identity and the displaced destination, then sync the parent. Only then save a separate destination as `library`, dropping the last project. Attempt to exchange back if acceptance fails. Once the setting is published, a settings directory sync failure is logged, not rolled back.
4. `backup_open/mod.rs` writes `checkout.v1` for the empty checkout and after completed Git phases matching [record.rs](../src-tauri/src/backup_open/record.rs)'s expected outputs. Recording is best effort. Preserve the device/inode pairs: a missing or mismatched record cannot authorize cleanup.
5. `sweep.rs` skips locked stages (Git helpers can outlive Tir). Match names, identities and metadata, claim the stage in private removal storage, and verify entries there before deleting. Never sweep a prior removal directory. After installation the stage holds the *original destination*, not the recorded checkout: clean it in place, independently of moving the record. See [retained downloads](brief.md#known-limits-and-verification-gaps).

## Settings

Development and release share `$XDG_CONFIG_HOME/dev.tir.desktop/settings.json` (normally `~/.config/dev.tir.desktop/settings.json`) and default to `~/Screenplays`. A nonempty `TIR_CONFIG_DIR` places `settings.json`, the default `Screenplays` and exports' `Downloads` there. A valid `library` setting overrides either default, **even in an [isolated trial](development.md#isolated-native-trial)**.

To switch manually, edit `library` while Tir is closed; use an absolute or `~/` path. Rust rejects path changes from the page. Only [opening a backup](#opening-a-backup) into a separate folder changes it in Tir. Read known fields from any `tir-settings` version, default the rest and raise the version only when a field changes meaning.

## Importing scripts

[The native picker](../src-tauri/src/dialogs/import.rs) reads at most 8 MiB of Fountain or FDX plus one byte to detect excess. Bound parsing separately on the interface thread. Use `readFountainImport` for files, not the unrestricted reader. Keep `OmissionBudget` separate from script size because each omission produces a report row. Refuse excess rather than truncating. `import-summary.ts` uses the offset within a split element to locate an anchored note.

## Fountain

- `clipboard.ts` synchronously writes plain Fountain and `application/x-tir-clipping`. `selection-reach.ts` computes which elements a selection covers. `clipping-edits.ts` joins an open start to preceding text and an open end to following text. A fragment within one element has both edges open. Parse clipboard text without title metadata; see [paste rules](brief.md#copy-and-paste).
- `fountain/read.ts` scans lines, notes, boneyard and Tir type markers together. Carry note-only omissions forward without a column. Keep a space before a mid-line omission only for a following word, allowing opening emphasis, quotes and brackets: `Rain [[n]].` becomes `Rain.`; `*Rain [[n]]*` stays italic. Read title metadata before removing sections and synopses and classifying paragraphs.
- `writeFountainKept` selects paragraph forms by reading them back; `writeSpeech` relies on leading `@` forcing a cue. `losses.ts` compares retained elements and checks title fields separately. Preflight explicit export only, not automatic copies. See [round-trip limits](findings.md#fountain).

## Final Draft files

`decode_fdx` handles BOM-marked UTF-16 and leaves a UTF-8 BOM to the XML parser. Bound depth and retained nodes, reject DOCTYPE and never resolve external entities. Infer unlabelled title fields by position and report unsupported layout. Preserve [nested dual dialogue](findings.md#fdx-import-structure), separate runs on style changes and explicit page breaks. Never guess which imported paragraphs are [generated pagination](findings.md#fdx-interoperability).

## PDF

`pdf.ts` draws the same `paginate.ts` result the editor projects. Match title metrics, grid and fonts; do not split glyphs at style boundaries. `title-layout.ts` places the title page's lines, for printing and for the export options' warnings, without loading the PDF libraries with the window. The title form's preview places the same fields in CSS: when either changes, check in WebKitGTK that the overlap warning still agrees with the preview. `pdf-preflight.ts` refuses unsupported text, script lines past the page foot and title lines off the paper, and gives the options their title page warnings. A warning is data too, naming its fields and carrying the range its first field selects; the text derives from it. A refusal is data: each listed note carries a range, never a search. A note on the script carries its first refused characters' range, from the page line's offsets. A title page note carries its field's range: each `TitleLine` records where in its field every printed character was typed, through capitals and tab stops. A page-foot note carries the whole element past the foot, or the first cue of overlong dual dialogue. The worker and its fallback answer with bytes or the `Refusal`, and `makePdf` rethrows it as `PdfRefusal` for the export menu's list. `Saver.stillShows` tells whether the checked snapshot is still on screen before going there, from a refusal or an options warning. The formatting count goes through the formatting check's `goTo`, which explains every finding at the element, hidden while writing or not. Finish PDF generation before writing the file. See [font findings](findings.md#courier-prime).

## The editor

### Layout and scrolling

- Keep the editor mounted and laid out under Projects and the title page. `projection.ts` applies engine breaks; `sheets.ts` draws generated cues and numbers outside the editable root. `LayoutCache` keys by text and resolved format: only paired speeches get column-specific formats. Split hit areas at the gutter midpoint and extend the shorter column to the longer one's bottom so blank-row clicks stay on the correct side.
- Apply document changes to the projection before updating plugin views. Read decoration attributes through their spec. Keep `Restyling.due` on the instance: `revealCaret` can run inside `updateState` and must finish positioning paragraphs before measuring the native endpoint. One model offset can have two visual positions at a break.
- `Viewport` preserves a visible caret's line through zoom. Use `clientHeight` and `clientWidth` to exclude scrollbar gutters. `scriptFloor` reads the status bar top or focus-mode window bottom directly: autocomplete and spelling plugins need the same edge as caret reveal, zoom, drag and Find but have no `Viewport` instance. `scriptCeiling` (the top bar's foot) and `scriptLeftEdge` (the docked sidebar's edge) do the same for the popups and Find. See [WebKit layout constraints](findings.md#editor).
- `drag-selection.ts` takes over the selection end during scrolling. Tag its transactions with `fromPointer` so they don't cancel the gesture. Freeze on Esc, pointer cancellation, lost focus, zoom, non-pointer selection, document change or loss of editability; stop on release, buttonless movement or native drag.

### Selection and commands

- `caretInText` appends a transaction moving a gap caret into text before input. Do not remove depth-zero guards from page-break commands: whole-script `AllSelection` still needs them. Only code constructs a range ending at a gap; replacing a text end through the following gap can start a new element rather than continue the old one.
- Keep `commands.ts`'s typed-text test separate from paste's delimiter-free `textRange`.
- `dual-dialogue.ts` checks nearby speeches, including cues beyond forced breaks, on every keystroke. Don't substitute a whole-script scan. Distinguish a clearable dual mark from a pair pagination actually sets side by side; only the latter blocks a page break.
- Commands must answer applicability without dispatch, including Cut and Paste. `undo.ts`'s `ownStep` isolates a change on both sides; `newStep` starts a step that later typing may join, as after Enter.

### Keys and redraws

1. `escape.ts` captures Esc with any modifiers outside composition, newest overlay first. Stop at the first taker. `Dialog` consumes it even when held open, preventing native cancellation. Find and the title page take it only from their own contexts.
2. `Desk` captures window shortcuts on the document; `listenForFileKeys` captures Ctrl+S and Ctrl+O there before fields can swallow them. Yield Esc to suggestion menus and text fields. Don't rely on bubbling: the editor can prevent default even when Esc closed nothing.
3. In the F6 bars, `Desk` prevents the default action of arrows, Page, Home and End except on inputs, textareas and selects. [WebKitGTK can send keys to the script's selection](findings.md#selection-and-input). Keep propagation: menus still handle these keys, and scrollable lists and panels use `scroll-by-key.ts`.
4. Keys that edit the script (`command-records.ts` `editsTheScriptFromAButton`) on a bar's button go to the script: `Desk` focuses it, dispatches a copy of the `keydown` on the editor so its bindings run, and cancels the original only if they took it, leaving typed text, paste and cut to the native action in the now-focused script. In an open popup (`popover.ts` `inAnOpenPopup`: a `.pop` or its expanded button, so Find too) `Desk` cancels them instead. Add a WebKitGTK editing binding to that record, not to each popup. Nothing is relayed while the script is read-only or inert. Find's and Go to page's keys are editor plugin keys, so on a bar's button outside a popup `Desk` calls what their buttons call instead of relaying them; Find's bar keeps its own Ctrl+F.
5. `Desk` cancels `beforeinput` `insertText` holding a control character in any input or textarea, from the document, so a new field needs nothing of its own; the script's rule is `clipboard.ts` `handleTextInput`. It cancels an `insertFromPaste` holding one too and puts the rest in at the selection itself, then dispatches the one `input` event the field's listeners wait for. `find.ts` still drops them from a replacement, for text that reaches its field another way, such as a drop.
6. In `editor.ts` autocomplete and spelling precede screenplay and history keymaps. Share `command-records.ts` and `key-records.ts` across bindings, controls and help. `pressed` matches exact modifiers and either letter case; `shifted` alternatives allow either Shift state. Keep popup hints and menu bindings local: hints abbreviate arrows and Enter and Tab can run different commands.

- **Header fit.** Equal side columns keep the tools centred. [top-bar.ts](../src/ui/top-bar.ts) measures both names at fixed widths, hides labels before folding format buttons and refits on resize before menus reposition. If a scrollbar changes the bar's width without a window resize, send `refit` to the expanded trigger so `Popover` applies the same policy.
- **Height changes.** `Desk` uses `innerWidth` for [two rows](redesign/design-system.md#two-rows), not a media query. Keep formats folded in two rows. Take the height from `--bar-h` or the element. `Desk` keeps the script in place; `Viewport` uncovers a caret the taller bar reaches. Return from the title page and Projects through `rememberPlace`: preserve the script's screen position, not its scroll offset, because the header can change height behind them.
- **Redraws.** Cache history availability, the element at the caret and formatting (including stored marks) independently. Defer sidebar and save-status redraws with `afterNextPaint`, except `savedAtOnce` for a newly shown script. Reserve space for status labels and icons. Find, spelling and `ListPopup` must not shift lines.

### Text checks

- `core/find.ts` maps normalized display matches to contiguous typed ranges. Skip matches whose boundaries inside a changed grapheme cannot be mapped; replacement must not consume neighbouring text.
- `spell-check.ts` caches results by node and waits for in-flight checks before navigating. Discard stale suggestions after focus, selection, document or dictionary changes. Sort decorations explicitly before comparison and navigation; don't depend on retrieval order.
- Keep `formatting-check.ts`'s `oneLetterEditApart` separate from spelling distance: near-duplicate cue names reject edits to punctuation or spacing.
