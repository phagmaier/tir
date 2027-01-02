# Tir

Tir is a desktop editor for feature-film spec screenplays, made for one writer on NixOS. You write on the formatted page: the line and page breaks you see are the ones the PDF prints. Scripts stay on your computer, with optional backup to a private GitHub repository.

![Tir's writing window in the dark theme: a screenplay page beside the Scenes list, with the draft menu, formatting and Export controls above, and zoom, page, save status and the element picker below.](docs/images/writing.png)

[Features](#features) · [Install](#install) · [Start writing](#start-writing) · [Shortcuts](#keyboard-shortcuts) · [Drafts](#drafts-and-versions) · [Export](#export) · [Files and backup](#your-files-and-backup) · [Known limits](#known-limits) · [Development](#development)

## Features

- **Pages as they print.** One layout engine breaks lines and pages for the editor and the PDF: US Letter in Courier Prime, with `(MORE)` and `(CONT’D)` where a speech runs onto the next page, forced page breaks and dual dialogue.
- **Drafts.** A project holds independent drafts, each with its own title page. Duplicate a draft to try a rewrite, compare two drafts scene by scene, preview or restore earlier versions, and see the script's pages, scenes and word counts at a glance.
- **Finding your way.** A filterable scene list, Go to page and Go to scene, Go back after any jump, moving a scene in one step, one character's dialogue in order, and private bookmarks and notes that never print.
- **Writing aids.** Enter and Tab move between screenplay elements. Autocomplete for names, locations, extensions and transitions; US English spelling with your own dictionary; an advisory formatting check; Find and Replace.
- **Reading.** Reading mode, Focus mode, typewriter scrolling, dark, light and E-ink themes, zoom and larger interface text.
- **Interchange.** Import Fountain and Final Draft (FDX). Export PDF, FDX or Fountain to Downloads without ever overwriting an earlier export.
- **Local first.** Autosaves to `~/Documents/Tir` by default, with no account. Optional backup to a private GitHub repository with your existing Git credentials, which also carries your work between computers.

<table>
  <tr>
    <td><img src="docs/images/projects.png" alt="Projects in the light theme: the open project featured with its cover and Resume writing, the other projects listed below it with their covers."></td>
    <td><img src="docs/images/compare.png" alt="Comparing two drafts: a list of changed, moved and added scenes, each showing both drafts with changed words marked."></td>
  </tr>
  <tr>
    <td align="center">Projects</td>
    <td align="center">Comparing two drafts</td>
  </tr>
  <tr>
    <td><img src="docs/images/title-page.png" alt="The title page editor in the light theme: structured fields beside a true-size print preview."></td>
    <td><img src="docs/images/dialogue.png" alt="Dialogue review: one character's speeches in order, each with its scene, page and the surrounding exchange."></td>
  </tr>
  <tr>
    <td align="center">Title page</td>
    <td align="center">Dialogue review</td>
  </tr>
</table>

## Install

**Requirements:** x86-64 NixOS, a graphical desktop session, and Nix with `nix-command` and `flakes` enabled. You don't need a separate Node or Rust toolchain.

```sh
nix profile add 'github:phagmaier/tir/stable#tir'
```

Open **Tir** from your desktop launcher or run `tir`. To update, run `nix profile upgrade tir`. Nix builds Tir on your computer; there's no prebuilt download.

The `stable` branch advances once the [TypeScript checks, Rust tests and Nix release build](docs/development.md#continuous-integration) pass on `main`. `main` is development, and an install from it keeps following it: to switch, run `nix profile remove tir`, then add it from `stable`. If you installed from a local checkout with `nix profile add .#tir`, update that checkout before upgrading.

## Start writing

1. In **Projects**, choose **New project**, or **Import…** a Fountain or FDX file as a new project or as another draft. Each new project gets a cover illustration no other project has, until all eight are in use. To pick another, choose **Change cover…** in the project's **⋯** menu; update Tir on your other computers first, since an older Tir can't open a project whose cover you chose. Type in **Filter projects** to narrow a long list; **Escape** clears it.
2. Write. **Enter** starts the next element and **Tab** changes an empty one, or press **Enter** again there to choose its type from a list with the arrows and Enter; **Ctrl+1** to **Ctrl+7** convert the elements you're in, or pick one at the bottom right. Headings and cues show in capitals without changing what you typed. Near the bottom of the window, Tir scrolls as you write to keep a few lines in view below yours.
3. **Ctrl+/** lists every shortcut. **Ctrl+O** returns to Projects. Each draft reopens where you left it, even after a restart.

In a text field other than Find or Replace, **Ctrl+Z** undoes your last edit there, not in the script. **Ctrl+Shift+Z** or **Ctrl+Y** redoes it. You can even undo clearing **Filter projects** or **Filter scenes**. Closing a dialog forgets its fields’ steps.

### Scenes and navigation

**Scenes** at the top left lists every scene with its starting page, follows the caret and opens the **Title page**, where **Use project title** fills a blank Title with the project's name. The field above the list says how many scenes there are; type in it to show only those whose headings contain every word, such as `kitchen night`, and it counts the matches. Rest the pointer on a scene, or Tab to it, to preview its first line of action and who speaks in it; **Escape** hides the preview. Drag the pane's right edge to resize it, or Tab past the list and use **←**, **→**, **Home** and **End**; double-click the edge or press **Enter** to reset it. In a narrow window the list opens over the page and closes after a jump.

On the **Title page**, Undo works for **Use project title** too. The preview and saved draft follow. Each field keeps its own steps until you leave the page or the draft is replaced.

**Ctrl+Shift+G** goes to a scene by number, **Ctrl+G** to a page, and **Alt+↑** and **Alt+↓** to the previous and next scene. **Alt+←** goes back to where you were before each jump.

To move a scene, drag its row: a line shows where it will land, and the list scrolls near its top and foot. **Escape**, or letting go outside the list, leaves the scene where it was. Clear the filter first. Or right-click the row, or focus it and press **Shift+F10**, choose the scene it should come before or **End of script**, then **Move**. **Ctrl+Z** undoes the whole move.

**Dialogue**, beside Scenes, lists the speakers. Pick one to read their speeches in order with scene and page; turn on **Context** to see the surrounding exchange, and choose a speech to jump to it. The target button beside Context, **Current scene**, finds their first speech in the scene you're in without moving the script; if they don't speak there, it says so and offers their nearest speeches before and after. **Rename character…** under their name renames every one of their cues in this draft at once, keeping extensions such as (V.O.) and leaving dialogue, action, notes and other drafts alone. It refuses another character's name, since it never merges two characters, and one Undo puts every cue back.

### Find and replace

Press **Ctrl+F** to search the **Entire script**, or choose **Current scene**, **Dialogue**, **Character names**, **Scene headings** or **Action**. Dialogue skips parentheticals. Character names skips extensions such as `(V.O.)`; turn on **Word** to match `SIGNAL` but not `SIGNALMAN`.

**Current scene** searches from the heading through the last line before the next heading. It uses the caret, or the first line in view while reading. Before the first heading it searches just that opening section; without headings it searches the whole script. Moving the caret or changing the query won't switch scenes. If a heading boundary disappears, **Scene lost** stops the search. Choose **Current scene** again to start from where you are.

**Enter** and **Shift+Enter** in Find step through matches. Open the arrow beside Find to replace one match or all matches in that scope. **Ctrl+Z** undoes Replace all in one step. **Escape** returns to the script. Reopening Find starts at Entire script.

### Bookmarks and notes

Put the caret on a word or select a passage and press **Ctrl+Shift+B** to bookmark it. To leave a private note, select text, press **Ctrl+Shift+M**, write the note under the quoted passage and press **Ctrl+Enter**; press **Ctrl+Shift+M** in the passage again to read or edit it. The bookmark switch after **Dialogue** lists both: choose one to go there, or **×** to remove it. If you delete a whole passage, its note stays in the list with the deleted text until you **Attach to selection**.

Bookmarks and notes never print, export or copy. They're saved in the draft, so your backup, other computers and earlier versions have them too.

### Reading

- **Reading mode** (**Ctrl+Shift+R** or the open book at the top right) locks the script: you can select, copy, find and jump, the spelling and formatting marks hide, and **Page Down**, **Space**, **Page Up**, **Home** and **End** turn whole pages. **Escape** returns you to where you were writing.
- **Focus mode** (**Ctrl+Shift+F**) hides the bars until you point at the top edge, and the spelling and formatting marks until you leave it. **F7** and **F8** still go to the next one and show it while you're there. **Ctrl+Shift+T** turns on typewriter scrolling, keeping the line you're writing in the middle of the window.
- The percentage at the bottom left offers **100%**, **Fit width** and **Fit page**, and under **Interface text** makes the bars, menus and panels **Large** or **Larger** without changing the page.
- The last button at the top right cycles through **Dark**, **Light** and **E-ink**. E-ink uses near-black text on pale grey paper, with a dark tab for the open pane and a line under active toolbar controls. Only destructive actions and failed saves use red. Tir remembers the theme on this machine. It never changes the PDF.

## Keyboard shortcuts

| Writing | Keys | Moving around | Keys |
| --- | --- | --- | --- |
| Next element | Enter | Find and replace | Ctrl+F |
| Change an empty element | Tab, or Enter to choose | Go to page | Ctrl+G |
| Scene Heading … Shot | Ctrl+1 … Ctrl+7 | Go to scene | Ctrl+Shift+G |
| General | Ctrl+0 | Previous or next scene | Alt+↑, Alt+↓ |
| Bold, italic, underline | Ctrl+B, Ctrl+I, Ctrl+U | Go back | Alt+← |
| Centre | Ctrl+E | Next misspelling | F7 |
| Dual dialogue | Ctrl+Alt+D | Next formatting finding | F8 |
| Page break | Ctrl+Enter | Next or previous region | F6, Shift+F6 |
| Undo | Ctrl+Z | Projects | Ctrl+O |
| Redo | Ctrl+Shift+Z, Ctrl+Y | Reading mode | Ctrl+Shift+R |
| Bookmark | Ctrl+Shift+B | Focus mode | Ctrl+Shift+F |
| Note | Ctrl+Shift+M | Typewriter scrolling | Ctrl+Shift+T |
| Save now | Ctrl+S | Zoom in, out | Ctrl+=, Ctrl+− |
| Select the whole script | Ctrl+A | | |

Autocomplete suggestions take **Enter** or **Tab**. A new, empty Character lists who has spoken in the scene, with the last speaker at the end: **Enter** writes the name and starts the dialogue, so in an exchange Enter, Tab, Enter moves from one speaker's words to the other's. For another name type its first letter; for a transition press Tab again. Type **(** after a name for extensions such as `(V.O.)`; `(CONT’D)` comes first when that character also spoke last in the scene. **F7** offers spellings for the next misspelling, including adding the word to your dictionary. While you write a character's speech, the formatting check holds back its missing dialogue; while you type a cue's name or a scene heading, it holds back a doubtful name or a missing prefix. Their marks appear once you move on, or at once with **F8**.

## Drafts and versions

The draft menu next to the project name holds a project's drafts.

- **Duplicate draft…** copies the draft, title page included, and opens the copy. Edits to one never affect the other.
- **Screenplay overview** counts the script on screen, unsaved edits included: pages, scenes, words, and how the words of dialogue and action compare. Below, it gives the average and longest scenes and the length of every scene in order, in printed lines. Then come the characters, most words of dialogue first, with their speeches, the scenes they speak in and their longest silence, and the locations, most scenes first, with INT. and EXT. counted together. Under **Length changes**, choose another draft to see how many lines each scene has gained or lost since, with new, removed and ambiguous scenes marked instead of measured. **Esc** returns to your draft. Open it again after an edit for new figures.
- **Compare with** lists what changed between the draft on screen and another one, without switching. Choose **Changed**, **Added**, **Removed**, **Moved** or **Ambiguous** to narrow the list. A scene that moved and changed appears under both filters but counts once in **All**. **Ambiguous match** shows every candidate where Tir can't tell which scene became which. **Escape** returns to your draft.
  - **Go to change** takes you to the passage in your draft, or to the heading for a whole scene. Each possible match in your draft has its own button. **Alt+←** goes back to your previous writing position.
  - Choose **Back to comparison** in the draft menu to return to the same filter and row. If you edited the script, Tir updates the list and tells you if that change is gone.
- **Earlier versions** lists what Tir recorded, newest first: it records saved edits after a few quiet minutes and when you close it. Choose one to read it.
  - **Compare with current draft** shows what changed since that recording, including unsaved edits. Use the same filters and jumps as for two drafts. **Back to version** reopens the recording; **Esc** returns to your script.
  - **Restore as new draft…** opens that version, title page included, as a new draft beside the current one, which keeps its edits.

## Export

Choose **Export** at the top right for a PDF, Final Draft (FDX) or Fountain file. Exports go to your Downloads folder, named after the project: `Salt-Line.pdf`, then `Salt-Line_2.pdf`. They never overwrite, and the highest number is the newest. **Show in folder**, in the toast or later in the Export menu, shows the file.

A PDF can carry the full title page, its title alone or no title page. Its options warn you about a blank title, a credit such as “Written by” without a writer, or overlapping title-page text, and count the script's formatting findings, but still let you export; choose a warning to go to what it names. If the PDF can't print something, such as a character Courier Prime lacks, Tir lists what to change and writes nothing.

FDX keeps the most for editing elsewhere. Fountain can lose formatting, and Tir warns before writing when it detects that.

## Your files and backup

### Where your scripts live

Tir creates its library in the **Tir** folder inside Documents (normally `~/Documents/Tir`). If you already have `~/Screenplays`, Tir keeps using it. A folder chosen in [settings](docs/architecture.md#settings) takes precedence; otherwise Tir records the folder it chose there at launch, so a `~/Screenplays` folder you make later doesn't replace your library. Open the backup status to see the exact folder under **Library**; **Show in folder** below it opens your file manager with the library selected, or opens the folder it is in.

To rename or move the library folder, choose **Move or rename…** beside **Show in folder**. Type the new name; to move it, choose **Choose…** beside **Location** and pick another folder on the same drive. Then choose **Rename and restart**, or **Move and restart** when the location changed. Tir saves your work, lets a backup already under way finish (the dialog says when it is waiting), moves the folder and restarts where you were. Projects, earlier versions and backup come with it, and nothing changes on GitHub. Tir only renames the folder, never copies it, so it refuses a location on another drive or partition. It also refuses a name something in that location already has, in any spelling the drive treats as the same, a location inside the library or inside Tir's settings folder, and says why. If the move fails, Tir explains, puts the folder back and restarts with the library where it was.

If Tir stops at launch with **Tir could not finish moving the library**, a move was cut short, by a crash or power cut for example, and Tir won't guess where your library is. The message names the old and new paths and the note `library-move.json` beside `settings.json`. Leave the library folder at one of the two paths with nothing at the other, then start Tir again: it finishes or undoes the move itself. If the message says Tir can't read the note, or it keeps coming back, close Tir, delete the note, set `library` in the [settings file](docs/architecture.md#settings) to the library folder's path and start Tir again.

Each project is a folder; each draft has a `.tir` file, the working draft, and a generated `.fountain` copy you can read without Tir. Don't edit the copy: Tir replaces it when saving or opening the draft. **Ctrl+S** saves at once.

The status at the bottom right reads **Saved** once the draft is on your computer. Its cloud shows a check once the work has reached GitHub and a clock while a backup is still to come; **Checking…** means Tir has just opened and is asking GitHub for work from your other computer, and **Saved locally** means no repository is connected. Backup problems show in amber, and a draft Tir couldn't save in red as **Not saved**. Point at the status, or open it, for details.

### Backup to GitHub

Create an **empty private GitHub repository**. Open the backup status at the bottom right, or at the top of **Projects**, choose **Connect a repository…**, paste the SSH or HTTPS clone URL and choose **Check and connect**. Tir uses your existing Git credentials and keeps committing locally while you're offline.

On another computer, connect to the same repository. Once Tir finds your backup, choose **Review backup…**. If that library already holds work, choose a separate empty folder; Tir leaves the original library where it is. Check the repository and folder before choosing **Open and restart**. To return to the original library, set `library` to its path in the [settings file](docs/architecture.md#settings) while Tir is closed.

Tir opens your last draft at once and checks GitHub while you start. Work from your other computer appears when it arrives. If you've already begun typing in a draft it changed, Tir offers **Load** instead; choose it when you're ready. If two computers edit the same draft offline, Tir keeps both versions as separate drafts instead of merging the text.

### Recover an older draft

Most of the time **Earlier versions** is enough. For anything beyond it, such as a version Tir doesn't list or a deleted draft, recover into a separate library, never the working one, from the private backup's clone URL. A version that never reached the backup can't be recovered this way.

```sh
backup_url='git@github.com:OWNER/REPOSITORY.git'
recovery=$(mktemp -d "$HOME/tir-recovery.XXXXXXXX") &&
  git clone --no-checkout -- "$backup_url" "$recovery/history" &&
  git -C "$recovery/history" -c core.quotePath=false log --all --full-history \
    --diff-merges=separate --root --name-status -- '*.tir'
```

The log shows both sides of a merge, so the same commit may appear twice. Pick a commit **containing** the draft, not the commit that removed it, and check the project folder at that commit:

```sh
commit='COMMIT_ID'
project='Salt Line'
git -C "$recovery/history" -c core.quotePath=false --literal-pathspecs \
  ls-tree -r --name-only "$commit" -- "$project"
```

Copy the whole project so its manifest, drafts and copies agree, then open it in a recovery instance of Tir. If a step fails, start again in a fresh directory. The recovery library has no backup remote.

```sh
mkdir -- "$recovery/Screenplays" &&
  git -C "$recovery/history" --literal-pathspecs archive --format=tar \
    --output="$recovery/project.tar" "$commit" -- "$project" &&
  tar --extract --keep-old-files --file="$recovery/project.tar" \
    --directory="$recovery/Screenplays" &&
  TIR_CONFIG_DIR="$recovery" XDG_DATA_HOME="$recovery/data" \
    XDG_CACHE_HOME="$recovery/cache" tir
```

Open the recovered project and select the draft; the `.tir` keeps details the Fountain copy may lose. In the recovery window choose **Export** → **Export Final Draft**; the file goes to `$recovery/Downloads`. In your normal window, **Projects** → **Import…** adds it as a new draft or project without overwriting anything. Keep the recovery directory until you've checked the imported draft.

## Known limits

- **Platform:** x86-64 NixOS only. Other systems are unverified; see [development setup](docs/development.md#setting-up-a-machine).
- **Exchange:** Fountain can lose formatting or structure. PDF follows Tir's layout but refuses unsupported characters and text that requires shaping, such as Arabic.
- **Backup and accessibility:** Backup was tested with local bare Git repositories and a private GitHub repository over SSH and HTTPS. Git Credential Manager is unverified. Screen-reader checks covered specific editor cues only.

See [known limits and verification gaps](docs/brief.md#known-limits-and-verification-gaps) for details.

## Development

Tir is TypeScript and ProseMirror in a Tauri 2 webview, with Rust for files, Git, dialogs and accessibility. Start with the [repository conventions](AGENTS.md) and [development setup](docs/development.md#setting-up-a-machine).

| Document | Covers |
| --- | --- |
| [Brief](docs/brief.md) | Product behaviour: the spec every change follows |
| [Architecture](docs/architecture.md) | Boundaries, file formats, write order and backup |
| [Design](docs/design.md) | Visual design system and project covers |
| [Development](docs/development.md) | Setup, test helpers, isolated native trials and CI |
| [Regression cases](docs/regression-cases.md) | Native checks to run in WebKitGTK |
| [Refactoring](docs/refactoring.md) | Baselines and rules for behaviour-preserving changes |
| [Findings](docs/findings.md) | Evidence on layout, formats, Git and WebKitGTK |

Tir is released under the [MIT License](LICENSE). The bundled [fonts](src/ui/fonts/) and [dictionary](src/ui/dictionary/) keep their own licences, whose notices are beside them.
