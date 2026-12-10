import {
  type LeftOut,
  type LeftOutKind,
  OmissionBudget,
  type ScriptRead,
} from "../import-report.ts";
import {
  type Element,
  type ElementType,
  emptyTitlePage,
  normaliseSpans,
  type Span,
  STYLES,
  type Style,
  type TitlePage,
} from "../model.ts";
import { parseInline, plainOffsets } from "./inline.ts";
import {
  centredText,
  EMPTY_LINE,
  isCue,
  isForcedHeading,
  isHeading,
  isLyric,
  isPageBreak,
  isSection,
  isSynopsis,
  isTransition,
  keepsIndentation,
  parentheticalClose,
  parentheticalOpen,
  SCENE_NUMBER,
  splitDual,
  TITLE_CONTINUATION,
  TITLE_KEY,
  typeFromNote,
} from "./syntax.ts";

interface Omission {
  readonly kind: LeftOutKind;
  readonly text: string;
  column?: number;
  offset?: number;
}

interface Line {
  text: string;
  readonly notedType: ElementType | undefined;
  omissions: Omission[];
  placed?: { readonly element: number; readonly start: number };
}

interface Tokens {
  readonly lines: Line[];
  readonly after: Omission[];
}

interface ElementLine {
  readonly line: Line;
  readonly text: string;
  readonly start: number;
  readonly lyric: boolean;
}

interface RawElement {
  type: ElementType;
  readonly lines: ElementLine[];
  centred?: true;
  dual?: true;
  pageBreakBefore?: true;
  unclosed?: boolean;
}

interface Budget {
  omission(text: string): void;
  line(text: string): void;
  records(count: number): void;
}

const UNBOUNDED: Budget = {
  omission: () => undefined,
  line: () => undefined,
  records: () => undefined,
};

const MAX_RECORDS = 50_000;
const MAX_TEXT = 1_048_576;
const MAX_LINE = 4_096;
const TAB_SPACES = 4;
const EXTRA_BLANK_LINES = "extra blank lines";

class ImportBudget extends OmissionBudget implements Budget {
  private recordCount = 0;
  private textLength = 0;

  constructor() {
    super({
      tooMany: "The Fountain file exceeds the limit of 5,000 omissions in the import report.",
      tooMuchText:
        "The Fountain file exceeds the limit of 262,144 UTF-16 code units of import report text.",
    });
  }

  records(count: number): void {
    this.recordCount += count;
    if (this.recordCount > MAX_RECORDS) {
      throw new Error(
        "The Fountain file exceeds the limit of 50,000 lines and style ranges combined.",
      );
    }
  }

  line(text: string): void {
    let length = text.length;
    for (let i = text.indexOf("\t"); i !== -1; i = text.indexOf("\t", i + 1)) {
      length += TAB_SPACES - 1;
    }
    if (length > MAX_LINE) {
      throw new Error("The Fountain file contains a line longer than 4,096 UTF-16 code units.");
    }
    this.textLength += length;
    if (this.textLength > MAX_TEXT) {
      throw new Error(
        "The Fountain file exceeds the limit of 1,048,576 UTF-16 code units of line text.",
      );
    }
    this.records(1);
  }
}

export function readFountainImport(source: string): ScriptRead {
  return read(source, new ImportBudget(), readOpeningTitlePage);
}

export function readFountain(source: string): ScriptRead {
  return read(source, UNBOUNDED, readOpeningTitlePage);
}

export function readFountainFragment(source: string): ScriptRead {
  return read(source, UNBOUNDED, withoutTitlePage);
}

const withoutTitlePage = (): null => null;

function read(
  source: string,
  budget: Budget,
  readTitlePageOf: (lines: Line[], budget: Budget) => OpeningTitlePage | null,
): ScriptRead {
  const tokens = tokenise(source, budget);
  const opening = readTitlePageOf(tokens.lines, budget);
  const sections = withoutSectionsAndSynopses(opening?.body ?? tokens.lines, budget);
  for (const line of sections.lines) expandTabs(line);
  const elements = toElements(sections.lines, budget);
  const body = locateOmissions(sections.lines, sections.after.concat(tokens.after), elements);
  return {
    script: { titlePage: opening?.titlePage ?? emptyTitlePage(), elements },
    leftOut: opening ? [...opening.leftOut, ...body] : body,
  };
}

const ENCLOSURES = {
  boneyard: { open: "/*", close: "*/" },
  note: { open: "[[", close: "]]" },
} as const;

type Enclosed = keyof typeof ENCLOSURES;

const [NEWLINE, BACKSLASH, BONEYARD_START, NOTE_START] = [
  "\n",
  "\\",
  ENCLOSURES.boneyard.open,
  ENCLOSURES.note.open,
].map((syntax) => syntax.charCodeAt(0));

const WORD_START = /^[*_"\p{Ps}\p{Pi}]*[\p{L}\p{N}]/u;

function tokenise(source: string, budget: Budget): Tokens {
  const scanner = new LineScanner(source.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n"), budget);
  const lines: Line[] = [];
  let carried: Omission[] = [];
  for (let line = scanner.next(); line; line = scanner.next()) {
    if (holdsOnlyOmissions(line)) {
      for (const { kind, text } of line.omissions) carried.push({ kind, text });
      continue;
    }
    budget.line(line.text);
    if (carried.length > 0) line.omissions = carried.concat(line.omissions);
    lines.push(line);
    carried = [];
  }
  return { lines, after: carried };
}

class LineScanner {
  private readonly text: string;
  private readonly budget: Budget;
  private readonly closable: Record<Enclosed, boolean> = { boneyard: true, note: true };
  private from = 0;

  constructor(text: string, budget: Budget) {
    this.text = text;
    this.budget = budget;
  }

  next(): Line | null {
    const { text } = this;
    if (this.from > text.length) return null;
    const omissions: Omission[] = [];
    let notedType: ElementType | undefined;
    let kept = "";
    let copiedTo = this.from;
    let leading = true;
    let spaceHeld = false;
    let placed = 0;
    const keepUpTo = (to: number) => {
      if (spaceHeld && WORD_START.test(text.slice(copiedTo, to))) kept += " ";
      spaceHeld = false;
      for (; placed < omissions.length; placed++) {
        (omissions[placed] as Omission).column = kept.length;
      }
      kept += text.slice(copiedTo, to);
    };
    let i = this.nextSyntax(this.from);
    while (i < text.length && text[i] !== "\n") {
      if (text[i] === "\\") {
        i = this.nextSyntax(i + 1 < text.length && text[i + 1] !== "\n" ? i + 2 : i + 1);
        continue;
      }
      const enclosed = this.enclosedAt(i);
      if (!enclosed) {
        i = this.nextSyntax(i + 1);
        continue;
      }
      const { open, close } = ENCLOSURES[enclosed];
      const end = text.indexOf(close, i + open.length);
      if (end < 0) {
        this.closable[enclosed] = false;
        i = this.nextSyntax(i + 1);
        continue;
      }
      leading &&= i === copiedTo;
      if (i > copiedTo) {
        const spaced = text[i - 1] === " ";
        keepUpTo(spaced ? i - 1 : i);
        spaceHeld = spaced;
      }
      const inside = text.slice(i + open.length, end);
      const type = enclosed === "note" ? typeFromNote(inside) : null;
      if (type) {
        notedType ??= type;
      } else {
        const omitted = inside.trim();
        this.budget.omission(omitted);
        omissions.push({ kind: enclosed, text: omitted });
      }
      i = end + close.length;
      if (leading && text[i] === " ") {
        i++;
        leading = false;
      }
      copiedTo = i;
      i = this.nextSyntax(i);
    }
    keepUpTo(i);
    this.from = i + 1;
    return { text: kept, notedType, omissions };
  }

  private nextSyntax(from: number): number {
    const { text } = this;
    for (let i = from; i < text.length; i++) {
      const code = text.charCodeAt(i);
      if (
        code === NEWLINE ||
        code === BACKSLASH ||
        code === BONEYARD_START ||
        code === NOTE_START
      ) {
        return i;
      }
    }
    return text.length;
  }

  private enclosedAt(i: number): Enclosed | null {
    const { text, closable } = this;
    if (closable.boneyard && text.startsWith(ENCLOSURES.boneyard.open, i)) return "boneyard";
    if (closable.note && text.startsWith(ENCLOSURES.note.open, i)) return "note";
    return null;
  }
}

function isBlank(line: Line): boolean {
  return line.notedType === undefined && line.text.trim() === "";
}

function holdsOnlyOmissions(line: Line): boolean {
  return line.omissions.length > 0 && isBlank(line);
}

const unlocated = ({ kind, text }: Omission): LeftOut => ({ kind, text, at: null });

const TITLE_FIELDS = new Map<string, keyof TitlePage>([
  ["title", "title"],
  ["credit", "credit"],
  ["author", "authors"],
  ["authors", "authors"],
  ["author(s)", "authors"],
  ["source", "source"],
  ["contact", "contact"],
  ["draft date", "draftDate"],
  ["hidden draft date", "draftDate"],
]);
const SHOWN_DRAFT_DATE = "draft date";

interface TitlePageRead {
  readonly titlePage: TitlePage;
  readonly leftOut: LeftOut[];
}

interface OpeningTitlePage extends TitlePageRead {
  readonly body: Line[];
}

function readOpeningTitlePage(lines: Line[], budget: Budget): OpeningTitlePage | null {
  const start = lines.findIndex((line) => !isBlank(line));
  if (start < 0) return null;
  let end = start;
  while (end < lines.length && !isBlank(lines[end] as Line)) end++;
  const block = lines.slice(start, end);
  if (!isTitlePage(block)) return null;
  const before = lines.slice(0, start).flatMap((line) => line.omissions.map(unlocated));
  const { titlePage, leftOut } = readTitlePage(block, budget);
  return { titlePage, leftOut: [...before, ...leftOut], body: lines.slice(end) };
}

function titleKey(line: Line): { key: string; value: string } | null {
  if (line.notedType !== undefined) return null;
  const match = TITLE_KEY.exec(line.text);
  return match ? { key: match[1] as string, value: match[2] as string } : null;
}

function normaliseKey(key: string): string {
  return key.toLowerCase().replace(/\s+/g, " ").trim();
}

function isTitlePage(block: readonly Line[]): boolean {
  const first = block[0];
  if (!first || !titleKey(first)) return false;
  const keyed = block.every(
    (line) =>
      titleKey(line) || (line.notedType === undefined && TITLE_CONTINUATION.test(line.text)),
  );
  const known = block.some((line) => {
    const key = titleKey(line)?.key;
    return key !== undefined && TITLE_FIELDS.has(normaliseKey(key));
  });
  return keyed && known;
}

function readTitlePage(block: readonly Line[], budget: Budget): TitlePageRead {
  const leftOut: LeftOut[] = [];
  const values = new Map<keyof TitlePage, string[]>();
  const emphasis = new Set<Style>();
  const plain = (value: string) => {
    const parsed = parseInline(value);
    for (const style of STYLES) if (parsed[style].length > 0) emphasis.add(style);
    return parsed.text;
  };
  let current: string[] | null = null;
  let shown = false;
  for (const line of block) {
    for (const item of line.omissions) leftOut.push(unlocated(item));
    const keyed = titleKey(line);
    if (!keyed) {
      current?.push(plain(line.text.trim()));
      continue;
    }
    const key = normaliseKey(keyed.key);
    const field = TITLE_FIELDS.get(key);
    if (!field) {
      const text = keyed.key.trim();
      budget.omission(text);
      leftOut.push({ kind: "titlePageField", text, at: null });
      current = null;
      continue;
    }
    if (key === SHOWN_DRAFT_DATE) shown = true;
    current = values.get(field) ?? [];
    values.set(field, current);
    const value = keyed.value.trim();
    if (value) current.push(plain(value));
  }
  for (const style of STYLES) {
    if (emphasis.has(style)) {
      const text = `title page ${style}`;
      budget.omission(text);
      leftOut.push({ kind: "formatting", text, at: null });
    }
  }
  const text = (field: keyof TitlePage) => (values.get(field) ?? []).join("\n");
  const titlePage: TitlePage = {
    title: text("title"),
    credit: text("credit"),
    authors: text("authors"),
    source: text("source"),
    contact: text("contact"),
    draftDate: text("draftDate"),
    showDraftDate: shown,
  };
  return { titlePage, leftOut };
}

function withoutSectionsAndSynopses(lines: readonly Line[], budget: Budget): Tokens {
  const kept: Line[] = [];
  let pending: Omission[] = [];
  for (const line of lines) {
    if (line.notedType === undefined && (isSection(line.text) || isSynopsis(line.text))) {
      for (const { kind, text } of line.omissions) pending.push({ kind, text });
      const outline = line.text.trimStart();
      const text = outline.replace(/^(#+|=)\s*/, "");
      budget.omission(text);
      pending.push({ kind: isSection(outline) ? "section" : "synopsis", text });
      continue;
    }
    if (pending.length > 0) {
      line.omissions = pending.concat(line.omissions);
      pending = [];
    }
    kept.push(line);
  }
  return { lines: kept, after: pending };
}

function expandTabs(line: Line): void {
  let tab = line.text.indexOf("\t");
  if (tab < 0) return;
  let added = 0;
  for (const item of line.omissions) {
    if (item.column === undefined) continue;
    while (tab !== -1 && tab < item.column) {
      added += TAB_SPACES - 1;
      tab = line.text.indexOf("\t", tab + 1);
    }
    item.column += added;
  }
  line.text = line.text.replaceAll("\t", " ".repeat(TAB_SPACES));
}

function removeCharacter(line: Line, at: number): void {
  line.text = line.text.slice(0, at) + line.text.slice(at + 1);
  for (const item of line.omissions) {
    if (item.column !== undefined && item.column > at) item.column--;
  }
}

function toElements(lines: readonly Line[], budget: Budget): Element[] {
  const elements: Element[] = [];
  let pageBreak = false;
  let paragraph: Line[] = [];
  let blankRun = 0;
  let extraBlanksReported = false;
  const flush = () => {
    if (paragraph.length === 0) return;
    const made = classify(paragraph, budget);
    if (pageBreak && made[0]) made[0].pageBreakBefore = true;
    pageBreak = false;
    for (const raw of made) elements.push(toElement(raw, elements.length, budget));
    paragraph = [];
  };
  lines.forEach((line, i) => {
    if (line.notedType === undefined && isPageBreak(line.text)) {
      flush();
      pageBreak = true;
      blankRun = 0;
    } else if (!isBlank(line)) {
      if (blankRun > 1 && elements.length > 0 && !extraBlanksReported) {
        budget.omission(EXTRA_BLANK_LINES);
        line.omissions.push({ kind: "layout", text: EXTRA_BLANK_LINES });
        extraBlanksReported = true;
      }
      blankRun = 0;
      paragraph.push(line);
    } else if (paragraph.length > 0 && isEmptyLineInElement(line, lines[i + 1])) {
      paragraph.push(line);
    } else {
      flush();
      const followsRemovedText = line.omissions.length > 0;
      blankRun = followsRemovedText ? 1 : blankRun + 1;
    }
  });
  flush();
  return elements;
}

function isEmptyLineInElement(blank: Line, next: Line | undefined): boolean {
  const between = next !== undefined && !isBlank(next) && !isPageBreak(next.text);
  return blank.text === EMPTY_LINE || (blank.text.length > EMPTY_LINE.length && between);
}

function classify(paragraph: readonly Line[], budget: Budget): RawElement[] {
  const made: RawElement[] = [];
  let rest = 0;
  for (; rest < paragraph.length; rest++) {
    const forced = forcedSingleLine(paragraph[rest] as Line, budget);
    if (!forced) break;
    made.push(forced);
  }
  if (rest === paragraph.length) return made;
  const lines = rest === 0 ? paragraph : paragraph.slice(rest);
  for (const raw of classifyParagraph(lines, budget)) made.push(raw);
  return made;
}

function forcedSingleLine(line: Line, budget: Budget): RawElement | null {
  const text = line.text.trimStart();
  const afterMark = line.text.length - text.length + 1;
  let raw: RawElement;
  if (isForcedHeading(text)) {
    raw = sceneHeading(line, text.slice(1), afterMark, budget);
  } else if (text.startsWith(">") && centredText(line.text) === null) {
    raw = single("transition", line, text.slice(1).trim(), visibleFrom(line, afterMark));
  } else {
    return null;
  }
  if (line.notedType) raw.type = line.notedType;
  return raw;
}

function classifyParagraph(lines: readonly Line[], budget: Budget): RawElement[] {
  const first = lines[0] as Line;
  const made = elementsByFirstLine(first, lines, budget);
  const opening = made[0];
  if (opening && first.notedType) opening.type = first.notedType;
  return made;
}

function elementsByFirstLine(first: Line, lines: readonly Line[], budget: Budget): RawElement[] {
  const t = first.text.trimStart();
  const indent = first.text.length - t.length;
  if (t.startsWith("!")) {
    removeCharacter(first, indent);
    return [action(lines)];
  }
  if (centredText(first.text) !== null) return [centred(lines)];
  if (t.startsWith("@")) return speech(first, t.slice(1), lines, visibleFrom(first, indent + 1));
  if (isLyric(t)) return [action(lines)];
  if (lines.length === 1 && isHeading(t)) return [sceneHeading(first, t, indent, budget)];
  if (lines.length === 1 && isTransition(first.text)) {
    return [single("transition", first, t.trim(), indent)];
  }
  if (lines.length > 1 && isCue(t)) return speech(first, t, lines, indent);
  return [action(lines)];
}

function sceneHeading(line: Line, text: string, start: number, budget: Budget): RawElement {
  const match = SCENE_NUMBER.exec(text);
  if (!match) return single("sceneHeading", line, text.trim(), start);
  const number = match[1] as string;
  budget.omission(number);
  line.omissions.push({ kind: "sceneNumber", text: number });
  return single("sceneHeading", line, text.slice(0, match.index).trim(), start);
}

function single(type: ElementType, line: Line, text: string, start: number): RawElement {
  return { type, lines: [{ line, text, start, lyric: false }] };
}

function visibleFrom(line: Line, from: number): number {
  return line.text.length - line.text.slice(from).trimStart().length;
}

function action(lines: readonly Line[]): RawElement {
  return {
    type: "action",
    lines: lines.map((line): ElementLine => {
      const text = line.text.trimStart();
      return isLyric(text)
        ? { line, text: text.slice(1), start: line.text.length - text.length + 1, lyric: true }
        : { line, text: line.text, start: 0, lyric: false };
    }),
  };
}

function centred(lines: readonly Line[]): RawElement {
  return {
    type: "action",
    centred: true,
    lines: lines.map((line): ElementLine => {
      const text = centredText(line.text);
      return text === null
        ? { line, text: line.text, start: 0, lyric: false }
        : { line, text, start: visibleFrom(line, line.text.indexOf(">") + 1), lyric: false };
    }),
  };
}

function speech(
  first: Line,
  cueText: string,
  lines: readonly Line[],
  cueStart: number,
): RawElement[] {
  const { cue, dual } = splitDual(cueText);
  const made: RawElement[] = [single("character", first, cue, cueStart)];
  if (dual) (made[0] as RawElement).dual = true;
  for (let i = 1; i < lines.length; i++) {
    const line = lines[i] as Line;
    const left = line.text.trimStart();
    const t = left.trimEnd();
    const current = made.at(-1) as RawElement;
    const lyric = isLyric(t);
    const start = line.text.length - left.length;
    const part: ElementLine = {
      line,
      text: lyric ? t.slice(1) : t,
      start: start + Number(lyric),
      lyric,
    };
    if (line.notedType) {
      made.push({ type: line.notedType, lines: [part] });
    } else if (current.type === "parenthetical" && current.unclosed) {
      current.lines.push(part);
      current.unclosed = parentheticalClose(t) < 0;
    } else if (parentheticalOpen(t) >= 0) {
      made.push({ type: "parenthetical", lines: [part], unclosed: parentheticalClose(t) < 0 });
    } else if (current.type === "dialogue") {
      current.lines.push(part);
    } else {
      made.push({ type: "dialogue", lines: [part] });
    }
  }
  return made;
}

function toElement(raw: RawElement, index: number, budget: Budget): Element {
  let text = "";
  const spans: Record<Style, Span[]> = { bold: [], italic: [], underline: [] };
  raw.lines.forEach(({ line, text: source, start, lyric }, i) => {
    if (i > 0) text += "\n";
    const indent = keepsIndentation(raw) ? 0 : source.length - source.trimStart().length;
    const trimmed = source.slice(indent).trimEnd();
    const parsed = parseInline(trimmed);
    const offset = text.length;
    line.placed = { element: index, start: offset };
    placeOmissions(line.omissions, trimmed, start + indent, offset);
    for (const style of STYLES) {
      budget.records(parsed[style].length);
      for (const [from, to] of parsed[style]) spans[style].push([offset + from, offset + to]);
    }
    if (lyric && parsed.text.length > 0) {
      budget.records(1);
      spans.italic.push([offset, offset + parsed.text.length]);
    }
    text += parsed.text;
  });

  const element: { -readonly [K in keyof Element]: Element[K] } = { type: raw.type, text };
  for (const style of STYLES) {
    const normal = normaliseSpans(spans[style]);
    if (normal.length > 0) element[style] = normal;
  }
  if (raw.centred) element.centred = true;
  if (raw.dual && raw.type === "character") element.dual = true;
  if (raw.pageBreakBefore) element.pageBreakBefore = true;
  return element;
}

function placeOmissions(
  omissions: readonly Omission[],
  trimmed: string,
  trimmedStart: number,
  offset: number,
): void {
  if (omissions.length === 0) return;
  const inLine = omissions.filter(
    (item): item is Omission & { column: number } => item.column !== undefined,
  );
  if (inLine.length === 0) return;
  const columns = inLine.map(({ column }) =>
    Math.min(trimmed.length, Math.max(0, column - trimmedStart)),
  );
  plainOffsets(trimmed, columns).forEach((at, i) => {
    (inLine[i] as Omission).offset = offset + at;
  });
}

function locateOmissions(
  lines: readonly Line[],
  after: readonly Omission[],
  elements: readonly Element[],
): LeftOut[] {
  const located = ({ kind, text }: Omission, at: number, offset: number): LeftOut =>
    offset > 0 ? { kind, text, at, offset } : { kind, text, at };
  const leftOut: LeftOut[] = [];
  let pending: Omission[] = [];
  for (const line of lines) {
    if (!line.placed) {
      for (const item of line.omissions) pending.push(item);
      continue;
    }
    const { element, start } = line.placed;
    for (const item of pending) leftOut.push(located(item, element, 0));
    for (const item of line.omissions) leftOut.push(located(item, element, item.offset ?? start));
    pending = [];
  }
  for (const item of after) pending.push(item);
  const last = elements.length - 1;
  const end = elements[last]?.text.length;
  for (const item of pending) {
    leftOut.push(end === undefined ? unlocated(item) : located(item, last, end));
  }
  return leftOut;
}
