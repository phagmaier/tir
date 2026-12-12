import { isHistoryTransaction } from "prosemirror-history";
import { keydownHandler } from "prosemirror-keymap";
import type { Node } from "prosemirror-model";
import {
  type Command,
  type EditorState,
  Plugin,
  PluginKey,
  type Selection,
  TextSelection,
  type Transaction,
} from "prosemirror-state";
import type { EditorView } from "prosemirror-view";
import { button, icon } from "./dom.ts";
import { fromPointer } from "./drag-selection.ts";
import { textRange } from "./editor-model.ts";
import { SELECT_ALL } from "./key-records.ts";
import type { Projection } from "./projection.ts";

export interface SceneRange {
  readonly from: number;
  readonly to: number;
}

const key = new PluginKey<SceneRange | null>("sceneFocus");

export function sceneRange(state: EditorState): SceneRange | null {
  return key.getState(state) ?? null;
}

type Mappable = Parameters<Selection["map"]>[1];

function startsAtItsElementsText({ $from }: Selection): boolean {
  return $from.parentOffset <= textRange($from.parent).start;
}

export function sceneSelectionWhileWhole(selection: Selection): Selection {
  return selection instanceof TextSelection &&
    startsAtItsElementsText(selection) &&
    (!selection.empty || selection.$head.parent.content.size === 0)
    ? new SceneSelection(selection.$anchor, selection.$head)
    : selection;
}

export class SceneSelection extends TextSelection {
  override map(doc: Node, mapping: Mappable): Selection {
    if (!this.empty) return sceneSelectionWhileWhole(super.map(doc, mapping));
    const { pos, deletedAcross } = mapping.mapResult(this.head);
    const $pos = doc.resolve(pos);
    return !deletedAcross && $pos.parent.isTextblock && $pos.parent.content.size === 0
      ? new SceneSelection($pos)
      : TextSelection.between($pos, $pos);
  }

  override getBookmark(): SceneBookmark {
    return new SceneBookmark(this.anchor, this.head);
  }
}

class SceneBookmark {
  readonly anchor: number;
  readonly head: number;

  constructor(anchor: number, head: number) {
    this.anchor = anchor;
    this.head = head;
  }

  map(mapping: Mappable): SceneBookmark {
    return new SceneBookmark(mapping.map(this.anchor), mapping.map(this.head));
  }

  resolve(doc: Node): Selection {
    return sceneSelectionWhileWhole(
      TextSelection.between(doc.resolve(this.anchor), doc.resolve(this.head)),
    );
  }
}

function isSceneHeading(node: Node | null | undefined): boolean {
  return node?.attrs.type === "sceneHeading";
}

function clampText(pos: number, { from, to }: SceneRange): number {
  return Math.max(from + 1, Math.min(to - 1, pos));
}

function sceneAt(doc: Node, head: number, min = 0): SceneRange | null {
  const $head = doc.resolve(head);
  let index = $head.index(0);
  let from = $head.depth ? $head.before(1) : head;
  if (index === doc.childCount) from -= doc.child(--index).nodeSize;
  while (from >= min && !isSceneHeading(doc.child(index))) {
    if (index === 0) return null;
    from -= doc.child(--index).nodeSize;
  }
  if (from < min) return null;
  let to = from + doc.child(index).nodeSize;
  for (index++; index < doc.childCount && !isSceneHeading(doc.child(index)); index++) {
    to += doc.child(index).nodeSize;
  }
  return { from, to };
}

function mappedScene(tr: Transaction, range: SceneRange): SceneRange | null {
  const from = tr.mapping.map(range.from, -1);
  const to = tr.mapping.map(range.to, 1);
  if (from >= to) return null;
  const head = clampText(tr.selection.head, { from, to });
  return sceneAt(tr.doc, head, from);
}

interface InsertionsAtTheEdges {
  readonly outsideAtStart: (after: Node, at: number) => boolean;
  readonly outsideAtEnd: (after: Node, from: number, to: number) => boolean;
}

function holdsSceneHeading(doc: Node, from: number, to: number): boolean {
  let holds = false;
  doc.nodesBetween(from, to, (node) => {
    holds ||= isSceneHeading(node);
    return false;
  });
  return holds;
}

const AN_EDIT: InsertionsAtTheEdges = {
  outsideAtStart: (after, at) => !isSceneHeading(after.nodeAt(at)),
  outsideAtEnd: () => false,
};

const AN_UNDO_OR_REDO: InsertionsAtTheEdges = {
  outsideAtStart: () => true,
  outsideAtEnd: holdsSceneHeading,
};

function changesOutside(tr: Transaction, range: SceneRange, edges: InsertionsAtTheEdges): boolean {
  let { from, to } = range;
  for (const [i, map] of tr.mapping.maps.entries()) {
    const after = tr.docs[i + 1] ?? tr.doc;
    let outside = false;
    let mapped = false;
    map.forEach((start, end, newStart, newEnd) => {
      mapped = true;
      outside ||= start < from || end > to;
      if (outside || start !== end || newStart === newEnd) return;
      if (start === from) outside = edges.outsideAtStart(after, newStart);
      else if (start === to) outside = edges.outsideAtEnd(after, newStart, newEnd);
    });
    if (outside) return true;
    if (!mapped) {
      const before = (tr.docs[i] as Node).content;
      const start = before.findDiffStart(after.content);
      if (
        start !== null &&
        (start < from || (before.findDiffEnd(after.content)?.a ?? start) > to)
      ) {
        return true;
      }
    }
    from = map.map(from, -1);
    to = map.map(to, 1);
  }
  return false;
}

export const toggleSceneFocus: Command = (state, dispatch) => {
  const active = sceneRange(state);
  const next = active ? null : sceneAt(state.doc, state.selection.head);
  if (!active && !next) return false;
  dispatch?.(state.tr.setMeta(key, next));
  return true;
};

const selectScene: Command = (state, dispatch) => {
  const range = sceneRange(state);
  if (!range) return false;
  dispatch?.(state.tr.setSelection(SceneSelection.create(state.doc, range.from + 1, range.to - 1)));
  return true;
};

function clearEmptySceneSelection(view: EditorView): void {
  const { selection } = view.state;
  if (selection instanceof SceneSelection && selection.empty) {
    const caret = new TextSelection(selection.$head);
    view.dispatch(fromPointer(view.state.tr.setSelection(caret)));
  }
}

export const sceneFocus = new Plugin<SceneRange | null>({
  key,
  state: {
    init: () => null,
    apply(tr, range) {
      const next = tr.getMeta(key) as SceneRange | null | undefined;
      if (next !== undefined) return next;
      if (!range || !tr.docChanged) return range;
      if (isHistoryTransaction(tr) && changesOutside(tr, range, AN_UNDO_OR_REDO)) return null;
      return mappedScene(tr, range);
    },
  },
  filterTransaction(tr, state) {
    const range = sceneRange(state);
    return (
      !range || !tr.docChanged || isHistoryTransaction(tr) || !changesOutside(tr, range, AN_EDIT)
    );
  },
  appendTransaction(_transactions, _before, state) {
    const range = sceneRange(state);
    if (!range) return null;
    const { selection } = state;
    const anchor = clampText(selection.anchor, range);
    const head = clampText(selection.head, range);
    if (anchor === selection.anchor && head === selection.head) return null;
    return state.tr.setSelection(TextSelection.create(state.doc, anchor, head));
  },
  props: {
    handleKeyDown: keydownHandler({ [SELECT_ALL.key]: selectScene }),
    handleClick: clearEmptySceneSelection,
    handleDoubleClick: clearEmptySceneSelection,
    handleTripleClick: clearEmptySceneSelection,
  },
});

export function sceneFocusControl(
  bar: HTMLElement,
  projection: Projection,
  showScript: () => void,
): Plugin {
  const control = button("bar-icon scene-focus");
  control.innerHTML = icon("scene", 16);
  control.setAttribute("aria-label", "Scene focus");
  bar.append(control);
  return new Plugin({
    view(view) {
      const show = () => {
        const active = !!sceneRange(view.state);
        control.disabled = !active && projection.sceneAt(view.state.selection.head) < 0;
        const pressed = String(active);
        if (control.getAttribute("aria-pressed") !== pressed) {
          control.setAttribute("aria-pressed", pressed);
          control.title = active ? "Show the full script" : "Focus the scene at the caret";
        }
      };
      const listeners = new AbortController();
      const { signal } = listeners;
      control.addEventListener("mousedown", (event) => event.preventDefault(), { signal });
      control.addEventListener(
        "click",
        () => {
          showScript();
          view.focus();
          toggleSceneFocus(view.state, view.dispatch);
        },
        { signal },
      );
      show();
      return {
        update(next, previous) {
          if (
            next.state.doc !== previous.doc ||
            !next.state.selection.eq(previous.selection) ||
            sceneRange(next.state) !== sceneRange(previous)
          ) {
            show();
          }
        },
        destroy: () => listeners.abort(),
      };
    },
  });
}
