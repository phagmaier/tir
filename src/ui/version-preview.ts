import type { EditorView } from "prosemirror-view";
import { type ReadResult, readDraft } from "../core/draft-file.ts";
import { PAGE } from "../core/format.ts";
import type { Script } from "../core/model.ts";
import type { ChosenVersion } from "./draft-menu.ts";
import { releaseEscape, takeEscape } from "./escape.ts";
import { pressed, SELECT_ALL } from "./key-records.ts";
import { errorMessage } from "./messages.ts";
import { readOnlyScript } from "./paper.ts";
import { GUTTER_PX } from "./projection.ts";
import { inOrBlankSpace, titlePrint } from "./title-page.ts";

export const COULD_NOT_SHOW = "Tir could not show this version";

export interface PreviewedVersion {
  readonly label: string;
  readonly script: Script;
}

export type ReadVersion = (listing: number, index: number) => Promise<string>;

export async function versionScript(
  read: ReadVersion,
  { listing, index }: ChosenVersion,
): Promise<ReadResult> {
  let text: string;
  try {
    text = await read(listing, index);
  } catch (error) {
    return { ok: false, error: errorMessage(error) };
  }
  return readDraft(text);
}

function required<T extends Element>(root: ParentNode, selector: string): T {
  const node = root.querySelector<T>(selector);
  if (!node) throw new Error(`Missing version preview element: ${selector}`);
  return node;
}

export class VersionPreview {
  private readonly root: HTMLElement;
  private readonly pages: HTMLElement;
  private readonly heading: HTMLElement;
  private readonly sheets: HTMLElement;
  private readonly backButton: HTMLButtonElement;
  private readonly focusScript: () => void;
  private readonly rememberPlace: () => () => void;
  private view: EditorView | null = null;
  private returnToPlace = () => {};

  constructor(
    root: HTMLElement,
    pages: HTMLElement,
    focusScript: () => void,
    rememberPlace: () => () => void,
  ) {
    this.root = root;
    this.pages = pages;
    this.focusScript = focusScript;
    this.rememberPlace = rememberPlace;
    this.heading = required(root, "#version-heading");
    this.sheets = required(root, ".version-pages");
    const layout = required<HTMLElement>(root, ".version-layout");
    layout.style.cssText = `--paper-width: ${PAGE.widthIn}in; --sheet-gap: ${GUTTER_PX}px`;
    this.backButton = required(document, "#back-to-script");
    this.backButton.addEventListener("click", () => this.back());
    root.addEventListener("keydown", (event) => {
      if (!this.view || !pressed(event, SELECT_ALL)) return;
      event.preventDefault();
      getSelection()?.selectAllChildren(this.view.dom);
    });
  }

  open({ label, script }: PreviewedVersion): void {
    const print = titlePrint();
    print.show(script.titlePage);
    const { frame, view } = readOnlyScript(script.elements);
    if (this.root.hidden) {
      this.returnToPlace = this.rememberPlace();
      this.pages.inert = true;
      this.root.hidden = false;
      document.documentElement.classList.add("version-shown");
      takeEscape(this.escaped);
    }
    this.view?.destroy();
    this.view = view;
    this.heading.textContent = label;
    this.sheets.replaceChildren(print.dom, frame);
    this.root.scrollTo(0, 0);
    getSelection()?.removeAllRanges();
  }

  close(): boolean {
    if (this.root.hidden) return false;
    releaseEscape(this.escaped);
    this.view?.destroy();
    this.view = null;
    this.sheets.replaceChildren();
    this.pages.inert = false;
    this.root.hidden = true;
    document.documentElement.classList.remove("version-shown");
    this.returnToPlace();
    return true;
  }

  focus(): boolean {
    if (this.root.hidden) return false;
    this.root.focus({ preventScroll: true });
    return true;
  }

  private back(): void {
    if (!this.close()) return;
    this.focusScript();
    this.returnToPlace();
  }

  private readonly escaped = (event: KeyboardEvent): boolean => {
    if (this.root.closest("[inert]")) return false;
    if (event.target !== this.backButton && !inOrBlankSpace(this.root, event.target)) return false;
    this.back();
    return true;
  };
}
