import { TextSelection } from "prosemirror-state";
import type { EditorView } from "prosemirror-view";
import type { Spot } from "../core/script-map.ts";
import { PITCH_PX, type Projection, ROW_PX } from "./projection.ts";

/**
 * Puts the caret at `spot`, with focus in the editor, and scrolls the
 * document so that its line sits where page 1's first line sits when the
 * script opens, at the top of a page or on a scene's heading. Scroll left
 * first, then let the editor pan across if that line's caret is hidden.
 */
export function jumpTo(view: EditorView, projection: Projection, spot: Spot, zoom: number): void {
  const start = projection.positionOf(spot.element);
  if (start === undefined || !projection.visibleBlock(spot.element)) return;
  const pos = start + 1 + spot.offset;
  view.focus();
  scrollTo(0, zoom * ((spot.page - projection.firstPage) * PITCH_PX + spot.row * ROW_PX));
  view.dispatch(
    view.state.tr.setSelection(TextSelection.create(view.state.doc, pos)).scrollIntoView(),
  );
}
