# Tasks: Tir maintenance

Spec: [Agreed maintenance changes](brief.md#agreed-maintenance-changes). Existing product decisions and project invariants still apply.

## Status

- Next: T015. T012 and T013 need the writer's decision.
- Last done: T016 (`004bf9f`)
- Last review: `70fe03f222`
- Notes for the next session: The full Rust suite passes (194 passed, 1 ignored), so any Rust failure is new. Still without automated coverage: the backup panel's **Review backup…** flow in TypeScript, and the clone lock held from handover until close. The [isolated native trial](architecture.md#isolated-native-trial) now describes Xvfb with Openbox for normal close requests; on Xvfb, `Page.open` in `tools/inspector.ts` finds no Hyprland window, so connect to the inspector's WebSocket directly and send keys with `nixpkgs#xdotool`. The writer may have a `.tir-open-backup-*` folder in `~` from Tir before T016; Tir keeps it, so mention it rather than removing it.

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
