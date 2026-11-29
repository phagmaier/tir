# Tir

Personal desktop screenwriting for one feature-film writer on NixOS. The writer directs development. The app is in maintenance: work on the requested fix, refinement or feature, not a standing build plan.

## Before changing anything

Read only the relevant sections:

| When | Read |
| --- | --- |
| Changing behaviour or terminology | [Product decisions](docs/brief.md), including [known limits and verification gaps](docs/brief.md#known-limits-and-verification-gaps) |
| Working across a subsystem or running a command | [Architecture](docs/architecture.md) and [Working here](docs/architecture.md#working-here) |
| Changing compatibility, layout, native integration or performance | [Technical findings](docs/findings.md) for evidence and failed approaches |
| Changing the look | [Visual references](docs/prototype/index.html); use the running app for current behaviour |

Use the product's terms: library, project, draft, active draft, fork, element, saved and backed up. Keep settled product decisions unless the writer changes them. Decide routine technical details from the code; ask about trade-offs that change the writing experience or data handling. Show consequential visual departures before replacing an approved design. Use codebase-memory for cross-file structure and impact, and Context7 before adding or debugging library, framework or CLI calls.

## Invariants

- **Never test against the real library, settings, install profile or GitHub repository.** Use [isolated native trials](docs/architecture.md#isolated-native-trial), temporary test data and local bare Git repositories. Do not put other people's scripts in Git; keep calibration PDFs and sample FDX files in ignored locations. Test fixtures are original.
- **Tir writes only in the library and its own settings file**, apart from creating a new file through the native Save dialog. Imports are read-only and exports never replace anything. Preserve those boundaries across the webview and Rust.
- **The layout engine owns all script line and page breaks.** No browser wrapping or separate print layout. Keep `src/core/` independent of DOM, ProseMirror, Tauri and Node in production.
- Keep lockfiles and pnpm's supply-chain settings. Explain any new dependency in the handoff.

## Finish the change

Check the changed behaviour and callers with the smallest relevant test or static check. For native UI effects, [exercise the changed flow in WebKitGTK](docs/architecture.md#desktop-ui-checks); distinguish browser preview and native evidence. Review meaningful changes with the adopted `code-review` method (`user-code-review` in Claude Code). Report checks and remaining limits, not just that work is done.

Update docs only when a decision, durable constraint, maintenance procedure or known gap changes. Put implementation detail in code and tests. Replace stale text rather than adding a task log; Git holds prior plans, prototypes and evidence.

## Commits and pushes

Agents may commit verified, in-scope work and push normally to the current Tir branch's configured upstream. Neither is required. Preserve others' staged work and exclude unrelated edits, credentials, private scripts and real settings. No force or unrelated commits. If no upstream is configured or a normal push is rejected, leave the commit local and say why.
