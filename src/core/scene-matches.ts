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

function scenesOf({ map, keys }: Draft): SceneText[] {
  return map.scenes.map(({ element: start }, at) => {
    const end = map.scenes[at + 1]?.element ?? keys.length;
    return { index: at, start, end, keys: keys.slice(start, end) };
  });
}

interface Group {
  readonly from: SceneText[];
  readonly to: SceneText[];
}

function groupMatches(
  from: readonly SceneText[],
  to: readonly SceneText[],
  matches: Map<SceneText, Group>,
  by: "text" | "heading",
): void {
  const key = (scene: SceneText) => (by === "text" ? scene.keys.join(",") : scene.keys[0]);
  const targets = Map.groupBy(to, key);
  for (const [id, originals] of Map.groupBy(from, key)) {
    const revisions = targets.get(id);
    if (!revisions || (by === "heading" && originals.length === 1 && revisions.length === 1))
      continue;
    const group = { from: originals, to: revisions };
    for (const scene of originals) matches.set(scene, group);
    for (const scene of revisions) matches.set(scene, group);
  }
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

interface Candidate {
  readonly from: SceneText;
  readonly to: SceneText;
  readonly score: number;
}

function rewrites(
  from: readonly SceneText[],
  to: readonly SceneText[],
  before: Draft,
  after: Draft,
): Candidate[] {
  if (!from.length || !to.length) return [];
  const candidates: Candidate[] = [];
  const targets = to.map((scene) => ({ scene, words: wordsOf(scene, after) }));
  for (const original of from) {
    const old = wordsOf(original, before);
    for (const { scene, words } of targets) {
      const shared = overlap(old, words);
      const sameHeading = original.keys[0] === scene.keys[0];
      if (shared === 0 || shared * 2 < Math.min(old.size, words.size)) continue;
      if (shared === 1 && !sameHeading && old.size + words.size > 2) continue;
      const score = (2 * shared) / (old.size + words.size);
      candidates.push({ from: original, to: scene, score });
    }
  }
  return candidates.sort((a, b) => b.score - a.score);
}

function matchRewrites(candidates: Candidate[], matches: Map<SceneText, Group>): void {
  let score = 0;
  const tied = new Set<Group>();
  for (const candidate of candidates) {
    if (candidate.score !== score) {
      score = candidate.score;
      tied.clear();
    }
    const a = matches.get(candidate.from);
    const b = matches.get(candidate.to);
    if ((a && !tied.has(a)) || (b && !tied.has(b))) continue;
    const group = a ?? b ?? { from: [], to: [] };
    tied.add(group);
    if (!a) {
      group.from.push(candidate.from);
      matches.set(candidate.from, group);
    }
    if (!b) {
      group.to.push(candidate.to);
      matches.set(candidate.to, group);
    }
    if (a && b && a !== b) {
      for (const side of ["from", "to"] as const) {
        for (const scene of b[side]) {
          a[side].push(scene);
          matches.set(scene, a);
        }
      }
      tied.delete(b);
    }
  }
  const inOrder = (a: SceneText, b: SceneText) => a.index - b.index;
  for (const group of new Set(matches.values())) {
    group.from.sort(inOrder);
    group.to.sort(inOrder);
  }
}

export function matchScenes(before: Draft, after: Draft) {
  const originals = scenesOf(before);
  const revisions = scenesOf(after);
  const matches = new Map<SceneText, Group>();
  groupMatches(originals, revisions, matches, "text");
  const repeated = new Set<Group>();
  for (const group of matches.values()) {
    if (group.from.length > 1 && group.from.length === group.to.length) repeated.add(group);
  }
  const unmatched = (scene: SceneText) => !matches.has(scene);
  const from = originals.filter(unmatched);
  const to = revisions.filter(unmatched);
  matchRewrites(rewrites(from, to, before, after), matches);
  groupMatches(from.filter(unmatched), to.filter(unmatched), matches, "heading");
  if (repeated.size) {
    const old = originals.filter((scene) => matches.has(scene));
    const now = revisions.filter((scene) => matches.has(scene));
    for (const group of repeated) {
      if (!group.from.every((scene, i) => now[old.indexOf(scene)] === group.to[i])) continue;
      for (const [i, scene] of group.from.entries()) {
        const target = group.to[i] as SceneText;
        const pair = { from: [scene], to: [target] };
        matches.set(scene, pair);
        matches.set(target, pair);
      }
    }
  }
  return { originals, revisions, matches, anchors: inOrderScenes(revisions, matches) };
}

interface Chain {
  readonly scene: SceneText;
  readonly original: SceneText;
  readonly length: number;
  readonly edits: number;
  readonly distance: number;
  readonly previous: Chain | undefined;
}

function better(chain: Chain, best: Chain | undefined): boolean {
  if (!best || chain.length !== best.length) return !best || chain.length > best.length;
  if (chain.edits !== best.edits) return chain.edits < best.edits;
  return chain.distance < best.distance;
}

function inOrderScenes(to: SceneText[], matches: Map<SceneText, Group>): Chain[] {
  const chains: Chain[] = [];
  let best: Chain | undefined;
  for (const scene of to) {
    const group = matches.get(scene);
    if (group?.from.length !== 1 || group.to.length !== 1) continue;
    const original = group.from[0] as SceneText;
    let previous = best;
    if (previous && previous.original.start > original.start) {
      previous = undefined;
      for (const chain of chains) {
        if (chain.original.start < original.start && better(chain, previous)) previous = chain;
      }
    }
    const unchanged =
      original.keys.length === scene.keys.length &&
      original.keys.every((key, i) => key === scene.keys[i]);
    const chain: Chain = {
      scene,
      original,
      previous,
      length: (previous?.length ?? 0) + 1,
      edits: (previous?.edits ?? 0) + Number(!unchanged),
      distance: (previous?.distance ?? 0) + Math.abs(original.index - scene.index),
    };
    chains.push(chain);
    if (better(chain, best)) best = chain;
  }
  const stable: Chain[] = [];
  for (let chain = best; chain; chain = chain.previous) stable.push(chain);
  return stable.reverse();
}
