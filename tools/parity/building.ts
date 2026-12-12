import type { ElementFormat } from "../../src/core/format.ts";
import type { Element, ElementType } from "../../src/core/model.ts";
import type { LineReading } from "./line-kinds.ts";
import { blankRowsBetween, type PdfLine } from "./pdf-lines.ts";

export interface Building {
  readonly type: ElementType;
  readonly format: ElementFormat;
  readonly centred: boolean;
  readonly dual: boolean;
  text: string;
  startOnThisPage: number;
  lastLine: string;
  onFirstLine: boolean;
  unclosed: boolean;
}

type Opening = Pick<Building, "type" | "text" | "format"> &
  Partial<Pick<Building, "centred" | "dual">>;

export function building({ type, text, format, centred = false, dual = false }: Opening): Building {
  return {
    type,
    format,
    centred,
    dual,
    text,
    startOnThisPage: 0,
    lastLine: text,
    onFirstLine: true,
    unclosed: leavesBracketOpen(type, text),
  };
}

export function built({ type, text, centred, dual }: Building): Element {
  return { type, text, ...(centred ? { centred } : {}), ...(dual ? { dual } : {}) };
}

export type Place = "new" | "wrap" | "break" | "next page";

export interface PlaceContext {
  readonly above: PdfLine | null;
  readonly current: Building | undefined;
  readonly underRepeatedCue: boolean;
}

export function placeOf(
  line: PdfLine,
  { type, centred }: LineReading,
  { above, current, underRepeatedCue }: PlaceContext,
): Place {
  if (current?.type !== type) return "new";
  if (!above) {
    const speechGoesOn = type === "dialogue" && underRepeatedCue;
    const actionMayGoOn = type === "action" && !current.centred && !centred;
    return speechGoesOn || actionMayGoOn ? "next page" : "new";
  }
  if (blankRowsBetween(above, line) !== 0) return "new";
  if (type === "parenthetical" && !current.unclosed) return "new";
  if (wraps(current, line.text)) return "wrap";
  return type === "sceneHeading" || type === "transition" || type === "shot" ? "new" : "break";
}

export function wraps(current: Building, text: string): boolean {
  if (breaksWord(current, text)) return true;
  const word = text.trimStart().split(" ")[0] ?? "";
  return current.lastLine.length + 1 + word.length > lastLineWidth(current);
}

export function joinLine(current: Building, text: string, how: "wrap" | "break"): number {
  const word = text.split(" ")[0] ?? "";
  const wouldHaveFittedWhole = current.lastLine.length + word.length <= lastLineWidth(current);
  if (how === "break") current.text += "\n";
  else if (!breaksWord(current, text) || wouldHaveFittedWhole) current.text += " ";
  const offset = current.text.length;
  current.text += text;
  current.lastLine = text;
  current.onFirstLine = false;
  current.unclosed = leavesBracketOpen(current.type, text);
  return offset;
}

export function joinAcrossPage(current: Building, text: string): number {
  current.startOnThisPage = joinLine(current, text, "wrap");
  return current.startOnThisPage;
}

function leavesBracketOpen(type: ElementType, text: string): boolean {
  return type === "parenthetical" && !text.endsWith(")");
}

function lastLineWidth({ onFirstLine, format }: Building): number {
  return onFirstLine ? format.firstWidth : format.width;
}

function breaksWord({ lastLine }: Building, next: string): boolean {
  const endsWithWordHyphen = /[^\s-]-$|[^\s]--$/.test(lastLine);
  return endsWithWordHyphen && /^\p{Ll}/u.test(next);
}
