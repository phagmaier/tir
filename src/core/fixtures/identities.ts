import type { Cover } from "../covers.ts";
import { seededRandom } from "./scripts.ts";

export const IDENTITY_SHOWING: Readonly<Record<Cover, string>> = {
  road: "1".repeat(32),
  lighthouse: "2".repeat(32),
  cinema: "3".repeat(32),
  desert: "b".repeat(32),
  bridge: "a".repeat(32),
  mountain: "5".repeat(32),
  fairground: "8".repeat(32),
  forest: "f".repeat(32),
};

export const ANOTHER_SHOWING_FOREST = "0".repeat(32);

export function inOrder(...identities: string[]): () => string {
  const left = [...identities];
  return () => {
    const next = left.shift();
    if (next === undefined) throw new Error("No identity is left to draw.");
    return next;
  };
}

export function seededIdentities(seed: number): () => string {
  const next = seededRandom(seed);
  return () => Array.from({ length: 32 }, () => Math.floor(next() * 16).toString(16)).join("");
}
