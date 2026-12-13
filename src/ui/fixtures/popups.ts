import { type DirectEditorProps, EditorView } from "prosemirror-view";
import { afterEach, vi } from "vitest";
import { pressKey } from "./keys.ts";
import { clearWindow, stubWindow } from "./window.ts";

export interface PopupLayout {
  readonly coords: { readonly left: number; readonly top: number; readonly bottom: number };
  readonly script: { readonly left: number; readonly top: number; readonly width: number };
  readonly scriptAtFullSize: number;
  readonly frame: { readonly left: number; readonly top: number };
  readonly list: { readonly width: number; readonly height: number };
  readonly topBarHeight: number;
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
  topBarHeight: 0,
  windowWidth: 1000,
  windowHeight: 830,
  statusBarTop: 800,
};

let views: EditorView[] = [];

export function inLaidOutFrames(): void {
  afterEach(() => {
    for (const view of views) view.destroy();
    views = [];
    clearWindow();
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
  let current: PopupLayout = { ...LAYOUT, ...layout };
  stubWindow(
    () => ({ width: current.windowWidth, height: current.windowHeight }),
    () => current.statusBarTop,
  );
  const topbar = document.createElement("header");
  topbar.id = "topbar";
  Object.defineProperty(topbar, "offsetHeight", { get: () => current.topBarHeight });
  document.body.append(topbar);
  const frame = document.createElement("div");
  const script = document.createElement("div");
  frame.append(script);
  document.body.append(frame);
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
  Object.defineProperty(list, "offsetHeight", {
    get: () => {
      const { height } = current.list;
      const limit = Number.parseFloat(list.style.maxHeight);
      return Number.isNaN(limit) ? height : Math.min(height, limit);
    },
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

export const press = (view: EditorView, key: string): KeyboardEvent => pressKey({ key }, view.dom);

export const chosenOf = (list: HTMLElement) =>
  list.querySelector('[aria-selected="true"]') as HTMLElement;

export const drawnRows = (list: HTMLElement): Element[] =>
  [...list.children].flatMap((part) =>
    part.getAttribute("role") === "presentation" ? [...part.children] : [part],
  );

export const placeOf = (element: HTMLElement) => [element.style.left, element.style.top];
