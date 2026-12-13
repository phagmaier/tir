# 08 · Supporting interfaces

Take one group at a time. Review each [interactive example](../review.html) and the [supporting views](../design-system.md#supporting-views) before implementing it. The earlier references still cover the empty library. Retain the existing behaviour and use the agreed visual treatment.

| Group | Starting points in src/ui | Check |
| --- | --- | --- |
| Title and help | title-page, shortcuts | Field focus, print preview, all bindings, Escape and focus return |
| Find and writing aids | find-bar, list-popup, autocomplete, spelling-menu, formatting-check | Match visibility, one-step Replace all, suggestions near edges, F7, F8 and announcements |
| Files | dialog, import-dialogs, projects-screen, draft-menu, toast | Import choices, reports, export warnings, deletion coverage and focus return |
| Backup | backup-panel, backup-wiring, sync-banner, handover | Both panel positions, retry and resume, Load, review, refusal and recovery |

Use the affected component and caller tests for each group. Check [the corresponding workflows](../functionality-checklist.md) in both themes, including keyboard-only operation and a short window. Record which groups remain for a later session.
