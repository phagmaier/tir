import type { ProjectInfo } from "./model.ts";
import { projectIdentity } from "./project-file.ts";

export const COVERS = [
  "road",
  "lighthouse",
  "cinema",
  "desert",
  "bridge",
  "mountain",
  "fairground",
  "forest",
] as const;

export type Cover = (typeof COVERS)[number];

export const IDENTITY_DRAWS = 256;

const FNV_OFFSET = 0x811c9dc5;
const FNV_PRIME = 0x01000193;

export function coverOf(project: ProjectInfo, folder: string): Cover {
  const chosen = COVERS.find((cover) => cover === project.cover);
  return chosen ?? coverFor(projectIdentity(project, folder), COVERS);
}

export function identityWithFreeCover(draw: () => string, shown: Iterable<Cover>): string {
  const taken = new Set(shown);
  let identity = draw();
  if (taken.size === COVERS.length) return identity;
  for (let drawn = 1; drawn < IDENTITY_DRAWS && taken.has(coverFor(identity, COVERS)); drawn++) {
    identity = draw();
  }
  return identity;
}

export function coverFor<Key extends string>(identity: string, covers: readonly Key[]): Key {
  return covers.reduce((best, cover) =>
    coverScore(cover, identity) > coverScore(best, identity) ? cover : best,
  );
}

export function coverScore(cover: string, identity: string): number {
  let hash = FNV_OFFSET;
  for (const byte of utf8Bytes(`${cover}\n${identity}`)) hash = Math.imul(hash ^ byte, FNV_PRIME);
  return murmurFinalMix(hash);
}

function murmurFinalMix(hash: number): number {
  let mixed = hash;
  mixed ^= mixed >>> 16;
  mixed = Math.imul(mixed, 0x85ebca6b);
  mixed ^= mixed >>> 13;
  mixed = Math.imul(mixed, 0xc2b2ae35);
  mixed ^= mixed >>> 16;
  return mixed >>> 0;
}

function* utf8Bytes(text: string): Generator<number> {
  for (const char of text) {
    const code = char.codePointAt(0) as number;
    if (code < 0x80) {
      yield code;
    } else if (code < 0x800) {
      yield 0xc0 | (code >>> 6);
      yield continuationByte(code);
    } else if (code < 0x10000) {
      yield 0xe0 | (code >>> 12);
      yield continuationByte(code >>> 6);
      yield continuationByte(code);
    } else {
      yield 0xf0 | (code >>> 18);
      yield continuationByte(code >>> 12);
      yield continuationByte(code >>> 6);
      yield continuationByte(code);
    }
  }
}

function continuationByte(bits: number): number {
  return 0x80 | (bits & 0x3f);
}
