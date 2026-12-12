# Tir redesign

**Approved direction, pending implementation.** Open [Projects](index.html) or [the writing window](index.html#writing) directly from this checkout. The [product brief](../brief.md) governs behaviour. The [earlier references](../prototype/index.html) still show the title page, backup, import and empty library flows.

Try **More → Rename** on Salt Line to preview a cover title. Resume writing opens a sample. Try the draft and Format menus, Scenes, Light, the element picker, page controls and Focus (Esc to leave). Reload resets the study. Only the featured project opens. Editing, file actions, backup and checks are illustrative. The study uses the original [sample renderer](../prototype/script.js) and has no connection to a library.

## What changes

| Surface | Implementation target | Behaviour to retain |
| --- | --- | --- |
| Projects | Feature the open project once. Give it the only filled action, Resume writing. Keep Import and New project alongside the heading. | Launch still reopens the active draft. Returning to it preserves caret, scroll and undo. Opening another draft resets history. |
| Other projects | Compact illustrated rows, most recently edited first. Show active draft, page count when available, draft count and edit date. Give every project a separate More button. | Open the whole row by pointer or keyboard. Keep rename, delete, duplicate folder labels and unreadable entries with their explanations. Preserve focus across relists. |
| Writing header | Projects, project name, draft menu, Undo, Redo, Format, Scenes, Find, Focus, shortcuts and theme. Keep the draft button reachable when labels collapse. | Keep draft dates, switch, fork, rename, delete and all three exports. Keep disabled history states and script focus. Format holds bold, italic, underline and dual dialogue. |
| Scene list | Title page above Scenes. Keep the active stripe, scene index and starting page. Let headings use two lines before truncating. Dock with enough room, otherwise overlay and dismiss after a jump. | Follow the caret. Retain the full accessible heading, empty scenes, complete collapse and the saved sidebar preference. Keep title fields and live preview. |
| Status bar | Zoom at left, page controls centred, formatting findings, save and backup status, then the current element at right. Open the picker upwards. | Preserve 50–200% page zoom, Go to Page, F8, the backup panel and selection across element conversion. Keep all eight choices and shortcuts. |
| Both views | Switch the whole window between Dark and Light using the existing theme setting. Keep blue for selection and primary action, warm tones for warnings. | Distinguish local saving, saved and failed from backup state. Keep failure text visible and the backup panel accessible even with no projects. |

Without an open project, use the ordinary list without a Resume action. With just one open project omit the other-projects heading. Keep the featured area independent of list height. With no projects retain the library location and creation/import actions. A failed listing or unreadable data must never look like an empty library.

## Visual measurements

Use [study.css](study.css) for colours, spacing and type. At 1440 × 900 the Projects header is 60 px high and the content is 1152 px wide. The featured cover is about 337 × 421 px. The writing header is 52 px, the sidebar 280 px and the footer 42 px. At 720 px the other projects move below the feature and Scenes overlays the desk. Preserve the writer's zoom across resizes.

Use TeX Gyre Adventor for Projects headings, Inter for controls, Newsreader for cover lettering and Courier Prime with its Cyrillic companion for scripts. The study uses installed Adventor and Inter. During implementation confirm font availability in the packaged environment and check redistribution terms before bundling any new font. Keep the existing screenplay fonts and metrics.

**Protect the printed page.** At 100% a Letter sheet measures 816 × 1056 CSS px with 16 px rows. The draft design's variable paper height, browser wrapping, automatic heading bold and text-size zoom would change what writers see. Keep the [shared layout engine](../architecture.md#the-editor), ProseMirror projection and transform-based zoom. Never port the study's approximate pagination, CSS zoom or sample script to the app. Keep PDF output black on white.

## Automatic covers

Use the three [text-free WebPs](covers/) as a fixed set in the order road, lighthouse, cinema. The proposed assignment is a stable hash of project identity into that set. Use a specified algorithm with test vectors, for example FNV-1a over UTF-8, modulo three. Use the identity rule in [project-file.ts](../../src/core/project-file.ts) for older manifests (`legacy:<folder>`). Compute it in memory with no read-time migration.

- Creation and import as a new project get a cover automatically. Import into an existing project, fork, switch, rename, reorder and backup restore retain the project identity and artwork. Duplicate names can have different covers.
- Repeats are possible even with a small library. Sorting by recent edit or assigning by current row would shuffle covers. Expanding the set by changing the modulus would also reshuffle projects. Revisit assignment before expanding the set or introducing manual choices.
- Render the large title from the project name as plain text, centred in the sky. Fit it to the top 22% high text area centred 16% down the cover. If it still overflows at the smallest size, omit the decorative lettering. Always keep the full project name beside the cover. Thumbnails use just the artwork. Hide decorative content from assistive technology.
- Ship local assets. No per-script generation, image uploads, network calls, settings changes, manifest fields, library files or export changes. Keep Projects usable if an asset fails to load.

## Implementation order and verification

Work in [src/ui](../../src/ui/) unless indicated. Use the [refactoring baseline procedure](../refactoring.md) before moving existing code. Keep each step independently usable. Run the affected tests and callers once per change using the [project commands](../../AGENTS.md). The test names below identify existing starting points.

1. **Theme and surfaces.** Map the two palettes through `theme.css`, `base.css`, `fonts.css` and `desk.ts`. Share one theme action with Projects. Include scrollbars, fields, disabled and selected states, focus rings, title preview, spell marks, Find hits, popovers, dialogs, banners and toasts. Check `desk`, `settings-file` and `writing-window`. Verify changing theme from either screen survives restart without moving the caret.
2. **Projects and covers.** Move the artwork to a single production asset directory and update the study URLs. The release [Tauri policy](../../src-tauri/tauri.conf.json) defaults to denying images. Allow bundled images with `img-src 'self'` in production and check the packaged URLs. Preserve existing script, connection and font restrictions. Keep listing, page-count cancellation and action guards in `projects-screen.ts` and `projects-list.ts`. Extend their tests for empty, single, many, duplicate, long, unreadable and failed listings and stable cover assignment. Check import as project and draft, warnings and backup-aware deletion.
3. **Writing controls.** Update [index.html](../../index.html), `main.ts`, `toolbar.ts`, `top-bar.ts`, `desk.ts` and the corresponding styles. Reuse command records and menu state. Give `fold-menu.ts` an upward placement for the footer and keep the header menus below their triggers. Constrain menus to the window, including at short heights. Hide script formatting and the picker during title editing. Keep the Projects action separate from the name used by `writing-window.ts`. Check `toolbar`, `top-bar`, `draft-menu`, `title-page` and `writing-window` tests. Guard every input path during pending actions.
4. **Navigation and feedback.** Use `page-position.ts` and the existing Go to Page jump for both page arrows. Disable at the ends. Keep scroll reporting independent from caret motion. Check `sidebar`, `page-position`, `viewport`, `status-indicator`, `backup-panel` and `sync-banner`. Preserve incoming Load, conflict recovery and export after save failure. Keep the editor mounted under Projects. Verify the horizontal scrollbar sits below the controls.
5. **Native acceptance.** Use the [isolated WebKitGTK trial](../development.md#desktop-ui-checks) with original fixtures and local bare remotes. Measure bounds, contrast and unclipped menus in both themes at 1440, 900 and 720 px. Include long project and draft names, three-digit page numbers, multiple zoom levels, the narrow overlay and a tall library. Exercise F6 in both directions, nested Escape, Focus edge reveal, typing after toolbar clicks, both depth-0 double-click positions, cross-page selection, autocomplete, Find, F7 and F8. Compare page starts and PDF output on the same fixture. Follow the repository's full-check rule for cross-stack changes. Refresh the README screenshot once the app matches.

## Artwork provenance

The built-in ImageGen tool adapted the three supplied covers into [road](covers/road.webp), [lighthouse](covers/lighthouse.webp) and [cinema](covers/cinema.webp). The files are WebP conversions of generated edits. Small differences in grain, colour and outlines are expected. The same prompt was used for each.

> Remove only the printed title and its faint shadow at the top of this book cover, seamlessly filling in the exact existing sky gradient and subtle grain. Preserve the full original portrait 4:5 design edge to edge, colors and all details, including the narrow spine highlight at far left, the two birds, all scenery, and the size and position of the sun. No lettering, text, frame, additional elements, or mockup. Match the original precisely everywhere except the removed lettering.
