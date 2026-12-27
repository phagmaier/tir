import { capitals, straightApostrophes } from "./format.ts";
import type { Element, Span } from "./model.ts";

export type Finding =
  | {
      readonly kind:
        | "cueWithoutDialogue"
        | "speechWithoutCue"
        | "headingPrefix"
        | "emptyElement"
        | "emptyScene";
      readonly index: number;
    }
  | {
      readonly kind: "nearDuplicateName";
      readonly index: number;
      readonly name: string;
      readonly suggested: string;
    };

export interface Writing {
  readonly element: number;
  readonly sceneHeading: number;
}

type ElementFlag = Exclude<Finding["kind"], "nearDuplicateName">;

type Letters = readonly string[];

interface NameUse {
  readonly name: string;
  readonly letters: Letters;
  readonly first: number;
  count: number;
}

const HEADING_PREFIX = /^(?:INT\.\/\s?EXT\.|EXT\.\/\s?INT\.|INT\.|EXT\.|I\/E\.|EST\.)(?=\s|$)/i;
const EMPTY_PARENTHESES = /^\(\s*\)$/;
const NAME = /^[\p{L}\p{M}]+(?:[ ’'-][\p{L}\p{M}]+)*$/u;
const LETTER = /^\p{L}$/u;
const SHORTEST_CHECKED_NAME = 4;

export function checkFormatting(elements: readonly Element[]): Finding[] {
  if (isNewBlankDraft(elements)) return [];
  return [
    ...flagged(elements, "emptyElement", isBlank),
    ...flagged(elements, "headingPrefix", lacksHeadingPrefix),
    ...emptyScenes(elements),
    ...speechesWithoutCue(elements),
    ...cuesWithoutDialogue(elements),
    ...nearDuplicateNames(elements),
  ].sort((a, b) => a.index - b.index);
}

export function whileWriting(findings: readonly Finding[], writing: Writing): Finding[] {
  return findings.filter(
    ({ kind, index }) =>
      !(kind === "emptyElement" && index === writing.element) &&
      !(kind === "emptyScene" && index === writing.sceneHeading),
  );
}

export interface Entering {
  readonly element: number;
  readonly caretInIt: boolean;
}

const HELD_WHILE_TYPED: ReadonlySet<Finding["kind"]> = new Set([
  "nearDuplicateName",
  "headingPrefix",
]);

export function whileEntering(findings: readonly Finding[], entering: Entering | null): Finding[] {
  return findings.filter(
    ({ kind, index }) =>
      index !== entering?.element ||
      (kind !== "cueWithoutDialogue" && !(entering.caretInIt && HELD_WHILE_TYPED.has(kind))),
  );
}

function isNewBlankDraft(elements: readonly Element[]): boolean {
  return elements.length === 1 && elements[0]?.type === "action" && !elements[0].text.trim();
}

function isBlank({ type, text }: Element): boolean {
  const trimmed = text.trim();
  return !trimmed || (type === "parenthetical" && EMPTY_PARENTHESES.test(trimmed));
}

export function isSpoken({ type }: Pick<Element, "type">): boolean {
  return type === "parenthetical" || type === "dialogue";
}

function isNamedCue(element: Element): boolean {
  return element.type === "character" && !isBlank(element);
}

function lacksHeadingPrefix(element: Element): boolean {
  return (
    element.type === "sceneHeading" &&
    !isBlank(element) &&
    !HEADING_PREFIX.test(element.text.trim())
  );
}

function flagged(
  elements: readonly Element[],
  kind: ElementFlag,
  applies: (element: Element) => boolean,
): Finding[] {
  const findings: Finding[] = [];
  elements.forEach((element, index) => {
    if (applies(element)) findings.push({ kind, index });
  });
  return findings;
}

function emptyScenes(elements: readonly Element[]): Finding[] {
  const findings: Finding[] = [];
  let unfilledHeading: number | null = null;
  const closeScene = () => {
    if (unfilledHeading !== null) findings.push({ kind: "emptyScene", index: unfilledHeading });
  };
  elements.forEach((element, index) => {
    if (element.type === "sceneHeading") {
      closeScene();
      unfilledHeading = isBlank(element) ? null : index;
    } else if (!isBlank(element)) {
      unfilledHeading = null;
    }
  });
  closeScene();
  return findings;
}

function speechesWithoutCue(elements: readonly Element[]): Finding[] {
  const findings: Finding[] = [];
  let speaker = false;
  elements.forEach((element, index) => {
    if (!isSpoken(element)) speaker = isNamedCue(element);
    else if (!speaker && !isBlank(element)) findings.push({ kind: "speechWithoutCue", index });
  });
  return findings;
}

function cuesWithoutDialogue(elements: readonly Element[]): Finding[] {
  const findings: Finding[] = [];
  let silentCue: number | null = null;
  const closeSpeech = () => {
    if (silentCue !== null) findings.push({ kind: "cueWithoutDialogue", index: silentCue });
  };
  elements.forEach((element, index) => {
    if (element.type === "dialogue") {
      if (!isBlank(element)) silentCue = null;
    } else if (element.type !== "parenthetical") {
      closeSpeech();
      silentCue = isNamedCue(element) ? index : null;
    }
  });
  closeSpeech();
  return findings;
}

function nearDuplicateNames(elements: readonly Element[]): Finding[] {
  const names = cueNames(elements);
  const established = names.filter(({ count }) => count > 1);
  return names.flatMap(({ name, letters, first, count }): Finding[] => {
    if (count > 1) return [];
    const [only, ...more] = established.filter((other) =>
      oneLetterEditApart(letters, other.letters),
    );
    return only && more.length === 0
      ? [{ kind: "nearDuplicateName", index: first, name, suggested: only.name }]
      : [];
  });
}

function cueNames(elements: readonly Element[]): NameUse[] {
  const names = new Map<string, NameUse>();
  elements.forEach((element, index) => {
    if (!isNamedCue(element)) return;
    const name = cueName(element.text);
    if (!NAME.test(name)) return;
    const used = names.get(name);
    if (used) used.count++;
    else {
      const letters = [...name];
      if (letters.length >= SHORTEST_CHECKED_NAME) {
        names.set(name, { name, letters, first: index, count: 1 });
      }
    }
  });
  return [...names.values()];
}

export function cueNameRange(cue: string): Span {
  const open = cue.indexOf("(");
  const prefix = (open < 0 ? cue : cue.slice(0, open)).trimEnd();
  return [prefix.length - prefix.trimStart().length, prefix.length];
}

export function cueName(cue: string): string {
  const [from, to] = cueNameRange(cue);
  return capitals(cue.slice(from, to).normalize("NFC"));
}

export function nameKey(name: string): string {
  return straightApostrophes(name).toLowerCase().normalize("NFC");
}

function oneLetterEditApart(a: Letters, b: Letters): boolean {
  if (Math.abs(a.length - b.length) > 1) return false;
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let endA = a.length;
  let endB = b.length;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    endA--;
    endB--;
  }
  const left = endA - start;
  const right = endB - start;
  if (Math.max(left, right) === 1) {
    return (
      (!left || LETTER.test(a[start] as string)) && (!right || LETTER.test(b[start] as string))
    );
  }
  return (
    left === 2 &&
    right === 2 &&
    a[start] === b[start + 1] &&
    a[start + 1] === b[start] &&
    LETTER.test(a[start] as string) &&
    LETTER.test(a[start + 1] as string)
  );
}
