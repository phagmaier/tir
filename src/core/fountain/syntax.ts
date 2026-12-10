import { ELEMENT_TYPES, type Element, type ElementType } from "../model.ts";

export const EMPTY_LINE = "  ";
export const PAGE_BREAK = "===";

const HEADING_PREFIX = /^(?:int\.?\/ext|int|ext|est|i\/e)[. ]/i;
export const SCENE_NUMBER = /(?<!\\)#([\p{L}\p{N}.-]+)#\s*$/u;

export function isHeading(line: string): boolean {
  return HEADING_PREFIX.test(line.trimStart());
}

export function isForcedHeading(line: string): boolean {
  return /^\.[\p{L}\p{N}]/u.test(line.trimStart());
}

export function centredText(line: string): string | null {
  const t = line.trim();
  if (t.length < 2 || !t.startsWith(">") || !endsUnescaped(t, "<")) return null;
  return t.slice(1, -1).trim();
}

export function isTransition(line: string): boolean {
  const t = line.trimStart();
  return t.endsWith("TO:") && !/\p{Ll}/u.test(t);
}

export function splitDual(cue: string): { readonly cue: string; readonly dual: boolean } {
  const t = cue.trim();
  if (!endsUnescaped(t, "^")) return { cue: t, dual: false };
  return { cue: t.slice(0, -1).trimEnd(), dual: true };
}

export function isCue(line: string): boolean {
  const name = (splitDual(line).cue.split("(")[0] as string).trim();
  return /[\p{Lu}\p{Lt}]/u.test(name) && !/\p{Ll}/u.test(name);
}

export function isPageBreak(line: string): boolean {
  return /^={3,}$/.test(line.trim());
}

export function isSection(line: string): boolean {
  return line.trimStart().startsWith("#");
}

export function isSynopsis(line: string): boolean {
  return line.trimStart().startsWith("=") && !isPageBreak(line);
}

export function isLyric(line: string): boolean {
  return line.trimStart().startsWith("~");
}

export function keepsIndentation(element: Pick<Element, "type" | "centred">): boolean {
  return element.type === "action" && !element.centred;
}

export function parentheticalOpen(line: string): number {
  const { start } = insideMarkers(line);
  return line[start] === "(" ? start : -1;
}

export function parentheticalClose(line: string): number {
  const { start, end } = insideMarkers(line);
  const at = end - 1;
  return at >= start && line[at] === ")" && !isEscaped(line, at) ? at : -1;
}

function insideMarkers(line: string): { readonly start: number; readonly end: number } {
  const marks = (i: number) => line[i] === "*" || line[i] === "_";
  let start = line.length - line.trimStart().length;
  while (marks(start)) start++;
  let end = line.trimEnd().length;
  while (end > start && marks(end - 1) && !isEscaped(line, end - 1)) end--;
  return { start, end };
}

export const TITLE_KEY = /^(\p{L}[\p{L}\p{N} ()&'’-]*?)\s*:(.*)$/u;
export const TITLE_CONTINUATION = /^(?: {3,}|\t)\S/;

export function typeFromNote(note: string): ElementType | null {
  const match = /^\s*tir:\s*(\w+)\s*$/.exec(note);
  const type = match?.[1];
  return (ELEMENT_TYPES as readonly string[]).includes(type ?? "") ? (type as ElementType) : null;
}

export function typeNote(type: ElementType): string {
  return `[[tir:${type}]]`;
}

function endsUnescaped(text: string, char: string): boolean {
  return text.endsWith(char) && !isEscaped(text, text.length - 1);
}

function isEscaped(text: string, i: number): boolean {
  let slashes = 0;
  for (let k = i - 1; k >= 0 && text[k] === "\\"; k--) slashes++;
  return slashes % 2 === 1;
}
