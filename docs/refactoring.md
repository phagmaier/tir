# Refactoring Tir

Preserve [writing behaviour](brief.md), copy, keys, focus and Escape order, appearance, line and page breaks, and every refusal. Keep on-disk formats and names, including backup history, journals and the temporary names recovery recognises. Check [write ordering](architecture.md#writing-files) before moving writes. Migrate both sides of an IPC change in one commit, without shims or new dependencies.

## Before editing

Choose the affected comparisons now. Vite serves the working tree live. Capture once before and once after, with the same inputs.

| Change | Comparison |
| --- | --- |
| DOM, focus, popups, dialogs, IPC | [Isolated WebKitGTK trial](development.md#before-and-after-a-refactor) on the affected panels and [desktop checks](development.md#desktop-ui-checks). For command-only changes use the kit's `commands` instead of panel captures. |
| `src/core/` | [Compare outputs and run new tests against the original tree](development.md#core-comparisons). |
| Layout, pagination or cut selection | `mise run pagination-timing` |
| Editor or projection hot paths | [Paired typing probes](development.md#measuring-the-editor) |
| Fountain or helpers its reader calls | Time `writeFountain` on a [script](../src/core/model.ts) with [featureScript(150)](../src/core/fixtures/scripts.ts) as its elements, then `readFountainImport` on the output. The writer reads back candidate paragraphs on every save. |
| [Draft-texts worker](../src/ui/draft-texts.worker.ts) imports | Compare worker sizes with `mise exec -- pnpm exec vite build`. A value import in `import-report.ts`, shared by both readers, can pull FDX code into the save path. |
| Rust moves that must preserve test names | Save the output of `nix develop --command cargo test --manifest-path src-tauri/Cargo.toml --locked -- --list` and compare the sorted `: test` lines. |

A few milliseconds either way don't matter. A change that makes typing, scrolling or saving noticeably slower blocks the refactor.

## Protect behaviour

- Verify reported problems in scope. Keep suspected bugs out of refactor commits; report the evidence and reproduce with a failing test before fixing. Don't pin a suspected bug as intended behaviour.
- Before moving code, [mutate](development.md#mutation-check) branches, comparisons and messages whose coverage is unclear. For each survivor add a test, remove unreachable code or identify the shortcut that only skips work in the commit. Pin persisted formats with literal bytes; a round trip through the same build is insufficient.
- Run new behaviour tests against both versions. Demonstrate failure under mutation for each new test and each rewrite of test steps, hooks, waits or assertions. Moving identical setup to a shared builder isn't a rewrite. A changed expectation must still assert the same outcome for the same case.

## Moving code

- Split along boundaries callers already use. Keep shared rules in the lowest layer that may own them. Don't add cleanup to objects that live as long as the single window.
- Convert comments in the file being refactored and on lines moved or rewritten elsewhere. Express intent in names, guarantees in tests and untestable facts in [findings](findings.md) (platform quirks) or [architecture](architecture.md) (contracts and ordering). Keep Rust `// SAFETY:` notes and config comments explaining dependencies or non-obvious settings.
- Convert comments before splitting a file. Map items to line ranges, account for every nonblank line once, then move mechanically. Give the reviewer the conversion diff and each slice's diff against its destination (`-w` for a reindented test module). Check calls inside Rust macros separately: structural rewrites can miss them.

## Checks

Run the [affected checks](../AGENTS.md#checks), including both TypeScript configs and Biome for TypeScript, [Clippy and rustfmt](development.md#rust) for Rust. Compare against the baselines above.
