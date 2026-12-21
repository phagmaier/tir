import type { Plugin } from "prosemirror-state";
import { afterEach, vi } from "vitest";
import type { Element } from "../../core/model.ts";
import { type Editor, type EditorOptions, mountEditor } from "../editor.ts";
import type { Jump } from "../jump.ts";
import type { Projection } from "../projection.ts";
import type { Covered } from "../viewport.ts";
import { readNoSelectionBack } from "./selection.ts";
import { BARS, clearWindow, STATUS_BAR_HEIGHT, stubWindow, WINDOW } from "./window.ts";

export const FLOOR = WINDOW.height - STATUS_BAR_HEIGHT;

export interface Box {
  readonly left: number;
  readonly right: number;
  readonly top: number;
  readonly bottom: number;
}

export const caretAt = (left: number, top: number, height = 16): Box => ({
  left,
  right: left + 1,
  top,
  bottom: top + height,
});

export const IN_SIGHT = caretAt(400, 300);

let editors: Editor[] = [];
let readSelectionBack = () => {};

export function inMountedEditors(): void {
  afterEach(() => {
    readSelectionBack();
    for (const editor of editors) editor.view.destroy();
    editors = [];
    clearWindow();
    Reflect.deleteProperty(document.documentElement, "scrollWidth");
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    scrollTo(0, 0);
  });
}

export interface GivenToPlugins {
  readonly projection: Projection;
  readonly zoom: () => number;
  readonly script: HTMLElement;
  readonly jump: Jump;
  readonly inView: () => number | undefined;
}

export interface MountedOptions {
  readonly zoom?: number;
  readonly topOverlay?: () => number;
  readonly plugins?: readonly Plugin[] | ((given: GivenToPlugins) => readonly Plugin[]);
  readonly bars?: Covered;
  readonly clientHeight?: () => number;
  readonly clientWidth?: () => number;
  readonly viewRestored?: () => void;
}

export function laidOutEditor(elements: readonly Element[], options: MountedOptions = {}) {
  readSelectionBack = readNoSelectionBack();
  const scrolls: [number, number][] = [];
  vi.stubGlobal("scrollBy", (x: number, y: number) => {
    scrolls.push([x, y]);
    scrollTo(scrollX + x, scrollY + y);
  });
  const clientHeight = options.clientHeight ?? (() => WINDOW.height);
  const clientWidth = options.clientWidth ?? (() => WINDOW.width);
  stubWindow(() => ({ width: clientWidth(), height: clientHeight() }));
  scrollTo(0, 0);
  let given: GivenToPlugins | undefined;
  const { plugins = [] } = options;
  const editorOptions: EditorOptions = {
    plugins: (projection, zoom, script, jump, inView) => {
      given = { projection, zoom, script, jump, inView };
      return typeof plugins === "function" ? plugins(given) : plugins;
    },
    ...(options.zoom === undefined ? {} : { zoom: options.zoom }),
    ...(options.topOverlay ? { topOverlay: options.topOverlay } : {}),
    ...(options.viewRestored ? { viewRestored: options.viewRestored } : {}),
  };
  const editor = mountEditor(document.body, elements, editorOptions);
  editors.push(editor);
  if (!given) throw new Error("The editor did not ask for its plugins");
  const { projection, zoom, script } = given;
  editor.setCovered(options.bars ?? BARS);
  const { view } = editor;
  let caret = IN_SIGHT;
  view.coordsAtPos = () => caret;
  return {
    editor,
    view,
    projection,
    zoom,
    script,
    frame: script.parentElement as HTMLElement,
    scrolls,
    caretAt(box: Box) {
      caret = box;
    },
    frameAt(top: number) {
      (script.parentElement as HTMLElement).getBoundingClientRect = () => new DOMRect(0, top, 0, 0);
    },
    scrollsAsLaidOut(top: number, scrollWidth: () => number) {
      (script.parentElement as HTMLElement).getBoundingClientRect = () =>
        new DOMRect(-scrollX, top - scrollY, 0, 0);
      Object.defineProperty(document.documentElement, "scrollWidth", {
        configurable: true,
        get: scrollWidth,
      });
    },
    paragraphs: () =>
      [...view.dom.children].map((paragraph) => [
        paragraph.getAttribute("style"),
        paragraph.className,
      ]),
  };
}

export type LaidOutEditor = ReturnType<typeof laidOutEditor>;
