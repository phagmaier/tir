/**
 * The indicator shows whether work is saved, then whether it is backed up
 * to GitHub. The saved half
 * reads "Saved" once the draft holds what is on screen, "Saving…" from the
 * first change until then, and "Not saved" when a save failed; its three
 * labels share one place, each hidden but the current one, so it keeps the
 * widest's width and a change of saved state moves nothing in the bar. The
 * backup half's icon and label are `backup.ts`'s, and the tooltip says both
 * halves in full. The first keystroke after a save changes the indicator,
 * so a change is drawn after that keystroke's frame, as the scene list's
 * changes are (findings, "Editor"). In the writing window and on the
 * Projects screen the indicator is a button that opens the backup panel.
 */
import { type BackupStatus, type Icon, indicator, NOT_CONNECTED } from "./backup.ts";
import { button, el, icon } from "./dom.ts";
import type { SaveState } from "./saving.ts";

const LABELS: Readonly<Record<SaveState, string>> = {
  saved: "Saved",
  saving: "Saving…",
  failed: "Not saved",
};

export interface StatusIndicator {
  /** The indicator, a button when it opens the panel. */
  readonly element: HTMLElement;
  /** A newly opened script updates the indicator before its first frame. */
  saved(state: SaveState, problem: string | null, immediate?: boolean): void;
  /** Backup's status changed. */
  backup(status: BackupStatus): void;
}

/**
 * Adds the indicator to the end of `bar`, after a rule; with `open`, a
 * button that calls it.
 */
export function statusIndicator(
  bar: HTMLElement,
  open?: (anchor: HTMLElement) => void,
): StatusIndicator {
  const rule = el("span", "sep");
  const dom = open ? button("status") : el("span", "status");
  if (open) {
    dom.setAttribute("aria-haspopup", "dialog");
    dom.setAttribute("aria-expanded", "false");
    dom.addEventListener("click", () => open(dom));
  }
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
      mark.innerHTML = icon(shown.icon, shown.icon === "spin" ? 15 : 16);
      shownIcon = shown.icon;
    }
    if (label.textContent !== shown.label) label.textContent = shown.label;
    dom.title = shown.title;
  };
  show();
  // "3 minutes ago" ages.
  setInterval(() => {
    if (!waiting) show();
  }, 60_000);
  const later = () => {
    if (waiting) return;
    waiting = true;
    // After the next frame, before the one after it.
    requestAnimationFrame(() => setTimeout(show));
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
