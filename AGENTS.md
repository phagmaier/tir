# Tir

Tir is a local desktop editor for one writer's feature-film spec screenplays on NixOS. For refactors, isolate one seam and preserve writing behaviour, document compatibility and recovery guarantees. Ask before changing any of those beyond the request; show consequential visual changes before replacing an approved design.

## Read by task

| Need | Read only what's relevant |
| --- | --- |
| Next planned task | [Task list](docs/TASKS.md), starting at Status; every task follows the [refactoring rules](docs/refactoring.md) |
| Writing behaviour, terminology, compatibility | [Product decisions](docs/brief.md) |
| Subsystem boundaries | Relevant section of [architecture](docs/architecture.md) |
| Setup, focused checks, safe native launch | [Working here](docs/architecture.md#working-here) |
| Layout, interchange, filesystem or WebKit gotchas | [Technical findings](docs/findings.md) |
| Visual changes | Running app for behaviour; [approved references](docs/prototype/index.html) for composition |

## Invariants

- **Never test against the writer's library, settings, install profile or GitHub remote.** Use [isolated trials](docs/architecture.md#isolated-native-trial), original fixtures and local bare repositories. Keep third-party scripts and calibration inputs out of Git.
- Tir writes only to the library and its settings file, except for a new file chosen in the native Save dialog and, when opening a backup, its temporary download folders beside the destination or the current library. Imports are read-only; exports never overwrite.
- The layout engine owns script line and page breaks for both editor and PDF. No browser wrapping or separate print layout. Production `src/core/` has no DOM, ProseMirror, Tauri or Node dependencies.
- Preserve lockfiles and pnpm's supply-chain settings; justify any new dependency.

## Finish

Check the affected seam and its callers. Use [isolated WebKitGTK checks](docs/architecture.md#desktop-ui-checks) for native effects; Chromium covers composition only.

Update the one doc whose contract, procedure or known limit changed. Commit verified work; never force-push.
