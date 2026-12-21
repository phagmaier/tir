import { displayedText, straightApostrophes } from "./format.ts";
import { cueNameRange } from "./formatting-check.ts";
import type { ElementType, Span } from "./model.ts";

export type FindScope = "all" | "dialogue" | "character" | "sceneHeading" | "action";

export interface FindQuery {
  readonly scope?: FindScope;
  readonly text: string;
  readonly matchCase: boolean;
  readonly wholeWord: boolean;
}

export type Finder = (type: ElementType, text: string) => readonly Span[];

const NO_MATCHES: readonly Span[] = [];

interface Split {
  readonly normalized: number;
  readonly typed: number;
}

const WORD_ENDS = /[\p{L}\p{M}\p{N}]$/u;
const WORD_STARTS = /^[\p{L}\p{M}\p{N}]/u;
const REGEXP_SYNTAX = /[\\^$.*+?()[\]{}|/]/g;
const LONGEST_CHARACTER = 2;
const LAST_SINGLE_UNIT_CHARACTER = 0xffff;

const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });

export function finder({ text, matchCase, wholeWord, scope = "all" }: FindQuery): Finder | null {
  if (!text) return null;
  const literal = straightApostrophes(text).normalize("NFC").replace(REGEXP_SYNTAX, "\\$&");
  const pattern = new RegExp(literal, matchCase ? "gu" : "giu");
  return (type, typed) => {
    if (scope !== "all" && scope !== type) return NO_MATCHES;
    const name = scope === "character" ? cueNameRange(typed) : null;
    const offset = name?.[0] ?? 0;
    const eligible = name ? typed.slice(offset, name[1]) : typed;
    const shown = straightApostrophes(displayedText(type, eligible));
    const normalized = shown.normalize("NFC");
    const differs = normalized !== shown;
    let offsets: number[] | undefined;
    const spans: Span[] = [];
    pattern.lastIndex = 0;
    for (let match = pattern.exec(normalized); match; match = pattern.exec(normalized)) {
      const start = match.index;
      const end = start + match[0].length;
      if (!wholeWord || (!joins(normalized, start) && !joins(normalized, end))) {
        if (differs) offsets ??= typedOffsets(shown);
        const from = offsets ? offsets[start] : start;
        const to = offsets ? offsets[end] : end;
        if (from !== undefined && to !== undefined) {
          spans.push([offset + from, offset + to]);
          continue;
        }
      }
      pattern.lastIndex = afterCharacterAt(normalized, start);
    }
    return spans;
  };
}

function typedOffsets(shown: string): number[] {
  const offsets: number[] = [];
  let at = 0;
  for (const { segment, index } of graphemes.segment(shown)) {
    offsets[at] = index;
    const normalized = segment.normalize("NFC");
    if (normalized === segment) {
      for (let i = 1; i < segment.length; i++) offsets[at + i] = index + i;
    } else {
      for (const split of contiguousSplits(segment, normalized)) {
        offsets[at + split.normalized] = index + split.typed;
      }
    }
    at += normalized.length;
  }
  offsets[at] = shown.length;
  return offsets;
}

function contiguousSplits(segment: string, normalized: string): Split[] {
  const splits: Split[] = [];
  let typed = 0;
  for (const char of segment) {
    typed += char.length;
    if (typed === segment.length) break;
    const before = segment.slice(0, typed).normalize("NFC");
    if (!normalized.startsWith(before)) continue;
    const after = segment.slice(typed).normalize("NFC");
    if (before.length + after.length === normalized.length && normalized.endsWith(after)) {
      splits.push({ normalized: before.length, typed });
    }
  }
  return splits;
}

function afterCharacterAt(text: string, at: number): number {
  const step =
    (text.codePointAt(at) as number) > LAST_SINGLE_UNIT_CHARACTER ? LONGEST_CHARACTER : 1;
  return at + step;
}

function joins(text: string, at: number): boolean {
  return (
    WORD_ENDS.test(text.slice(Math.max(0, at - LONGEST_CHARACTER), at)) &&
    WORD_STARTS.test(text.slice(at, at + LONGEST_CHARACTER))
  );
}
