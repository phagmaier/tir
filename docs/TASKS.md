# Tasks: Tir maintenance

Spec: [Agreed maintenance changes](brief.md#agreed-maintenance-changes). Existing product decisions and project invariants still apply.

## Status

- Next: T018, then T015 (its native check needs T018). T012 and T013 need the writer's decision.
- Last done: T016 (`004bf9f`)
- Last review: `70fe03f222`
- Notes for the next session: The full Rust suite passes (194 passed, 1 ignored), so any Rust failure is new. Still without automated coverage: the backup panel's **Review backup…** flow in TypeScript, and the clone lock held from handover until close.

## Unscheduled — Native checks

- [ ] T018 — Make the Xvfb trial lay out the script as the engine does
  - Evidence: In an isolated dev trial on bare Xvfb (`Xvfb :77 -screen 0 1440x900x24 -nolisten tcp`, `GDK_BACKEND=x11`), `devicePixelRatio` was 1.0398, and `mise run editor-placement "$trial" --fixture spike` reported 4111 of 4200 lines off the engine's positions and 7106 missed clicks, with drift growing by page (page 16: 24992 px instead of 24930). The default one-line draft passed. Not compared on Hyprland. The ratio is about 100/96, so Xvfb's default DPI is a suspect; `-dpi 96` is untested. Compare the [CSS `zoom` drift](findings.md#editor).
  - Done when: Either a documented Xvfb launch gives ratio 1 and `editor-placement --fixture spike` passes there, or the drift is shown to be Tir's at a non-1 ratio and is recorded as a fix task, with whether the writer's own display scale is affected.

## Unscheduled — Fountain interoperability

- [ ] T012 — Decide which ambiguous Fountain elements to force
  - Evidence: [Fountain cues](findings.md#character-cues-and-other-readers). Readers disagree on transition-like cues, multiline Action whose first line has no cased letters, and a title-field-shaped cue at the start of a script with no title page.
  - Done when: Settle the export-marker policy and verify the three examples in Tir, fountain-js and screenplain. A standalone Transition `CUT TO:` must still export plainly, and Tir's import rule for unmarked text without capitals must not change.

- [ ] T013 — Decide how plain-text clipboard round trips handle fragments
  - Evidence: [Clipboard fragments](findings.md#clipboard-fragments-and-other-apps). Copied `CUT TO:` becomes a whole Transition on paste when another app has discarded Tir's clipboard format.
  - Done when: Settle whether plain Fountain fragments should carry disambiguating syntax visible to other apps or be inferred as script on return. Verify a partial Transition copied through another app, an intentional external Fountain Transition, and a direct paste within Tir.

## Unscheduled — Scene focus

- [ ] T015 — Reveal the caret after a focused scene reflows
  - Review finding: The editor can reveal the selection before updating paragraph positions in a focused scene. Try a forced break before a 25-line Action, followed by a one-line Action and a 27-line General element. Select forward from the first Action into General and remove the forced break with Ctrl+Enter.
  - Done when: In a short isolated WebKitGTK window, the caret remains visible after that reflow, and the status bar and visible page agree with its new position.
