# 06 · Status and page controls

Move the element picker to the footer in `main.ts` and the window markup. Give `fold-menu.ts` upward placement while preserving downward placement for header menus. Keep the menu within short windows. Reuse the Go to Page jump in `page-position.ts` for page arrows, disabling them at the ends. Maintain selection and independent scroll reporting.

Use the [compact status rules](../design-system.md#saving-and-backup). Hide the formatting count at zero. Keep `status-indicator.ts` driven by `backup.ts`. Preserve both hosts for the backup panel and the incoming Load banner. Check toolbar, page-position, formatting-check, status-indicator, backup-panel and sync-banner tests. Verify [save and recovery states](../functionality-checklist.md#saving-backup-and-recovery), three-digit pages and long element labels at narrow width. Keep failures visible without shifting the script.
