# Tir

Tir is a local-first desktop screenwriting app for feature films, built for one writer on NixOS. Write directly on paginated screenplay pages rather than in markup. Keep independent drafts of each project, navigate by scene, and use autocomplete, find and replace, formatting and spelling checks, or focus mode while writing.

## Install

The Nix package targets **x86-64 NixOS**. With `nix-command` and flakes enabled, run from the Tir source checkout:

```sh
nix profile add .#tir
```

Open **Tir** from the desktop launcher or run `tir`. No development toolchain is needed to launch the installed app. To upgrade, update the checkout and run `nix profile upgrade tir`.

## Your scripts

- Tir saves automatically to `~/Screenplays` by default. Each draft has a `.tir` file and a readable Fountain copy. Use the draft menu to fork an independent copy.
- Import Fountain or Final Draft (`.fdx`) without changing the original. Export new Fountain, FDX or PDF files. PDF follows Tir's page layout; exact Final Draft pagination and editing Tir's FDX exports in Final Draft itself have not been verified. PDF export refuses text it cannot faithfully print, including right-to-left and other shaping-dependent text.
- Optional backup uses a private GitHub repository and your existing Git login. Saving works offline. Tir brings in changes from your other machine by itself, and when both machines changed the same draft it keeps both versions. [Recover a draft into a separate library](docs/architecture.md#recover-a-draft-from-backup-history) if you need an older backed-up version.

Press **Ctrl+/** in the editor to see the keyboard shortcuts.

## Development

Start with [AGENTS.md](AGENTS.md) for repo conventions, [Working here](docs/architecture.md#working-here) for setup and isolated trials, and [known limits](docs/brief.md#known-limits-and-verification-gaps) for outstanding verification. Bundled font and dictionary notices are in [`src/ui/fonts/`](src/ui/fonts/) and [`src/ui/dictionary/`](src/ui/dictionary/).
