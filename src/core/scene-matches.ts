import type { ScriptMap } from "./script-map.ts";

export interface SceneText {
  readonly index: number;
  readonly start: number;
  readonly end: number;
  readonly keys: readonly number[];
}

interface Draft {
  readonly map: ScriptMap;
  readonly shown: readonly string[];
  readonly keys: readonly number[];
}

interface Group {
  readonly from: readonly SceneText[];
  readonly to: readonly SceneText[];
}

interface Pair {
  readonly original: SceneText;
  readonly scene: SceneText;
}

export type SceneMatch<Scene> =
  | { readonly kind: "kept" | "moved"; readonly from: Scene; readonly to: Scene }
  | { readonly kind: "removed"; readonly from: Scene }
  | { readonly kind: "added"; readonly to: Scene }
  | { readonly kind: "ambiguous"; readonly from: readonly Scene[]; readonly to: readonly Scene[] };

interface Copies {
  readonly scene: SceneText;
  readonly from: readonly SceneText[];
  readonly to: readonly SceneText[];
  readonly linked: Map<Copies, Rewrite>;
  spare: number;
  kin: Copies | undefined;
  open: boolean;
}

interface Rewrite {
  readonly count: number;
}

type Words = (copies: Copies) => Set<string>;

function scenesOf({ map, keys }: Draft): SceneText[] {
  return map.scenes.map(({ element: start }, at) => {
    const end = map.scenes[at + 1]?.element ?? keys.length;
    return { index: at, start, end, keys: keys.slice(start, end) };
  });
}

function copiesOf(originals: readonly SceneText[], revisions: readonly SceneText[]): Copies[] {
  const text = (scene: SceneText) => scene.keys.join(",");
  const targets = Map.groupBy(revisions, text);
  const copies = (from: readonly SceneText[], to: readonly SceneText[]): Copies => ({
    scene: (from[0] ?? to[0]) as SceneText,
    from,
    to,
    linked: new Map(),
    spare: Math.abs(from.length - to.length),
    kin: undefined,
    open: false,
  });
  const all = [...Map.groupBy(originals, text)].map(([key, from]) => {
    const to = targets.get(key) ?? [];
    targets.delete(key);
    return copies(from, to);
  });
  for (const to of targets.values()) all.push(copies([], to));
  return all;
}

function kinOf(copies: Copies): Copies {
  if (!copies.kin) return copies;
  copies.kin = kinOf(copies.kin);
  return copies.kin;
}

function join(a: Copies, b: Copies, open: boolean): void {
  const kin = kinOf(a);
  const other = kinOf(b);
  if (other !== kin) other.kin = kin;
  kin.open ||= open || other.open;
}

function pairable(a: Copies, b: Copies): boolean {
  return a === b || a.linked.has(b);
}

function wordsOf(scene: SceneText, { map, shown }: Draft): Set<string> {
  const words = new Set<string>();
  for (let at = scene.start + 1; at < scene.end; at++) {
    const type = map.elements[at]?.type;
    if (type === "character" || type === "transition" || type === "parenthetical") continue;
    for (const word of (shown[at] as string).match(/[\p{L}\p{M}\p{N}'’]+/gu) ?? []) words.add(word);
  }
  return words;
}

function overlap(a: Set<string>, b: Set<string>): number {
  if (a.size > b.size) return overlap(b, a);
  let shared = 0;
  for (const word of a) if (b.has(word)) shared++;
  return shared;
}

function likeness(a: Copies, b: Copies, words: Words): number {
  const old = words(a);
  const now = words(b);
  const shared = overlap(old, now);
  if (shared === 0 || shared * 2 < Math.min(old.size, now.size)) return 0;
  if (shared === 1 && a.scene.keys[0] !== b.scene.keys[0] && old.size + now.size > 2) return 0;
  return (2 * shared) / (old.size + now.size);
}

interface Candidate {
  readonly from: Copies;
  readonly to: Copies;
  readonly score: number;
}

function rewrites(copies: readonly Copies[], words: Words): Candidate[] {
  const originals = copies.filter(({ from, to }) => from.length > to.length);
  const targets = copies.filter(({ from, to }) => to.length > from.length);
  const candidates: Candidate[] = [];
  for (const from of originals) {
    for (const to of targets) {
      const score = likeness(from, to, words);
      if (score) candidates.push({ from, to, score });
    }
  }
  return candidates.sort((a, b) => b.score - a.score);
}

function linkRewrites(candidates: readonly Candidate[]): void {
  let at = 0;
  while (at < candidates.length) {
    const { score } = candidates[at] as Candidate;
    const level: Candidate[] = [];
    for (; candidates[at]?.score === score; at++) {
      const { from, to } = candidates[at] as Candidate;
      if (from.spare && to.spare && !kinOf(from).open && !kinOf(to).open) {
        level.push(candidates[at] as Candidate);
      }
    }
    for (const tie of tiesOf(level)) settle(tie);
  }
}

function tiesOf(level: readonly Candidate[]): Set<Candidate[]> {
  const tieOf = new Map<Copies, Candidate[]>();
  const ties = new Set<Candidate[]>();
  for (const candidate of level) {
    const a = tieOf.get(candidate.from);
    const b = tieOf.get(candidate.to);
    const tie = a ?? b ?? [];
    const merged = a && b && a !== b ? b : [];
    tie.push(candidate, ...merged);
    ties.delete(merged);
    ties.add(tie);
    for (const { from, to } of [candidate, ...merged]) {
      tieOf.set(from, tie);
      tieOf.set(to, tie);
    }
  }
  return ties;
}

function settle(tie: readonly Candidate[]): void {
  const { from, to } = tie[0] as Candidate;
  const hub =
    tie.length === 1
      ? from.spare >= to.spare
        ? from
        : to
      : [from, to].find((end) => tie.every((edge) => edge.from === end || edge.to === end));
  const spokes = tie.map((edge) => (edge.from === hub ? edge.to : edge.from));
  if (hub && spokes.reduce((sum, { spare }) => sum + spare, 0) <= hub.spare) {
    for (const [at, { from, to }] of tie.entries()) {
      const count = (spokes[at] as Copies).spare;
      from.spare -= count;
      to.spare -= count;
      from.linked.set(to, { count });
      join(from, to, false);
    }
    return;
  }
  for (const edge of tie) join(edge.from, edge.to, true);
}

function offerCopies(copies: readonly Copies[], words: Words): [Copies, Copies][] {
  const offers: [Copies, Copies][] = [];
  const balanced = copies.filter(({ from, to }) => from.length === to.length && from.length > 1);
  for (const spare of balanced.length ? copies : []) {
    if (!spare.spare || kinOf(spare).open) continue;
    let best = 0;
    let likest: Copies[] = [];
    for (const each of balanced) {
      const score = likeness(spare, each, words);
      if (score > best) {
        best = score;
        likest = [each];
      } else if (score && score === best) {
        likest.push(each);
      }
    }
    const [partner, ...tied] = likest;
    if (!partner || tied.length) continue;
    const [from, to] = spare.from.length > spare.to.length ? [spare, partner] : [partner, spare];
    from.linked.set(to, { count: spare.spare });
    offers.push([from, to]);
  }
  return offers;
}

function keepUsed(
  offers: readonly [Copies, Copies][],
  was: readonly Copies[],
  now: readonly Copies[],
): void {
  if (!offers.length) return;
  const { optimal } = bestPairs(was, now, (i, j) => pairable(was[i] as Copies, now[j] as Copies));
  const used = new Set<Rewrite>();
  for (const [i, j] of optimal) {
    const rewrite = was[i]?.linked.get(now[j] as Copies);
    if (rewrite) used.add(rewrite);
  }
  for (const [from, to] of offers) {
    if (used.has(from.linked.get(to) as Rewrite)) {
      from.spare = 0;
      to.spare = 0;
      join(from, to, false);
    } else {
      from.linked.delete(to);
    }
  }
}

function joinHeadings(copies: readonly Copies[]): void {
  const spare = copies.filter((each) => each.spare && !kinOf(each).open);
  for (const same of Map.groupBy(spare, ({ scene }) => scene.keys[0]).values()) {
    let removed = 0;
    let added = 0;
    for (const { from, to, spare } of same) {
      if (from.length > to.length) removed += spare;
      else added += spare;
    }
    if (!removed || !added || (removed === 1 && added === 1)) continue;
    for (const each of same) join(same[0] as Copies, each, true);
  }
}

export function matchScenes(before: Draft, after: Draft): SceneMatch<SceneText>[] {
  const originals = scenesOf(before);
  const revisions = scenesOf(after);
  const copies = copiesOf(originals, revisions);
  const known = new Map<Copies, Set<string>>();
  const words = (each: Copies) => {
    const found = known.get(each) ?? wordsOf(each.scene, each.from.length ? before : after);
    known.set(each, found);
    return found;
  };
  linkRewrites(rewrites(copies, words));
  const copiesOfScene = new Map<SceneText, Copies>();
  for (const each of copies) {
    for (const scene of [...each.from, ...each.to]) copiesOfScene.set(scene, each);
  }
  const was = originals.map((scene) => copiesOfScene.get(scene) as Copies);
  const now = revisions.map((scene) => copiesOfScene.get(scene) as Copies);
  keepUsed(offerCopies(copies, words), was, now);
  joinHeadings(copies);
  const { matches, anchors } = pairScenes(originals, revisions, was, now, copies);
  return inRevisedOrder(originals, revisions, matches, anchors);
}

function inRevisedOrder(
  originals: readonly SceneText[],
  revisions: readonly SceneText[],
  matches: ReadonlyMap<SceneText, Group>,
  anchors: readonly Pair[],
): SceneMatch<SceneText>[] {
  const ordered: SceneMatch<SceneText>[] = [];
  let old = 0;
  let next = 0;
  for (const { original, scene } of anchors) {
    gap(original.index, scene.index);
    ordered.push({ kind: "kept", from: original, to: scene });
    old++;
    next++;
  }
  gap(originals.length, revisions.length);
  return ordered;

  function gap(fromEnd: number, toEnd: number) {
    for (const from of originals.slice(old, fromEnd)) {
      if (!matches.has(from)) ordered.push({ kind: "removed", from });
    }
    for (const to of revisions.slice(next, toEnd)) {
      const group = matches.get(to);
      const [from, ...others] = group?.from ?? [];
      if (!group || !from) ordered.push({ kind: "added", to });
      else if (!others.length && group.to.length === 1) ordered.push({ kind: "moved", from, to });
      else if (group.to[0] === to) ordered.push({ kind: "ambiguous", ...group });
    }
    old = fromEnd;
    next = toEnd;
  }
}

interface Kin {
  readonly from: SceneText[];
  readonly to: SceneText[];
  readonly copies: Copies[];
  open: boolean;
  state: "free" | "deciding" | "open" | "definite";
}

function pairScenes(
  originals: readonly SceneText[],
  revisions: readonly SceneText[],
  was: readonly Copies[],
  now: readonly Copies[],
  copies: readonly Copies[],
): { matches: Map<SceneText, Group>; anchors: Pair[] } {
  const kinOfCopies = new Map<Copies, Kin>();
  for (const each of copies) {
    const root = kinOf(each);
    const kin: Kin = kinOfCopies.get(root) ?? {
      from: [],
      to: [],
      copies: [],
      open: root.open,
      state: "free",
    };
    kinOfCopies.set(root, kin);
    kinOfCopies.set(each, kin);
    kin.copies.push(each);
  }
  const kinAt = (i: number) => kinOfCopies.get(was[i] as Copies) as Kin;
  for (const [i, scene] of originals.entries()) kinAt(i).from.push(scene);
  for (const [j, scene] of revisions.entries()) {
    (kinOfCopies.get(now[j] as Copies) as Kin).to.push(scene);
  }
  const kins = new Set(kinOfCopies.values());
  for (const kin of kins) {
    const originals = kin.copies.filter(({ from }) => from.length);
    const targets = kin.copies.filter(({ to }) => to.length);
    kin.open ||= !originals.every((a) => targets.every((b) => pairable(a, b)));
    if (!kin.from.length || !kin.to.length) kin.state = kin.open ? "open" : "definite";
    else if (
      kin.open ||
      kin.from.length !== kin.to.length ||
      originals.length + targets.length > 2
    ) {
      kin.state = "deciding";
    }
  }

  const n = originals.length;
  const m = revisions.length;
  const pairs = (i: number, j: number) => pairable(was[i] as Copies, now[j] as Copies);
  const partnerOf = new Int32Array(n).fill(-1);
  const takenBy = new Int32Array(m).fill(-1);
  const fix = (i: number, j: number) => {
    partnerOf[i] = j;
    takenBy[j] = i;
  };
  const allowed = (i: number, j: number) => {
    const partner = partnerOf[i] as number;
    if (partner >= 0 || (takenBy[j] as number) >= 0) return partner === j;
    const { state } = kinAt(i);
    return (state === "free" || state === "deciding") && pairs(i, j);
  };

  const most = Math.min(n, m) + 1;
  let forced: [number, number][] = [];
  let unsettled = [...kins].some(({ state }) => state === "deciding");
  while (unsettled) {
    unsettled = false;
    ({ forced } = bestPairs(was, now, allowed));
    const kept = new Set(forced.map(([i, j]) => i * m + j));
    for (const [i, j] of partnerOf.entries()) {
      if (j < 0 || kept.has(i * m + j)) continue;
      partnerOf[i] = -1;
      takenBy[j] = -1;
      unsettled = true;
    }
    for (const kin of kins) {
      if (kin.state !== "deciding") continue;
      const own = forced.filter(([i]) => kinAt(i) === kin);
      if (!kin.open && own.length === Math.min(kin.from.length, kin.to.length)) continue;
      kin.state = "open";
      for (const [i, j] of own) fix(i, j);
      unsettled = true;
    }
  }
  for (const [i, j] of forced) {
    if (kinAt(i).state === "deciding") fix(i, j);
  }
  const open: Group[] = [];
  for (const kin of kins) {
    if (kin.state === "deciding") kin.state = "definite";
    if (kin.state !== "open") continue;
    const from = kin.from.filter(({ index }) => (partnerOf[index] as number) < 0);
    const to = kin.to.filter(({ index }) => (takenBy[index] as number) < 0);
    if (!from.length || !to.length) continue;
    const used = new Map<Rewrite, number>();
    for (const { index } of kin.from) {
      const j = partnerOf[index] as number;
      if (j < 0) continue;
      const rewrite = was[index]?.linked.get(now[j] as Copies);
      if (rewrite) used.set(rewrite, (used.get(rewrite) ?? 0) + 1);
    }
    const sources = Map.groupBy(from, ({ index }) => was[index] as Copies);
    const targets = Map.groupBy(to, ({ index }) => now[index] as Copies);
    const onlyTarget = new Map<Copies, Copies | null>();
    const onlySource = new Map<Copies, Copies | null>();
    for (const a of sources.keys()) {
      for (const b of targets.keys()) {
        const rewrite = a.linked.get(b);
        if (a !== b && (!rewrite || used.get(rewrite) === rewrite.count)) continue;
        onlyTarget.set(a, onlyTarget.has(a) ? null : b);
        onlySource.set(b, onlySource.has(b) ? null : a);
      }
    }
    for (const [a, originals] of sources) {
      const b = onlyTarget.get(a);
      if (!b || onlySource.get(b) !== a) continue;
      const revisions = targets.get(b) as SceneText[];
      if (originals.length !== revisions.length) continue;
      const rewrite = a.linked.get(b);
      if (rewrite && originals.length > rewrite.count - (used.get(rewrite) ?? 0)) continue;
      for (const [at, original] of originals.entries()) {
        fix(original.index, (revisions[at] as SceneText).index);
      }
    }
    const left = from.filter(({ index }) => (partnerOf[index] as number) < 0);
    const right = to.filter(({ index }) => (takenBy[index] as number) < 0);
    if (left.length && right.length && (left.length > 1 || right.length > 1)) {
      open.push({ from: left, to: right });
    }
  }

  const step = n * m + 1;
  const whole = most * step;
  const { last } = chainsOf(n, m, (i, j) =>
    allowed(i, j) ? whole - (was[i] === now[j] ? 0 : step) - Math.abs(i - j) : 0,
  );
  const anchors: Pair[] = [];
  for (let at = last[n * (m + 1) + m] as number; at >= 0; ) {
    const i = at % n;
    const j = (at - i) / n;
    anchors.push({ original: originals[i] as SceneText, scene: revisions[j] as SceneText });
    at = last[i * (m + 1) + j] as number;
  }
  anchors.reverse();

  const matches = new Map<SceneText, Group>();
  const pair = (original: SceneText, scene: SceneText) => {
    const group = { from: [original], to: [scene] };
    matches.set(original, group);
    matches.set(scene, group);
  };
  for (const { original, scene } of anchors) pair(original, scene);
  for (const [i, j] of partnerOf.entries()) {
    const original = originals[i] as SceneText;
    if (j >= 0 && !matches.has(original)) pair(original, revisions[j] as SceneText);
  }
  for (const [j, scene] of revisions.entries()) {
    if (matches.has(scene) || kinOfCopies.get(now[j] as Copies)?.state !== "free") continue;
    const i = originals.findIndex((original, i) => !matches.has(original) && pairs(i, j));
    if (i >= 0) pair(originals[i] as SceneText, scene);
  }
  for (const group of open) {
    for (const scene of [...group.from, ...group.to]) matches.set(scene, group);
  }
  return { matches, anchors };
}

interface Chains {
  readonly value: Float64Array;
  readonly last: Int32Array;
}

function chainsOf(n: number, m: number, weight: (i: number, j: number) => number): Chains {
  const width = m + 1;
  const value = new Float64Array((n + 1) * width);
  const last = new Int32Array((n + 1) * width).fill(-1);
  const better = (a: number, b: number) =>
    (value[a] as number) > (value[b] as number) ||
    (value[a] === value[b] && (last[a] as number) < (last[b] as number));
  for (let i = 1; i <= n; i++) {
    for (let j = 1; j <= m; j++) {
      const here = i * width + j;
      const best = better(here - 1, here - width) ? here - 1 : here - width;
      let total = value[best] as number;
      let at = last[best] as number;
      const gain = weight(i - 1, j - 1);
      if (gain > 0) {
        const through = (value[here - width - 1] as number) + gain;
        const pair = (j - 1) * n + i - 1;
        if (through > total || (through === total && pair < at)) {
          total = through;
          at = pair;
        }
      }
      value[here] = total;
      last[here] = at;
    }
  }
  return { value, last };
}

function bestPairs(
  was: readonly Copies[],
  now: readonly Copies[],
  allowed: (i: number, j: number) => boolean,
): { optimal: [number, number][]; forced: [number, number][] } {
  const n = was.length;
  const m = now.length;
  const width = m + 1;
  const most = Math.min(n, m) + 1;
  const limits = new Map<Rewrite, number>();
  const firstRow: number[] = [];
  const weights = new Float64Array(n * m);
  const upper = chainsOf(n, m, (i, j) => {
    if (!allowed(i, j)) return 0;
    const a = was[i] as Copies;
    const b = now[j] as Copies;
    const rewrite = a.linked.get(b);
    if (rewrite && rewrite.count < Math.min(a.from.length, b.to.length) && !limits.has(rewrite)) {
      limits.set(rewrite, limits.size);
      firstRow.push(i);
    }
    const weight = most - Number(a !== b);
    weights[i * m + j] = weight;
    return weight;
  }).value;

  const spend = (i: number, j: number, left: readonly number[]) => {
    if (!left.length) return left;
    const rewrite = was[i]?.linked.get(now[j] as Copies);
    const slot = rewrite && limits.get(rewrite);
    if (slot === undefined) return left;
    const count = left[slot] as number;
    return count ? left.with(slot, count - 1) : undefined;
  };

  function stateKey(i: number, j: number, left: readonly number[]): number | string {
    const cell = i * width + j;
    let active = left.length;
    while (active && (firstRow[active - 1] as number) >= i) active--;
    if (!active) return cell;
    return `${cell}:${active === left.length ? left : left.slice(0, active)}`;
  }

  const scores = new Map<string, number>();
  function score(i: number, j: number, left: readonly number[]): number {
    const here = i * width + j;
    const bound = upper[here] as number;
    if (!bound || !left.length) return bound;
    const key = stateKey(i, j, left);
    if (typeof key === "number") return bound;
    const known = scores.get(key);
    if (known !== undefined) return known;
    const gain = weights[(i - 1) * m + j - 1] as number;
    const rest = gain && spend(i - 1, j - 1, left);
    let best = rest ? gain + score(i - 1, j - 1, rest) : 0;
    if ((upper[here - 1] as number) > best) best = Math.max(best, score(i, j - 1, left));
    if ((upper[here - width] as number) > best) best = Math.max(best, score(i - 1, j, left));
    scores.set(key, best);
    return best;
  }

  const optimal: [number, number][] = [];
  const crossings = new Int32Array(n + m + 1);
  let emptyThrough = 0;
  const visited = new Set<number | string>();
  const diagonals = new Set<number>();
  const pending: [number, number, readonly number[]][] = [
    [n, m, [...limits.keys()].map(({ count }) => count)],
  ];
  for (let next = pending.pop(); next; next = pending.pop()) {
    const [i, j, left] = next;
    const key = stateKey(i, j, left);
    if (visited.has(key)) continue;
    visited.add(key);
    crossings[i + j] = -1;
    const best = score(i, j, left);
    if (!best) {
      emptyThrough = Math.max(emptyThrough, i + j);
      continue;
    }
    const here = i * width + j;
    if ((upper[here - width] as number) >= best && score(i - 1, j, left) === best) {
      pending.push([i - 1, j, left]);
    }
    if ((upper[here - 1] as number) >= best && score(i, j - 1, left) === best) {
      pending.push([i, j - 1, left]);
    }
    const at = (i - 1) * m + j - 1;
    const gain = weights[at] as number;
    const rest = gain && spend(i - 1, j - 1, left);
    if (!rest || gain + score(i - 1, j - 1, rest) !== best) continue;
    pending.push([i - 1, j - 1, rest]);
    if (diagonals.has(at)) continue;
    diagonals.add(at);
    optimal.push([i - 1, j - 1]);
    const level = i + j - 1;
    if (crossings[level] !== -1) crossings[level] = (crossings[level] as number) + 1;
  }
  const forced = optimal.filter(([i, j]) => i + j + 1 > emptyThrough && crossings[i + j + 1] === 1);
  return { optimal, forced };
}
