import type { Node } from "prosemirror-model";
import type { EditorView } from "prosemirror-view";
import { capitals, ELEMENT_FORMATS } from "../core/format.ts";
import type { Element } from "../core/model.ts";
import type { Spot } from "../core/script-map.ts";
import {
  bookmarksIn,
  type DetachedBookmark,
  type PlacedBookmark,
  removeAnnotation,
} from "./bookmarks.ts";
import { afterNextPaint, button, el, icon } from "./dom.ts";
import { BOOKMARK, keyLabel } from "./key-records.ts";
import type { Projection } from "./projection.ts";
import { scrollByKey } from "./scroll-by-key.ts";

const BOOKMARKS_TRAVEL =
  "Bookmarks never print or export. Your backup and your other computers get them with the draft.";

const NO_BOOKMARKS = `No bookmarks in this draft. Put the caret on a word or select a passage, then press ${keyLabel(BOOKMARK.key)}.`;

const CONTEXT_BEFORE = 40;

export interface Excerpt {
  readonly before: string;
  readonly marked: string;
  readonly after: string;
}

export function excerpt({ type, text }: Element, from: number, to: number): Excerpt {
  const space = from > CONTEXT_BEFORE ? text.indexOf(" ", from - CONTEXT_BEFORE) : -1;
  const start = space >= 0 && space < from ? space + 1 : 0;
  const shown = ELEMENT_FORMATS[type].capitals ? capitals : (part: string) => part;
  return {
    before: `${start > 0 ? "…" : ""}${shown(text.slice(start, from))}`,
    marked: shown(text.slice(from, to)),
    after: shown(text.slice(to)),
  };
}

function placedRow(
  { id, element, from, to }: PlacedBookmark,
  projection: Projection,
): HTMLLIElement {
  const { map } = projection;
  const { before, marked, after } = excerpt(map.elements[element] as Element, from, to);
  const scene = map.sceneAt(element) + 1;
  const page = map.pageAt(element, from);
  const jump = button("bookmark-jump");
  const place = el("span", "bookmark-place");
  if (scene > 0) place.append(el("span", "", `Scene ${scene}`));
  place.append(el("span", "pg", `p. ${page}`));
  const text = el("span", "bookmark-text");
  text.append(before, el("strong", "", marked), after);
  jump.append(place, text);
  const where = scene > 0 ? `Scene ${scene}, page ${page}` : `Page ${page}`;
  jump.setAttribute("aria-label", `${where}: ${before}${marked}${after}`);
  return row(id, jump, `Remove the bookmark on “${marked}”`);
}

function detachedRow({ id, detached }: DetachedBookmark): HTMLLIElement {
  const body = el("div", "bookmark-detached");
  body.append(
    el("span", "bookmark-place", "Detached: its text was deleted"),
    el("span", "bookmark-text", detached),
  );
  return row(id, body, `Remove the detached bookmark on “${detached}”`);
}

function row(id: string, body: HTMLElement, removal: string): HTMLLIElement {
  const item = el("li", "bookmark");
  item.dataset.id = id;
  const remove = button("bookmark-remove");
  remove.innerHTML = icon("close", 16);
  remove.title = "Remove bookmark";
  remove.setAttribute("aria-label", removal);
  item.append(body, remove);
  return item;
}

const rowOf = (target: EventTarget | null): HTMLElement | null =>
  target instanceof Element ? target.closest<HTMLElement>(".bookmark") : null;

export class BookmarkList {
  readonly dom = el("div", "bookmarks");
  private readonly none = el("p", "scenes-none", NO_BOOKMARKS);
  private readonly list = el("ol", "bookmark-list");
  private readonly projection: Projection;
  private readonly editor: () => EditorView | undefined;
  private readonly trigger: HTMLButtonElement;
  private drawn: Node | null = null;
  private waiting = false;

  constructor(
    trigger: HTMLButtonElement,
    projection: Projection,
    goTo: (spot: Spot) => void,
    editor: () => EditorView | undefined,
  ) {
    this.trigger = trigger;
    this.projection = projection;
    this.editor = editor;
    this.dom.append(el("p", "bookmarks-note", BOOKMARKS_TRAVEL), this.none, this.list);
    this.list.addEventListener("pointerdown", (event) => {
      if (event.target instanceof Element && event.target.closest("button")) event.preventDefault();
    });
    this.list.addEventListener("click", (event) => {
      const id = rowOf(event.target)?.dataset.id;
      const pressed = event.target instanceof Element ? event.target.closest("button") : null;
      if (!id || !pressed) return;
      if (pressed.classList.contains("bookmark-remove")) this.remove(id);
      else this.jump(id, goTo);
    });
    this.dom.addEventListener("keydown", (event) => scrollByKey(this.list, event));
  }

  private jump(id: string, goTo: (spot: Spot) => void): void {
    const view = this.editor();
    if (!view) return;
    const bookmark = bookmarksIn(view.state.doc).placed.find((placed) => placed.id === id);
    const line = bookmark && this.projection.map.lineAt(bookmark.element, bookmark.from);
    if (bookmark && line) goTo({ ...line, offset: bookmark.from });
  }

  private remove(id: string): void {
    const view = this.editor();
    if (view) removeAnnotation(id)(view.state, view.dispatch);
  }

  show(): void {
    this.dom.hidden = false;
    this.draw();
  }

  hide(): void {
    this.dom.hidden = true;
  }

  update(): void {
    if (this.dom.hidden || this.waiting || this.editor()?.state.doc === this.drawn) return;
    this.waiting = true;
    afterNextPaint(() => {
      this.waiting = false;
      if (!this.dom.hidden) this.draw();
    });
  }

  private draw(): void {
    const doc = this.editor()?.state.doc;
    if (!doc) return;
    this.drawn = doc;
    const { placed, detached } = bookmarksIn(doc);
    const focused = document.activeElement;
    const focusedRow = rowOf(focused);
    const focusedIndex = focusedRow ? [...this.list.children].indexOf(focusedRow) : -1;
    const removing = focused instanceof Element && focused.classList.contains("bookmark-remove");
    const { scrollTop } = this.list;
    this.list.replaceChildren(
      ...placed.map((bookmark) => placedRow(bookmark, this.projection)),
      ...detached.map(detachedRow),
    );
    this.list.scrollTop = scrollTop;
    this.none.hidden = this.list.childElementCount > 0;
    if (!focusedRow) return;
    const rows = [...this.list.children] as HTMLElement[];
    const target =
      rows.find((item) => item.dataset.id === focusedRow.dataset.id) ??
      rows[Math.min(focusedIndex, rows.length - 1)];
    const control = removing
      ? target?.querySelector<HTMLElement>(".bookmark-remove")
      : target?.querySelector<HTMLElement>(".bookmark-jump, .bookmark-remove");
    (control ?? this.trigger).focus();
  }
}
