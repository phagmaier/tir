import {
  CONTINUED,
  ELEMENT_FORMATS,
  FONT_SIZE_PT,
  LINES_PER_INCH,
  MORE,
  PAGE,
  straightApostrophes,
} from "../format.ts";
import type { ElementType, Style, TitleField } from "../model.ts";

export const TYPE_NAMES: Readonly<Record<ElementType, string>> = {
  sceneHeading: "Scene Heading",
  action: "Action",
  character: "Character",
  parenthetical: "Parenthetical",
  dialogue: "Dialogue",
  transition: "Transition",
  shot: "Shot",
  general: "General",
};

export const STYLE_NAMES: Readonly<Record<Style, string>> = {
  bold: "Bold",
  italic: "Italic",
  underline: "Underline",
};

export const ALL_CAPS = "AllCaps";

export const TITLE_FIELDS = [
  "title",
  "credit",
  "authors",
  "source",
  "contact",
  "draftDate",
] as const satisfies readonly TitleField[];

export const CENTRED_FIELDS = [
  "title",
  "credit",
  "authors",
  "source",
] as const satisfies readonly TitleField[];
export type CentredField = (typeof CENTRED_FIELDS)[number];

const POINTS_PER_INCH = 72;
const LINE_PT = POINTS_PER_INCH / LINES_PER_INCH;
const FINAL_DRAFT_FOOTER_MARGIN_PT = 36;

export const FONT = { Font: "Courier Final Draft", Size: String(FONT_SIZE_PT) } as const;

export type ParagraphSetting =
  | "Alignment"
  | "FirstIndent"
  | "LeftIndent"
  | "RightIndent"
  | "SpaceBefore"
  | "Spacing"
  | "Leading";

export function paragraphSpec(type: ElementType): Readonly<Record<ParagraphSetting, string>> {
  const { align, firstIndent, left, right, spaceBefore } = ELEMENT_FORMATS[type];
  return {
    Alignment: align === "right" ? "Right" : "Left",
    FirstIndent: firstIndent.toFixed(2),
    LeftIndent: left.toFixed(2),
    RightIndent: right.toFixed(2),
    SpaceBefore: String(spaceBefore * LINE_PT),
    Spacing: "1",
    Leading: "Regular",
  };
}

export const PAGE_SIZE = {
  Width: PAGE.widthIn.toFixed(2),
  Height: PAGE.heightIn.toFixed(2),
} as const;

export const MARGINS = {
  TopMargin: String(PAGE.topMarginIn * POINTS_PER_INCH),
  BottomMargin: String(PAGE.bottomMarginIn * POINTS_PER_INCH),
  HeaderMargin: String(PAGE.headerIn * POINTS_PER_INCH),
  FooterMargin: String(FINAL_DRAFT_FOOTER_MARGIN_PT),
} as const;

export const DIALOGUE_BREAKS = {
  AutomaticCharacterContinueds: "No",
  BottomOfPage: "Yes",
  TopOfNext: "Yes",
  DialogueBottom: MORE,
  DialogueTop: straightApostrophes(CONTINUED),
} as const;

export const SCENE_BREAKS = {
  ContinuedNumber: "No",
  SceneBottom: "(CONTINUED)",
  SceneBottomOfPage: "No",
  SceneTop: "CONTINUED:",
  SceneTopOfNext: "No",
} as const;
