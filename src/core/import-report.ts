import type { Script } from "./model.ts";
import type { Page } from "./paginate.ts";

export type LeftOutKind =
  | "note"
  | "boneyard"
  | "section"
  | "synopsis"
  | "sceneNumber"
  | "titlePageField"
  | "scriptNote"
  | "revision"
  | "elementType"
  /** Page or element layout Tir sets its own way, such as margins or indents. */
  | "layout"
  /** Type styles Tir does not keep, such as a font, colour or strikeout. */
  | "formatting";

export interface LeftOut {
  readonly kind: LeftOutKind;
  readonly text: string;
  /** The index of the body element it sat in or beside, or null without a body location. */
  readonly at: number | null;
  /** Where in that element's text it sat, in UTF-16 code units; absent at the element's start. */
  readonly offset?: number;
}

export interface ScriptRead {
  readonly script: Script;
  readonly leftOut: readonly LeftOut[];
}

const MAX_OMISSIONS = 5_000;
const MAX_OMISSION_TEXT = 262_144;

interface OmissionRefusals {
  readonly tooMany: string;
  readonly tooMuchText: string;
}

export class OmissionBudget {
  private readonly refusals: OmissionRefusals;
  private count = 0;
  private length = 0;

  constructor(refusals: OmissionRefusals) {
    this.refusals = refusals;
  }

  omission(text: string): void {
    if (++this.count > MAX_OMISSIONS) throw new Error(this.refusals.tooMany);
    this.length += text.length;
    if (this.length > MAX_OMISSION_TEXT) throw new Error(this.refusals.tooMuchText);
  }
}

/**
 * Finds the script page each left-out item sat on: the page of the element
 * line holding its offset, so a note late in an element that runs onto the
 * next page gives that page. Null without a body location.
 */
export function leftOutPages(pages: readonly Page[]): (item: LeftOut) => number | null {
  const lines = new Map<number, { page: number; start: number; end: number }[]>();
  for (const page of pages) {
    for (const { kind, element, start, end } of page.lines) {
      if (kind !== "element") continue;
      const list = lines.get(element);
      if (list) list.push({ page: page.number, start, end });
      else lines.set(element, [{ page: page.number, start, end }]);
    }
  }
  return ({ kind, at, offset = 0 }) => {
    const list = at === null ? undefined : lines.get(at);
    if (!list) return null;
    // Formatting and revision marks describe the run that starts here.
    // An inline note sits after preceding text at that same offset.
    const runStart = kind === "formatting" || kind === "revision";
    const line = list.find(
      ({ start, end }) => offset < end || (offset === end && (!runStart || start === offset)),
    );
    return (line ?? list.at(-1))?.page ?? null;
  };
}
