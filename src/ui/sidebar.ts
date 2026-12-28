import { keydownHandler } from "prosemirror-keymap";
import { Plugin } from "prosemirror-state";
import type { EditorView } from "prosemirror-view";
import { scenePreview } from "../core/scene-preview.ts";
import { headingMatcher, type Scene, type Spot } from "../core/script-map.ts";
import { BookmarkList } from "./bookmark-list.ts";
import { addBookmark, bookmarkedRanges } from "./bookmarks.ts";
import { aModalIsOpen } from "./dialog.ts";
import { DialogueReview } from "./dialogue-review.ts";
import { afterNextPaint, button, el, filterField, icon } from "./dom.ts";
import { isReading } from "./editor.ts";
import { releaseEscape, takeEscape } from "./escape.ts";
import { fieldHistory } from "./field-history.ts";
import { newId } from "./ids.ts";
import type { Jump } from "./jump.ts";
import {
  BOOKMARK,
  MOVE_SCENE,
  NEXT_SCENE,
  PASSAGE_NOTE,
  PREVIOUS_SCENE,
  pressed,
  pressedUntaken,
} from "./key-records.ts";
import { canMoveScenes, moveSceneInTheScript } from "./move-scene.ts";
import { moveSceneDialog } from "./move-scene-dialog.ts";
import type { Projection } from "./projection.ts";
import { SceneDrag } from "./scene-drag.ts";
import { ScenePreviews } from "./scene-preview.ts";
import { scrollByKey } from "./scroll-by-key.ts";
import type { Toast } from "./toast.ts";

type Pane = "scenes" | "dialogue" | "bookmarks";

const NOTHING_TO_BOOKMARK =
  "There’s no text here to bookmark. Put the caret on a word or select some text.";
const BOOKMARK_ADDED =
  "Bookmark added. Your backup and your other computers get it with the draft.";
const NOT_WHILE_READING = "To add a bookmark, go back to writing first.";

const SCENE_COUNT = "scene-count";
const FILTER_SCENES = "Filter scenes";

const SPACES = /\s+/gu;
const BESIDE_PUNCTUATION = /(?!^)(?=\p{P})|(?<=\p{P})/gu;
const NO_BREAK_SPACE = "\u00a0";
const WORD_JOINER = "\u2060";

interface Row {
  readonly button: HTMLButtonElement;
  readonly heading: Text;
  readonly time: Text;
  readonly page: Text;
}

function sceneRow(number: number): { readonly item: HTMLLIElement; readonly row: Row } {
  const row = { button: button("scene"), heading: new Text(), time: new Text(), page: new Text() };
  const heading = el("span", "hd");
  const time = el("span", "time");
  time.append(row.time);
  heading.append(row.heading, time);
  const page = el("span", "pg");
  page.append(row.page);
  row.button.append(el("span", "no", String(number)), heading, page);
  const item = el("li");
  item.append(row.button);
  return { item, row };
}

function withoutLineBreaks(time: string): string {
  return time.trim().replace(SPACES, NO_BREAK_SPACE).replace(BESIDE_PUNCTUATION, WORD_JOINER);
}

function sceneLabel(number: number, { heading, page }: Scene): string {
  return `Scene ${number}${heading ? `: ${heading}` : ""}, page ${page}`;
}

function sceneButtonOf(event: Event): HTMLButtonElement | null {
  return event.target instanceof Element ? event.target.closest("button") : null;
}

function itemOf(row: Row): HTMLElement {
  return row.button.parentElement as HTMLElement;
}

function canBePointedAt(dom: HTMLElement): boolean {
  const { visibility, pointerEvents } = getComputedStyle(dom);
  return visibility !== "hidden" && pointerEvents !== "none";
}

function show(dom: HTMLElement, shown: boolean): void {
  if (dom.hidden === shown) dom.hidden = !shown;
}

class SceneList {
  private readonly sidebar: HTMLElement;
  private readonly count = el("span", SCENE_COUNT);
  private readonly review: DialogueReview;
  readonly bookmarks: BookmarkList;
  private readonly filter = filterField("scenes-filter", FILTER_SCENES);
  private readonly filterHistory = fieldHistory(this.filter.field);
  private readonly none = el("p", "scenes-none", "No matching scenes");
  private readonly list = el("ol", "scenes");
  private readonly rows: Row[] = [];
  private readonly previews: ScenePreviews;
  private readonly drag: SceneDrag;
  private shown: readonly Scene[] = [];
  private current = -1;
  private matches: ((heading: string) => boolean) | null = null;

  constructor(
    sidebar: HTMLElement,
    projection: Projection,
    goTo: (spot: Spot | undefined) => void,
    editor: () => EditorView | undefined,
    toast: Toast,
    here: () => number | undefined,
  ) {
    this.sidebar = sidebar;
    this.previews = new ScenePreviews(this.list, sidebar, (row) =>
      projection.map.scenes === this.shown && !this.drag.underWay
        ? scenePreview(
            projection.map,
            this.rows.findIndex((each) => each.button === row),
          )
        : undefined,
    );
    const head = el("div", "scenes-head");
    const scenes = button("show-scenes", "Scenes");
    const dialogue = button("show-dialogue", "Dialogue");
    const bookmarks = button("show-bookmarks");
    bookmarks.innerHTML = icon("bookmark", 16);
    bookmarks.title = "Bookmarks and notes";
    bookmarks.setAttribute("aria-label", bookmarks.title);
    this.review = new DialogueReview(sidebar, dialogue, projection, goTo, here, editor, toast);
    this.bookmarks = new BookmarkList(bookmarks, projection, goTo, editor, toast);
    const browser = el("div", "scene-browser");
    browser.append(this.filter.box, this.none, this.list);
    const switches: Readonly<Record<Pane, HTMLButtonElement>> = { scenes, dialogue, bookmarks };
    const switchTo = (pane: Pane) => {
      for (const [name, control] of Object.entries(switches)) {
        control.setAttribute("aria-pressed", String(name === pane));
      }
      this.previews.forget();
      browser.hidden = pane !== "scenes";
      if (pane === "dialogue") this.review.show();
      else this.review.hide();
      if (pane === "bookmarks") this.bookmarks.show();
      else this.bookmarks.hide();
    };
    switchTo("scenes");
    for (const [name, control] of Object.entries(switches)) {
      control.addEventListener("click", () => {
        if (control.getAttribute("aria-pressed") !== "true") switchTo(name as Pane);
        control.focus();
      });
    }
    head.append(scenes, dialogue, bookmarks);
    this.none.hidden = true;
    this.count.id = SCENE_COUNT;
    this.count.hidden = true;
    this.count.addEventListener("pointerdown", (event) => {
      event.preventDefault();
      this.filter.field.focus();
    });
    this.filter.field.setAttribute("aria-describedby", SCENE_COUNT);
    this.filter.clear.before(this.count);
    sidebar.append(head, browser, this.review.dom, this.bookmarks.dom);
    this.filter.field.addEventListener("input", () => this.filterBy(this.filter.field.value));
    this.filter.clear.addEventListener("click", () => this.clearFilter());
    sidebar.addEventListener("focusin", () => {
      if (this.review.dom.hidden ? !this.filter.field.value : !this.review.speakerChosen) return;
      releaseEscape(this.clearOnEscape);
      takeEscape(this.clearOnEscape);
    });
    this.list.addEventListener("pointerdown", (event) => {
      if (sceneButtonOf(event)) event.preventDefault();
    });
    this.list.addEventListener("click", (event) => {
      const pressed = sceneButtonOf(event);
      if (pressed)
        goTo(projection.map.scenes[this.rows.findIndex((row) => row.button === pressed)]);
    });
    this.drag = new SceneDrag(this.list, {
      listed: () => this.shown,
      movable: () => {
        const view = editor();
        const upToDate = this.shown === projection.map.scenes;
        if (!view || !upToDate || this.shown.length < 2 || this.matches) return null;
        const reachable = canBePointedAt(this.list) && !aModalIsOpen();
        return reachable && canMoveScenes(view) ? this.shown : null;
      },
      move: (source, before) => {
        const view = editor();
        if (view) moveSceneInTheScript(view, projection, this.shown, source, before);
      },
      finished: () => this.previews.forget(),
    });
    const move = (event: Event) => {
      const row = sceneButtonOf(event);
      if (!row) return;
      event.preventDefault();
      if (this.drag.underWay) return;
      const view = editor();
      if (!view || this.shown !== projection.map.scenes) return;
      moveSceneDialog(
        view,
        projection,
        this.rows.findIndex((each) => each.button === row),
        row,
      );
    };
    this.list.addEventListener("contextmenu", move);
    this.list.addEventListener("keydown", (event) => {
      if (pressedUntaken(event, MOVE_SCENE)) move(event);
      else scrollByKey(this.list, event);
    });
    new ResizeObserver(() => {
      this.previews.forget();
      this.drag.cancel();
      this.keepCurrentInView();
    }).observe(this.list);
  }

  get scenes(): readonly Scene[] {
    return this.shown;
  }

  forgetPreview(): void {
    this.previews.forget();
  }

  show(scenes: readonly Scene[]): void {
    if (scenes === this.shown) return;
    this.previews.forget();
    this.review.update();
    while (this.rows.length > scenes.length) this.rows.pop()?.button.parentElement?.remove();
    let follow: boolean | undefined;
    scenes.forEach((scene, i) => {
      const before = this.shown[i];
      if (before?.heading === scene.heading && before.page === scene.page) return;
      if (i <= this.current) follow ??= this.currentFullyVisible();
      this.showScene(i, scene, before);
    });
    if (follow) this.keepCurrentInView();
    this.shown = scenes;
    this.showCount();
  }

  private readonly clearOnEscape = (): boolean => {
    if (!this.sidebar.contains(document.activeElement) || !this.bookmarks.dom.hidden) return false;
    if (!this.review.dom.hidden) {
      if (!this.review.speakerChosen) return false;
      this.review.leaveSpeaker();
      return true;
    }
    if (!this.filter.field.value) return false;
    this.clearFilter();
    return true;
  };

  private clearFilter(): void {
    this.filterHistory.replace("");
  }

  private filterBy(text: string): void {
    if (text) takeEscape(this.clearOnEscape);
    else releaseEscape(this.clearOnEscape);
    show(this.filter.clear, text !== "");
    const was = this.matches;
    this.matches = headingMatcher(text);
    if (!was && !this.matches) return;
    this.previews.forget();
    this.drag.cancel();
    this.shown.forEach((scene, i) => {
      this.showMatch(i, scene.heading);
    });
    this.showCount();
    if (this.matches) {
      this.list.scrollTop = 0;
      return;
    }
    const focused = this.rows.find((row) => row.button === document.activeElement);
    if (focused) this.keepInView(focused);
    else this.keepCurrentInView();
  }

  private showMatch(index: number, heading: string): void {
    const row = this.rows[index];
    if (row) show(itemOf(row), !this.matches || this.matches(heading));
  }

  private showCount(): void {
    const total = this.shown.length;
    const matching = this.matches
      ? this.rows.reduce((sum, row) => sum + (itemOf(row).hidden ? 0 : 1), 0)
      : total;
    const scenes = total === 0 ? "" : total === 1 ? "1 scene" : `${total} scenes`;
    const placeholder = scenes ? `Filter ${scenes}` : FILTER_SCENES;
    if (this.filter.field.placeholder !== placeholder) this.filter.field.placeholder = placeholder;
    const text = this.matches ? `${matching} of ${total}` : scenes;
    if (this.count.textContent !== text) this.count.textContent = text;
    show(this.count, !!this.matches);
    const widest = `${total} of ${total}`;
    if (this.count.dataset.widest !== widest) this.count.dataset.widest = widest;
    show(this.none, !!this.matches && matching === 0);
  }

  private showScene(index: number, scene: Scene, before: Scene | undefined): void {
    const row = this.rows[index] ?? this.addRow();
    if (before?.heading !== scene.heading) {
      const dash = scene.heading.lastIndexOf(" - ");
      const split = dash < 0 ? scene.heading.length : dash + 1;
      const place = scene.heading.slice(0, split);
      const time = withoutLineBreaks(scene.heading.slice(split));
      if (row.heading.data !== place) row.heading.data = place;
      if (row.time.data !== time) row.time.data = time;
      this.showMatch(index, scene.heading);
    }
    if (before?.page !== scene.page) row.page.data = `p. ${scene.page}`;
    row.button.setAttribute("aria-label", sceneLabel(index + 1, scene));
  }

  private addRow(): Row {
    const { item, row } = sceneRow(this.rows.length + 1);
    this.list.append(item);
    this.rows.push(row);
    return row;
  }

  showCurrent(index: number): void {
    if (index === this.current) return;
    this.drag.cancel();
    this.rows[this.current]?.button.removeAttribute("aria-current");
    this.current = index;
    const row = this.rows[index];
    if (!row) return;
    row.button.setAttribute("aria-current", "location");
    this.keepCurrentInView();
  }

  private currentFullyVisible(): boolean {
    const row = this.rows[this.current];
    if (!row) return false;
    const top = itemOf(row).offsetTop;
    const { scrollTop, clientHeight } = this.list;
    return top >= scrollTop && top + row.button.offsetHeight <= scrollTop + clientHeight;
  }

  private keepCurrentInView(): void {
    const row = this.rows[this.current];
    if (row && !this.matches) this.keepInView(row);
  }

  private keepInView(row: Row): void {
    const top = itemOf(row).offsetTop;
    const bottom = top + row.button.offsetHeight;
    const { scrollTop, clientHeight } = this.list;
    if (top < scrollTop) this.list.scrollTop = top;
    else if (bottom > scrollTop + clientHeight) this.list.scrollTop = bottom - clientHeight;
  }
}

export interface SceneSidebar {
  readonly plugin: Plugin;
  previousScene(): void;
  nextScene(): void;
}

export function sceneSidebar(
  sidebar: HTMLElement,
  projection: Projection,
  jump: Jump,
  showScript: () => void,
  toast: Toast,
  inView: () => number | undefined,
): SceneSidebar {
  let editor: EditorView | undefined;
  const goTo = (spot: Spot | undefined) => {
    if (!spot || !editor) return;
    showScript();
    jump(spot);
  };
  const here = () => {
    if (!editor) return undefined;
    return isReading(editor) ? inView() : projection.indexAt(editor.state.selection.head);
  };
  const list = new SceneList(sidebar, projection, goTo, () => editor, toast, here);
  const caret = () => editor?.state.selection.head ?? 0;
  const previousScene = () => goTo(projection.previousScene(caret()));
  const nextScene = () => goTo(projection.nextScene(caret()));

  const plugin = new Plugin({
    props: {
      handleKeyDown: keydownHandler({
        [PREVIOUS_SCENE.key]: () => {
          previousScene();
          return true;
        },
        [NEXT_SCENE.key]: () => {
          nextScene();
          return true;
        },
        [PASSAGE_NOTE.key]: () => {
          list.bookmarks.passageNote();
          return true;
        },
        [BOOKMARK.key]: (state, dispatch, view) => {
          if (bookmarkedRanges(state).length === 0) {
            toast(NOTHING_TO_BOOKMARK);
            return true;
          }
          addBookmark(newId())(state, dispatch);
          if (view && view.state.doc !== state.doc) toast(BOOKMARK_ADDED);
          return true;
        },
      }),
      handleDOMEvents: {
        keydown(view, event) {
          if (!isReading(view)) return false;
          if (pressed(event, BOOKMARK)) toast(NOT_WHILE_READING);
          else if (pressed(event, PASSAGE_NOTE))
            toast("To add or edit a note, go back to writing first.");
          else return false;
          event.preventDefault();
          return true;
        },
      },
    },
    view(view) {
      editor = view;
      list.bookmarks.update();
      let waiting = false;
      const show = () => {
        waiting = false;
        list.show(projection.map.scenes);
        list.showCurrent(projection.sceneAt(view.state.selection.head));
      };
      show();
      return {
        update: () => {
          list.bookmarks.update();
          if (projection.map.scenes !== list.scenes) list.forgetPreview();
          if (waiting) return;
          if (projection.map.scenes === list.scenes) {
            list.showCurrent(projection.sceneAt(view.state.selection.head));
          } else {
            waiting = true;
            afterNextPaint(show);
          }
        },
      };
    },
  });
  return { plugin, previousScene, nextScene };
}
