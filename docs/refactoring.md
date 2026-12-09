# Refactoring Tir

Tir's features are finished. This phase improves architecture, code quality and tests one chunk at a time while the writer keeps using it. Open work is in [TASKS.md](TASKS.md); this file holds the rules every refactor session follows.

## What must not change

- Writing behaviour, visible copy, keys, focus and Escape order, and the look. [Product decisions](brief.md) govern all of them.
- Layout output: line and page breaks in the editor and the PDF.
- On-disk formats and names: `.tir`, `project.json`, settings, the shape of backup history, journals, and the temporary, staging and cleanup names that recovery recognises.
- Write ordering that crash safety depends on, and every refusal. See the relevant [architecture](architecture.md) section.

Refactors preserve behaviour. An existing test may be moved, renamed, built from shared builders, or changed to assert an observable result instead of an internal detail for the same case. Any other change to a test's expectation means behaviour changed: stop and reconsider.

The commands, arguments, results and error types between the webview and Rust may change, as long as both sides migrate in the same commit and nothing visible changes. Make a clean cutover with no shims, aliases or re-exports. Add no dependencies.

## Session shape

1. Read the task, this file and the architecture section for its files. The seeded findings come from a read-only survey at `c4725d3`. Line numbers drift, so find code by symbol. Verify each finding before acting on it. Drop one that is wrong or not worth the churn, and say so in the commit.
2. Read every file in the task's scope for the smells below, and fix those within scope. Findings are a starting point, not the limit.
3. Before moving behaviour that no test covers, add a behaviour test against the current code, using the tdd skill. It must pass before the refactor and after it. Because it passes from the start, break the behaviour once in a copy of the file and see the test fail; do the same for each test a comment becomes, and for each existing test you rewrite, such as one that loses a test hook. A format Tir writes and later reads back is pinned only by a test that spells out its bytes; a round trip through one build proves nothing.
4. Change in small steps, with a clean cutover. Leave every file the task is about fully converted, comments included (see [Comments](#comments)).
5. Run the task's checks, plus the performance and native checks below when they apply.
6. Record what you leave behind. Improvements outside the task become new tasks in the matching milestone, using the next unused ID. Suspected bugs become tasks in the bug milestone, with evidence; never fix them in a refactor commit.

## What to look for

- A module with several responsibilities; split it along a seam a caller already uses.
- The same rule or helper written twice; keep one, in the lowest layer that may own it. Rules that are DOM-free belong in `src/core/`.
- Long functions, deep nesting, boolean or optional parameters that select behaviour, positional parameter lists, magic numbers, stringly typed state, and unnamed tuples.
- Dead code, unused exports, exports used only by tests, and test hooks in production code.
- Inconsistent conventions across neighbouring files: error handling, naming and module shape.
- Defensive code for states that cannot occur, and errors silently swallowed (`.ok()`, `unwrap_or(false)`, `catch {}`). Swallowing that is intended stays, but it must read as intended through its name or structure. Swallowing that hides a failure is a bug task.
- Tests: copied setup that should be a shared builder, assertions on internals, and important behaviour with no test.

Out of scope: features, copy or visual changes, reformatting untouched code, and adding cleanup (`dispose`, observer disconnects) to objects that live as long as the single window.

## Comments

The code should carry no comments. Each task fully converts the files it is about, and every line it writes or moves anywhere else:

- A comment that restates the code: delete it.
- A comment that explains what a block does: extract a named function, constant or type instead.
- A comment that records a durable fact, such as a WebKit or GTK quirk, filesystem behaviour, crash-safety ordering or the reason a check exists: turn it into a test whose name states the guarantee. If it cannot be tested, add one line to the matching section of [findings](findings.md) (platform facts) or [architecture](architecture.md) (contracts and ordering), unless it is already there.

A task is about a file when that file is its subject, such as a split or a cleanup of it. A task that only moves code out of a file, adds a shared helper there, or edits its imports and call sites is not about it. Every file has a task about it that converts the rest; when a task leaves a file to others, record which task in [TASKS.md](TASKS.md).

Rust `// SAFETY:` notes on `unsafe` blocks stay. Config files (`Cargo.toml`, `mise.toml`, `flake.nix`) keep comments that justify a dependency or a non-obvious setting. Remove stale task references such as `task 6.3`.

## Checks

Commands run from the repository root. The task lists the files or modules to check.

| Shorthand | Command |
| --- | --- |
| `vitest <files>` | `mise exec -- pnpm exec vitest run <files>` |
| `tsc` | `mise exec -- pnpm exec tsc -p tsconfig.json && mise exec -- pnpm exec tsc -p src/core/tsconfig.json` |
| `biome <paths>` | `mise exec -- pnpm exec biome check <paths>` |
| `cargo-test <filters>` | `nix develop --command cargo test --manifest-path src-tauri/Cargo.toml --locked -- <filters>` |
| `clippy` | `nix develop --command cargo clippy --manifest-path src-tauri/Cargo.toml --locked --all-targets -- -D warnings`, then `cargo fmt --check` with the same manifest |

- Every task runs `tsc` and `biome` on its paths for TypeScript changes, and `clippy` for Rust changes. Moving Rust code changes visibility and dead-code lints. When a Rust move must keep test names, save `nix develop --command cargo test --manifest-path src-tauri/Cargo.toml --locked -- --list 2>/dev/null | grep ': test$' | sort` before the change and `diff` it with the same list after.
- Split a file in two steps. Convert its comments in the one file first, then move it mechanically: map each item to a line range, assert the ranges cover every non-blank line once, write the new files from those slices, and let `cargo fmt` and clippy find imports and visibility. Give the reviewer the conversion diff and a diff from each slice to its new file, with `-w` for a test module that moved into its own file and lost its indent.
- For changes to the hot paths (`src/core/layout.ts`, `src/core/paginate.ts`, `src/ui/projection.ts`, `src/ui/editor.ts`), run `mise run pagination-timing` before and after for core code. For editor code, use paired [typing probes](architecture.md#measuring-the-editor). A regression beyond noise blocks the change.
- For changes to DOM, focus, popups, dialogs or the IPC surface, compare an [isolated WebKitGTK trial](architecture.md#isolated-native-trial) before and after on the affected panels, using the [desktop UI checks](architecture.md#desktop-ui-checks). Browser preview shows composition only.
- Milestone reviews run `mise run check`.
