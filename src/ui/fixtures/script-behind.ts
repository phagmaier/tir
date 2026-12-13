import { action } from "../../core/fixtures/scripts.ts";
import { caretAt, laidOutEditor } from "./mounted-editor.ts";

interface Place {
  readonly page: number;
  readonly across: number;
  readonly caret: number;
}

const ONE_ROW = 52;
const TWO_ROWS = 84;
const HIDDEN = 0;

export const HEADER_CHANGES = [
  { name: "the header as it was", from: ONE_ROW, to: ONE_ROW, caret: 300, moved: 0 },
  { name: "a second row in the header", from: ONE_ROW, to: TWO_ROWS, caret: 300, moved: 0 },
  { name: "the second row gone", from: TWO_ROWS, to: ONE_ROW, caret: 300, moved: 0 },
  { name: "a second row over the caret", from: ONE_ROW, to: TWO_ROWS, caret: 60, moved: 29 },
  { name: "the caret already under the header", from: ONE_ROW, to: TWO_ROWS, caret: 40, moved: 0 },
  { name: "focus mode on", from: HIDDEN, to: HIDDEN, caret: 20, moved: 0 },
] as const;

export function scriptBehind({ from, caret }: { from: number; caret: number }) {
  let header = from;
  const { editor, view, frame } = laidOutEditor([action("The bell rings.")], {
    bars: { top: header, left: 0 },
  });
  scrollTo(40, 700);
  const pageTop = () => header - scrollY;
  const caretFromPageTop = caret - pageTop();
  frame.getBoundingClientRect = () => new DOMRect(-scrollX, pageTop(), 0, 0);
  view.coordsAtPos = () => caretAt(400 - scrollX, pageTop() + caretFromPageTop);
  return {
    editor,
    headerBecomes(height: number) {
      header = height;
      editor.setCovered({ top: height, left: 0 });
    },
    place: (): Place => ({
      page: pageTop(),
      across: scrollX,
      caret: pageTop() + caretFromPageTop,
    }),
  };
}

export const movedDown = ({ page, across, caret }: Place, by: number): Place => ({
  page: page + by,
  across,
  caret: caret + by,
});
