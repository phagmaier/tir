import { displayedText, straightApostrophes } from "./format.ts";
import type { ElementType } from "./model.ts";

export interface Word {
  readonly start: number;
  readonly end: number;
  readonly text: string;
}

const WORD = /[\p{L}\p{M}\p{Nd}]+(?:['’][\p{L}\p{M}\p{Nd}]+)*/gu;
const DIGIT = /\p{Nd}/u;
const POSSESSIVE = /['’]s$/i;

function wordsOf(text: string): Word[] {
  const words: Word[] = [];
  for (const match of text.matchAll(WORD)) {
    words.push({ start: match.index, end: match.index + match[0].length, text: match[0] });
  }
  return words;
}

export const SCREENPLAY_WORDS: readonly string[] = [
  "cont'd",
  "pov",
  "pre",
  "prelap",
  "sfx",
  "vfx",
  "fx",
  "mos",
  "mcu",
  "ots",
  "offscreen",
  "voiceover",
  "slo",
  "walkie",
];

type Pair = readonly [from: string, to: string];

interface Affix {
  readonly strip: string;
  readonly add: string;
  readonly condition: RegExp | null;
}

interface AffixClass {
  readonly crossProduct: boolean;
  readonly rules: Affix[];
}

interface AffixFile {
  readonly prefixes: ReadonlyMap<string, AffixClass>;
  readonly suffixes: ReadonlyMap<string, AffixClass>;
  readonly conversions: readonly Pair[];
  readonly replacements: readonly Pair[];
  readonly triedLetters: readonly string[];
  readonly noSuggestFlag: string;
  readonly onlyInCompoundFlag: string;
}

const SKIPPED_DIRECTIVES: Readonly<Record<string, true>> = {
  WORDCHARS: true,
  COMPOUNDMIN: true,
  COMPOUNDRULE: true,
};

type Case = "lower" | "title" | "upper" | "mixed";

type OfferKind =
  | "sameWord"
  | "replacement"
  | "swap"
  | "known"
  | "oneEdit"
  | "missingSpace"
  | "twoEdits";

const RANK_AMONG_EQUAL_EDITS: Readonly<Record<OfferKind, number>> = {
  sameWord: 0,
  replacement: 1,
  swap: 2,
  known: 3,
  oneEdit: 4,
  missingSpace: 5,
  twoEdits: 6,
};

interface Offer {
  readonly text: string;
  readonly edits: number;
  readonly kind: OfferKind;
  readonly closeness: number;
}

interface KnownTarget {
  readonly plain: string;
  readonly plainOwner: string | null;
}

const MOST_SUGGESTIONS = 6;
const TWO_EDITS_WHEN_FEWER_THAN = 3;
const LONGEST_FOR_TWO_EDITS = 10;
const MOST_KNOWN_EDITS = 2;
const SHORTEST_SPLIT_WORD = 2;

export class Dictionary {
  private readonly forms = new Set<string>();
  private readonly capitalisedForms = new Map<string, string[]>();
  private readonly neverSuggested = new Set<string>();
  private readonly conversions: readonly Pair[];
  private readonly replacements: readonly Pair[];
  private readonly triedLetters: readonly string[];

  private constructor({ conversions, replacements, triedLetters }: AffixFile) {
    this.conversions = conversions;
    this.replacements = replacements;
    this.triedLetters = triedLetters;
  }

  static parse(aff: string, dic: string): Dictionary {
    const affixFile = readAffixFile(aff);
    const { noSuggestFlag, onlyInCompoundFlag } = affixFile;
    const dictionary = new Dictionary(affixFile);
    const [_wordCount, ...entries] = dic.split(/\r?\n/);
    for (const entry of entries) {
      const word = entry.trim().split(/\s/)[0] as string;
      if (!word) continue;
      const slash = word.indexOf("/");
      const root = slash < 0 ? word : word.slice(0, slash);
      const flags = slash < 0 ? "" : word.slice(slash + 1);
      if (onlyInCompoundFlag && flags.includes(onlyInCompoundFlag)) continue;
      const neverSuggested = !!noSuggestFlag && flags.includes(noSuggestFlag);
      for (const form of affixed(root, flags, affixFile)) {
        dictionary.list(form);
        if (neverSuggested) dictionary.neverSuggested.add(form);
      }
    }
    return dictionary;
  }

  add(word: string): void {
    this.list(this.convert(word));
  }

  has(word: string): boolean {
    if (this.holds(word)) return true;
    const plain = withoutAccents(word);
    return plain !== word && this.holds(plain);
  }

  suggest(word: string, names: Iterable<string> = [], words: Iterable<string> = []): string[] {
    const typed = this.convert(word);
    const lower = typed.toLowerCase();
    const offers = new Offers(lower);
    offers.addTypedWordAs(this.otherSpellingsOf(typed, lower));
    const plain = withoutAccents(lower);
    if (plain !== lower) this.offerSpelling(offers, plain, 0, "sameWord");
    for (const candidate of this.replacementsIn(lower)) {
      this.offerSpelling(offers, candidate, 1, "replacement");
    }
    for (const candidate of swapsIn(lower)) this.offerSpelling(offers, candidate, 1, "swap");
    const owner = withoutPossessive(lower);
    const target = { plain, plainOwner: owner === null ? null : withoutAccents(owner) };
    this.offerKnown(offers, target, names, (converted, folded) =>
      converted === folded
        ? (this.spellingOfWord(folded) ?? withCapitalsOf(typed, folded))
        : converted,
    );
    this.offerKnown(offers, target, words, (converted) => converted);
    const near = this.oneEditFrom(lower);
    for (const candidate of near) this.offerSpelling(offers, candidate, 1, "oneEdit");
    for (const candidate of spacesIn(lower)) {
      this.offerSpelling(offers, candidate, 2, "missingSpace");
    }
    if (offers.count < TWO_EDITS_WHEN_FEWER_THAN && lower.length <= LONGEST_FOR_TWO_EDITS) {
      for (const once of near) {
        for (const candidate of this.oneEditFrom(once)) {
          this.offerSpelling(offers, candidate, 2, "twoEdits");
        }
      }
    }
    return presented(word, typed, offers.closestFirst());
  }

  private offerKnown(
    offers: Offers,
    target: KnownTarget,
    texts: Iterable<string>,
    spelling: (converted: string, folded: string) => string,
  ): void {
    for (const text of texts) {
      const converted = this.convert(text);
      const folded = converted.toLowerCase();
      const plain = withoutAccents(folded);
      const edits = editDistance(target.plain, plain, MOST_KNOWN_EDITS);
      const ownerEdits =
        target.plainOwner === null
          ? Number.POSITIVE_INFINITY
          : editDistance(target.plainOwner, plain, MOST_KNOWN_EDITS);
      if (edits > MOST_KNOWN_EDITS && ownerEdits > MOST_KNOWN_EDITS) continue;
      const spelled = spelling(converted, folded);
      if (edits <= MOST_KNOWN_EDITS) this.offer(offers, spelled, edits, "known");
      if (ownerEdits <= MOST_KNOWN_EDITS) {
        this.offer(offers, `${spelled}'s`, ownerEdits, "known");
      }
    }
  }

  private otherSpellingsOf(typed: string, lower: string): string[] {
    const suggestible = (form: string) => form !== typed && !this.neverSuggested.has(form);
    const small = this.forms.has(lower) && suggestible(lower) ? [lower] : [];
    const capitalised = this.capitalisedForms.get(lower)?.find(suggestible);
    return capitalised ? [...small, capitalised] : small;
  }

  private offer(offers: Offers, text: string, edits: number, kind: OfferKind): void {
    if (!this.neverSuggested.has(text)) offers.add(text, edits, kind);
  }

  private offerSpelling(offers: Offers, candidate: string, edits: number, kind: OfferKind): void {
    const spelling = this.spellingOf(candidate);
    if (spelling) this.offer(offers, spelling, edits, kind);
  }

  private spellingOf(candidate: string): string | undefined {
    if (!candidate.includes(" ")) return this.spellingOfWord(candidate);
    return candidate.split(" ").every((part) => this.forms.has(part)) ? candidate : undefined;
  }

  private spellingOfWord(lower: string): string | undefined {
    if (this.forms.has(lower)) return lower;
    return this.capitalisedForms.get(lower)?.[0];
  }

  private replacementsIn(lower: string): string[] {
    const candidates: string[] = [];
    for (const [from, to] of this.replacements) {
      for (let at = lower.indexOf(from); at >= 0; at = lower.indexOf(from, at + 1)) {
        candidates.push(lower.slice(0, at) + to + lower.slice(at + from.length));
      }
    }
    return candidates;
  }

  private oneEditFrom(word: string): string[] {
    const out: string[] = [];
    for (let i = 0; i < word.length; i++) {
      const before = word.slice(0, i);
      const after = word.slice(i + 1);
      const next = after[0];
      if (next !== undefined) out.push(before + next + word[i] + after.slice(1));
      out.push(before + after);
      for (const letter of this.triedLetters) {
        if (letter !== word[i]) out.push(before + letter + after);
      }
    }
    for (let i = 0; i <= word.length; i++) {
      for (const letter of this.triedLetters) out.push(word.slice(0, i) + letter + word.slice(i));
    }
    return out;
  }

  private holds(word: string): boolean {
    const converted = this.convert(word);
    if (this.forms.has(converted)) return true;
    const lower = converted.toLowerCase();
    switch (caseOf(converted)) {
      case "title":
        return this.forms.has(lower);
      case "upper":
        return this.forms.has(lower) || this.capitalisedForms.has(lower);
      default:
        return false;
    }
  }

  private list(word: string): void {
    this.forms.add(word);
    const lower = word.toLowerCase();
    if (lower === word) return;
    const forms = this.capitalisedForms.get(lower);
    if (!forms) this.capitalisedForms.set(lower, [word]);
    else if (!forms.includes(word)) forms.push(word);
  }

  private convert(word: string): string {
    let out = word;
    for (const [from, to] of this.conversions) out = out.replaceAll(from, to);
    return out;
  }
}

function readAffixFile(aff: string): AffixFile {
  const prefixes = new Map<string, AffixClass>();
  const suffixes = new Map<string, AffixClass>();
  const conversions: Pair[] = [];
  const replacements: Pair[] = [];
  let letters = "";
  let noSuggestFlag = "";
  let onlyInCompoundFlag = "";
  for (const line of aff.split(/\r?\n/)) {
    const fields = line.trim().split(/\s+/);
    const directive = fields[0] as string;
    if (!directive || directive.startsWith("#")) continue;
    const [, first = "", second = ""] = fields;
    switch (directive) {
      case "SET":
        if (first !== "UTF-8") throw new Error(`The dictionary is in ${first}, not UTF-8.`);
        break;
      case "FLAG":
        throw new Error(`Tir's spell checker reads only one-character flags, not ${first}.`);
      case "TRY":
        letters = first;
        break;
      case "NOSUGGEST":
        noSuggestFlag = first;
        break;
      case "ONLYINCOMPOUND":
        onlyInCompoundFlag = first;
        break;
      case "ICONV":
        if (fields.length === 3) conversions.push([first, second]);
        break;
      case "REP":
        if (fields.length === 3) replacements.push([first, second.replaceAll("_", " ")]);
        break;
      case "PFX":
        readAffix(prefixes, fields, line, (pattern) => `^(?:${pattern})`);
        break;
      case "SFX":
        readAffix(suffixes, fields, line, (pattern) => `(?:${pattern})$`);
        break;
      default:
        if (!Object.hasOwn(SKIPPED_DIRECTIVES, directive)) {
          throw new Error(`Tir's spell checker does not read Hunspell's ${directive}.`);
        }
    }
  }
  return {
    prefixes,
    suffixes,
    conversions,
    replacements,
    triedLetters: [...new Set(letters.toLowerCase())],
    noSuggestFlag,
    onlyInCompoundFlag,
  };
}

function readAffix(
  classes: Map<string, AffixClass>,
  fields: readonly string[],
  line: string,
  anchored: (pattern: string) => string,
): void {
  const [, flag = "", ...rest] = fields;
  const affixClass = classes.get(flag);
  if (!affixClass) {
    classes.set(flag, { crossProduct: rest[0] === "Y", rules: [] });
    return;
  }
  const [strip = "", add = "", pattern = ""] = rest;
  if (add.includes("/")) {
    throw new Error(`Tir's spell checker reads no affix that takes affixes: ${line}`);
  }
  affixClass.rules.push({
    strip: strip === "0" ? "" : strip,
    add: add === "0" ? "" : add,
    condition: pattern === "." || pattern === "" ? null : new RegExp(anchored(pattern), "u"),
  });
}

function affixed(root: string, flags: string, { prefixes, suffixes }: AffixFile): string[] {
  const words = [root];
  const crossing: string[] = [];
  for (const flag of flags) {
    const affixClass = suffixes.get(flag);
    for (const rule of affixClass?.rules ?? []) {
      const word = suffixed(root, rule);
      if (word === null) continue;
      words.push(word);
      if (affixClass?.crossProduct) crossing.push(word);
    }
  }
  for (const flag of flags) {
    const affixClass = prefixes.get(flag);
    for (const rule of affixClass?.rules ?? []) {
      const word = prefixed(root, rule);
      if (word === null) continue;
      words.push(word);
      if (!affixClass?.crossProduct) continue;
      for (const suffixedWord of crossing) {
        words.push(rule.add + suffixedWord.slice(rule.strip.length));
      }
    }
  }
  return words;
}

function suffixed(root: string, { strip, add, condition }: Affix): string | null {
  if (!root.endsWith(strip) || root.length <= strip.length) return null;
  if (condition && !condition.test(root)) return null;
  return root.slice(0, root.length - strip.length) + add;
}

function prefixed(root: string, { strip, add, condition }: Affix): string | null {
  if (!root.startsWith(strip) || root.length <= strip.length) return null;
  if (condition && !condition.test(root)) return null;
  return add + root.slice(strip.length);
}

class Offers {
  private readonly offered: Offer[] = [];
  private readonly seen = new Set<string>();
  private readonly lower: string;
  private readonly unquoted: string;

  constructor(lower: string) {
    this.lower = lower;
    this.unquoted = lower.replaceAll("'", "");
  }

  get count(): number {
    return this.offered.length;
  }

  addTypedWordAs(spellings: readonly string[]): void {
    const closeness = this.closenessOf(this.lower);
    for (const text of spellings) {
      this.offered.push({ text, edits: 0, kind: "sameWord", closeness });
    }
    this.seen.add(this.lower);
  }

  add(text: string, edits: number, kind: OfferKind): void {
    const key = text.toLowerCase();
    if (this.seen.has(key)) return;
    this.seen.add(key);
    this.offered.push({ text, edits, kind, closeness: this.closenessOf(key) });
  }

  private closenessOf(key: string): number {
    const sameStart = key[0] === this.lower[0] ? 1 : 0;
    return letterPairLikeness(this.unquoted, key.replaceAll("'", "")) + sameStart;
  }

  closestFirst(): Offer[] {
    return this.offered.sort(
      (a, b) =>
        a.edits - b.edits ||
        RANK_AMONG_EQUAL_EDITS[a.kind] - RANK_AMONG_EQUAL_EDITS[b.kind] ||
        b.closeness - a.closeness,
    );
  }
}

function swapsIn(lower: string): string[] {
  const swaps: string[] = [];
  for (let i = 0; i < lower.length - 1; i++) {
    swaps.push(lower.slice(0, i) + lower[i + 1] + lower[i] + lower.slice(i + 2));
  }
  return swaps;
}

function spacesIn(lower: string): string[] {
  const split: string[] = [];
  for (let at = SHORTEST_SPLIT_WORD; at <= lower.length - SHORTEST_SPLIT_WORD; at++) {
    split.push(`${lower.slice(0, at)} ${lower.slice(at)}`);
  }
  return split;
}

function presented(word: string, typed: string, offers: readonly Offer[]): string[] {
  const shape = caseOf(typed);
  const curly = word.includes("’");
  const shown: string[] = [];
  for (const { text } of offers) {
    const cased = inCase(text, shape);
    const spelling = curly ? cased.replaceAll("'", "’") : cased;
    if (spelling !== word && !shown.includes(spelling)) shown.push(spelling);
    if (shown.length === MOST_SUGGESTIONS) break;
  }
  return shown;
}

function caseOf(word: string): Case {
  const lower = word.toLowerCase();
  if (word === lower) return "lower";
  const upper = word.toUpperCase();
  if (word === upper) return [...word].length > 1 ? "upper" : "title";
  const first = String.fromCodePoint(word.codePointAt(0) as number);
  const rest = word.slice(first.length);
  return first !== first.toLowerCase() && rest === rest.toLowerCase() ? "title" : "mixed";
}

function inCase(text: string, shape: Case): string {
  if (shape === "upper") return text.toUpperCase();
  if (shape === "title" && text === text.toLowerCase()) {
    const first = String.fromCodePoint(text.codePointAt(0) as number);
    return first.toUpperCase() + text.slice(first.length);
  }
  return text;
}

function withCapitalsOf(typed: string, name: string): string {
  const shape = [...typed];
  return [...name]
    .map((char, i) => {
      const was = shape[i];
      return i === 0 || (was !== undefined && was !== was.toLowerCase())
        ? char.toUpperCase()
        : char;
    })
    .join("");
}

function editDistance(a: string, b: string, most: number): number {
  if (Math.abs(a.length - b.length) > most) return most + 1;
  let older: number[] = [];
  let previous = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let best = Math.min(
        (previous[j] as number) + 1,
        (row[j - 1] as number) + 1,
        (previous[j - 1] as number) + cost,
      );
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        best = Math.min(best, (older[j - 2] as number) + 1);
      }
      row.push(best);
    }
    older = previous;
    previous = row;
  }
  return previous[b.length] as number;
}

function withoutAccents(word: string): string {
  return word.normalize("NFD").replace(/\p{M}/gu, "");
}

function letterPairLikeness(a: string, b: string): number {
  const pairs = (word: string) => {
    const out = new Map<string, number>();
    for (let i = 0; i < word.length - 1; i++) {
      const pair = word.slice(i, i + 2);
      out.set(pair, (out.get(pair) ?? 0) + 1);
    }
    return out;
  };
  const left = pairs(a);
  let shared = 0;
  for (const [pair, count] of pairs(b)) shared += Math.min(count, left.get(pair) ?? 0);
  return (2 * shared) / Math.max(1, a.length + b.length - 2);
}

function withoutPossessive(word: string): string | null {
  return word.length > 2 && POSSESSIVE.test(word) ? word.slice(0, -2) : null;
}

export function misspelled(dictionary: Dictionary, type: ElementType, text: string): Word[] {
  return wordsOf(text).filter(
    (word) => !DIGIT.test(word.text) && !dictionary.has(displayedText(type, word.text)),
  );
}

export function wordKey(word: string): string {
  return straightApostrophes(word).toLowerCase();
}

export function wordSet(texts: Iterable<string>): Set<string> {
  const words = new Set<string>();
  for (const text of texts) {
    for (const word of wordsOf(text)) {
      const key = wordKey(word.text);
      words.add(key);
      const owner = withoutPossessive(key);
      if (owner !== null) words.add(owner);
    }
  }
  return words;
}

export function accepts(known: ReadonlySet<string>, word: string): boolean {
  const key = wordKey(word);
  const owner = withoutPossessive(key);
  return known.has(key) || (owner !== null && known.has(owner));
}

export function wordToAdd(word: string): string {
  return withoutPossessive(word) ?? word;
}
