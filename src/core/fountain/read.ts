/**
 * Reads Fountain 1.1 (fountain.io/syntax) into the model. What Tir does not
 * keep (notes, boneyard, sections, synopses, scene numbers and unknown title
 * page fields) is listed in `leftOut` for the import report (brief, "Import
 * report"), each with the element and place it sat at so the report can give
 * its page. Tir's own type notes, `[[tir:shot]]`, set the type of the element
 * they open (see write.ts).
 *
 * The report also lists two simplifications that lose no text: extra blank
 * lines between paragraphs collapse into one, because Final Draft has no
 * blank line that is not an element; and emphasis on the title page is
 * dropped, because Tir sets the title page in its own fixed style.
 */
import type { LeftOut, LeftOutKind, ScriptRead } from "../import-report.ts";
import {
  type Element,
  type ElementType,
  normaliseSpans,
  type Span,
  STYLES,
  type Style,
  type TitlePage,
} from "../model.ts";
import { parseInline } from "./inline.ts";
import {
  centredText,
  isCue,
  isForcedHeading,
  isHeading,
  isLyric,
  isPageBreak,
  isSection,
  isSynopsis,
  isTransition,
  markerType,
  parentheticalClose,
  parentheticalOpen,
  SCENE_NUMBER,
  splitDual,
  TITLE_CONTINUATION,
  TITLE_KEY,
} from "./syntax.ts";

interface Removed {
  readonly kind: LeftOutKind;
  readonly text: string;
  /** UTF-16 offset in the line after note and boneyard syntax is removed. */
  column?: number | undefined;
  /** Where it sat in its element's text, once the element is built. */
  offset?: number;
}

interface Line {
  text: string;
  /** A Tir type note on this line. */
  readonly marker: ElementType | undefined;
  removed: Removed[];
  /** The element this line became part of, and where the line starts in its text. */
  element?: number;
  offset?: number;
}

interface DraftLine {
  readonly line: Line;
  readonly text: string;
  readonly start: number;
  readonly lyric: boolean;
}

/** An element being built: its type, flags and raw lines. */
interface Draft {
  type: ElementType;
  readonly lines: DraftLine[];
  centred?: true;
  dual?: true;
  pageBreakBefore?: true;
  /** A parenthetical still waiting for its ")". */
  open?: boolean;
}

export interface ReadOptions {
  /**
   * Whether an opening block of `Key: value` lines is a title page, as at the
   * start of a file. Without it, that block is script like any other.
   */
  readonly titlePage?: boolean;
}

// The native picker separately limits the source file to 8 MiB. These
// limits bound what that source can turn into on the interface thread.
const MAX_RECORDS = 50_000;
const MAX_TEXT = 1_048_576;
const MAX_LINE = 4_096;
const MAX_OMISSIONS = 5_000;
const MAX_OMISSION_TEXT = 262_144;

class ImportBudget {
  private recordCount = 0;
  private textLength = 0;
  private omissionCount = 0;
  private omissionLength = 0;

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
    for (let i = text.indexOf("\t"); i !== -1; i = text.indexOf("\t", i + 1)) length += 3;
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

  omission(text: string): void {
    if (++this.omissionCount > MAX_OMISSIONS) {
      throw new Error(
        "The Fountain file exceeds the limit of 5,000 omissions in the import report.",
      );
    }
    this.omissionLength += text.length;
    if (this.omissionLength > MAX_OMISSION_TEXT) {
      throw new Error(
        "The Fountain file exceeds the limit of 262,144 UTF-16 code units of import report text.",
      );
    }
  }
}

/** Reads a picked file without letting it produce unbounded script or report records. */
export function readFountainImport(source: string): ScriptRead {
  return read(source, {}, new ImportBudget());
}

export function readFountain(source: string, options: ReadOptions = {}): ScriptRead {
  return read(source, options);
}

function read(source: string, options: ReadOptions, budget?: ImportBudget): ScriptRead {
  const lines = splitLines(source, budget);
  const start = lines.findIndex((line) => !isBlank(line));
  let titleEnd = start < 0 ? lines.length : start;
  while (titleEnd < lines.length && !isBlank(lines[titleEnd] as Line)) titleEnd++;
  const titleLines = start < 0 ? [] : lines.slice(start, titleEnd);

  const leftOut: LeftOut[] = [];
  let titlePage = emptyTitlePage();
  let body = lines;
  if (options.titlePage !== false && isTitlePage(titleLines)) {
    for (let i = 0; i < start; i++) {
      for (const item of lines[i]?.removed ?? []) leftOut.push(unlocated(item));
    }
    titlePage = readTitlePage(titleLines, leftOut, budget);
    body = lines.slice(titleEnd);
  }

  const kept = removeLineSyntax(body, budget);
  const elements = buildElements(kept, budget);
  collectLeftOut(kept, elements, leftOut);
  return { script: { titlePage, elements }, leftOut };
}

const unlocated = ({ kind, text }: Removed): LeftOut => ({ kind, text, at: null });

/** Splits lines and tracks notes as metadata, not as reserved characters in the text. */
function splitLines(source: string, budget?: ImportBudget): Line[] {
  const text = source.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  const lines: Line[] = [];
  let removed: Removed[] = [];
  let firstRemoved = 0;
  let marker: ElementType | undefined;
  let cleaned = "";
  let segmentStart = 0;
  let removedSyntax = false;
  let leading = true;
  let noteCanClose = true;
  let boneyardCanClose = true;
  let i = 0;
  while (i <= text.length) {
    if (i === text.length || text[i] === "\n") {
      cleaned += text.slice(segmentStart, i);
      // An omission alone on a line must not split the surrounding speech.
      if (!removedSyntax || cleaned.trim() || marker !== undefined) {
        budget?.line(cleaned);
        lines.push({ text: cleaned, marker, removed });
        removed = [];
      } else {
        // A note-only line belongs before the next line, not at a
        // column inside it. Touch only omissions from this line.
        for (let j = firstRemoved; j < removed.length; j++) {
          const item = removed[j];
          if (item) item.column = undefined;
        }
      }
      firstRemoved = removed.length;
      marker = undefined;
      cleaned = "";
      removedSyntax = false;
      leading = true;
      segmentStart = ++i;
      continue;
    }
    if (text[i] === "\\") {
      // Keep escapes for inline parsing, but do not interpret escaped note delimiters here.
      i += i + 1 < text.length && text[i + 1] !== "\n" ? 2 : 1;
      continue;
    }
    const boneyard = boneyardCanClose && text.startsWith("/*", i);
    if (boneyard || (noteCanClose && text.startsWith("[[", i))) {
      const end = text.indexOf(boneyard ? "*/" : "]]", i + 2);
      if (end >= 0) {
        // Remove one space after an opening run of omissions, or before each
        // later omission, so removing the syntax does not leave doubled spaces.
        leading &&= i === segmentStart;
        if (!leading) {
          const trim = i > segmentStart && text[i - 1] === " " ? 1 : 0;
          cleaned += text.slice(segmentStart, i - trim);
        }

        const inside = text.slice(i + 2, end);
        const type = boneyard ? null : markerType(inside);
        if (type) marker ??= type;
        else {
          const text = inside.trim();
          budget?.omission(text);
          removed.push({
            kind: boneyard ? "boneyard" : "note",
            text,
            column: cleaned.length,
          });
        }
        removedSyntax = true;
        i = end + 2;
        if (leading && text[i] === " ") {
          i++;
          leading = false;
        }
        segmentStart = i;
        continue;
      }
      // No closer anywhere in the remaining input: don't rescan it for
      // every subsequent literal opener of the same kind.
      if (boneyard) boneyardCanClose = false;
      else noteCanClose = false;
    }
    i++;
  }
  if (removed.length > 0) lines.push({ text: "", marker: undefined, removed });
  return lines;
}

function isBlank(line: Line): boolean {
  return line.marker === undefined && line.text.trim() === "";
}

function emptyTitlePage(): TitlePage {
  return {
    title: "",
    credit: "",
    authors: "",
    source: "",
    contact: "",
    draftDate: "",
    showDraftDate: false,
  };
}

const TITLE_FIELDS = new Map<string, keyof TitlePage>([
  ["title", "title"],
  ["credit", "credit"],
  ["author", "authors"],
  ["authors", "authors"],
  ["author(s)", "authors"],
  ["source", "source"],
  ["contact", "contact"],
  ["draft date", "draftDate"],
  // Tir writes a draft date that is not shown under this key.
  ["hidden draft date", "draftDate"],
]);

function titleKey(line: Line): { key: string; value: string } | null {
  if (line.marker !== undefined) return null;
  const match = TITLE_KEY.exec(line.text);
  return match ? { key: match[1] as string, value: match[2] as string } : null;
}

function normaliseKey(key: string): string {
  return key.toLowerCase().replace(/\s+/g, " ").trim();
}

/**
 * The first block of lines is a title page when it is made of `Key: value`
 * lines and indented continuations, and names at least one field Fountain
 * defines, so an opening "FADE IN:" stays in the script.
 */
function isTitlePage(block: readonly Line[]): boolean {
  const first = block[0];
  if (!first || !titleKey(first)) return false;
  const keyed = block.every(
    (line) => titleKey(line) || (line.marker === undefined && TITLE_CONTINUATION.test(line.text)),
  );
  const known = block.some((line) => {
    const key = titleKey(line)?.key;
    return key !== undefined && TITLE_FIELDS.has(normaliseKey(key));
  });
  return keyed && known;
}

function readTitlePage(
  block: readonly Line[],
  leftOut: LeftOut[],
  budget?: ImportBudget,
): TitlePage {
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
    for (const item of line.removed) leftOut.push(unlocated(item));
    const keyed = titleKey(line);
    if (!keyed) {
      current?.push(plain(line.text.trim()));
      continue;
    }
    const key = normaliseKey(keyed.key);
    const field = TITLE_FIELDS.get(key);
    if (!field) {
      const text = keyed.key.trim();
      budget?.omission(text);
      leftOut.push({ kind: "titlePageField", text, at: null });
      current = null;
      continue;
    }
    if (key === "draft date") shown = true;
    current = values.get(field) ?? [];
    values.set(field, current);
    const value = keyed.value.trim();
    if (value) current.push(plain(value));
  }
  for (const style of STYLES) {
    if (emphasis.has(style)) {
      const text = `title page ${style}`;
      budget?.omission(text);
      leftOut.push({ kind: "formatting", text, at: null });
    }
  }
  const text = (field: keyof TitlePage) => (values.get(field) ?? []).join("\n");
  return {
    title: text("title"),
    credit: text("credit"),
    authors: text("authors"),
    source: text("source"),
    contact: text("contact"),
    draftDate: text("draftDate"),
    showDraftDate: shown,
  };
}

/** Removes section and synopsis lines and expands tabs (Fountain: four spaces). */
function removeLineSyntax(lines: readonly Line[], budget?: ImportBudget): Line[] {
  const kept: Line[] = [];
  let pending: Removed[] = [];
  for (const line of lines) {
    if (line.marker === undefined && (isSection(line.text) || isSynopsis(line.text))) {
      const t = line.text.trimStart();
      const kind = isSection(t) ? "section" : "synopsis";
      // The line itself is gone; its notes have no inline column on the
      // next line. Keep them beside it, in report order.
      for (const item of line.removed) {
        item.column = undefined;
        pending.push(item);
      }
      const text = t.replace(/^(#+|=)\s*/, "");
      budget?.omission(text);
      pending.push({ kind, text });
      continue;
    }
    if (line.text.includes("\t")) {
      let tab = line.text.indexOf("\t");
      let extra = 0;
      for (const item of line.removed) {
        if (item.column === undefined) continue;
        while (tab !== -1 && tab < item.column) {
          extra += 3;
          tab = line.text.indexOf("\t", tab + 1);
        }
        item.column += extra;
      }
      line.text = line.text.replaceAll("\t", "    ");
    }
    if (pending.length > 0) {
      for (const item of line.removed) pending.push(item);
      line.removed = pending;
      pending = [];
    }
    kept.push(line);
  }
  if (pending.length > 0) kept.push({ text: "", marker: undefined, removed: pending });
  return kept;
}

const EXTRA_BLANK_LINES = "extra blank lines";

function buildElements(lines: readonly Line[], budget?: ImportBudget): Element[] {
  const elements: Element[] = [];
  let pageBreak = false;
  let paragraph: Line[] = [];
  // Blank lines since the last paragraph; extra ones are reported once.
  let blanks = 0;
  let spaced = false;
  const flush = () => {
    if (paragraph.length === 0) return;
    const made = classify(paragraph, budget);
    if (pageBreak && made[0]) made[0].pageBreakBefore = true;
    pageBreak = false;
    for (const draft of made) elements.push(finish(draft, elements.length, budget));
    paragraph = [];
  };
  lines.forEach((line, i) => {
    if (line.marker === undefined && isPageBreak(line.text)) {
      flush();
      pageBreak = true;
      blanks = 0;
    } else if (!isBlank(line)) {
      if (blanks > 1 && elements.length > 0 && !spaced) {
        budget?.omission(EXTRA_BLANK_LINES);
        line.removed.push({ kind: "layout", text: EXTRA_BLANK_LINES });
        spaced = true;
      }
      blanks = 0;
      paragraph.push(line);
    } else if (
      paragraph.length > 0 &&
      (line.text === "  " || (line.text.length > 2 && continues(lines[i + 1])))
    ) {
      // Two spaces keep an empty line in an element (Fountain, "Line
      // Breaks"), in a run or at its end as well as between lines. Longer
      // whitespace counts only between lines: an editor can leave it on the
      // blank line between two paragraphs.
      paragraph.push(line);
    } else {
      flush();
      // A blank line carrying omissions follows a paragraph that was removed.
      blanks = line.removed.length > 0 ? 1 : blanks + 1;
    }
  });
  flush();
  return elements;
}

function continues(next: Line | undefined): boolean {
  return next !== undefined && !isBlank(next) && !isPageBreak(next.text);
}

/** Classifies one paragraph by its first line, following Fountain's rules. */
function classify(lines: Line[], budget?: ImportBudget): Draft[] {
  let prefix: Draft[] | undefined;
  let start = 0;
  for (; start < lines.length; start++) {
    const line = lines[start] as Line;
    const text = line.text.trimStart();
    let draft: Draft;
    if (isForcedHeading(text)) {
      draft = single(
        "sceneHeading",
        line,
        heading(text.slice(1)),
        line.text.length - text.length + 1,
        budget,
      );
    } else if (text.startsWith(">") && centredText(line.text) === null) {
      draft = single("transition", line, text.slice(1).trim(), line.text.length - text.length + 1);
    } else {
      break;
    }
    if (line.marker) draft.type = line.marker;
    prefix ??= [];
    prefix.push(draft);
  }
  if (start === lines.length) return prefix ?? [];

  const remaining = start === 0 ? lines : lines.slice(start);
  const first = remaining[0] as Line;
  const t = first.text.trimStart();
  let made: Draft[];
  if (t.startsWith("!")) {
    const force = first.text.length - t.length;
    first.text = first.text.slice(0, force) + first.text.slice(force + 1);
    for (const item of first.removed) {
      if (item.column !== undefined && item.column > force) item.column--;
    }
    made = [action(remaining)];
  } else if (centredText(first.text) !== null) {
    made = [
      {
        type: "action",
        centred: true,
        lines: remaining.map((line) => {
          const text = centredText(line.text);
          return text === null
            ? entry(line, line.text)
            : entry(line, text, line.text.indexOf(">") + 1);
        }),
      },
    ];
  } else if (t.startsWith("@")) {
    made = speech(first, t.slice(1), remaining, first.text.length - t.length + 1);
  } else if (isLyric(t)) {
    made = [action(remaining)];
  } else if (remaining.length === 1 && isHeading(t)) {
    made = [single("sceneHeading", first, heading(t), first.text.length - t.length, budget)];
  } else if (remaining.length === 1 && isTransition(first.text)) {
    made = [single("transition", first, t.trim())];
  } else if (remaining.length > 1 && isCue(t)) {
    made = speech(first, t, remaining);
  } else {
    made = [action(remaining)];
  }
  const opening = made[0];
  if (opening && first.marker) opening.type = first.marker;
  if (!prefix) return made;
  for (const draft of made) prefix.push(draft);
  return prefix;
}

/** A scene heading's text, with any scene number set aside. */
function heading(text: string): { text: string; sceneNumber?: string } {
  const match = SCENE_NUMBER.exec(text);
  if (!match) return { text: text.trim() };
  return { text: text.slice(0, match.index).trim(), sceneNumber: match[1] as string };
}

function single(
  type: ElementType,
  line: Line,
  content: string | { text: string; sceneNumber?: string },
  from = 0,
  budget?: ImportBudget,
): Draft {
  const { text, sceneNumber } = typeof content === "string" ? { text: content } : content;
  if (sceneNumber !== undefined) {
    budget?.omission(sceneNumber);
    line.removed.push({ kind: "sceneNumber", text: sceneNumber });
  }
  return { type, lines: [entry(line, text, from)] };
}

/** `text` is a slice of the line starting at or after `from`, past any forcing syntax. */
function entry(line: Line, text: string, from = 0, lyric = false): DraftLine {
  return { line, text, start: text === line.text ? 0 : line.text.indexOf(text, from), lyric };
}

function action(lines: Line[]): Draft {
  return {
    type: "action",
    lines: lines.map((line) => {
      const text = line.text.trimStart();
      return isLyric(text)
        ? entry(line, text.slice(1), line.text.length - text.length + 1, true)
        : entry(line, line.text);
    }),
  };
}

/** A cue and the parentheticals and dialogue under it. */
function speech(first: Line, cueText: string, lines: readonly Line[], from = 0): Draft[] {
  const { cue, dual } = splitDual(cueText);
  const made: Draft[] = [{ type: "character", lines: [entry(first, cue, from)] }];
  if (dual) (made[0] as Draft).dual = true;
  for (let i = 1; i < lines.length; i++) {
    const line = lines[i] as Line;
    const left = line.text.trimStart();
    const t = left.trimEnd();
    const current = made.at(-1) as Draft;
    const lyric = isLyric(t);
    const start = line.text.length - left.length;
    const part = entry(line, lyric ? t.slice(1) : t, start + Number(lyric), lyric);
    if (line.marker) {
      made.push({ type: line.marker, lines: [part] });
    } else if (current.type === "parenthetical" && current.open) {
      current.lines.push(part);
      current.open = parentheticalClose(t) < 0;
    } else if (parentheticalOpen(t) >= 0) {
      made.push({ type: "parenthetical", lines: [part], open: parentheticalClose(t) < 0 });
    } else if (current.type === "dialogue") {
      current.lines.push(part);
    } else {
      made.push({ type: "dialogue", lines: [part] });
    }
  }
  return made;
}

/** Turns a draft into an element, reading emphasis line by line. */
function finish(draft: Draft, index: number, budget?: ImportBudget): Element {
  let text = "";
  const spans: Record<Style, Span[]> = { bold: [], italic: [], underline: [] };
  draft.lines.forEach(({ line, text: raw, start, lyric }, i) => {
    if (i > 0) text += "\n";
    // Action keeps its indentation; other elements do not (Fountain, "Indenting").
    const from =
      draft.type === "action" && !draft.centred ? 0 : raw.length - raw.trimStart().length;
    const trimmed = raw.slice(from).trimEnd();
    const notes = line.removed.length
      ? line.removed.filter(
          (item): item is Removed & { column: number } => item.column !== undefined,
        )
      : undefined;
    const positions = notes?.map(({ column }) =>
      Math.min(trimmed.length, Math.max(0, column - start - from)),
    );
    const parsed = parseInline(trimmed, positions);
    const offset = text.length;
    line.element = index;
    line.offset = offset;
    positions?.forEach((position, i) => {
      const note = notes?.[i];
      if (note) note.offset = offset + position;
    });
    for (const style of STYLES) {
      budget?.records(parsed[style].length);
      for (const [start, end] of parsed[style]) spans[style].push([offset + start, offset + end]);
    }
    // Lyrics are set in italics.
    if (lyric && parsed.text.length > 0) {
      budget?.records(1);
      spans.italic.push([offset, offset + parsed.text.length]);
    }
    text += parsed.text;
  });

  const element: { -readonly [K in keyof Element]: Element[K] } = { type: draft.type, text };
  for (const style of STYLES) {
    const normal = normaliseSpans(spans[style]);
    if (normal.length > 0) element[style] = normal;
  }
  if (draft.centred) element.centred = true;
  if (draft.dual && draft.type === "character") element.dual = true;
  if (draft.pageBreakBefore) element.pageBreakBefore = true;
  return element;
}

/** Gives each left-out item the element and place it sat at, or before. */
function collectLeftOut(
  lines: readonly Line[],
  elements: readonly Element[],
  leftOut: LeftOut[],
): void {
  const located = ({ kind, text }: Removed, at: number, offset: number): LeftOut =>
    offset > 0 ? { kind, text, at, offset } : { kind, text, at };
  let pending: Removed[] = [];
  for (const line of lines) {
    if (line.element === undefined) {
      for (const item of line.removed) pending.push(item);
      continue;
    }
    const start = line.offset ?? 0;
    for (const item of pending) leftOut.push(located(item, line.element, start));
    for (const item of line.removed) {
      leftOut.push(located(item, line.element, item.offset ?? start));
    }
    pending = [];
  }
  const last = elements.length - 1;
  for (const item of pending) {
    const end = elements[last]?.text.length;
    leftOut.push(end === undefined ? unlocated(item) : located(item, last, end));
  }
}
