import { selectAll } from "prosemirror-commands";
import { PAGE } from "../core/format.ts";
import {
  DEFAULT_SETTINGS,
  type InterfaceText,
  type Settings,
  type Theme,
  zoomIn,
  zoomOut,
} from "../core/settings.ts";
import { withoutControlCharacters } from "../core/styled-text.ts";
import { editsTheScriptFromAButton } from "./command-records.ts";
import { aModalIsOpen } from "./dialog.ts";
import { button, el, type IconName, icon, markAvailable } from "./dom.ts";
import type { Editor } from "./editor.ts";
import { releaseEscape, takeEscape } from "./escape.ts";
import { FoldMenu } from "./fold-menu.ts";
import { INTERFACE_TEXTS, showInterfaceText, shownInterfaceText } from "./interface-text.ts";
import {
  ariaKeyShortcuts,
  BACK_TO_THE_SCRIPT,
  beginsAComposition,
  cancelsAComposition,
  FIND_AND_REPLACE,
  FOCUS_MODE,
  GO_BACK,
  GO_TO_PAGE,
  GO_TO_SCENE,
  holdsAModifier,
  keyLabel,
  lostCompositionTakesAnotherKey,
  movesACaretOrScrolls,
  type NamedKey,
  NEXT_REGION,
  NEXT_SCENE,
  PREVIOUS_REGION,
  PREVIOUS_SCENE,
  type PressedKeys,
  pressed,
  READING_MODE,
  SELECT_ALL,
  SHORTCUTS_SHEET,
  TYPEWRITER_SCROLLING,
  takesBackAComposedKey,
  typesText,
  withKeys,
  ZOOM_IN,
  ZOOM_OUT,
} from "./key-records.ts";
import { isPageTurn, PAGE_TURN_KEYS, PAGE_TURNS, type PageTurn } from "./paging.ts";
import { inAnOpenPopup } from "./popover.ts";
import { PX_PER_INCH, SHEET_PX } from "./projection.ts";
import { SidebarHandle } from "./sidebar-handle.ts";
import { suggestionMenu } from "./suggestion-menu.ts";
import type { Toast } from "./toast.ts";
import { takesTwoRows } from "./top-bar.ts";

export type DeskAction =
  | "zoomIn"
  | "zoomOut"
  | "focus"
  | "leaveFocus"
  | "reading"
  | "leaveReading"
  | "selectAll"
  | "typewriter"
  | "shortcuts"
  | "find"
  | "goToPage"
  | "goToScene"
  | "previousScene"
  | "nextScene"
  | "goBack"
  | "nextRegion"
  | "previousRegion"
  | "keepInBar"
  | "typeInScript"
  | "toScript"
  | PageTurn;

export interface DeskKeyState {
  readonly focus: boolean;
  readonly reading: boolean;
  readonly inScript: boolean;
  readonly onTheDesk: boolean;
  readonly onBackToWriting: boolean;
  readonly escTaken: boolean;
  readonly inBar: boolean;
  readonly inField: boolean;
  readonly inPopup: boolean;
  readonly inPreview: boolean;
}

function movesInTheScript(event: PressedKeys): DeskAction | null {
  if (pressed(event, PREVIOUS_SCENE)) return "previousScene";
  if (pressed(event, NEXT_SCENE)) return "nextScene";
  if (pressed(event, GO_BACK)) return "goBack";
  if (pressed(event, FIND_AND_REPLACE)) return "find";
  if (pressed(event, GO_TO_PAGE)) return "goToPage";
  if (pressed(event, GO_TO_SCENE)) return "goToScene";
  return null;
}

const turnsAPage = (event: PressedKeys): PageTurn | null =>
  PAGE_TURNS.find((turn) => PAGE_TURN_KEYS[turn].some((key) => pressed(event, { key }))) ?? null;

export function deskKey(
  event: PressedKeys,
  {
    focus,
    reading,
    inScript,
    onTheDesk,
    onBackToWriting,
    escTaken,
    inBar,
    inField,
    inPopup,
    inPreview,
  }: DeskKeyState,
): DeskAction | null {
  if (pressed(event, ZOOM_IN)) return "zoomIn";
  if (pressed(event, ZOOM_OUT)) return "zoomOut";
  if (pressed(event, FOCUS_MODE)) return "focus";
  if (pressed(event, READING_MODE)) return "reading";
  if (pressed(event, TYPEWRITER_SCROLLING)) return "typewriter";
  if (pressed(event, SHORTCUTS_SHEET)) return "shortcuts";
  if (pressed(event, NEXT_REGION)) return "nextRegion";
  if (pressed(event, PREVIOUS_REGION)) return "previousRegion";
  const readingTheScript = reading && inScript;
  const moving = (inPreview || readingTheScript) && !inField ? movesInTheScript(event) : null;
  if (moving) return moving;
  if (readingTheScript && pressed(event, SELECT_ALL)) return "selectAll";
  const turn = reading && (inScript || onTheDesk) ? turnsAPage(event) : null;
  if (turn) return turn;
  if (inBar && !inField) {
    if (!inPopup && pressed(event, PREVIOUS_SCENE)) return "previousScene";
    if (!inPopup && pressed(event, NEXT_SCENE)) return "nextScene";
    if (!inPopup && pressed(event, GO_BACK)) return "goBack";
    if (movesACaretOrScrolls(event)) return "keepInBar";
    if (editsTheScriptFromAButton(event)) return inPopup ? "keepInBar" : "typeInScript";
    if (!inPopup && pressed(event, FIND_AND_REPLACE)) return "find";
    if (!inPopup && pressed(event, GO_TO_PAGE)) return "goToPage";
    if (!inPopup && pressed(event, GO_TO_SCENE)) return "goToScene";
  }
  if (!pressed(event, BACK_TO_THE_SCRIPT) || escTaken) return null;
  if (reading && (onBackToWriting || !inBar)) return "leaveReading";
  if (inBar) return "toScript";
  return focus ? "leaveFocus" : null;
}

const typewriterScrolling = (on: boolean): string =>
  on
    ? `${TYPEWRITER_SCROLLING.name} is on · ${keyLabel(TYPEWRITER_SCROLLING.key)} turns it off`
    : `${TYPEWRITER_SCROLLING.name} is off`;

const REVEAL_EDGE = 8;
const PAPER_WIDTH = PAGE.widthIn * PX_PER_INCH;
const SIDE_SPACE = 2 * 16 + 12;
const ROOM_FOR_PAPER = PAPER_WIDTH + SIDE_SPACE;
const OVERLAY_GAP = 48;
const FIT_NAMES = { width: "Fit width", page: "Fit page" };
const INTERFACE_TEXT_NAMES: Readonly<Record<InterfaceText, string>> = {
  standard: "Standard",
  large: "Large",
  larger: "Larger",
};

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
  readonly preview: HTMLElement;
  readonly backToWriting: HTMLElement;
}

export interface DeskSide {
  save(settings: Settings): void;
  focusScript(): void;
  enteredFocusMode(): void;
  find(): void;
  goToPage(): void;
  goToScene(): void;
  previousScene(): void;
  nextScene(): void;
  goBack(): void;
  shortcuts(): void;
  toggleReading(): void;
  leaveReading(): void;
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

const SWITCH_FROM: Readonly<Record<Theme, { to: Theme; icon: IconName; name: string }>> = {
  dark: { to: "light", icon: "sun", name: "Switch to light theme" },
  light: { to: "eink", icon: "ereader", name: "Switch to E-ink theme" },
  eink: { to: "dark", icon: "moon", name: "Switch to dark theme" },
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

type Field = HTMLInputElement | HTMLTextAreaElement;

function isField(target: EventTarget | null): target is Field {
  return target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement;
}

function takesCaretKeys(target: EventTarget | null): boolean {
  return isField(target) || target instanceof HTMLSelectElement;
}

const LINE_BREAK = /\r\n?|\n/g;
const LINE_BREAKS_AT_THE_END = /[\r\n]+$/;

function asWebKitGtkPastes(field: Field, text: string): string {
  return field instanceof HTMLInputElement
    ? text.replace(LINE_BREAKS_AT_THE_END, "").replace(LINE_BREAK, " ")
    : text.replace(LINE_BREAK, "\n");
}

function pasteWhatIsLeft(field: Field, text: string): void {
  const pasted = asWebKitGtkPastes(field, text);
  const { selectionStart: from, selectionEnd: to } = field;
  if (pasted === "" || from === null || to === null) return;
  field.setRangeText(pasted, from, to);
  field.setSelectionRange(from + pasted.length, from + pasted.length);
  field.dispatchEvent(
    new InputEvent("input", { bubbles: true, inputType: "insertFromPaste", data: pasted }),
  );
}

function keepControlCharactersOutOfAField(event: InputEvent): void {
  const { data, inputType, target } = event;
  if (!data || !isField(target)) return;
  if (inputType !== "insertText" && inputType !== "insertFromPaste") return;
  const clean = withoutControlCharacters(data);
  if (clean === data) return;
  event.preventDefault();
  if (inputType === "insertFromPaste") pasteWhatIsLeft(target, clean);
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

function dropTheKeysALostCompositionWasFor(begunBy: KeyboardEvent): void {
  const typed: string[] = [];
  const forget = () => {
    removeEventListener("keydown", drop, true);
    removeEventListener("pointerdown", forget, true);
    releaseEscape(cancelBeforeAnythingOpenCloses);
  };
  const cancelBeforeAnythingOpenCloses = (pressedEscape: KeyboardEvent) => {
    if (!cancelsAComposition(pressedEscape)) return false;
    forget();
    return true;
  };
  const drop = (event: KeyboardEvent) => {
    if (holdsAModifier(event)) return;
    const takesAKeyBack = takesBackAComposedKey(event);
    const typesAKey = typesText(event);
    if (takesAKeyBack || typesAKey || cancelsAComposition(event)) {
      event.preventDefault();
      event.stopImmediatePropagation();
    }
    if (takesAKeyBack && typed.length > 0) {
      typed.pop();
      return;
    }
    if (typesAKey) {
      typed.push(event.key);
      if (lostCompositionTakesAnotherKey(begunBy, typed)) return;
    }
    forget();
  };
  takeEscape(cancelBeforeAnythingOpenCloses);
  addEventListener("keydown", drop, true);
  addEventListener("pointerdown", forget, true);
}

function regionTarget(region: HTMLElement): HTMLElement | undefined {
  const current =
    region.querySelector("#sync-banner button") ??
    region.querySelector(".bookmarks:not([hidden]) .bookmark button") ??
    region.querySelector(".speech[aria-current]") ??
    region.querySelector(".scene[aria-current]");
  return reachable(current) ? current : [...region.querySelectorAll(FOCUSABLE)].find(reachable);
}

export class Desk {
  private shown: Settings;
  private readonly editor: Editor;
  private readonly parts: DeskParts;
  private readonly side: DeskSide;
  private readonly themeSwitches: HTMLButtonElement[] = [];
  private readonly zoomMenu: FoldMenu;
  private scale = 0;
  private readonly zoomOutStep: HTMLButtonElement;
  private readonly zoomInStep: HTMLButtonElement;
  private readonly toggle: HTMLButtonElement;
  private readonly focusButton: HTMLButtonElement;
  private readonly readingButton: HTMLButtonElement;
  private readonly barsInF6Order: readonly HTMLElement[];
  private toldOfBarKeys = false;
  private readonly handle: SidebarHandle;
  private dockedWidth = 0;
  private narrow: boolean;
  private twoRows: boolean;
  private overlayOpen = false;
  private reading = false;

  constructor(editor: Editor, settings: Settings, parts: DeskParts, side: DeskSide) {
    this.editor = editor;
    this.parts = parts;
    this.side = side;
    this.barsInF6Order = [parts.topbar, parts.banner, parts.sidebar, parts.statusBar];
    this.shown = settings;
    showInterfaceText(settings.interfaceText);
    this.twoRows = takesTwoRows();
    this.narrow = innerWidth < settings.sidebarWidth + ROOM_FOR_PAPER;
    this.handle = new SidebarHandle(
      parts.sidebar,
      () => {
        this.showSidebar();
        if (this.shown.fit) this.showZoom();
      },
      (sidebarWidth) => this.set({ sidebarWidth }),
    );

    const out = keyedButtonKeepingTheCaret(editor, "zoom-step", icon("minus", 14), ZOOM_OUT);
    out.addEventListener("click", () => this.stepZoom(zoomOut));
    this.zoomOutStep = out;
    const into = keyedButtonKeepingTheCaret(editor, "zoom-step", icon("plus", 14), ZOOM_IN);
    into.addEventListener("click", () => this.stepZoom(zoomIn));
    this.zoomInStep = into;
    const zoom = el("span", "zoom");
    parts.statusLeft.append(zoom);
    this.zoomMenu = new FoldMenu(zoom, {
      id: "zoom-menu",
      name: "Zoom",
      title: "Zoom",
      role: "menuitemradio",
      items: () =>
        ([null, "width", "page"] as const).map((fit) => ({
          label: fit ? FIT_NAMES[fit] : "100%",
          checked: fit ? fit === this.shown.fit : !this.shown.fit && this.scale === 1,
          run: () => this.set(fit ? { fit } : { zoom: 1, fit: null }),
        })),
      group: {
        name: "Interface text",
        items: () =>
          INTERFACE_TEXTS.map((interfaceText) => ({
            label: INTERFACE_TEXT_NAMES[interfaceText],
            checked: interfaceText === this.shown.interfaceText,
            run: () => this.set({ interfaceText }),
          })),
      },
      toScript: side.focusScript,
    });
    this.zoomMenu.trigger.classList.add("zoom-shown");
    this.zoomMenu.trigger.addEventListener("mousedown", () =>
      closeFieldAsAClickElsewhereWould(editor),
    );
    zoom.append(out, this.zoomMenu.trigger, into);

    const scenes = icon("sidebar", 16);
    this.toggle = buttonKeepingTheCaret(editor, "bar-button side-toggle", scenes, "");
    this.toggle.append(el("span", "bar-label", "Scenes"));
    this.toggle.setAttribute("aria-label", "Scenes");
    this.toggle.setAttribute("aria-controls", parts.sidebar.id);
    this.toggle.addEventListener("click", () => {
      if (!this.narrow) this.set({ sidebarCollapsed: !this.shown.sidebarCollapsed });
      else if (this.overlayOpen) this.dismissOverlay();
      else this.showSidebar("overlay");
    });
    const showRows = () => document.body.classList.toggle("two-row-bar", this.twoRows);
    const showWidthRules = () => {
      const { statusLabelHiddenUpTo, tightSecondRowUpTo } = shownInterfaceText();
      document.body.classList.toggle("status-glyph-alone", innerWidth <= statusLabelHiddenUpTo);
      document.body.classList.toggle("tight-second-row", innerWidth <= tightSecondRowUpTo);
    };
    showRows();
    showWidthRules();
    window.addEventListener("resize", () => {
      showWidthRules();
      const rowsChange = takesTwoRows() !== this.twoRows;
      if (rowsChange) {
        this.twoRows = !this.twoRows;
        keepScriptInPlace(parts.pages, showRows);
      }
      const narrow = innerWidth < this.shown.sidebarWidth + ROOM_FOR_PAPER;
      if (narrow !== this.narrow) {
        this.narrow = narrow;
        const focused = parts.sidebar.contains(document.activeElement);
        if (focused && (narrow || this.shown.sidebarCollapsed)) side.focusScript();
        const docked = !this.focusShown && !this.shown.sidebarCollapsed;
        this.showSidebar(narrow && (focused || docked) ? "undock" : undefined);
      } else if (rowsChange || this.overlayOpen || !narrow) {
        this.showSidebar(this.overlayOpen ? "overlay" : undefined);
      }
      if (this.shown.fit) this.showZoom();
    });
    parts.sidebar.addEventListener(
      "click",
      (event) => {
        const target = event.target instanceof Element ? event.target : null;
        if (this.overlayOpen && target?.closest(".scene, .speech, .bookmark-jump, #title-page-row"))
          this.showSidebar();
      },
      true,
    );
    parts.barLeft.prepend(this.toggle);

    const finding = keyedButtonKeepingTheCaret(
      editor,
      "bar-icon",
      icon("find", 16),
      FIND_AND_REPLACE,
    );
    finding.addEventListener("click", () => side.find());
    this.readingButton = keyedButtonKeepingTheCaret(
      editor,
      "bar-icon reading-toggle",
      icon("reading", 16),
      READING_MODE,
    );
    this.readingButton.setAttribute("aria-pressed", "false");
    this.readingButton.addEventListener("click", () => side.toggleReading());
    this.focusButton = keyedButtonKeepingTheCaret(
      editor,
      "bar-icon",
      icon("focus", 16),
      FOCUS_MODE,
    );
    this.focusButton.addEventListener("click", () => {
      if (!this.reading) this.set({ focus: !this.shown.focus });
    });
    const keys = keyedButtonKeepingTheCaret(
      editor,
      "bar-icon",
      icon("keyboard", 21),
      SHORTCUTS_SHEET,
    );
    keys.addEventListener("click", () => side.shortcuts());
    const themeSwitch = buttonKeepingTheCaret(editor, THEME_SWITCH, "", "");
    this.wireThemeSwitch(themeSwitch);
    parts.barRight.append(finding, this.readingButton, this.focusButton, keys, themeSwitch);
    parts.backToWriting.addEventListener("click", () => side.leaveReading());

    document.addEventListener("keydown", (event) => this.key(event), true);
    document.addEventListener("beforeinput", keepControlCharactersOutOfAField);
    document.addEventListener("pointermove", (event) => this.revealTopBar(event));
    document.addEventListener("pointerout", (event) => {
      if (!event.relatedTarget) parts.topbar.classList.remove("revealed");
    });

    this.show(settings, null);
    if (settings.fit) scrollTo(0, 0);
    fadeBarsFromNextFrame();
  }

  get settings(): Settings {
    return this.shown;
  }

  get zoom(): number {
    return this.scale;
  }

  private stepZoom(step: (zoom: number) => number): void {
    const zoom = step(this.scale);
    if (zoom !== this.scale) this.set({ zoom, fit: null });
  }

  private showZoom(choiceChanged = false): void {
    const { fit } = this.shown;
    let zoom = this.shown.zoom;
    if (fit) {
      const { topbar, statusBar } = this.parts;
      const width = innerWidth - this.dockedWidth - SIDE_SPACE;
      let percent = (width * 100) / PAPER_WIDTH;
      if (fit === "page") {
        const bars = this.focusShown ? 0 : topbar.offsetHeight + statusBar.offsetHeight;
        percent = Math.min(percent, ((innerHeight - bars - 2 * 24) * 100) / SHEET_PX);
      }
      zoom = Math.max(50, Math.min(200, Math.floor(percent))) / 100;
    }
    if (zoom === this.scale && !choiceChanged) return;
    if (zoom !== this.scale) {
      this.scale = zoom;
      document.body.style.setProperty("--desk-zoom", String(zoom));
      this.editor.setZoom(zoom);
      markAvailable(this.zoomOutStep, zoomOut(zoom) < zoom);
      markAvailable(this.zoomInStep, zoomIn(zoom) > zoom);
    }
    const value = `${Math.round(zoom * 100)}%`;
    const label = fit ? `Zoom ${value} · ${FIT_NAMES[fit]}` : `Zoom ${value}`;
    this.zoomMenu.trigger.title = label;
    this.zoomMenu.showChoice(value, label);
  }

  private get focusShown(): boolean {
    return this.shown.focus && !this.reading;
  }

  showReading(on: boolean): void {
    if (on === this.reading) return;
    this.reading = on;
    document.documentElement.classList.toggle("reading", on);
    this.readingButton.setAttribute("aria-pressed", String(on));
    markAvailable(this.focusButton, !on);
    if (!this.shown.focus) return;
    this.parts.topbar.classList.remove("revealed");
    keepScriptInPlace(this.parts.pages, () => {
      document.body.classList.toggle("focus", !on);
      this.showSidebar();
    });
    if (this.shown.fit) this.showZoom();
  }

  newThemeSwitch(): HTMLButtonElement {
    const dom = button(THEME_SWITCH);
    this.wireThemeSwitch(dom);
    return dom;
  }

  private wireThemeSwitch(dom: HTMLButtonElement): void {
    dom.addEventListener("click", () => this.set({ theme: SWITCH_FROM[this.shown.theme].to }));
    nameThemeSwitch(dom, this.shown.theme);
    this.themeSwitches.push(dom);
  }

  private key(event: KeyboardEvent): void {
    if (event.isComposing) return;
    const { target } = event;
    const { state } = this.editor.view;
    const inField = takesCaretKeys(target);
    const escTaken =
      !!suggestionMenu(state) || (isField(target) && !this.parts.sidebar.contains(target));
    const inBar =
      target instanceof Element && this.barsInF6Order.some((bar) => bar.contains(target));
    const inPopup = inBar && inAnOpenPopup(target);
    const inPreview = target instanceof Node && this.parts.preview.contains(target);
    const action = deskKey(event, {
      focus: this.focusShown,
      reading: this.reading,
      inScript: target instanceof Node && this.editor.view.dom.contains(target),
      onTheDesk:
        target === document.body && !aModalIsOpen() && !this.editor.view.dom.closest("[inert]"),
      onBackToWriting: target === this.parts.backToWriting,
      escTaken,
      inBar,
      inField,
      inPopup,
      inPreview,
    });
    if (!action) return;
    if (action === "typeInScript") {
      this.typeInScript(event);
      return;
    }
    if (action === "nextRegion" || action === "previousRegion") {
      if (this.moveFocusRound(action === "nextRegion" ? 1 : -1)) event.preventDefault();
      return;
    }
    event.preventDefault();
    if (action === "keepInBar" || (action === "focus" && this.reading)) return;
    if (action === "previousScene" || action === "nextScene" || action === "goBack") {
      event.stopPropagation();
    }
    const { focus } = this.shown;
    if (action === "zoomIn") this.stepZoom(zoomIn);
    else if (action === "zoomOut") this.stepZoom(zoomOut);
    else if (action === "toScript") this.side.focusScript();
    else if (action === "shortcuts") this.side.shortcuts();
    else if (action === "find") this.side.find();
    else if (action === "goToPage") this.side.goToPage();
    else if (action === "goToScene") this.side.goToScene();
    else if (action === "previousScene") this.side.previousScene();
    else if (action === "nextScene") this.side.nextScene();
    else if (action === "goBack") this.side.goBack();
    else if (action === "reading") this.side.toggleReading();
    else if (action === "leaveReading") this.side.leaveReading();
    else if (action === "selectAll") selectAll(this.editor.view.state, this.editor.view.dispatch);
    else if (action === "typewriter") this.set({ typewriter: !this.shown.typewriter });
    else if (isPageTurn(action)) this.editor.turnPage(action);
    else this.set({ focus: action === "focus" && !focus });
  }

  private typeInScript(event: KeyboardEvent): void {
    const { view } = this.editor;
    if ((!view.editable && !this.reading) || view.dom.closest("[inert]")) return;
    this.side.focusScript();
    if (beginsAComposition(event)) {
      event.preventDefault();
      dropTheKeysALostCompositionWasFor(event);
      return;
    }
    const relayed = new KeyboardEvent(event.type, event);
    view.dom.dispatchEvent(relayed);
    if (relayed.defaultPrevented || this.reading) event.preventDefault();
  }

  private revealTopBar(event: PointerEvent): void {
    if (!this.focusShown) return;
    const { topbar } = this.parts;
    const { target } = event;
    if (
      !event.buttons &&
      topbar.classList.contains("revealed") &&
      event.clientY >= topbar.offsetHeight
    ) {
      const find = topbar.querySelector(".find-bar.displaced")?.getBoundingClientRect();
      if (
        find &&
        event.clientY < find.top &&
        event.clientX >= find.left &&
        event.clientX < find.right
      ) {
        return;
      }
    }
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
      const target = regionTarget(region);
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

  private readonly dismissOverlay = (): boolean => {
    this.showSidebar();
    this.side.focusScript();
    return true;
  };

  private readonly outsideSidebar = (event: Event): void => {
    const { target } = event;
    if (!(target instanceof Node) || this.parts.sidebar.contains(target)) return;
    if (
      target instanceof Element &&
      target.closest(".note-dialog, .move-scene, .rename-character-dialog")
    )
      return;
    if (event.type === "focusin") this.showSidebar();
    else if (!this.toggle.contains(target)) this.dismissOverlay();
  };

  private showSidebar(mode?: "overlay" | "undock"): void {
    const overlay = mode === "overlay";
    const { sidebar, topbar } = this.parts;
    const { sidebarCollapsed } = this.shown;
    const focus = this.focusShown;
    const open = this.narrow ? overlay : !sidebarCollapsed;
    const docked = open && !overlay && !focus;
    const width = this.handle.layout(
      this.shown.sidebarWidth,
      docked ? innerWidth - ROOM_FOR_PAPER : null,
    );
    this.dockedWidth = docked ? width : 0;
    const shownWidth = overlay ? Math.min(width, innerWidth - OVERLAY_GAP) : width;
    const top = focus ? 0 : topbar.offsetHeight;
    document.body.style.setProperty(
      "--side-w",
      shownWidth === DEFAULT_SETTINGS.sidebarWidth ? "" : `${shownWidth}px`,
    );
    document.body.classList.toggle("sidebar-collapsed", !open);
    document.body.classList.toggle("sidebar-overlay", overlay);
    this.toggle.setAttribute("aria-pressed", String(open));
    this.toggle.title = `${open ? "Hide" : "Show"} the sidebar`;
    if (overlay !== this.overlayOpen) {
      this.overlayOpen = overlay;
      if (overlay) {
        takeEscape(this.dismissOverlay);
        document.addEventListener("pointerdown", this.outsideSidebar, true);
        document.addEventListener("focusin", this.outsideSidebar);
        sidebar.dispatchEvent(new Event("show-sidebar"));
        regionTarget(sidebar)?.focus();
      } else {
        releaseEscape(this.dismissOverlay);
        document.removeEventListener("pointerdown", this.outsideSidebar, true);
        document.removeEventListener("focusin", this.outsideSidebar);
      }
    }
    this.editor.setCovered(
      { top, left: overlay ? shownWidth : this.dockedWidth },
      mode === "undock" ? mode : undefined,
    );
  }

  set(change: Partial<Settings>): void {
    const next = { ...this.shown, ...change };
    const was = this.shown;
    if (
      next.zoom === was.zoom &&
      next.fit === was.fit &&
      next.theme === was.theme &&
      next.interfaceText === was.interfaceText &&
      next.focus === was.focus &&
      next.sidebarCollapsed === was.sidebarCollapsed &&
      next.sidebarWidth === was.sidebarWidth &&
      next.typewriter === was.typewriter &&
      next.project === was.project &&
      next.places === was.places
    ) {
      return;
    }
    this.show(next, was);
    this.side.save(next);
  }

  private show(next: Settings, was: Settings | null): void {
    const { body } = document;
    const { topbar, pages } = this.parts;
    this.shown = next;
    if (next.theme !== was?.theme) {
      showTheme(next.theme);
      for (const dom of this.themeSwitches) nameThemeSwitch(dom, next.theme);
    }
    if (was && next.interfaceText !== was.interfaceText) {
      keepScriptInPlace(pages, () => showInterfaceText(next.interfaceText));
      dispatchEvent(new Event("resize"));
      this.showSidebar(this.overlayOpen ? "overlay" : undefined);
    }
    const barsChanged =
      next.focus !== was?.focus || next.sidebarCollapsed !== was?.sidebarCollapsed;
    if (barsChanged) {
      const active = document.activeElement;
      if (next.focus && was && !was.focus) {
        const hidden =
          !!active?.matches(".finding-mark") ||
          this.barsInF6Order.some((bar) => bar.contains(active));
        this.zoomMenu.close();
        this.side.enteredFocusMode();
        if (hidden) this.side.focusScript();
      } else {
        const hidden = !next.focus && !!active?.matches(".finding-mark.suppressed");
        if (hidden || this.overlayOpen) this.side.focusScript();
      }
      if (next.focus !== was?.focus) topbar.classList.remove("revealed");
      const moveBars = () => {
        body.classList.toggle("focus", next.focus && !this.reading);
        this.showSidebar();
      };
      if (was) keepScriptInPlace(pages, moveBars);
      else moveBars();
      this.focusButton.setAttribute("aria-pressed", String(next.focus));
      if (next.focus && !was?.focus) {
        this.side.toast(
          `${withKeys(FOCUS_MODE.name, FOCUS_MODE.key)} or ${keyLabel(BACK_TO_THE_SCRIPT.key)} to leave`,
        );
      }
    }
    const widthChanged = next.sidebarWidth !== was?.sidebarWidth;
    if (widthChanged && !barsChanged) this.showSidebar();
    if (next.zoom !== was?.zoom || next.fit !== was?.fit) {
      this.zoomMenu.closeGivingBackFocus();
      this.showZoom(true);
    } else if (next.fit && (barsChanged || widthChanged)) this.showZoom();
    if (next.typewriter !== was?.typewriter) {
      this.editor.setTypewriter(next.typewriter);
      if (was) this.side.toast(typewriterScrolling(next.typewriter));
    }
  }
}
