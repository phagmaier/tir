/**
 * The window's settings (brief, "Look" and "Scene sidebar"). Paper and zoom
 * sit in the status bar; the sidebar toggle, Find, focus mode and shortcuts
 * are in the top bar. A settings change shows at once and is saved.
 * Also the keyboard's way round the window: F6 and Shift+F6 go between the
 * script, the top bar, the banner over the script while it shows, the
 * sidebar and the status bar, and Esc on a control in any of them goes
 * back to the script.
 *
 * The keys are the window's, not the editor's, so they are caught on the
 * way down to the element with focus, before the editor sees them: the
 * editor takes every Esc (ProseMirror's `captureKeyDown` prevents its
 * default), so on the way back up an Esc that closed nothing looks like
 * one that closed the autocomplete popup. Esc yields instead to what has
 * an Esc of its own: the popup, the spelling menu, and a field such as Go
 * to page's.
 */
import { Plugin } from "prosemirror-state";
import { type Settings, type Theme, zoomIn, zoomOut } from "../core/settings.ts";
import { popupOf } from "./autocomplete.ts";
import { button, el, type IconName, icon } from "./dom.ts";
import type { Editor } from "./editor.ts";
import type { Projection } from "./projection.ts";
import { sceneRange, toggleSceneFocus } from "./scene-focus.ts";
import { spellingMenu } from "./spelling.ts";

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

/** What the window's keys depend on besides the key. */
export interface DeskKeyState {
  readonly focus: boolean;
  /** Something nearer the writer closes on Esc: a popup, the spelling menu, or a field. */
  readonly escTaken: boolean;
  /** Focus is on a control in the top bar, the sidebar or the status bar. */
  readonly inBar: boolean;
}

/**
 * What a key press does to the window, recorded in brief, "Elements and
 * keys": Ctrl+= (or Ctrl++) and Ctrl+− zoom, Ctrl+Shift+F turns focus mode
 * on and off, Ctrl+/ shows the keyboard shortcuts, F6 and Shift+F6 go round
 * the script and the bars, and Esc goes back to the script from a bar, else
 * leaves focus mode, once nothing nearer takes it. Ctrl+0 is General, so it
 * resets nothing.
 */
export function deskKey(
  { key, ctrlKey, shiftKey, altKey, metaKey }: Keys,
  { focus, escTaken, inBar }: DeskKeyState,
): DeskAction | null {
  if (altKey || metaKey) return null;
  if (ctrlKey && (key === "=" || key === "+")) return "zoomIn";
  if (ctrlKey && !shiftKey && key === "-") return "zoomOut";
  if (ctrlKey && shiftKey && key.toLowerCase() === "f") return "focus";
  // Ctrl+Shift+/ types "?": GNOME's key for an app's shortcuts.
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

/** The parts of the window the settings change. */
export interface DeskParts {
  readonly topbar: HTMLElement;
  readonly sidebar: HTMLElement;
  readonly statusBar: HTMLElement;
  /** The status bar's left end, for the paper switch and the zoom control. */
  readonly statusLeft: HTMLElement;
  /** The top bar's left end, for the sidebar's toggle. */
  readonly barLeft: HTMLElement;
  /** The top bar's right end, for Find, focus mode and the keyboard shortcuts. */
  readonly barRight: HTMLElement;
  /** The script's place in the document, which the bars' space moves. */
  readonly pages: HTMLElement;
  /** What holds the script and the title page, F6's first region. */
  readonly canvas: HTMLElement;
  /** The banner over the script, a region of its own while it shows (`sync-banner.ts`). */
  readonly banner: HTMLElement;
  readonly toast: HTMLElement;
}

/** What a key can reach: enabled controls and fields, shown and not inert. */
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

/**
 * A button that leaves focus, and the caret, in the editor when pressed. A
 * field with focus, such as Go to page's, gives it to the editor, so it
 * closes as a click elsewhere closes it.
 */
function barButton(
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
    const active = document.activeElement;
    if (active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement) {
      editor.view.focus();
    }
  });
  return dom;
}

export function sceneFocusControl(
  bar: HTMLElement,
  projection: Projection,
  showScript: () => void,
): Plugin {
  const control = button("bar-icon scene-focus");
  control.innerHTML = icon("scene", 16);
  control.setAttribute("aria-label", "Scene focus");
  bar.append(control);
  return new Plugin({
    view(view) {
      const show = () => {
        const active = !!sceneRange(view.state);
        control.disabled = !active && projection.sceneAt(view.state.selection.head) < 0;
        const pressed = String(active);
        if (control.getAttribute("aria-pressed") !== pressed) {
          control.setAttribute("aria-pressed", pressed);
          control.title = active ? "Show the full script" : "Focus the scene at the caret";
        }
      };
      const listeners = new AbortController();
      const { signal } = listeners;
      control.addEventListener("mousedown", (event) => event.preventDefault(), { signal });
      control.addEventListener(
        "click",
        () => {
          showScript();
          view.focus();
          toggleSceneFocus(view.state, view.dispatch);
        },
        { signal },
      );
      show();
      return {
        update(next, previous) {
          if (
            next.state.doc !== previous.doc ||
            !next.state.selection.eq(previous.selection) ||
            sceneRange(next.state) !== sceneRange(previous)
          ) {
            show();
          }
        },
        destroy: () => listeners.abort(),
      };
    },
  });
}

export class Desk {
  private shown: Settings;
  private readonly editor: Editor;
  private readonly save: (settings: Settings) => void;
  private readonly parts: DeskParts;
  private readonly paper: HTMLButtonElement;
  private readonly zoomShown = document.createTextNode("");
  private readonly toggle: HTMLButtonElement;
  private readonly focusButton: HTMLButtonElement;
  /** The bars round the script, in F6's order. */
  private readonly bars: readonly HTMLElement[];
  private readonly focusScript: () => void;
  private readonly onEnterFocus: () => void;
  private toastTimer = 0;
  /** Whether the toast has told the writer of F6 and Esc in a bar. */
  private toldKeys = false;

  /**
   * `focusScript` gives focus back to the script, or to the title page when
   * it shows; `find` opens find and replace, and `shortcuts` the keyboard
   * shortcuts.
   */
  constructor(
    editor: Editor,
    settings: Settings,
    save: (settings: Settings) => void,
    parts: DeskParts,
    focusScript: () => void,
    onEnterFocus: () => void,
    { find, shortcuts }: { readonly find: () => void; readonly shortcuts: () => void },
  ) {
    this.editor = editor;
    this.save = save;
    this.parts = parts;
    this.bars = [parts.topbar, parts.banner, parts.sidebar, parts.statusBar];
    this.focusScript = focusScript;
    this.onEnterFocus = onEnterFocus;
    this.shown = settings;

    this.paper = barButton(editor, "paper", "", "Switch the page between dark and white paper");
    this.paper.addEventListener("click", () =>
      this.set({ theme: this.shown.theme === "dark" ? "light" : "dark" }),
    );
    const out = barButton(editor, "zoom-step", icon("minus", 14), "Zoom out · Ctrl+−");
    out.setAttribute("aria-label", "Zoom out");
    out.setAttribute("aria-keyshortcuts", "Control+-");
    out.addEventListener("click", () => this.set({ zoom: zoomOut(this.shown.zoom) }));
    const into = barButton(editor, "zoom-step", icon("plus", 14), "Zoom in · Ctrl+=");
    into.setAttribute("aria-label", "Zoom in");
    into.setAttribute("aria-keyshortcuts", "Control+=");
    into.addEventListener("click", () => this.set({ zoom: zoomIn(this.shown.zoom) }));
    const shown = el("span", "zoom-shown");
    shown.append(this.zoomShown);
    const zoom = el("span", "zoom");
    zoom.append(out, shown, into);
    parts.statusLeft.append(this.paper, zoom);

    this.toggle = barButton(editor, "side-toggle", icon("sidebar", 16), "");
    this.toggle.setAttribute("aria-label", "Scene sidebar");
    this.toggle.addEventListener("click", () =>
      this.set({ sidebarCollapsed: !this.shown.sidebarCollapsed }),
    );
    parts.barLeft.prepend(this.toggle);

    const finding = barButton(editor, "bar-icon", icon("find", 15), "Find and replace · Ctrl+F");
    finding.setAttribute("aria-label", "Find and replace");
    finding.setAttribute("aria-keyshortcuts", "Control+F");
    finding.addEventListener("click", find);
    this.focusButton = barButton(
      editor,
      "bar-icon",
      icon("focus", 15),
      "Focus mode · Ctrl+Shift+F",
    );
    this.focusButton.setAttribute("aria-label", "Focus mode");
    this.focusButton.setAttribute("aria-keyshortcuts", "Control+Shift+F");
    this.focusButton.addEventListener("click", () => this.set({ focus: !this.shown.focus }));
    const keys = barButton(editor, "bar-icon", icon("keyboard", 16), "Keyboard shortcuts · Ctrl+/");
    keys.setAttribute("aria-label", "Keyboard shortcuts");
    keys.setAttribute("aria-keyshortcuts", "Control+/");
    keys.addEventListener("click", shortcuts);
    const rule = el("span", "sep");
    rule.setAttribute("aria-hidden", "true");
    parts.barRight.prepend(rule, finding);
    parts.barRight.append(this.focusButton, keys);

    // On the document, not the window, so a probe's capturing listener on
    // the window still sees each key first (tools/editor-timing).
    document.addEventListener(
      "keydown",
      (event) => {
        if (event.isComposing) return;
        const { target } = event;
        const field = target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement;
        const escTaken =
          event.key === "Escape" &&
          (!!popupOf(editor.view.state) || !!spellingMenu(editor.view.state) || field);
        const inBar = target instanceof Node && this.bars.some((bar) => bar.contains(target));
        const action = deskKey(event, { focus: this.shown.focus, escTaken, inBar });
        if (!action) return;
        if (action === "nextRegion" || action === "previousRegion") {
          if (this.goRound(action === "nextRegion" ? 1 : -1)) event.preventDefault();
          return;
        }
        event.preventDefault();
        const { zoom, focus } = this.shown;
        if (action === "zoomIn") this.set({ zoom: zoomIn(zoom) });
        else if (action === "zoomOut") this.set({ zoom: zoomOut(zoom) });
        else if (action === "toScript") this.focusScript();
        else if (action === "shortcuts") shortcuts();
        else this.set({ focus: action === "focus" && !focus });
      },
      true,
    );
    document.addEventListener("pointermove", (event) => {
      if (!this.shown.focus) return;
      const { target } = event;
      parts.topbar.classList.toggle(
        "revealed",
        revealsTopBar({
          y: event.clientY,
          pressed: event.buttons !== 0,
          overBar:
            target instanceof Node &&
            parts.topbar.contains(target) &&
            event.clientY < parts.topbar.offsetHeight,
          overDialog: target instanceof Element && target.closest("dialog") !== null,
        }),
      );
    });
    document.addEventListener("pointerout", (event) => {
      if (!event.relatedTarget) parts.topbar.classList.remove("revealed");
    });

    this.show(settings, null);
    // The bars fade only for changes made from now on, not into the state Tir opens in.
    requestAnimationFrame(() => document.body.classList.add("settled"));
  }

  get settings(): Settings {
    return this.shown;
  }

  /**
   * Moves focus `by` one round the script, the top bar, the banner, the
   * sidebar and the status bar, passing a bar that shows nothing to reach,
   * such as a collapsed sidebar or a hidden banner.
   * In the sidebar it lands on the current scene, otherwise on the bar's
   * first control. False, doing nothing, when focus is elsewhere: in a
   * dialog, a panel or the Projects screen.
   */
  private goRound(by: 1 | -1): boolean {
    const active = document.activeElement;
    const regions = [this.parts.canvas, ...this.bars];
    let at = regions.findIndex((region) => region.contains(active));
    if (at < 0 && active !== document.body) return false;
    at = Math.max(at, 0);
    for (let step = 1; step <= regions.length; step++) {
      const next = (at + by * step + regions.length * 2) % regions.length;
      if (next === 0) {
        this.focusScript();
        return true;
      }
      const region = regions[next] as HTMLElement;
      const current = region.querySelector(".scene[aria-current]");
      const target = reachable(current)
        ? current
        : [...region.querySelectorAll(FOCUSABLE)].find(reachable);
      if (!target) continue;
      target.focus();
      if (!this.toldKeys) {
        this.toldKeys = true;
        this.toast("F6 goes on round the bars and the script · Esc goes back to the script");
      }
      return true;
    }
    return true;
  }

  /** Changes settings, shows them and saves them. The project shown is kept only. */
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
    this.save(next);
  }

  /** Shows `next`, changing only what differs from `was` (everything at first). */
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
        this.onEnterFocus();
        const active = document.activeElement;
        if (this.bars.some((bar) => bar.contains(active))) this.focusScript();
      }
      if (next.focus !== was?.focus) topbar.classList.remove("revealed");
      // The bars' space comes and goes round the script. The
      // page centres in the space left, and the script stays where it was
      // in the window, as far as the document's top allows.
      const before = pages.getBoundingClientRect().top;
      body.classList.toggle("focus", next.focus);
      body.classList.toggle("sidebar-collapsed", next.sidebarCollapsed);
      if (was) scrollBy(0, pages.getBoundingClientRect().top - before);
      this.editor.setCovered({
        top: next.focus ? 0 : topbar.offsetHeight,
        left: next.focus || next.sidebarCollapsed ? 0 : sidebar.offsetWidth,
        bottom: next.focus ? 0 : statusBar.offsetHeight,
      });
      const open = !next.sidebarCollapsed;
      this.toggle.setAttribute("aria-pressed", String(open));
      this.toggle.title = `${open ? "Hide" : "Show"} the sidebar`;
      this.focusButton.setAttribute("aria-pressed", String(next.focus));
      if (next.focus && !was?.focus) this.toast("Focus mode · Ctrl+Shift+F or Esc to leave");
    }
    if (next.zoom !== was?.zoom) {
      body.style.setProperty("--desk-zoom", String(next.zoom));
      this.editor.setZoom(next.zoom);
      this.zoomShown.data = `${Math.round(next.zoom * 100)}%`;
    }
  }

  /** Shows `text` at the top of the window for a moment (prototype piece 5's toast). */
  toast(text: string): void {
    const { toast } = this.parts;
    toast.textContent = text;
    toast.classList.add("show");
    clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => toast.classList.remove("show"), 2200);
  }
}
