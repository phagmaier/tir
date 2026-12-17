import type { EditorView } from "prosemirror-view";
import { el, keepFocusInTheScript } from "./dom.ts";
import { shownInterfaceText } from "./interface-text.ts";
import { ROW_PX } from "./projection.ts";
import { scriptCeiling, scriptFloor, scriptFrame, scriptOf } from "./viewport.ts";

const GAP_FROM_THE_LINE_PX = 4;
const WINDOW_MARGIN_PX = 4;

export interface ListOption {
  readonly option: string;
  readonly className?: string | undefined;
  readonly aside?: string | undefined;
}

export interface ListNote {
  readonly note: string;
  readonly className: string;
}

export interface ListContent {
  readonly title: string;
  readonly rows: readonly (ListOption | ListNote)[];
  readonly chosen: number;
  readonly keysHint: string;
}

export interface ListPopupOptions {
  readonly id: string;
  readonly className: string;
  readonly optionIdPrefix: string;
  readonly label?: string;
  readonly choose: (index: number) => void;
}

export interface LineAt {
  readonly left: number;
  readonly top: number;
  readonly height: number;
  readonly zoom: number;
  readonly script: DOMRect;
  readonly frame: DOMRect;
}

export function lineAt(view: EditorView, pos: number, side: -1 | 1): LineAt {
  const at = view.coordsAtPos(pos, side);
  const scriptElement = scriptOf(view);
  const script = scriptElement.getBoundingClientRect();
  const frame = scriptFrame(view).getBoundingClientRect();
  const zoom = script.width / scriptElement.offsetWidth || 1;
  const height = ROW_PX * zoom;
  return { left: at.left, top: (at.top + at.bottom - height) / 2, height, zoom, script, frame };
}

export class ListPopup {
  private readonly list: HTMLElement;
  private readonly title = el("div", "completion-title");
  private readonly scroller = el("div", "completion-options");
  private readonly keys = el("div", "completion-keys");
  private readonly editable: HTMLElement;
  private readonly optionIdPrefix: string;
  private drawn = 0;

  constructor(
    view: EditorView,
    { id, className, optionIdPrefix, label, choose }: ListPopupOptions,
  ) {
    this.editable = view.dom;
    this.optionIdPrefix = optionIdPrefix;
    this.list = el("div", className);
    this.list.id = id;
    this.list.setAttribute("role", "listbox");
    if (label) this.list.setAttribute("aria-label", label);
    this.scroller.setAttribute("role", "presentation");
    this.list.append(this.title, this.scroller, this.keys);
    this.hide();
    keepFocusInTheScript(this.list);
    this.list.addEventListener("click", (event) => {
      const option = (event.target as HTMLElement).closest<HTMLElement>("[data-index]");
      if (option) choose(Number(option.dataset.index));
    });
    scriptFrame(view).append(this.list);
  }

  show({ title, rows, chosen, keysHint }: ListContent): void {
    this.list.setAttribute("aria-label", title);
    const drawn = ++this.drawn;
    const optionId = (index: number) => `${this.optionIdPrefix}-${drawn}-${index}`;
    let options = 0;
    const drawOption = ({ option, className, aside }: ListOption) => {
      const index = options++;
      const row = line(className ? `completion-option ${className}` : "completion-option", option);
      row.id = optionId(index);
      row.dataset.index = String(index);
      row.setAttribute("role", "option");
      row.setAttribute("aria-selected", String(index === chosen));
      if (aside) row.append(el("i", "", aside));
      return row;
    };
    this.title.textContent = title;
    this.scroller.replaceChildren(
      ...rows.map((row) => ("note" in row ? line(row.className, row.note) : drawOption(row))),
    );
    this.keys.textContent = keysHint;
    this.editable.setAttribute("aria-controls", this.list.id);
    this.editable.setAttribute("aria-activedescendant", optionId(chosen));
    this.list.hidden = false;
    this.scrollToTheChosen();
  }

  place(caretLine: LineAt): void {
    const { style, classList } = this.list;
    const scrolledTo = this.scroller.scrollTop;
    style.maxHeight = "";
    classList.remove("short");
    const { offsetWidth: width, offsetHeight: height } = this.list;
    const below = caretLine.top + caretLine.height + GAP_FROM_THE_LINE_PX;
    const above = caretLine.top - GAP_FROM_THE_LINE_PX;
    const roomBelow = scriptFloor() - below;
    const roomAbove = above - scriptCeiling();
    const goesAbove = height > roomBelow && roomAbove > roomBelow;
    const room = goesAbove ? roomAbove : roomBelow;
    if (height > room) {
      classList.toggle("short", room < shownInterfaceText().suggestionsShortBelow);
      style.maxHeight = `${Math.max(0, room)}px`;
      this.scroller.scrollTop = scrolledTo;
      this.scrollToTheChosen();
    }
    const y = goesAbove ? above - this.list.offsetHeight : below;
    const rightmost = document.documentElement.clientWidth - width - WINDOW_MARGIN_PX;
    const x = Math.max(0, Math.min(caretLine.left, rightmost));
    style.top = `${y - caretLine.frame.top}px`;
    style.left = `${x - caretLine.frame.left}px`;
  }

  private scrollToTheChosen(): void {
    const { scroller } = this;
    const chosen = scroller.querySelector<HTMLElement>('[aria-selected="true"]');
    if (!chosen) return;
    const top = chosen.offsetTop;
    const bottom = top + chosen.offsetHeight;
    if (top < scroller.scrollTop) scroller.scrollTop = top;
    else if (bottom > scroller.scrollTop + scroller.clientHeight) {
      scroller.scrollTop = bottom - scroller.clientHeight;
    }
  }

  hide(): void {
    this.list.hidden = true;
    if (this.editable.getAttribute("aria-controls") !== this.list.id) return;
    this.editable.removeAttribute("aria-controls");
    this.editable.removeAttribute("aria-activedescendant");
  }

  destroy(): void {
    this.hide();
    this.list.remove();
  }
}

function line(className: string, text: string): HTMLElement {
  const dom = el("div", className);
  dom.append(el("span", "", text));
  return dom;
}
