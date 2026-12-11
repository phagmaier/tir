# Tir: architecture

What each subsystem owns and the ordering and refusals it guarantees. [Repository invariants](../AGENTS.md#invariants) and [product decisions](brief.md) define what must stay true; [development](development.md) covers tests and native trials.

The webview owns editor state and spelling decisions; Rust owns trusted paths, settings, Git, dialogs and window close. GTK relays native accessibility announcements.

## Repository layout

| Path | Start here for |
| --- | --- |
| `src/core/` | `model.ts`, `format.ts`, `layout.ts`, `paginate.ts`, `script-map.ts`; versioned readers, interchange codecs, PDF and checks |
| `src/ui/` | `main.ts` composes `launch.ts`, `writing-window.ts` (what shows and what may run), `backup-wiring.ts` and `sync-wiring.ts`; `development.ts` holds the dev fixtures and the `tir…` globals that `tools/` drive, imported only behind `import.meta.env.DEV` itself or a value computed from it in place, since Vite drops nothing behind a function that returns it; `editor.ts`, `projection.ts`, `sheets.ts` for script rendering; `saving.ts`, `handover.ts`, `opening.ts`, `library.ts` and the saver's side of it, `library-saves.ts`, for persistence; `ipc.ts`, the one typed table of Rust commands and events |
| `src-tauri/src/` | `lib.rs` launch and commands; `error.rs`, `paths.rs`, `library/`, `files.rs`, `settings.rs`, `instance.rs`, `dialogs/`, `accessibility.rs`; `backup/`, `sync/`, `backup_open/`, `git/`, `github.rs` and `closing.rs` |
| `tools/` | Parity diagnostics and native editor checks; task entry points in `mise.toml` |
| `flake.nix`, `mise.toml` | Release, development shell and pinned tools |

Tests live beside TypeScript code and in the Rust modules.

## Conventions

- The stylesheet's cascade order is `src/ui/app.css`'s `@import` order: prosemirror.css first, whose `white-space: pre-wrap` `script.css` overrides with `pre`, then `theme.css`, then one file per surface. A rule that moves keeps its place in that order. A popover inside a bar resets what it would inherit from it, such as the status bar's `nowrap`.
- Interface code builds elements with `src/ui/dom.ts` `el` and `button`, which are not the core test builder, and draws icons from its one `icon` registry. Failure copy uses `src/ui/messages.ts` `errorMessage`, `sentence` and `couldNotSave`, and counts in copy use its `counted`.
- The page reaches Rust only through `src/ui/ipc.ts`: `call` over its `Commands` table, `onEvent` and `exportPdf`. A new command needs a table entry whose argument names are the Rust parameters in camelCase.
- Rust items are private, `pub(super)` or `pub(crate)`; only `lib.rs` `run` is `pub`, and the `unreachable_pub` lint in `Cargo.toml` refuses any other.
- Commands and library functions fail with `src-tauri/src/error.rs` `Error`, which reaches the page as `{ kind, message }`; `ipc.ts` rejects with it as a `CommandError`. `kind` is `changed` when Tir refused or undid its write because a file, or the library folder itself, changed on disk since Tir read it, and `other` for every other failure, a change Tir could not undo included: `Refused` and `Taken` are for Rust's own matching. The page branches on `kind`, never on message text. Sync's checks stop with `sync::Halt`: a refusal, which pauses backup, or a failure.
- Below the commands, `files.rs` and the settings file's reads and writes fail with `io::Error`, `git/` with `git::Error`, and the instance claim with `instance::Refused`, which `dialogs/message.rs` shows before exiting. `backup/` and `backup_open/` keep `String` reasons, because those are status text the page shows. `launch` and `open_window` return `Box<dyn Error>`, which Tauri's setup hook takes.
- A library removal that must keep a changed entry goes through `library::set_aside_and_check`.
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
- **Listing:** Library commands run one at a time; listing reads Git's draft dates after releasing that lock, so no save waits for Git. Each of those reads stops after two seconds and never refreshes the index or fetches objects. Tir never packs the repository, so it walks history once and afterwards only the commits added since the last walk; a walk that fails drops every cached date and is not retried for the same HEAD.
- **Delete** removes a project only as listed: the listing takes each folder's version before reading it, and Delete compares that version before and after moving the folder aside.

## The draft file

`src/core/draft-file.ts` serializes the logical model. Format ranges are end-exclusive UTF-16 offsets into stored text, not displayed cells. A line break inside an element or a title page field is `\n`. The draft name belongs to `project.json`.

## Writing files

- Create an exclusive temporary file beside the destination, sync it, publish, then sync the directory. Do not reuse another process's temporary paths.
- Export uses no-replace rename or hard link and refuses without either. A directory sync error after publication can leave a complete file; retry must not overwrite it, and a retry that finds the write already done still syncs the directory.
- Where the volume supports `RENAME_EXCHANGE`, a checked replace never discards another program's file: one put in its place after the check is swapped back or, failing that, kept under the temporary name its error gives. Elsewhere, one put there between the check and the rename is replaced unseen.
- Tir removes a draft, a project folder or a file an incoming change removes only by moving it aside and checking it there; one that changed is put back, never deleted, or, failing that, kept under the hidden name its error gives. A deleted or renamed draft's Fountain copy is generated, so Tir removes it unchecked, as a save replaces it unchecked.

## File access

The webview never supplies arbitrary paths. Rust validates library names and keeps native picker paths on its side. Keep release capabilities and CSP narrow: no general filesystem or dialog IPC, devtools, inspector or test harness globals.

## Saving and opening

- The editor is made with the saver's plugin before there is a script, so `Saver.show` or `showOpened` runs before any change reaches the saver. Serialize saves and keep them bounded under continuous typing. Settle the current snapshot before switching or closing. Publish `.tir` before its Fountain copy; opening repairs the derived copy without rewriting the draft. A save's texts and a PDF are made in a worker through `worker-calls.ts`, which makes them on the interface thread when no worker runs.
- A stale-file refusal is a conflict, not a retry. A library command that may have changed files tells backup through `library::commands::Writes`, even when it fails part way. A save or copy repair refused because the draft changed wrote nothing, so it does not tell backup of a change; otherwise each retry would put the backup off again.
- **Closing:** Once the page can save, Rust holds each request to close the window and sends it to the page again as `tir://close`, for a page that missed one while loading; a request 5 s or more after the first held one closes the window, so a hung or gone page cannot keep it open, though the page's own message box may outlast that wait. Close settles draft and settings work, in-flight library commands, then backup before releasing locks, so the next Tir cannot race this one's last push.

## Backup

- **Modules:** `backup/` schedules: `mod.rs` answers the page, `worker.rs` runs backup's thread and `report.rs` keeps the status it publishes; `git/` runs Git; `github.rs` validates the remote.
- **Running Git:** Git runs with the library as its work tree and the library's own `.git` folder as its repository, whatever the environment names, with empty input, no prompts or optional locks, C-locale messages Tir can match, and a time limit. Object ids reach Git only once checked as hexadecimal, so none can be read as an option.
- **Setup:** Write Tir's `.gitignore` before making the library a repository, so no commit is made without it. Connect one repository at a time, on backup's thread, so no push to the one it replaces is under way.
- **Scheduling:** Serialize recording with library writes, not network calls; saves during sync stay pending. Read what GitHub's history would bring in outside the library lock, and publish it only if neither branch moved meanwhile. Once closing, take no request but the close, whose time limit counts from the request, not from the end of a check under way.
- **Failed reads:** A Git read that fails fails the check: back off, say why, keep a pause. Never take it for an answer such as no remote, nothing waiting or no refusal; keep showing what was last read, and still check after recording, on closing too, when Tir could not read whether anything waits.
- **Outgoing history:** Only Tir-owned paths enter outgoing history, regardless of `.gitignore`; preserve the writer's ignore file. Report **Backed up** only when the remote contains the drafts named by manifests.
- **Refusals:** Refuse unrelated repos, in-progress operations, conflicts no operation marks (staging would take them as resolved) and repository settings outside the subset Tir supports.
- **GitHub:** Private GitHub over SSH or HTTPS uses unattended authentication with only the machine's or the user's credential settings; only a trial's settings may rewrite GitHub's address, to a local repository. Check the actual fetch/push destination and privacy before upload. Anonymous REST `404` is not proof a repo exists or is private; keep the authenticated Git check. See [GitHub findings](findings.md#github).

### Incoming work

- **Modules:** `sync/` applies incoming work: `validate.rs` decides what may come in, reading drafts and manifests in `format.rs` by the rules of `draft-file.ts` and `project-file.ts` (change them together); `forward.rs` brings GitHub's work in when it is simply ahead, `describe.rs` and `combine.rs` handle divergence, and `moves.rs` follows renames. `src/ui/sync.ts` uses saver state and versioned notifications to decide when the draft on screen may be replaced, which only the page knows, and `bring_in` decides whether a change is safe; `fate.ts` says what became of that draft. Incoming work that arrives within `FRESH_MS` (15 s) of launch or of the window regaining focus may replace that draft as the moment itself would, while the same draft is on screen, nothing has been typed since and, after a focus, the window is still focused. While sync runs, the page shows backup as `updating`, a state Rust never publishes.
- **Bringing in:** Fetch does not touch the work tree. `bring_in` records local changes unless recovering, and recovery does not ask the page again about the draft on screen; validate incoming trees and drafts, journal before applying, then reconcile work tree, branch and index before recording again. A change to a path that is not Tir's, a deletion included, refuses the whole of it.
- **Journals:** A pending journal is not a local edit. A journal, not the branch, marks unfinished work, and one Tir cannot look for counts as pending. Removing a finished forward journal syncs its folder only as best effort: replaying one a crash brings back is harmless.
- **Renames:** Follow renames only with proven manifest identity. An incoming name counts as another spelling of an old entry only when found before the first write and journaled, and only when that entry is among the planned removals.
- **Apply order:** Applying (`library/apply.rs`) removes those aliases and then their old project folders first, then creates and replaces files, writes manifests, removes files and removes manifests last; a replay accepts each path only in its before or after state, and still syncs the folder of each file other than an alias that it finds already written or removed, which the stopped run may have changed without syncing, unless a removal took that folder with it. Each write syncs the folder above every folder on its path, made or found made, since the stopped run may have made it without syncing.

### Combining divergence

- `describe_divergence` feeds `src/core/combine.ts`, which plans the library file by file and leaves project files to `combine-project.ts`, field by field; Rust validates its plan, journals to `.git/tir-combine.json`, writes conflict copies before replacing originals, and validates staged manifest coverage before committing.
- `src/ui/combining.ts` describes and combines again while the library moves on, three times at most. At launch it finishes an unfinished combination before the last draft opens; describing reads only the local repository, so that needs no network. A journal from a Tir before 155b903 holds moves guessed from matching bytes, without `changed`, in its plan's notes; the page follows none of them.
- The divergence carries each changed path's blobs, the project file of every folder with a change and the dictionary when both sides changed it, and the entries of those drafts folders and of the library on either side or on disk, which copies and moved projects are named apart from.
- New paths are checked against the ignore rules the plan leaves, nested ignore files and `.git/info/exclude` included, without writing to the work tree: a planned `.gitignore` is checked in a probe folder under `.git`.
- The staged tree must differ from ours in exactly the planned paths and bytes, and its commit is journaled before it is published; a journal whose commit is published is cleared when next read, so removing it after publishing may fail harmlessly.
- Keep obstructed journals; never record a half-applied combination as local work. Saves wait (`Saver.holdSaves`) while combining reads and then writes the library, case-only moves included, since a save between would be refused or written over; the next save takes what was typed meanwhile to wherever the draft then is.

### Opening a backup

Opening a backup stages the validated default branch beside the destination. Rust owns picker paths, settles draft and settings, locks the clone and publishes by atomic directory exchange. A new library setting does not inherit the last-open project. `backup_open/` does this: `mod.rs` chooses the destination, stages and installs; `record.rs` defines what a checkout's record holds and which files each Git phase may leave; `sweep.rs` names staging folders and removes abandoned ones.

Record a checkout only after a completed Git write phase, against its expected outputs and backup tree. A Git child or helper can hold the staging lock after Tir exits. Cleanup skips locked checkouts and requires recorded names, identities and metadata to match. Move entries to private removal storage and verify them there before deletion. Never delete a replacement or sweep a prior removal directory. See [retained downloads](brief.md#known-limits-and-verification-gaps).

## Settings

Settings are in `$XDG_CONFIG_HOME/dev.tir.desktop/settings.json` (`~/.config` by default), or `$TIR_CONFIG_DIR/settings.json` in a trial. A custom `library` is set by editing the settings file while Tir is closed; use an absolute or `~/` path. Tir changes it only when [opening a backup](#opening-a-backup) into a separate folder, and restarts to apply it; the page cannot change the library path. Development and release builds use the same locations unless isolated. A reader takes the fields it knows from any settings version and the default for the rest, so raise the version only when a field changes meaning.

## Fountain

Clipboard writes are synchronous and use Tir's typed representation internally, not ProseMirror's default copy. Preserve explicit export's loss preflight; the automatic copy cannot prompt. See [round-trip findings](findings.md#fountain). A clipping is open at its start when its first element is the end of one, which a paste joins to the text before the caret, and open at its end when its last is the start of one, which takes in the text after the caret; text from within one element is open at both ends.

The reader splits lines and removes notes, boneyard and Tir's `[[tir:type]]` notes in one pass (`read.ts` `tokenise`), then reads the title page, drops sections and synopses, classifies paragraphs and places each omission in its element for the import report. The report also lists extra blank lines between paragraphs, which collapse into one because a blank line is not an element, and title page emphasis, which Tir's fixed title page style drops. The import picker refuses a file over 8 MiB; `readFountainImport` bounds the lines, style ranges and text that file becomes on the interface thread. The writer picks each paragraph's form by reading it back (`writeFountainKept`), and `losses.ts` lists what that reading lacks.

## Final Draft files

Keep bounded, resolver-free XML parsing and DOCTYPE refusal. Do not truncate input or omission reports. Fountain and Final Draft imports share `import-report.ts`'s `OmissionBudget`, kept apart from the script's limits because each omission becomes a row of the import report. Unlabelled title fields use conventional positions; custom export attributes are only guaranteed on Tir's own round trip. Report unsupported layout settings. For an anchored note on a split element, use the page of its offset. Both writers read styles through `styled-text.ts` `characterStyles`, which gives a surrogate pair its first unit's styles; the Final Draft writer starts a run wherever those styles change.

## PDF

`pdf.ts` sets the shared layout in the script's fonts, finding the characters they cannot set as shown, and draws it; `pdf-preflight.ts` checks the page foot and the paper's edges and words every refusal. Match editor fonts, title metrics and grid; do not split drawn glyphs across style boundaries. Refuse unsupported output before the native picker; keep export work in the worker where available. See [font findings](findings.md#courier-prime).

## The editor

`projection.ts` applies engine breaks; `sheets.ts` draws generated cues and page numbers outside the editable root. The shorter column of dual dialogue reaches down to the longer one's end, so a click in its blank rows lands at its end. Measure native selection endpoints after positioning paragraphs; model offsets can have two visual positions at breaks. `status-bar.ts`'s `scriptFloor` bounds popups and match scrolling. Use `clientHeight` and `clientWidth` for viewport edges, excluding scrollbar gutters.

Keep the editor mounted and laid out over Projects and title-page transitions, so going back lays nothing out again. Use shared command records (`command-records.ts`: the elements, formats and history steps, each with its name, key and command) for bindings, pressed states, tooltips and shortcut help; plugin order (`editor.ts` `scriptState`) gives suggestions first use of keys. A command dispatches its change as `undo.ts` `ownStep`, an undo step that nothing before or after joins, or as `newStep`, which typing straight after joins, as after Enter; an unmarked transaction is typing, which ProseMirror's history joins to a change beside it made less than half a second before. The top bar (`toolbar.ts`) asks every format whether it is active and can apply after each keystroke, so both answer in one pass over the selection; where the bar is narrow, each group folds into a `fold-menu.ts` `FoldMenu`. Avoid whole-draft work per keystroke: the Projects screen adds its key listener only while it shows, the scene list and the status indicator redraw after the keystroke's frame (`dom.ts` `afterNextPaint`), though a newly shown script's saved state draws before its first frame (`savedAtOnce`), and the indicator's three saved labels share one place and its icons one box, so a change of saved or backup state moves nothing in the bar. Marks on the script paint without moving a line: Find's matches are backgrounds and a shadow, the spelling squiggle an underline, and the autocomplete popup and spelling menu, each a `list-popup.ts` `ListPopup`, sit beside the editable root at the caret. In focus mode the find bar's gap below the top bar belongs to the find bar, so the pointer keeps the top bar revealed on its way down. Check [editor findings](findings.md#editor) before changing the document scroller, block flow or top-left transform.

The window's keys (`desk.ts` `Desk`, `opening.ts` `listenForFileKeys`) listen on the document in the capture phase, before the element with focus: the editor takes every Esc (ProseMirror's `captureKeyDown` prevents its default), so on the way back up an Esc that closed nothing looks like one that closed a popup, and a field that keeps its keys would hide Ctrl+S and Ctrl+O. Esc yields to what has an Esc of its own: the autocomplete popup, the spelling menu and a field such as Go to page's. They listen on the document, not the window, so a probe's capturing listener on the window (`tools/editor-timing`) sees each key first.

What opens over the window takes Esc before them through `escape.ts`: while anything is open, one capturing listener on the window offers each Esc to the most recently opened taker first, and the first that takes it stops it there. Popovers (`popover.ts` `Popover`: the draft menu, the backup panel, the fold menus and the Projects row menu), dialogs (`dialog.ts` `Dialog`, which also builds each form dialog), the find bar, the title page and the Projects screen take it. A dialog takes every Esc, so WebKit's own cancel never runs and a dialog held while it checks (`held`) stays open; the find bar takes only an Esc from inside it or from the script, and the title page one from inside it or from bare window space.
