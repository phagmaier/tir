export const OMITTED = "[…]";

const QUOTED_LENGTH = 120;
const QUOTED_LINES = 4;
const OPENING_LENGTH = 80;
const OPENING_LINES = 2;
const CLOSING_LENGTH = 40;
const LEADING_OMISSION = /^\[…\]\s*/u;
const TRAILING_OMISSION = /\s*\[…\]$/u;
const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });

function opening(text: string): string {
  if (text.length <= OPENING_LENGTH) return text;
  const wordEnd = text.lastIndexOf(" ", OPENING_LENGTH);
  if (wordEnd >= OPENING_LENGTH / 2) return text.slice(0, wordEnd);
  const cut = graphemes
    .segment(text.slice(0, OPENING_LENGTH * 2))
    .containing(OPENING_LENGTH) as Intl.SegmentData;
  return text.slice(0, cut.index);
}

function closing(text: string): string {
  if (text.length <= CLOSING_LENGTH) return text;
  const from = text.length - CLOSING_LENGTH;
  const wordStart = text.indexOf(" ", from - 1) + 1;
  if (wordStart > 0 && text.length - wordStart >= CLOSING_LENGTH / 2) return text.slice(wordStart);
  const { index, segment } = graphemes.segment(text).containing(from) as Intl.SegmentData;
  return text.slice(index === from ? from : index + segment.length);
}

export function quotation(passage: string): string {
  const lines = passage.split("\n");
  if (passage.length <= QUOTED_LENGTH && lines.length <= QUOTED_LINES) return passage;
  const start = opening(lines.slice(0, OPENING_LINES).join("\n"));
  const end = closing(lines.at(-1) ?? "");
  const omitted = passage.slice(start.length, passage.length - end.length);
  const lineBreak = omitted.includes("\n");
  if (!omitted.trim()) return `${start.trimEnd()}${lineBreak ? "\n" : " "}${end.trimStart()}`;
  const omission = lineBreak ? `\n${OMITTED}\n` : ` ${OMITTED} `;
  return `${start.trimEnd().replace(TRAILING_OMISSION, "")}${omission}${end.trimStart().replace(LEADING_OMISSION, "")}`;
}
