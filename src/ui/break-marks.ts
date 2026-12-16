import { type EditorState, Plugin } from "prosemirror-state";
import type { ForcedStart } from "../core/paginate.ts";
import { PAGE_BREAK } from "./command-records.ts";
import { el, keepFocusInTheScript } from "./dom.ts";
import { keyLabel } from "./key-records.ts";
import { PITCH_PX, type Projection } from "./projection.ts";

const EXPLANATION = `Forced page break. ${keyLabel(PAGE_BREAK.key)} at the start of this page removes it.`;

function newMark(page: number): HTMLElement {
  const mark = el("span", "break-mark");
  mark.setAttribute("role", "img");
  mark.setAttribute("aria-label", EXPLANATION);
  mark.style.top = `${(page - 1) * PITCH_PX}px`;
  const tip = el("span", "break-tip", EXPLANATION);
  tip.setAttribute("aria-hidden", "true");
  mark.append(tip);
  return mark;
}

function sameStarts(a: readonly ForcedStart[], b: readonly ForcedStart[]): boolean {
  return (
    a.length === b.length &&
    a.every(({ page, element }, i) => page === b[i]?.page && element === b[i]?.element)
  );
}

export function breakMarks(script: HTMLElement, projection: Projection): Plugin {
  return new Plugin({
    view(view) {
      const layer = el("div", "break-marks");
      keepFocusInTheScript(layer);
      script.append(layer);
      const markOnPage = new Map<number, HTMLElement>();
      let shown: readonly ForcedStart[] = [];
      let markOf = new Map<number, HTMLElement>();
      let atCaret: HTMLElement | undefined;
      const draw = (): boolean => {
        const starts = projection.forcedStarts;
        if (sameStarts(starts, shown)) return false;
        const forced = new Set(starts.map(({ page }) => page));
        for (const [page, mark] of markOnPage) {
          if (forced.has(page)) continue;
          mark.remove();
          markOnPage.delete(page);
        }
        markOf = new Map();
        let following = layer.firstElementChild;
        for (const { page, element } of starts) {
          let mark = markOnPage.get(page);
          if (mark) {
            following = mark.nextElementSibling;
          } else {
            mark = newMark(page);
            markOnPage.set(page, mark);
            layer.insertBefore(mark, following);
          }
          markOf.set(element, mark);
        }
        shown = starts;
        return true;
      };
      const indicateCaret = ({ selection }: EditorState) => {
        const next = selection.empty ? markOf.get(selection.$head.index(0)) : undefined;
        if (next === atCaret) return;
        atCaret?.classList.remove("at-caret");
        next?.classList.add("at-caret");
        atCaret = next;
      };
      draw();
      indicateCaret(view.state);
      return {
        update(next, previous) {
          const redrawn = next.state.doc !== previous.doc && draw();
          if (redrawn || !next.state.selection.eq(previous.selection)) indicateCaret(next.state);
        },
        destroy() {
          layer.remove();
        },
      };
    },
  });
}
