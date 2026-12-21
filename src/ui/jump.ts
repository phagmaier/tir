import type { Node } from "prosemirror-model";
import { TextSelection, type Transaction } from "prosemirror-state";
import type { EditorView } from "prosemirror-view";
import type { ScriptRange } from "../core/pdf-preflight.ts";
import type { Spot } from "../core/script-map.ts";
import { navigationMapping } from "./move-scene.ts";
import { type Projection, rowTop, spotTop } from "./projection.ts";

export type Jump = (spot: Spot) => void;

export function jumpTo(view: EditorView, projection: Projection, spot: Spot, zoom: number): void {
  const start = projection.positionOf(spot.element);
  if (start === undefined) return;
  const pos = start + 1 + spot.offset;
  showAndSelect(view, spot, zoom, pos, pos);
}

export function selectInScript(
  view: EditorView,
  projection: Projection,
  { element, from, to }: ScriptRange,
  zoom: number,
): boolean {
  const spot = projection.map.firstSpot(element);
  const start = projection.positionOf(element);
  const length = view.state.doc.maybeChild(element)?.content.size ?? -1;
  if (!spot || start === undefined || from < 0 || from > to || to > length) return false;
  showAndSelect(view, spot, zoom, start + 1 + from, start + 1 + to);
  return true;
}

function showAndSelect(
  view: EditorView,
  spot: Spot,
  zoom: number,
  anchor: number,
  head: number,
): void {
  view.focus();
  const whereTheFirstLineSits = rowTop(0);
  scrollTo(0, zoom * (spotTop(spot) - whereTheFirstLineSits));
  view.dispatch(
    view.state.tr.setSelection(TextSelection.create(view.state.doc, anchor, head)).scrollIntoView(),
  );
}

export interface StopView {
  readonly line: number;
  readonly below: number;
  readonly pan: number;
}

export interface Stop {
  readonly caret: number;
  readonly view?: StopView;
}

export const MOST_STOPS = 50;

export const sameStop = (a: Stop, b: Stop): boolean =>
  a.caret === b.caret &&
  a.view?.line === b.view?.line &&
  a.view?.below === b.view?.below &&
  a.view?.pan === b.view?.pan;

const inText = (doc: Node, pos: number): boolean => doc.resolve(pos).parent.isTextblock;

function mappedThrough(
  stop: Stop,
  mappings: readonly Transaction["mapping"][],
  doc: Node,
): Stop | undefined {
  let { caret } = stop;
  let line = stop.view?.line;
  for (const mapping of mappings) {
    const mapped = mapping.mapResult(caret);
    if (mapped.deletedAcross) return undefined;
    caret = mapped.pos;
    if (line === undefined) continue;
    const mappedLine = mapping.mapResult(line);
    line = mappedLine.deletedAcross ? undefined : mappedLine.pos;
  }
  if (!inText(doc, caret)) return undefined;
  const { view } = stop;
  if (!view || line === undefined || !inText(doc, line)) return { caret };
  return { caret, view: { ...view, line } };
}

export class Stops {
  private stops: Stop[] = [];
  change: Stop | undefined;

  push(stop: Stop): void {
    this.stops.push(stop);
    if (this.stops.length > MOST_STOPS) this.stops.shift();
  }

  pop(): Stop | undefined {
    return this.stops.pop();
  }

  clear(): void {
    this.stops = [];
    this.change = undefined;
  }

  map(transactions: readonly Transaction[], doc: Node): void {
    if (!this.stops.length && !this.change) return;
    const mappings = transactions.map(navigationMapping);
    if (this.change) this.change = mappedThrough(this.change, mappings, doc);
    if (this.stops.length)
      this.stops = this.stops.flatMap((stop) => mappedThrough(stop, mappings, doc) ?? []);
  }
}
