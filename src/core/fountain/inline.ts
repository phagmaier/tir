/**
 * Fountain's inline syntax: emphasis and backslash escapes within one line
 * (the Fountain 1.1 spec, "Emphasis"). Emphasis is Markdown-style, so
 * delimiters pair as Markdown pairs them: `*italic*`, `**bold**`,
 * `***bold italic***`, and `_underline_`. A delimiter opens only before a
 * non-space and closes only after one, and nothing carries across a line
 * break. A backslash before ASCII punctuation makes it literal.
 */
import { normaliseSpans, type Span, STYLES, type Style } from "../model.ts";

export interface StyledText {
  readonly text: string;
  readonly bold: Span[];
  readonly italic: Span[];
  readonly underline: Span[];
}

const ASCII_PUNCTUATION = /[!-/:-@[-`{-~]/;

interface Delimiter {
  readonly char: "*" | "_";
  readonly length: number;
  /** Unmatched characters left in the run; matches use its inner side. */
  remaining: number;
  /** The part matched as a closer, before the unmatched characters. */
  closed: number;
  readonly canOpen: boolean;
  readonly canClose: boolean;
  /** Output offsets where its closing and opening uses meet the text. */
  closeAt: number;
  openAt: number;
}

interface Match {
  readonly style: Style;
  readonly opener: Delimiter;
  readonly closer: Delimiter;
}

/** Parses one line and maps any sorted UTF-16 positions to offsets in its plain text. */
export function parseInline(line: string, positions?: number[]): StyledText {
  // Only an escape or an emphasis marker makes a line read as other than it is.
  if (!/[\\*_]/.test(line)) return { text: line, bold: [], italic: [], underline: [] };
  const nodes: (string | Delimiter)[] = [];
  const chars = [...line];
  let i = 0;
  while (i < chars.length) {
    const char = chars[i] as string;
    const next = chars[i + 1];
    if (char === "\\" && next !== undefined && ASCII_PUNCTUATION.test(next)) {
      nodes.push(next);
      i += 2;
    } else if (char === "*" || char === "_") {
      let end = i;
      while (chars[end] === char) end++;
      const before = chars[i - 1];
      const after = chars[end];
      nodes.push({
        char,
        length: end - i,
        remaining: end - i,
        closed: 0,
        canOpen: after !== undefined && !/\s/.test(after),
        canClose: before !== undefined && !/\s/.test(before),
        closeAt: 0,
        openAt: 0,
      });
      i = end;
    } else {
      nodes.push(char);
      i++;
    }
  }

  const matches = pairDelimiters(nodes.filter((node) => typeof node !== "string"));

  let text = "";
  let source = 0;
  let position = 0;
  for (const node of nodes) {
    if (positions && position < positions.length) {
      const plain = typeof node === "string";
      const prefix = plain
        ? Number(line[source] === "\\" && ASCII_PUNCTUATION.test(line[source + 1] ?? ""))
        : node.closed;
      const kept = plain ? node.length : node.remaining;
      const end = source + (plain ? prefix + kept : node.length);
      for (let at = positions[position]; at !== undefined && at <= end; ) {
        positions[position++] = text.length + Math.min(kept, Math.max(0, at - source - prefix));
        at = positions[position];
      }
      source = end;
    }
    if (typeof node === "string") {
      text += node;
    } else {
      node.closeAt = text.length;
      text += node.char.repeat(node.remaining);
      node.openAt = text.length;
    }
  }
  const spans: Record<Style, Span[]> = { bold: [], italic: [], underline: [] };
  for (const { style, opener, closer } of matches)
    spans[style].push([opener.openAt, closer.closeAt]);
  return {
    text,
    bold: normaliseSpans(spans.bold),
    italic: normaliseSpans(spans.italic),
    underline: normaliseSpans(spans.underline),
  };
}

/** Markdown's delimiter pairing, simplified to whitespace flanking. */
function pairDelimiters(delimiters: Delimiter[]): Match[] {
  const matches: Match[] = [];
  const openers: Delimiter[] = [];
  for (const closer of delimiters) {
    if (closer.canClose) {
      while (closer.remaining > 0) {
        const index = findOpener(openers, closer);
        if (index < 0) break;
        const opener = openers[index] as Delimiter;
        const use = closer.char === "*" && opener.remaining >= 2 && closer.remaining >= 2 ? 2 : 1;
        const style: Style = closer.char === "_" ? "underline" : use === 2 ? "bold" : "italic";
        matches.push({ style, opener, closer });
        opener.remaining -= use;
        closer.remaining -= use;
        closer.closed += use;
        // Delimiters between a matched pair can no longer open.
        openers.length = opener.remaining > 0 ? index + 1 : index;
      }
    }
    if (closer.canOpen && closer.remaining > 0) openers.push(closer);
  }
  return matches;
}

function findOpener(openers: readonly Delimiter[], closer: Delimiter): number {
  for (let index = openers.length - 1; index >= 0; index--) {
    const opener = openers[index] as Delimiter;
    if (opener.char !== closer.char || opener.remaining === 0) continue;
    // Markdown's "rule of three": a run that can both open and close does
    // not pair with one whose lengths sum to a multiple of three.
    const ambiguous = opener.canClose || closer.canOpen;
    const sum = opener.length + closer.length;
    if (
      closer.char === "*" &&
      ambiguous &&
      sum % 3 === 0 &&
      !(opener.length % 3 === 0 && closer.length % 3 === 0)
    ) {
      continue;
    }
    return index;
  }
  return -1;
}

const MARKERS: Record<Style, string> = { underline: "_", bold: "**", italic: "*" };
// Among styles opening together, underline goes outermost.
const OPEN_ORDER: readonly Style[] = ["underline", "bold", "italic"];

/** Escapes the characters Fountain would read as emphasis, an escape or a note. */
export function escapeText(text: string): string {
  // What `escapeChar` makes of each character: a "[" beside another is in a
  // run of them. No lookbehind: WebKit runs one slowly (findings, "Typing baseline").
  return text.replace(/[\\*_]/g, "\\$&").replace(/\[{2,}/g, (run) => "\\[".repeat(run.length));
}

function escapeChar(text: string, i: number): string {
  const char = text[i] as string;
  if (char === "\\" || char === "*" || char === "_") return `\\${char}`;
  // Every "[" beside another is escaped, so no "[[" (a note) survives.
  if (char === "[" && (text[i - 1] === "[" || text[i + 1] === "[")) return "\\[";
  return char;
}

/**
 * Writes one line of styled text as Fountain. The text always comes back
 * exactly, and every non-space character keeps its styles, with one
 * exception: Markdown cannot express every crossing of bold and italic
 * (bold "ab" with italic "bc" needs a run like `****` that pairs
 * differently), so such a line loses its italic, then its bold. A space
 * keeps its underline, which shows on paper, wherever a marker can mark
 * it; a marker beside a space does not pair, so an underline that starts
 * or ends on a space stops at the word. Bold and italic on spaces, which
 * do not show, follow the words around them.
 */
export function writeInline(styled: StyledText): string {
  // Without styles every attempt below writes the escaped text, the last resort.
  if (STYLES.every((style) => styled[style].length === 0)) return escapeText(styled.text);
  const wanted = styleSets(styled);
  for (const dropped of [0, BIT.italic, BIT.italic | BIT.bold]) {
    const kept = wanted.map((set) => set & ~dropped);
    // Spaces first keep their own underline and take the bold and italic
    // their neighbours share, so a style runs on across words; failing
    // that, they take all their neighbours share, then nothing.
    for (const spaces of ["underline", "shared", "none"] as const) {
      const written = markUp(styled.text, fillSpaces(styled.text, kept, spaces));
      if (readsBackAs(written, styled.text, kept, spaces === "underline")) return written;
    }
  }
  return escapeText(styled.text);
}

/** Text with the spans of each style it carries, as a line or an element holds them. */
type Styled = { readonly text: string } & { readonly [S in Style]?: readonly Span[] };

/** The styles of one character, a bit for each. */
const BIT: Readonly<Record<Style, number>> = { bold: 1, italic: 2, underline: 4 };

/** Each character's styles, as `BIT`s. */
function styleSets(styled: Styled): Uint8Array {
  const { text } = styled;
  const sets = new Uint8Array(text.length);
  for (const style of STYLES) {
    for (const [start, end] of styled[style] ?? []) {
      for (let i = Math.max(start, 0); i < Math.min(end, text.length); i++) {
        sets[i] = (sets[i] ?? 0) | BIT[style];
      }
    }
  }
  // Match FDX and the page: a supplementary character takes the style of
  // its first UTF-16 unit, so a marker never splits its surrogate pair.
  for (const { index } of text.matchAll(/[\u{10000}-\u{10FFFF}]/gu)) {
    sets[index + 1] = sets[index] ?? 0;
  }
  return sets;
}

function fillSpaces(
  text: string,
  sets: Uint8Array,
  mode: "underline" | "shared" | "none",
): Uint8Array {
  const isSpace = (i: number) => /\s/.test(text[i] as string);
  return sets.map((set, i) => {
    if (!isSpace(i)) return set;
    if (mode === "none") return 0;
    let left = i - 1;
    while (left >= 0 && isSpace(left)) left--;
    let right = i + 1;
    while (right < text.length && isSpace(right)) right++;
    const shared = left >= 0 && right < text.length ? (sets[left] ?? 0) & (sets[right] ?? 0) : 0;
    if (mode === "shared") return shared;
    return (shared & ~BIT.underline) | (set & BIT.underline);
  });
}

/**
 * Whether `written` reads back as `text` with the styles wanted on its
 * visible characters, and on its spaces' underline when `underlinedSpaces`.
 */
function readsBackAs(
  written: string,
  text: string,
  wanted: Uint8Array,
  underlinedSpaces: boolean,
): boolean {
  const parsed = parseInline(written);
  if (parsed.text !== text) return false;
  const got = styleSets(parsed);
  return wanted.every((set, i) => {
    const had = got[i] ?? 0;
    if (!/\s/.test(text[i] as string)) return set === had;
    return !underlinedSpaces || (set & BIT.underline) === (had & BIT.underline);
  });
}

function markUp(text: string, sets: Uint8Array): string {
  // Where the run of each style covering a position ends.
  const runEnd = (style: Style, from: number) => {
    let end = from;
    while (end < text.length && (sets[end] ?? 0) & BIT[style]) end++;
    return end;
  };

  let out = "";
  const open: Style[] = [];
  const emit = (style: Style) => {
    // A "/" before a "*" marker would open boneyard, `/* … */`.
    if (style !== "underline" && out.endsWith("/")) out = `${out.slice(0, -1)}\\/`;
    out += MARKERS[style];
  };
  const closeFrom = (index: number) => {
    for (const style of open.splice(index).reverse()) emit(style);
  };
  for (let i = 0; i < text.length; i++) {
    const wanted = sets[i] ?? 0;
    const firstUnwanted = open.findIndex((style) => !(wanted & BIT[style]));
    if (firstUnwanted >= 0) closeFrom(firstUnwanted);
    // A marker opens only before a visible character, so at a space any
    // style closed above for nesting reopens at the next word instead.
    if (!/\s/.test(text[i] as string)) {
      // Styles whose runs end later open first, so nested runs never need
      // closing and reopening.
      const opening = STYLES.filter((style) => wanted & BIT[style] && !open.includes(style)).sort(
        (a, b) => runEnd(b, i) - runEnd(a, i) || OPEN_ORDER.indexOf(a) - OPEN_ORDER.indexOf(b),
      );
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

/**
 * The styles of each visible character of `styled`, in order, one digit
 * each (its `BIT`s): equal for two texts with the same visible characters
 * exactly when the page shows them styled alike.
 */
export function visibleStyles(styled: Styled): string {
  const { text } = styled;
  if (STYLES.every((style) => !styled[style]?.length)) {
    return "0".repeat(text.replace(/\s/g, "").length);
  }
  const sets = styleSets(styled);
  let out = "";
  for (const { 0: run, index } of text.matchAll(/\S+/g)) {
    for (let i = index; i < index + run.length; i++) out += sets[i];
  }
  return out;
}
