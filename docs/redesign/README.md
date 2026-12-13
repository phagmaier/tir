# Tir redesign

**Approved direction, pending implementation.** Open [Projects](index.html) or [the writing window](index.html#writing) directly from this checkout. The [product brief](../brief.md) governs behaviour. Use the [review index](review.html) to open individual panels and backup states. The [earlier references](../prototype/index.html) still show the empty library flow.

Try **More → Rename** on Salt Line to preview a cover title. Resume writing opens the [sample screenplay](../prototype/script.js). Click a line to try emphasis, open the keyboard map with Ctrl+/, use Ctrl+F to search, F7 for spelling or F8 for a formatting finding. Click the last scene heading on the page for autocomplete. Reload to reset.

The study demonstrates composition and selected interactions. Emphasis affects a sample line, dual dialogue jumps to an example, and the element picker previews its label. Only the featured project opens. The sample does not implement real editing, file operations, saving, recovery or backup. The shortcut sheet describes the application bindings. Use the [functionality checklist](functionality-checklist.md) for implementation acceptance.

## What changes

| Surface | Implementation target | Behaviour to retain |
| --- | --- | --- |
| Projects | Feature the open project once. Give it the only filled action, Resume writing. Keep Import and New project alongside the heading. | Launch still reopens the active draft. Returning to it preserves caret, scroll and undo. Opening another draft resets history. |
| Other projects | Compact illustrated rows, most recently edited first. Show active draft, page count when available, draft count and edit date. Give every project a separate More button. | Open the whole row by pointer or keyboard. Keep rename, delete, duplicate folder labels and unreadable entries with their explanations. Preserve focus across relists. |
| Writing header | Projects, project name, draft menu, Undo, Redo, formatting buttons, Scenes, Find, Focus, shortcuts and theme. Keep the draft button reachable when labels collapse. | Keep draft dates, switch, fork, rename, delete and all three exports. Keep disabled history states and script focus. At narrow widths move bold, italic, underline and dual dialogue into Format. |
| Scene list | Title page above Scenes. Keep the active stripe, scene index and starting page. Let headings use two lines before truncating. Dock with enough room, otherwise overlay and dismiss after a jump. | Follow the caret. Retain the full accessible heading, empty scenes, complete collapse and the saved sidebar preference. Keep title fields and live preview. |
| Status bar | Zoom at left, page controls centred, formatting findings, save and backup status, then the current element at right. Open the picker upwards. | Preserve 50–200% page zoom, Go to Page, F8, the backup panel and selection across element conversion. Keep all eight choices and shortcuts. |
| Both views | Switch the whole window between Dark and Light using the existing theme setting. Keep blue for selection and primary action, warm tones for warnings. | Distinguish local saving, saved and failed from backup state. Keep failure text visible and the backup panel accessible even with no projects. |

Without an open project, use the ordinary list without a Resume action. With just one open project omit the other-projects heading. Keep the featured area independent of list height. With no projects retain the library location and creation/import actions. A failed listing or unreadable data must never look like an empty library.

## Visual measurements

See the [design system](design-system.md) for type, dimensions and screenplay constraints.

## Automatic covers

Use the three [text-free WebPs](covers/) as a fixed set in the order road, lighthouse, cinema. The proposed assignment is a stable hash of project identity into that set. Use a specified algorithm with test vectors, for example FNV-1a over UTF-8, modulo three. Use the identity rule in [project-file.ts](../../src/core/project-file.ts) for older manifests (`legacy:<folder>`). Compute it in memory with no read-time migration.

- Creation and import as a new project get a cover automatically. Import into an existing project, fork, switch, rename, reorder and backup restore retain the project identity and artwork. Duplicate names can have different covers.
- Repeats are possible even with a small library. Sorting by recent edit or assigning by current row would shuffle covers. Expanding the set by changing the modulus would also reshuffle projects. Revisit assignment before expanding the set or introducing manual choices.
- Render the large title from the project name as plain text, centred in the sky. Fit it to the top 22% high text area centred 16% down the cover. If it still overflows at the smallest size, omit the decorative lettering. Always keep the full project name beside the cover. Thumbnails use just the artwork. Hide decorative content from assistive technology.
- Ship local assets. No per-script generation, image uploads, network calls, settings changes, manifest fields, library files or export changes. Keep Projects usable if an asset fails to load.

## Implementation order and verification

Work through one stage at a time. Start from the [product brief](../brief.md), [design system](design-system.md) and [functionality checklist](functionality-checklist.md). The checklist tracks working application behaviour independently of prototype coverage.

- [ ] [01 · Establish the baseline](implementation/01-baseline.md)
- [ ] [02 · Full-window themes](implementation/02-themes.md)
- [ ] [03 · Automatic covers](implementation/03-covers.md)
- [ ] [04 · Projects](implementation/04-projects.md)
- [ ] [05 · Writing controls](implementation/05-toolbar.md)
- [ ] [06 · Status and page controls](implementation/06-status-bar.md)
- [ ] [07 · Writing desk and Scenes](implementation/07-writing-desk.md)
- [ ] [08 · Supporting interfaces](implementation/08-supporting-interfaces.md)
- [ ] [09 · Final review](implementation/09-final-review.md)

Paths without a directory refer to [src/ui](../../src/ui/). Follow the [repository checks](../../AGENTS.md#checks) for the changes made. Keep intermediate builds usable. When a stage is complete, mark it here, record the checks and remaining gaps, and commit the stage. Keep trial data outside Git.

## Artwork provenance

The built-in ImageGen tool adapted the three supplied covers into [road](covers/road.webp), [lighthouse](covers/lighthouse.webp) and [cinema](covers/cinema.webp). The files are WebP conversions of generated edits. Small differences in grain, colour and outlines are expected. The same prompt was used for each.

> Remove only the printed title and its faint shadow at the top of this book cover, seamlessly filling in the exact existing sky gradient and subtle grain. Preserve the full original portrait 4:5 design edge to edge, colors and all details, including the narrow spine highlight at far left, the two birds, all scenery, and the size and position of the sun. No lettering, text, frame, additional elements, or mockup. Match the original precisely everywhere except the removed lettering.
