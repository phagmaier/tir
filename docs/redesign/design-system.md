# Tir visual design

Use [study.css](study.css) for colours, spacing and type. At 1440 × 900 the Projects header is 60 px high and the content is 1152 px wide. The featured cover is about 337 × 421 px. The writing header is 52 px, the sidebar 280 px and the footer 42 px. At 720 px the other projects move below the feature and Scenes overlays the desk. Preserve the writer's zoom across resizes.

Use TeX Gyre Adventor for Projects headings, Inter for controls, Newsreader for cover lettering and Courier Prime with its Cyrillic companion for scripts. The study uses installed Adventor and Inter. During implementation confirm font availability in the packaged environment and check redistribution terms before bundling any new font. Keep the existing screenplay fonts and metrics.

**Protect the printed page.** At 100% a Letter sheet measures 816 × 1056 CSS px with 16 px rows. The draft design's variable paper height, browser wrapping, automatic heading bold and text-size zoom would change what writers see. Keep the [shared layout engine](../architecture.md#the-editor), ProseMirror projection and transform-based zoom. Never port the study's approximate pagination, CSS zoom or sample script to the app. Keep PDF output black on white.

## Palette

| Role | Dark | Light |
| --- | --- | --- |
| Frame | `#1d1e21` | `#e7e7e3` |
| Desk | `#16171a` | `#d6d7d5` |
| Sidebar | `#202125` | `#e2e3e0` |
| Paper | `#27282c` | `#eeeee9` |
| Text | `#e3e4e6` | `#25272c` |
| Secondary text | `#b4b7bf` | `#54575f` |
| Divider | `#41434a` | `#bfc1c2` |
| Control border | `#777b85` | `#737781` |
| Accent | `#a6b9ff` | `#2948a5` |
| Text on accent | `#161d30` | `#f3f2ee` |
| Selected background | `#2e3549` | `#d8dfed` |
| Warning | `#e0ab97` | `#813d2e` |

## Controls

The [study](index.html) uses 13 px interface text, 12 px secondary controls and a 16 px project name in the writing header. Icons sit in a minimum 32 px target with a visible 2 px focus outline. Use tabular digits for changing counts. Reserve the filled accent for Resume writing on the populated Projects screen.

Keep local save and remote backup distinguishable in both themes. Pair warnings with text. Preserve keyboard access and meaningful accessible names when labels collapse. Verify visible focus, text contrast and unclipped menus with actual content in the native window.
