import { baseKeymap } from "prosemirror-commands";
import { keydownHandler, keymap } from "prosemirror-keymap";
import type { Mark } from "prosemirror-model";
import {
  EditorState,
  type Plugin,
  type Selection,
  TextSelection,
  type Transaction,
} from "prosemirror-state";
import { EditorView } from "prosemirror-view";
import type { Annotations, Element } from "../core/model.ts";
import type { ScriptRange } from "../core/pdf-preflight.ts";
import type { Restored, ScriptPlace, TextPoint, View } from "../core/places.ts";
import type { ScriptMap, Spot } from "../core/script-map.ts";
import { type AnnotatedConfig, annotationList } from "./annotation-list.ts";
import { autocomplete, closeAutocomplete, placePopup } from "./autocomplete.ts";
import { detaching } from "./bookmarks.ts";
import { breakMarks } from "./break-marks.ts";
import { clipboard } from "./clipboard.ts";
import { deleteAcross } from "./clipping-edits.ts";
import { screenplayKeys, undoKeys } from "./command-records.ts";
import { heldEnterAddsNoMore, isFormatEdit } from "./commands.ts";
import { el } from "./dom.ts";
import { dragSelection, isFromPointer, windowScroller } from "./drag-selection.ts";
import { schema, toDocument } from "./editor-model.ts";
import { entering } from "./entering.ts";
import { find } from "./find.ts";
import { type Jump, jumpTo, type Stop, Stops, sameStop, selectInScript } from "./jump.ts";
import { ariaKeyShortcuts, GO_BACK, NEXT_REGION, PREVIOUS_REGION } from "./key-records.ts";
import { type Landing, landAgain, landing, landingIn } from "./landing.ts";
import type { PageTurn } from "./paging.ts";
import { paper, paperProps, setBlock, takeTheSelection } from "./paper.ts";
import {
  type Block,
  firstRowFrom,
  Projection,
  type Restyle,
  sameBlock,
  spotTop,
} from "./projection.ts";
import { caretInText } from "./selection-reach.ts";
import { closeSpellingMenu, spelling } from "./spelling.ts";
import { placeSpellingMenu } from "./spelling-menu.ts";
import { suggestionMenu } from "./suggestion-menu.ts";
import { undoHistory } from "./undo.ts";
import { type Covered, repaintCaretWhereItIs, Viewport } from "./viewport.ts";

class ScriptView extends EditorView {
  reading = false;

  override focus(): void {
    if (this.reading) {
      this.dom.focus({ preventScroll: true });
      takeTheSelection(this);
    }
    super.focus();
  }
}

export const isReading = (view: EditorView): boolean => view instanceof ScriptView && view.reading;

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
    inView: () => number | undefined,
  ) => readonly Plugin[];
  readonly zoom?: number;
  readonly topOverlay?: () => number;
  readonly viewRestored?: () => void;
  readonly annotations?: Annotations | undefined;
}

export interface Editor {
  readonly view: EditorView;
  readonly map: ScriptMap;
  readonly reading: boolean;
  setWritable(on: boolean): void;
  startReading(show: (reading: boolean) => void): void;
  stopReading(): void;
  open(elements: readonly Element[], place?: Restored | null, annotations?: Annotations): void;
  restore(place: Restored): void;
  place(): ScriptPlace;
  setZoom(zoom: number): void;
  setTypewriter(on: boolean): void;
  setCovered(covered: Covered, reason?: "undock"): void;
  rememberPlace(): () => void;
  select(range: ScriptRange): boolean;
  jumpToChange(element: number): void;
  takeChangeElement(): number | undefined;
  goBack(showScript?: () => void): void;
  turnPage(turn: PageTurn): void;
}

const statePlugins = [
  annotationList,
  detaching,
  ...undoHistory,
  caretInText,
  entering,
  autocomplete,
  spelling,
  landing,
  heldEnterAddsNoMore,
  keymap(screenplayKeys),
  keymap(undoKeys),
  keymap(baseKeymap),
  clipboard,
  find,
];

export function scriptState(elements: readonly Element[], annotations?: Annotations): EditorState {
  const config: AnnotatedConfig = {
    schema,
    doc: toDocument(elements, annotations),
    plugins: statePlugins,
    annotations: annotations?.list,
  };
  return EditorState.create(config);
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
const COMPOSITION_END_WAIT_MS = 250;

const changesTheScript = (tr: Transaction): boolean => tr.docChanged || tr.storedMarksSet;

interface Applied {
  readonly state: EditorState;
  readonly transactions: readonly Transaction[];
}

interface Reading {
  readonly selection: Selection;
  readonly marks: readonly Mark[] | null;
  readonly landed: Landing;
  readonly place: ScriptPlace;
  readonly seen: View | undefined;
  readonly seenEdge: number;
  readonly from: View | undefined;
  readonly show: (reading: boolean) => void;
}

const sameBlockOrNone = (a: Block | undefined, b: Block | undefined): boolean =>
  a === b || (!!a && !!b && sameBlock(a, b));

const sameView = (a: View | undefined, b: View | undefined): boolean =>
  a?.line.element === b?.line.element &&
  a?.line.offset === b?.line.offset &&
  a?.below === b?.below &&
  a?.pan === b?.pan;

function editsAtTheCaret(transactions: readonly Transaction[], changed: boolean): boolean {
  return (
    (changed && transactions.some((tr) => tr.scrolledIntoView)) || transactions.some(isFormatEdit)
  );
}

export function mountEditor(
  place: HTMLElement,
  elements: readonly Element[],
  {
    plugins = () => [],
    zoom = 1,
    topOverlay = () => 0,
    viewRestored = () => {},
    annotations,
  }: EditorOptions = {},
): Editor {
  const state = scriptState(elements, annotations);
  const projection = new Projection(state.doc);
  const restyling = new Restyling(projection);
  const { script, sheets, root } = paper(projection);
  const frame = el("div", "script-frame");
  frame.append(script);
  place.append(frame);
  const viewport = new Viewport(frame, script, () => projection.heightPx, zoom, topOverlay);
  let writable = true;
  let reading: Reading | null = null;
  let endingComposition = false;
  const writing = () => writable && !reading;
  const editable = () => !reading && (writable || endingComposition);
  const drag = dragSelection(
    windowScroller(() => viewport.edges()),
    () => view.editable || reading !== null,
  );
  let typewriter = false;
  let editingAtTheCaret = false;

  const revealCaret = (view: EditorView) => {
    restyling.finishDue(view);
    if (!editingAtTheCaret) viewport.revealCaret(view);
    return true;
  };

  const showEditedLine = (view: EditorView): boolean =>
    typewriter ? viewport.centreCaret(view) : viewport.revealCaretWithRoomBelow(view);

  const layOut = () => {
    sheets.update(projection.sheets);
    viewport.sizeFrame();
  };

  const stops = new Stops();

  const blockAt = (pos: number) => projection.block(projection.indexAt(pos));

  function dispatchTransaction(this: EditorView, transaction: Transaction): void {
    const applied = this.state.applyTransaction(transaction);
    if (writing() || !applied.transactions.some(changesTheScript)) {
      update(this, transaction, applied);
    }
  }

  function update(
    view: EditorView,
    transaction: Transaction,
    { state: next, transactions }: Applied,
  ): void {
    const changes = transactions.filter((tr) => tr.docChanged);
    const changed = changes.length > 0;
    if (changed || (transaction.selectionSet && !isFromPointer(transaction))) drag.cancel();
    const { head } = view.state.selection;
    const blockWas = blockAt(head);
    const restyles = changes.flatMap((tr) => projection.apply(tr));
    if (changed) layOut();
    const restylesIndexTheNewScript = changes.length === 1;
    if (restylesIndexTheNewScript) restyling.unchangedBeforeRedraw(view, restyles);
    restyling.due = changed;
    if (changed) stops.map(changes, next.doc);
    editingAtTheCaret = view.editable && view.hasFocus() && editsAtTheCaret(transactions, changed);
    try {
      view.updateState(next);
      restyling.finishDue(view);
      if (next.selection.head === head && !sameBlockOrNone(blockWas, blockAt(head)))
        repaintCaretWhereItIs(view);
      if (editingAtTheCaret && showEditedLine(view)) placePopups(view);
    } finally {
      editingAtTheCaret = false;
    }
  }

  const view = new ScriptView(
    { mount: root },
    {
      state,
      editable,
      plugins: [
        ...plugins(
          projection,
          () => viewport.zoom,
          script,
          jump,
          () => seenView()?.line.element,
        ),
        breakMarks(script, projection),
        drag.plugin,
      ],
      attributes: () => ({
        class: "script-editor",
        "aria-label": "Script",
        role: "textbox",
        "aria-multiline": "true",
        "aria-autocomplete": "list",
        "aria-keyshortcuts": ariaKeyShortcuts(NEXT_REGION.key, PREVIOUS_REGION.key),
        style: `min-height: ${projection.heightPx}px`,
        ...(reading ? { tabindex: "0", "aria-readonly": "true" } : {}),
      }),
      handleScrollToSelection: revealCaret,
      ...paperProps(projection),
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
    if (reading) return reading.place;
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
  const showAgain = (seen: View, edge: number) => {
    const line = projection.map.lineAt(seen.line.element, seen.line.offset);
    if (!line) return;
    viewport.showFrom(spotTop(line) - seen.below, seen.pan, edge);
    viewRestored();
  };
  const readingStop = (): Stop | undefined => {
    const seen = seenView();
    const line = seen && positionOf(seen.line);
    if (!seen || line === undefined) return undefined;
    const { $head } = view.state.selection;
    const atTheSelection = $head.parent.isTextblock && viewport.shows(view, $head.pos);
    return {
      caret: atTheSelection ? $head.pos : line,
      view: { line, below: seen.below, pan: seen.pan },
    };
  };
  const showEditability = () => {
    view.reading = reading !== null;
    view.setProps({ editable });
  };
  const endTheCompositionBeforeTakingTheScript = () => {
    if (endingComposition || !view.composing || !view.hasFocus()) return;
    endingComposition = true;
    const listening = new AbortController();
    const ended = () => {
      listening.abort();
      clearTimeout(waiting);
      endingComposition = false;
      showEditability();
    };
    view.dom.addEventListener("compositionend", ended, { signal: listening.signal });
    const waiting = setTimeout(ended, COMPOSITION_END_WAIT_MS);
    script.tabIndex = -1;
    script.focus({ preventScroll: true });
    script.removeAttribute("tabindex");
    view.dom.focus({ preventScroll: true });
  };
  const dropReading = () => {
    if (!reading) return;
    const { show } = reading;
    reading = null;
    showEditability();
    show(false);
  };
  const goBackKey = keydownHandler({
    [GO_BACK.key]: () => {
      goBack();
      return true;
    },
  });
  return {
    view,
    get map() {
      return projection.map;
    },
    get reading() {
      return reading !== null;
    },
    setWritable(on) {
      writable = on;
      if (!on) endTheCompositionBeforeTakingTheScript();
      showEditability();
    },
    startReading(show) {
      if (reading) return;
      closeAutocomplete(view.state, view.dispatch);
      closeSpellingMenu(view.state, view.dispatch);
      const { selection, storedMarks } = view.state;
      const entered = {
        selection,
        marks: storedMarks,
        landed: landingIn(view.state),
        place: currentPlace(),
        seen: seenView(),
        seenEdge: viewport.edges().top,
        show,
      };
      reading = { ...entered, from: undefined };
      showEditability();
      show(true);
      reading = { ...entered, from: seenView() };
    },
    stopReading() {
      if (!reading) return;
      const { selection, marks, landed, seen, seenEdge, from } = reading;
      const moved = !view.state.selection.eq(selection) || !sameView(seenView(), from);
      const stop = moved ? readingStop() : undefined;
      dropReading();
      const tr = landAgain(view.state.tr.setSelection(selection), landed);
      const entered = marks ? tr.setStoredMarks(marks) : tr;
      update(view, entered, view.state.applyTransaction(entered));
      if (seen) showAgain(seen, seenEdge);
      if (stop) stops.push(stop);
    },
    open(elements, place, annotations) {
      dropReading();
      opened++;
      heldView = undefined;
      stops.clear();
      view.focus();
      const next = scriptState(elements, annotations);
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
    setTypewriter(on) {
      typewriter = on;
      frame.classList.toggle("typewriter", on);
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
    jumpToChange(element) {
      const spot = projection.map.firstSpot(element);
      if (!spot) return;
      jump(spot);
      stops.change = { caret: view.state.selection.head };
    },
    takeChangeElement() {
      const change = stops.change;
      stops.change = undefined;
      return change && pointAt(change.caret).element;
    },
    goBack,
    turnPage(turn) {
      viewport.turnPage(turn, projection.map.pageCount);
    },
  };
}
