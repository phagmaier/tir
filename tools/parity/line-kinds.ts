import {
  CHARS_PER_INCH,
  CONTINUED,
  ELEMENT_FORMATS,
  isSpeech,
  MORE,
  PAGE,
  straightApostrophes,
} from "../../src/core/format.ts";
import type { ElementType } from "../../src/core/model.ts";
import { type Building, wraps } from "./building.ts";
import { ACTION_COLUMN, blankRowsBetween, columnAt, type PdfLine } from "./pdf-lines.ts";

const { action, character, dialogue, parenthetical, transition } = ELEMENT_FORMATS;
const DIALOGUE_COLUMN = columnAt(dialogue.left);
const PARENTHETICAL_COLUMN = columnAt(parenthetical.left);
const HUNG_BRACKET_COLUMN = columnAt(parenthetical.left + parenthetical.firstIndent);
const CUE_COLUMN = columnAt(character.left);
const TRANSITION_END = columnAt(transition.right);
const ACTION_CENTRE = columnAt((action.left + action.right) / 2);
const PAGE_CENTRE = columnAt(PAGE.widthIn / 2);
const MOST_TYPED_SPACES = 2;
const SHOT_BLANK_ROWS = 2;
const HEADING = /^(?:int\.?\/ext|int|ext|est|i\/e)[. ]/i;
const SCENE_NUMBER_AT_END = /\s{2,}[A-Z]?\d+[A-Z]*\.?$/;

export interface LineReading {
  readonly type: ElementType;
  readonly text: string;
  readonly centred?: true;
  readonly note?: string;
  readonly sceneNumberDropped?: true;
}

export interface Surroundings {
  readonly above: PdfLine | null;
  readonly current: Building | undefined;
  readonly onFirstPage: boolean;
}

export function inCapitals(text: string): boolean {
  return /\p{L}/u.test(text) && !/\p{Ll}/u.test(text);
}

export function isTitlePage(lines: readonly PdfLine[]): boolean {
  if (lines.some((line) => line.col === ACTION_COLUMN && HEADING.test(line.text))) return false;
  const centred = lines.filter((line) => isCentredOn(PAGE_CENTRE, line));
  return centred.length >= 2 && centred.length * 2 >= lines.length;
}

export function isMore(line: PdfLine): boolean {
  return line.text === MORE && Math.abs(line.col - CUE_COLUMN) <= 1;
}

export function isContinuedCue(line: PdfLine): boolean {
  const plain = (text: string) => straightApostrophes(text).toUpperCase();
  return line.col === CUE_COLUMN && plain(line.text).endsWith(plain(CONTINUED));
}

export function readLine(line: PdfLine, surroundings: Surroundings): LineReading {
  const { col, text } = line;
  const { current } = surroundings;
  if (col === CUE_COLUMN) return { type: "character", text };
  if (col === DIALOGUE_COLUMN) return { type: "dialogue", text };
  if (opensParenthetical(line, current?.type)) return { type: "parenthetical", text };
  if (col === PARENTHETICAL_COLUMN && current?.unclosed) return { type: "parenthetical", text };
  if (col > CUE_COLUMN && col + text.length === TRANSITION_END) return { type: "transition", text };
  const nearActionIndent = col >= ACTION_COLUMN && col <= ACTION_COLUMN + MOST_TYPED_SPACES;
  if (col === ACTION_COLUMN || (nearActionIndent && HEADING.test(text))) {
    return readNearActionIndent(line, surroundings);
  }
  if (isCentredOn(ACTION_CENTRE, line)) return { type: "action", text, centred: true };
  if (col > DIALOGUE_COLUMN && col <= DIALOGUE_COLUMN + MOST_TYPED_SPACES) {
    return { type: "dialogue", text: " ".repeat(col - DIALOGUE_COLUMN) + text };
  }
  if (nearActionIndent) return readNearActionIndent(line, surroundings);
  const inches = (col / CHARS_PER_INCH).toFixed(1);
  const note = `line at ${inches} in not recognised, read as action: "${text}"`;
  return { type: "action", text, note };
}

function isCentredOn(centre: number, { col, text }: PdfLine): boolean {
  return Math.abs(col + text.length / 2 - centre) <= 1;
}

function opensParenthetical({ col, text }: PdfLine, current: ElementType | undefined): boolean {
  if (!text.startsWith("(")) return false;
  const unhungInSpeech = col === PARENTHETICAL_COLUMN && current !== undefined && isSpeech(current);
  return col === HUNG_BRACKET_COLUMN || unhungInSpeech;
}

function readNearActionIndent(line: PdfLine, surroundings: Surroundings): LineReading {
  const reading = readUnindented(line, surroundings);
  return { ...reading, text: " ".repeat(line.col - ACTION_COLUMN) + reading.text };
}

function readUnindented(line: PdfLine, { above, current, onFirstPage }: Surroundings): LineReading {
  const { text } = line;
  if (HEADING.test(text)) {
    return SCENE_NUMBER_AT_END.test(text)
      ? {
          type: "sceneHeading",
          text: text.replace(SCENE_NUMBER_AT_END, ""),
          sceneNumberDropped: true,
        }
      : { type: "sceneHeading", text };
  }
  if (above) {
    const blank = blankRowsBetween(above, line);
    if (blank >= SHOT_BLANK_ROWS && text === text.toUpperCase()) return { type: "shot", text };
    const directlyUnder = blank === 0 ? current : undefined;
    return { type: directlyUnder ? typeDirectlyUnder(directlyUnder, text) : "action", text };
  }
  if (onFirstPage || !inCapitals(text)) return { type: "action", text };
  return {
    type: "action",
    text,
    note: `"${text}" at the top is read as action; it may be a shot`,
  };
}

function typeDirectlyUnder(current: Building, text: string): ElementType {
  const { type } = current;
  if (type === "action" || type === "general") return "action";
  const mayWrap = type === "sceneHeading" || type === "shot";
  return mayWrap && wraps(current, text) ? type : "general";
}
