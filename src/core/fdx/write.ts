import {
  ELEMENT_FORMATS,
  LINES_PER_INCH,
  NEXT_ON_RETURN,
  NEXT_ON_TAB,
  PAGE,
  PAGINATION,
  TITLE_PAGE,
} from "../format.ts";
import { type Element, type Script, STYLES, type TitleField, type TitlePage } from "../model.ts";
import { characterStyles, isUnstyled, STYLE_BIT } from "../styled-text.ts";
import {
  ALL_CAPS,
  CENTRED_FIELDS,
  DIALOGUE_BREAKS,
  FONT,
  MARGINS,
  PAGE_SIZE,
  paragraphSpec,
  SCENE_BREAKS,
  STYLE_NAMES,
  TYPE_NAMES,
} from "./format.ts";

const XML_ENTITIES: Readonly<Record<string, string>> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&apos;",
  "\r": "&#13;",
  "\n": "&#10;",
  "\t": "&#9;",
};

function escapeXml(text: string): string {
  if (/[^\t\n\r\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/u.test(text)) {
    throw new Error("The draft contains a character Final Draft XML cannot represent.");
  }
  return text.replace(/[&<>"'\r\n\t]/g, (character) => XML_ENTITIES[character] as string);
}

function attributes(values: Readonly<Record<string, string>>): string {
  return Object.entries(values)
    .map(([name, value]) => `${name}="${escapeXml(value)}"`)
    .join(" ");
}

const TYPE_ORDER = [
  "general",
  "sceneHeading",
  "action",
  "character",
  "parenthetical",
  "dialogue",
  "transition",
  "shot",
] as const;

const FONT_ATTRIBUTES = attributes(FONT);
const SINGLE_SPACED = 'Leading="Regular" Spacing="1" StartsNewPage="No"';
const TAB_RUN = "<Text>&#9;</Text>";
const elementSettings = TYPE_ORDER.map((type, shortcut) => {
  const tab = NEXT_ON_TAB[type];
  return `  <ElementSettings Type="${TYPE_NAMES[type]}">
    <FontSpec ${FONT_ATTRIBUTES} Style="${ELEMENT_FORMATS[type].capitals ? ALL_CAPS : ""}"/>
    <ParagraphSpec ${attributes(paragraphSpec(type))} StartsNewPage="No"/>
    <Behavior PaginateAs="${TYPE_NAMES[type === "shot" ? "sceneHeading" : type]}" ReturnKey="${TYPE_NAMES[NEXT_ON_RETURN[type]]}"${tab ? ` TabKey="${TYPE_NAMES[tab]}"` : ""} Shortcut="${shortcut}" WinShortcut="${shortcut}"/>
  </ElementSettings>`;
}).join("\n");

const pageLayout = `  <PageLayout ${attributes(MARGINS)} DocumentLeading="Normal" BreakDialogueAndActionAtSentences="Yes" UsesSmartQuotes="Yes">
    <PageSize ${attributes(PAGE_SIZE)}/>
  </PageLayout>`;

const pageHeader = `  <HeaderAndFooter HeaderVisible="Yes" HeaderFirstPage="No" FooterVisible="No" FooterFirstPage="No" StartingPage="1">
    <Header>
      <Paragraph Alignment="Left" FirstIndent="0.00" LeftIndent="1.25" RightIndent="-1.00" SpaceBefore="0" ${SINGLE_SPACED}>${TAB_RUN}${TAB_RUN}<DynamicLabel Type="Page #" ${FONT_ATTRIBUTES}/><Text>${PAGINATION.numberSuffix}</Text><Tabstops><Tabstop Position="4.50" Type="Center"/><Tabstop Position="7.25" Type="Right"/></Tabstops></Paragraph>
    </Header>
    <Footer/>
  </HeaderAndFooter>`;
const continueds = `  <MoresAndContinueds>
    <FontSpec ${FONT_ATTRIBUTES} Style=""/>
    <DialogueBreaks ${attributes(DIALOGUE_BREAKS)}/>
    <SceneBreaks ${attributes(SCENE_BREAKS)}/>
  </MoresAndContinueds>`;

function textRun(text: string, style = ""): string {
  return `<Text${style ? ` Style="${style}"` : ""}>${escapeXml(text)}</Text>`;
}

function fieldRun(field: TitleField, text: string): string {
  const style = field === "title" ? ` Style="${ALL_CAPS}"` : "";
  return `<Text${style} TirTitleField="${field}">${escapeXml(text)}</Text>`;
}

const RUN_STYLES = Array.from({ length: 1 << STYLES.length }, (_, set) =>
  STYLES.filter((style) => set & STYLE_BIT[style])
    .map((style) => STYLE_NAMES[style])
    .join("+"),
);
const CAPITALS_RUN_STYLES = RUN_STYLES.map((style) => style && `${style}+${ALL_CAPS}`);

function elementRuns(element: Element): string {
  const { text } = element;
  if (isUnstyled(element)) return textRun(text);
  const sets = characterStyles(element);
  const styles = ELEMENT_FORMATS[element.type].capitals ? CAPITALS_RUN_STYLES : RUN_STYLES;
  let runs = "";
  for (let start = 0; start < text.length; ) {
    const set = sets[start] as number;
    let end = start + 1;
    while (end < text.length && sets[end] === set) end++;
    runs += textRun(text.slice(start, end), styles[set]);
    start = end;
  }
  return runs;
}

const NEW_PAGE = ' StartsNewPage="Yes"';

interface ParagraphMarks {
  readonly pageBreak: boolean;
  readonly tirDual: boolean;
}

const ownMarks = (element: Element): ParagraphMarks => ({
  pageBreak: !!element.pageBreakBefore,
  tirDual: !!element.dual,
});

function paragraph(element: Element, { pageBreak, tirDual }: ParagraphMarks): string {
  const alignment = element.centred ? ' Alignment="Center"' : "";
  const dual = tirDual ? ' TirDual="Yes"' : "";
  return `<Paragraph Type="${TYPE_NAMES[element.type]}"${alignment}${pageBreak ? NEW_PAGE : ""}${dual}>${elementRuns(element)}</Paragraph>`;
}

function speechEnd(elements: readonly Element[], cue: number): number {
  let end = cue + 1;
  while (end < elements.length) {
    const next = elements[end];
    if (next?.pageBreakBefore || (next?.type !== "parenthetical" && next?.type !== "dialogue"))
      break;
    end++;
  }
  return end;
}

function pairsWithSpeechBefore(cue: Element | undefined): boolean {
  return cue?.type === "character" && !!cue.dual && !cue.pageBreakBefore;
}

function dualPair(left: readonly Element[], right: readonly Element[]): string[] {
  const lines = [
    `    <Paragraph${(left[0] as Element).pageBreakBefore ? NEW_PAGE : ""}><DualDialogue>`,
  ];
  for (const speech of left) {
    lines.push(`      ${paragraph(speech, { pageBreak: false, tirDual: !!speech.dual })}`);
  }
  for (const speech of right) {
    lines.push(`      ${paragraph(speech, { pageBreak: false, tirDual: false })}`);
  }
  lines.push("    </DualDialogue></Paragraph>");
  return lines;
}

function writeContent(elements: readonly Element[]): string {
  const lines = ["  <Content>"];
  for (let i = 0; i < elements.length; ) {
    const element = elements[i] as Element;
    if (element.type !== "character") {
      lines.push(`    ${paragraph(element, ownMarks(element))}`);
      i++;
      continue;
    }
    const rightCue = speechEnd(elements, i);
    if (pairsWithSpeechBefore(elements[rightCue])) {
      const end = speechEnd(elements, rightCue);
      lines.push(...dualPair(elements.slice(i, rightCue), elements.slice(rightCue, end)));
      i = end;
      continue;
    }
    for (; i < rightCue; i++) {
      const speech = elements[i] as Element;
      lines.push(`    ${paragraph(speech, ownMarks(speech))}`);
    }
  }
  lines.push("  </Content>");
  return lines.join("\n");
}

const TITLE_RIGHT = (PAGE.widthIn - PAGE.rightMarginIn).toFixed(2);
function titleRow(alignment: string, runs: string): string {
  return `      <Paragraph Alignment="${alignment}" FirstIndent="0.00" LeftIndent="${PAGE.leftMarginIn.toFixed(2)}" RightIndent="${TITLE_RIGHT}" SpaceBefore="0" ${SINGLE_SPACED}>${runs}</Paragraph>`;
}
const BLANK_ROW = titleRow("Left", textRun(""));
const TITLE_TOP_ROWS = (TITLE_PAGE.centreTopIn - PAGE.topMarginIn) * LINES_PER_INCH;
const RIGHT_TAB_STOP = `<Tabstops><Tabstop Position="${TITLE_RIGHT}" Type="Right"/></Tabstops>`;

function writeTitlePage(page: TitlePage): string {
  const hiddenDate = !page.showDraftDate && page.draftDate;
  const lines = [
    `  <TitlePage${hiddenDate ? ` TirHiddenDraftDate="${escapeXml(hiddenDate)}"` : ""}>`,
    '    <HeaderAndFooter HeaderVisible="No" FooterVisible="No"/>',
    "    <Content>",
  ];
  const rows: string[] = Array(TITLE_TOP_ROWS).fill(BLANK_ROW);
  for (const field of CENTRED_FIELDS) {
    if (field !== "title") {
      if (!page[field]) continue;
      rows.push(BLANK_ROW);
    }
    for (const line of page[field].split("\n"))
      rows.push(titleRow("Center", fieldRun(field, line)));
  }

  const contact = page.contact ? page.contact.split("\n") : [];
  const date = page.showDraftDate ? page.draftDate.split("\n") : [];
  const bottomRows = Math.max(contact.length, date.length);
  if (bottomRows) {
    while (rows.length < PAGINATION.linesPerPage - bottomRows) rows.push(BLANK_ROW);
    for (let row = -bottomRows; row < 0; row++) {
      const left = contact.at(row);
      const right = date.at(row);
      if (left === undefined) rows.push(titleRow("Right", fieldRun("draftDate", right as string)));
      else if (right === undefined) rows.push(titleRow("Left", fieldRun("contact", left)));
      else {
        const columns = `${fieldRun("contact", left)}${TAB_RUN}${fieldRun("draftDate", right)}`;
        rows.push(titleRow("Left", `${columns}${RIGHT_TAB_STOP}`));
      }
    }
  }
  return [...lines, ...rows, "    </Content>", "  </TitlePage>"].join("\n");
}

export function writeFdx(script: Script): string {
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<FinalDraft DocumentType="Script" Template="No" Version="6">',
    writeContent(script.elements),
    pageHeader,
    pageLayout,
    elementSettings,
    writeTitlePage(script.titlePage),
    continueds,
    "</FinalDraft>\n",
  ].join("\n");
}
