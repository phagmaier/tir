import { Plugin, type Selection, TextSelection } from "prosemirror-state";
import type { EditorView } from "prosemirror-view";
import {
  type Clipping,
  clippingFromFountain,
  clippingToFountain,
  readClipping,
  writeClipping,
} from "../core/clipping.ts";
import { clearAcross, cut, dispatchPaste, dropAt, paste } from "./clipping-edits.ts";
import { clippingOf } from "./selection-reach.ts";

const CLIPPING_TYPE = "application/x-tir-clipping";

interface DraftDrag {
  readonly selection: Selection;
  readonly clipping: Clipping;
  readonly copy: boolean;
}

const draftDrags = new WeakMap<EditorView, DraftDrag>();
const middleReleases = new WeakMap<EditorView, MouseEvent>();

function writeTransfer(data: DataTransfer, clipping: Clipping): void {
  data.clearData();
  data.setData("text/plain", clippingToFountain(clipping));
  data.setData(CLIPPING_TYPE, writeClipping(clipping));
}

function put(view: EditorView, event: ClipboardEvent): boolean {
  if (event.type === "cut" && !view.editable) {
    event.preventDefault();
    return true;
  }
  const data = event.clipboardData;
  if (view.state.selection.empty || !data) return false;
  event.preventDefault();
  const clipping = clippingOf(view.state);
  if (!clipping) return true;
  writeTransfer(data, clipping);
  if (event.type === "cut") cut(view.state, view.dispatch);
  return true;
}

const COMPOSITION_START = 229;

const holdsAControlCharacter = (text: string): boolean => /\p{Cc}/u.test(text);

function offerACopy(view: EditorView, event: DragEvent): Clipping | null {
  const data = event.dataTransfer;
  const clipping = data && clippingOf(view.state);
  if (!data || !clipping) {
    event.preventDefault();
    return null;
  }
  writeTransfer(data, clipping);
  data.effectAllowed = "copy";
  return clipping;
}

export const copying = new Plugin({
  props: {
    handleDOMEvents: {
      copy: put,
      dragstart(view, event) {
        offerACopy(view, event);
        return true;
      },
    },
  },
});

export const clipboard = new Plugin({
  view(view) {
    function start(event: DragEvent) {
      if (event.defaultPrevented) return;
      draftDrags.delete(view);
      const clipping = offerACopy(view, event);
      if (!clipping) return;
      const drag = { selection: view.state.selection, clipping, copy: event.ctrlKey };
      draftDrags.set(view, drag);
      event.target?.addEventListener(
        "dragend",
        () => {
          if (draftDrags.get(view) === drag) draftDrags.delete(view);
        },
        { once: true },
      );
    }
    view.dom.addEventListener("dragstart", start);
    return {
      destroy() {
        view.dom.removeEventListener("dragstart", start);
      },
    };
  },
  props: {
    handleTextInput(view, from, to, text) {
      if (holdsAControlCharacter(text)) return true;
      const { selection } = view.state;
      if (from !== selection.from || to !== selection.to) return false;
      const tr = clearAcross(view.state)?.insertText(text);
      if (!tr) return false;
      view.dispatch(tr.scrollIntoView());
      return true;
    },
    handleKeyDown(view, event) {
      if (event.keyCode !== COMPOSITION_START || view.composing) return false;
      const tr = clearAcross(view.state);
      if (tr) view.dispatch(tr.scrollIntoView());
      return false;
    },
    handleDOMEvents: {
      copy: put,
      cut: put,
      mouseup(view, event) {
        if (event.button !== 1) return false;
        middleReleases.set(view, event);
        setTimeout(() => {
          if (middleReleases.get(view) === event) middleReleases.delete(view);
        }, 0);
        return false;
      },
      paste(view, event) {
        if (middleReleases.has(view)) return true;
        if (!view.editable) {
          event.preventDefault();
          return true;
        }
        const data = event.clipboardData;
        if (view.composing || !data) return false;
        event.preventDefault();
        const clipping =
          readClipping(data.getData(CLIPPING_TYPE)) ??
          clippingFromFountain(data.getData("text/plain"));
        paste(clipping)(view.state, view.dispatch);
        return true;
      },
      beforeinput(view, event) {
        if (event.inputType !== "insertFromPaste" || !middleReleases.delete(view)) return false;
        if (!view.editable || view.composing || event.isComposing || !event.cancelable)
          return false;
        const data = event.dataTransfer;
        if (!data) return false;
        const tr = view.state.tr;
        const [range] = event.getTargetRanges();
        if (range) {
          const from = view.posAtDOM(range.startContainer, range.startOffset);
          const to = view.posAtDOM(range.endContainer, range.endOffset);
          tr.setSelection(TextSelection.between(tr.doc.resolve(from), tr.doc.resolve(to)));
        }
        event.preventDefault();
        dispatchPaste(tr, clippingFromFountain(data.getData("text/plain")), view.dispatch);
        return true;
      },
      drop(view, event) {
        event.preventDefault();
        const drag = draftDrags.get(view);
        draftDrags.delete(view);
        const data = event.dataTransfer;
        const { state } = view;
        if (!data || !view.editable || view.composing) return true;
        if (drag && drag.selection.$from.doc !== state.doc) return true;
        const target = view.posAtCoords({ left: event.clientX, top: event.clientY });
        if (!target) return true;
        const clipping = drag?.clipping ?? clippingFromFountain(data.getData("text/plain"));
        const source = drag?.copy ? undefined : drag?.selection;
        const tr = dropAt(state, target.pos, clipping, source);
        if (tr) {
          view.focus();
          if (source && !source.eq(view.state.selection)) {
            view.dispatch(view.state.tr.setSelection(source));
          }
          view.dispatch(tr);
        }
        return true;
      },
    },
  },
});
