import type { KeyTimes } from "./in-page.ts";

export interface Timed {
  readonly alone: readonly KeyTimes[];
  readonly watched: readonly KeyTimes[];
}

function percentile(values: readonly number[], share: number): number {
  const sorted = values.toSorted((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * share) - 1)] ?? Number.NaN;
}

function median(values: readonly number[]): number {
  const sorted = values.toSorted((a, b) => a - b);
  const upper = sorted[sorted.length >> 1] ?? Number.NaN;
  const lower = sorted[(sorted.length - 1) >> 1] ?? Number.NaN;
  return (lower + upper) / 2;
}

export function tableHead(changes: "Edit" | "Change"): string {
  return `| ${changes} | Key | Layout | Frame | Busy median |\n| --- | --- | --- | --- | --- |`;
}

function medianAndTail(values: readonly number[]): string {
  return `${median(values).toFixed(0)} (${percentile(values, 0.95).toFixed(0)})`;
}

export function tableRow(name: string, key: string, { alone, watched }: Timed): string {
  const layout = medianAndTail(alone.map(({ laidOut, pressed }) => laidOut - pressed));
  const frame = medianAndTail(alone.map(({ framed, pressed }) => framed - pressed));
  const busy = median(watched.flatMap(({ blocked }) => blocked ?? [])).toFixed(0);
  return `| ${name} | ${key} | ${layout} | ${frame} | ${busy} |`;
}
