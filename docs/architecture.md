# Tir: architecture

What each subsystem owns and the ordering and refusals it guarantees. [Repository invariants](../AGENTS.md#invariants) and [product decisions](brief.md) define what must stay true; [development](development.md) covers tests and native trials.

The webview owns editor state and spelling decisions; Rust owns trusted paths, settings, Git, dialogs and window close. GTK relays native accessibility announcements.

## Repository layout

| Path | Start here for |
| --- | --- |
| `src/core/` | `model.ts`, `format.ts`, `layout.ts`, `paginate.ts`, `script-map.ts`; versioned readers, interchange codecs, PDF and checks |
| `src/ui/` | `main.ts` composes `launch.ts`, `writing-window.ts` (what shows and what may run), `backup-wiring.ts` and `sync-wiring.ts`. See [the editor](#the-editor), [saving and opening](#saving-and-opening) and [file access](#file-access). |
| `src-tauri/src/` | `lib.rs` launch and commands; `error.rs`, `paths.rs`, `library/`, `files.rs`, `settings.rs`, `instance.rs`, `dialogs/`, `accessibility.rs`; `backup/`, `sync/`, `backup_open/`, `git/`, `github.rs` and `closing.rs` |
| `tools/` | The [trial kit](development.md#before-and-after-a-refactor), native editor checks and timing, parity and pagination diagnostics, and the mutation check; task entry points in `mise.toml` |
| `flake.nix`, `mise.toml` | Release, development shell and pinned tools |

Tests live beside TypeScript code and in the Rust modules.

## Conventions

- Preserve `src/ui/app.css`'s `@import` order when moving rules. `script.css` must override `prosemirror.css`'s `white-space: pre-wrap` with `pre`. A popover inside a bar resets what it would inherit, such as the status bar's `nowrap`.
- Interface code builds elements with `src/ui/dom.ts` `el` and `button`, which are not the core test builder, and draws icons from its one `icon` registry. Failure copy uses `src/ui/messages.ts` `errorMessage`, `sentence` and `couldNotSave`, and counts in copy use its `counted`.
- The page reaches Rust only through `src/ui/ipc.ts`: `call` over its `Commands` table (Rust parameter names in camelCase), `onEvent` and, for raw PDF bytes, `exportPdf`.
- Keep Rust items private, `pub(super)` or `pub(crate)` except `lib.rs` `run`. `Cargo.toml` warns on `unreachable_pub`; Clippy checks deny warnings.
- Command and library errors (`src-tauri/src/error.rs` `Error`) reach `ipc.ts` as `{ kind, message }` and become `CommandError`. Branch on `kind`, never message text. `changed` means Tir refused or undid a write because a file or the library folder changed since it was read. All other failures, including a change Tir could not undo, are `other`; only Rust distinguishes `Refused` and `Taken`. `sync::Halt` separates a refusal, which pauses backup, from a failure.
- Below the commands, `files.rs` and the settings file's reads and writes fail with `io::Error`, `git/` with `git::Error`, and the instance claim with `instance::Refused`, which `dialogs/message.rs` shows before exiting. `backup/` and `backup_open/` keep `String` reasons, because those are status text the page shows. `launch` and `open_window` return `Box<dyn Error>`, which Tauri's setup hook takes.
- Library commands and backup share one `library::Handle`: `checked_root` gives the root only while it is still the folder Tir claimed, and `one_at_a_time` takes the lock that runs their library work one at a time. Rust tells files and folders apart by `files::Identity`, their device and inode, except in `backup_open/record.rs`, whose `(device, inode)` pairs are part of the pinned `checkout.v1` bytes.
- Mutexes are taken through `lib.rs` `lock`, which carries on with a lock another thread poisoned by panicking.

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

- `project.json` v2 stores stable IDs independently of display-name-derived paths. The first path change to a v1 manifest anchors IDs to the old paths. Matching content alone does not prove a rename. Update both machines before using v2 manifests.
- `src/core/file-names.ts` and Rust enforce portable names. Refuse unreadable data rather than rewriting it. Bump the format version if old readers would misinterpret a change. Preserve field order and one element per line for useful Git diffs.
- **Publication:** Publish the manifest after its named files and remove superseded paths only once it is durable; a file no manifest names harms nothing. A new project appears in the library only once its files and folders are durable. After publication, the UI and saver follow the new location even if sync or cleanup fails. A draft rename whose manifest write fails but leaves Tir's manifest in place, as when another program's version could not be put back, counts as published; when Tir cannot tell which manifest is in place, it keeps the renamed files. Use a recoverable intermediate location for case-only renames on folding filesystems; see [filesystem findings](findings.md#library-on-disk).
- **Locks:** Settings and library locks exclude another Tir, not other programs. Tir claims both before it makes its window (`create: false` in `tauri.conf.json`), so a refused Tir shows only its message. Rust checks library identity and expected file or project state before mutations; even the swap-based check cannot exclude every concurrent change. Close Tir before external edits, moves or pulls.
- **Listing:** Read Git draft dates after releasing the library lock so saves need not wait. Each query has two seconds and neither refreshes the index nor fetches objects. Tir does not pack the repository. `git/dates.rs` extends a complete cache when the old `HEAD` is a proven ancestor; otherwise it walks the new history in full. A failed walk clears all dates and is not retried for the same `HEAD`. For a draft unchanged from `HEAD`, use the earlier of file time and known commit date; otherwise keep file time.
- **Delete** removes a project only as listed: the listing takes each folder's version before reading it, and Delete compares that version before and after moving the folder aside.

## The draft file

`src/core/draft-file.ts` serializes the logical model as `tir-draft` v1. Format ranges are end-exclusive UTF-16 offsets into stored text, not displayed cells. A line break inside an element or a title page field is `\n`. The draft name belongs to `project.json`. Keep both file readers in step with [incoming validation](#incoming-work).

## Writing files

- Create an exclusive temporary file beside the destination, sync it, publish, then sync the directory. Do not reuse another process's temporary paths.
- Export uses no-replace rename or hard link and refuses without either. A directory sync error after publication can leave a complete file; even a retry must not overwrite it. For replay of library writes, see [incoming work](#incoming-work).
- Where the volume supports `RENAME_EXCHANGE`, a checked replace never discards another program's file: one put in its place after the check is swapped back or, failing that, kept under the temporary name its error gives. Elsewhere, one put there between the check and the rename is replaced unseen.
- For a draft, project folder or incoming removal, `library::set_aside_and_check` moves the entry aside and checks it there. Restore a changed entry or keep it under the hidden name the error gives; never delete it. Local draft deletion and rename remove the generated Fountain copy without checking its contents, just as a save replaces it.

## File access

The webview never supplies arbitrary paths. Rust validates library names and keeps native picker paths on its side. Keep release capabilities and CSP narrow: no general filesystem or dialog IPC, devtools, inspector or test harness globals.

Import `src/ui/development.ts` (fixtures and the `tir…` globals driven by `tools/`) only behind `import.meta.env.DEV` or a value computed from it in place. Hiding the check in a function keeps the import in the release bundle.

## Saving and opening

- **Page:** `opening.ts` chooses the draft, `library.ts` and `library-saves.ts` handle persistence. The editor starts with the `saving.ts` plugin before it has a script. Call `Saver.show` or `showOpened` before any change reaches it. Serialize saves, bound the wait under continuous typing and settle the current snapshot before switching or closing.
- **Files:** Publish `.tir` before its Fountain copy; opening repairs the copy without rewriting the draft. `worker-calls.ts` runs draft serialization, PDF generation and spell checks in workers, falling back to the interface thread if a worker cannot start or fails.
- **Backup notification:** `library::commands::Writes` notifies backup even on partial failure. A save or copy repair that did nothing or returned `changed` skips notification so retries cannot postpone backup. A stale-file refusal is a conflict, not a retry.
- **Closing:** After `hold_close`, Rust forwards each held request as `tir://close` in case the page missed one while loading. A new request at least 5 s after the first held request closes the window even if the page hangs; a message box may outlast that wait. Cancelling close in `handover.ts` re-arms the hold. Normal close settles draft and settings work; on exit `lib.rs` finishes library commands, then backup before releasing locks, so the next Tir cannot race the last push.

## Backup

- **Modules:** `backup/` schedules: `mod.rs` answers the page, `worker.rs` runs backup's thread and `report.rs` keeps the status it publishes; `git/` runs Git; `github.rs` validates the remote.
- **Running Git:** Git runs with the library as its work tree and the library's own `.git` folder as its repository, whatever the environment names, with empty input, no prompts or optional locks, C-locale messages Tir can match, and a time limit. Object ids reach Git only once checked as hexadecimal, so none can be read as an option.
- **Setup:** Write Tir's `.gitignore` before making the library a repository, so no commit is made without it. Connect one repository at a time, on backup's thread, so no push to the one it replaces is under way.
- **Scheduling:** Serialize recording with library writes, not network calls; saves during sync stay pending. Read what GitHub's history would bring in outside the library lock, and publish it only if neither branch moved meanwhile. Once closing, take no request but the close, whose time limit counts from the request, not from the end of a check under way.
- **Failed reads:** Fail the backup check, explain why, back off and preserve any pause. Keep the last known status; a failed read does not mean no remote, nothing waiting or no refusal. If Tir cannot tell whether anything waits, still check after recording, even on close.
- **Outgoing history:** Only Tir-owned paths enter outgoing history, regardless of `.gitignore`; preserve the writer's ignore file. Report **Backed up** only when the remote contains the drafts named by manifests.
- **Refusals:** Refuse unrelated repos, in-progress operations, conflicts no operation marks (staging would take them as resolved) and repository settings outside the subset Tir supports.
- **GitHub:** Private GitHub over SSH or HTTPS uses unattended authentication with only the machine's or the user's credential settings; only a trial's settings may rewrite GitHub's address, to a local repository. Check the actual fetch/push destination and privacy before upload. Anonymous REST `404` is not proof a repo exists or is private; keep the authenticated Git check. See [GitHub findings](findings.md#github).

### Incoming work

- **Rust:** `sync/validate.rs` checks incoming trees and drafts; change `sync/format.rs` with `draft-file.ts` and `project-file.ts`. `forward.rs` handles a branch simply ahead, `describe.rs` and `combine.rs` handle divergence, and `moves.rs` follows renames. Any change to a path that is not Tir's, even a deletion, refuses the whole update.
- **Page:** `src/ui/sync.ts` uses saver state and versioned notifications to decide when the draft on screen may be replaced; `bring_in` decides whether the change is safe. `fate.ts` says what became of the draft. Only the page shows `updating` during sync.
- **Late arrivals:** Apply [launch or focus rules](brief.md#saving-and-backup) for up to `FRESH_MS` (15 s) only while the same draft is on screen and nothing has been typed since. Blur cancels the window of time; a focus arrival also requires the window still to be focused.
- **Bringing in:** Fetch does not touch the work tree. `bring_in` records local changes unless recovering. Validate and journal before applying, then reconcile work tree, branch and index before recording again. Recovery does not ask the page again about the draft on screen.
- **Journals:** A journal, not the branch, marks unfinished work; inability to check for one counts as pending. Never record interrupted work as local edits. `launch.ts` asks `recover_inbound` before checking GitHub. After removing a finished `.git/tir-forward.json`, syncing its folder is best effort: replaying a journal restored by a crash is harmless.
- **Renames:** Follow renames only with proven manifest identity. An incoming name counts as another spelling of an old entry only when found before the first write and journaled, and only when that entry is among the planned removals.
- **Apply order:** `library/apply.rs` removes old alias manifests, alias files and their old project folders first. Then create files, replace files, write manifests, remove files and finally remove manifests.
- **Replay:** Accept each path only in its before or after state. For each non-alias already written or removed, sync its folder unless removal took the folder too. Each write syncs the parent of every folder on its path, even existing ones: an interrupted run may have made them without syncing.

### Combining divergence

- `describe_divergence` feeds `src/core/combine.ts`, which plans the library file by file and leaves project files to `combine-project.ts`, field by field; Rust validates its plan, journals to `.git/tir-combine.json`, writes conflict copies before replacing originals, and validates staged manifest coverage before committing.
- `src/ui/combining.ts` makes at most three attempts if the library changes. At launch it tries to finish a pending combination before opening the last draft; describing needs only the local repository. Ignore legacy journal moves without `changed` in the plan's notes: they were guessed from matching bytes, not proven identity.
- The description includes each changed path's blobs, each affected project's manifest and the dictionary when both sides changed it. Name copies and moved projects clear of entries in the library and affected drafts folders on either branch or on disk.
- New paths are checked against the ignore rules the plan leaves, nested ignore files and `.git/info/exclude` included, without writing to the work tree: a planned `.gitignore` is checked in a probe folder under `.git`.
- The staged tree must differ from ours in exactly the planned paths and bytes, and its commit is journaled before it is published; a journal whose commit is published is cleared when next read, so removing it after publishing may fail harmlessly.
- Keep obstructed journals. `Saver.holdSaves` spans both reading and writing the library, including case-only moves, so an intervening save cannot be refused or overwritten. The next save takes intervening typing to the draft's new location.

### Opening a backup

- **Handover:** `src/ui/handover.ts` stops editing, settles the draft and waits for settings writes before calling Rust. See [handover guarantees](brief.md#open-an-existing-backup).
- **Installation:** `backup_open/mod.rs` chooses the destination and stages the validated default branch beside it. Lock the checkout and publish by atomic directory exchange. Recheck both the installed checkout's identity and the displaced destination, then sync the parent before saving a separate library path without the last-open project. If acceptance fails, attempt to exchange back.
- **Evidence:** `record.rs` defines the checkout record and expected outputs. Record the empty checkout first; refresh the record only after a completed Git write phase whose outputs match the expected files and backup tree.
- **Cleanup:** `sweep.rs` skips locked checkouts (a Git child or helper can outlive Tir). Require recorded names, identities and metadata to match. Move entries to private removal storage and verify them there before deletion. Never delete a replacement or sweep a prior removal directory. See [retained downloads](brief.md#known-limits-and-verification-gaps).

## Settings

Settings are in `$XDG_CONFIG_HOME/dev.tir.desktop/settings.json` (`~/.config` by default), or `$TIR_CONFIG_DIR/settings.json` in an [isolated trial](development.md#isolated-native-trial). Development and release builds otherwise share locations. To change `library`, edit the file while Tir is closed; use an absolute or `~/` path. A valid configured path takes precedence even in a trial. Otherwise `paths.rs` uses `~/Screenplays` or `$TIR_CONFIG_DIR/Screenplays` in a trial.

`settings.rs` refuses a path change from the page. Only [opening a backup](#opening-a-backup) into a separate folder changes the setting in Tir, then restarts. Read known fields from any `tir-settings` version and default the rest; raise the version only when a field changes meaning.

## Fountain

`clipboard.ts` synchronously writes both `application/x-tir-clipping` and plain Fountain instead of ProseMirror's default copy. `clipping.ts` records open edges: join an open start to text before the caret and an open end to text after it. Text from within one element is open at both ends. See [paste rules](brief.md#copy-and-paste).

`fountain/read.ts` `tokenise` splits lines and removes notes, boneyard and `[[tir:type]]` notes in one pass. The reader then reads title metadata, drops sections and synopses, classifies paragraphs and locates omissions. Report extra blank lines between paragraphs (a blank line is not an element) and title emphasis (Tir's title style is fixed).

`writeFountainKept` chooses paragraph forms by reading them back; `losses.ts` reports what that reading lacks. Preflight explicit export, never prompt for the automatic copy. See [round-trip findings](findings.md#fountain).

## Final Draft files

Keep bounded, resolver-free XML parsing and DOCTYPE refusal. Infer unlabelled title fields from conventional positions. Report unsupported layout settings. For an anchored note on a split element, use the page of its offset. Custom export attributes are guaranteed only on Tir's own round trip. See [FDX import structure](findings.md#fdx-import-structure).

**Both formats:** The picker refuses files over 8 MiB. Bound the parsed script too (`readFountainImport` limits lines, style ranges and text on the interface thread). Keep `import-report.ts`'s `OmissionBudget` separate: each omission becomes a report row. Never truncate input or reports. Both writers use `styled-text.ts` `characterStyles`, which gives a surrogate pair its first unit's styles. The Final Draft writer starts a run wherever those styles change.

## PDF

`pdf.ts` sets and draws the shared layout, identifying characters the fonts cannot render as shown. `pdf-preflight.ts` reports these, script lines past the page foot and title lines off the paper. Match editor fonts, title metrics and grid; do not split drawn glyphs across style boundaries. Refuse unsupported output before the native picker; keep export work in the worker where available. See [font findings](findings.md#courier-prime).

## The editor

`projection.ts` applies engine breaks; `sheets.ts` draws generated cues and page numbers outside the editable root. Dual dialogue's columns divide halfway across the gutter between them and each column's paragraphs stay on their side, so a click in one column never lands in the other's paragraph. The shorter column reaches down to the longer one's end, so a click in its blank rows lands at its end. Measure native selection endpoints after positioning paragraphs; model offsets can have two visual positions at breaks. `viewport.ts`'s `scriptFloor`, the status bar's top or the window's bottom in focus mode, bounds the caret's reveal, the zoom's anchor, the drag's edge scrolling, the popups and match scrolling. Use `clientHeight` and `clientWidth` for viewport edges, excluding scrollbar gutters.

- **Viewport:** `viewport.ts` `Viewport` holds the zoom, sizes the script's frame and knows what the bars cover. It brings the caret into view, keeps the caret's line in place through a zoom and keeps the script in place when a focused scene's pages above it change. `editor.ts` restyles paragraphs before it measures the caret. Plugins that `mountEditor` is given see a projection already updated for each state they get.

- **Drag selection:** `drag-selection.ts` scrolls the script while a drag holds the button past the visible edges and moves the selection's end itself once it has. Esc, a cancelled pointer, lost focus, a zoom, a command's selection, a document change or a read-only script freeze it; a release, a buttonless move or a native drag ends it. Its own selections carry ProseMirror's `"pointer"` meta, as ProseMirror's do, through `fromPointer`; `dispatchTransaction` reads it with `isFromPointer` so they don't freeze a drag.
- **Selections and clipping:** `editor-model.ts` holds the schema and element helpers. `selection-reach.ts` `reach` measures what a selection covers of each element, and its `caretInText` plugin moves a caret at a gap between elements into text. `scene-focus.ts` holds the focused scene's range and `SceneSelection`, Select All's whole scene. `clipping-edits.ts` cuts, pastes, drops and clears across elements; `clipboard.ts` connects the clipboard and drag events to it. `dual-dialogue.ts` chooses the cue Dual dialogue marks or clears and refuses a forced break that would part a pair.
- **Spell check:** `spelling.ts` keeps the findings and the menu, with its keys; `spell-check.ts` checks changed elements, moves to the next misspelling and asks for suggestions; `spelling-menu.ts` draws the menu; `known-words.ts` adds the writer's dictionary and the script's names to the bundled words. `spell-checker.ts` asks `spelling.worker.ts`, or the interface thread when the worker fails, through `worker-calls.ts`; both answer with `spelling-requests.ts` `answer`.
- **Layout:** Keep the editor mounted and laid out across Projects and title-page transitions. Check [editor findings](findings.md#editor) before changing the document scroller, block flow or top-left transform.
- **Commands:** Share `command-records.ts` names, keys and commands for element types, formats and history across bindings, pressed states, tooltips and shortcut help. `key-records.ts` holds the window's keys (find, Go to page, F6 to F8, zoom, focus mode, file keys, Esc) and the other keys the shortcut sheet names, with the labels, ARIA names, tooltip form and `pressed` matching every key uses. Plugin order in `editor.ts` gives autocomplete and spelling first use of keys.
- **Undo:** `undo.ts` `ownStep` isolates a change on both sides. `newStep` starts a step that following typing may join, as after Enter. Unmarked typing joins an adjacent change made less than half a second before.
- **Per keystroke:** Avoid whole-draft work. `toolbar.ts` checks each format's active and applicable states in one pass over the selection. Groups fold into `fold-menu.ts` `FoldMenu` at narrow widths. Projects listens for keys only while visible.
- **Painting:** Defer scene list and status redraws with `dom.ts` `afterNextPaint`, except `savedAtOnce` before a newly shown script's first frame. Reserve shared space for saved labels and icons so status changes move nothing.
- **Overlays:** Find backgrounds and shadow, spelling underlines and caret menus must not shift lines. Autocomplete and spelling each use `list-popup.ts` `ListPopup` beside the editable root. In focus mode the gap below the top bar belongs to the find bar, keeping the top bar revealed as the pointer crosses.

**Key capture order:**

1. `escape.ts` installs one window listener while overlays are open. Offer Esc newest first; stop at the first taker. `Popover` covers the draft, fold and Projects row menus and backup panel. `Dialog` (including forms) takes every Esc, suppressing WebKit cancel so a `held` dialog stays open during checks. Find takes Esc only from inside the bar or the script, the title page only from inside it or bare window space. Projects also participates.
2. `desk.ts` `Desk` and `opening.ts` `listenForFileKeys` listen on the document, after window probes (`tools/editor-timing`) but before the focused element. Fields could otherwise swallow Ctrl+S and Ctrl+O. Yield Esc to autocomplete, the spelling menu and fields such as Go to page. Do not wait for bubbling: ProseMirror's `captureKeyDown` prevents default even when Esc closed nothing.
