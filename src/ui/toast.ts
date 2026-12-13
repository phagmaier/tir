import { topBarCover } from "./top-bar.ts";

const SHOWN_MS = 2200;
const GAP_PX = 12;
const OPEN_POPUPS = ":is(.pop, .completion):not([hidden])";
const BAR_SHOWING = "html.projects-shown .projects-bar, html:not(.projects-shown) #topbar";

export type Toast = (text: string) => void;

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

export function toaster(element: HTMLElement): Toast {
  let timer = 0;
  document.addEventListener("focusin", () => {
    if (element.classList.contains("show")) keepClearOfPopups(element);
  });
  return (text) => {
    element.textContent = text;
    keepClearOfPopups(element);
    element.classList.add("show");
    clearTimeout(timer);
    timer = window.setTimeout(() => element.classList.remove("show"), SHOWN_MS);
  };
}
