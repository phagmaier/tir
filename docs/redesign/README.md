# Tir redesign

Use the [design system](design-system.md) for approved appearance and differences from the study, the [brief](../brief.md) for behaviour and the [native regression cases](functionality-checklist.md) for acceptance.

Open [Projects](index.html), [the writing window](index.html#writing) or a sample state from the [review index](review.html) directly from this checkout. The study needs TeX Gyre Adventor and Inter installed. Reload to reset or pick up CSS changes.

Only the featured project opens. Emphasis affects a sample line, dual dialogue jumps to an example and the element picker changes its label. Adding or reattaching a note uses “thermos” as the sample selection; Ctrl+Shift+M opens the first attached note. File operations and backup are simulated. PDF warnings simulate jumps; the study has no PDF refusal or **Show in folder**. Choosing an earlier version only shows a toast. **Compare with** shows a [sample comparison](index.html?view=comparison#writing) with moves and an ambiguous match. Check actual draft comparisons and version previews in the app.

## Automatic covers

Use [local, text-free artwork](../../src/ui/covers/) on Projects only. Eight covers reduce the chance of a repeat in a three-project library from 78% with three covers to 34%. No per-script generation, uploads, network calls or changes to exported files. Projects must work even if an asset fails to load.

- **Identity.** Use the project `id` or, for older manifests, the in-memory `legacy:<folder>` [identity](../../src/core/project-file.ts). No read-time migration or new stored data. Creating or importing a new project assigns a cover. Importing a draft, duplicating it, switching, renaming, reordering or restoring from backup keeps it. Duplicate names can have different covers.
- **Assignment.** [Cover selection](../../src/core/covers.ts) scores each key against that identity. Highest wins; earlier key breaks ties. Keep the [study](study.js) in agreement with the [test vectors](../../src/core/covers.test.ts), including non-ASCII identities.
- **Growing the set.** Append to `COVERS` in both the app and study; never rename, reorder or remove keys. Only projects that prefer the new cover change, about 1 in (*n* + 1) for *n* existing covers. Add the WebP and [smaller copies](#artwork-provenance), import the copies in [cover-artwork.ts](../../src/ui/cover-artwork.ts) and add the original to the [study styles](study.css).
- **Lettering.** Centre the project name as plain text 16% down the large cover in an area 84% wide and 22% high. Try 10, 8, 7 and 6% of the cover width as the font size. Omit the lettering if it still overflows or [the face lacks a character](design-system.md#type). Keep the full name beside the cover. Thumbnails have no lettering. Hide the decorative cover from assistive technology.

## Artwork provenance

All eight covers were made for this project.

- **Road, lighthouse, cinema.** The three originals were generated with an AI image model. The built-in ImageGen tool then removed their printed titles to make [road](../../src/ui/covers/road.webp), [lighthouse](../../src/ui/covers/lighthouse.webp) and [cinema](../../src/ui/covers/cinema.webp); the files are WebP conversions of those edits, so small differences in grain, colour and outlines are expected. The same prompt was used for each:

  > Remove only the printed title and its faint shadow at the top of this book cover, seamlessly filling in the exact existing sky gradient and subtle grain. Preserve the full original portrait 4:5 design edge to edge, colors and all details, including the narrow spine highlight at far left, the two birds, all scenery, and the size and position of the sun. No lettering, text, frame, additional elements, or mockup. Match the original precisely everywhere except the removed lettering.

- **Desert, bridge, mountain, fairground, forest.** Claude drew these as SVG in the same style on 2026-12-12: a sky gradient kept dark in the title area, a pale disc, two birds, flat silhouettes, grain and the spine highlight. The [sources](covers/source/) were rendered in Chromium at 1121 × 1403 px and converted to WebP at quality 86. To change one, edit its SVG and render it again.

The app ships only two smaller copies of each: the [featured covers](../../src/ui/covers/featured/) at 674 × 843 px and the [thumbnails](../../src/ui/covers/thumbnails/) at 144 × 180 px. Both are twice their largest size on Projects, because [WebKitGTK reduces large images without filtering](../findings.md#desktop-stack). Make them with ImageMagick from the flake's nixpkgs, in `src/ui/covers/`: `magick road.webp -strip -resize '674x843!' -quality 90 featured/road.webp` and `magick road.webp -strip -resize '144x180!' -quality 90 thumbnails/road.webp`.

A new cover needs a 4:5 portrait at 1121 × 1403 px, a hue the set does not have yet, and at least 3:1 contrast between `#fff9e9` and the lightest part of the area 5% to 27% down. The eight measure between 3.9:1 and 8.6:1 there.
