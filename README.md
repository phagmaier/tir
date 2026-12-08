# Tir

Tir is a local-first desktop editor for feature-film spec screenplays, built for one writer on NixOS. Write directly on formatted pages, keep independent drafts in one project, and export PDFs with the editor's line and page breaks.

[Install](#install) · [Start writing](#start-writing) · [Known limits](#known-limits) · [Development](#development)

![Tir’s dark-paper editor with a sample screenplay, scene list, draft selector, and formatting toolbar.](docs/tir-editor.png)

## Install

**System requirements:** x86-64 NixOS, a graphical desktop session, and Nix with `nix-command` and `flakes` enabled. You don’t need to set up a separate Node or Rust toolchain.

Install from the latest source on `main`:

```sh
nix profile add 'github:phagmaier/tir/main#tir'
```

Open **Tir** from your desktop launcher or run `tir`. To update, run `nix profile upgrade tir`. Nix may need to download dependencies and build Tir; there’s no prebuilt download from GitHub Releases.

If you installed from a local checkout with `nix profile add .#tir`, update that checkout before upgrading.

## Start writing

1. In **Projects**, choose **New project** or **Import…** (Fountain or FDX). **Ctrl+O** returns to Projects.
2. Use **Enter** and **Tab** to move between screenplay elements, the scene list to jump, and **Ctrl+/** to see shortcuts. **Scene focus** shows only the current scene without changing pagination or what gets saved.
3. Open the draft menu next to the project name to fork the draft, including its title page, or export to PDF, FDX or Fountain. Exports never overwrite.

### Where your scripts live

Tir autosaves in `~/Screenplays` by default. Each draft has a `.tir` file (the working draft) and a generated `.fountain` copy you can read without Tir. No account or connection is needed to write.

To enable optional backup, open the backup indicator in the status bar and connect a **private GitHub repository** using your existing Git credentials. **Saved** means the draft is on this machine; **Backed up** means it has reached GitHub. If both machines change the same draft offline, Tir keeps both versions instead of trying to merge the text. See [how to recover an older draft into a separate library](docs/architecture.md#recover-a-draft-from-backup-history).

On another machine, paste the address of the same private backup, choose **Check and connect**, then **Review backup…**. Tir shows the repository and library folder before it restarts. If your current library already holds work, choose a separate empty folder; Tir leaves the original library where it is. To return to it, set `library` in the [settings file](docs/architecture.md#settings) while Tir is closed.

## Known limits

- **Platform:** x86-64 NixOS. Other systems are unverified; see [development setup](docs/architecture.md#working-here).
- **Exchange:** Desktop Final Draft editing and exact pagination are unverified. Fountain can lose formatting or structure. PDF follows Tir's layout but refuses unsupported characters and text that requires shaping.
- **Backup and accessibility:** Sync was tested with local bare Git repositories, not authenticated GitHub. Native screen-reader checks covered specific editor cues only.

See [known limits and verification gaps](docs/brief.md#known-limits-and-verification-gaps) for details.

## Development

Start with the [repository conventions](AGENTS.md) and [development setup](docs/architecture.md#working-here). Bundled [font](src/ui/fonts/) and [dictionary](src/ui/dictionary/) notices are in the source tree. There is no repository-wide license for Tir itself; check with the author before redistributing a port.
