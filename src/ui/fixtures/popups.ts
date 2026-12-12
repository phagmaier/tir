import { type DirectEditorProps, EditorView } from "prosemirror-view";
import { afterEach, vi } from "vitest";

export interface PopupLayout {
  readonly coords: { readonly left: number; readonly top: number; readonly bottom: number };
  readonly script: { readonly left: number; readonly top: number; readonly width: number };
  readonly scriptAtFullSize: number;
  readonly frame: { readonly left: number; readonly top: number };
  readonly list: { readonly width: number; readonly height: number };
  readonly windowWidth: number;
  readonly windowHeight: number;
  readonly statusBarTop: number;
}

const LAYOUT: PopupLayout = {
  coords: { left: 300, top: 205, bottom: 221 },
  script: { left: 100, top: 50, width: 816 },
  scriptAtFullSize: 816,
  frame: { left: 10, top: 20 },
  list: { width: 200, height: 120 },
  windowWidth: 1000,
  windowHeight: 830,
  statusBarTop: 800,
};

let views: EditorView[] = [];

export function inLaidOutFrames(): void {
  afterEach(() => {
    for (const view of views) view.destroy();
    views = [];
    document.body.replaceChildren();
    document.body.removeAttribute("class");
    for (const side of ["clientWidth", "clientHeight"]) {
      Reflect.deleteProperty(document.documentElement, side);
    }
    vi.restoreAllMocks();
  });
}

function rect(left: number, top: number, width = 0, height = 0): DOMRect {
  return { left, top, width, height, right: left + width, bottom: top + height } as DOMRect;
}

export interface LaidOutFrame {
  readonly view: EditorView;
  readonly frame: HTMLElement;
  readonly script: HTMLElement;
  readonly list: HTMLElement;
  relayout(next: Partial<PopupLayout>): void;
}

export function laidOutFrame(
  props: DirectEditorProps,
  listId: string,
  layout: Partial<PopupLayout> = {},
): LaidOutFrame {
  const frame = document.createElement("div");
  const script = document.createElement("div");
  const statusBar = document.createElement("footer");
  statusBar.id = "statusbar";
  frame.append(script);
  document.body.append(frame, statusBar);
  let current: PopupLayout = { ...LAYOUT, ...layout };
  const view = new EditorView(script, props);
  views.push(view);
  const list = frame.querySelector(`#${listId}`) as HTMLElement;
  view.coordsAtPos = () => {
    const { left, top, bottom } = current.coords;
    return { left, right: left, top, bottom };
  };
  script.getBoundingClientRect = () =>
    rect(current.script.left, current.script.top, current.script.width);
  Object.defineProperty(script, "offsetWidth", { get: () => current.scriptAtFullSize });
  frame.getBoundingClientRect = () => rect(current.frame.left, current.frame.top);
  Object.defineProperty(list, "offsetWidth", { get: () => current.list.width });
  Object.defineProperty(list, "offsetHeight", { get: () => current.list.height });
  statusBar.getBoundingClientRect = () => rect(0, current.statusBarTop);
  Object.defineProperty(document.documentElement, "clientWidth", {
    get: () => current.windowWidth,
    configurable: true,
  });
  Object.defineProperty(document.documentElement, "clientHeight", {
    get: () => current.windowHeight,
    configurable: true,
  });
  return {
    view,
    frame,
    script,
    list,
    relayout(next) {
      current = { ...current, ...next };
    },
  };
}

export function press(view: EditorView, key: string): KeyboardEvent {
  const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true });
  view.dom.dispatchEvent(event);
  return event;
}

export const chosenOf = (list: HTMLElement) =>
  list.querySelector('[aria-selected="true"]') as HTMLElement;

export const placeOf = (element: HTMLElement) => [element.style.left, element.style.top];
