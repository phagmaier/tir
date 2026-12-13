import {
  type BackupStatus,
  type Icon,
  type IndicatorView,
  indicator,
  NOT_CONNECTED,
} from "./backup.ts";
import { afterNextPaint, button, el, icon } from "./dom.ts";
import type { SaveStatus } from "./saving.ts";

const AGEING_MS = 60_000;
const ICON_SIZE = 16;

export interface StatusIndicator {
  readonly element: HTMLElement;
  saved(status: SaveStatus): void;
  savedAtOnce(status: SaveStatus): void;
  backup(status: BackupStatus): void;
}

function spokenName({ label, title }: IndicatorView): string {
  const word = label.replace(/…$/, "");
  return title.includes(word) ? title : `${word}. ${title}`;
}

function labelASaveSwapsIn(backup: BackupStatus, saved: SaveStatus, now: number): string | null {
  if (saved.state === "failed") return null;
  return indicator(backup, { state: saved.state === "saving" ? "saved" : "saving" }, now).label;
}

export function statusIndicator(
  bar: HTMLElement,
  open: (anchor: HTMLElement) => void,
): StatusIndicator {
  const dom = button("status");
  dom.setAttribute("aria-haspopup", "dialog");
  dom.setAttribute("aria-expanded", "false");
  dom.addEventListener("click", () => open(dom));
  const mark = el("span", "status-icon");
  const label = el("span", "status-label");
  dom.append(mark, label);
  bar.append(dom);

  let state: { saved: SaveStatus; backup: BackupStatus } = {
    saved: { state: "saved" },
    backup: NOT_CONNECTED,
  };
  let shownIcon: Icon | null = null;
  let waiting = false;
  const show = () => {
    waiting = false;
    const now = Date.now();
    const shown = indicator(state.backup, state.saved, now);
    if (dom.dataset.saved !== state.saved.state) dom.dataset.saved = state.saved.state;
    if (dom.dataset.tone !== shown.tone) dom.dataset.tone = shown.tone;
    if (shown.icon !== shownIcon) {
      mark.innerHTML = icon(shown.icon, ICON_SIZE);
      shownIcon = shown.icon;
    }
    if (label.textContent !== shown.label) label.textContent = shown.label;
    const swappedIn = labelASaveSwapsIn(state.backup, state.saved, now);
    if (swappedIn === null || swappedIn === shown.label) delete label.dataset.widest;
    else label.dataset.widest = swappedIn;
    dom.title = shown.title;
    dom.setAttribute("aria-label", spokenName(shown));
  };
  show();
  setInterval(() => {
    if (!waiting) show();
  }, AGEING_MS);
  const later = () => {
    if (waiting) return;
    waiting = true;
    afterNextPaint(show);
  };
  return {
    element: dom,
    saved(status) {
      state = { ...state, saved: status };
      later();
    },
    savedAtOnce(status) {
      state = { ...state, saved: status };
      show();
    },
    backup(status) {
      state = { ...state, backup: status };
      later();
    },
  };
}
