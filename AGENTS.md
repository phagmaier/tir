# Tir

Single-writer screenplay editor for x86-64 NixOS. TypeScript and ProseMirror in a Tauri 2 webview; Rust owns native operations.

- Before work, run `gh run list --branch main --limit 1 --workflow checks.yml` and repeat for `nightly.yml` and `stable.yml`. Address [CI failures](docs/development.md#continuous-integration) first.
- For planned work, read [Status](docs/TASKS.md#status) and the rules below it, then the named task.
- [Product decisions](docs/brief.md) govern behaviour. Ask before changing writing, compatibility or recovery beyond the request. Show consequential visual changes before replacing an approved design; choose placement yourself.
- Read the relevant [architecture](docs/architecture.md) section for boundaries and write order, [findings](docs/findings.md) for layout, interchange, filesystem, Git or WebKit evidence. For refactors, [capture baselines before editing](docs/refactoring.md).

## Setup and UI

From the root of a trusted checkout on a [configured machine](docs/development.md#setting-up-a-machine): `mise trust`, then `mise install && mise run install`.

**Never test against the writer's library, settings, install profile or GitHub remote.** Run `mise run dev` only via an [isolated trial](docs/development.md#isolated-native-trial). Use original fixtures and local bare repositories. Keep third-party scripts and calibration inputs out of Git.

Check native behaviour in [WebKitGTK](docs/development.md#desktop-ui-checks), including both depth-0 double-click positions for selection changes. Chromium and the [redesign study](docs/redesign/review.html) show composition only.

## Checks

Run affected tests and callers' tests once from the root ([test helpers](docs/development.md#test-helpers)). Don't time checks. Reproduce intermittent failures with a test.

| Scope | Command |
| --- | --- |
| TypeScript tests | `mise exec -- pnpm exec vitest run <files>` |
| Types and core isolation | `mise exec -- pnpm exec tsc -p tsconfig.json && mise exec -- pnpm exec tsc -p src/core/tsconfig.json` |
| Lint and format | `mise exec -- pnpm exec biome check <paths>` |
| Rust tests | `nix develop --command cargo test --manifest-path src-tauri/Cargo.toml --locked -- <filters>` |
| Rust lint and format | `nix develop --command cargo clippy --manifest-path src-tauri/Cargo.toml --locked --all-targets -- -D warnings && nix develop --command cargo fmt --manifest-path src-tauri/Cargo.toml --check` |
| Before committing cross-stack changes or milestone reviews | `mise run check` |

## Invariants

- Write only to the library and settings file, except new exports in the Downloads folder and temporary backup downloads beside the destination or current library. Imports are read-only; exports never overwrite.
- One layout engine breaks lines and pages for editor and PDF. No browser wrapping. Production `src/core/` excludes DOM, ProseMirror, Tauri, UI and Node dependencies.
- Preserve lockfiles and pnpm's supply-chain settings. Justify new dependencies. If `pnpm-lock.yaml` changes, update `flake.nix`'s `pnpmDeps` hash in the same commit and run `nix build --no-link .#tir`. A failed build blocks `stable` installs.

## Gotchas

- Use `innerWidth` for breakpoints that can add or remove window scrollbars. WebKitGTK [can oscillate across a media query](docs/findings.md#placement-and-text).
- Run [timeout-sensitive Rust tests](docs/development.md#rust) and the full check without competing checks or busy agents.
- Never run `pnpm exec` in a temporary copy sharing `node_modules`: it can reinstall the original tree's dependencies against the temporary store.
