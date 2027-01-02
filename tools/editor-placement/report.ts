import { zoomAndMode } from "../window-settings.ts";
import type { Miss, Placement } from "./in-page.ts";

const MISSES_SHOWN = 10;
const PAPER = { dark: "Night", light: "white", eink: "E-ink" };

function section(title: string, misses: readonly Miss[]): string {
  const shown = misses.slice(0, MISSES_SHOWN).map((miss) => `  ${JSON.stringify(miss)}`);
  return [`${title}: ${misses.length}`, ...shown].join("\n");
}

export function report(result: Placement): string {
  const { paper, pages, lines, empty, characters, marks } = result;
  return [
    `At ${zoomAndMode(result)} on ${PAPER[paper]} paper: ${pages} pages, ${lines} lines checked (${empty} of them empty), ${characters} characters in lines with tabs or text beyond ASCII, and ${marks} printed marks besides page numbers.`,
    section("Lines not where the engine puts them", result.placed),
    section("Characters not ending on the engine's cells", result.cells),
    section("Clicks that missed their character or line end", result.clicked),
    section("Elements not showing the engine's text", result.shown),
    section("Page numbers and marks not as the engine sets them", result.printed),
  ].join("\n");
}

export function missesIn({ placed, cells, clicked, shown, printed }: Placement): number {
  return placed.length + cells.length + clicked.length + shown.length + printed.length;
}
