# Tir

Single-writer screenplay editor for x86-64 NixOS. TypeScript and ProseMirror in a Tauri 2 webview; Rust owns native operations.

- First run `gh run list --branch main --limit 1 --workflow checks.yml`; repeat for `nightly.yml` and `stable.yml`. Address [CI failures](docs/development.md#continuous-integration) first.
- Planned work: read [Status, rules and named task](docs/TASKS.md#status). Before refactoring, [capture baselines](docs/refactoring.md).
- Follow the [brief](docs/brief.md). Ask before changing writing, compatibility or recovery beyond the request. Show consequential changes to the [approved design](docs/redesign/README.md) first; choose placement yourself.
- [Architecture](docs/architecture.md): boundaries and write order. [Findings](docs/findings.md): layout, interchange, filesystem, Git and WebKit evidence.

## Setup and UI

From a trusted checkout on a [configured machine](docs/development.md#setting-up-a-machine): `mise trust && mise install && mise run install`.

Run `mise run dev` only in an [isolated trial](docs/development.md#isolated-native-trial). **Never test against the writer's library, settings, install profile or GitHub remote.** Use original fixtures and local bare repositories. Keep third-party scripts and calibration inputs out of Git.

Verify behaviour in [WebKitGTK](docs/development.md#desktop-ui-checks), including both depth-0 double-click positions for selection changes. Chromium and the study show composition only.

## Checks

From the root, run affected tests and callers' tests once ([test helpers](docs/development.md#test-helpers)). Don't time checks. Reproduce intermittent failures with a test.

| Scope | Command |
| --- | --- |
| TypeScript tests | `mise exec -- pnpm exec vitest run <files>` |
| Types and core isolation | `mise exec -- pnpm exec tsc -p tsconfig.json && mise exec -- pnpm exec tsc -p src/core/tsconfig.json` |
| Lint and format | `mise exec -- pnpm exec biome check <paths>` |
| Rust tests (see [lint and format](docs/development.md#rust)) | `nix develop --command cargo test --manifest-path src-tauri/Cargo.toml --locked -- <filters>` |
| Before committing cross-stack changes or milestone reviews | `mise run check` |

## Invariants

- Write only to the library and settings file, new exports in Downloads and temporary backup downloads beside the destination or current library. Never modify imports or overwrite exports.
- One engine breaks lines and pages for editor and PDF. No browser wrapping. Production `src/core/` excludes DOM, ProseMirror, Tauri, UI and Node dependencies.
- Preserve lockfiles and pnpm's supply-chain settings. Justify new dependencies. Commit `pnpm-lock.yaml` changes with `flake.nix`'s updated `pnpmDeps` hash and run `nix build --no-link .#tir`.

## Gotchas

- Use `innerWidth` for breakpoints that can add or remove window scrollbars. WebKitGTK [can oscillate across a media query](docs/findings.md#placement-and-text).
- Don't assume one modal: Delete draft can finish checking backup and open over the shortcut sheet. Test keys on the front dialog and [after Tab reaches the body](docs/findings.md#selection-and-input).
- Run [timeout-sensitive Rust tests](docs/development.md#rust) and the full check without competing checks or busy agents.
