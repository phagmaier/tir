import { Plugin } from "prosemirror-state";
import type { EditorView } from "prosemirror-view";
import type { Scene } from "../core/script-map.ts";
import { afterNextPaint, button, el } from "./dom.ts";
import { jumpTo } from "./jump.ts";
import type { Projection } from "./projection.ts";
import { scrollByKey } from "./scroll-by-key.ts";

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

function sceneLabel(number: number, { heading, page }: Scene): string {
  return `Scene ${number}${heading ? `: ${heading}` : ""}, page ${page}`;
}

function sceneButtonOf(event: Event): HTMLButtonElement | null {
  return event.target instanceof Element ? event.target.closest("button") : null;
}

class SceneList {
  private readonly count = el("span", "", "0");
  private readonly list = el("ol", "scenes");
  private readonly rows: Row[] = [];
  private shown: readonly Scene[] = [];
  private current = -1;

  constructor(sidebar: HTMLElement, pick: (index: number) => void) {
    const head = el("div", "scenes-head");
    head.append(el("span", "", "Scenes"), this.count);
    sidebar.append(head, this.list);
    this.list.addEventListener("pointerdown", (event) => {
      if (sceneButtonOf(event)) event.preventDefault();
    });
    this.list.addEventListener("click", (event) => {
      const pressed = sceneButtonOf(event);
      if (pressed) pick(this.rows.findIndex((row) => row.button === pressed));
    });
    this.list.addEventListener("keydown", (event) => scrollByKey(this.list, event));
    new ResizeObserver(() => this.keepCurrentInView()).observe(this.list);
  }

  get scenes(): readonly Scene[] {
    return this.shown;
  }

  show(scenes: readonly Scene[]): void {
    if (scenes === this.shown) return;
    if (scenes.length !== this.shown.length) this.count.textContent = String(scenes.length);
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
  }

  private showScene(index: number, scene: Scene, before: Scene | undefined): void {
    const row = this.rows[index] ?? this.addRow();
    if (before?.heading !== scene.heading) {
      const dash = scene.heading.lastIndexOf(" - ");
      const split = dash < 0 ? scene.heading.length : dash + 1;
      const place = scene.heading.slice(0, split);
      const time = scene.heading.slice(split);
      if (row.heading.data !== place) row.heading.data = place;
      if (row.time.data !== time) row.time.data = time;
      row.button.title = scene.heading;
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
    const top = (row.button.parentElement as HTMLElement).offsetTop;
    const { scrollTop, clientHeight } = this.list;
    return top >= scrollTop && top + row.button.offsetHeight <= scrollTop + clientHeight;
  }

  private keepCurrentInView(): void {
    const row = this.rows[this.current];
    if (!row) return;
    const top = (row.button.parentElement as HTMLElement).offsetTop;
    const bottom = top + row.button.offsetHeight;
    const { scrollTop, clientHeight } = this.list;
    if (top < scrollTop) this.list.scrollTop = top;
    else if (bottom > scrollTop + clientHeight) this.list.scrollTop = bottom - clientHeight;
  }
}

export function sceneSidebar(
  sidebar: HTMLElement,
  projection: Projection,
  zoom: () => number,
  showScript: () => void,
): Plugin {
  let editor: EditorView | undefined;
  const goTo = (index: number) => {
    const scene = projection.map.scenes[index];
    if (!scene || !editor) return;
    showScript();
    jumpTo(editor, projection, scene, zoom());
  };
  const list = new SceneList(sidebar, goTo);

  return new Plugin({
    view(view) {
      editor = view;
      let waiting = false;
      const show = () => {
        waiting = false;
        list.show(projection.map.scenes);
        list.showCurrent(projection.sceneAt(view.state.selection.head));
      };
      show();
      return {
        update: () => {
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
}
