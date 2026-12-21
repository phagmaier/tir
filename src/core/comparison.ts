import { displayedText } from "./format.ts";
import type { Element, ElementType, Span } from "./model.ts";
import { paginate } from "./paginate.ts";
import { matchScenes, type SceneText } from "./scene-matches.ts";
import { ScriptMap } from "./script-map.ts";

export interface ComparedLine {
  readonly type: ElementType;
  readonly text: string;
  readonly marked: readonly Span[];
}

export interface ComparedPassage {
  readonly start: number | null;
  readonly lines: readonly ComparedLine[];
  readonly scene: number;
  readonly heading: string;
  readonly page: number;
}

export type Change =
  | {
      readonly kind: "added" | "removed" | "changed" | "moved" | "movedAndChanged";
      readonly from: ComparedPassage;
      readonly to: ComparedPassage;
    }
  | {
      readonly kind: "ambiguous";
      readonly from: readonly ComparedPassage[];
      readonly to: readonly ComparedPassage[];
    };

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
  const { originals, revisions, matches, anchors } = matchScenes(before, after);
  const changes: Change[] = [];
  let fromAt = originals[0]?.start ?? from.length;
  let toAt = revisions[0]?.start ?? to.length;
  compareLines(
    changes,
    before,
    after,
    0,
    0,
    before.keys.slice(0, fromAt),
    after.keys.slice(0, toAt),
  );
  let old = 0;
  let next = 0;
  for (const { original, scene } of anchors) {
    gap(original.index, scene.index);
    compareLines(changes, before, after, original.start, scene.start, original.keys, scene.keys);
    old++;
    next++;
    fromAt = original.end;
    toAt = scene.end;
  }
  gap(originals.length, revisions.length);
  return changes;

  function gap(fromEnd: number, toEnd: number) {
    while (old < fromEnd) {
      const scene = originals[old++] as SceneText;
      if (matches.has(scene)) continue;
      changes.push(
        changeOf(
          { fromStart: scene.start, fromEnd: scene.end, toStart: toAt, toEnd: toAt },
          before,
          after,
        ),
      );
      fromAt = scene.end;
    }
    while (next < toEnd) {
      const scene = revisions[next++] as SceneText;
      const group = matches.get(scene);
      if (!group) {
        changes.push(
          changeOf(
            { fromStart: fromAt, fromEnd: fromAt, toStart: scene.start, toEnd: scene.end },
            before,
            after,
          ),
        );
      } else if (group.from.length === 1 && group.to.length === 1) {
        const original = group.from[0] as SceneText;
        changes.push(moveOf(before, after, original, scene));
      } else if (group.to[0] === scene) {
        changes.push({
          kind: "ambiguous",
          from: group.from.map(({ start, end }) => passageOf(before, start, end)),
          to: group.to.map(({ start, end }) => passageOf(after, start, end)),
        });
      }
    }
  }
}

function compareLines(
  changes: Change[],
  before: Compared,
  after: Compared,
  fromStart: number,
  toStart: number,
  from: readonly number[],
  to: readonly number[],
): void {
  for (const edit of stretchesBetween(from, to)) {
    changes.push(
      changeOf(
        {
          fromStart: fromStart + edit.fromStart,
          fromEnd: fromStart + edit.fromEnd,
          toStart: toStart + edit.toStart,
          toEnd: toStart + edit.toEnd,
        },
        before,
        after,
      ),
    );
  }
}

function moveOf(before: Compared, after: Compared, from: SceneText, to: SceneText): Change {
  const was = linesOf(before, from.start, from.end);
  const now = linesOf(after, to.start, to.end);
  const edits = stretchesBetween(from.keys, to.keys);
  for (const edit of edits) {
    markChanges(was.slice(edit.fromStart, edit.fromEnd), now.slice(edit.toStart, edit.toEnd));
  }
  return {
    kind: edits.length ? "movedAndChanged" : "moved",
    from: passageOf(before, from.start, from.end, was),
    to: passageOf(after, to.start, to.end, now),
  };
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
  const kind = fromStart === fromEnd ? "added" : toStart === toEnd ? "removed" : "changed";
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
  draft: Compared,
  start: number,
  end: number,
  lines: readonly ComparedLine[] = linesOf(draft, start, end),
): ComparedPassage {
  const { elements, map } = draft;
  const holder = end > start ? start : start - 1;
  const sceneIndex = holder >= 0 ? map.sceneAt(holder) : -1;
  const page =
    end > start
      ? map.pageAt(start, 0)
      : start > 0
        ? map.pageAt(start - 1, (elements[start - 1] as Element).text.length)
        : 1;
  return {
    start: end > start ? start : null,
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
