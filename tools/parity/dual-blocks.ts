import { type Column, DUAL_FORMATS, POINTS_PER_INCH } from "../../src/core/format.ts";
import { type Building, building, joinLine, wraps } from "./building.ts";
import { inCapitals } from "./line-kinds.ts";
import {
  blankRowsBetween,
  CELL_PT,
  type Halves,
  type PdfLine,
  type Segment,
  startsInRightColumn,
} from "./pdf-lines.ts";

export type Block = readonly [PdfLine, ...PdfLine[]];
export type DualBlock = readonly [PdfLine & { readonly halves: Halves }, ...PdfLine[]];

export function inBlocks(lines: readonly PdfLine[]): Block[] {
  const blocks: [PdfLine, ...PdfLine[]][] = [];
  for (const line of lines) {
    const block = blocks.at(-1);
    const above = block?.at(-1);
    if (block && above && isDual(block) && blankRowsBetween(above, line) === 0) block.push(line);
    else blocks.push([line]);
  }
  return blocks;
}

export function isDual(block: Block): block is DualBlock {
  const { halves } = block[0];
  return (
    halves !== null && isCueCentredIn("left", halves.left) && isCueCentredIn("right", halves.right)
  );
}

export function readDual(block: DualBlock): Building[] {
  const [{ halves: cues }, ...rows] = block;
  const columns: Record<Column, [string, ...string[]]> = {
    left: [cues.left.text],
    right: [cues.right.text],
  };
  for (const { halves, x, text } of rows) {
    if (halves) {
      columns.left.push(halves.left.text);
      columns.right.push(halves.right.text);
    } else columns[startsInRightColumn(x) ? "right" : "left"].push(text);
  }
  return [...readColumn("left", columns.left), ...readColumn("right", columns.right)];
}

function isCueCentredIn(column: Column, { x, text }: Segment): boolean {
  const { left, right } = DUAL_FORMATS[column].character;
  const centre = ((left + right) / 2) * POINTS_PER_INCH;
  const [beforeExtension = ""] = text.split("(");
  const nameAlone = text.replace(/\s*\(.*$/, "");
  return (
    inCapitals(beforeExtension) &&
    [text, nameAlone].some(
      (centred) => Math.abs(x + (centred.length * CELL_PT) / 2 - centre) <= CELL_PT,
    )
  );
}

function readColumn(column: Column, [cue, ...rest]: readonly [string, ...string[]]): Building[] {
  const formats = DUAL_FORMATS[column];
  let current = building({
    type: "character",
    text: cue,
    format: formats.character,
    dual: column === "right",
  });
  const speech = [current];
  for (const text of rest) {
    const opensBracket = text.startsWith("(");
    const type = opensBracket || current.unclosed ? "parenthetical" : "dialogue";
    if (current.type === type && !opensBracket) {
      joinLine(current, text, wraps(current, text) ? "wrap" : "break");
      continue;
    }
    current = building({ type, text, format: formats[type] });
    speech.push(current);
  }
  return speech;
}
