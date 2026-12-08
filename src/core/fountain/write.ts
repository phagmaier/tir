/**
 * Writes the model as Fountain 1.1 (fountain.io/syntax). Each element is
 * written plainly where Fountain's inference reads it back as the same
 * element, forced (`!`, `.`, `>`, `@`) where that is needed, and otherwise
 * with Tir's type note, `[[tir:shot]]`, which other Fountain apps hide as a
 * note. Fountain has no shot, general, or way to force dialogue, so those
 * need the note. Each choice is checked by reading the paragraph back, and
 * what it reads is the script as the file holds it (`writeFountainKept`).
 *
 * An empty line anywhere in an element is a line of two spaces, and a
 * parenthetical's line ending in ")" with more of it below ends in "\)".
 * Some changes are too small to list: a tab, one cell in Tir, is written
 * as the space it prints as (a Fountain tab is four spaces); whitespace
 * ending a line is dropped; and a space's styles follow the words around
 * it, so an underline may break or run on under it (inline.ts). What
 * Fountain cannot hold, `losses.ts` lists for Export Fountain…: spaces
 * starting a line outside action or in centred text; a cue's line breaks;
 * the line breaks of a parenthetical under a cue that does not open with
 * "(" or opens with an empty line (both written as spaces); centring in a
 * speech; empty lines and spaces starting a title page line; and bold and
 * italic crossing inside a word (inline.ts).
 */
import { ELEMENT_FORMATS } from "../format.ts";
import { capitals } from "../layout.ts";
import { type Element, type ElementType, type Script, STYLES, type TitlePage } from "../model.ts";
import { escapeText, type StyledText, visibleStyles, writeInline } from "./inline.ts";
import { readFountain } from "./read.ts";
import {
  isLyric,
  isPageBreak,
  isSection,
  isSynopsis,
  isTransition,
  marker,
  parentheticalClose,
  parentheticalOpen,
  SCENE_NUMBER,
} from "./syntax.ts";

const SPEECH: readonly ElementType[] = ["parenthetical", "dialogue"];
const OPENING_TITLE_FIELD =
  /^\s*(?:TITLE|CREDIT|AUTHORS?|SOURCE|NOTES|DRAFT ?DATE|DATE|CONTACT|COPYRIGHT|REVISIONS?):\s*\S/;
const TRANSITION_CUE = /^(?:FADE (?:TO BLACK|OUT)|CUT TO BLACK)\.$/;
const PLAIN_CUE_SHAPE = /^(?!\\@|[!.>~=#])([^()^]+)(?:\(.*\)[ *_]*)?\^?$/;

export function writeFountain(script: Script, output: "file" | "fragment" = "file"): string {
  return write(script, output === "file").fountain;
}

/** A Fountain file and the script it holds: what reading the file gives. */
export interface WrittenFountain {
  readonly fountain: string;
  readonly kept: Script;
}

export function writeFountainKept(script: Script): WrittenFountain {
  return write(script, true);
}

function write(script: Script, compatibilityMarkers: boolean): WrittenFountain {
  const blocks: string[] = [];
  const titlePage = writeTitlePage(script.titlePage);
  if (titlePage) blocks.push(titlePage);

  const kept: Element[] = [];
  const { elements } = script;
  let i = 0;
  while (i < elements.length) {
    const element = elements[i] as Element;
    if (element.pageBreakBefore) blocks.push("===");
    const first = blocks.length === 0;
    let end = i + 1;
    let written: Paragraph;
    if (element.type === "character") {
      // A cue and the parentheticals and dialogue under it form one paragraph.
      while (end < elements.length) {
        const next = elements[end] as Element;
        if (!SPEECH.includes(next.type) || next.pageBreakBefore) break;
        end++;
      }
      written = writeSpeech(elements.slice(i, end), first, compatibilityMarkers);
    } else {
      written = writeParagraph(element, first, compatibilityMarkers);
    }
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

function writeTitlePage(page: TitlePage): string {
  const fields: [string, string, boolean][] = [
    ["Title", page.title, false],
    ["Credit", page.credit, false],
    ["Author", page.authors, false],
    ["Source", page.source, false],
    // A draft date that is not shown goes under a key Fountain apps ignore.
    page.showDraftDate
      ? ["Draft date", page.draftDate, true]
      : ["Hidden draft date", page.draftDate, false],
    ["Contact", page.contact, false],
  ];
  const lines: string[] = [];
  for (const [key, value, always] of fields) {
    // A blank line would end the title page, so empty lines are dropped.
    const values = value
      .split("\n")
      .filter((line) => line.trim() !== "")
      .map((line) => escapeText(line.trim()));
    if (values.length === 0) {
      if (always) lines.push(`${key}:`);
    } else if (values.length === 1) {
      lines.push(`${key}: ${values[0]}`);
    } else {
      lines.push(`${key}:`, ...values.map((line) => `    ${line}`));
    }
  }
  return lines.join("\n");
}

/** A paragraph of Fountain and the elements it reads back as. */
interface Paragraph {
  readonly text: string;
  readonly kept: readonly Element[];
}

/** Writes an element that is not part of a speech, in the plainest form that reads back. */
function writeParagraph(
  element: Element,
  first: boolean,
  compatibilityMarkers: boolean,
): Paragraph {
  const lines = elementLines(element);
  const [line, ...rest] = lines as [string, ...string[]];
  const heading = element.type === "sceneHeading" || element.type === "shot";
  const head = heading ? escapeSceneNumber(line) : line;
  // A prefix stands in for an empty first line's two spaces.
  const forced = (prefix: string) => `${prefix}${head.trim() === "" ? "" : head}`;
  const join = (firstLine: string, others = rest) => [firstLine, ...others].join("\n");
  const noted = (firstLine: string, others = rest) =>
    join(`${firstLine} ${marker(element.type)}`, others);

  const candidates: string[] = [];
  if (element.centred) {
    const centred = lines.map((l) => `>${l.trim()}<`);
    candidates.push(centred.join("\n"), noted(centred[0] as string, centred.slice(1)));
  } else {
    const forceAction =
      compatibilityMarkers &&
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
  return (
    choose(candidates, [withoutPageBreak(element)], (text) => readBack(text, first), FITS) ?? {
      text: last,
      kept: readBack(last, first),
    }
  );
}

/** Writes a cue and its speech as one paragraph, checking each element as it goes. */
function writeSpeech(
  speech: readonly Element[],
  first: boolean,
  compatibilityMarkers: boolean,
): Paragraph {
  const [cue, ...rest] = speech as [Element, ...Element[]];
  const target = inSpeech(cue);
  // A caret ending the cue's own text would read as dual dialogue.
  const ownCue = (elementLines(target)[0] as string).replace(/\^$/, "\\^");
  const cueLine = ownCue + (cue.dual ? " ^" : "");
  // A plain cue needs a line under it; a cue standing alone is forced.
  const more = rest.length > 0;
  const cueRead = (form: string) => readBack(more ? `${form}\nX` : form, first).slice(0, 1);
  const forced = `@${cueLine}`;
  const forceCue =
    !more ||
    (compatibilityMarkers &&
      (transitionLikeCue(ownCue) || (first && OPENING_TITLE_FIELD.test(cueLine))));
  const candidates = forceCue ? [forced] : [cueLine, forced];
  let paragraph = choose(candidates, [target], cueRead, FITS) ?? {
    text: forced,
    kept: cueRead(forced),
  };
  const read = (text: string) => readBack(text, first);

  for (const element of rest) {
    const sofar = paragraph;
    const forms = (shown: Element) => {
      const [head, ...others] = elementLines(shown) as [string, ...string[]];
      return [
        [sofar.text, head, ...others].join("\n"),
        [sofar.text, `${head} ${marker(shown.type)}`, ...others].join("\n"),
      ];
    };
    const target = inSpeech(element);
    const expected = [...sofar.kept, target];
    const best = choose(forms(target), expected, read, FITS);
    if (best) {
      paragraph = best;
      continue;
    }
    // Failing that, its lines join into one, which a type note keeps apart.
    const joined = forms({ ...target, text: target.text.replaceAll("\n", " ") });
    const noted = joined[1] as string;
    paragraph = choose(joined, expected, read, ["type"]) ?? {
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

/** A speech's element as a speech can hold it: never centred, and a cue on one line. */
function inSpeech(element: Element): Element {
  const { pageBreakBefore: _p, centred: _c, ...rest } = element;
  return rest.type === "character" ? { ...rest, text: rest.text.replaceAll("\n", " ") } : rest;
}

/**
 * How closely a paragraph must read back: its text and visible styles as
 * Fountain can hold them, its text alone, or only its element's type.
 */
type Fit = "styles" | "text" | "type";
const FITS: readonly Fit[] = ["styles", "text", "type"];

/**
 * The first candidate to read back as `expected` at the closest fit, with
 * what it reads back as, or null. Earlier elements must stay as they read.
 */
function choose(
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

/** Whether elements read back as expected: all but the last exactly, the last to `fit`. */
function fits(got: readonly Element[], expected: readonly Element[], fit: Fit): boolean {
  const last = expected.length - 1;
  return (
    got.length === expected.length &&
    got.every((element, i) => alike(element, expected[i] as Element, i < last ? "styles" : fit))
  );
}

/** Reads a paragraph as the file would: as its first, or after a title page. */
function readBack(paragraph: string, first: boolean): readonly Element[] {
  // Only the file's first paragraph can be taken for a title page.
  return readFountain(paragraph, { titlePage: first }).script.elements;
}

/**
 * Whether `got` is `expected` to the given fit. It leaves out what Fountain
 * changes but prints the same (tabs, whitespace ending a line, styles on
 * spaces) and spaces starting a line where Fountain ignores them, outside
 * action.
 */
function alike(got: Element, expected: Element, fit: Fit): boolean {
  if (got.type !== expected.type || !!got.dual !== !!expected.dual) return false;
  if (fit === "type") return true;
  if (!!got.centred !== !!expected.centred) return false;
  if (got.text !== expected.text && shownText(got) !== shownText(expected)) return false;
  // The same shown text has the same visible characters to compare styles on.
  if (fit === "text" || (unstyled(got) && unstyled(expected))) return true;
  return visibleStyles(got) === visibleStyles(expected);
}

const unstyled = (element: Element) => STYLES.every((style) => !element[style]?.length);

export function printedText({ type, text }: Element): string {
  return ELEMENT_FORMATS[type].capitals ? capitals(text) : text;
}

/** An element's lines as `alike` compares them. */
function shownText(element: Element): string {
  const indented = element.type === "action" && !element.centred;
  return printedText(element)
    .split("\n")
    .map((line) => {
      const spaced = line.replaceAll("\t", " ").trimEnd();
      return indented ? spaced : spaced.trimStart();
    })
    .join("\n");
}

/** An element's lines, styled and escaped, so no line reads as Fountain syntax. */
export function elementLines(element: Element, syntaxType = element.type): string[] {
  const texts = printedText(element).split("\n");
  let start = 0;
  return texts.map((text, k) => {
    const end = start + text.length;
    // A Fountain tab is four spaces; Tir gives a tab one cell, as a space.
    const styled: StyledText = {
      text: text.replaceAll("\t", " "),
      bold: [],
      italic: [],
      underline: [],
    };
    for (const style of STYLES) {
      for (const [s, e] of element[style] ?? []) {
        if (s < end && e > start)
          styled[style].push([Math.max(s, start) - start, Math.min(e, end) - start]);
      }
    }
    start = end + 1;
    return escapeLine(writeInline(styled).trimEnd(), syntaxType, k === texts.length - 1);
  });
}

function escapeLine(text: string, type: ElementType, last: boolean): string {
  // Two spaces keep an empty line inside an element.
  if (text.trim() === "") return "  ";
  // In a speech, a "(" opening dialogue's line would start a parenthetical,
  // and a ")" ending a parenthetical's line, with more of it below, end it.
  let at = -1;
  if (type === "dialogue") at = parentheticalOpen(text);
  else if (type === "parenthetical" && !last) at = parentheticalClose(text);
  const line = at < 0 ? text : `${text.slice(0, at)}\\${text.slice(at)}`;
  if (!(isSection(line) || isSynopsis(line) || isPageBreak(line) || isLyric(line))) return line;
  const indent = line.length - line.trimStart().length;
  return `${line.slice(0, indent)}\\${line.slice(indent)}`;
}

function escapeSceneNumber(line: string): string {
  return line.replace(SCENE_NUMBER, (number) => number.replace("#", "\\#"));
}

function withoutPageBreak(element: Element): Element {
  const { pageBreakBefore: _, ...rest } = element;
  return rest;
}
