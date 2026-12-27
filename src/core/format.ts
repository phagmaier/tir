import type { Element, ElementType, TitleField } from "./model.ts";

export const PAGE = {
  widthIn: 8.5,
  heightIn: 11,
  topMarginIn: 1,
  bottomMarginIn: 1,
  leftMarginIn: 1.5,
  rightMarginIn: 1,
  headerIn: 0.5,
} as const;

export const TEXT_RIGHT_IN = PAGE.widthIn - PAGE.rightMarginIn;

export const TITLE_PAGE = {
  centreTopIn: 3.5,
} as const;

export const CENTRED_TITLE_FIELDS = [
  "title",
  "credit",
  "authors",
  "source",
] as const satisfies readonly TitleField[];
export type CentredTitleField = (typeof CENTRED_TITLE_FIELDS)[number];

export const FONT_SIZE_PT = 12;
export const CHARS_PER_INCH = 10;
export const LINES_PER_INCH = 6;
export const POINTS_PER_INCH = 72;
export const LINE_PT = POINTS_PER_INCH / LINES_PER_INCH;
export const CELL_PT = POINTS_PER_INCH / CHARS_PER_INCH;

export interface ElementFormat {
  readonly left: number;
  readonly right: number;
  readonly firstIndent: number;
  readonly width: number;
  readonly firstWidth: number;
  readonly spaceBefore: number;
  readonly align: "left" | "right" | "centre";
  readonly capitals: boolean;
}

type FormatSettings = Pick<ElementFormat, "left" | "right" | "spaceBefore" | "width"> &
  Partial<Pick<ElementFormat, "firstIndent" | "firstWidth" | "align" | "capitals">>;

function format({ left, right, spaceBefore, width, ...more }: FormatSettings): ElementFormat {
  return {
    left,
    right,
    spaceBefore,
    width,
    firstIndent: 0,
    firstWidth: width,
    align: "left",
    capitals: false,
    ...more,
  };
}

export const ELEMENT_FORMATS: Readonly<Record<ElementType, ElementFormat>> = {
  sceneHeading: format({ left: 1.5, right: 7.5, spaceBefore: 2, width: 61, capitals: true }),
  action: format({ left: 1.5, right: 7.5, spaceBefore: 1, width: 61 }),
  character: format({ left: 3.5, right: 7.25, spaceBefore: 1, width: 38, capitals: true }),
  parenthetical: format({
    left: 3.0,
    right: 5.5,
    spaceBefore: 0,
    width: 25,
    firstIndent: -0.1,
    firstWidth: 26,
  }),
  dialogue: format({ left: 2.5, right: 6.0, spaceBefore: 0, width: 35 }),
  transition: format({
    left: 5.5,
    right: 7.1,
    spaceBefore: 1,
    width: 16,
    align: "right",
    capitals: true,
  }),
  shot: format({ left: 1.5, right: 7.5, spaceBefore: 2, width: 61, capitals: true }),
  general: format({ left: 1.5, right: 7.5, spaceBefore: 0, width: 61 }),
};

export function displayedText(type: ElementType, text: string): string {
  return ELEMENT_FORMATS[type].capitals ? capitals(text) : text;
}

export function capitals(text: string): string {
  const upper = text.toUpperCase();
  if (upper.length === text.length) return upper;
  let out = "";
  for (const char of text) out += keepsCase(char) ? char : char.toUpperCase();
  return out;
}

export function keepsCase(char: string): boolean {
  return char.toUpperCase().length !== char.length;
}

export function straightApostrophes(text: string): string {
  return text.replaceAll("’", "'");
}

export const NEXT_ON_RETURN: Readonly<Record<ElementType, ElementType>> = {
  sceneHeading: "action",
  action: "action",
  character: "dialogue",
  parenthetical: "dialogue",
  dialogue: "action",
  transition: "sceneHeading",
  shot: "action",
  general: "general",
};
export const NEXT_ON_TAB: Readonly<Partial<Record<ElementType, ElementType>>> = {
  sceneHeading: "action",
  action: "character",
  character: "transition",
  parenthetical: "dialogue",
  dialogue: "parenthetical",
  transition: "sceneHeading",
};
export const NEXT_ON_TAB_AFTER_TEXT: Readonly<Partial<Record<ElementType, ElementType>>> = {
  ...NEXT_ON_TAB,
  character: "parenthetical",
};

type SpeechType = "character" | "parenthetical" | "dialogue";

export function isSpeech(type: ElementType): type is SpeechType {
  return type === "character" || type === "parenthetical" || type === "dialogue";
}

export interface SpeechRange {
  readonly cue: number;
  readonly end: number;
}

export function speechAt(elements: readonly Element[], cue: number): SpeechRange {
  let end = cue + 1;
  while (end < elements.length) {
    const { type, pageBreakBefore } = elements[end] as Element;
    if (pageBreakBefore || (type !== "parenthetical" && type !== "dialogue")) break;
    end++;
  }
  return { cue, end };
}

export function speechPairedWith(
  elements: readonly Element[],
  left: SpeechRange,
): SpeechRange | undefined {
  const next = elements[left.end];
  return next?.type === "character" && next.dual && !next.pageBreakBefore
    ? speechAt(elements, left.end)
    : undefined;
}

export type Column = "left" | "right";

export const DUAL_FORMATS: Readonly<Record<Column, Readonly<Record<SpeechType, ElementFormat>>>> = {
  left: {
    character: format({
      left: 1.5,
      right: 4.375,
      spaceBefore: 1,
      width: 28,
      align: "centre",
      capitals: true,
    }),
    parenthetical: format({
      left: 1.85,
      right: 4.125,
      spaceBefore: 0,
      width: 22,
      firstIndent: -0.1,
      firstWidth: 23,
    }),
    dialogue: format({ left: 1.5, right: 4.375, spaceBefore: 0, width: 29 }),
  },
  right: {
    character: format({
      left: 4.625,
      right: 7.5,
      spaceBefore: 1,
      width: 28,
      align: "centre",
      capitals: true,
    }),
    parenthetical: format({
      left: 4.975,
      right: 7.25,
      spaceBefore: 0,
      width: 22,
      firstIndent: -0.1,
      firstWidth: 23,
    }),
    dialogue: format({ left: 4.625, right: 7.5, spaceBefore: 0, width: 29 }),
  },
};

export const MORE = "(MORE)";
export const CONTINUED = "(CONT’D)";
const STRAIGHT_CONTINUED = straightApostrophes(CONTINUED);

export function hasContinued(cue: string): boolean {
  return straightApostrophes(cue.toUpperCase()).includes(STRAIGHT_CONTINUED);
}

export const PAGINATION = {
  linesPerPage: 54,
  minSplitLines: 2,
  firstNumberShown: 2,
  numberSuffix: ".",
} as const;
