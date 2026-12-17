import { DEFAULT_SETTINGS, MAX_SIDEBAR_WIDTH, MIN_SIDEBAR_WIDTH } from "../core/settings.ts";
import { el } from "./dom.ts";
import { releaseEscape, takeEscape } from "./escape.ts";

const STEP = 16;

interface Drag {
  readonly pointerId: number;
  readonly offset: number;
  width: number;
}

export class SidebarHandle {
  private readonly edge = el("div", "sidebar-handle");
  private readonly sidebar: HTMLElement;
  private readonly preview: () => void;
  private drag: Drag | undefined;
  private width = DEFAULT_SETTINGS.sidebarWidth;
  private maximum = MAX_SIDEBAR_WIDTH;

  constructor(sidebar: HTMLElement, preview: () => void, save: (width: number) => void) {
    this.sidebar = sidebar;
    this.preview = preview;
    const { edge } = this;
    edge.tabIndex = 0;
    edge.setAttribute("role", "separator");
    edge.setAttribute("aria-label", "Scenes width");
    edge.setAttribute("aria-controls", sidebar.id);
    edge.setAttribute("aria-orientation", "vertical");
    edge.setAttribute("aria-valuemin", String(MIN_SIDEBAR_WIDTH));
    edge.title = "Resize Scenes · Double-click or press Enter to reset";
    edge.addEventListener("keydown", (event) => {
      if (event.isComposing || event.ctrlKey || event.altKey || event.metaKey || event.shiftKey)
        return;
      let width: number;
      if (event.key === "ArrowLeft") width = this.width - STEP;
      else if (event.key === "ArrowRight") width = this.width + STEP;
      else if (event.key === "Home") width = MIN_SIDEBAR_WIDTH;
      else if (event.key === "End") width = this.maximum;
      else if (event.key === "Enter") width = DEFAULT_SETTINGS.sidebarWidth;
      else return;
      event.preventDefault();
      if (!this.drag) save(this.clamp(width));
    });
    edge.addEventListener("dblclick", () => {
      if (!this.drag) save(this.clamp(DEFAULT_SETTINGS.sidebarWidth));
    });
    edge.addEventListener("pointerdown", (event) => {
      if (event.button !== 0 || this.drag) return;
      event.preventDefault();
      edge.setPointerCapture(event.pointerId);
      this.drag = {
        pointerId: event.pointerId,
        offset: event.clientX - this.width,
        width: this.width,
      };
      edge.classList.add("dragging");
      takeEscape(this.cancel);
    });
    const move = (event: PointerEvent) => {
      if (this.drag?.pointerId !== event.pointerId) return;
      const width = this.clamp(Math.round(event.clientX - this.drag.offset));
      if (width === this.drag.width) return;
      this.drag.width = width;
      preview();
    };
    edge.addEventListener("pointermove", move);
    edge.addEventListener("pointerup", (event) => {
      if (this.drag?.pointerId !== event.pointerId) return;
      move(event);
      const { width } = this.drag;
      this.finish();
      save(width);
    });
    const lost = (event: PointerEvent) => {
      if (this.drag?.pointerId === event.pointerId) this.cancel();
    };
    edge.addEventListener("pointercancel", lost);
    edge.addEventListener("lostpointercapture", lost);
  }

  private clamp(width: number): number {
    return Math.max(MIN_SIDEBAR_WIDTH, Math.min(width, this.maximum));
  }

  private finish(): void {
    const pointerId = this.drag?.pointerId;
    this.drag = undefined;
    if (pointerId !== undefined && this.edge.hasPointerCapture(pointerId)) {
      this.edge.releasePointerCapture(pointerId);
    }
    this.edge.classList.remove("dragging");
    releaseEscape(this.cancel);
  }

  private readonly cancel = (): boolean => {
    this.finish();
    this.preview();
    return true;
  };

  layout(width: number, room: number | null): number {
    if (room === null) {
      if (this.drag) this.finish();
      this.edge.remove();
      return width;
    }
    this.maximum = Math.min(room, MAX_SIDEBAR_WIDTH);
    if (this.drag) this.drag.width = this.clamp(this.drag.width);
    this.width = this.drag?.width ?? width;
    this.edge.setAttribute("aria-valuemax", String(this.maximum));
    this.edge.setAttribute("aria-valuenow", String(this.width));
    if (!this.edge.parentElement) this.sidebar.append(this.edge);
    return this.width;
  }
}
