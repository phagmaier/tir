import { button, el } from "./dom.ts";
import { topBarCover } from "./top-bar.ts";

const SHOWN_MS = 2200;
const SHOWN_WITH_ACTION_MS = 6000;
const GAP_PX = 12;
const OPEN_POPUPS = ":is(.pop, .completion, #read-aloud):not([hidden])";
const BAR_SHOWING = "html.projects-shown .projects-bar, html:not(.projects-shown) #topbar";

export interface ToastAction {
  readonly label: string;
  run(): void;
}

export type Toast = (text: string, action?: ToastAction) => void;

function keepClearOfPopups(toast: HTMLElement): void {
  toast.style.bottom = "";
  const own = toast.getBoundingClientRect();
  const bar = document.querySelector<HTMLElement>(BAR_SHOWING);
  const highest = (bar ? topBarCover(bar) : 0) + GAP_PX;
  for (const popup of document.querySelectorAll(OPEN_POPUPS)) {
    const box = popup.getBoundingClientRect();
    const meets =
      box.left < own.right && box.right > own.left && box.top < own.bottom && box.bottom > own.top;
    if (meets && box.top - GAP_PX - own.height >= highest) {
      toast.style.bottom = `${document.documentElement.clientHeight - box.top + GAP_PX}px`;
    }
  }
}

export function refitToast(): void {
  const toast = document.getElementById("toast");
  if (toast?.classList.contains("show")) keepClearOfPopups(toast);
}

export function toaster(element: HTMLElement): Toast {
  let timer = 0;
  let shownFor = SHOWN_MS;
  const hide = () => {
    clearTimeout(timer);
    element.classList.remove("show");
  };
  const hideLater = () => {
    clearTimeout(timer);
    timer = window.setTimeout(hide, shownFor);
  };
  const actionButton = ({ label, run }: ToastAction) => {
    const action = button("btn primary", label);
    action.tabIndex = -1;
    action.setAttribute("aria-hidden", "true");
    action.addEventListener("mousedown", (event) => event.preventDefault());
    action.addEventListener("pointerenter", () => clearTimeout(timer));
    action.addEventListener("pointerleave", hideLater);
    action.addEventListener("click", () => {
      hide();
      run();
    });
    return action;
  };
  document.addEventListener("focusin", () => {
    if (element.classList.contains("show")) keepClearOfPopups(element);
  });
  return (text, action) => {
    if (action) element.replaceChildren(el("span", "", text), actionButton(action));
    else element.textContent = text;
    element.classList.toggle("with-action", !!action);
    shownFor = action ? SHOWN_WITH_ACTION_MS : SHOWN_MS;
    keepClearOfPopups(element);
    element.classList.add("show");
    hideLater();
  };
}
