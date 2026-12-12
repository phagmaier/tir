# Tir

Local desktop screenplay editor for one writer on x86-64 NixOS. TypeScript and ProseMirror in a Tauri 2 webview; Rust owns native operations.

- Before work, run `gh run list --branch main --limit 1 --workflow checks.yml` and repeat for `nightly.yml` and `stable.yml`. Address [CI failures](docs/development.md#continuous-integration) first.
- For planned work, read [Status](docs/TASKS.md#status), then the named task. For refactors follow the [refactoring rules](docs/refactoring.md) **before editing**: some checks need a baseline.
- [Product decisions](docs/brief.md) define terms, behaviour and limits. Ask before changing writing behaviour, compatibility or recovery beyond the request. Show consequential visual changes before replacing an approved design.
- Read [architecture](docs/architecture.md) for subsystem boundaries, conventions and write order; [findings](docs/findings.md) for layout, interchange, filesystem, Git and WebKit evidence.

## Setup and UI

From the repository root on a [configured machine](docs/development.md#setting-up-a-machine): `mise trust` in a trusted checkout, then `mise install && mise run install`.

**Never test against the writer's library, settings, install profile or GitHub remote.** Run `mise run dev` only with [isolated settings and storage](docs/development.md#isolated-native-trial). Use original fixtures and local bare repositories. Keep third-party scripts and calibration inputs out of Git.

Use [WebKitGTK checks](docs/development.md#desktop-ui-checks) for native behaviour; Chromium and [approved references](docs/prototype/index.html) show composition only.

## Checks

Use the affected tests and their callers' tests, and run each check once. Don't time checks or repeat passing runs for confidence: fix an intermittent failure with a test that reproduces it. Task shorthands ([test helpers](docs/development.md#test-helpers)):

| Scope | Command from root |
| --- | --- |
| `vitest <files>` | `mise exec -- pnpm exec vitest run <files>` |
| `tsc` | `mise exec -- pnpm exec tsc -p tsconfig.json && mise exec -- pnpm exec tsc -p src/core/tsconfig.json` |
| `biome <paths>` | `mise exec -- pnpm exec biome check <paths>` |
| `cargo-test <filters>` | `nix develop --command cargo test --manifest-path src-tauri/Cargo.toml --locked -- <filters>` |
| `clippy` | `nix develop --command cargo clippy --manifest-path src-tauri/Cargo.toml --locked --all-targets -- -D warnings && nix develop --command cargo fmt --manifest-path src-tauri/Cargo.toml --check` |
| Full `check` before committing cross-stack changes or milestone reviews | `mise run check` |

## Invariants

- Write only to the library and settings file, except new exports chosen in the native Save dialog and temporary backup downloads beside the destination or current library. Imports are read-only; exports never overwrite.
- One layout engine breaks lines and pages for editor and PDF. No browser wrapping. Production `src/core/` excludes DOM, ProseMirror, Tauri, UI and Node dependencies.
- Preserve lockfiles and pnpm's supply-chain settings. Justify new dependencies. If `pnpm-lock.yaml` changes, update `flake.nix`'s `pnpmDeps` hash in the same commit and run `nix build --no-link .#tir`. A failed build blocks `stable` installs.

## Gotchas

- Run `backup::`, `github::tests::stops_a_request_that_outlasts_its_time`, `git::dates` and the whole crate without competing checks or busy agents: [tight timeouts](docs/development.md#rust).
- Run `pnpm exec` from the repository root, never from a temporary copy sharing `node_modules`: pnpm can reinstall the original tree's dependencies against the temporary store.
- For editor selection guards, check [both depth-0 double-click positions](docs/development.md#desktop-ui-checks).
