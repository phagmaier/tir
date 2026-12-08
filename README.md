# Tir

**Write the screenplay, not the markup.** Tir is a local-first desktop editor for feature-film screenplays. Write directly on formatted pages, keep independent drafts in the same project, and export a PDF with the same line and page breaks you saw while writing.

I built Tir as my personal screenwriting app for NixOS. It’s designed for one writer working offline, with optional backup and sync between their own machines.

[Install](#install) · [Start writing](#start-writing) · [Known limits](#known-limits) · [Try another system](#try-another-system)

![Tir’s dark-paper editor with a sample screenplay, scene list, draft selector, and formatting toolbar.](docs/tir-editor.png)

## Why write in Tir?

- **See the script as you write it.** Tir formats scene headings, action, cues, and dialogue on the page. Use white or dark paper, hide the controls in focus mode, and edit the title page separately.
- **Stay in the draft.** Jump straight to a scene, find and replace text, or let autocomplete pick up characters and locations from the script. Formatting and US English spelling checks flag potential mistakes without changing the text.
- **Try a different direction without losing the old one.** Fork a draft, including its title page, and keep writing in the new copy. Neither draft changes the other.
- **Bring a script in or send it out.** Import Fountain or Final Draft (`.fdx`). Export PDF for a fixed-layout read, FDX for editable exchange, or Fountain for plain text with headings, cues, transitions and shots capitalized as printed. Fountain exports use `@` and `!` where needed to distinguish Character cues and Action. Imports leave the original file alone; exports never overwrite an existing file.

## Install

**System requirements:** x86-64 NixOS, a graphical desktop session, and Nix with `nix-command` and `flakes` enabled. You don’t need to set up a separate Node or Rust toolchain.

Install from the latest source on `main`:

```sh
nix profile add 'github:phagmaier/tir/main#tir'
```

Open **Tir** from your desktop launcher or run `tir`. To update, run `nix profile upgrade tir`. Nix may need to download dependencies and build Tir; there’s no prebuilt download from GitHub Releases.

If you installed from a local checkout with `nix profile add .#tir`, update that checkout before upgrading.

## Start writing

1. In **Projects**, choose **New project** to start fresh or **Import…** to bring in an existing script. Press **Ctrl+O** to get back to Projects from the editor.
2. Write on the page. Use **Enter** and **Tab** to move between screenplay elements, the scene list to jump around, and **Ctrl+/** to see the shortcuts. Drag a text selection across pages and press **Ctrl+C** to copy it as Fountain for other apps.
3. Open the draft menu next to the project name to **Fork this draft…** or export a copy.

Use **Scene focus** in the top bar to edit only the scene at the caret without changing its pagination. Use the same button to show the full script again. Saving and exporting still include every scene.

Type `(CONT’D)` on a Character cue if you want it after intervening action. Tir adds continuation marks automatically only when one speech splits across pages.

### Where your scripts live

Tir autosaves in `~/Screenplays` by default. Each draft has a `.tir` file (the working draft) and a generated `.fountain` copy you can read without Tir. No account or connection is needed to write.

To enable optional backup, open the backup indicator in the status bar and connect a **private GitHub repository** using your existing Git credentials. **Saved** means the draft is on this machine; **Backed up** means it has reached GitHub. If both machines change the same draft offline, Tir keeps both versions instead of trying to merge the text. See [how to recover an older draft into a separate library](docs/architecture.md#recover-a-draft-from-backup-history).

On another machine, paste the address of the same private backup, choose **Check and connect**, then **Review backup…**. Tir shows the repository and library folder before it restarts. If your current library already holds work, choose a separate empty folder; Tir leaves the original library where it is. To return to it, set `library` in the [settings file](docs/architecture.md#settings) while Tir is closed.

## Known limits

- **Platform:** The current package targets x86-64 NixOS. Other Linux distributions, Windows, macOS, and ARM are unverified.
- **Screenplay workflow:** Tir is for feature-film spec scripts, not production revisions, locked pages, outlining, or live collaboration.
- **File exchange:** FDX import and export are implemented, but opening and editing Tir’s exports in desktop Final Draft and matching its exact page breaks are unverified. Fountain can lose formatting or structure; check the result before relying on it. Tir’s PDF follows its own editor layout, but refuses right-to-left or other shaping-dependent text and unsupported characters rather than printing them incorrectly.
- **Backup and accessibility:** Sync has been exercised with isolated local Git repositories; live authenticated GitHub backup and Git Credential Manager are unverified. Native screen-reader checks were limited to specific editor cues, not a full accessibility audit.

See [known limits and verification gaps](docs/brief.md#known-limits-and-verification-gaps) for more detail, including desktop and filesystem coverage.

## Try another system

A port is an experiment, not a supported install. If you want to try Tir on your machine, give a coding agent this prompt and replace the bracketed details:

<details>
<summary>Copy a porting prompt</summary>

```text
Help me run Tir (https://github.com/phagmaier/tir) locally on
[OS/distribution and version], [CPU architecture].

Read AGENTS.md and the “Working here” section of docs/architecture.md first.
Check the requirements for the target platform’s Tauri webview and Rust
toolchain. Try the existing package first if it fits; otherwise make the
smallest build, packaging, or native integration changes needed. Keep the
existing NixOS build working. Do not change pagination, file formats,
or save and recovery guarantees just to make the port launch.

Use disposable settings and a new temporary library. Do not touch real
screenplays, settings, install profiles, or GitHub repositories. On the
target desktop, create or import a sample, edit and save it, close and
reopen it, and check that exported PDF pages match the editor’s breaks.
If you test backup, use a local bare Git repository. Ask before installing
system dependencies or publishing anything.

Report exact build and run steps, what passed on the target machine,
and what remains unverified. A successful build alone is not a working port.
```

</details>

## Development

Start with the [repository conventions](AGENTS.md) and [development setup](docs/architecture.md#working-here). Bundled [font](src/ui/fonts/) and [dictionary](src/ui/dictionary/) notices are in the source tree. There is no repository-wide license for Tir itself; check with the author before redistributing a port.
