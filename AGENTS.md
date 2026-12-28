# Tir

Single-writer screenplay editor for x86-64 NixOS. TypeScript and ProseMirror in a Tauri 2 webview; Rust owns native operations. Work is planned only while `docs/TASKS.md` exists: start from its Status.

- First run `for w in checks nightly stable; do gh run list --branch main --limit 1 --workflow "$w.yml"; done`. Address [CI failures](docs/development.md#continuous-integration) first. If `git status -sb` shows unpushed commits, CI hasn't checked them.
- The docs are long: read the sections your task links or changes, not whole files. A paragraph is one line, so review doc edits with `git diff --word-diff=porcelain -U0 -- docs | grep '^[-+@]'`.
- The [brief](docs/brief.md) is the behaviour spec. Ask before changing writing, compatibility or recovery beyond the request. Decide uncertain design and copy questions yourself, including [design changes](docs/design.md): take the option the brief best supports that risks no writing data, then record it in the commit body, the brief or design doc, and your report.
- [Architecture](docs/architecture.md): boundaries and write order. [Findings](docs/findings.md): layout, interchange, filesystem, Git and WebKit evidence. Before refactoring, [capture baselines](docs/refactoring.md).
- New work: describe the target behaviour in a `## Planned changes` section of the brief and plan tasks in `docs/TASKS.md`, numbering on from its highest task and milestone or, when it is gone, the highest in `git log`. When everything ships, fold the behaviour into the brief and delete both. The [README](README.md) is the user manual: update it with every user-visible change.

## Setup and UI

[Configure NixOS](docs/development.md#setting-up-a-machine), then `mise trust && mise install && mise run install` in a trusted checkout.

**Never test against the writer's library, settings, install profile or GitHub remote.** Run `mise run dev` only in an [isolated trial](docs/development.md#isolated-native-trial) with fresh settings, original fixtures and local bare remotes; it and every debug build refuse to start without `TIR_CONFIG_DIR`, but an installed or release build doesn't. Keep calibration and third-party scripts out of Git.

For interface changes follow [Changing the UI](docs/development.md#changing-the-ui). Verify [native cases](docs/regression-cases.md) in [WebKitGTK](docs/development.md#desktop-ui-checks), including both depth-0 double clicks for selection changes. Chromium shows composition only.

## Checks

From the root ([test helpers](docs/development.md#test-helpers)). Don't time checks. Reproduce intermittent failures with a test.

- Affected tests and callers: `mise exec -- pnpm exec vitest run <files>`
- Types and core isolation: `mise exec -- pnpm exec tsc -p tsconfig.json && mise exec -- pnpm exec tsc -p src/core/tsconfig.json`
- Lint and format: `mise exec -- pnpm exec biome check <paths>`; `mise run fmt` applies fixes to TypeScript and Rust
- Markdown links and headings: `mise run doc-links`
- [Rust](docs/development.md#rust): `nix develop --command cargo test --manifest-path src-tauri/Cargo.toml --locked -- <filters>`
- Before committing cross-stack changes or a review's fixes: `mise run check`. Run it and timeout-sensitive Rust tests alone.
- Push finished work to `main`. When its checks pass, `stable` follows and installs update from it.

## Invariants

- Write only to the library, settings file, new exports in Downloads and temporary backup downloads beside the destination or current library. Never modify imports or overwrite exports.
- One engine breaks lines and pages for editor and PDF. No browser wrapping. Production `src/core/` excludes DOM, ProseMirror, Tauri, UI and Node dependencies.
- Preserve lockfiles and pnpm supply-chain settings. Justify new dependencies. Commit `pnpm-lock.yaml` changes with `flake.nix`'s updated `pnpmDeps` hash; run `nix build --no-link .#tir`.

## Gotchas

- Use `innerWidth` where scrollbars can [reverse a breakpoint](docs/findings.md#placement-and-text).
- `controls.css` loads after most component styles (order in `app.css`): for a sheet imported before it, override its shared field rule in `controls.css`, not in the component's file.
- In native drivers, `blur()` during a Compose sequence leaves WebKit composing: every later `keydown` reports `isComposing` and Tir's shortcuts stop until another sequence ends. Run such steps last or in their own launch.
- Delete draft can open over Keyboard shortcuts after a backup check. Test the front dialog's keys [even after Tab reaches the body](docs/findings.md#selection-and-input).
