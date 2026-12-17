import type { Node } from "prosemirror-model";
import type { EditorView } from "prosemirror-view";
import { capitals, ELEMENT_FORMATS } from "../core/format.ts";
import type { Element } from "../core/model.ts";
import type { Spot } from "../core/script-map.ts";
import { annotationsIn } from "./annotation-list.ts";
import {
  attachNote,
  bookmarksIn,
  type DetachedBookmark,
  noteAtCaret,
  type PlacedBookmark,
  removeAnnotation,
} from "./bookmarks.ts";
import { afterNextPaint, button, el, icon } from "./dom.ts";
import { BOOKMARK, keyLabel, PASSAGE_NOTE, withKeys } from "./key-records.ts";
import { ANNOTATIONS_TRAVEL, noteDialog } from "./note-dialog.ts";
import type { Projection } from "./projection.ts";
import { scrollByKey } from "./scroll-by-key.ts";
import type { Toast } from "./toast.ts";

const NO_BOOKMARKS = `No bookmarks or notes in this draft. Bookmark a word or selection with ${keyLabel(BOOKMARK.key)}, or select text and press ${keyLabel(PASSAGE_NOTE.key)} to add a note.`;

const CONTEXT_BEFORE = 40;
const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });

export interface Excerpt {
  readonly before: string;
  readonly marked: string;
  readonly after: string;
}

function contextStart(text: string, from: number): number {
  const earliest = from - CONTEXT_BEFORE;
  if (earliest <= 0) return 0;
  const space = text.indexOf(" ", earliest);
  if (space >= 0 && space < from) return space + 1;
  for (const { index } of graphemes.segment(text.slice(0, from))) {
    if (index >= earliest) return index;
  }
  return from;
}

export function excerpt({ type, text }: Element, from: number, to: number): Excerpt {
  const start = contextStart(text, from);
  const shown = ELEMENT_FORMATS[type].capitals ? capitals : (part: string) => part;
  return {
    before: `${start > 0 ? "…" : ""}${shown(text.slice(start, from))}`,
    marked: shown(text.slice(from, to)),
    after: shown(text.slice(to)),
  };
}

function placedRow(
  { id, element, from, to, text: note }: PlacedBookmark,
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
  return row(id, jump, `on “${marked}”`, note, false);
}

function detachedRow({ id, detached, text }: DetachedBookmark): HTMLLIElement {
  const body = el("div", "bookmark-detached");
  body.append(
    el("span", "bookmark-place", "Detached: its text was deleted"),
    el("span", "bookmark-text", detached),
  );
  return row(id, body, `on “${detached}”`, text, true);
}

function row(
  id: string,
  body: HTMLElement,
  passage: string,
  note: string | undefined,
  detached: boolean,
): HTMLLIElement {
  const item = el("li", "bookmark");
  item.dataset.id = id;
  const remove = button("bookmark-remove");
  remove.innerHTML = icon("close", 16);
  const kind = note === undefined ? "bookmark" : "note";
  remove.title = `Remove ${kind}`;
  remove.setAttribute("aria-label", `Remove the ${detached ? "detached " : ""}${kind} ${passage}`);
  item.append(body, remove);
  if (note !== undefined) {
    const details = el("div", "note-details");
    const edit = button("note-edit", "Edit note…");
    edit.setAttribute("aria-label", `Edit note ${passage}`);
    details.append(el("div", "note-text", note), edit);
    if (detached) details.append(button("note-attach", "Attach to selection"));
    item.append(details);
  }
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
  private readonly toast: Toast;
  private drawn: Node | null = null;
  private waiting = false;

  constructor(
    trigger: HTMLButtonElement,
    projection: Projection,
    goTo: (spot: Spot) => void,
    editor: () => EditorView | undefined,
    toast: Toast,
  ) {
    this.trigger = trigger;
    this.toast = toast;
    this.projection = projection;
    this.editor = editor;
    const passage = button("passage-note btn", `${PASSAGE_NOTE.name}…`);
    passage.title = withKeys(PASSAGE_NOTE.name, PASSAGE_NOTE.key);
    passage.addEventListener("click", () => this.passageNote());
    this.dom.append(el("p", "bookmarks-note", ANNOTATIONS_TRAVEL), passage, this.none, this.list);
    this.list.addEventListener("pointerdown", (event) => {
      if (event.target instanceof Element && event.target.closest("button")) event.preventDefault();
    });
    this.list.addEventListener("click", (event) => {
      const id = rowOf(event.target)?.dataset.id;
      const pressed = event.target instanceof Element ? event.target.closest("button") : null;
      if (!id || !pressed) return;
      if (pressed.classList.contains("bookmark-jump")) {
        this.jump(id, goTo);
        return;
      }
      const view = this.editor();
      if (!view?.editable || view.state.doc !== this.drawn) return;
      if (pressed.classList.contains("bookmark-remove"))
        removeAnnotation(id)(view.state, view.dispatch);
      else if (pressed.classList.contains("note-edit")) {
        const note = annotationsIn(view.state.doc).find((entry) => entry.id === id);
        if (note) noteDialog(view, note);
      } else if (
        pressed.classList.contains("note-attach") &&
        !attachNote(id)(view.state, view.dispatch)
      ) {
        this.toast("Select the text to attach this note to first.");
      }
    });
    this.dom.addEventListener("keydown", (event) => scrollByKey(this.dom, event));
  }

  private jump(id: string, goTo: (spot: Spot) => void): void {
    const view = this.editor();
    if (!view) return;
    const bookmark = bookmarksIn(view.state.doc).placed.find((placed) => placed.id === id);
    const line = bookmark && this.projection.map.lineAt(bookmark.element, bookmark.from);
    if (bookmark && line) goTo({ ...line, offset: bookmark.from });
  }

  passageNote(): void {
    const view = this.editor();
    if (!view?.editable) return;
    const { doc, selection } = view.state;
    const note = noteAtCaret(view.state);
    if (!note && !doc.textBetween(selection.from, selection.to)) {
      this.toast(
        "Select text to add a note, or place the caret in a passage with a note to edit it.",
      );
      return;
    }
    noteDialog(view, note);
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
    const { scrollTop } = this.dom;
    this.list.replaceChildren(
      ...placed.map((bookmark) => placedRow(bookmark, this.projection)),
      ...detached.map(detachedRow),
    );
    this.none.hidden = this.list.childElementCount > 0;
    this.dom.scrollTop = scrollTop;
    if (!focusedRow) return;
    const rows = [...this.list.children] as HTMLElement[];
    const target =
      rows.find((item) => item.dataset.id === focusedRow.dataset.id) ??
      rows[Math.min(focusedIndex, rows.length - 1)];
    const control =
      (focused instanceof HTMLButtonElement &&
        target?.querySelector<HTMLElement>(`.${focused.className}`)) ||
      target?.querySelector<HTMLElement>("button");
    (control ?? this.trigger).focus();
  }
}
