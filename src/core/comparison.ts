import { displayedText } from "./format.ts";
import type { Element, ElementType, Span } from "./model.ts";
import { paginate } from "./paginate.ts";
import { ScriptMap } from "./script-map.ts";

export interface ComparedLine {
  readonly type: ElementType;
  readonly text: string;
  readonly marked: readonly Span[];
}

export interface ComparedPassage {
  readonly lines: readonly ComparedLine[];
  readonly scene: number;
  readonly heading: string;
  readonly page: number;
}

export type ChangeKind = "added" | "removed" | "changed";

export interface Change {
  readonly kind: ChangeKind;
  readonly from: ComparedPassage;
  readonly to: ComparedPassage;
}

interface Stretch {
  readonly fromStart: number;
  readonly fromEnd: number;
  readonly toStart: number;
  readonly toEnd: number;
}

interface Compared {
  readonly elements: readonly Element[];
  readonly shown: readonly string[];
  readonly keys: readonly number[];
  readonly map: ScriptMap;
}

export function compareScripts(from: readonly Element[], to: readonly Element[]): Change[] {
  const ids = new Map<string, number>();
  const before = compared(from, ids);
  const after = compared(to, ids);
  const stretches = slidToScenes(stretchesBetween(before.keys, after.keys), before, after);
  return stretches
    .flatMap((stretch) => sceneBySceneOf(stretch, before, after))
    .map((stretch) => changeOf(stretch, before, after));
}

type Part = readonly [start: number, end: number];

function sceneBySceneOf(stretch: Stretch, from: Compared, to: Compared): Stretch[] {
  const fromParts = partsByScene(from.elements, stretch.fromStart, stretch.fromEnd);
  const toParts = partsByScene(to.elements, stretch.toStart, stretch.toEnd);
  let fromAt = stretch.fromStart;
  let toAt = stretch.toStart;
  const pieces: Stretch[] = [];
  const take = (fromPart: Part | undefined, toPart: Part | undefined) => {
    const [fromStart, fromEnd] = fromPart ?? [fromAt, fromAt];
    const [toStart, toEnd] = toPart ?? [toAt, toAt];
    pieces.push({ fromStart, fromEnd, toStart, toEnd });
    fromAt = fromEnd;
    toAt = toEnd;
  };
  const fromLead = continuesAScene(from.elements, fromParts[0]) ? fromParts.shift() : undefined;
  const toLead = continuesAScene(to.elements, toParts[0]) ? toParts.shift() : undefined;
  if (fromLead || toLead) take(fromLead, toLead);
  if (fromParts.length === toParts.length) {
    for (const [at, fromPart] of fromParts.entries()) take(fromPart, toParts[at]);
  } else {
    for (const fromPart of fromParts) take(fromPart, undefined);
    for (const toPart of toParts) take(undefined, toPart);
  }
  return pieces;
}

function partsByScene(elements: readonly Element[], start: number, end: number): Part[] {
  const parts: Part[] = [];
  let partStart = start;
  for (let at = start + 1; at <= end; at++) {
    if (at < end && elements[at]?.type !== "sceneHeading") continue;
    parts.push([partStart, at]);
    partStart = at;
  }
  return parts;
}

function continuesAScene(elements: readonly Element[], part: Part | undefined): boolean {
  return !!part && elements[part[0]]?.type !== "sceneHeading";
}

const SPACING = /\s+/gu;

function compared(elements: readonly Element[], ids: Map<string, number>): Compared {
  const shown = elements.map(({ type, text }) => displayedText(type, text).normalize("NFC"));
  return {
    elements,
    shown,
    keys: elements.map(({ type }, at) =>
      idOf(ids, `${type}\n${shown[at]?.replace(SPACING, " ").trim()}`),
    ),
    map: new ScriptMap(elements, paginate(elements)),
  };
}

function idOf(ids: Map<string, number>, key: string): number {
  let id = ids.get(key);
  if (id === undefined) {
    id = ids.size;
    ids.set(key, id);
  }
  return id;
}

function changeOf(stretch: Stretch, before: Compared, after: Compared): Change {
  const { fromStart, fromEnd, toStart, toEnd } = stretch;
  const fromLines = linesOf(before, fromStart, fromEnd);
  const toLines = linesOf(after, toStart, toEnd);
  const kind: ChangeKind =
    fromStart === fromEnd ? "added" : toStart === toEnd ? "removed" : "changed";
  if (kind === "changed") markChanges(fromLines, toLines);
  return {
    kind,
    from: passageOf(before, fromStart, fromEnd, fromLines),
    to: passageOf(after, toStart, toEnd, toLines),
  };
}

interface Line {
  type: ElementType;
  text: string;
  marked: Span[];
}

function linesOf({ elements, shown }: Compared, start: number, end: number): Line[] {
  return elements
    .slice(start, end)
    .map(({ type }, at) => ({ type, text: shown[start + at] as string, marked: [] }));
}

function passageOf(
  { elements, map }: Compared,
  start: number,
  end: number,
  lines: readonly ComparedLine[],
): ComparedPassage {
  const holder = end > start ? start : start - 1;
  const sceneIndex = holder >= 0 ? map.sceneAt(holder) : -1;
  const page =
    end > start
      ? map.pageAt(start, 0)
      : start > 0
        ? map.pageAt(start - 1, (elements[start - 1] as Element).text.length)
        : 1;
  return {
    lines,
    scene: sceneIndex + 1,
    heading: map.scenes[sceneIndex]?.heading ?? "",
    page: Math.max(page, 1),
  };
}

function markChanges(from: Line[], to: Line[]): void {
  const typeIds = new Map<string, number>();
  const fromTypes = from.map(({ type }) => idOf(typeIds, type));
  const toTypes = to.map(({ type }) => idOf(typeIds, type));
  const paired = new Set<Line>();
  const { fromMatch } = matchesBetween(fromTypes, toTypes);
  for (const [at, other] of fromMatch.entries()) {
    if (other < 0) continue;
    const was = from[at] as Line;
    const now = to[other] as Line;
    const words = wordChanges(was.text, now.text);
    was.marked = words.from;
    now.marked = words.to;
    paired.add(was).add(now);
  }
  for (const line of [...from, ...to]) {
    if (!paired.has(line) && line.text.length > 0) line.marked = [[0, line.text.length]];
  }
}

const TOKENS = /[\p{L}\p{M}\p{N}'’]+|\s+|[^\s\p{L}\p{M}\p{N}'’]/gu;
const BLANK = /^\s+$/u;

export function wordChanges(from: string, to: string): { from: Span[]; to: Span[] } {
  const ids = new Map<string, number>();
  const fromTokens = from.match(TOKENS) ?? [];
  const toTokens = to.match(TOKENS) ?? [];
  const { fromMatch, toMatch } = matchesBetween(
    fromTokens.map((token) => idOf(ids, token)),
    toTokens.map((token) => idOf(ids, token)),
  );
  return {
    from: spansOfUnmatched(fromTokens, fromMatch),
    to: spansOfUnmatched(toTokens, toMatch),
  };
}

function spansOfUnmatched(tokens: readonly string[], match: Int32Array): Span[] {
  const spans: Span[] = [];
  let open: [number, number] | null = null;
  let offset = 0;
  for (const [at, token] of tokens.entries()) {
    const start = offset;
    offset += token.length;
    if (BLANK.test(token)) continue;
    if ((match[at] as number) >= 0) {
      open = null;
    } else if (open) {
      open[1] = offset;
    } else {
      open = [start, offset];
      spans.push(open);
    }
  }
  return spans;
}

function stretchesBetween(from: readonly number[], to: readonly number[]): Stretch[] {
  const { fromMatch } = matchesBetween(from, to);
  const stretches: Stretch[] = [];
  let i = 0;
  let j = 0;
  while (i < from.length || j < to.length) {
    if (i < from.length && fromMatch[i] === j) {
      i++;
      j++;
      continue;
    }
    const fromStart = i;
    while (i < from.length && (fromMatch[i] as number) < 0) i++;
    const toStart = j;
    j = i < from.length ? (fromMatch[i] as number) : to.length;
    stretches.push({ fromStart, fromEnd: i, toStart, toEnd: j });
  }
  return stretches;
}

function slidToScenes(stretches: readonly Stretch[], from: Compared, to: Compared): Stretch[] {
  const slid: Stretch[] = [];
  for (const [at, stretch] of stretches.entries()) {
    const previous = slid.at(-1);
    const moved = slidToAScene(stretch, previous, stretches[at + 1], from, to);
    if (previous?.fromEnd === moved.fromStart && previous.toEnd === moved.toStart) {
      slid[slid.length - 1] = { ...previous, fromEnd: moved.fromEnd, toEnd: moved.toEnd };
    } else {
      slid.push(moved);
    }
  }
  return slid;
}

function slidToAScene(
  stretch: Stretch,
  previous: Stretch | undefined,
  next: Stretch | undefined,
  from: Compared,
  to: Compared,
): Stretch {
  const removed = stretch.toStart === stretch.toEnd;
  if (removed === (stretch.fromStart === stretch.fromEnd)) return stretch;
  const { keys, elements } = removed ? from : to;
  const start = removed ? stretch.fromStart : stretch.toStart;
  const length = (removed ? stretch.fromEnd : stretch.toEnd) - start;
  const floor = previous ? (removed ? previous.fromEnd : previous.toEnd) : 0;
  const ceiling = next ? (removed ? next.fromStart : next.toStart) : keys.length;
  const slides = (at: number) => keys[at] === keys[at + length];
  let top = start;
  while (top > floor && slides(top - 1)) top--;
  let chosen = top;
  let startsAScene = elements[top]?.type === "sceneHeading";
  for (let at = top + 1; at + length <= ceiling && slides(at - 1); at++) {
    const heading = elements[at]?.type === "sceneHeading";
    if (heading || !startsAScene) {
      chosen = at;
      startsAScene = heading;
    }
  }
  const by = chosen - start;
  return {
    fromStart: stretch.fromStart + by,
    fromEnd: stretch.fromEnd + by,
    toStart: stretch.toStart + by,
    toEnd: stretch.toEnd + by,
  };
}

interface Matches {
  readonly fromMatch: Int32Array;
  readonly toMatch: Int32Array;
}

function matchesBetween(from: readonly number[], to: readonly number[]): Matches {
  const fromMatch = new Int32Array(from.length).fill(-1);
  const toMatch = new Int32Array(to.length).fill(-1);
  const match = (i: number, j: number) => {
    fromMatch[i] = j;
    toMatch[j] = i;
  };
  const ranges: [number, number, number, number][] = [[0, from.length, 0, to.length]];
  for (let range = ranges.pop(); range; range = ranges.pop()) {
    let [fromStart, fromEnd, toStart, toEnd] = range;
    while (fromStart < fromEnd && toStart < toEnd && from[fromStart] === to[toStart]) {
      match(fromStart++, toStart++);
    }
    while (fromStart < fromEnd && toStart < toEnd && from[fromEnd - 1] === to[toEnd - 1]) {
      match(--fromEnd, --toEnd);
    }
    if (fromStart === fromEnd || toStart === toEnd) continue;
    const split = middleOfShortestEdit(from, fromStart, fromEnd, to, toStart, toEnd);
    if (!split) continue;
    const [x, y] = split;
    ranges.push([x, fromEnd, y, toEnd], [fromStart, x, toStart, y]);
  }
  return { fromMatch, toMatch };
}

function middleOfShortestEdit(
  a: readonly number[],
  aStart: number,
  aEnd: number,
  b: readonly number[],
  bStart: number,
  bEnd: number,
): readonly [number, number] | null {
  const n = aEnd - aStart;
  const m = bEnd - bStart;
  const most = Math.ceil((n + m) / 2);
  const offset = most;
  const size = 2 * most;
  const forward = new Int32Array(size).fill(-1);
  const backward = new Int32Array(size).fill(-1);
  forward[offset + 1] = 0;
  backward[offset + 1] = 0;
  const delta = n - m;
  const frontMeets = delta % 2 !== 0;
  let forwardLow = 0;
  let forwardHigh = 0;
  let backwardLow = 0;
  let backwardHigh = 0;
  for (let d = 0; d < most; d++) {
    for (let k = -d + forwardLow; k <= d - forwardHigh; k += 2) {
      const at = offset + k;
      let x =
        k === -d || (k !== d && (forward[at - 1] as number) < (forward[at + 1] as number))
          ? (forward[at + 1] as number)
          : (forward[at - 1] as number) + 1;
      let y = x - k;
      while (x < n && y < m && a[aStart + x] === b[bStart + y]) {
        x++;
        y++;
      }
      forward[at] = x;
      if (x > n) forwardHigh += 2;
      else if (y > m) forwardLow += 2;
      else if (frontMeets) {
        const other = offset + delta - k;
        if (other >= 0 && other < size && backward[other] !== -1) {
          if (x >= n - (backward[other] as number)) return [aStart + x, bStart + y];
        }
      }
    }
    for (let k = -d + backwardLow; k <= d - backwardHigh; k += 2) {
      const at = offset + k;
      let x =
        k === -d || (k !== d && (backward[at - 1] as number) < (backward[at + 1] as number))
          ? (backward[at + 1] as number)
          : (backward[at - 1] as number) + 1;
      let y = x - k;
      while (x < n && y < m && a[aEnd - x - 1] === b[bEnd - y - 1]) {
        x++;
        y++;
      }
      backward[at] = x;
      if (x > n) backwardHigh += 2;
      else if (y > m) backwardLow += 2;
      else if (!frontMeets) {
        const other = offset + delta - k;
        if (other >= 0 && other < size && forward[other] !== -1) {
          const forwardX = forward[other] as number;
          const forwardY = offset + forwardX - other;
          if (forwardX >= n - x) return [aStart + forwardX, bStart + forwardY];
        }
      }
    }
  }
  return null;
}
