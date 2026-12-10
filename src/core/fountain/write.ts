import { displayedText } from "../format.ts";
import {
  type Element,
  type ElementType,
  type Script,
  type Span,
  STYLES,
  type Style,
  type TitlePage,
} from "../model.ts";
import { isUnstyled, type StyledText } from "../styled-text.ts";
import { escapeText, visibleStyles, writeInline } from "./inline.ts";
import { readFountain, readFountainFragment } from "./read.ts";
import {
  EMPTY_LINE,
  isLyric,
  isPageBreak,
  isSection,
  isSynopsis,
  isTransition,
  keepsIndentation,
  PAGE_BREAK,
  parentheticalClose,
  parentheticalOpen,
  SCENE_NUMBER,
  typeNote,
} from "./syntax.ts";

const SPEECH: readonly ElementType[] = ["parenthetical", "dialogue"];
const OPENING_TITLE_FIELD =
  /^\s*(?:TITLE|CREDIT|AUTHORS?|SOURCE|NOTES|DRAFT ?DATE|DATE|CONTACT|COPYRIGHT|REVISIONS?):\s*\S/;
const TRANSITION_CUE = /^(?:FADE (?:TO BLACK|OUT)|CUT TO BLACK)\.$/;
const PLAIN_CUE_SHAPE = /^(?!\\@|[!.>~=#])([^()^]+)(?:\(.*\)[ *_]*)?\^?$/;
const DUAL_MARK_AT_END = /\^$/;
const STAND_IN_DIALOGUE = "X";
const TITLE_CONTINUATION_INDENT = "    ";

type Output = "file" | "fragment";

export interface WrittenFountain {
  readonly fountain: string;
  readonly kept: Script;
}

interface Paragraph {
  readonly text: string;
  readonly kept: readonly Element[];
}

interface Place {
  readonly first: boolean;
  readonly output: Output;
}

type Fit = "styles" | "text" | "type";
const FITS_CLOSEST_FIRST: readonly Fit[] = ["styles", "text", "type"];

export function writeFountain(script: Script): string {
  return write(script, "file").fountain;
}

export function writeFountainFragment(script: Script): string {
  return write(script, "fragment").fountain;
}

export function writeFountainKept(script: Script): WrittenFountain {
  return write(script, "file");
}

function write(script: Script, output: Output): WrittenFountain {
  const blocks: string[] = [];
  const titlePage = writeTitlePage(script.titlePage);
  if (titlePage) blocks.push(titlePage);

  const kept: Element[] = [];
  const { elements } = script;
  let i = 0;
  while (i < elements.length) {
    const element = elements[i] as Element;
    if (element.pageBreakBefore) blocks.push(PAGE_BREAK);
    const place: Place = { first: blocks.length === 0, output };
    const end = element.type === "character" ? speechEnd(elements, i) : i + 1;
    const written =
      element.type === "character"
        ? writeSpeech(elements.slice(i, end), place)
        : writeParagraph(element, place);
    blocks.push(written.text);
    written.kept.forEach((read, k) => {
      kept.push(k === 0 && element.pageBreakBefore ? { ...read, pageBreakBefore: true } : read);
    });
    i = end;
  }
  return {
    fountain: blocks.length > 0 ? `${blocks.join("\n\n")}\n` : "",
    kept: { titlePage: readFountain(titlePage).script.titlePage, elements: kept },
  };
}

function speechEnd(elements: readonly Element[], cue: number): number {
  let end = cue + 1;
  while (end < elements.length) {
    const next = elements[end] as Element;
    if (!SPEECH.includes(next.type) || next.pageBreakBefore) break;
    end++;
  }
  return end;
}

interface KeyedValue {
  readonly key: string;
  readonly value: string;
  readonly keptWhenEmpty?: true;
}

function writeTitlePage(page: TitlePage): string {
  const fields: readonly KeyedValue[] = [
    { key: "Title", value: page.title },
    { key: "Credit", value: page.credit },
    { key: "Author", value: page.authors },
    { key: "Source", value: page.source },
    page.showDraftDate
      ? { key: "Draft date", value: page.draftDate, keptWhenEmpty: true }
      : { key: "Hidden draft date", value: page.draftDate },
    { key: "Contact", value: page.contact },
  ];
  const lines: string[] = [];
  for (const { key, value, keptWhenEmpty } of fields) {
    const values = value
      .split("\n")
      .filter((line) => line.trim() !== "")
      .map((line) => escapeText(line.trim()));
    if (values.length === 0) {
      if (keptWhenEmpty) lines.push(`${key}:`);
    } else if (values.length === 1) {
      lines.push(`${key}: ${values[0]}`);
    } else {
      lines.push(`${key}:`, ...values.map((line) => `${TITLE_CONTINUATION_INDENT}${line}`));
    }
  }
  return lines.join("\n");
}

function writeParagraph(element: Element, place: Place): Paragraph {
  const lines = elementLines(element, element.type);
  const [line, ...rest] = lines as [string, ...string[]];
  const heading = element.type === "sceneHeading" || element.type === "shot";
  const head = heading ? escapeSceneNumber(line) : line;
  const forced = (mark: string) => `${mark}${head.trim() === "" ? "" : head}`;
  const join = (firstLine: string, others = rest) => [firstLine, ...others].join("\n");
  const noted = (firstLine: string, others = rest) =>
    join(`${firstLine} ${typeNote(element.type)}`, others);

  const candidates: string[] = [];
  if (element.centred) {
    const centred = lines.map((l) => `>${l.trim()}<`);
    candidates.push(centred.join("\n"), noted(centred[0] as string, centred.slice(1)));
  } else {
    const forceAction =
      place.output === "file" &&
      element.type === "action" &&
      rest.length > 0 &&
      looksLikeUncasedCue(head);
    if (!forceAction) candidates.push(join(head));
    if (element.type === "action") candidates.push(join(forced("!")));
    if (heading) candidates.push(join(forced(".")), noted(forced(".")));
    if (element.type === "transition") candidates.push(join(forced(">")));
    candidates.push(noted(forced("!")));
  }
  const last = candidates.at(-1) as string;
  const read = (text: string) => readBack(text, place);
  return (
    closestReadBack(candidates, [withoutPageBreak(element)], read, FITS_CLOSEST_FIRST) ?? {
      text: last,
      kept: read(last),
    }
  );
}

function writeSpeech(speech: readonly Element[], place: Place): Paragraph {
  const [cue, ...rest] = speech as [Element, ...Element[]];
  const target = inSpeech(cue);
  const ownCue = (elementLines(target, target.type)[0] as string).replace(DUAL_MARK_AT_END, "\\^");
  const cueLine = ownCue + (cue.dual ? " ^" : "");
  const more = rest.length > 0;
  const cueRead = (form: string) =>
    readBack(more ? `${form}\n${STAND_IN_DIALOGUE}` : form, place).slice(0, 1);
  const forced = `@${cueLine}`;
  const forceCue =
    !more ||
    (place.output === "file" &&
      (transitionLikeCue(ownCue) || (place.first && OPENING_TITLE_FIELD.test(cueLine))));
  const candidates = forceCue ? [forced] : [cueLine, forced];
  let paragraph = closestReadBack(candidates, [target], cueRead, FITS_CLOSEST_FIRST) ?? {
    text: forced,
    kept: cueRead(forced),
  };
  const read = (text: string) => readBack(text, place);

  for (const element of rest) {
    const sofar = paragraph;
    const forms = (shown: Element) => {
      const [head, ...others] = elementLines(shown, shown.type) as [string, ...string[]];
      return [
        [sofar.text, head, ...others].join("\n"),
        [sofar.text, `${head} ${typeNote(shown.type)}`, ...others].join("\n"),
      ];
    };
    const target = inSpeech(element);
    const expected = [...sofar.kept, target];
    const best = closestReadBack(forms(target), expected, read, FITS_CLOSEST_FIRST);
    if (best) {
      paragraph = best;
      continue;
    }
    const oneLine = forms({ ...target, text: target.text.replaceAll("\n", " ") });
    const noted = oneLine[1] as string;
    paragraph = closestReadBack(oneLine, expected, read, ["type"]) ?? {
      text: noted,
      kept: read(noted),
    };
  }
  return paragraph;
}

function looksLikeUncasedCue(line: string): boolean {
  if (/\p{Cased}/u.test(line)) return false;
  const name = PLAIN_CUE_SHAPE.exec(line.trimStart())?.[1];
  return name !== undefined && /\p{L}/u.test(name);
}

function transitionLikeCue(cue: string): boolean {
  const extension = cue.indexOf("(");
  const name = (extension < 0 ? cue : cue.slice(0, extension)).trim();
  return isTransition(name) || TRANSITION_CUE.test(name);
}

function inSpeech(element: Element): Element {
  const { pageBreakBefore: _p, centred: _c, ...rest } = element;
  return rest.type === "character" ? { ...rest, text: rest.text.replaceAll("\n", " ") } : rest;
}

function closestReadBack(
  candidates: readonly string[],
  expected: readonly Element[],
  read: (text: string) => readonly Element[],
  fitsTried: readonly Fit[],
): Paragraph | null {
  const reads = new Map<string, readonly Element[]>();
  for (const fit of fitsTried) {
    for (const text of candidates) {
      let kept = reads.get(text);
      if (!kept) {
        kept = read(text);
        reads.set(text, kept);
      }
      if (fits(kept, expected, fit)) return { text, kept };
    }
  }
  return null;
}

function fits(got: readonly Element[], expected: readonly Element[], fit: Fit): boolean {
  const last = expected.length - 1;
  return (
    got.length === expected.length &&
    got.every((element, i) => alike(element, expected[i] as Element, i < last ? "styles" : fit))
  );
}

function readBack(paragraph: string, place: Place): readonly Element[] {
  const read = place.first ? readFountain(paragraph) : readFountainFragment(paragraph);
  return read.script.elements;
}

function alike(got: Element, expected: Element, fit: Fit): boolean {
  if (got.type !== expected.type || !!got.dual !== !!expected.dual) return false;
  if (fit === "type") return true;
  if (!!got.centred !== !!expected.centred) return false;
  if (got.text !== expected.text && comparableText(got) !== comparableText(expected)) return false;
  if (fit === "text" || (isUnstyled(got) && isUnstyled(expected))) return true;
  return visibleStyles(got) === visibleStyles(expected);
}

export function shownLines(element: Element): string[] {
  return displayedText(element.type, element.text)
    .split("\n")
    .map((line) => line.replaceAll("\t", " ").trimEnd());
}

function comparableText(element: Element): string {
  const indented = keepsIndentation(element);
  return shownLines(element)
    .map((line) => (indented ? line : line.trimStart()))
    .join("\n");
}

export function elementLines(element: Element, syntaxType: ElementType): string[] {
  const texts = displayedText(element.type, element.text).split("\n");
  let start = 0;
  return texts.map((text, k) => {
    const line = styledLine(element, text, start);
    start += text.length + 1;
    return escapeLine(writeInline(line).trimEnd(), syntaxType, k === texts.length - 1);
  });
}

function styledLine(element: Element, text: string, start: number): StyledText {
  const end = start + text.length;
  const line: { text: string } & Record<Style, Span[]> = {
    text: text.replaceAll("\t", " "),
    bold: [],
    italic: [],
    underline: [],
  };
  for (const style of STYLES) {
    for (const [from, to] of element[style] ?? []) {
      if (from < end && to > start) {
        line[style].push([Math.max(from, start) - start, Math.min(to, end) - start]);
      }
    }
  }
  return line;
}

function escapeLine(text: string, type: ElementType, last: boolean): string {
  if (text.trim() === "") return EMPTY_LINE;
  const at = misreadParenthesis(text, type, last);
  const line = at < 0 ? text : `${text.slice(0, at)}\\${text.slice(at)}`;
  if (!readsAsLineSyntax(line)) return line;
  const indent = line.length - line.trimStart().length;
  return `${line.slice(0, indent)}\\${line.slice(indent)}`;
}

function misreadParenthesis(text: string, type: ElementType, last: boolean): number {
  if (type === "dialogue") return parentheticalOpen(text);
  if (type === "parenthetical" && !last) return parentheticalClose(text);
  return -1;
}

function readsAsLineSyntax(line: string): boolean {
  return isSection(line) || isSynopsis(line) || isPageBreak(line) || isLyric(line);
}

function escapeSceneNumber(line: string): string {
  return line.replace(SCENE_NUMBER, (number) => number.replace("#", "\\#"));
}

function withoutPageBreak(element: Element): Element {
  const { pageBreakBefore: _, ...rest } = element;
  return rest;
}
