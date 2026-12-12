import type { Plugin } from "prosemirror-state";
import { afterEach, vi } from "vitest";
import type { Element } from "../../core/model.ts";
import { type Editor, type EditorOptions, mountEditor } from "../editor.ts";
import type { Projection } from "../projection.ts";
import type { Covered } from "../viewport.ts";
import { readNoSelectionBack } from "./selection.ts";

export const WINDOW = { width: 1000, height: 700 } as const;
export const BARS: Covered = { top: 40, left: 0 };
export const STATUS_BAR_HEIGHT = 30;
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
    document.body.replaceChildren();
    document.body.removeAttribute("class");
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    for (const side of ["clientWidth", "clientHeight"]) {
      Reflect.deleteProperty(document.documentElement, side);
    }
    scrollTo(0, 0);
  });
}

export interface MountedOptions {
  readonly zoom?: number;
  readonly topOverlay?: () => number;
  readonly plugins?: readonly Plugin[];
  readonly bars?: Covered;
  readonly clientHeight?: () => number;
}

export function laidOutEditor(elements: readonly Element[], options: MountedOptions = {}) {
  readSelectionBack = readNoSelectionBack();
  const scrolls: [number, number][] = [];
  vi.stubGlobal("scrollBy", (x: number, y: number) => {
    scrolls.push([x, y]);
    scrollTo(scrollX + x, scrollY + y);
  });
  const clientHeight = options.clientHeight ?? (() => WINDOW.height);
  Object.defineProperty(document.documentElement, "clientWidth", {
    configurable: true,
    get: () => WINDOW.width,
  });
  Object.defineProperty(document.documentElement, "clientHeight", {
    configurable: true,
    get: clientHeight,
  });
  const statusBar = document.createElement("footer");
  statusBar.id = "statusbar";
  statusBar.getBoundingClientRect = () =>
    new DOMRect(0, clientHeight() - STATUS_BAR_HEIGHT, WINDOW.width, STATUS_BAR_HEIGHT);
  document.body.append(statusBar);
  scrollTo(0, 0);
  let given: { projection: Projection; zoom: () => number; script: HTMLElement } | undefined;
  const editorOptions: EditorOptions = {
    plugins: (projection, zoom, script) => {
      given = { projection, zoom, script };
      return options.plugins ?? [];
    },
    ...(options.zoom === undefined ? {} : { zoom: options.zoom }),
    ...(options.topOverlay ? { topOverlay: options.topOverlay } : {}),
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
    paragraphs: () =>
      [...view.dom.children].map((paragraph) => [
        paragraph.getAttribute("style"),
        (paragraph as HTMLElement).hidden,
        paragraph.className,
      ]),
  };
}

export type LaidOutEditor = ReturnType<typeof laidOutEditor>;
