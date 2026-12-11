const SHOWN_MS = 2200;

export type Toast = (text: string) => void;

export function toaster(element: HTMLElement): Toast {
  let timer = 0;
  return (text) => {
    element.textContent = text;
    element.classList.add("show");
    clearTimeout(timer);
    timer = window.setTimeout(() => element.classList.remove("show"), SHOWN_MS);
  };
}
