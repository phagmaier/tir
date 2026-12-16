# Tir: architecture

See the [brief](brief.md) for behaviour, [findings](findings.md) for evidence and [development](development.md) for checks.

## Repository layout

- `src/core/` owns script data, layout, formats, checks, cover choice and combination plans. Preserve [core isolation](../AGENTS.md#invariants).
- [main.ts](../src/ui/main.ts) wires the editor and saver. [WritingWindow](../src/ui/writing-window.ts) coordinates draft actions, sync and close.
- [lib.rs](../src-tauri/src/lib.rs) owns launch, commands and shutdown. The page prepares file contents and announcements; Rust controls file access, dialogs, Git and GTK announcements (active window only).

## Conventions

- Use `dom.ts` for controls, `messages.ts` for errors and counts. Load `script.css` after ProseMirror so `white-space: pre` wins. Reset inherited `nowrap` in popovers.
- Use `?url&no-inline` for [covers](../src/ui/cover-artwork.ts) and [dictionaries](../src/ui/dictionary.ts) to avoid `data:` URLs blocked by the [release CSP](../src-tauri/tauri.conf.json).
- Use [ipc.ts](../src/ui/ipc.ts): `call` with camelCase arguments, `onEvent`, or `exportPdf` with raw bytes and percent-encoded `tir-name`. Branch on [native errors](../src-tauri/src/error.rs) by `CommandError.kind`, never text. `changed` signals stale data, including writes refused or undone. Failed restoration, `Refused` and `Taken` are `other`.
- Keep Rust visibility at most `pub(crate)` except `run`. Use `lib.rs`'s `lock` for poisoned mutexes. Preserve `io::Error`, `git::Error` and `instance::Refused` internally. `sync::Halt` separates a refusal that pauses backup from a failed check. Backup and handover reasons are writer-facing.
- `WorkerCalls` handles draft serialization, PDF and spelling. On startup failure or crash, run even pending requests locally. A request error rejects only that request.

## Library on disk

The library holds `dictionary.txt` (one word per line) and project folders. Each project has a manifest (`Salt Line/project.json`) and drafts (`Salt Line/drafts/First Draft.tir` and its generated `First Draft.fountain`).

**Names aren't identities.** Display names may repeat. `file-names.ts` checks normalized, case-folded collisions for both extensions; Rust checks components and entry types. [library.ts](../src/ui/library.ts) assigns random IDs to new projects and drafts. Adding a draft or renaming upgrades `tir-project` v1 to v2; activation and deletion don't. Derive IDs for existing entries from **old** paths: `legacy:<folder>` and `legacy:<folder>/drafts/<file>`. Keep these persistent strings identical in [project-file.ts](../src/core/project-file.ts) and [moves.rs](../src-tauri/src/sync/moves.rs). Match moves by unambiguous project and draft identity, never by bytes alone.

**Listing.** Launch falls back to the first readable manifest in folder order, not Projects' last-edit order. Query [Git dates](../src-tauri/src/git/dates.rs) outside the library mutex so saves don't wait. Prefer an earlier author date only for unchanged drafts: [checkout isn't editing](findings.md#library-on-disk). Avoid index refresh and lazy fetch. Extend a complete cache only across proven ancestry; otherwise walk from the new `HEAD`. A failed walk clears dates until `HEAD` changes.

## The draft file

[draft-file.ts](../src/core/draft-file.ts) writes `tir-draft` v1. Use `\n` for line breaks and end-exclusive UTF-16 ranges in typed text, not printed cells. `editor-model.ts` preserves even boundaries inside surrogate pairs. Fountain and FDX use [the first unit's styles](../src/core/styled-text.ts) for both units; PDF rounds a boundary inside a cell up to its end.

Apply [control-character removal](brief.md#storage) on read, not by rewriting the source. Validate draft spans against the original text before shifting them with `styledWithoutControlCharacters`. Private clippings reuse the element reader; plain clipboard text uses the Fountain fragment reader.

For both drafts and manifests, keep field order and one element or draft entry per line for Git diffs. Refuse unreadable data rather than rewriting it. Bump the version if old readers could misinterpret a change. Update Rust's [sync validator](../src-tauri/src/sync/format.rs) with the readers; [sync.test.ts](../src/ui/sync.test.ts) compares their newest version constants, not their validation rules.

## Writing files

1. **Publish.** Write and sync an exclusive temporary file beside the target, publish, then sync the directory. In [files.rs](../src-tauri/src/files.rs), `publish*` leaves directory sync to the caller; `replace*` and `create_new` include it. A sync error can leave a complete export. Even on retry, require no-replace rename or a hard link, never the [library move fallback](findings.md#library-on-disk). Advance the number on collision.
2. **Checked replacement.** `publish_if` checks the target first. With `RENAME_EXCHANGE`, also check the displaced file. Restore it if different or unreadable; on failure retain it under the reported temporary name. Without exchange, a change between check and rename can be lost.
3. **Local order.** Sync drafts and `drafts/` → publish the manifest against its exact old bytes → sync the project folder → remove superseded files. If a new draft's manifest isn't published, [remove](../src-tauri/src/library/draft.rs) its draft and copy unless the manifest on disk is the new one or can't be read. Stage and sync a new project before moving it into the library. Sync the library after a move, **before** updating a renamed project's manifest.
4. **Rename.** For spelling aliases, use a reachable intermediate folder or draft checkpoint with its own manifest. Follow Rust's returned location even on warnings. After a [draft rename](../src-tauri/src/library/draft.rs) error, honour a published manifest. If unreadable, retain new files to avoid dangling references.
5. **Removal.** Move aside, verify there, restore changed entries or report where retained. For projects, reject foreign entries and compare the listing fingerprint before and after moving (names and metadata in the project and `drafts/`, not bytes). Restore the manifest too if a changed draft is put back during deletion. Only [journal replay](#incoming-work) needs to compare generated copies' bytes on removal.

## File access

Rust keeps picker paths and chooses export folders and numbers. The page supplies names, never targets. `show_export` takes a [session record](../src-tauri/src/export.rs) index and checks path existence, not file identity. [reveal.rs](../src-tauri/src/reveal.rs) requests `FileManager1.ShowItems`. Report timeouts rather than risk a second window; on other service errors open the **folder**, never the file.

Keep [capabilities](../src-tauri/capabilities/default.json) narrow: no general filesystem or dialog IPC, devtools, inspector or harness globals. Guard `development.ts` imports with `import.meta.env.DEV` directly or derived in place; a function wrapper can retain the module in release builds.

Claim settings and available library folders before window creation. Locks exclude other Tir instances, not external programs. In `library::Handle`, `one_at_a_time` serializes edits, recording and incoming writes; `checked_root` compares the claimed device and inode. Don't move a live library: [Git transfers](findings.md#library-on-disk) still use paths.

## Saving and opening

- **Page.** After mounting [Saver](../src/ui/saving.ts)'s plugin, call `show` or `showOpened` before edits. Serialize saves, bound delay under continuous typing and settle document and title page before switching or closing. Failure of `showOpened`'s copy check alone needn't trap the writer. Exports don't require a successful save.
- **Disk.** `open_draft` records a fingerprint; `read_draft` for page counts mustn't reset it. Publish `.tir` before Fountain. On failure, remember the new draft if confirmed on disk. `reconcile_copy` checks the draft even if the copy matches. Give conflict guidance for `changed`; scheduled attempts still check the fingerprint.
- **Notification.** [Writes](../src-tauri/src/library/commands.rs) notifies backup even after partial failure. Skip no-op copy checks and saves/repairs refused as `changed` so retries can't keep postponing backup.
- **Exclusion.** `Projects.exclusive` queues project operations and catch-up. Draft actions and catch-up decline during each other rather than queue against a different draft. Gate both draft and Export menus on `draftPlace`. Catch-up and close withdraw menus, dialogs, the version preview's naming step and pending delete confirmations. Finishing an action wakes sync.
- **Close.** Listen for `tir://close` before `hold_close`. Wait for the draft action, disable edits, settle saves, then await Projects and settings writes. Cancellation re-arms the hold. Another request five seconds or more after the first bypasses the page, even during a long dialog. Rust waits for library work, then backup, before releasing locks so the next instance can't race the last push.

## Backup

- **Local repository.** Supply `.gitignore` before initialization if absent. Preserve writer rules but validate staged paths independently. On folding volumes remove stale index spellings without removing work tree files. Refuse foreign content, detached `HEAD`, operations in progress, unsupported settings and unmerged entries even without an operation marker: staging would resolve them.
- **Git boundary.** [runner.rs](../src-tauri/src/git/runner.rs) pins the library and its `.git`, clears inherited overrides and bounds execution; `Git::until` puts every call under one shared deadline. Keep prompts, hooks, optional locks, grafts and lazy fetches off, and errors in the C locale. Validate untrusted object IDs for length and hex digits before passing them as arguments.
- **Destination.** Serialize connection changes. Switch the remote on the backup worker, never mid-push. Verify actual fetch and push URLs, authenticated access and [anonymous privacy](findings.md#github) before uploading. Take credentials from system/user settings, not repository config. Only sandboxed trials rewrite GitHub to local transport and treat a failed anonymous `ls-remote` exit as invisibility.
- **Scheduling.** [The worker](../src-tauri/src/backup/worker.rs) snapshots the change count before staging so concurrent saves stay pending. Record under the library mutex, release it for network calls and incoming history inspection, then recheck tips under it before publishing incoming status. On shutdown ignore queued work except close. The closing network budget starts at the request, not after the current check. Switching libraries skips the closing push.
- **Failures.** Preserve known remote and waiting information on read failure. Back off without clearing a pause. A failed repository check schedules recording; after repair, check again unless paused. Unknown waiting work still warrants a check after recording, even on close within budget. `Tips::as_far_as_known` is provisional: differing readings require another look. **Update waiting** can persist until `BranchMoved` gets a reliable reading.
- **Coverage.** Check manifest-named drafts after transfer. For deletion, [coverage.rs](../src-tauri/src/git/coverage.rs) compares a project with the last fetched tip but searches that drafts folder's fetched history for a draft's bytes. Check visible entries even with a backslash in the name. A failed read means unknown, not no backup. For the open project, settle saves first and report unknown if save status changes during the check.
- **Versions.** [versions.rs](../src-tauri/src/git/versions.rs) follows the [lookup rule](findings.md#lookup-rule) on a blocking thread. It holds the library mutex only to read the open draft's manifest and the library's folders. Incomplete history returns as limits; a Git failure, the passed deadline or a refused configuration returns an error saying history could not be read. The page names a draft by folder and file and a version by listing and index. The [session record](../src-tauri/src/library/versions.rs) keeps each version's commit, path and blob; a newer listing makes older indices `changed`.

### Incoming work

1. **Recover.** A journal, not branch position, marks unfinished work. Block ordinary library access and recording even if lookup fails: never record partial changes as edits. [Launch](../src/ui/launch.ts) calls `recover_inbound` for fast-forward only. An update or failure ends that attempt. Otherwise, after a bounded wait for backup, `describe_divergence` can return an [interrupted combination](#combining-divergence) before opening the last draft.
2. **Protect the editor.** [sync.ts](../src/ui/sync.ts) ignores stale status versions. Extend [launch/focus replacement](brief.md#saving-and-backup) for 15 seconds only for the same draft without edits. Blur cancels this; focus arrivals require current focus. Settle, then hold saves across inspection, application and [rebinding](../src/ui/sync-wiring.ts). Disable edits only when replacement is possible. If rebinding fails, block writes to the old location and keep unsaved work available for export.
3. **Validate.** Fetch leaves the work tree alone. Record local changes before a new fast-forward or divergence description. [validate.rs](../src-tauri/src/sync/validate.rs) rejects even deletion of foreign paths and checks the target tree and manifest references. Check requested draft protection against actual changes and moves before writing `.git/tir-forward.json`.
4. **Apply.** Journal aliases before writing; require removal under the old spelling. [Order](../src-tauri/src/library/apply.rs): remove old alias manifests, files and project folders → create files → replace files → write manifests → remove files → remove manifests → clean empty folders.
5. **Replay.** Accept only before or after bytes. Preserve plan order: `.tir-inbound-<n>.tmp` identifies a removal by its original index. Re-sync completed non-alias entries' folders unless removed too. Sync parents even for existing directories: a previous run may have created them without syncing. Finish fast-forward in order: work tree, branch, index, journal removal. Keep obstructed journals. The final `.git` sync is best effort because replay is safe.

### Combining divergence

- `sync/describe.rs` supplies changed paths' blob IDs, affected manifests and dictionary texts when both sides changed it. [combine.ts](../src/core/combine.ts) plans file by file; `combine-project.ts` merges manifest fields. Avoid copy-name collisions on both branches and disk. Conflict-copy dates become filenames; keep them independent of display formatting.
- [combining.ts](../src/ui/combining.ts) bounds stale-plan attempts and reuses interrupted plans. Ignore legacy moves without `changed` in the notes: they were inferred from bytes, not identities.
- Rust checks the resulting tree and whether Git would ignore new paths, including nested rules and `.git/info/exclude`. Probe a planned `.gitignore` under `.git` without changing the work tree. Write `.git/tir-combine.json` before applying; create conflict copies before replacing originals.
- Require the staged diff against ours to match the planned paths and bytes exactly. Journal the two-parent commit before publishing it. If journal removal fails, the next read recognizes its commit at `HEAD`.

### Opening a backup

1. [handover.ts](../src/ui/handover.ts) waits for draft and Projects work, disables editing, settles saves and waits for settings writes. Restore editing on failure or cancellation, not success: Tir restarts.
2. [backup/mod.rs](../src-tauri/src/backup/mod.rs) serializes opening with connection changes. Lock and stage a private checkout beside the destination. Validate the default branch before checkout, check the checkout for unexpected changes and recheck privacy after confirmation.
3. Hold the settings-switch and library locks across [installation](../src-tauri/src/backup_open/mod.rs). Exchange directories atomically, verify the installed identity and displaced destination, then sync the parent. Only then save a separate destination as `library` and drop the last project and kept places. Attempt to exchange back on failure. Once the setting is published, a settings directory sync failure is logged, not rolled back.
4. Record `checkout.v1` for the empty checkout and completed Git phases matching [expected outputs](../src-tauri/src/backup_open/record.rs). Recording is best effort; cleanup requires matching identities and metadata. [Sweep](../src-tauri/src/backup_open/sweep.rs) skips locked stages because Git helpers can outlive Tir. Claim in private removal storage and recheck entries there before deleting. Never sweep a previous removal directory. After installation the stage holds the **original destination**, not the recorded checkout: clean it in place independently of moving the record. See [retained downloads](brief.md#known-limits-and-verification-gaps).

## Settings

Development and release share `$XDG_CONFIG_HOME/dev.tir.desktop/settings.json` (normally `~/.config/dev.tir.desktop/settings.json`) and default to `~/Screenplays`. A nonempty `TIR_CONFIG_DIR` places `settings.json`, the default `Screenplays` and exports' `Downloads` there. A valid `library` overrides either default, **even in an [isolated trial](development.md#isolated-native-trial)**.

To switch manually, edit `library` with Tir closed; use an absolute or `~/` path. Rust rejects changes from the page. Only [opening a backup](#opening-a-backup) into a separate folder changes it in Tir.

Read known fields from any `tir-settings` version, default the rest and raise the version only when a field changes meaning. `typewriter` is written only when on. `places` holds the latest 50 [insertion points](brief.md#projects), keyed by the `library` setting, project and draft identity and the folder and file where each was left, with digests of the caret's element and its neighbours, and likewise of the view's first fully visible line, with its depth below the bars in unzoomed pixels and the horizontal pan as a share of the overflow; never text ([places.ts](../src/core/places.ts)). Entries left by a renamed, moved or deleted draft stay until newer places push them out. `WritingWindow` notes the place before another draft replaces it and when Projects opens, the window blurs, Tir closes or a backup opens; `open_library` drops `places` with `project`. A place left at another location applies only when the [last listing](../src/ui/library.ts) shows no other folder holding that identity. [Settings writes](../src/ui/settings-file.ts) coalesce to the latest pending snapshot. Waiting drains the queue but doesn't guarantee success.

## Importing scripts

[The picker](../src-tauri/src/dialogs/import.rs) reads up to 8 MiB plus one byte to detect excess. Bound UI-thread parsing separately. Use `readFountainImport` for files, not the unrestricted reader. Keep `OmissionBudget` separate from script size because each omission produces a report row. Refuse excess rather than truncating. `import-summary.ts` needs offsets to locate notes within split elements.

## Fountain

- `clipboard.ts` writes plain Fountain and `application/x-tir-clipping` synchronously. `selection-reach.ts` computes covered elements. `clipping-edits.ts` joins open edges to neighbouring text; a selection within one element has both edges open. Parse plain clipboard text without title metadata. Middle-click uses the `beforeinput` target range, not the old selection. See [paste rules](brief.md#copy-and-paste).
- `fountain/read.ts` scans lines, notes, boneyard and Tir type markers together. Carry note-only omissions forward without a column. Keep the space before a mid-line omission only for a following word, allowing opening emphasis, quotes and brackets: `Rain [[n]].` becomes `Rain.`; `*Rain [[n]]*` stays italic. Read title metadata before removing sections and synopses and classifying paragraphs.
- `writeFountainKept` selects paragraph forms by reading them back; `writeSpeech` relies on leading `@` forcing a cue. `losses.ts` compares retained elements and checks title fields separately. Warn only on explicit export, not automatic copies. See [round-trip limits](findings.md#fountain).

## Final Draft files

`decode_fdx` decodes BOM-marked UTF-16 and leaves a UTF-8 BOM to the XML parser. Bound depth and retained nodes, reject DOCTYPE and never resolve external entities. Infer unlabelled title fields by position and report unsupported layout. Preserve [nested dual dialogue](findings.md#fdx-import-structure), separate runs on style changes and explicit breaks. Never guess which imported paragraphs are [generated pagination](findings.md#fdx-interoperability).

## PDF

- Use one on-screen snapshot for [options and export](brief.md#pdf-export). `exportedTitlePage` supplies the chosen fields for warnings, printing and metadata. Keep unchanged warning nodes in the live region so only additions are announced.
- `pdf.ts` draws the same `paginate.ts` result the editor projects. Match the grid and [fonts](findings.md#courier-prime). `title-layout.ts` serves print and warning checks without loading PDF libraries at launch. The preview uses CSS: check overlap agreement in WebKitGTK when either changes.
- Carry locations, never search for message text. Use page-line offsets for refused characters and `TitleLine.typedAt` through capitals and tab expansion. Page-foot errors target the whole element or the first cue of overlong dual dialogue. A title warning targets its first named field; the formatting count goes through `goTo` with all findings, even those hidden while writing.
- The worker and fallback return bytes or a structured `Refusal`; `makePdf` rethrows the latter as `PdfRefusal`. Finish generation before writing. Navigate after dialog close, only if `Saver.stillShows` matches the original document and title page by identity.

## The editor

### Layout and scrolling

- Keep the editor mounted and laid out under Projects, the title page and a version preview. `projection.ts` applies engine breaks; `sheets.ts` draws generated cues and numbers outside the editable root. [`break-marks.ts`](../src/ui/break-marks.ts) marks the pages forced breaks start from the editor's plugins, not `paper()`, so a version preview shows none; it keys marks by page and adds or removes only those of pages that start or stop being forced. `LayoutCache` keys by text and resolved format. Only paired speeches get column formats. Split hit areas at the gutter midpoint and extend the shorter column to the longer one's bottom for blank-row clicks.
- [`paper.ts`](../src/ui/paper.ts) builds the paper, sheets and element views for the editor and for a version preview's [read-only script](../src/ui/version-preview.ts), so both lay out and draw a script alike. The read-only view is a separate non-editable ProseMirror view with its own state and only the copying half of the clipboard; it never shares a state, history or plugin with the editor. Reading a version goes through `read_version` with the listing it was chosen from and `readDraft`, and never saves, opens or activates a draft.
- Apply all document changes to the projection before updating plugin views. Read decoration attributes through their spec. Keep `Restyling.due` on the instance: `revealCaret` can run inside `updateState` and must finish positioning paragraphs before measuring the native endpoint. One model offset can have two visual positions at a break.
- [Viewport](../src/ui/viewport.ts) anchors zoom on the visible caret or the usable area's midpoint. Use `clientHeight` and `clientWidth` to exclude gutters. Share `scriptFloor`, `scriptCeiling` and `scriptLeftEdge` with plugins that lack a `Viewport`, so popups and Find respect the bars and sidebar. See [WebKit constraints](findings.md#editor).
- Scene and page jumps go through the editor's `jump`, which keeps a [stop](../src/ui/jump.ts) for Go back before each jump that moves the caret or view. Stops are document positions mapped through every change and dropped when a deletion covers the caret; opening a script clears them. They keep the view's depth below the bars unrounded so Go back returns to the pixel, while `place()` rounds it for settings. Both return through `restore`.
- Typewriter scrolling centres the caret's line after `updateState` and the restyle, in place of the edge reveal, only for a focused, editable script and a transaction that changes the document and asks for a reveal, or one tagged `asFormatEdit` (formats can change layout without one). Replace, selection, Find and jumps ask for no reveal, or none with a change, so they keep today's view. `Viewport.centreCaret` scrolls whole pixels, never above the top, and only when the line is off the middle; popups are placed again after it. The room is the frame's bottom margin in desk colour, half the usable height.
- `drag-selection.ts` takes over the selection end during scrolling. Tag transactions `fromPointer` so they don't cancel the gesture. Freeze on Esc, pointer cancellation, blur, zoom, non-pointer selection, document change or lost editability; stop on release, buttonless movement or native drag.

### Selection and commands

- `caretInText` appends a transaction moving a gap caret into text before input. Keep depth-zero guards in page-break commands for `AllSelection`. Programmatic ranges can end at a gap; replacing a text end through the next gap may start a new element instead of continuing the old one.
- Keep the typed-text test in `commands.ts` separate from paste's delimiter-free `textRange`: [a lone parenthesis differs](brief.md#elements-and-keys).
- `dual-dialogue.ts` checks nearby speeches, including cues beyond forced breaks. Avoid whole-script scans on keystrokes. Only a pair actually set side by side blocks a break; an unpaired dual mark is still clearable.
- Commands must answer applicability without dispatch, including Cut and Paste. `undo.ts`'s `ownStep` isolates both sides; `newStep` starts a step later typing may join, as after Enter.

### Keys and redraws

- **Capture.** `escape.ts` offers Esc outside composition, any modifiers, newest overlay first. Stop at the first taker. Held dialogs still consume it; Find and title page take it only in context. Capture document shortcuts before fields swallow them. Yield Esc to suggestions and fields; the editor may prevent default even when nothing closed.
- **Containment.** [WebKitGTK can send keys to the script selection](findings.md#selection-and-input). In F6 bars prevent native caret and scroll actions outside fields, but allow propagation to menus and `scroll-by-key.ts`. `Dialog` handles leftover keys at the window for the front modal, even if Tab reaches the body.
- **Buttons.** [Desk](../src/ui/desk.ts) focuses the editable, non-inert script, relays `keydown` and cancels the original only if handled, leaving native typing, paste and cut intact. Dead keys and Compose instead start lost-sequence handling. In `.pop` or its expanded trigger, cancel editing keys without relaying; Find handles Undo/Redo and Ctrl+F. Outside popups call Find, Go to page, Go to scene, the previous or next scene and Go back directly. Stop the previous and next scene keys there, or the scene list scrolls as well; stop Go back likewise.
- **Bindings.** Share `command-records.ts` and `key-records.ts` with controls and help. Extend `editsTheScriptFromAButton`, not each popup. `pressed` matches exact modifiers and either letter case; `shifted` permits either Shift state. Suggestions precede screenplay and history keymaps. Keep menu bindings and abbreviated hints local.
- **Input.** `Desk` filters field `beforeinput`: cancel forbidden `insertText`; for paste containing controls, insert cleaned text with native line endings and dispatch one `input` if inserted. The script uses `clipboard.ts`'s `handleTextInput`. Find filters replacements too for text arriving by other routes.
- **Header.** [top-bar.ts](../src/ui/top-bar.ts) measures names at fixed widths and hides labels before folding formats. Refit before menus reposition; send `refit` to the expanded trigger for scrollbar-only width changes. Use `innerWidth` for [two rows](redesign/design-system.md#two-rows), keep formats folded there and read height from `--bar-h` or the element. `rememberPlace` restores screen position, not scroll offset: header height can change behind Projects, the title page or a version preview. Until it returns, the editor reports the view it remembered as its place, since the window can scroll behind them; opening another script makes it return nowhere.
- **Redraws.** Cache history availability, caret element and formatting (including stored marks) independently. Defer sidebar and save-status redraws with `afterNextPaint`, except `savedAtOnce` for new scripts. Reserve status space. Find, spelling and `ListPopup` mustn't shift lines.

### Text checks

- `core/find.ts` maps normalized display matches to contiguous typed ranges. Skip unmappable boundaries inside a changed grapheme; replacement mustn't consume neighbouring text.
- `spell-check.ts` caches by node and waits for in-flight checks before navigating. Discard stale suggestions after focus, selection, document or dictionary changes. Sort decorations explicitly before comparison and navigation.
- Keep `formatting-check.ts`'s `oneLetterEditApart` separate from spelling distance: near-duplicate cue names reject edits to punctuation or spacing.
