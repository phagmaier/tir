# Tir

Single-writer screenplay editor for x86-64 NixOS. TypeScript and ProseMirror in a Tauri 2 webview; Rust owns native operations.

- First run `for w in checks nightly stable; do gh run list --branch main --limit 1 --workflow "$w.yml"; done`. Address [CI failures](docs/development.md#continuous-integration) first.
- Planned work: read [Status, rules and named task](docs/TASKS.md#status). Before refactoring, [capture baselines](docs/refactoring.md).
- Follow the [brief](docs/brief.md). Ask before changing writing, compatibility or recovery beyond the request. Decide uncertain design and copy questions yourself, including [design changes](docs/redesign/README.md): take the option the brief best supports that risks no writing data, then record it in the commit body, the brief or design system, and your report.
- [Architecture](docs/architecture.md): boundaries and write order. [Findings](docs/findings.md): layout, interchange, filesystem, Git and WebKit evidence.

## Setup and UI

[Configure NixOS](docs/development.md#setting-up-a-machine), then `mise trust && mise install && mise run install` in a trusted checkout.

**Never test against the writer's library, settings, install profile or GitHub remote.** Run `mise run dev` only in an [isolated trial](docs/development.md#isolated-native-trial) with fresh settings, original fixtures and local bare remotes. Keep calibration and third-party scripts out of Git.

Verify [native cases](docs/redesign/functionality-checklist.md) in [WebKitGTK](docs/development.md#desktop-ui-checks), including both depth-0 double clicks for selection changes. Chromium and the study show composition only.

## Checks

From the root ([test helpers](docs/development.md#test-helpers)). Don't time checks. Reproduce intermittent failures with a test.

- Affected tests and callers: `mise exec -- pnpm exec vitest run <files>`
- Types and core isolation: `mise exec -- pnpm exec tsc -p tsconfig.json && mise exec -- pnpm exec tsc -p src/core/tsconfig.json`
- Lint and format: `mise exec -- pnpm exec biome check <paths>`; `mise run fmt` applies fixes to TypeScript and Rust
- Markdown links and headings: `mise run doc-links`
- [Rust](docs/development.md#rust): `nix develop --command cargo test --manifest-path src-tauri/Cargo.toml --locked -- <filters>`
- Before committing cross-stack changes or milestone reviews: `mise run check`. Run it and timeout-sensitive Rust tests alone.

## Invariants

- Write only to the library, settings file, new exports in Downloads and temporary backup downloads beside the destination or current library. Never modify imports or overwrite exports.
- One engine breaks lines and pages for editor and PDF. No browser wrapping. Production `src/core/` excludes DOM, ProseMirror, Tauri, UI and Node dependencies.
- Preserve lockfiles and pnpm supply-chain settings. Justify new dependencies. Commit `pnpm-lock.yaml` changes with `flake.nix`'s updated `pnpmDeps` hash; run `nix build --no-link .#tir`.

## Gotchas

- Use `innerWidth` where scrollbars can [reverse a breakpoint](docs/findings.md#placement-and-text).
- `controls.css` loads after most component styles (order in `app.css`): for a sheet imported before it, override its shared field rule in `controls.css`, not in the component's file.
- Scope study handlers to their panel or toolbar. `[data-icon=find]` also matches the Projects and Scenes filters.
- In native drivers, `blur()` during a Compose sequence leaves WebKit composing: every later `keydown` reports `isComposing` and Tir's shortcuts stop until another sequence ends. Run such steps last or in their own launch.
- Delete draft can open over Keyboard shortcuts after a backup check. Test the front dialog's keys [even after Tab reaches the body](docs/findings.md#selection-and-input).
