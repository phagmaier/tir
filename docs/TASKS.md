# Tasks: Tir maintenance

Spec: [Agreed maintenance changes](brief.md#agreed-maintenance-changes). Existing product decisions and project invariants still apply.

## Status

- Next: None ready. T013 needs the writer's decision.
- Last done: T012 Fountain export markers (`264f3b41e7`)
- Last review: `70fe03f222`
- Notes for the next session: Still without automated coverage: the backup panel's **Review backup…** flow in TypeScript, and the clone lock held from handover until close.

## Unscheduled — Fountain interoperability

- [ ] T013 — Decide how plain-text clipboard round trips handle fragments
  - Evidence: [Clipboard fragments](findings.md#clipboard-fragments-and-other-apps). Copied `CUT TO:` becomes a whole Transition on paste when another app has discarded Tir's clipboard format.
  - Done when: Settle whether plain Fountain fragments should carry disambiguating syntax visible to other apps or be inferred as script on return. Verify a partial Transition copied through another app, an intentional external Fountain Transition, and a direct paste within Tir.
