# Tir

Tir is a local desktop editor for feature-film spec screenplays, built for one writer on NixOS. Work on the requested change, not unrelated cleanup. Ask before changing the writing experience or data handling beyond the request; show consequential visual departures before replacing an approved design.

## Read by task

| Need | Read only what's relevant |
| --- | --- |
| Next planned task | `docs/TASKS.md` when present, starting at Status |
| Behaviour, product terms or compatibility limits | [Product brief](docs/brief.md) |
| Subsystem boundaries | Relevant section of [architecture](docs/architecture.md) |
| Setup, checks or running Tir | [Setup](docs/architecture.md#setting-up-a-machine), [focused checks](docs/architecture.md#running-and-checking), [isolated launch](docs/architecture.md#isolated-native-trial) |
| Prior layout, interchange, native or performance evidence | Relevant section of [technical findings](docs/findings.md) |
| Visual changes | Running app for current behaviour; [approved references](docs/prototype/index.html) for composition |

## Invariants

- **Never test against the writer's library, settings, install profile or GitHub remote.** Use [isolated trials](docs/architecture.md#isolated-native-trial), original fixtures and local bare repositories. Keep third-party scripts and calibration inputs out of Git.
- Tir writes only to the library and its settings file, except for a new file chosen in the native Save dialog and, when opening a backup, its temporary download folders beside the destination or the current library. Imports are read-only; exports never overwrite.
- The layout engine owns script line and page breaks for both editor and PDF. No browser wrapping or separate print layout. Production `src/core/` has no DOM, ProseMirror, Tauri or Node dependencies.
- Preserve lockfiles and pnpm's supply-chain settings; justify any new dependency.

## Finish

Use the smallest check that covers the change and its callers. Exercise native effects in [WebKitGTK](docs/architecture.md#desktop-ui-checks); label browser preview separately. Review meaningful changes against their done criteria and report evidence and remaining limits.

Update the canonical doc only when behaviour, a constraint, a procedure or a known gap changes. Commit verified in-scope work. Normal push to this branch's configured upstream is allowed; never force-push.
