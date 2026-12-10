import { normaliseSpans, type Span, STYLES, type Style } from "../model.ts";

export type StyledText = { readonly text: string } & { readonly [S in Style]?: readonly Span[] };

const ASCII_PUNCTUATION = /[!-/:-@[-`{-~]/;
const MARKUP = /[\\*_]/;

interface Delimiter {
  readonly char: "*" | "_";
  readonly length: number;
  readonly canOpen: boolean;
  readonly canClose: boolean;
  unmatched: number;
  usedClosing: number;
  spansCloseAt: number;
  spansOpenAt: number;
}

type Token = string | Delimiter;

interface Match {
  readonly style: Style;
  readonly opener: Delimiter;
  readonly closer: Delimiter;
}

export function parseInline(line: string): Required<StyledText> {
  if (!MARKUP.test(line)) return { text: line, bold: [], italic: [], underline: [] };
  const tokens = tokenise(line);
  const matches = pairDelimiters(tokens.filter(isDelimiter));
  let text = "";
  for (const token of tokens) {
    if (typeof token === "string") {
      text += token;
    } else {
      token.spansCloseAt = text.length;
      text += token.char.repeat(token.unmatched);
      token.spansOpenAt = text.length;
    }
  }
  const spans: Record<Style, Span[]> = { bold: [], italic: [], underline: [] };
  for (const { style, opener, closer } of matches) {
    spans[style].push([opener.spansOpenAt, closer.spansCloseAt]);
  }
  return {
    text,
    bold: normaliseSpans(spans.bold),
    italic: normaliseSpans(spans.italic),
    underline: normaliseSpans(spans.underline),
  };
}

export function plainOffsets(line: string, columns: readonly number[]): number[] {
  if (!MARKUP.test(line)) return [...columns];
  const tokens = tokenise(line);
  pairDelimiters(tokens.filter(isDelimiter));
  const offsets: number[] = [];
  let source = 0;
  let plain = 0;
  for (const token of tokens) {
    const literal = typeof token === "string";
    const removedBefore = literal ? Number(isEscape(line, source)) : token.usedClosing;
    const kept = literal ? token.length : token.unmatched;
    const end = source + (literal ? removedBefore + kept : token.length);
    for (let column = columns[offsets.length]; column !== undefined && column <= end; ) {
      offsets.push(plain + Math.min(kept, Math.max(0, column - source - removedBefore)));
      column = columns[offsets.length];
    }
    source = end;
    plain += kept;
  }
  return offsets;
}

function isEscape(line: string, at: number): boolean {
  return line[at] === "\\" && ASCII_PUNCTUATION.test(line[at + 1] ?? "");
}

function isDelimiter(token: Token): token is Delimiter {
  return typeof token !== "string";
}

function tokenise(line: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  while (i < line.length) {
    const char = line[i] as string;
    if (isEscape(line, i)) {
      tokens.push(line[i + 1] as string);
      i += 2;
    } else if (char === "*" || char === "_") {
      let end = i;
      while (line[end] === char) end++;
      const before = line[i - 1];
      const after = line[end];
      tokens.push({
        char,
        length: end - i,
        canOpen: after !== undefined && !/\s/.test(after),
        canClose: before !== undefined && !/\s/.test(before),
        unmatched: end - i,
        usedClosing: 0,
        spansCloseAt: 0,
        spansOpenAt: 0,
      });
      i = end;
    } else {
      tokens.push(char);
      i++;
    }
  }
  return tokens;
}

function pairDelimiters(delimiters: readonly Delimiter[]): Match[] {
  const matches: Match[] = [];
  const openers: Delimiter[] = [];
  for (const closer of delimiters) {
    while (closer.canClose && closer.unmatched > 0) {
      const index = findOpener(openers, closer);
      if (index < 0) break;
      const opener = openers[index] as Delimiter;
      const use = closer.char === "*" && opener.unmatched >= 2 && closer.unmatched >= 2 ? 2 : 1;
      const style: Style = closer.char === "_" ? "underline" : use === 2 ? "bold" : "italic";
      matches.push({ style, opener, closer });
      opener.unmatched -= use;
      closer.unmatched -= use;
      closer.usedClosing += use;
      forgetOpenersInside(openers, index);
    }
    if (closer.canOpen && closer.unmatched > 0) openers.push(closer);
  }
  return matches;
}

function forgetOpenersInside(openers: Delimiter[], matched: number): void {
  openers.length = (openers[matched] as Delimiter).unmatched > 0 ? matched + 1 : matched;
}

function findOpener(openers: readonly Delimiter[], closer: Delimiter): number {
  for (let index = openers.length - 1; index >= 0; index--) {
    const opener = openers[index] as Delimiter;
    if (opener.char !== closer.char || opener.unmatched === 0) continue;
    if (!ruleOfThreeForbids(opener, closer)) return index;
  }
  return -1;
}

function ruleOfThreeForbids(opener: Delimiter, closer: Delimiter): boolean {
  const ambiguous = opener.canClose || closer.canOpen;
  const bothMultiples = opener.length % 3 === 0 && closer.length % 3 === 0;
  return (
    closer.char === "*" && ambiguous && (opener.length + closer.length) % 3 === 0 && !bothMultiples
  );
}

export function isUnstyled(styled: StyledText): boolean {
  return STYLES.every((style) => !styled[style]?.length);
}

const MARKERS: Readonly<Record<Style, string>> = { underline: "_", bold: "**", italic: "*" };
const OUTERMOST_FIRST: readonly Style[] = ["underline", "bold", "italic"];
const STYLE_BIT: Readonly<Record<Style, number>> = { bold: 1, italic: 2, underline: 4 };
const STYLES_DROPPED_IN_TURN = [0, STYLE_BIT.italic, STYLE_BIT.italic | STYLE_BIT.bold];

type SpaceStyling = "ownUnderline" | "sharedWithNeighbours" | "none";
const SPACE_STYLINGS_IN_TURN: readonly SpaceStyling[] = [
  "ownUnderline",
  "sharedWithNeighbours",
  "none",
];

export function escapeText(text: string): string {
  return text.replace(/[\\*_]/g, "\\$&").replace(/\[{2,}/g, (run) => "\\[".repeat(run.length));
}

function escapeChar(text: string, i: number): string {
  const char = text[i] as string;
  if (char === "\\" || char === "*" || char === "_") return `\\${char}`;
  if (char === "[" && (text[i - 1] === "[" || text[i + 1] === "[")) return "\\[";
  return char;
}

export function writeInline(styled: StyledText): string {
  if (isUnstyled(styled)) return escapeText(styled.text);
  const wanted = characterStyles(styled);
  for (const dropped of STYLES_DROPPED_IN_TURN) {
    const kept = wanted.map((set) => set & ~dropped);
    for (const spaces of SPACE_STYLINGS_IN_TURN) {
      const written = markUp(styled.text, styleSpaces(styled.text, kept, spaces));
      if (readsBackAs(written, styled.text, kept, spaces)) return written;
    }
  }
  return escapeText(styled.text);
}

function characterStyles(styled: StyledText): Uint8Array {
  const { text } = styled;
  const sets = new Uint8Array(text.length);
  for (const style of STYLES) {
    for (const [start, end] of styled[style] ?? []) {
      for (let i = Math.max(start, 0); i < Math.min(end, text.length); i++) {
        sets[i] = (sets[i] ?? 0) | STYLE_BIT[style];
      }
    }
  }
  styleSurrogatePairsByFirstUnit(text, sets);
  return sets;
}

function styleSurrogatePairsByFirstUnit(text: string, sets: Uint8Array): void {
  for (const { index } of text.matchAll(/[\u{10000}-\u{10FFFF}]/gu)) {
    sets[index + 1] = sets[index] ?? 0;
  }
}

const isSpace = (char: string | undefined) => /\s/.test(char as string);

function styleSpaces(text: string, sets: Uint8Array, styling: SpaceStyling): Uint8Array {
  return sets.map((set, i) => {
    if (!isSpace(text[i])) return set;
    if (styling === "none") return 0;
    let left = i - 1;
    while (left >= 0 && isSpace(text[left])) left--;
    let right = i + 1;
    while (right < text.length && isSpace(text[right])) right++;
    const shared = left >= 0 && right < text.length ? (sets[left] ?? 0) & (sets[right] ?? 0) : 0;
    if (styling === "sharedWithNeighbours") return shared;
    return (shared & ~STYLE_BIT.underline) | (set & STYLE_BIT.underline);
  });
}

function readsBackAs(
  written: string,
  text: string,
  wanted: Uint8Array,
  spaces: SpaceStyling,
): boolean {
  const parsed = parseInline(written);
  if (parsed.text !== text) return false;
  const got = characterStyles(parsed);
  return wanted.every((set, i) => {
    const had = got[i] ?? 0;
    if (!isSpace(text[i])) return set === had;
    return spaces !== "ownUnderline" || (set & STYLE_BIT.underline) === (had & STYLE_BIT.underline);
  });
}

function markUp(text: string, sets: Uint8Array): string {
  const runEnd = (style: Style, from: number) => {
    let end = from;
    while (end < text.length && (sets[end] ?? 0) & STYLE_BIT[style]) end++;
    return end;
  };
  const outlastingFirst = (at: number) => (a: Style, b: Style) =>
    runEnd(b, at) - runEnd(a, at) || OUTERMOST_FIRST.indexOf(a) - OUTERMOST_FIRST.indexOf(b);

  let out = "";
  const open: Style[] = [];
  const emit = (style: Style) => {
    const wouldOpenBoneyard = style !== "underline" && out.endsWith("/");
    if (wouldOpenBoneyard) out = `${out.slice(0, -1)}\\/`;
    out += MARKERS[style];
  };
  const closeFrom = (index: number) => {
    for (const style of open.splice(index).reverse()) emit(style);
  };
  for (let i = 0; i < text.length; i++) {
    const wanted = sets[i] ?? 0;
    const firstUnwanted = open.findIndex((style) => !(wanted & STYLE_BIT[style]));
    if (firstUnwanted >= 0) closeFrom(firstUnwanted);
    if (!isSpace(text[i])) {
      const opening = STYLES.filter(
        (style) => wanted & STYLE_BIT[style] && !open.includes(style),
      ).sort(outlastingFirst(i));
      for (const style of opening) {
        emit(style);
        open.push(style);
      }
    }
    out += escapeChar(text, i);
  }
  closeFrom(0);
  return out;
}

export function visibleStyles(styled: StyledText): string {
  const { text } = styled;
  if (isUnstyled(styled)) return "0".repeat(text.replace(/\s/g, "").length);
  const sets = characterStyles(styled);
  let out = "";
  for (const { 0: run, index } of text.matchAll(/\S+/g)) {
    for (let i = index; i < index + run.length; i++) out += sets[i];
  }
  return out;
}
