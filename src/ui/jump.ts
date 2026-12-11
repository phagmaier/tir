import { TextSelection } from "prosemirror-state";
import type { EditorView } from "prosemirror-view";
import type { Spot } from "../core/script-map.ts";
import { type Projection, rowTop, spotTop } from "./projection.ts";

export function jumpTo(view: EditorView, projection: Projection, spot: Spot, zoom: number): void {
  const start = projection.positionOf(spot.element);
  if (start === undefined || !projection.visibleBlock(spot.element)) return;
  const pos = start + 1 + spot.offset;
  view.focus();
  const whereTheFirstLineSits = rowTop(0);
  scrollTo(0, zoom * (spotTop(spot, projection.firstPage) - whereTheFirstLineSits));
  view.dispatch(
    view.state.tr.setSelection(TextSelection.create(view.state.doc, pos)).scrollIntoView(),
  );
}
