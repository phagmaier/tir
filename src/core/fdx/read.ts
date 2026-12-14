import { SaxesParser } from "saxes";
import {
  CENTRED_TITLE_FIELDS,
  type CentredTitleField,
  ELEMENT_FORMATS,
  straightApostrophes,
} from "../format.ts";
import { type LeftOut, OmissionBudget, type ScriptRead } from "../import-report.ts";
import {
  ELEMENT_TYPES,
  type Element,
  type ElementType,
  type Span,
  STYLES,
  type Style,
  TITLE_FIELDS,
  type TitleField,
  type TitlePage,
} from "../model.ts";
import { withoutControlCharacters } from "../styled-text.ts";
import {
  ALL_CAPS,
  DIALOGUE_BREAKS,
  FONT,
  MARGINS,
  PAGE_SIZE,
  type ParagraphSetting,
  paragraphSpec,
  SCENE_BREAKS,
  SINGLE_SPACING,
  STYLE_NAMES,
  TITLE_INDENTS,
  TYPE_NAMES,
} from "./format.ts";

const MAX_SOURCE_CODE_UNITS = 8 * 1024 * 1024;
const MAX_DEPTH = 64;
const MAX_RETAINED_NODES = 50_000;

const TYPES = new Map(ELEMENT_TYPES.map((type) => [TYPE_NAMES[type], type] as const));

type Attrs = Readonly<Record<string, string>>;

interface Node {
  readonly name: string;
  readonly attrs: Attrs;
  readonly children: Node[];
  text?: string;
}

const RETAINED_CHILDREN: Readonly<Record<string, readonly string[]>> = {
  FinalDraft: [
    "Content",
    "TitlePage",
    "Revisions",
    "DeletedText",
    "UnanchoredScriptNotes",
    "PageLayout",
    "ElementSettings",
    "MoresAndContinueds",
    "HeaderAndFooter",
  ],
  Content: ["Paragraph", "DualDialogue"],
  TitlePage: ["Content"],
  Paragraph: ["Text", "DualDialogue", "ScriptNote", "DynamicLabel"],
  DualDialogue: ["Paragraph"],
  Revisions: ["Revision"],
  DeletedText: ["DeletedTextLocation"],
  UnanchoredScriptNotes: ["ScriptNote"],
  ScriptNote: ["Paragraph"],
  PageLayout: ["PageSize"],
  ElementSettings: ["FontSpec", "ParagraphSpec"],
  MoresAndContinueds: ["DialogueBreaks", "SceneBreaks"],
  HeaderAndFooter: ["Header", "Footer"],
  Header: ["Paragraph"],
  Footer: ["Paragraph"],
};

const first = (node: Node | undefined, name: string) =>
  node?.children.find((child) => child.name === name);

function parse(source: string): Node {
  if (source.length > MAX_SOURCE_CODE_UNITS) {
    throw new Error("The Final Draft file is too large to import.");
  }
  const parser = new SaxesParser();
  const stack: (Node | undefined)[] = [];
  let root: Node | undefined;
  let retainedNodes = 0;
  parser.on("error", (error) => {
    throw new Error(`The Final Draft file contains invalid XML (${error.message}).`);
  });
  parser.on("doctype", () => {
    throw new Error("Tir cannot import a Final Draft file containing a DOCTYPE declaration.");
  });
  parser.on("opentag", ({ name, attributes: attrs }) => {
    const depth = stack.length;
    if (depth >= MAX_DEPTH) throw new Error("The Final Draft file is nested too deeply to import.");
    const parent = stack[depth - 1];
    const children =
      parent && Object.hasOwn(RETAINED_CHILDREN, parent.name)
        ? RETAINED_CHILDREN[parent.name]
        : undefined;
    const keep = depth === 0 || children?.includes(name);
    if (keep && ++retainedNodes > MAX_RETAINED_NODES) {
      throw new Error("The Final Draft file contains too many screenplay records to import.");
    }
    const node: Node | undefined = keep ? { name, attrs, children: [] } : undefined;
    if (depth === 0) root = node;
    else if (node) parent?.children.push(node);
    stack.push(node);
  });
  parser.on("closetag", () => stack.pop());
  const text = (value: string) => {
    const node = stack.at(-1);
    if (node?.name === "Text") node.text = (node.text ?? "") + withoutControlCharacters(value);
  };
  parser.on("text", text);
  parser.on("cdata", text);
  parser.write(source).close();

  if (root?.name !== "FinalDraft" || (root.attrs.DocumentType ?? "Script") !== "Script") {
    throw new Error("This is not a Final Draft screenplay.");
  }
  return root;
}

function paragraphText(paragraph: Node): string {
  let text = "";
  for (const child of paragraph.children) if (child.name === "Text") text += child.text ?? "";
  return text;
}

function noteText(note: Node): string {
  return note.children.map(paragraphText).join("\n").trim() || note.attrs.Name || "";
}

type Report = (
  kind: LeftOut["kind"],
  text: string,
  at: LeftOut["at"],
  offset?: LeftOut["offset"],
) => void;
type ReportRevision = (
  id: string | undefined,
  at: LeftOut["at"],
  offset?: LeftOut["offset"],
) => void;

interface Template {
  readonly font: Attrs | undefined;
  readonly paragraph: Attrs | undefined;
}

interface Reader {
  readonly report: Report;
  readonly reportFirst: Report;
  readonly reportRevision: ReportRevision;
  readonly templates: ReadonlyMap<ElementType, Template>;
}

function revisionReporter(root: Node, report: Report): ReportRevision {
  const sets = new Map<string, string>();
  for (const set of first(root, "Revisions")?.children ?? []) {
    const { ID, Name } = set.attrs;
    if (ID && Name) sets.set(ID, Name);
  }
  const seen = new Set<string>();
  return (id, at, offset) => {
    if (!id || id === "0" || seen.has(id)) return;
    seen.add(id);
    report("revision", sets.get(id) ?? `Revision ${id}`, at, offset);
  };
}

function reportInline(
  child: Node,
  at: LeftOut["at"],
  offset: number | undefined,
  { report, reportRevision }: Reader,
): void {
  if (child.name === "ScriptNote") report("scriptNote", noteText(child), at, offset);
  else if (child.name === "Text") reportRevision(child.attrs.RevisionID, at, offset);
}

function elementTemplates(root: Node): Map<ElementType, Template> {
  const templates = new Map<ElementType, Template>();
  for (const node of root.children) {
    if (node.name !== "ElementSettings" || node.attrs.Type === undefined) continue;
    const type = TYPES.get(node.attrs.Type);
    if (!type) continue;
    templates.set(type, {
      font: first(node, "FontSpec")?.attrs,
      paragraph: first(node, "ParagraphSpec")?.attrs,
    });
  }
  return templates;
}

const ROUNDING_TOLERANCE = 0.005;

function differs(fileValue: string | undefined, tirValue: string): boolean {
  if (fileValue === undefined) return false;
  const number = Number(fileValue);
  if (fileValue.trim() && Number.isFinite(number) && Number.isFinite(Number(tirValue))) {
    return Math.abs(number - Number(tirValue)) > ROUNDING_TOLERANCE;
  }
  return straightApostrophes(fileValue) !== tirValue;
}

const differsFrom = (values: Attrs | undefined, tir: Readonly<Record<string, string>>) =>
  Object.entries(tir).some(([name, value]) => differs(values?.[name], value));

const LAYOUT_ASPECTS = Object.entries({
  alignment: ["Alignment"],
  indents: ["FirstIndent", "LeftIndent", "RightIndent"],
  spacing: ["SpaceBefore", "Spacing", "Leading"],
} satisfies Readonly<Record<string, readonly ParagraphSetting[]>>);

function lostLayout(type: ElementType, paragraph: Attrs, template: Attrs | undefined): string[] {
  const tir = paragraphSpec(type);
  const keepsOwnCentring = paragraph.Alignment === "Center";
  return LAYOUT_ASPECTS.filter(([, names]) =>
    names.some(
      (name) =>
        !(keepsOwnCentring && name === "Alignment") &&
        differs(paragraph[name] ?? template?.[name], tir[name]),
    ),
  ).map(([aspect]) => `${TYPE_NAMES[type]} ${aspect}`);
}

interface Keeps {
  readonly ownEmphasis: boolean;
  readonly capitals: boolean;
}

const EMPHASIS: readonly string[] = Object.values(STYLE_NAMES);
const PLAIN_TITLE_TYPE: Keeps = { ownEmphasis: false, capitals: true };

const inWords = (styleName: string) => styleName.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase();

function lostFormatting(run: Attrs, inherited: Attrs | undefined, keeps: Keeps): string[] {
  const value = (name: string) => run[name] ?? inherited?.[name];
  const lost: string[] = [];
  const font = value("Font");
  if (font && !/courier/i.test(font)) lost.push(`font ${font}`);
  const size = value("Size");
  if (differs(size, FONT.Size)) lost.push(`${size} pt type`);
  const color = value("Color");
  if (color && !/^#0+$/.test(color)) lost.push("coloured text");
  const background = value("Background");
  if (background && !/^#F+$/i.test(background)) lost.push("highlighting");
  const ownStyle = run.Style !== undefined;
  for (const style of (value("Style") ?? "").split("+")) {
    const kept =
      style === ALL_CAPS
        ? keeps.capitals
        : ownStyle && keeps.ownEmphasis && EMPHASIS.includes(style);
    if (style && !kept) lost.push(inWords(style));
  }
  return lost;
}

function addSpan(spans: Span[], start: number, end: number): void {
  const last = spans.at(-1);
  if (last?.[1] === start) spans[spans.length - 1] = [last[0], end];
  else spans.push([start, end]);
}

interface Runs {
  readonly text: string;
  readonly marks: Partial<Record<Style, Span[]>>;
}

interface RunFormat {
  readonly inherited: Attrs | undefined;
  readonly keeps: Keeps;
}

function readRuns(paragraph: Node, at: number, format: RunFormat, reader: Reader): Runs {
  let text = "";
  const marks: Partial<Record<Style, Span[]>> = {};
  for (const child of paragraph.children) {
    reportInline(child, at, text.length, reader);
    if (child.name !== "Text" || !child.text) continue;
    const start = text.length;
    text += child.text;
    for (const lost of lostFormatting(child.attrs, format.inherited, format.keeps)) {
      reader.reportFirst("formatting", lost, at, start);
    }
    if (!child.attrs.Style) continue;
    const styles = child.attrs.Style.split("+");
    for (const style of STYLES) {
      if (!styles.includes(STYLE_NAMES[style])) continue;
      marks[style] ??= [];
      addSpan(marks[style], start, text.length);
    }
  }
  return { text, marks };
}

interface Placement {
  readonly at: number;
  readonly rightCue: boolean;
  readonly pairBreak: boolean;
}

function readElement(
  paragraph: Node,
  { at, rightCue, pairBreak }: Placement,
  reader: Reader,
): Element {
  const { Type, Alignment, Number: sceneNumber, StartsNewPage, TirDual } = paragraph.attrs;
  const known = Type === undefined ? undefined : TYPES.get(Type);
  if (!known) reader.report("elementType", Type || "Unnamed", at);
  if (known === "sceneHeading" && sceneNumber?.trim()) {
    reader.report("sceneNumber", sceneNumber.trim(), at);
  }
  reader.reportRevision(paragraph.attrs.RevisionID, at);
  const template = known ? reader.templates.get(known) : undefined;
  if (known) {
    for (const lost of lostLayout(known, paragraph.attrs, template?.paragraph)) {
      reader.reportFirst("layout", lost, at);
    }
  }
  const type = known ?? "action";
  const keeps = { ownEmphasis: true, capitals: ELEMENT_FORMATS[type].capitals };
  const { text, marks } = readRuns(paragraph, at, { inherited: template?.font, keeps }, reader);
  return {
    type,
    text,
    ...marks,
    ...(Alignment === "Center" && { centred: true }),
    ...((rightCue || (known === "character" && TirDual === "Yes")) && { dual: true }),
    ...((pairBreak || StartsNewPage === "Yes") && { pageBreakBefore: true }),
  };
}

function readContent(content: Node, reader: Reader): Element[] {
  const elements: Element[] = [];
  for (const paragraph of content.children) {
    const pair = paragraph.name === "DualDialogue" ? paragraph : first(paragraph, "DualDialogue");
    if (!pair) {
      const placement = { at: elements.length, rightCue: false, pairBreak: false };
      elements.push(readElement(paragraph, placement, reader));
      continue;
    }
    if (pair !== paragraph) {
      const at = pair.children.length > 0 ? elements.length : null;
      reader.reportRevision(paragraph.attrs.RevisionID, at);
      for (const child of paragraph.children) reportInline(child, at, undefined, reader);
    }
    const startsNewPage = paragraph.attrs.StartsNewPage === "Yes";
    let cues = 0;
    pair.children.forEach((speech, i) => {
      const cue = speech.attrs.Type === "Character";
      if (cue) cues++;
      const rightCue = cue && cues === 2;
      const placement = { at: elements.length, rightCue, pairBreak: startsNewPage && i === 0 };
      elements.push(readElement(speech, placement, reader));
    });
  }
  return elements;
}

const SOURCE_LINE = /^(?:based\s+on|adapted\s+from|inspired\s+by)\b/i;
const CREDIT_LINE =
  /^(?:(?:a|an|the|and|&|for|original|screen|screenplay|story|teleplay|script|film|(?:co-)?written|directed|created|adapted|developed|produced|additional|material|dialogue|revisions?|rewrites?)[\s,]+)*by[.:]?$/i;
const TITLE_CAPITALS = "title page all caps";

interface TitleRow {
  readonly labelled: Partial<Record<TitleField, string>>;
  readonly unlabelled: string;
  readonly columnTab: number | undefined;
  readonly unlabelledCapitals: boolean;
}

type CentredRow =
  | { readonly label: CentredTitleField }
  | { readonly text: string; readonly capitals: boolean };

interface BottomColumns {
  readonly contact: string[];
  readonly date: string[];
}

function readTitleRow(paragraph: Node, reader: Reader): TitleRow {
  const labelled: Partial<Record<TitleField, string>> = {};
  let unlabelled = "";
  let columnTab: number | undefined;
  let unlabelledCapitals = false;
  for (const child of paragraph.children) {
    reportInline(child, null, undefined, reader);
    if (child.name !== "Text") continue;
    const text = child.text ?? "";
    const label = TITLE_FIELDS.find((field) => field === child.attrs.TirTitleField);
    if (text.trim()) {
      if (differsFrom(paragraph.attrs, TITLE_INDENTS)) {
        reader.reportFirst("layout", "title page indents", null);
      }
      if (differsFrom(paragraph.attrs, SINGLE_SPACING)) {
        reader.reportFirst("layout", "title page spacing", null);
      }
      for (const lost of lostFormatting(child.attrs, undefined, PLAIN_TITLE_TYPE)) {
        reader.reportFirst("formatting", `title page ${lost}`, null);
      }
      if (child.attrs.Style?.split("+").includes(ALL_CAPS)) {
        if (!label) unlabelledCapitals = true;
        else if (label !== "title") reader.reportFirst("formatting", TITLE_CAPITALS, null);
      }
    }
    if (label) {
      labelled[label] = (labelled[label] ?? "") + text;
    } else {
      if (text === "\t") columnTab ??= unlabelled.length;
      unlabelled += text;
    }
  }
  return { labelled, unlabelled, columnTab, unlabelledCapitals };
}

function addLabelledLines(lines: Map<TitleField, string[]>, row: TitleRow): void {
  for (const field of TITLE_FIELDS) {
    const text = row.labelled[field];
    if (text === undefined) continue;
    const fieldLines = lines.get(field);
    if (fieldLines) fieldLines.push(text);
    else lines.set(field, [text]);
  }
}

function placeBottomRow(row: TitleRow, alignment: string | undefined, bottom: BottomColumns): void {
  const { labelled, unlabelled, columnTab } = row;
  const sharedByBothColumns =
    columnTab !== undefined && (labelled.contact !== undefined || labelled.draftDate !== undefined);
  if (sharedByBothColumns) {
    const left = unlabelled.slice(0, columnTab).trim();
    const right = unlabelled.slice(columnTab + 1).trim();
    if (left) bottom.contact.push(left);
    if (right) bottom.date.push(right);
    return;
  }
  const text = unlabelled.trim();
  if (text) (alignment === "Right" ? bottom.date : bottom.contact).push(text);
}

function placeCentredRows(
  rows: readonly CentredRow[],
  firstGroupEnd: number,
  reader: Reader,
): Record<CentredTitleField, string[]> {
  const creditAt = rows.findIndex((row, i) =>
    "label" in row ? row.label === "credit" : i > 0 && CREDIT_LINE.test(row.text),
  );
  const labelAfterTitle = rows.findIndex(
    (row) => "label" in row && (row.label === "authors" || row.label === "source"),
  );
  const titleEnd = Math.min(
    creditAt < 0 ? firstGroupEnd : creditAt,
    labelAfterTitle < 0 ? rows.length : labelAfterTitle,
  );
  const sourceAt = rows.findIndex(
    (row, i) =>
      i >= titleEnd && ("label" in row ? row.label === "source" : SOURCE_LINE.test(row.text)),
  );
  const fieldAt = (i: number): CentredTitleField => {
    if (i < titleEnd) return "title";
    if (i === creditAt) return "credit";
    return sourceAt >= 0 && i >= sourceAt ? "source" : "authors";
  };
  const placed: Record<CentredTitleField, string[]> = {
    title: [],
    credit: [],
    authors: [],
    source: [],
  };
  rows.forEach((row, i) => {
    if ("label" in row) return;
    const field = fieldAt(i);
    placed[field].push(row.text);
    if (field !== "title" && row.capitals) reader.reportFirst("formatting", TITLE_CAPITALS, null);
  });
  return placed;
}

function readTitlePage(page: Node | undefined, reader: Reader): TitlePage {
  const labelled = new Map<TitleField, string[]>();
  const centred: CentredRow[] = [];
  const bottom: BottomColumns = { contact: [], date: [] };
  let firstGroupEnd = 0;
  let passedFirstGroup = false;
  for (const paragraph of first(page, "Content")?.children ?? []) {
    if (paragraph.name !== "Paragraph") continue;
    reader.reportRevision(paragraph.attrs.RevisionID, null);
    const row = readTitleRow(paragraph, reader);
    addLabelledLines(labelled, row);
    const { Alignment } = paragraph.attrs;
    const text = row.unlabelled.trim();
    const label = CENTRED_TITLE_FIELDS.find((field) => row.labelled[field] !== undefined);
    if ((text || label) && (Alignment === "Center" || Alignment === undefined)) {
      centred.push(label ? { label } : { text, capitals: row.unlabelledCapitals });
      if (!passedFirstGroup) firstGroupEnd++;
      continue;
    }
    if (centred.length > 0) passedFirstGroup = true;
    if (row.unlabelledCapitals) reader.reportFirst("formatting", TITLE_CAPITALS, null);
    placeBottomRow(row, Alignment, bottom);
  }

  const placed = placeCentredRows(centred, firstGroupEnd, reader);
  const value = (field: TitleField, unlabelled: readonly string[]) =>
    (labelled.get(field) ?? unlabelled).join("\n");
  const showDraftDate = labelled.has("draftDate") || bottom.date.length > 0;
  return {
    title: value("title", placed.title),
    credit: value("credit", placed.credit),
    authors: value("authors", placed.authors),
    source: value("source", placed.source),
    contact: value("contact", bottom.contact),
    draftDate: showDraftDate
      ? value("draftDate", bottom.date)
      : (page?.attrs.TirHiddenDraftDate ?? ""),
    showDraftDate,
  };
}

const REVISION_LABELS: readonly (string | undefined)[] = ["Last Revised", "Collated Revisions"];

function prints(part: Node | undefined): { pageNumber: boolean; other: boolean } {
  let pageNumber = false;
  let other = false;
  for (const paragraph of part?.children ?? []) {
    for (const child of paragraph.children) {
      if (child.name === "DynamicLabel") {
        if (child.attrs.Type === "Page #") pageNumber = true;
        else if (!REVISION_LABELS.includes(child.attrs.Type)) other = true;
      } else if (child.name === "Text" && /[^\s.]/.test(child.text ?? "")) {
        other = true;
      }
    }
  }
  return { pageNumber, other };
}

function headerAndFooterDiffer(node: Node | undefined): boolean {
  if (!node) return false;
  const {
    HeaderVisible = "Yes",
    HeaderFirstPage = "No",
    FooterVisible = "No",
    StartingPage = "1",
  } = node.attrs;
  if (HeaderVisible !== "Yes" || HeaderFirstPage !== "No" || differs(StartingPage, "1")) {
    return true;
  }
  const header = first(node, "Header");
  if (header) {
    const { pageNumber, other } = prints(header);
    if (!pageNumber || other) return true;
  }
  if (FooterVisible !== "Yes") return false;
  const { pageNumber, other } = prints(first(node, "Footer"));
  return pageNumber || other;
}

function lostPageLayout(root: Node): string[] {
  const lost: string[] = [];
  const layout = first(root, "PageLayout");
  if (differsFrom(first(layout, "PageSize")?.attrs, PAGE_SIZE)) lost.push("page size");
  if (differsFrom(layout?.attrs, MARGINS)) lost.push("page margins");
  if (differs(layout?.attrs.DocumentLeading, "Normal")) lost.push("line spacing");
  if (differs(layout?.attrs.BreakDialogueAndActionAtSentences, "Yes")) {
    lost.push("page breaks within sentences");
  }
  const mores = first(root, "MoresAndContinueds");
  const sceneBreaks = first(mores, "SceneBreaks")?.attrs;
  if (
    differsFrom(first(mores, "DialogueBreaks")?.attrs, DIALOGUE_BREAKS) ||
    differs(sceneBreaks?.SceneBottomOfPage, SCENE_BREAKS.SceneBottomOfPage) ||
    differs(sceneBreaks?.SceneTopOfNext, SCENE_BREAKS.SceneTopOfNext)
  ) {
    lost.push("mores and continueds");
  }
  if (headerAndFooterDiffer(first(root, "HeaderAndFooter"))) lost.push("header and footer");
  return lost;
}

function reportUnanchored(root: Node, { report, reportRevision }: Reader): void {
  for (const deleted of first(root, "DeletedText")?.children ?? []) {
    reportRevision(deleted.attrs.RevisionID, null);
  }
  for (const set of first(root, "Revisions")?.children ?? []) {
    if (set.attrs.FullRevision === "Yes") reportRevision(set.attrs.ID, null);
  }
  for (const note of first(root, "UnanchoredScriptNotes")?.children ?? []) {
    report("scriptNote", noteText(note), null);
  }
  for (const lost of lostPageLayout(root)) report("layout", lost, null);
}

export function readFdx(source: string): ScriptRead {
  const root = parse(source);
  const content = first(root, "Content");
  if (!content) throw new Error("The Final Draft file has no screenplay content.");
  const leftOut: LeftOut[] = [];
  const budget = new OmissionBudget({
    tooMany: "The Final Draft file contains too many omissions for the import report.",
    tooMuchText:
      "The Final Draft file exceeds the limit of 262,144 UTF-16 code units of import report text.",
  });
  const report: Report = (kind, text, at, offset) => {
    budget.omission(text);
    leftOut.push(offset ? { kind, text, at, offset } : { kind, text, at });
  };
  const reported = new Set<string>();
  const reportFirst: Report = (kind, text, at, offset) => {
    const key = `${kind}\n${text}`;
    if (reported.has(key)) return;
    reported.add(key);
    report(kind, text, at, offset);
  };
  const reader: Reader = {
    report,
    reportFirst,
    reportRevision: revisionReporter(root, report),
    templates: elementTemplates(root),
  };
  const elements = readContent(content, reader);
  const titlePage = readTitlePage(first(root, "TitlePage"), reader);
  reportUnanchored(root, reader);
  return { script: { titlePage, elements }, leftOut };
}
