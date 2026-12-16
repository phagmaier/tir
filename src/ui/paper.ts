import type { Node, NodeType } from "prosemirror-model";
import { EditorState, type Transaction } from "prosemirror-state";
import {
  type DirectEditorProps,
  EditorView,
  type NodeView,
  type ViewMutationRecord,
} from "prosemirror-view";
import { DUAL_FORMATS, ELEMENT_FORMATS, FONT_SIZE_PT, PAGE } from "../core/format.ts";
import type { Element } from "../core/model.ts";
import { copying } from "./clipboard.ts";
import { el } from "./dom.ts";
import { boxScroller, dragSelection, isFromPointer } from "./drag-selection.ts";
import { elementTypeOf, schema, toDocument } from "./editor-model.ts";
import { type Block, Projection, PX_PER_INCH, ROW_PX, SHEET_PX, sameBlock } from "./projection.ts";
import { SheetLayer } from "./sheets.ts";

const DUAL_SPLIT_IN = (DUAL_FORMATS.left.dialogue.right + DUAL_FORMATS.right.dialogue.left) / 2;

const lastBlockOf = new WeakMap<HTMLElement, Block>();

export function setBlock(dom: HTMLElement, block: Block | undefined): void {
  const was = lastBlockOf.get(dom);
  if (!block || (was && sameBlock(was, block))) return;
  lastBlockOf.set(dom, block);
  const { gapPx, xIn, column, belowPx } = block;
  const besideThePreviousColumn = gapPx < 0;
  let css = `${besideThePreviousColumn ? "margin" : "padding"}-top: ${gapPx}px; `;
  if (column === "left") {
    css += `padding-left: ${xIn}in; width: ${DUAL_SPLIT_IN}in`;
  } else if (column === "right") {
    const inset = Math.round((xIn - DUAL_SPLIT_IN) * 1e6) / 1e6;
    css += `margin-left: ${DUAL_SPLIT_IN}in; padding-left: ${inset}in`;
  } else {
    css += `padding-left: ${xIn}in`;
  }
  if (belowPx) css += `; padding-bottom: ${belowPx}px`;
  dom.style.cssText = css;
}

const setByTheEditor = (mutation: ViewMutationRecord, dom: HTMLElement) =>
  mutation.type === "attributes" && mutation.target === dom;

class ElementView implements NodeView {
  readonly dom: HTMLElement;
  readonly contentDOM: HTMLElement;
  private readonly type: NodeType;
  private readonly block: () => Block | undefined;
  private caps = false;

  constructor(node: Node, block: () => Block | undefined) {
    this.type = node.type;
    this.block = block;
    this.dom = this.contentDOM = el("p");
    this.style(node);
  }

  update(node: Node): boolean {
    if (node.type !== this.type) return false;
    this.style(node);
    return true;
  }

  ignoreMutation(mutation: ViewMutationRecord): boolean {
    return setByTheEditor(mutation, this.dom);
  }

  private style(node: Node): void {
    const caps = ELEMENT_FORMATS[elementTypeOf(node)].capitals;
    if (caps !== this.caps) {
      this.caps = caps;
      this.dom.className = caps ? "caps" : "";
    }
    setBlock(this.dom, this.block());
  }
}

function rootRefusingTouchListeners(): HTMLElement {
  const dom = el("div");
  const listen = dom.addEventListener.bind(dom);
  dom.addEventListener = ((
    type: string,
    listener: EventListenerOrEventListenerObject,
    options?: boolean | AddEventListenerOptions,
  ) => {
    if (type !== "touchstart" && type !== "touchmove") listen(type, listener, options);
  }) as typeof dom.addEventListener;
  return dom;
}

const PAPER_STYLE = `--paper-width: ${PAGE.widthIn}in; --paper-height: ${SHEET_PX}px; --row-height: ${ROW_PX}px; --font-size: ${FONT_SIZE_PT}pt; --dual-divider: ${DUAL_SPLIT_IN}in`;

export interface Paper {
  readonly script: HTMLElement;
  readonly sheets: SheetLayer;
  readonly root: HTMLElement;
}

export function paper(projection: Projection): Paper {
  const script = el("div", "script");
  script.style.cssText = PAPER_STYLE;
  const sheets = new SheetLayer();
  sheets.update(projection.sheets);
  const root = rootRefusingTouchListeners();
  script.append(sheets.dom, root);
  return { script, sheets, root };
}

export function paperProps(
  projection: Projection,
): Pick<DirectEditorProps, "decorations" | "nodeViews"> {
  return {
    decorations: () => projection.decorations,
    nodeViews: {
      element: (node, _view, getPos) =>
        new ElementView(node, () => projection.block(projection.indexAt(getPos() ?? 0))),
    },
  };
}

export function takeTheSelection(view: EditorView): void {
  const selection = view.dom.ownerDocument.getSelection();
  if (!selection) return;
  const { dom } = view;
  if (dom.contains(selection.anchorNode) && dom.contains(selection.focusNode)) return;
  const { node, offset } = view.domAtPos(view.state.selection.head);
  selection.collapse(node, offset);
}

export interface ReadOnlyScript {
  readonly frame: HTMLElement;
  readonly view: EditorView;
}

export function readOnlyScript(
  elements: readonly Element[],
  scroller: HTMLElement,
): ReadOnlyScript {
  const drag = dragSelection(boxScroller(scroller), () => true);
  const state = EditorState.create({
    schema,
    doc: toDocument(elements),
    plugins: [copying, drag.plugin],
  });
  const projection = new Projection(state.doc);
  const { script, root } = paper(projection);
  const frame = el("div", "script-frame");
  frame.style.cssText = [
    `width: calc(${PAGE.widthIn * PX_PER_INCH}px * var(--desk-zoom, 1))`,
    `height: calc(${projection.heightPx}px * var(--desk-zoom, 1))`,
  ].join("; ");
  frame.append(script);
  const view = new EditorView(
    { mount: root },
    {
      state,
      editable: () => false,
      attributes: {
        class: "script-editor",
        "aria-label": "Recorded script",
        tabindex: "-1",
        style: `min-height: ${projection.heightPx}px`,
      },
      handleDOMEvents: {
        mousedown(view, press) {
          if (press.button === 0) takeTheSelection(view);
          return false;
        },
      },
      dispatchTransaction(this: EditorView, transaction: Transaction) {
        if (transaction.selectionSet && !isFromPointer(transaction)) drag.cancel();
        this.updateState(this.state.apply(transaction));
      },
      ...paperProps(projection),
    },
  );
  return { frame, view };
}
