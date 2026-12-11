import { type Settings, type Theme, zoomIn, zoomOut } from "../core/settings.ts";
import { popupOf } from "./autocomplete.ts";
import { button, el, type IconName, icon } from "./dom.ts";
import type { Editor } from "./editor.ts";
import { spellingMenu } from "./spelling.ts";
import type { Toast } from "./toast.ts";

export type DeskAction =
  | "zoomIn"
  | "zoomOut"
  | "focus"
  | "leaveFocus"
  | "shortcuts"
  | "nextRegion"
  | "previousRegion"
  | "toScript";

type Keys = Pick<KeyboardEvent, "key" | "ctrlKey" | "shiftKey" | "altKey" | "metaKey">;

export interface DeskKeyState {
  readonly focus: boolean;
  readonly escTaken: boolean;
  readonly inBar: boolean;
}

export function deskKey(
  { key, ctrlKey, shiftKey, altKey, metaKey }: Keys,
  { focus, escTaken, inBar }: DeskKeyState,
): DeskAction | null {
  if (altKey || metaKey) return null;
  if (ctrlKey && (key === "=" || key === "+")) return "zoomIn";
  if (ctrlKey && !shiftKey && key === "-") return "zoomOut";
  if (ctrlKey && shiftKey && key.toLowerCase() === "f") return "focus";
  if (ctrlKey && (key === "/" || key === "?")) return "shortcuts";
  if (!ctrlKey && key === "F6") return shiftKey ? "previousRegion" : "nextRegion";
  if (ctrlKey || shiftKey || key !== "Escape" || escTaken) return null;
  if (inBar) return "toScript";
  return focus ? "leaveFocus" : null;
}

const REVEAL_EDGE = 8;

export interface TopBarPointer {
  readonly y: number;
  readonly pressed: boolean;
  readonly overBar: boolean;
  readonly overDialog: boolean;
}

export function revealsTopBar({ y, pressed, overBar, overDialog }: TopBarPointer): boolean {
  return overBar || (!pressed && !overDialog && y < REVEAL_EDGE);
}

export interface DeskParts {
  readonly topbar: HTMLElement;
  readonly sidebar: HTMLElement;
  readonly statusBar: HTMLElement;
  readonly statusLeft: HTMLElement;
  readonly barLeft: HTMLElement;
  readonly barRight: HTMLElement;
  readonly pages: HTMLElement;
  readonly canvas: HTMLElement;
  readonly banner: HTMLElement;
}

export interface DeskSide {
  save(settings: Settings): void;
  focusScript(): void;
  enteredFocusMode(): void;
  find(): void;
  shortcuts(): void;
  readonly toast: Toast;
}

const FOCUSABLE = "button, input, textarea, select, [href], [tabindex]:not([tabindex='-1'])";

function reachable(dom: Element | null): dom is HTMLElement {
  return (
    dom instanceof HTMLElement &&
    !(dom as HTMLButtonElement).disabled &&
    dom.getClientRects().length > 0 &&
    getComputedStyle(dom).visibility === "visible" &&
    !dom.closest("[inert]")
  );
}

const PAPER: Readonly<Record<Theme, { icon: IconName; name: string }>> = {
  dark: { icon: "moon", name: "Dark paper" },
  light: { icon: "sun", name: "White paper" },
};

function isField(target: EventTarget | null): boolean {
  return target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement;
}

function closeFieldAsAClickElsewhereWould(editor: Editor): void {
  if (isField(document.activeElement)) editor.view.focus();
}

function buttonKeepingTheCaret(
  editor: Editor,
  className: string,
  html: string,
  title: string,
): HTMLButtonElement {
  const dom = button(className);
  dom.title = title;
  dom.innerHTML = html;
  dom.addEventListener("mousedown", (event) => {
    event.preventDefault();
    closeFieldAsAClickElsewhereWould(editor);
  });
  return dom;
}

function keepScriptInPlace(pages: HTMLElement, moveBars: () => void): void {
  const before = pages.getBoundingClientRect().top;
  moveBars();
  scrollBy(0, pages.getBoundingClientRect().top - before);
}

function fadeBarsFromNextFrame(): void {
  requestAnimationFrame(() => document.body.classList.add("settled"));
}

export class Desk {
  private shown: Settings;
  private readonly editor: Editor;
  private readonly parts: DeskParts;
  private readonly side: DeskSide;
  private readonly paper: HTMLButtonElement;
  private readonly zoomShown = document.createTextNode("");
  private readonly toggle: HTMLButtonElement;
  private readonly focusButton: HTMLButtonElement;
  private readonly barsInF6Order: readonly HTMLElement[];
  private toldOfBarKeys = false;

  constructor(editor: Editor, settings: Settings, parts: DeskParts, side: DeskSide) {
    this.editor = editor;
    this.parts = parts;
    this.side = side;
    this.barsInF6Order = [parts.topbar, parts.banner, parts.sidebar, parts.statusBar];
    this.shown = settings;

    this.paper = buttonKeepingTheCaret(
      editor,
      "paper",
      "",
      "Switch the page between dark and white paper",
    );
    this.paper.addEventListener("click", () =>
      this.set({ theme: this.shown.theme === "dark" ? "light" : "dark" }),
    );
    const out = buttonKeepingTheCaret(editor, "zoom-step", icon("minus", 14), "Zoom out · Ctrl+−");
    out.setAttribute("aria-label", "Zoom out");
    out.setAttribute("aria-keyshortcuts", "Control+-");
    out.addEventListener("click", () => this.set({ zoom: zoomOut(this.shown.zoom) }));
    const into = buttonKeepingTheCaret(editor, "zoom-step", icon("plus", 14), "Zoom in · Ctrl+=");
    into.setAttribute("aria-label", "Zoom in");
    into.setAttribute("aria-keyshortcuts", "Control+=");
    into.addEventListener("click", () => this.set({ zoom: zoomIn(this.shown.zoom) }));
    const shown = el("span", "zoom-shown");
    shown.append(this.zoomShown);
    const zoom = el("span", "zoom");
    zoom.append(out, shown, into);
    parts.statusLeft.append(this.paper, zoom);

    this.toggle = buttonKeepingTheCaret(editor, "side-toggle", icon("sidebar", 16), "");
    this.toggle.setAttribute("aria-label", "Scene sidebar");
    this.toggle.addEventListener("click", () =>
      this.set({ sidebarCollapsed: !this.shown.sidebarCollapsed }),
    );
    parts.barLeft.prepend(this.toggle);

    const finding = buttonKeepingTheCaret(
      editor,
      "bar-icon",
      icon("find", 15),
      "Find and replace · Ctrl+F",
    );
    finding.setAttribute("aria-label", "Find and replace");
    finding.setAttribute("aria-keyshortcuts", "Control+F");
    finding.addEventListener("click", () => side.find());
    this.focusButton = buttonKeepingTheCaret(
      editor,
      "bar-icon",
      icon("focus", 15),
      "Focus mode · Ctrl+Shift+F",
    );
    this.focusButton.setAttribute("aria-label", "Focus mode");
    this.focusButton.setAttribute("aria-keyshortcuts", "Control+Shift+F");
    this.focusButton.addEventListener("click", () => this.set({ focus: !this.shown.focus }));
    const keys = buttonKeepingTheCaret(
      editor,
      "bar-icon",
      icon("keyboard", 16),
      "Keyboard shortcuts · Ctrl+/",
    );
    keys.setAttribute("aria-label", "Keyboard shortcuts");
    keys.setAttribute("aria-keyshortcuts", "Control+/");
    keys.addEventListener("click", () => side.shortcuts());
    const rule = el("span", "sep");
    rule.setAttribute("aria-hidden", "true");
    parts.barRight.prepend(rule, finding);
    parts.barRight.append(this.focusButton, keys);

    document.addEventListener("keydown", (event) => this.key(event), true);
    document.addEventListener("pointermove", (event) => this.revealTopBar(event));
    document.addEventListener("pointerout", (event) => {
      if (!event.relatedTarget) parts.topbar.classList.remove("revealed");
    });

    this.show(settings, null);
    fadeBarsFromNextFrame();
  }

  get settings(): Settings {
    return this.shown;
  }

  private key(event: KeyboardEvent): void {
    if (event.isComposing) return;
    const { target } = event;
    const { state } = this.editor.view;
    const escTaken =
      event.key === "Escape" && (!!popupOf(state) || !!spellingMenu(state) || isField(target));
    const inBar = target instanceof Node && this.barsInF6Order.some((bar) => bar.contains(target));
    const action = deskKey(event, { focus: this.shown.focus, escTaken, inBar });
    if (!action) return;
    if (action === "nextRegion" || action === "previousRegion") {
      if (this.moveFocusRound(action === "nextRegion" ? 1 : -1)) event.preventDefault();
      return;
    }
    event.preventDefault();
    const { zoom, focus } = this.shown;
    if (action === "zoomIn") this.set({ zoom: zoomIn(zoom) });
    else if (action === "zoomOut") this.set({ zoom: zoomOut(zoom) });
    else if (action === "toScript") this.side.focusScript();
    else if (action === "shortcuts") this.side.shortcuts();
    else this.set({ focus: action === "focus" && !focus });
  }

  private revealTopBar(event: PointerEvent): void {
    if (!this.shown.focus) return;
    const { topbar } = this.parts;
    const { target } = event;
    topbar.classList.toggle(
      "revealed",
      revealsTopBar({
        y: event.clientY,
        pressed: event.buttons !== 0,
        overBar:
          target instanceof Node && topbar.contains(target) && event.clientY < topbar.offsetHeight,
        overDialog: target instanceof Element && target.closest("dialog") !== null,
      }),
    );
  }

  private moveFocusRound(by: 1 | -1): boolean {
    const active = document.activeElement;
    const regions = [this.parts.canvas, ...this.barsInF6Order];
    let at = regions.findIndex((region) => region.contains(active));
    if (at < 0 && active !== document.body) return false;
    at = Math.max(at, 0);
    for (let step = 1; step <= regions.length; step++) {
      const next = (at + by * step + regions.length * 2) % regions.length;
      if (next === 0) {
        this.side.focusScript();
        return true;
      }
      const region = regions[next] as HTMLElement;
      const current = region.querySelector(".scene[aria-current]");
      const target = reachable(current)
        ? current
        : [...region.querySelectorAll(FOCUSABLE)].find(reachable);
      if (!target) continue;
      target.focus();
      if (!this.toldOfBarKeys) {
        this.toldOfBarKeys = true;
        this.side.toast("F6 goes on round the bars and the script · Esc goes back to the script");
      }
      return true;
    }
    return true;
  }

  set(change: Partial<Settings>): void {
    const next = { ...this.shown, ...change };
    const was = this.shown;
    if (
      next.zoom === was.zoom &&
      next.theme === was.theme &&
      next.focus === was.focus &&
      next.sidebarCollapsed === was.sidebarCollapsed &&
      next.project === was.project
    ) {
      return;
    }
    this.show(next, was);
    this.side.save(next);
  }

  private show(next: Settings, was: Settings | null): void {
    const { body } = document;
    const { topbar, sidebar, statusBar, pages } = this.parts;
    this.shown = next;
    if (next.theme !== was?.theme) {
      body.dataset.theme = next.theme;
      const paper = PAPER[next.theme];
      this.paper.innerHTML = `${icon(paper.icon, 14)}<span>${paper.name}</span>`;
    }
    if (next.focus !== was?.focus || next.sidebarCollapsed !== was?.sidebarCollapsed) {
      if (next.focus && was && !was.focus) {
        this.side.enteredFocusMode();
        const active = document.activeElement;
        if (this.barsInF6Order.some((bar) => bar.contains(active))) this.side.focusScript();
      }
      if (next.focus !== was?.focus) topbar.classList.remove("revealed");
      const moveBars = () => {
        body.classList.toggle("focus", next.focus);
        body.classList.toggle("sidebar-collapsed", next.sidebarCollapsed);
      };
      if (was) keepScriptInPlace(pages, moveBars);
      else moveBars();
      this.editor.setCovered({
        top: next.focus ? 0 : topbar.offsetHeight,
        left: next.focus || next.sidebarCollapsed ? 0 : sidebar.offsetWidth,
        bottom: next.focus ? 0 : statusBar.offsetHeight,
      });
      const open = !next.sidebarCollapsed;
      this.toggle.setAttribute("aria-pressed", String(open));
      this.toggle.title = `${open ? "Hide" : "Show"} the sidebar`;
      this.focusButton.setAttribute("aria-pressed", String(next.focus));
      if (next.focus && !was?.focus) this.side.toast("Focus mode · Ctrl+Shift+F or Esc to leave");
    }
    if (next.zoom !== was?.zoom) {
      body.style.setProperty("--desk-zoom", String(next.zoom));
      this.editor.setZoom(next.zoom);
      this.zoomShown.data = `${Math.round(next.zoom * 100)}%`;
    }
  }
}
