import type { EditorView } from "prosemirror-view";
import { PAGE } from "../core/format.ts";
import { type PageTurn, turnBy } from "./paging.ts";
import { PX_PER_INCH, ROW_PX } from "./projection.ts";
import { topBarCover } from "./top-bar.ts";

export interface Covered {
  readonly top: number;
  readonly left: number;
}

export interface Edges extends Covered {
  readonly floor: number;
}

interface Box {
  readonly left: number;
  readonly right: number;
  readonly top: number;
  readonly bottom: number;
}

const NOTHING_COVERED: Covered = { top: 0, left: 0 };
const REVEAL_MARGIN_PX = 5;
const EDIT_ROOM_ROWS = 4;
const EDIT_ROOM_LARGEST_SHARE = 1 / 4;

export const scriptOf = (view: EditorView) => view.dom.parentElement as HTMLElement;

export const scriptFrame = (view: EditorView) => scriptOf(view).parentElement as HTMLElement;

export function scriptFloor(): number {
  const bar = document.body.classList.contains("focus")
    ? null
    : document.getElementById("statusbar");
  return bar?.getBoundingClientRect().top ?? document.documentElement.clientHeight;
}

export function scriptCeiling(): number {
  const bar = document.getElementById("topbar");
  return bar ? topBarCover(bar) : 0;
}

export function scriptLeftEdge(): number {
  const sidebar = document.body.classList.contains("focus")
    ? null
    : document.getElementById("sidebar");
  return sidebar?.getBoundingClientRect().right ?? 0;
}

function horizontalOverflow(): number {
  const { scrollWidth, clientWidth } = document.documentElement;
  return scrollWidth - clientWidth;
}

export function outOfSightBy(start: number, end: number, min: number, max: number): number {
  if (start < min) return start - min - REVEAL_MARGIN_PX;
  if (end >= max) return end - max + REVEAL_MARGIN_PX;
  return 0;
}

function selectionInFocusedScript(view: EditorView) {
  const selection = document.getSelection();
  const node = selection?.focusNode;
  if (!selection || !node || !view.dom.contains(node) || !view.hasFocus()) return undefined;
  return { selection, node };
}

function headAsWebKitShowsIt(view: EditorView): Box | undefined {
  const shown = selectionInFocusedScript(view);
  if (!shown) return undefined;
  const { selection, node } = shown;
  const range = selection.isCollapsed ? selection.getRangeAt(0) : document.createRange();
  if (!selection.isCollapsed) range.setStart(node, selection.focusOffset);
  const box = range.getBoundingClientRect();
  return box.height > 0 ? box : undefined;
}

export function repaintCaretWhereItIs(view: EditorView): void {
  const shown = selectionInFocusedScript(view);
  if (!shown?.selection.isCollapsed || view.composing) return;
  const { selection, node } = shown;
  const { focusOffset: offset } = selection;
  selection.removeAllRanges();
  selection.collapse(node, offset);
}

function caretBox(view: EditorView): Box {
  return headAsWebKitShowsIt(view) ?? view.coordsAtPos(view.state.selection.head);
}

export class Viewport {
  private readonly frame: HTMLElement;
  private readonly script: HTMLElement;
  private readonly scriptHeightPx: () => number;
  private readonly topOverlay: () => number;
  private covered = NOTHING_COVERED;
  private scale: number;
  private framed = "";
  private zoomedTo = Number.NaN;

  constructor(
    frame: HTMLElement,
    script: HTMLElement,
    scriptHeightPx: () => number,
    zoom: number,
    topOverlay: () => number,
  ) {
    this.frame = frame;
    this.script = script;
    this.scriptHeightPx = scriptHeightPx;
    this.topOverlay = topOverlay;
    this.scale = zoom;
    this.applyScale();
  }

  get zoom(): number {
    return this.scale;
  }

  edges(): Edges {
    return { top: this.topEdge(), left: this.covered.left, floor: scriptFloor() };
  }

  sizeFrame(): void {
    const css = `width: ${PAGE.widthIn * PX_PER_INCH * this.scale}px; height: ${this.scriptHeightPx() * this.scale}px`;
    if (css !== this.framed) this.frame.style.cssText = this.framed = css;
  }

  revealCaret(view: EditorView): void {
    const caret = caretBox(view);
    const dy = outOfSightBy(caret.top, caret.bottom, this.topEdge(), scriptFloor());
    this.scrollToCaret(caret, dy);
  }

  revealCaretWithRoomBelow(view: EditorView): boolean {
    const caret = caretBox(view);
    const floor = scriptFloor();
    const room = Math.min(
      EDIT_ROOM_ROWS * ROW_PX * this.scale,
      (floor - this.covered.top) * EDIT_ROOM_LARGEST_SHARE,
    );
    const up = outOfSightBy(caret.top, caret.bottom, this.topEdge(), Infinity);
    const down = Math.max(0, Math.floor(caret.bottom + room - floor));
    return this.scrollToCaret(caret, up || down);
  }

  centreCaret(view: EditorView): boolean {
    const caret = caretBox(view);
    const middle = (this.covered.top + scriptFloor()) / 2;
    const dy = Math.max(-scrollY, Math.round((caret.top + caret.bottom) / 2 - middle));
    return this.scrollToCaret(caret, dy);
  }

  setCovered(next: Covered, view: EditorView, reason?: "undock"): void {
    const was = this.covered;
    const sidebarReturned = was.left === 0 && next.left > 0;
    const topBarGrew = was.top > 0 && next.top > was.top;
    this.covered = next;
    if ((sidebarReturned || reason === "undock") && view.hasFocus()) this.revealCaretAcross(view);
    if (topBarGrew) this.uncoverCaret(view, was.top);
  }

  rememberPlace(view: EditorView): () => void {
    const across = scrollX;
    const { top } = this.frame.getBoundingClientRect();
    const topEdge = this.covered.top;
    const scale = this.scale;
    const { shiftBy } = this.zoomAnchor(view, top);
    return () => {
      const shift = this.scale === scale ? 0 : shiftBy(this.scale / scale);
      scrollTo(across, scrollY + this.frame.getBoundingClientRect().top - top + shift);
      this.uncoverCaret(view, topEdge);
    };
  }

  shows(view: EditorView, pos: number): boolean {
    const { top, bottom } = view.coordsAtPos(pos);
    return bottom > this.topEdge() && top < scriptFloor();
  }

  seenFrom(): number {
    return (this.topEdge() - this.frame.getBoundingClientRect().top) / this.scale;
  }

  pan(): number {
    const overflow = horizontalOverflow();
    return overflow > 0 ? Math.round((Math.min(scrollX, overflow) / overflow) * 1e4) / 1e4 : 0;
  }

  showFrom(px: number, pan: number, edge = this.topEdge()): void {
    const down = this.frame.getBoundingClientRect().top + px * this.scale - edge;
    scrollTo(Math.round(pan * Math.max(0, horizontalOverflow())), scrollY + down);
  }

  turnPage(turn: PageTurn, count: number): void {
    const firstTop = this.frame.getBoundingClientRect().top;
    const down = turnBy(turn, {
      count,
      zoom: this.scale,
      firstTop,
      landing: firstTop + scrollY,
      ceiling: this.topEdge(),
      floor: scriptFloor(),
    });
    if (down) scrollBy(0, down);
  }

  private zoomAnchor(view: EditorView, top: number) {
    const caret = caretBox(view);
    const floor = scriptFloor();
    const topEdge = this.topEdge();
    const seen = caret.top >= topEdge && caret.bottom <= floor;
    const anchor = seen ? caret.top : (topEdge + floor) / 2;
    const shiftBy = (ratio: number) => {
      const dy = (anchor - top) * (ratio - 1);
      if (!seen) return dy;
      const scaledBottom = anchor + (caret.bottom - caret.top) * ratio;
      return dy + outOfSightBy(anchor, scaledBottom, this.topEdge(), scriptFloor());
    };
    const seenAcross =
      seen && caret.left >= this.covered.left && caret.right < document.documentElement.clientWidth;
    return { shiftBy, seenAcross };
  }

  zoomTo(next: number, view: EditorView): void {
    const top = this.frame.getBoundingClientRect().top;
    const { shiftBy, seenAcross } = this.zoomAnchor(view, top);
    const ratio = next / this.scale;
    this.scale = next;
    this.applyScale();
    const from = Math.abs(this.zoomedTo - scrollY) < 1 ? this.zoomedTo : scrollY;
    const to = from + shiftBy(ratio);
    scrollBy(0, Math.round(to) - scrollY);
    this.zoomedTo = to;
    if (seenAcross) this.revealCaretAcross(view);
  }

  private topEdge(): number {
    return this.covered.top || this.topOverlay();
  }

  private applyScale(): void {
    this.script.style.transform = this.scale === 1 ? "" : `scale(${this.scale})`;
    this.sizeFrame();
  }

  private scrollToCaret(caret: Box, dy: number): boolean {
    const dx = this.acrossBy(caret);
    if (!dx && !dy) return false;
    scrollBy(dx, dy);
    return true;
  }

  private revealCaretAcross(view: EditorView): void {
    const dx = this.acrossBy(caretBox(view));
    if (dx) scrollBy(dx, 0);
  }

  private uncoverCaret(view: EditorView, topEdgeBefore: number): void {
    const { top, bottom } = caretBox(view);
    const dy = top < topEdgeBefore ? 0 : outOfSightBy(top, bottom, this.covered.top, Infinity);
    if (dy) scrollBy(0, dy);
  }

  private acrossBy(caret: Box): number {
    const { clientWidth } = document.documentElement;
    return outOfSightBy(caret.left, caret.right, this.covered.left, clientWidth);
  }
}
