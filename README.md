# Tir

Tir is a local-first desktop editor for feature-film spec screenplays, built for one writer on NixOS. Write directly on formatted pages, keep independent drafts in one project, and export PDFs with the editor's line and page breaks.

[Install](#install) · [Start writing](#start-writing) · [Known limits](#known-limits) · [Development](#development)

![Tir in its dark theme: a sample screenplay on the page with the scene list beside it, the draft, formatting and Export controls in the header, and zoom, page, save status and the element picker in the status bar.](docs/tir-editor.png)

## Install

**System requirements:** x86-64 NixOS, a graphical desktop session, and Nix with `nix-command` and `flakes` enabled. You don’t need to set up a separate Node or Rust toolchain.

Install from the `stable` branch. It advances when the TypeScript checks and Nix release build pass on `main`. Rust tests run separately in [Nightly](docs/development.md#continuous-integration).

```sh
nix profile add 'github:phagmaier/tir/stable#tir'
```

Open **Tir** from your desktop launcher or run `tir`. To update, run `nix profile upgrade tir`. Nix may need to download dependencies and build Tir; there’s no prebuilt download from GitHub Releases.

`main` is development: its newest commit may not have passed its checks yet. An install from `main` keeps following `main`; to switch, run `nix profile remove tir`, then add it from `stable`.

If you installed from a local checkout with `nix profile add .#tir`, update that checkout before upgrading.

## Start writing

1. In **Projects**, choose **New project** or **Import…** (Fountain or FDX). **Ctrl+O** returns to Projects. Type part of a name in **Filter projects** to narrow the list. **Escape** clears the filter. Each draft reopens where you left it on this machine, even after Tir restarts.
2. Use **Enter** and **Tab** to move between screenplay elements or pick one at the bottom right, **Scenes** to navigate the script or open its title page, and **Ctrl+/** to see shortcuts. Type in the field above the scene list to show only the scenes whose headings contain every word, such as `kitchen night`; **Escape** clears it. **Ctrl+Shift+G** goes to a scene by its number, and **Alt+↑** and **Alt+↓** to the previous and next scene, with the list open or closed. **Alt+←** goes back to where you were before the latest jump to a scene, page or speech, and again for each earlier one. In a narrow window the scene list opens over the page and closes after a jump. Widen the window to restore your sidebar preference. **Ctrl+Shift+T** turns typewriter scrolling on or off: as you write, the line you're on stays in the middle of the window. **Ctrl+Shift+R** or the **Reading mode** button at the top right opens reading mode, where you can select, copy, find and jump but nothing changes the script, the spelling and formatting marks hide, and **Page Down**, **Space**, **Page Up**, **Home** and **End** turn whole pages; **Escape**, **Back to writing**, **Ctrl+Shift+R** or that button returns you to where you were writing.
3. To try a rewrite, open the draft menu next to the project name and choose **Duplicate draft…**. Name the copy and choose **Duplicate**. Tir opens the copy, title page included. Edits to one draft won’t affect the other. The same menu lists **Earlier versions**. To see what changed between two drafts, choose **Compare with** and the other draft. Tir lists additions, removals, edits and moved scenes without switching drafts. **Ambiguous match** shows all the possible scenes so you can judge for yourself. **Escape** returns to your draft.
4. Choose **Export** at the top right for a PDF, Final Draft (FDX) or Fountain file. A PDF can carry the full title page, its title alone or no title page; its options warn you if the title is blank, a credit such as “Written by” has no writer or text on the title page overlaps, count the script’s formatting findings, and still let you export. Choose a warning to go to the field or finding it names. If the PDF can’t print something, Tir lists what to change and exports nothing; choose an item to go to it. Exports go to your Downloads folder, named after the project: `Salt-Line.pdf`, then `Salt-Line_2.pdf`. They never overwrite, and the highest number is the newest. Choose **Show in folder** in the toast, or later in the Export menu, to see the file in your file manager.

Drag the right edge of **Scenes** to resize it beside the page. **Escape** cancels a drag. Or **Tab** past the list and use **←** and **→**, **Home** or **End**. Double-click the edge or press **Enter** to reset it. Tir remembers the width on this machine. In a narrow window Scenes opens over the page instead, without the handle.

To move a scene, right-click its row in **Scenes** or focus it and press **Shift+F10**. Choose the scene it should come before or **End of script**, then **Move**. The numbers are the ones before the move, even if you filtered the list. **Escape** cancels. **Ctrl+Z** undoes the whole move.

To come back to a place, put the caret on a word or select a passage and press **Ctrl+Shift+B**. To leave a private note, select text, press **Ctrl+Shift+M**, write the note and choose **Save note** or press **Ctrl+Enter**. Put the caret in the passage and press **Ctrl+Shift+M** again to read or edit it.

Open **Bookmarks and notes** after **Dialogue** in **Scenes**. Choose a passage to go there, **Edit note…** to change a note, or **×** to remove a bookmark or note. If you delete or type over a whole passage, its note stays here with the deleted text. Select new text and choose **Attach to selection** to put it back.

Bookmarks and notes never print or export. They’re saved in the draft, so your backup, other computers and earlier versions have them too.

To hear the script, press **Ctrl+Shift+L**. Tir reads it aloud from the start of the caret’s element, or in reading mode from the selection or the first line in view, without page numbers, `(MORE)` or your notes. **Ctrl+Shift+L** again pauses and resumes. **Escape**, or **Stop** in the bar above the status bar, stops it. You can keep writing meanwhile. The voices are your computer’s own: nothing goes online.

To read one character’s lines, open **Scenes**, choose **Dialogue** and pick a speaker. The list shows each speech in order with its scene and page. Turn on **Context** to see the surrounding exchange. Choose a speech to jump to its cue. **Alt+←** takes the script back; cycle with **F6** or reopen the sidebar to return to the marked speech. **Escape** in the list goes back to the speakers. Switch drafts to read the same character in another draft.

Choose the percentage at the bottom left for **100%**, **Fit width** or **Fit page**. A fit follows the window as you resize it. Minus and plus switch to a fixed zoom, one step down or up from the percentage shown. Tir remembers your choice without changing what prints. The same menu's **Interface text** makes the bars, menus, panels and Projects **Large** or **Larger** without changing the page; choose **Standard** to return.

To edit the title page, open **Scenes** and choose **Title page**. **Tab** through the fields and once more to scroll the print preview with the keyboard. **Escape** or **Back to script** returns you to where you were writing.

### Where your scripts live

Tir autosaves in `~/Screenplays` by default. Each draft has a `.tir` file (the working draft) and a generated `.fountain` copy you can read without Tir. Don’t edit the copy in place: Tir replaces it when saving or opening the draft. No account or connection is needed to write.

For optional backup, create an **empty private GitHub repository**. Open the backup indicator in the status bar or at the top of **Projects**, choose **Connect a repository…**, paste the SSH or HTTPS clone URL and choose **Check and connect**. Tir uses your existing Git credentials.

If changes arrive while you’re writing, choose **Load** when you’re ready. You can keep using Find and Replace while the update waits. From the Find field, **F6** goes to **Load** without loading it. If the message doesn’t fit, press **Shift+Tab** from **Load** to scroll it with the arrow keys, Page Up, Page Down, Home or End. **Esc** returns to the script.

The status reads **Saved** when the draft is on this machine. Its cloud shows a check once the work has also reached GitHub and a clock while a backup is still to come; **Saved locally** means no repository is connected. A backup problem shows in amber, and a draft Tir could not save in red as **Not saved**. Point at the status, or open it, for both in full. If two machines make different edits to the same draft offline, Tir keeps both versions instead of trying to merge the text. See [how to recover an older draft](#recover-an-older-draft).

On another machine, connect to the same repository. Once Tir finds your backup, choose **Review backup…**. If your current library already holds work, choose a separate empty folder; Tir leaves the original library where it is. Check the repository and library folder before choosing **Open and restart**. To return to the original library, set `library` to its path in the [settings file](docs/architecture.md#settings) while Tir is closed.

### Recover an older draft

Open the draft menu, choose **Earlier versions**, then choose a version to see it read-only. Tir records saved edits after a few quiet minutes and when you close it. To work from a version, choose **Restore as new draft…**, name the new draft and choose **Restore**. Tir saves the draft you were in, then opens the version, title page included, as a new draft beside it. The original keeps its edits and its earlier versions.

For anything beyond that, such as a version Tir doesn't list or a deleted draft, recover into a separate library, not the working one, using the private backup's clone URL. A version that never reached backup cannot be recovered this way.

```sh
backup_url='git@github.com:OWNER/REPOSITORY.git'
recovery=$(mktemp -d "$HOME/tir-recovery.XXXXXXXX") &&
  git clone --no-checkout -- "$backup_url" "$recovery/history" &&
  git -C "$recovery/history" -c core.quotePath=false log --all --full-history \
    --diff-merges=separate --root --name-status -- '*.tir'
```

The log shows both sides of a merge, so the same commit may appear twice. Pick a commit **containing** the draft, not the commit that removed it. Use the project folder at that commit; verify its draft path before extracting.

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

Open the recovered project and select the draft in Tir; the `.tir` keeps details the Fountain copy may lose. In the recovery window, choose **Export** → **Export Final Draft**; with these settings the file goes to `$recovery/Downloads`. In the normal window, use **Projects** → **Import…** to add the FDX file as a new draft or project without overwriting anything. Keep the recovery directory until you’ve checked the imported draft.

## Known limits

- **Platform:** x86-64 NixOS. Other systems are unverified; see [development setup](docs/development.md#setting-up-a-machine).
- **Exchange:** Fountain can lose formatting or structure. PDF follows Tir's layout but refuses unsupported characters and text that requires shaping.
- **Backup and accessibility:** Backup was tested with local bare Git repositories and a disposable private GitHub repository over SSH and HTTPS. Git Credential Manager is unverified. Native screen-reader checks covered specific editor cues only.

See [known limits and verification gaps](docs/brief.md#known-limits-and-verification-gaps) for details.

## Development

Start with the [repository conventions](AGENTS.md) and [development setup](docs/development.md#setting-up-a-machine). Tir is released under the [MIT License](LICENSE). The bundled [fonts](src/ui/fonts/) and [dictionary](src/ui/dictionary/) keep their own licences, whose notices are beside them.
