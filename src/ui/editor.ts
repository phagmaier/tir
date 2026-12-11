import { baseKeymap } from "prosemirror-commands";
import { keymap } from "prosemirror-keymap";
import type { Node, NodeType } from "prosemirror-model";
import { EditorState, Plugin, TextSelection } from "prosemirror-state";
import { EditorView, type NodeView, type ViewMutationRecord } from "prosemirror-view";
import { DUAL_FORMATS, ELEMENT_FORMATS, FONT_SIZE_PT, PAGE } from "../core/format.ts";
import type { Element } from "../core/model.ts";
import { autocomplete, placePopup, popupOf } from "./autocomplete.ts";
import { clipboard, deleteAcross } from "./clipboard.ts";
import { screenplayKeys, undoKeys } from "./command-records.ts";
import { elementTypeOf, schema, toDocument } from "./editor-model.ts";
import { find } from "./find.ts";
import {
  type Block,
  PITCH_PX,
  Projection,
  PX_PER_INCH,
  ROW_PX,
  SHEET_PX,
  sameBlock,
} from "./projection.ts";
import { sceneFocus, sceneRange } from "./scene-focus.ts";
import { SheetLayer } from "./sheets.ts";
import { spelling, spellingMenu } from "./spelling.ts";
import { placeSpellingMenu } from "./spelling-menu.ts";
import { undoHistory } from "./undo.ts";

/**
 * Where dual dialogue's columns divide the page: halfway across the gutter
 * between them. Each column's paragraphs stay on their side, so a click in
 * one column never lands in the other's paragraph.
 */
const DUAL_SPLIT_IN = (DUAL_FORMATS.left.dialogue.right + DUAL_FORMATS.right.dialogue.left) / 2;

/** The block each paragraph was last set to. */
const written = new WeakMap<HTMLElement, Block | null>();

/**
 * Places an element's paragraph: the space above and below it, its first
 * line's indent, and its column in dual dialogue.
 */
function setBlock(dom: HTMLElement, block: Block | undefined): void {
  const was = written.get(dom);
  if (!block) {
    if (was !== null) {
      dom.hidden = true;
      written.set(dom, null);
    }
    return;
  }
  if (was === null) dom.hidden = false;
  if (was && sameBlock(was, block)) return;
  written.set(dom, block);
  const { gapPx, xIn, column, belowPx } = block;
  // A negative gap sets a column beside the one before it (dual dialogue).
  let css = `${gapPx < 0 ? "margin" : "padding"}-top: ${gapPx}px; `;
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

/**
 * An element's paragraph, styled from the projection as ProseMirror draws it.
 * Where the element calls for capitals, CSS shows them (`caps`): the text
 * stays as typed, and the projection marks the characters CSS must leave
 * alone, whose capitals are longer.
 */
class ElementView implements NodeView {
  readonly dom: HTMLElement;
  readonly contentDOM: HTMLElement;
  private readonly type: NodeType;
  private readonly block: () => Block | undefined;
  private caps = false;

  constructor(node: Node, block: () => Block | undefined) {
    this.type = node.type;
    this.block = block;
    this.dom = this.contentDOM = document.createElement("p");
    this.style(node);
  }

  update(node: Node): boolean {
    if (node.type !== this.type) return false;
    this.style(node);
    return true;
  }

  // The editor sets the paragraph's style and class itself.
  ignoreMutation(mutation: ViewMutationRecord): boolean {
    return mutation.type === "attributes" && mutation.target === this.dom;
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

/**
 * The element ProseMirror makes editable, refusing touch listeners. WebKitGTK
 * maintains touch-event regions for every layer of a page that has touch
 * listeners, walking the whole script after each keystroke to do so
 * (findings, "Editor"). ProseMirror's touch handlers only adjust touch-screen
 * selection.
 */
function editableRoot(): HTMLElement {
  const dom = document.createElement("div");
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

/**
 * Applies plain typing and deleting to the document directly, so WebKit
 * neither edits the DOM itself, laying the script out to do so, nor works out
 * its editing state for that edit (findings, "Editor"). The browser still
 * decides what a deletion removes. Over a selection across elements, typing
 * and deleting remove what Cut removes (`clipboard.ts`); ProseMirror's own
 * key handling usually takes typing there first. Composed input (dead
 * keys, the Compose key), other edits across elements and other kinds of
 * input stay native.
 */
function directInput(view: EditorView, event: InputEvent): boolean {
  const typing = event.inputType === "insertText";
  const deleting = event.inputType.startsWith("delete") && event.inputType !== "deleteByCut";
  if (event.isComposing || (!typing && !deleting)) return false;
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
  const text = typing ? (event.data ?? "") : "";
  if (from > to || (typing ? !text : from === to)) return false;
  if (!$from.sameParent(doc.resolve(to)) || !$from.parent.isTextblock) {
    // Typing or deleting replaces the selection, which crosses elements.
    if (selection.empty) return false;
    const done = typing
      ? view.someProp("handleTextInput", (f) =>
          f(view, selection.from, selection.to, text, () => view.state.tr.insertText(text)),
        )
      : deleteAcross(view.state, view.dispatch);
    if (!done) return false;
    event.preventDefault();
    return true;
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

/**
 * Up and Down across a page gap inside an element, which WebKit gets wrong:
 * the gap is a block inside the paragraph, so Down lands at the start of the
 * next page's line and Up skips the line above the gap (findings, "Editor").
 * They go to the engine's line beyond the gap at the caret's place across,
 * extending the selection with Shift, as everywhere else.
 */
function crossPageGap(view: EditorView, event: KeyboardEvent, projection: Projection): boolean {
  const down = event.key === "ArrowDown";
  if (!down && event.key !== "ArrowUp") return false;
  if (event.ctrlKey || event.altKey || event.metaKey || view.composing) return false;
  // An open suggestion menu owns the unmodified arrows.
  if (popupOf(view.state) || (!event.shiftKey && spellingMenu(view.state))) return false;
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

/** Pixels at the window's top, left and bottom that fixed bars cover over the scrolling document. */
export interface Covered {
  readonly top: number;
  readonly left: number;
  readonly bottom: number;
}

export interface EditorOptions {
  /**
   * View plugins for interface parts that follow the editor, such as the
   * element toolbar and the scene sidebar, given the projection, which is
   * up to date whenever they update, the page's zoom, and the scaled script
   * container for layers outside the editable root.
   */
  readonly plugins?: (
    projection: Projection,
    zoom: () => number,
    script: HTMLElement,
  ) => readonly Plugin[];
  /** The page's scale at first; 1 by default. */
  readonly zoom?: number;
  readonly topOverlay?: () => number;
}

/** The editor, with what the window's settings change in it. */
export interface Editor {
  readonly view: EditorView;
  /**
   * Shows `elements` in place of the script, with the caret at its start
   * and an undo history and autocomplete of its own: undo never reaches
   * the script it replaced.
   */
  open(elements: readonly Element[]): void;
  /**
   * Shows the page at `zoom`, keeping the caret's line where it is in the
   * window, or the window's middle when the caret is out of sight.
   */
  setZoom(zoom: number): void;
  /** What fixed bars cover: scrolling the caret into view keeps clear of it. */
  setCovered(covered: Covered): void;
}

const statePlugins = [
  ...undoHistory,
  sceneFocus,
  // Before the screenplay's keys: the popup's Enter, Tab and arrows win while it is open,
  // as the spelling menu's do.
  autocomplete,
  spelling,
  keymap(screenplayKeys),
  keymap(undoKeys),
  keymap(baseKeymap),
  clipboard,
  find,
];

/**
 * The editor's state for `elements`: a document with its own undo history
 * and autocomplete tally, and the caret at its start.
 */
export function scriptState(elements: readonly Element[]): EditorState {
  return EditorState.create({ schema, doc: toDocument(elements), plugins: statePlugins });
}

function caretBounds(view: EditorView) {
  const selection = document.getSelection();
  const node = selection?.focusNode;
  if (selection && node && view.dom.contains(node) && view.hasFocus()) {
    // At an engine line break the same document position can be the end
    // of one line or the start of the next. Use WebKit's actual endpoint.
    const range = selection.isCollapsed ? selection.getRangeAt(0) : document.createRange();
    if (!selection.isCollapsed) range.setStart(node, selection.focusOffset);
    const rect = range.getBoundingClientRect();
    if (rect.height > 0) return rect;
  }
  return view.coordsAtPos(view.state.selection.head);
}

function revealDelta(start: number, end: number, min: number, max: number): number {
  if (start < min) return start - min - 5;
  if (end >= max) return end - max + 5;
  return 0;
}

function revealAcross(view: EditorView, left: number): void {
  const caret = caretBounds(view);
  const dx = revealDelta(caret.left, caret.right, left, document.documentElement.clientWidth);
  if (dx) scrollBy(dx, 0);
}

function dragSelection(covered: () => Covered, topCover: () => number) {
  let interrupt: (() => void) | undefined;
  let keepClickSelection = false;
  const plugin = new Plugin({
    props: {
      handleClick: () => keepClickSelection,
      handleDoubleClick: () => keepClickSelection,
      handleTripleClick: () => keepClickSelection,
    },
    view(view) {
      let stopDrag: (() => void) | undefined;
      const start = (event: MouseEvent) => {
        if (event.button !== 0 || !view.editable) return;
        stopDrag?.();
        const { doc, selection } = view.state;
        const canScroll =
          event.detail === 1 &&
          event.defaultPrevented &&
          selection instanceof TextSelection &&
          (selection.empty || event.shiftKey);

        const { anchor } = selection;
        const listeners = new AbortController();
        const { signal } = listeners;
        let { clientX: x, clientY: y } = event;
        let furthestUp = y;
        let furthestDown = y;
        let seenX = scrollX;
        let seenY = scrollY;
        let frame = 0;
        let lastFrame = 0;
        let edgeScroll = false;
        let moved = false;
        let dragged = false;
        let cancelled = false;
        const stop = () => {
          listeners.abort();
          cancelAnimationFrame(frame);
          keepClickSelection = false;
          stopDrag = undefined;
          interrupt = undefined;
        };
        const freeze = () => {
          cancelled = true;
          cancelAnimationFrame(frame);
        };
        const cancel = () => {
          keepClickSelection = true;
          freeze();
        };
        const schedule = () => {
          if (!cancelled && !frame) frame = requestAnimationFrame(advance);
        };
        const isCurrent = () => doc === view.state.doc && view.hasFocus() && view.editable;
        const updateHead = (atEdge: boolean) => {
          const leftInDocument = scrollX;
          const topInDocument = scrollY;
          if (!atEdge && seenX === leftInDocument && seenY === topInDocument) return;
          seenX = leftInDocument;
          seenY = topInDocument;
          const { left, bottom } = covered();
          const { clientWidth, clientHeight } = document.documentElement;
          const rect = view.dom.getBoundingClientRect();
          const minX = Math.max(left, rect.left);
          const maxX = Math.min(clientWidth, rect.right) - 1;
          const minY = Math.max(topCover(), rect.top);
          const maxY = Math.min(clientHeight - bottom, rect.bottom) - 1;
          if (minX > maxX || minY > maxY) return;
          const hit = view.posAtCoords({
            left: Math.min(maxX, Math.max(minX, x)),
            top: Math.min(maxY, Math.max(minY, y)),
          });
          if (!hit) return;
          const current = view.state.selection;
          if (current.anchor === anchor && current.head === hit.pos) return;
          const next = TextSelection.between(doc.resolve(anchor), doc.resolve(hit.pos));
          if (next.eq(current)) return;
          keepClickSelection = true;
          view.dispatch(view.state.tr.setSelection(next).setMeta("pointer", true));
        };
        const advance = (now: number) => {
          frame = 0;
          if (!isCurrent()) {
            cancel();
            return;
          }
          const top = topCover();
          const { bottom: coveredBottom } = covered();
          const bottom = document.documentElement.clientHeight - coveredBottom - 1;
          const band = Math.min(32, (bottom - top) / 2);
          let pressure = 0;
          if (edgeScroll && band > 0) {
            if (y - furthestUp >= 3)
              pressure += Math.min(1, Math.max(0, (y - bottom + band) / band));
            if (furthestDown - y >= 3)
              pressure -= Math.min(1, Math.max(0, (top + band - y) / band));
          }
          const before = scrollY;
          if (pressure) {
            const elapsed = lastFrame ? Math.min(now - lastFrame, 32) : 16;
            const step = Math.max(1, Math.round(Math.abs(pressure) * 1.4 * elapsed));
            scrollBy(0, Math.sign(pressure) * step);
          }
          const scrolled = before !== scrollY;
          lastFrame = scrolled ? now : 0;
          updateHead(pressure !== 0 || (moved && keepClickSelection));
          moved = false;
          if (scrolled) schedule();
        };

        stopDrag = stop;
        interrupt = cancel;
        window.addEventListener(
          "mousemove",
          (move) => {
            if (!(move.buttons & 1)) stop();
            else if (cancelled) {
              move.preventDefault();
              move.stopPropagation();
            } else if (canScroll) {
              const distance = Math.max(
                Math.abs(move.clientX - event.clientX),
                Math.abs(move.clientY - event.clientY),
              );
              dragged ||= distance > 8;
              edgeScroll = dragged;
              moved = true;
              if (keepClickSelection) move.stopPropagation();
              x = move.clientX;
              y = move.clientY;
              furthestUp = Math.min(furthestUp, y);
              furthestDown = Math.max(furthestDown, y);
              schedule();
            }
          },
          { capture: true, signal },
        );
        if (canScroll) {
          window.addEventListener(
            "wheel",
            (wheel) => {
              if (cancelled || !isCurrent() || wheel.defaultPrevented || wheel.ctrlKey) return;
              edgeScroll = false;
              if (
                !wheel.cancelable ||
                !(wheel.target instanceof window.Node) ||
                !view.dom.contains(wheel.target)
              )
                return;
              wheel.preventDefault();
              const unit = wheel.deltaMode;
              if (unit === WheelEvent.DOM_DELTA_PIXEL) {
                scrollBy(wheel.deltaX, wheel.deltaY);
              } else if (unit === WheelEvent.DOM_DELTA_PAGE) {
                const { clientWidth, clientHeight } = document.documentElement;
                scrollBy(wheel.deltaX * clientWidth, wheel.deltaY * clientHeight);
              } else {
                scrollBy(wheel.deltaX * ROW_PX, wheel.deltaY * ROW_PX);
              }
              schedule();
            },
            { passive: false, signal },
          );
          window.addEventListener("scroll", schedule, { passive: true, signal });
        }
        window.addEventListener(
          "mouseup",
          (up) => {
            if (up.button !== 0) return;
            if (canScroll && !cancelled && isCurrent()) updateHead(moved && keepClickSelection);
            freeze();
          },
          { capture: true, signal },
        );
        window.addEventListener(
          "mouseup",
          (up) => {
            if (up.button === 0) stop();
          },
          { signal },
        );
        window.addEventListener("pointercancel", cancel, { signal });
        window.addEventListener("blur", cancel, { signal });
        view.dom.addEventListener("blur", cancel, { signal });
        window.addEventListener("dragstart", stop, { capture: true, signal });
        window.addEventListener(
          "keydown",
          (key) => {
            if (key.key === "Escape") cancel();
          },
          { capture: true, signal },
        );
      };
      view.dom.addEventListener("mousedown", start);
      return {
        destroy() {
          stopDrag?.();
          view.dom.removeEventListener("mousedown", start);
        },
      };
    },
  });
  return { plugin, cancel: () => interrupt?.() };
}

/**
 * Mounts the editor, over its sheets of paper, at the end of `place`.
 *
 * The zoom scales the script, sheets included, with a transform from its top
 * left corner, so WebKit lays it out as at 100% and every line stays where
 * the engine puts it at any zoom; CSS `zoom` drifts from the engine at
 * scales whose rows are not whole pixels (findings, "Editor"). A transform
 * leaves the script's own box unscaled, so the frame around it takes the
 * scaled size, keeping the page centred and the document's height right.
 */
export function mountEditor(
  place: HTMLElement,
  elements: readonly Element[],
  { plugins = () => [], zoom: initialZoom = 1, topOverlay }: EditorOptions = {},
): Editor {
  const state = scriptState(elements);
  const projection = new Projection(state.doc);
  let zoom = initialZoom;
  let covered: Covered = { top: 0, left: 0, bottom: 0 };
  const topCover = () => covered.top || (topOverlay?.() ?? 0);
  const drag = dragSelection(() => covered, topCover);
  const script = document.createElement("div");
  script.className = "script";
  script.style.cssText = `--paper-width: ${PAGE.widthIn}in; --paper-height: ${SHEET_PX}px; --row-height: ${ROW_PX}px; --font-size: ${FONT_SIZE_PT}pt; --dual-divider: ${DUAL_SPLIT_IN}in`;
  const sheets = new SheetLayer();
  sheets.update(projection.sheets);
  const root = editableRoot();
  // The sheets come first: prosemirror.css positions the editor, so its text
  // paints over them.
  script.append(sheets.dom, root);
  const frame = document.createElement("div");
  frame.className = "script-frame";
  frame.append(script);
  place.append(frame);
  let framed = "";
  // The frame's size follows the zoom and the page count.
  const sizeFrame = () => {
    const css = `width: ${PAGE.widthIn * PX_PER_INCH * zoom}px; height: ${projection.displayHeightPx * zoom}px`;
    if (css !== framed) frame.style.cssText = framed = css;
  };
  // No transform at 100%: a transformed element is a layer of its own.
  const scale = () => {
    script.style.transform = zoom === 1 ? "" : `scale(${zoom})`;
    sizeFrame();
  };
  scale();
  // Sets each paragraph to its element's block where it holds another.
  // ProseMirror may draw an element in the paragraph that showed an equal
  // element elsewhere, without its node view knowing (findings, "Editor"),
  // so every paragraph is checked once ProseMirror has drawn; most are as
  // they were.
  const restyleAll = (view: EditorView) => {
    let index = 0;
    for (let dom = view.dom.firstElementChild; dom; dom = dom.nextElementSibling) {
      const block = projection.visibleBlock(index++);
      if (dom instanceof HTMLElement) setBlock(dom, block);
    }
  };
  let restylePending = false;
  const finishRestyles = (view: EditorView) => {
    if (!restylePending) return;
    restylePending = false;
    restyleAll(view);
  };
  const revealSelection = (view: EditorView) => {
    finishRestyles(view);
    const caret = caretBounds(view);
    const { clientWidth, clientHeight } = document.documentElement;
    const dx = revealDelta(caret.left, caret.right, covered.left, clientWidth);
    const dy = revealDelta(caret.top, caret.bottom, topCover(), clientHeight - covered.bottom);
    if (dx || dy) scrollBy(dx, dy);
    return true;
  };
  const view = new EditorView(
    { mount: root },
    {
      state,
      plugins: [...plugins(projection, () => zoom, script), drag.plugin],
      attributes: () => ({
        class: "script-editor",
        "aria-label": "Script",
        role: "textbox",
        "aria-multiline": "true",
        // Suggestions show beside the script (`autocomplete.ts`); F6 leaves it for the bars (`desk.ts`).
        "aria-autocomplete": "list",
        "aria-keyshortcuts": "F6 Shift+F6",
        style: `min-height: ${projection.displayHeightPx}px`,
      }),
      handleScrollToSelection: revealSelection,
      decorations: () => projection.decorations,
      nodeViews: {
        element: (node, _view, getPos) =>
          new ElementView(node, () => projection.visibleBlock(projection.indexAt(getPos() ?? 0))),
      },
      handleDOMEvents: { beforeinput: directInput },
      handleKeyDown: (view, event) => crossPageGap(view, event, projection),
      dispatchTransaction(this: EditorView, transaction) {
        const { state: next, transactions } = this.state.applyTransaction(transaction);
        const changes = transactions.filter((tr) => tr.docChanged);
        const before = sceneRange(this.state);
        const scope = sceneRange(next);
        const relayout = changes.length > 0 || before !== scope;
        if (relayout || (transaction.selectionSet && !transaction.getMeta("pointer"))) {
          drag.cancel();
        }
        const pageBefore = projection.firstPage;
        const y = relayout && (before || scope) ? scrollY : 0;
        const restyles = changes.flatMap((tr) => projection.apply(tr));
        if (relayout) {
          projection.setScene(scope ? projection.indexAt(scope.from) : undefined);
          sheets.update(projection.displaySheets);
          sizeFrame();
        }
        // Restyle the paragraphs of unchanged nodes before ProseMirror redraws,
        // so WebKit lays the script out once: each layout that moves the rest
        // of the script costs time for every paragraph it moves (findings,
        // "Editor"). With several transactions, indices may have shifted.
        if (changes.length === 1 && !before && !scope) {
          for (const { index, before } of restyles) {
            const dom = before === undefined ? null : this.nodeDOM(before);
            const block = projection.block(index);
            if (dom instanceof HTMLElement && block) setBlock(dom, block);
          }
        }
        if (relayout && !changes.length) restyleAll(this);
        restylePending = changes.length > 0;
        this.updateState(next);
        finishRestyles(this);
        let heading = before?.from;
        if (heading !== undefined && scope) {
          for (const tr of changes) heading = tr.mapping.map(heading, 1);
        }
        const switched = heading !== scope?.from || pageBefore !== projection.firstPage;
        const clamped =
          scope && !transaction.docChanged && !transaction.selection.eq(next.selection);
        if ((switched || clamped) && this.hasFocus()) this.focus();
        if (switched) {
          scrollTo(scrollX, y + (pageBefore - projection.firstPage) * PITCH_PX * zoom);
          revealSelection(this);
          placePopup(this);
          placeSpellingMenu(this);
        }
      },
    },
  );
  return {
    view,
    open(elements) {
      // Focus first: taking focus, WebKit may put back the selection the
      // editor had before focus left it, and scroll to it, as after a click
      // on a button; the new state's selection then replaces it, and the
      // scroll goes to the top last.
      view.focus();
      const next = scriptState(elements);
      // The projection follows transactions, and a new state comes with
      // none, so it is built afresh before the view, and the plugins'
      // views reading it, show the new document. A new state also makes
      // ProseMirror make those views again.
      projection.rebuild(next.doc);
      projection.setScene();
      sheets.update(projection.displaySheets);
      sizeFrame();
      view.updateState(next);
      restyleAll(view);
      scrollTo(0, 0);
    },
    setZoom(next) {
      if (next === zoom) return;
      drag.cancel();
      const top = frame.getBoundingClientRect().top;
      const caret = caretBounds(view);
      const { clientHeight, clientWidth } = document.documentElement;
      const floor = clientHeight - covered.bottom;
      const topInset = topCover();
      const seen = caret.top >= topInset && caret.bottom <= floor;
      const anchor = seen ? caret.top : (topInset + floor) / 2;
      const seenAcross = caret.left >= covered.left && caret.right < clientWidth;
      const was = zoom;
      zoom = next;
      scale();
      const ratio = next / was;
      let dy = (anchor - top) * (ratio - 1);
      if (seen) {
        const nextFloor = document.documentElement.clientHeight - covered.bottom;
        const scaledCaretBottom = anchor + (caret.bottom - caret.top) * ratio;
        dy += revealDelta(anchor, scaledCaretBottom, topInset, nextFloor);
      }
      scrollBy(0, dy);
      if (seen && seenAcross) revealAcross(view, covered.left);
      // The popup and the spelling menu keep the interface's size, so they follow the caret.
      placePopup(view);
      placeSpellingMenu(view);
    },
    setCovered(next) {
      const sidebarReturned = next.left > covered.left;
      covered = next;
      if (sidebarReturned && view.hasFocus()) revealAcross(view, next.left);
    },
  };
}
