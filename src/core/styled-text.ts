import { type Span, STYLES, type Style } from "./model.ts";

export type StyledText = { readonly text: string } & { readonly [S in Style]?: readonly Span[] };

export const STYLE_BIT: Readonly<Record<Style, number>> = { bold: 1, italic: 2, underline: 4 };

export function isUnstyled(styled: StyledText): boolean {
  return STYLES.every((style) => !styled[style]?.length);
}

export function characterStyles(styled: StyledText): Uint8Array {
  const { text } = styled;
  const sets = new Uint8Array(text.length);
  for (const style of STYLES) {
    for (const [start, end] of styled[style] ?? []) {
      for (let i = start; i < end; i++) sets[i] = (sets[i] as number) | STYLE_BIT[style];
    }
  }
  styleSurrogatePairsByFirstUnit(text, sets);
  return sets;
}

function styleSurrogatePairsByFirstUnit(text: string, sets: Uint8Array): void {
  for (const { index } of text.matchAll(/[\u{10000}-\u{10FFFF}]/gu)) {
    sets[index + 1] = sets[index] as number;
  }
}
