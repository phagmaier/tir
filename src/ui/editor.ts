import { baseKeymap } from "prosemirror-commands";
import { keydownHandler, keymap } from "prosemirror-keymap";
import type { Node, NodeType } from "prosemirror-model";
import { EditorState, type Plugin, TextSelection, type Transaction } from "prosemirror-state";
import { EditorView, type NodeView, type ViewMutationRecord } from "prosemirror-view";
import { DUAL_FORMATS, ELEMENT_FORMATS, FONT_SIZE_PT, PAGE } from "../core/format.ts";
import type { Element } from "../core/model.ts";
import type { ScriptRange } from "../core/pdf-preflight.ts";
import type { Restored, ScriptPlace, TextPoint, View } from "../core/places.ts";
import type { Spot } from "../core/script-map.ts";
import { autocomplete, placePopup } from "./autocomplete.ts";
import { clipboard } from "./clipboard.ts";
import { deleteAcross } from "./clipping-edits.ts";
import { screenplayKeys, undoKeys } from "./command-records.ts";
import { el } from "./dom.ts";
import { dragSelection, isFromPointer } from "./drag-selection.ts";
import { elementTypeOf, schema, toDocument } from "./editor-model.ts";
import { find } from "./find.ts";
import { type Jump, jumpTo, type Stop, Stops, sameStop, selectInScript } from "./jump.ts";
import { ariaKeyShortcuts, GO_BACK, NEXT_REGION, PREVIOUS_REGION } from "./key-records.ts";
import {
  type Block,
  firstRowFrom,
  Projection,
  type Restyle,
  ROW_PX,
  SHEET_PX,
  sameBlock,
  spotTop,
} from "./projection.ts";
import { caretInText } from "./selection-reach.ts";
import { SheetLayer } from "./sheets.ts";
import { spelling } from "./spelling.ts";
import { placeSpellingMenu } from "./spelling-menu.ts";
import { suggestionMenu } from "./suggestion-menu.ts";
import { undoHistory } from "./undo.ts";
import { type Covered, Viewport } from "./viewport.ts";

const DUAL_SPLIT_IN = (DUAL_FORMATS.left.dialogue.right + DUAL_FORMATS.right.dialogue.left) / 2;

const lastBlockOf = new WeakMap<HTMLElement, Block>();

function setBlock(dom: HTMLElement, block: Block | undefined): void {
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

class Restyling {
  private readonly projection: Projection;
  due = false;

  constructor(projection: Projection) {
    this.projection = projection;
  }

  everyParagraph(view: EditorView): void {
    let index = 0;
    for (let dom = view.dom.firstElementChild; dom; dom = dom.nextElementSibling) {
      const block = this.projection.block(index++);
      if (dom instanceof HTMLElement) setBlock(dom, block);
    }
  }

  unchangedBeforeRedraw(view: EditorView, restyles: readonly Restyle[]): void {
    for (const { index, before } of restyles) {
      const dom = before === undefined ? null : view.nodeDOM(before);
      const block = this.projection.block(index);
      if (dom instanceof HTMLElement) setBlock(dom, block);
    }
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

function arrowAcrossPageGap(
  view: EditorView,
  event: KeyboardEvent,
  projection: Projection,
): boolean {
  const down = event.key === "ArrowDown";
  if (!down && event.key !== "ArrowUp") return false;
  if (event.ctrlKey || event.altKey || event.metaKey || view.composing) return false;
  const menu = suggestionMenu(view.state);
  if (menu === "autocomplete" || (menu === "spelling" && !event.shiftKey)) return false;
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
    jump: Jump,
  ) => readonly Plugin[];
  readonly zoom?: number;
  readonly topOverlay?: () => number;
  readonly viewRestored?: () => void;
}

export interface Editor {
  readonly view: EditorView;
  open(elements: readonly Element[], place?: Restored | null): void;
  restore(place: Restored): void;
  place(): ScriptPlace;
  setZoom(zoom: number): void;
  setCovered(covered: Covered, reason?: "undock"): void;
  rememberPlace(): () => void;
  select(range: ScriptRange): boolean;
  goBack(showScript?: () => void): void;
}

const statePlugins = [
  ...undoHistory,
  caretInText,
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

export function scriptPlace({ doc, selection }: EditorState): Omit<ScriptPlace, "view"> {
  const texts = doc.children.map((node) => node.textContent);
  const { $head } = selection;
  const index = $head.index(0);
  if ($head.depth > 0) return { texts, caret: { element: index, offset: $head.parentOffset } };
  const element = Math.min(index, texts.length - 1);
  const offset = element < index ? (texts[element]?.length ?? 0) : 0;
  return { texts, caret: { element, offset } };
}

function placePopups(view: EditorView): void {
  placePopup(view);
  placeSpellingMenu(view);
}

const SEEN_WITHIN_PX = 1;

const PAPER_STYLE = `--paper-width: ${PAGE.widthIn}in; --paper-height: ${SHEET_PX}px; --row-height: ${ROW_PX}px; --font-size: ${FONT_SIZE_PT}pt; --dual-divider: ${DUAL_SPLIT_IN}in`;

export function mountEditor(
  place: HTMLElement,
  elements: readonly Element[],
  {
    plugins = () => [],
    zoom = 1,
    topOverlay = () => 0,
    viewRestored = () => {},
  }: EditorOptions = {},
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
  const viewport = new Viewport(frame, script, () => projection.heightPx, zoom, topOverlay);
  const drag = dragSelection(() => viewport.edges());

  const revealCaret = (view: EditorView) => {
    restyling.finishDue(view);
    viewport.revealCaret(view);
    return true;
  };

  const layOut = () => {
    sheets.update(projection.sheets);
    viewport.sizeFrame();
  };

  const stops = new Stops();

  function dispatchTransaction(this: EditorView, transaction: Transaction): void {
    const { state: next, transactions } = this.state.applyTransaction(transaction);
    const changes = transactions.filter((tr) => tr.docChanged);
    const changed = changes.length > 0;
    if (changed || (transaction.selectionSet && !isFromPointer(transaction))) drag.cancel();
    const restyles = changes.flatMap((tr) => projection.apply(tr));
    if (changed) layOut();
    const restylesIndexTheNewScript = changes.length === 1;
    if (restylesIndexTheNewScript) restyling.unchangedBeforeRedraw(this, restyles);
    restyling.due = changed;
    if (changed) stops.map(changes, next.doc);
    this.updateState(next);
    restyling.finishDue(this);
  }

  const view = new EditorView(
    { mount: root },
    {
      state,
      plugins: [...plugins(projection, () => viewport.zoom, script, jump), drag.plugin],
      attributes: () => ({
        class: "script-editor",
        "aria-label": "Script",
        role: "textbox",
        "aria-multiline": "true",
        "aria-autocomplete": "list",
        "aria-keyshortcuts": ariaKeyShortcuts(NEXT_REGION.key, PREVIOUS_REGION.key),
        style: `min-height: ${projection.heightPx}px`,
      }),
      handleScrollToSelection: revealCaret,
      decorations: () => projection.decorations,
      nodeViews: {
        element: (node, _view, getPos) =>
          new ElementView(node, () => projection.block(projection.indexAt(getPos() ?? 0))),
      },
      handleDOMEvents: { beforeinput: directInput },
      handleKeyDown: (view, event) =>
        arrowAcrossPageGap(view, event, projection) || goBackKey(view, event),
      dispatchTransaction,
    },
  );
  addEventListener("resize", () => requestAnimationFrame(() => placePopups(view)));
  const positionOf = ({ element, offset }: TextPoint) => {
    const start = projection.positionOf(element);
    const length = view.state.doc.maybeChild(element)?.content.size ?? -1;
    return start === undefined || offset > length ? undefined : start + 1 + offset;
  };
  const showCaret = ({ element, offset }: TextPoint) => {
    const spot = projection.map.firstSpot(element);
    if (spot) jumpTo(view, projection, { ...spot, offset }, viewport.zoom);
  };
  const restore = ({ caret, view: seen }: Restored) => {
    const pos = positionOf(caret);
    if (pos === undefined) return;
    const line = seen && projection.map.lineAt(seen.line.element, seen.line.offset);
    if (!seen || !line) {
      showCaret(caret);
      return;
    }
    view.focus();
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, pos)));
    viewport.showFrom(spotTop(line) - seen.below, seen.pan);
    viewRestored();
  };
  const seenView = (): View | undefined => {
    const top = viewport.seenFrom();
    const { page, row } = firstRowFrom(top - SEEN_WITHIN_PX / viewport.zoom);
    const line = projection.map.lineFrom(page, row);
    if (!line) return undefined;
    const below = spotTop(line) - top;
    return { line: { element: line.element, offset: line.offset }, below, pan: viewport.pan() };
  };
  const toKeep = (seen: View): View => ({ ...seen, below: Math.max(0, Math.round(seen.below)) });
  let opened = 0;
  let heldView: View | undefined;
  const currentPlace = (): ScriptPlace => {
    const seen = heldView ?? seenView();
    return { ...scriptPlace(view.state), ...(seen ? { view: toKeep(seen) } : {}) };
  };
  const stopHere = (): Stop | undefined => {
    const { caret } = scriptPlace(view.state);
    const seen = heldView ?? seenView();
    const at = positionOf(caret);
    if (at === undefined) return undefined;
    const line = seen && positionOf(seen.line);
    if (!seen || line === undefined) return { caret: at };
    return { caret: at, view: { line, below: seen.below, pan: seen.pan } };
  };
  const pointAt = (pos: number): TextPoint => {
    const $pos = view.state.doc.resolve(pos);
    return { element: $pos.index(0), offset: $pos.parentOffset };
  };
  function jump(spot: Spot): void {
    const before = stopHere();
    jumpTo(view, projection, spot, viewport.zoom);
    const after = stopHere();
    if (before && !(after && sameStop(before, after))) stops.push(before);
  }
  function goBack(showScript: () => void = () => {}): void {
    const stop = stops.pop();
    if (!stop) return;
    showScript();
    const { caret, view: seen } = stop;
    restore({
      caret: pointAt(caret),
      ...(seen ? { view: { line: pointAt(seen.line), below: seen.below, pan: seen.pan } } : {}),
    });
  }
  const goBackKey = keydownHandler({
    [GO_BACK.key]: () => {
      goBack();
      return true;
    },
  });
  return {
    view,
    open(elements, place) {
      opened++;
      heldView = undefined;
      stops.clear();
      view.focus();
      const next = scriptState(elements);
      projection.rebuild(next.doc);
      layOut();
      view.updateState(next);
      restyling.everyParagraph(view);
      scrollTo(0, 0);
      if (place) restore(place);
    },
    restore,
    place: currentPlace,
    setZoom(next) {
      if (next === viewport.zoom) return;
      drag.cancel();
      viewport.zoomTo(next, view);
      placePopups(view);
    },
    setCovered(next, reason) {
      viewport.setCovered(next, view, reason);
    },
    rememberPlace() {
      const returnToPlace = viewport.rememberPlace(view);
      const shown = opened;
      heldView = seenView();
      return () => {
        if (shown !== opened) return;
        heldView = undefined;
        returnToPlace();
      };
    },
    select: (range) => selectInScript(view, projection, range, viewport.zoom),
    goBack,
  };
}
