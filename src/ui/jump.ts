import { TextSelection } from "prosemirror-state";
import type { EditorView } from "prosemirror-view";
import type { ScriptRange } from "../core/pdf-preflight.ts";
import type { Spot } from "../core/script-map.ts";
import { type Projection, rowTop, spotTop } from "./projection.ts";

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
