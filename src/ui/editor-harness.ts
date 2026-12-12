import type { Node } from "prosemirror-model";
import { type Command, EditorState, TextSelection, type Transaction } from "prosemirror-state";
import type { EditorView } from "prosemirror-view";
import type { Element } from "../core/model.ts";
import { scriptState } from "./editor.ts";
import { fromDocument } from "./editor-model.ts";

const CARET = "|";
const SELECTION_START = "{";
const SELECTION_END = "}";
const MARKERS = [CARET, SELECTION_START, SELECTION_END];

const PAST_THE_ZERO_HISTORY_READS_AS_NO_CHANGE_YET = 1_000_000;
let clock = PAST_THE_ZERO_HISTORY_READS_AS_NO_CHANGE_YET;

export function pause(ms: number): void {
  clock += ms;
}

export function stateOf(marked: readonly Element[]): EditorState {
  const markedAt: Record<string, number> = {};
  let pos = 0;
  const elements = marked.map((element) => {
    let text = "";
    for (const char of element.text) {
      if (MARKERS.includes(char)) markedAt[char] = pos + 1 + text.length;
      else text += char;
    }
    pos += text.length + 2;
    return { ...element, text };
  });
  const { doc, plugins } = scriptState(elements);
  const anchor = markedAt[CARET] ?? (markedAt[SELECTION_START] as number);
  const head = markedAt[CARET] ?? (markedAt[SELECTION_END] as number);
  return EditorState.create({ doc, selection: TextSelection.create(doc, anchor, head), plugins });
}

export const belowTheLastElement = (doc: Node): TextSelection =>
  TextSelection.create(doc, doc.content.size);

export const elementStart = (doc: Node, index: number): number => doc.resolve(0).posAtIndex(index);

export const textStart = (doc: Node, index: number): number => elementStart(doc, index) + 1;

export const betweenElementsBefore = (doc: Node, index: number): TextSelection =>
  TextSelection.create(doc, elementStart(doc, index));

export function show(state: EditorState): Element[] {
  const { from, to, empty } = state.selection;
  const markers: [number, string][] = empty
    ? [[from, CARET]]
    : [
        [to, SELECTION_END],
        [from, SELECTION_START],
      ];
  let pos = 0;
  return fromDocument(state.doc).map((element, i) => {
    let text = element.text;
    for (const [at, marker] of markers) {
      const offset = at - (pos + 1);
      if (offset >= 0 && offset <= text.length)
        text = text.slice(0, offset) + marker + text.slice(offset);
    }
    pos += state.doc.child(i).nodeSize;
    return { ...element, text };
  });
}

export function apply(state: EditorState, tr: Transaction): EditorState {
  return state.apply(tr.setTime(clock));
}

export function run(state: EditorState, command: Command): EditorState {
  let next = state;
  command(state, (tr) => {
    next = apply(next, tr);
  });
  return next;
}

const KEY_CODES: Record<string, number> = {
  Enter: 13,
  Tab: 9,
  Backspace: 8,
  Delete: 46,
  Escape: 27,
  ArrowUp: 38,
  ArrowDown: 40,
  "(": 57,
  ")": 48,
};

function keyEventAsWebKitGtkReportsIt(combo: string): KeyboardEvent {
  const parts = combo.split("-");
  const key = parts.pop() as string;
  const keyCode = KEY_CODES[key] ?? key.toUpperCase().charCodeAt(0);
  const typedWithShift = key === "(" || key === ")";
  const shiftKey = parts.includes("Shift") || typedWithShift;
  return {
    key: shiftKey && key === "Tab" ? "Unidentified" : key,
    keyCode,
    ctrlKey: parts.includes("Ctrl"),
    altKey: parts.includes("Alt"),
    shiftKey,
    metaKey: false,
  } as KeyboardEvent;
}

function viewOf(state: EditorState): EditorView {
  let current = state;
  const caretAtEdgeOfOneLeftToRightLine = (direction: "backward" | "forward") => {
    const { $head } = current.selection;
    return $head.parentOffset === (direction === "backward" ? 0 : $head.parent.content.size);
  };
  return {
    get state() {
      return current;
    },
    dispatch: (tr: Transaction) => {
      current = apply(current, tr);
    },
    endOfTextblock: caretAtEdgeOfOneLeftToRightLine,
  } as unknown as EditorView;
}

export function press(state: EditorState, combo: string): { state: EditorState; handled: boolean } {
  const view = viewOf(state);
  const event = keyEventAsWebKitGtkReportsIt(combo);
  const handled = state.plugins.some(
    (plugin) => !!plugin.props.handleKeyDown?.call(plugin, view, event),
  );
  return { state: view.state, handled };
}

export function clickWithoutMovingTheCaret(
  state: EditorState,
  pos: number,
  count: 1 | 2 | 3 = 1,
): EditorState {
  const view = viewOf(state);
  const event = { button: 0, detail: count } as MouseEvent;
  const handler =
    count === 1 ? "handleClick" : count === 2 ? "handleDoubleClick" : "handleTripleClick";
  state.plugins.some((plugin) => !!plugin.props[handler]?.call(plugin, view, pos, event));
  return view.state;
}

export function type(state: EditorState, text: string): EditorState {
  const { from, to } = state.selection;
  const view = viewOf(state);
  const insert = () => view.state.tr.insertText(text, from, to);
  const handled = state.plugins.some(
    (plugin) => !!plugin.props.handleTextInput?.call(plugin, view, from, to, text, insert),
  );
  if (!handled) view.dispatch(insert());
  return view.state;
}

export function typeEach(state: EditorState, text: string): EditorState {
  let next = state;
  for (const char of text) next = type(next, char);
  return next;
}
