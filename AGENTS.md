# Tir

Tir is a local desktop editor for one writer's feature-film spec screenplays on NixOS: a TypeScript and ProseMirror webview over a Rust Tauri 2 backend. Its features are finished; current work is behaviour-preserving refactoring, one seam per task, under the [refactoring rules](docs/refactoring.md). Ask before changing writing behaviour or documented compatibility and recovery guarantees beyond the request; show consequential visual changes before replacing an approved design.

## Read by task

| Need | Read only what's relevant |
| --- | --- |
| Next planned task | [Task list](docs/TASKS.md): Status, then the task |
| Writing behaviour, terminology, compatibility | [Product decisions](docs/brief.md) |
| Subsystem contracts, write ordering, code conventions | The section of [architecture](docs/architecture.md) for the files in hand |
| Setup, test helpers, native trials, editor measurement | [Development](docs/development.md) |
| Layout, interchange, filesystem, Git or WebKit evidence | [Technical findings](docs/findings.md) |
| Visual changes | Running app for behaviour; [approved references](docs/prototype/index.html) for composition |

## Checks

Run from the repository root. Tasks name these shorthands.

| Shorthand | Command |
| --- | --- |
| `vitest <files>` | `mise exec -- pnpm exec vitest run <files>` |
| `tsc` | `mise exec -- pnpm exec tsc -p tsconfig.json && mise exec -- pnpm exec tsc -p src/core/tsconfig.json` |
| `biome <paths>` | `mise exec -- pnpm exec biome check <paths>` |
| `cargo-test <filters>` | `nix develop --command cargo test --manifest-path src-tauri/Cargo.toml --locked -- <filters>` |
| `clippy` | `nix develop --command cargo clippy --manifest-path src-tauri/Cargo.toml --locked --all-targets -- -D warnings && nix develop --command cargo fmt --manifest-path src-tauri/Cargo.toml --check` |
| `check` | `mise run check`: all of the above on the whole tree, for milestone reviews and cross-stack changes |

`mise run fmt` applies Biome's safe fixes and `cargo fmt`.

GitHub runs the fast checks and the release build on each push to `main`, and `check` nightly ([CI](docs/development.md#continuous-integration)). Before starting work, check the latest run of each (`gh run list --branch main --limit 1 --workflow checks.yml`, then `nightly.yml` and `stable.yml`); a failed one comes before other open work.

## Invariants

- **Never test against the writer's library, settings, install profile or GitHub remote.** Use [isolated trials](docs/development.md#isolated-native-trial), original fixtures and local bare repositories. Keep third-party scripts and calibration inputs out of Git.
- Tir writes only to the library and its settings file, except for a new file chosen in the native Save dialog and, when opening a backup, its temporary download folders beside the destination or the current library. Imports are read-only; exports never overwrite.
- The layout engine owns script line and page breaks for both editor and PDF. No browser wrapping or separate print layout. Production `src/core/` has no DOM, ProseMirror, Tauri or Node dependencies.
- Preserve lockfiles and pnpm's supply-chain settings; justify any new dependency.
- A change to `pnpm-lock.yaml` updates `flake.nix` `pnpmDeps` `hash` in the same commit, checked with `nix build --no-link .#tir`: a stale hash fails the release build, which holds back `stable`, the branch that installs and the writer's system updates follow.

## Gotchas

- `backup::` tests allow 10 s per `wait_until` and some take 7 s on an idle machine, `github::tests::stops_a_request_that_outlasts_its_time` allows 0.9 s, and `git::dates` date queries give up after 2 s (`runner.rs` `QUICK`): run them, and the whole crate, with no other checks or busy subagents alongside.
- A reviewer subagent cleaning up its own `/tmp` scripts may delete yours: keep before/after baselines rebuildable from `git archive HEAD`, or tell the reviewer which folder to leave.
- Run `pnpm exec` from the repository root: inside a `/tmp` copy of the tree whose `node_modules` links to the repository's, it reinstalls the repository's `node_modules` against `/tmp/.pnpm-store`.
- The Fountain and Final Draft readers run in the draft-texts worker, so a value import added to a module they import (such as `src/core/import-report.ts`) ships in the worker too: compare `vite build`'s worker sizes before and after.
- A guard that looks unreachable may protect values an earlier run of Tir wrote, such as a conflict copy's identity: a differential check before removing it must generate those values too.
- Double-clicking below the last paragraph in WebKitGTK can leave a `TextSelection` at `doc.content.size`, depth 0 (`editor-harness.ts` `belowTheLastElement`), and in the left margin below it (aim at the last paragraph's box left + 40 px, since paragraph boxes span the paper's width) one at depth 0 between two elements (`betweenElementsBefore`). Include both when checking editor selection guards.

## Finish

Check the affected seam and its callers. Native effects need [isolated WebKitGTK checks](docs/development.md#desktop-ui-checks); Chromium covers composition only. Update the one doc whose contract, procedure or known limit changed.
