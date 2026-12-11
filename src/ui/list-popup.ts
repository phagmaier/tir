import type { EditorView } from "prosemirror-view";
import { el } from "./dom.ts";
import { ROW_PX } from "./projection.ts";
import { scriptFloor } from "./status-bar.ts";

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
  const scriptElement = view.dom.parentElement as HTMLElement;
  const script = scriptElement.getBoundingClientRect();
  const frame = (scriptElement.parentElement as HTMLElement).getBoundingClientRect();
  const zoom = script.width / scriptElement.offsetWidth || 1;
  const height = ROW_PX * zoom;
  return { left: at.left, top: (at.top + at.bottom - height) / 2, height, zoom, script, frame };
}

const keepFocusInTheScript = (event: Event) => event.preventDefault();

export class ListPopup {
  private readonly list: HTMLElement;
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
    this.hide();
    this.list.addEventListener("mousedown", keepFocusInTheScript);
    this.list.addEventListener("click", (event) => {
      const option = (event.target as HTMLElement).closest<HTMLElement>("[data-index]");
      if (option) choose(Number(option.dataset.index));
    });
    ((view.dom.parentElement as HTMLElement).parentElement as HTMLElement).append(this.list);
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
    this.list.replaceChildren(
      line("completion-title", title),
      ...rows.map((row) => ("note" in row ? line(row.className, row.note) : drawOption(row))),
      line("completion-keys", keysHint),
    );
    this.editable.setAttribute("aria-controls", this.list.id);
    this.editable.setAttribute("aria-activedescendant", optionId(chosen));
    this.list.hidden = false;
  }

  place(caretLine: LineAt): void {
    const { offsetWidth: width, offsetHeight: height } = this.list;
    const below = caretLine.top + caretLine.height + GAP_FROM_THE_LINE_PX;
    const above = caretLine.top - GAP_FROM_THE_LINE_PX - height;
    const runsPastTheFloor = below + height > scriptFloor();
    const y = runsPastTheFloor && above >= 0 ? above : below;
    const rightmost = document.documentElement.clientWidth - width - WINDOW_MARGIN_PX;
    const x = Math.max(0, Math.min(caretLine.left, rightmost));
    this.list.style.top = `${y - caretLine.frame.top}px`;
    this.list.style.left = `${x - caretLine.frame.left}px`;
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
