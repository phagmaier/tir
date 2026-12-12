# Refactoring Tir

Rules every refactor session follows; open work is in [TASKS.md](TASKS.md). The writer keeps using Tir throughout.

## What must not change

- Writing behaviour, visible copy, keys, focus and Escape order, and the look. [Product decisions](brief.md) govern all of them.
- Layout output: line and page breaks in the editor and the PDF.
- On-disk formats and names: `.tir`, `project.json`, settings, the shape of backup history, journals, and the temporary, staging and cleanup names that recovery recognises.
- Write ordering that crash safety depends on, and every refusal. See the relevant [architecture](architecture.md) section.

Refactors preserve behaviour. An existing test may be moved, renamed, built from shared builders, or changed to assert an observable result instead of an internal detail for the same case. Any other change to a test's expectation means behaviour changed: stop and reconsider.

The commands, arguments, results and error types between the webview and Rust may change, as long as both sides migrate in the same commit and nothing visible changes. Make a clean cutover with no shims, aliases or re-exports. Add no dependencies.

## Session shape

1. Read the task, this file and the architecture section for its files. Seeded findings come from a read-only survey and later reviews; find code by symbol and verify each finding before acting on it. Drop one that is wrong or not worth the churn, and say so in the commit.
2. Read every file in the task's scope for the smells below, and fix those within scope. Findings are a starting point, not the limit.
3. Before moving behaviour that no test covers, add a behaviour test against the current code, using the tdd skill. Find that behaviour by breaking, with `mise run mutate` against the task's tests, the branches, comparisons and messages of the code you will move that reading the tests doesn't show are covered; each survivor needs a test, is unreachable code to drop, or is a shortcut that only skips work, named in the commit. A survivor that shows behaviour that looks wrong becomes an M5 task, not a test that pins it. A test must pass before the refactor and after it. Because it passes from the start, break the behaviour once with `mise run mutate` and see the test fail; do the same for each test a comment becomes, and for each existing test you rewrite, such as one that loses a test hook. Building a test from a shared builder that runs the same steps is not a rewrite; a rewrite changes its steps, hooks, waits or assertions. A format Tir writes and later reads back is pinned only by a test that spells out its bytes; a round trip through one build proves nothing.
4. Change in small steps, with a clean cutover. Leave every file the task is about fully converted, comments included (see [Comments](#comments)).
5. Run the task's checks, plus the performance and native checks below when they apply.
6. Record what you leave behind. Improvements outside the task become new tasks in the matching milestone, using the next unused ID. Suspected bugs become M5 tasks with evidence, never fixes in a refactor commit; an M5 task comes before other open work and starts by reproducing the bug with a failing test, and one that doesn't reproduce moves to "Checked, don't redo" in TASKS.md.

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

The code should carry no comments. Each task fully converts the files it is about, and every line it writes or moves anywhere else, including a comment that describes a line it rewrites:

- A comment that restates the code: delete it.
- A comment that explains what a block does: extract a named function, constant or type instead.
- A comment that records a durable fact, such as a WebKit or GTK quirk, filesystem behaviour, crash-safety ordering or the reason a check exists: turn it into a test whose name states the guarantee. If it cannot be tested, add one line to the matching section of [findings](findings.md) (platform facts) or [architecture](architecture.md) (contracts and ordering), unless it is already there.

A task is about a file when that file is its subject, such as a split or a cleanup of it. A task that only moves code out of a file, adds a shared helper there, or edits its imports and call sites is not about it. Every file has a task about it that converts the rest; when a task leaves a file to others, record which task in [TASKS.md](TASKS.md). A task converts the commented files it lists unless TASKS.md gives one to another task.

Rust `// SAFETY:` notes on `unsafe` blocks stay. Config files (`Cargo.toml`, `mise.toml`, `flake.nix`) keep comments that justify a dependency or a non-obvious setting. Remove stale task references such as `task 6.3`.

## Checks

- Every task runs `tsc` and `biome` on its paths for TypeScript changes, and `clippy` for Rust changes. Moving Rust code changes visibility and dead-code lints. When a Rust move must keep test names, save `nix develop --command cargo test --manifest-path src-tauri/Cargo.toml --locked -- --list 2>/dev/null | grep ': test$' | sort` before the change and `diff` it with the same list after. `ast-grep` rewrites skip calls inside macro arguments such as `assert!(…)`; grep for the call sites it left.
- Split a file in two steps. Convert its comments in the one file first, then move it mechanically: map each item to a line range, assert the ranges cover every non-blank line once, write the new files from those slices, and let `cargo fmt` and clippy find imports and visibility. Give the reviewer the conversion diff and a diff from each slice to its new file, with `-w` for a test module that moved into its own file and lost its indent.
- For changes to the hot paths (`src/core/layout.ts`, `src/core/paginate.ts`, `src/core/paginate-cuts.ts`, `src/ui/projection.ts`, `src/ui/editor.ts`), run `mise run pagination-timing` before and after for core code. For editor code, use paired [typing probes](development.md#measuring-the-editor). For `src/core/fountain/`, and the core helpers its reader calls (such as `model.ts` `emptyTitlePage`), time `writeFountain` and `readFountainImport` on `featureScript(150)` from both roots: the writer reads back every candidate paragraph and runs on every save. Run each measurement once before and once after. The bar is responsiveness, not identical speed: a change that would make typing, scrolling or saving feel slow blocks it, and a few milliseconds either way don't.
- For `src/core/`, [compare outputs and run new tests against HEAD](development.md#core-comparisons). For imports on the [draft-texts worker](../src/ui/draft-texts.ts) path compare worker sizes before and after with `mise exec -- pnpm exec vite build`. `writeFountain` imports the Fountain reader, which shares `import-report.ts` with the FDX reader. A value import there can pull code into the worker; the FDX reader itself isn't needed.
- For changes to DOM, focus, popups, dialogs or the IPC surface, compare an [isolated WebKitGTK trial](development.md#before-and-after-a-refactor) before and after on the affected panels, using the [desktop UI checks](development.md#desktop-ui-checks). Browser preview shows composition only.
