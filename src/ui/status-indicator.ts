import { type BackupStatus, type Icon, indicator, NOT_CONNECTED } from "./backup.ts";
import { afterNextPaint, button, el, icon } from "./dom.ts";
import type { SaveState } from "./saving.ts";

const LABELS: Readonly<Record<SaveState, string>> = {
  saved: "Saved",
  saving: "Saving…",
  failed: "Not saved",
};

const AGEING_MS = 60_000;
const ICON_SIZE = 16;
const SPINNER_SIZE = 15;

export interface StatusIndicator {
  readonly element: HTMLElement;
  saved(state: SaveState, problem: string | null, immediate?: boolean): void;
  backup(status: BackupStatus): void;
}

export function statusIndicator(
  bar: HTMLElement,
  open: (anchor: HTMLElement) => void,
): StatusIndicator {
  const rule = el("span", "sep");
  const dom = button("status");
  dom.setAttribute("aria-haspopup", "dialog");
  dom.setAttribute("aria-expanded", "false");
  dom.addEventListener("click", () => open(dom));
  const saved = el("span", "saved");
  for (const [state, label] of Object.entries(LABELS)) {
    const span = el("span", "", label);
    span.dataset.state = state;
    saved.append(span);
  }
  const dot = el("span", "dot", "·");
  dot.setAttribute("aria-hidden", "true");
  const mark = el("span", "backup-icon");
  const label = el("span", "backup-label");
  dom.append(saved, dot, mark, label);
  bar.append(rule, dom);

  let state: { saved: SaveState; problem: string | null; backup: BackupStatus } = {
    saved: "saved",
    problem: null,
    backup: NOT_CONNECTED,
  };
  let shownIcon: Icon | null = null;
  let waiting = false;
  const show = () => {
    waiting = false;
    saved.dataset.state = state.saved;
    const shown = indicator(state.backup, state.saved, state.problem, Date.now());
    dom.classList.toggle("warn", shown.warn || state.saved === "failed");
    if (shown.icon !== shownIcon) {
      mark.innerHTML = icon(shown.icon, shown.icon === "spin" ? SPINNER_SIZE : ICON_SIZE);
      shownIcon = shown.icon;
    }
    if (label.textContent !== shown.label) label.textContent = shown.label;
    dom.title = shown.title;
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
    saved(next, problem, immediate) {
      state = { ...state, saved: next, problem };
      if (immediate) show();
      else later();
    },
    backup(status) {
      state = { ...state, backup: status };
      later();
    },
  };
}
