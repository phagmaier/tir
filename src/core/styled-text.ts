import { normaliseSpans, type Span, STYLES, type Style } from "./model.ts";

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

const CONTROL_CHARACTER = /[^\P{Cc}\t\n\r]/u;
const EVERY_CONTROL_CHARACTER = new RegExp(CONTROL_CHARACTER, "gu");

export const withoutControlCharacters = (text: string): string =>
  text.replace(EVERY_CONTROL_CHARACTER, "");

export function offsetsWithoutControlCharacters(text: string): Uint32Array | null {
  if (!CONTROL_CHARACTER.test(text)) return null;
  const keptBefore = new Uint32Array(text.length + 1);
  for (let at = 0; at < text.length; at++) {
    const kept = CONTROL_CHARACTER.test(text[at] as string) ? 0 : 1;
    keptBefore[at + 1] = (keptBefore[at] as number) + kept;
  }
  return keptBefore;
}

export function styledWithoutControlCharacters<T extends StyledText>(styled: T): T {
  const { text } = styled;
  const keptBefore = offsetsWithoutControlCharacters(text);
  if (!keptBefore) return styled;
  const clean: Record<string, unknown> = { ...styled, text: withoutControlCharacters(text) };
  for (const style of STYLES) {
    const spans = normaliseSpans(
      (styled[style] ?? []).map(
        ([start, end]): Span => [keptBefore[start] as number, keptBefore[end] as number],
      ),
    );
    if (spans.length > 0) clean[style] = spans;
    else delete clean[style];
  }
  return clean as T;
}
