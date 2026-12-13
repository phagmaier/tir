# Tir redesign

**Approved direction, in implementation.** Work from the [task list](../TASKS.md). The [product brief](../brief.md) governs behaviour, the [design system](design-system.md) governs appearance and the [functionality checklist](functionality-checklist.md) is the acceptance list.

Open [Projects](index.html) or [the writing window](index.html#writing) directly from this checkout, or pick a state from the [review index](review.html). Reload to reset; after editing the study's CSS, reload again, because a browser that is already open keeps the old stylesheet. The study uses installed TeX Gyre Adventor and Inter.

The study demonstrates composition and selected interactions. Emphasis affects a sample line, dual dialogue jumps to an example, and the element picker previews its label. Only the featured project opens. It does not implement real editing, file operations, saving, recovery or backup, and a visible control there does not establish that a command works.

## What changes

| Surface | Implementation target | Behaviour to retain |
| --- | --- | --- |
| Projects | Feature the open project once with the only filled action, Resume writing. Import and New project sit beside the heading. Follow the [layout and state rules](design-system.md#projects). | Launch still reopens the active draft. Returning to it preserves caret, scroll and undo. Opening another draft resets history. |
| Other projects | Illustrated rows, most recently edited first, with active draft, page count when available, draft count, edit date and a separate More button. | Open the whole row by pointer or keyboard. Keep rename, delete, duplicate folder labels and unreadable entries with their explanations. Preserve focus across relists. |
| Writing header | [Three fixed columns, two rows at 520 px and below](design-system.md#writing-header): Scenes, Projects, project name and draft menu; Undo, Redo and formatting; Export, Find, Focus, shortcuts and theme. | Keep draft dates, switch, fork, rename, delete and all three exports. Keep disabled history states and script focus. |
| Scene list | [Rows](design-system.md#scene-list) with index, two-line heading and “p. 3”. Dock with enough room, otherwise overlay and dismiss after a jump. | Follow the caret. Retain the full accessible heading, empty scenes, complete collapse and the saved sidebar preference. Keep title fields and live preview. |
| Status bar | [Zoom, page controls, findings, status, element](design-system.md#status-bar). Open the picker upwards. | Preserve 50–200% page zoom, Go to Page, F8, the backup panel and selection across element conversion. Keep all eight choices and shortcuts. |
| Both views | Switch the whole window between Dark and Light using the existing theme setting. Follow the [colour roles](design-system.md#palette). | Distinguish local saving, saved and failed from backup state. Keep failure text visible and the backup panel accessible even with no projects. |

## Automatic covers

Each project takes one cover from a fixed, ordered list of keys: `road`, `lighthouse`, `cinema`, `desert`, `bridge`, `mountain`, `fairground`, `forest`, matching the [text-free WebPs](../../src/ui/covers/). With eight covers, 34% of three-project libraries show a repeat; with three it was 78%.

- **Assignment.** For a project identity `id` and each cover `key`, hash the UTF-8 bytes of `key + "\n" + id` with 32-bit FNV-1a (offset `0x811c9dc5`, prime `0x01000193`), then finish with MurmurHash3's `fmix32` (`h ^= h >>> 16; h *= 0x85ebca6b; h ^= h >>> 13; h *= 0xc2b2ae35; h ^= h >>> 16`, unsigned 32-bit). The project takes the key with the highest score; on a tie, the earlier key. `coverFor` in [covers.ts](../../src/core/covers.ts) implements this; the study's, in [study.js](study.js), agrees with it.
- **Growing the set.** Append a new key to `COVERS`, add its WebP and [smaller copies](#artwork-provenance), and import the copies in [cover-artwork.ts](../../src/ui/cover-artwork.ts). Only projects whose highest score is now the new key change cover, about one in *n* + 1. Never rename, reorder or remove a key.
- **Identity.** Use the project `id`; for older manifests use the in-memory `legacy:<folder>` identity from [project-file.ts](../../src/core/project-file.ts). No read-time migration, manifest field, settings change or library file.
- Creation and import as a new project get a cover automatically. Import into an existing project, fork, switch, rename, reorder and backup restore keep the identity and so the artwork. Duplicate names can have different covers.
- **Lettering.** On the large cover, render the project name as plain text centred in the sky: fit it to a text area 22% of the cover's height, centred 16% down, trying 10, 8, 7 and 6% of the cover's width as the font size. Omit the lettering if it still overflows or if [the cover face lacks a character](design-system.md#type). Always keep the full project name beside the cover. Thumbnails use just the artwork, from their own small files. Hide decorative content from assistive technology.
- Ship local assets. No per-script generation, uploads, network calls or export changes. Keep Projects usable if an asset fails to load.

Test vectors: scores in list order, then the choice from the first three keys alone and from all eight.

| Identity | Scores | First three | All eight |
| --- | --- | --- | --- |
| `legacy:Salt Line` | 3491292783, 3007144925, 2904637740, 825912992, 2708419486, 856482158, 1533067442, 1988509360 | `road` | `road` |
| `legacy:Солярис` | 3747933203, 622073203, 559702867, 1607397636, 3024778457, 3984293089, 1501439512, 1144671240 | `road` | `mountain` |
| `0123456789abcdef0123456789abcdef` | 1533127694, 1209042777, 1390464862, 1055513437, 2317189316, 1515803333, 3564928011, 936581612 | `road` | `fairground` |
| `ffffffffffffffffffffffffffffffff` | 754908201, 1949505545, 1544503315, 430696181, 3117061823, 1495963176, 3953589871, 4052065842 | `lighthouse` | `forest` |
| `legacy:Tide Line` | 1893230579, 2963362705, 3430185538, 3262615243, 1838568319, 3233838186, 2023201490, 2414231621 | `cinema` | `cinema` |

## Artwork provenance

All eight covers were made for this project.

- **Road, lighthouse, cinema.** The three originals were generated with an AI image model. The built-in ImageGen tool then removed their printed titles to make [road](../../src/ui/covers/road.webp), [lighthouse](../../src/ui/covers/lighthouse.webp) and [cinema](../../src/ui/covers/cinema.webp); the files are WebP conversions of those edits, so small differences in grain, colour and outlines are expected. The same prompt was used for each:

  > Remove only the printed title and its faint shadow at the top of this book cover, seamlessly filling in the exact existing sky gradient and subtle grain. Preserve the full original portrait 4:5 design edge to edge, colors and all details, including the narrow spine highlight at far left, the two birds, all scenery, and the size and position of the sun. No lettering, text, frame, additional elements, or mockup. Match the original precisely everywhere except the removed lettering.

- **Desert, bridge, mountain, fairground, forest.** Claude drew these as SVG in the same style on 2026-12-12: a sky gradient kept dark in the title area, a pale disc, two birds, flat silhouettes, grain and the spine highlight. The [sources](covers/source/) were rendered in Chromium at 1121 × 1403 px and converted to WebP at quality 86. To change one, edit its SVG and render it again.

The app ships only two smaller copies of each: the [featured covers](../../src/ui/covers/featured/) at 674 × 843 px and the [thumbnails](../../src/ui/covers/thumbnails/) at 144 × 180 px. Both are twice their largest size on Projects, because [WebKitGTK reduces large images without filtering](../findings.md#desktop-stack). Make them with ImageMagick from the flake's nixpkgs, in `src/ui/covers/`: `magick road.webp -strip -resize '674x843!' -quality 90 featured/road.webp` and `magick road.webp -strip -resize '144x180!' -quality 90 thumbnails/road.webp`.

A new cover needs a 4:5 portrait at 1121 × 1403 px, a hue the set does not have yet, and at least 3:1 contrast between `#fff9e9` and the lightest part of the area 5% to 27% down. The eight measure between 3.9:1 and 8.6:1 there.
