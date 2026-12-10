import { type Column, PAGINATION } from "./format.ts";
import type { Layout, LayoutCache } from "./layout.ts";
import type { Element, ElementType } from "./model.ts";

export interface Piece {
  readonly index: number;
  readonly type: ElementType;
  readonly text: string;
  readonly startInElement: number;
  readonly centred: boolean;
}

export interface Speech {
  readonly cue: number;
  readonly items: readonly Piece[];
}

export type Block =
  | { readonly kind: "single"; readonly piece: Piece }
  | { readonly kind: "speech"; readonly speech: Speech }
  | { readonly kind: "dual"; readonly left: Speech; readonly right: Speech };

function wholePiece(elements: readonly Element[], index: number): Piece {
  const element = elements[index] as Element;
  return {
    index,
    type: element.type,
    text: element.text,
    startInElement: 0,
    centred: !!element.centred,
  };
}

export function toBlocks(elements: readonly Element[]): Block[] {
  const blocks: Block[] = [];
  const speechAt = (cue: number): Speech => {
    const items: Piece[] = [];
    let i = cue + 1;
    for (; i < elements.length; i++) {
      const element = elements[i] as Element;
      if (element.pageBreakBefore) break;
      if (element.type !== "parenthetical" && element.type !== "dialogue") break;
      items.push(wholePiece(elements, i));
    }
    return { cue, items };
  };
  let i = 0;
  while (i < elements.length) {
    if (elements[i]?.type !== "character") {
      blocks.push({ kind: "single", piece: wholePiece(elements, i) });
      i++;
      continue;
    }
    const left = speechAt(i);
    i = left.cue + left.items.length + 1;
    const next = elements[i];
    if (next?.type === "character" && next.dual && !next.pageBreakBefore) {
      const right = speechAt(i);
      i = right.cue + right.items.length + 1;
      blocks.push({ kind: "dual", left, right });
    } else {
      blocks.push({ kind: "speech", speech: left });
    }
  }
  return blocks;
}

export function firstIndex(block: Block): number {
  if (block.kind === "single") return block.piece.index;
  return block.kind === "speech" ? block.speech.cue : block.left.cue;
}

function asElement(piece: Piece): Element {
  return piece.centred
    ? { type: piece.type, text: piece.text, centred: true }
    : { type: piece.type, text: piece.text };
}

export function layoutPiece(layouts: LayoutCache, piece: Piece, column?: Column): Layout {
  const layout = layouts.layout(asElement(piece), column);
  if (piece.startInElement === 0) return layout;
  return {
    spaceBefore: layout.spaceBefore,
    lines: layout.lines.map((line) => ({
      ...line,
      start: line.start + piece.startInElement,
      end: line.end + piece.startInElement,
    })),
  };
}

function lineCount(layouts: LayoutCache, piece: Piece): number {
  return layouts.layout(asElement(piece)).lines.length;
}

interface Split {
  readonly headEnd: number;
  readonly tailStart: number;
}

interface SplitRule {
  readonly splits: (layouts: LayoutCache, piece: Piece) => Split[];
  readonly minLines: number;
}

function sentenceEnds(piece: Piece): Split[] {
  const splits: Split[] = [];
  for (const match of piece.text.matchAll(/([.!?]+["'”’)\]]*)?(\s+)/g)) {
    const [whole, sentenceEnd, space] = match as unknown as [string, string | undefined, string];
    if (sentenceEnd === undefined && !space.includes("\n")) continue;
    const headEnd = match.index + whole.length - space.length;
    const tailStart = match.index + whole.length;
    if (headEnd > 0 && tailStart < piece.text.length) splits.push({ headEnd, tailStart });
  }
  return splits;
}

function sentenceEndsAndLines(layouts: LayoutCache, piece: Piece): Split[] {
  const splits = sentenceEnds(piece);
  for (const line of layouts.layout(asElement(piece)).lines.slice(1)) {
    const tailStart = line.start;
    const headEnd = piece.text.slice(0, tailStart).trimEnd().length;
    if (headEnd > 0 && !splits.some((split) => split.tailStart === tailStart)) {
      splits.push({ headEnd, tailStart });
    }
  }
  return splits.sort((a, b) => a.headEnd - b.headEnd);
}

export const AT_SENTENCE_ENDS: SplitRule = {
  splits: (_, piece) => sentenceEnds(piece),
  minLines: PAGINATION.minSplitLines,
};
export const AT_ANY_LINE: SplitRule = { splits: sentenceEndsAndLines, minLines: 1 };

export interface PieceCut {
  readonly head: Piece;
  readonly tail: Piece;
  readonly headLines: number;
}

export function pieceCuts(layouts: LayoutCache, piece: Piece, rule: SplitRule): PieceCut[] {
  const cuts: PieceCut[] = [];
  for (const { headEnd, tailStart } of rule.splits(layouts, piece)) {
    const head = { ...piece, text: piece.text.slice(0, headEnd) };
    const tail = {
      ...piece,
      text: piece.text.slice(tailStart),
      startInElement: piece.startInElement + tailStart,
    };
    const headLines = lineCount(layouts, head);
    if (headLines >= rule.minLines && lineCount(layouts, tail) >= rule.minLines) {
      cuts.push({ head, tail, headLines });
    }
  }
  return cuts;
}

export interface SpeechCut {
  readonly linesAfterCue: number;
  readonly placed: readonly Piece[];
  readonly remainder: readonly Piece[];
}

export function speechCuts(
  layouts: LayoutCache,
  items: readonly Piece[],
  rule: SplitRule,
): SpeechCut[] {
  const cuts: SpeechCut[] = [];
  let linesBefore = 0;
  let dialogueLines = 0;
  items.forEach((piece, j) => {
    const lines = lineCount(layouts, piece);
    if (piece.type === "dialogue") {
      for (const cut of pieceCuts(layouts, piece, rule)) {
        cuts.push({
          linesAfterCue: linesBefore + cut.headLines,
          placed: [...items.slice(0, j), cut.head],
          remainder: [cut.tail, ...items.slice(j + 1)],
        });
      }
      dialogueLines += lines;
    }
    if (j + 1 < items.length && dialogueLines >= rule.minLines) {
      cuts.push({
        linesAfterCue: linesBefore + lines,
        placed: items.slice(0, j + 1),
        remainder: items.slice(j + 1),
      });
    }
    linesBefore += lines;
  });
  return cuts;
}
