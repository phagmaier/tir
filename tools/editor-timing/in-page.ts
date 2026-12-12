import { TextSelection, type Transaction } from "prosemirror-state";
import type { EditorView } from "prosemirror-view";
import { ELEMENT_FORMATS, PAGE } from "../../src/core/format.ts";
import { layoutElement } from "../../src/core/layout.ts";
import { elementTypeOf } from "../../src/ui/editor-model.ts";
import { PX_PER_INCH, positionsOf, ROW_PX } from "../../src/ui/projection.ts";
import { handles } from "../page-handles.ts";

const PAUSE_MS = 1;
const MOST_ADDITIONS = 200;
const SHORT_WORD = " ab";
const LAST_ACTION_ON_PAGE_ONE = 16;
const HEADING_ON_THE_NEXT_PAGE = 19;
const LINE_FILLING_THE_COLUMN = `lamps lamps ${Array(10).fill("lamp").join(" ")}`;
const FOUR_FULL_LINES = Array(4).fill(LINE_FILLING_THE_COLUMN).join(" ");
const ALL_MARKED_WITHIN_MS = 10_000;
const MARKS_POLL_MS = 20;
const PAUSES_AFTER_MARKING_MS = 300;

export interface KeyTimes {
  readonly key: string;
  readonly pressed: number;
  laidOut: number;
  framed: number;
  blocked?: number;
}

export type Watch = "keys alone" | "blocked time too";
export type Effect = "typing" | "window key";

let recorded: KeyTimes[] = [];
let watching: Watch = "keys alone";
let savesFinished = 0;
let marking = "";

function wait(ms: number): Promise<void> {
  const { promise, resolve } = Promise.withResolvers<void>();
  setTimeout(resolve, ms);
  return promise;
}

function layOut({ dom }: EditorView): void {
  dom.getBoundingClientRect();
}

function watchMainThread(
  from: number,
  turnTook: (ms: number) => void,
  goesOn: (now: number) => boolean,
): void {
  const { port1, port2 } = new MessageChannel();
  let last = from;
  port1.onmessage = () => {
    const now = performance.now();
    turnTook(now - last);
    last = now;
    if (goesOn(now)) port2.postMessage(0);
  };
  port2.postMessage(0);
}

function recordBlockedTime(times: KeyTimes, withinMs: number): void {
  let blocked = 0;
  watchMainThread(
    times.pressed,
    (ms) => {
      if (ms > PAUSE_MS) blocked += ms;
    },
    (now) => {
      if (now - times.pressed < withinMs) return true;
      times.blocked = blocked;
      return false;
    },
  );
}

function afterNextFrame(act: () => void): void {
  requestAnimationFrame(() => setTimeout(act, 0));
}

export function timeKeys(effect: Effect, blockedWithinMs: number): void {
  const { view } = handles();
  let current: KeyTimes | undefined;
  const keyTookEffect = () => {
    if (!current || current.laidOut) return;
    const times = current;
    layOut(view);
    times.laidOut = performance.now();
    afterNextFrame(() => {
      times.framed = performance.now();
      recorded.push(times);
    });
  };
  const beforeEveryOtherListener = { capture: true };
  addEventListener(
    "keydown",
    ({ key }) => {
      current = { key, pressed: performance.now(), laidOut: 0, framed: 0 };
      if (watching === "blocked time too") recordBlockedTime(current, blockedWithinMs);
    },
    beforeEveryOtherListener,
  );
  const onceTheDeskHasActed = { capture: false };
  if (effect === "window key") addEventListener("keydown", keyTookEffect, onceTheDeskHasActed);
  else {
    new MutationObserver(keyTookEffect).observe(view.dom, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
    });
  }
}

export function startRecording(watch: Watch): void {
  recorded = [];
  watching = watch;
}

export function recordedTimes(): readonly KeyTimes[] {
  return recorded;
}

export function focusEditor(): void {
  handles().view.focus();
}

export function scriptText(): string {
  return handles().view.state.doc.textContent;
}

function textStart({ state }: EditorView, element: number): number {
  return (positionsOf(state.doc)[element] as number) + 1;
}

function withText(view: EditorView, element: number, text: string): Transaction {
  const start = textStart(view, element);
  const end = start + view.state.doc.child(element).content.size;
  const tr = view.state.tr.insertText(text, start, end);
  return tr.setSelection(TextSelection.create(tr.doc, start + text.length));
}

export function placeCaret(element: number, offset: number): void {
  const { view } = handles();
  const caret = TextSelection.create(view.state.doc, textStart(view, element) + offset);
  view.dispatch(view.state.tr.setSelection(caret));
}

export function showCaretInTheMiddle(): void {
  const { view } = handles();
  const { doc, tr } = view.state;
  const middle = textStart(view, doc.childCount >> 1);
  view.dispatch(tr.setSelection(TextSelection.create(doc, middle)).scrollIntoView());
}

export function fillLastLineSoOneLetterWraps(element: number): void {
  const { view } = handles();
  const node = view.state.doc.child(element);
  const type = elementTypeOf(node);
  const { width } = ELEMENT_FORMATS[type];
  const linesOf = (text: string) => layoutElement({ type, text }).lines;
  const oneLetterWraps = (text: string) => linesOf(`${text}x`).length > linesOf(text).length;
  let text = node.textContent.replace(/[.!?]$/, "");
  for (let added = 0; added < MOST_ADDITIONS && !oneLetterWraps(text); added++) {
    const last = linesOf(text).at(-1);
    const length = last ? last.end - last.start : 0;
    text += length + SHORT_WORD.length <= width ? SHORT_WORD : "b";
  }
  view.dispatch(withText(view, element, text));
}

export function fillPageOneSoOneLetterAddsAPage(): void {
  const { view } = handles();
  const filled = withText(view, LAST_ACTION_ON_PAGE_ONE, FOUR_FULL_LINES);
  view.dispatch(filled.setMeta("addToHistory", false).scrollIntoView());
}

export function startCueWithSuggestions(element: number): void {
  const { view } = handles();
  view.dispatch(withText(view, element, "M"));
}

export function suggestionsShown(): boolean {
  const list = document.querySelector<HTMLElement>(".completion:not(.spelling-menu)");
  return list !== null && !list.hidden;
}

export function countSaves(): void {
  const saved = document.querySelector(".saved") as HTMLElement;
  new MutationObserver(() => {
    if (saved.dataset.state === "saved") savesFinished++;
  }).observe(saved, { attributes: true, attributeFilter: ["data-state"] });
}

export function finishedSaves(): number {
  return savesFinished;
}

export function misspelledWords(): number {
  return document.querySelectorAll(".script-editor .misspelled").length;
}

function misspellEveryThe(view: EditorView): number {
  const { doc, tr } = view.state;
  const found: number[] = [];
  doc.descendants((node, pos) => {
    for (const { index } of node.text?.matchAll(/\bthe\b/g) ?? []) found.push(pos + index);
  });
  for (const at of found.reverse()) tr.insertText("teh", at, at + 3);
  view.dispatch(tr);
  return found.length;
}

export function howMarkingWent(): string {
  return marking;
}

export async function misspellEveryTheAndWaitForMarks(): Promise<void> {
  const { view } = handles();
  const misspelled = misspellEveryThe(view);
  layOut(view);
  const laidOut = performance.now();
  let longest = 0;
  let watched = true;
  watchMainThread(
    laidOut,
    (ms) => {
      longest = Math.max(longest, ms);
    },
    () => watched,
  );
  while (misspelledWords() < misspelled && performance.now() - laidOut < ALL_MARKED_WITHIN_MS) {
    await wait(MARKS_POLL_MS);
  }
  const took = performance.now() - laidOut;
  await wait(PAUSES_AFTER_MARKING_MS);
  watched = false;
  marking = `${misspelledWords()} squiggles in ${took.toFixed(0)} ms, longest pause ${longest.toFixed(0)} ms`;
}

export function pageOneActionText(): string {
  return handles().view.state.doc.child(LAST_ACTION_ON_PAGE_ONE).textContent;
}

export interface PageBoundary {
  readonly text: string;
  readonly caretAtItsEnd: boolean;
  readonly nativeCaret: boolean;
  readonly caretVisible: boolean;
  readonly indicator: string | null | undefined;
  readonly sheets: number;
  readonly nextHeadingAligned: boolean;
  readonly frameFits: boolean;
}

function nativeCaretAt(view: EditorView, position: number): boolean {
  const native = getSelection();
  return (
    document.activeElement === view.dom &&
    native !== null &&
    native.isCollapsed &&
    view.dom.contains(native.anchorNode) &&
    view.posAtDOM(native.anchorNode as Node, native.anchorOffset) === position
  );
}

function boxOf(name: string, element: Element | null | undefined): DOMRect {
  if (!element) throw new Error(`The page shows no ${name}.`);
  return element.getBoundingClientRect();
}

export function pageBoundary(nextHeadingSheet: number): PageBoundary {
  const { view, desk } = handles();
  const { zoom, focus } = desk.settings;
  const { head, $head } = view.state.selection;
  const text = pageOneActionText();
  const sheets = [...document.querySelectorAll(".sheets > .sheet")];
  const heading = boxOf("next heading", view.dom.children[HEADING_ON_THE_NEXT_PAGE]);
  const headingSheet = boxOf("sheet for the next heading", sheets[nextHeadingSheet]);
  const lastSheet = boxOf("last sheet", sheets.at(-1));
  const frame = boxOf("script frame", view.dom.closest(".script-frame"));
  const firstRowBottom = PAGE.topMarginIn * PX_PER_INCH + ROW_PX;
  const caret = view.coordsAtPos(head);
  const visibleFrom = focus ? 0 : boxOf("top bar", document.querySelector("#topbar")).bottom;
  return {
    text,
    caretAtItsEnd: $head.index(0) === LAST_ACTION_ON_PAGE_ONE && $head.parentOffset === text.length,
    nativeCaret: nativeCaretAt(view, head),
    caretVisible: caret.top >= visibleFrom - 1 && caret.bottom <= innerHeight + 1,
    indicator: document.querySelector("button.pg .pg-long")?.textContent,
    sheets: sheets.length,
    nextHeadingAligned: Math.abs(heading.bottom - headingSheet.top - zoom * firstRowBottom) < 1,
    frameFits: Math.abs(frame.bottom - lastSheet.bottom) < 1,
  };
}
