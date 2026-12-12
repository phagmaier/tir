import { baseKeymap } from "prosemirror-commands";
import { keymap } from "prosemirror-keymap";
import type { Node, NodeType } from "prosemirror-model";
import { EditorState, type Plugin, TextSelection, type Transaction } from "prosemirror-state";
import { EditorView, type NodeView, type ViewMutationRecord } from "prosemirror-view";
import { DUAL_FORMATS, ELEMENT_FORMATS, FONT_SIZE_PT, PAGE } from "../core/format.ts";
import type { Element } from "../core/model.ts";
import { autocomplete, placePopup, popupOf } from "./autocomplete.ts";
import { clipboard } from "./clipboard.ts";
import { deleteAcross } from "./clipping-edits.ts";
import { screenplayKeys, undoKeys } from "./command-records.ts";
import { el } from "./dom.ts";
import { dragSelection, isFromPointer } from "./drag-selection.ts";
import { elementTypeOf, schema, toDocument } from "./editor-model.ts";
import { find } from "./find.ts";
import { ariaKeyShortcuts, NEXT_REGION, PREVIOUS_REGION } from "./key-records.ts";
import { type Block, Projection, type Restyle, ROW_PX, SHEET_PX, sameBlock } from "./projection.ts";
import { type SceneRange, sceneFocus, sceneRange } from "./scene-focus.ts";
import { caretInText } from "./selection-reach.ts";
import { SheetLayer } from "./sheets.ts";
import { spelling, spellingMenu } from "./spelling.ts";
import { placeSpellingMenu } from "./spelling-menu.ts";
import { undoHistory } from "./undo.ts";
import { type Covered, Viewport } from "./viewport.ts";

const DUAL_SPLIT_IN = (DUAL_FORMATS.left.dialogue.right + DUAL_FORMATS.right.dialogue.left) / 2;

const lastBlockOf = new WeakMap<HTMLElement, Block | null>();

function setBlock(dom: HTMLElement, block: Block | undefined): void {
  const was = lastBlockOf.get(dom);
  if (!block) {
    if (was !== null) {
      dom.hidden = true;
      lastBlockOf.set(dom, null);
    }
    return;
  }
  if (was === null) dom.hidden = false;
  if (was && sameBlock(was, block)) return;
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

class Restyling {
  private readonly projection: Projection;
  private due = false;

  constructor(projection: Projection) {
    this.projection = projection;
  }

  everyParagraph(view: EditorView): void {
    let index = 0;
    for (let dom = view.dom.firstElementChild; dom; dom = dom.nextElementSibling) {
      const block = this.projection.visibleBlock(index++);
      if (dom instanceof HTMLElement) setBlock(dom, block);
    }
  }

  unchangedBeforeRedraw(view: EditorView, restyles: readonly Restyle[]): void {
    for (const { index, before } of restyles) {
      const dom = before === undefined ? null : view.nodeDOM(before);
      const block = this.projection.block(index);
      if (dom instanceof HTMLElement && block) setBlock(dom, block);
    }
  }

  markDue(due: boolean): void {
    this.due = due;
  }

  finishDue(view: EditorView): void {
    if (!this.due) return;
    this.due = false;
    this.everyParagraph(view);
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

function typedOverTheSelection(view: EditorView, text: string): boolean {
  const { from, to } = view.state.selection;
  return !!view.someProp("handleTextInput", (f) =>
    f(view, from, to, text, () => view.state.tr.insertText(text)),
  );
}

function preventedWhenDone(event: InputEvent, done: boolean): boolean {
  if (done) event.preventDefault();
  return done;
}

function directInput(view: EditorView, event: InputEvent): boolean {
  const typing = event.inputType === "insertText";
  const deleting = event.inputType.startsWith("delete") && event.inputType !== "deleteByCut";
  if (event.isComposing || (!typing && !deleting)) return false;
  const text = typing ? (event.data ?? "") : "";
  if (typing && !text) return false;
  const { selection } = view.state;
  let { from, to } = selection;
  const [range] = event.getTargetRanges();
  if (range) {
    from = view.posAtDOM(range.startContainer, range.startOffset);
    to = view.posAtDOM(range.endContainer, range.endOffset);
  } else if (deleting) {
    return false;
  }
  const { doc } = view.state;
  const $from = doc.resolve(from);
  if (from > to || (deleting && from === to)) return false;
  const withinOneElement = $from.sameParent(doc.resolve(to)) && $from.parent.isTextblock;
  if (!withinOneElement) {
    if (selection.empty) return false;
    return preventedWhenDone(
      event,
      typing ? typedOverTheSelection(view, text) : deleteAcross(view.state, view.dispatch),
    );
  }
  event.preventDefault();
  if (!typing) {
    view.dispatch(view.state.tr.delete(from, to).scrollIntoView());
    return true;
  }
  const insert = () => view.state.tr.insertText(text, from, to);
  if (!view.someProp("handleTextInput", (f) => f(view, from, to, text, insert))) {
    view.dispatch(insert().scrollIntoView());
  }
  return true;
}

const aSuggestionMenuOwnsTheArrows = (view: EditorView, event: KeyboardEvent) =>
  !!popupOf(view.state) || (!event.shiftKey && !!spellingMenu(view.state));

function arrowAcrossPageGap(
  view: EditorView,
  event: KeyboardEvent,
  projection: Projection,
): boolean {
  const down = event.key === "ArrowDown";
  if (!down && event.key !== "ArrowUp") return false;
  if (event.ctrlKey || event.altKey || event.metaKey || view.composing) return false;
  if (aSuggestionMenuOwnsTheArrows(view, event)) return false;
  const { selection } = view.state;
  if (!(selection instanceof TextSelection) || selection.$head.depth !== 1) return false;
  const { $head } = selection;
  const line = projection.lineAcrossGap($head.index(0), $head.parentOffset, down ? "down" : "up");
  if (!line) return false;
  const start = $head.start();
  const x = view.coordsAtPos($head.pos, $head.parentOffset === line.caretLineStart ? 1 : -1).left;
  const target = view.coordsAtPos(start + line.start, 1);
  const found = view.posAtCoords({ left: x, top: (target.top + target.bottom) / 2 });
  const pos = Math.min(Math.max(found?.pos ?? 0, start + line.start), start + line.end);
  const anchor = event.shiftKey ? selection.anchor : pos;
  view.dispatch(
    view.state.tr.setSelection(TextSelection.create(view.state.doc, anchor, pos)).scrollIntoView(),
  );
  return true;
}

export interface EditorOptions {
  readonly plugins?: (
    projection: Projection,
    zoom: () => number,
    script: HTMLElement,
  ) => readonly Plugin[];
  readonly zoom?: number;
  readonly topOverlay?: () => number;
}

export interface Editor {
  readonly view: EditorView;
  open(elements: readonly Element[]): void;
  setZoom(zoom: number): void;
  setCovered(covered: Covered): void;
}

const statePlugins = [
  ...undoHistory,
  caretInText,
  sceneFocus,
  autocomplete,
  spelling,
  keymap(screenplayKeys),
  keymap(undoKeys),
  keymap(baseKeymap),
  clipboard,
  find,
];

export function scriptState(elements: readonly Element[]): EditorState {
  return EditorState.create({ schema, doc: toDocument(elements), plugins: statePlugins });
}

function placePopups(view: EditorView): void {
  placePopup(view);
  placeSpellingMenu(view);
}

function anotherSceneShown(
  before: SceneRange | null,
  after: SceneRange | null,
  changes: readonly Transaction[],
): boolean {
  let heading = before?.from;
  if (heading !== undefined && after) {
    for (const tr of changes) heading = tr.mapping.map(heading, 1);
  }
  return heading !== after?.from;
}

const PAPER_STYLE = `--paper-width: ${PAGE.widthIn}in; --paper-height: ${SHEET_PX}px; --row-height: ${ROW_PX}px; --font-size: ${FONT_SIZE_PT}pt; --dual-divider: ${DUAL_SPLIT_IN}in`;

export function mountEditor(
  place: HTMLElement,
  elements: readonly Element[],
  { plugins = () => [], zoom = 1, topOverlay = () => 0 }: EditorOptions = {},
): Editor {
  const state = scriptState(elements);
  const projection = new Projection(state.doc);
  const restyling = new Restyling(projection);
  const script = el("div", "script");
  script.style.cssText = PAPER_STYLE;
  const sheets = new SheetLayer();
  sheets.update(projection.sheets);
  const root = rootRefusingTouchListeners();
  script.append(sheets.dom, root);
  const frame = el("div", "script-frame");
  frame.append(script);
  place.append(frame);
  const viewport = new Viewport(frame, script, () => projection.displayHeightPx, zoom, topOverlay);
  const drag = dragSelection(() => viewport.edges());

  const revealCaret = (view: EditorView) => {
    restyling.finishDue(view);
    viewport.revealCaret(view);
    return true;
  };

  const layOut = (scene: SceneRange | null) => {
    projection.setScene(scene ? projection.indexAt(scene.from) : undefined);
    sheets.update(projection.displaySheets);
    viewport.sizeFrame();
  };

  function dispatchTransaction(this: EditorView, transaction: Transaction): void {
    const { state: next, transactions } = this.state.applyTransaction(transaction);
    const changes = transactions.filter((tr) => tr.docChanged);
    const before = sceneRange(this.state);
    const after = sceneRange(next);
    const relayout = changes.length > 0 || before !== after;
    if (relayout || (transaction.selectionSet && !isFromPointer(transaction))) drag.cancel();
    const firstPageBefore = projection.firstPage;
    const scrolledTo = relayout && (before || after) ? scrollY : 0;
    const restyles = changes.flatMap((tr) => projection.apply(tr));
    if (relayout) layOut(after);
    const restylesIndexTheWholeScript = changes.length === 1 && !before && !after;
    if (restylesIndexTheWholeScript) restyling.unchangedBeforeRedraw(this, restyles);
    if (relayout && !changes.length) restyling.everyParagraph(this);
    restyling.markDue(changes.length > 0);
    this.updateState(next);
    restyling.finishDue(this);
    const switched =
      anotherSceneShown(before, after, changes) || firstPageBefore !== projection.firstPage;
    const clamped = after && !transaction.docChanged && !transaction.selection.eq(next.selection);
    if ((switched || clamped) && this.hasFocus()) this.focus();
    if (switched) {
      viewport.keepInPlace(scrolledTo, projection.firstPage - firstPageBefore);
      revealCaret(this);
      placePopups(this);
    }
  }

  const view = new EditorView(
    { mount: root },
    {
      state,
      plugins: [...plugins(projection, () => viewport.zoom, script), drag.plugin],
      attributes: () => ({
        class: "script-editor",
        "aria-label": "Script",
        role: "textbox",
        "aria-multiline": "true",
        "aria-autocomplete": "list",
        "aria-keyshortcuts": ariaKeyShortcuts(NEXT_REGION.key, PREVIOUS_REGION.key),
        style: `min-height: ${projection.displayHeightPx}px`,
      }),
      handleScrollToSelection: revealCaret,
      decorations: () => projection.decorations,
      nodeViews: {
        element: (node, _view, getPos) =>
          new ElementView(node, () => projection.visibleBlock(projection.indexAt(getPos() ?? 0))),
      },
      handleDOMEvents: { beforeinput: directInput },
      handleKeyDown: (view, event) => arrowAcrossPageGap(view, event, projection),
      dispatchTransaction,
    },
  );
  return {
    view,
    open(elements) {
      view.focus();
      const next = scriptState(elements);
      projection.rebuild(next.doc);
      layOut(null);
      view.updateState(next);
      restyling.everyParagraph(view);
      scrollTo(0, 0);
    },
    setZoom(next) {
      if (next === viewport.zoom) return;
      drag.cancel();
      viewport.zoomTo(next, view);
      placePopups(view);
    },
    setCovered(next) {
      viewport.setCovered(next, view);
    },
  };
}
