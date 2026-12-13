import { type Settings, type Theme, zoomIn, zoomOut } from "../core/settings.ts";
import { button, el, type IconName, icon } from "./dom.ts";
import type { Editor } from "./editor.ts";
import {
  ariaKeyShortcuts,
  BACK_TO_THE_SCRIPT,
  FIND_AND_REPLACE,
  FOCUS_MODE,
  keyLabel,
  type NamedKey,
  NEXT_REGION,
  PREVIOUS_REGION,
  type PressedKeys,
  pressed,
  SHORTCUTS_SHEET,
  withKeys,
  ZOOM_IN,
  ZOOM_OUT,
} from "./key-records.ts";
import { suggestionMenu } from "./suggestion-menu.ts";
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

export interface DeskKeyState {
  readonly focus: boolean;
  readonly escTaken: boolean;
  readonly inBar: boolean;
}

export function deskKey(
  event: PressedKeys,
  { focus, escTaken, inBar }: DeskKeyState,
): DeskAction | null {
  if (pressed(event, ZOOM_IN)) return "zoomIn";
  if (pressed(event, ZOOM_OUT)) return "zoomOut";
  if (pressed(event, FOCUS_MODE)) return "focus";
  if (pressed(event, SHORTCUTS_SHEET)) return "shortcuts";
  if (pressed(event, NEXT_REGION)) return "nextRegion";
  if (pressed(event, PREVIOUS_REGION)) return "previousRegion";
  if (!pressed(event, BACK_TO_THE_SCRIPT) || escTaken) return null;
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

const SWITCH_FROM: Readonly<Record<Theme, { icon: IconName; name: string }>> = {
  dark: { icon: "sun", name: "Switch to light theme" },
  light: { icon: "moon", name: "Switch to dark theme" },
};

const THEME_SWITCH = "bar-icon theme-switch";

export function showTheme(theme: Theme): void {
  document.documentElement.dataset.theme = theme;
}

function nameThemeSwitch(dom: HTMLButtonElement, theme: Theme): void {
  const { icon: shown, name } = SWITCH_FROM[theme];
  dom.innerHTML = icon(shown, 16);
  dom.title = name;
  dom.setAttribute("aria-label", name);
}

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

function keyedButtonKeepingTheCaret(
  editor: Editor,
  className: string,
  html: string,
  { name, key }: NamedKey,
): HTMLButtonElement {
  const dom = buttonKeepingTheCaret(editor, className, html, withKeys(name, key));
  dom.setAttribute("aria-label", name);
  dom.setAttribute("aria-keyshortcuts", ariaKeyShortcuts(key));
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
  private readonly themeSwitches: HTMLButtonElement[] = [];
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

    const out = keyedButtonKeepingTheCaret(editor, "zoom-step", icon("minus", 14), ZOOM_OUT);
    out.addEventListener("click", () => this.set({ zoom: zoomOut(this.shown.zoom) }));
    const into = keyedButtonKeepingTheCaret(editor, "zoom-step", icon("plus", 14), ZOOM_IN);
    into.addEventListener("click", () => this.set({ zoom: zoomIn(this.shown.zoom) }));
    const shown = el("span", "zoom-shown");
    shown.append(this.zoomShown);
    const zoom = el("span", "zoom");
    zoom.append(out, shown, into);
    parts.statusLeft.append(zoom);

    const scenes = icon("sidebar", 16);
    this.toggle = buttonKeepingTheCaret(editor, "bar-button side-toggle", scenes, "");
    this.toggle.append(el("span", "bar-label", "Scenes"));
    this.toggle.setAttribute("aria-label", "Scenes");
    this.toggle.addEventListener("click", () =>
      this.set({ sidebarCollapsed: !this.shown.sidebarCollapsed }),
    );
    parts.barLeft.prepend(this.toggle);

    const finding = keyedButtonKeepingTheCaret(
      editor,
      "bar-icon",
      icon("find", 16),
      FIND_AND_REPLACE,
    );
    finding.addEventListener("click", () => side.find());
    this.focusButton = keyedButtonKeepingTheCaret(
      editor,
      "bar-icon",
      icon("focus", 16),
      FOCUS_MODE,
    );
    this.focusButton.addEventListener("click", () => this.set({ focus: !this.shown.focus }));
    const keys = keyedButtonKeepingTheCaret(
      editor,
      "bar-icon",
      icon("keyboard", 21),
      SHORTCUTS_SHEET,
    );
    keys.addEventListener("click", () => side.shortcuts());
    const rule = el("span", "sep");
    rule.setAttribute("aria-hidden", "true");
    parts.barRight.prepend(rule, finding);
    const themeSwitch = buttonKeepingTheCaret(editor, THEME_SWITCH, "", "");
    this.wireThemeSwitch(themeSwitch);
    parts.barRight.append(this.focusButton, keys, themeSwitch);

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

  newThemeSwitch(): HTMLButtonElement {
    const dom = button(THEME_SWITCH);
    this.wireThemeSwitch(dom);
    return dom;
  }

  private wireThemeSwitch(dom: HTMLButtonElement): void {
    dom.addEventListener("click", () =>
      this.set({ theme: this.shown.theme === "dark" ? "light" : "dark" }),
    );
    nameThemeSwitch(dom, this.shown.theme);
    this.themeSwitches.push(dom);
  }

  private key(event: KeyboardEvent): void {
    if (event.isComposing) return;
    const { target } = event;
    const { state } = this.editor.view;
    const escTaken = !!suggestionMenu(state) || isField(target);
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
        this.side.toast(
          `${keyLabel(NEXT_REGION.key)} goes on round the bars and the script · ${keyLabel(BACK_TO_THE_SCRIPT.key)} goes back to the script`,
        );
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
    const { topbar, sidebar, pages } = this.parts;
    this.shown = next;
    if (next.theme !== was?.theme) {
      showTheme(next.theme);
      for (const dom of this.themeSwitches) nameThemeSwitch(dom, next.theme);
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
      });
      const open = !next.sidebarCollapsed;
      this.toggle.setAttribute("aria-pressed", String(open));
      this.toggle.title = `${open ? "Hide" : "Show"} the sidebar`;
      this.focusButton.setAttribute("aria-pressed", String(next.focus));
      if (next.focus && !was?.focus) {
        this.side.toast(
          `${withKeys(FOCUS_MODE.name, FOCUS_MODE.key)} or ${keyLabel(BACK_TO_THE_SCRIPT.key)} to leave`,
        );
      }
    }
    if (next.zoom !== was?.zoom) {
      body.style.setProperty("--desk-zoom", String(next.zoom));
      this.editor.setZoom(next.zoom);
      this.zoomShown.data = `${Math.round(next.zoom * 100)}%`;
    }
  }
}
