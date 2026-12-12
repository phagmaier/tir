import type { Element } from "../../../src/core/model.ts";
import type { LinePosition, Rebuilt } from "../rebuilt.ts";

type Start = Pick<LinePosition, "element" | "offset"> | null | undefined;

export function rebuiltFrom(elements: readonly Element[], starts: readonly Start[]): Rebuilt {
  const textAt = ({ element, offset }: Pick<LinePosition, "element" | "offset">) =>
    elements[element]?.text.slice(offset) ?? "";
  return {
    elements,
    titlePage: false,
    labels: starts.map(() => null),
    starts: starts.map((start) => (start ? { ...start, text: textAt(start) } : null)),
    pages: starts.map(() => []),
    notes: [],
    found: { marks: 0, continueds: 0, mores: 0, emptyLines: 0 },
    unreadable: new Set(),
    actionBreaks: new Set(),
  };
}
