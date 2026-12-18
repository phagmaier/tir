const ARROW_KEY_PX = 40;

const SCROLLED_TO: Readonly<Record<string, (scroller: HTMLElement) => number>> = {
  ArrowUp: (scroller) => scroller.scrollTop - ARROW_KEY_PX,
  ArrowDown: (scroller) => scroller.scrollTop + ARROW_KEY_PX,
  PageUp: (scroller) => scroller.scrollTop - scroller.clientHeight / 2,
  PageDown: (scroller) => scroller.scrollTop + scroller.clientHeight / 2,
  Home: () => 0,
  End: (scroller) => scroller.scrollHeight,
};

export function scrollByKey(scroller: HTMLElement, event: KeyboardEvent): void {
  const scrolledTo = SCROLLED_TO[event.key];
  if (!scrolledTo) return;
  event.preventDefault();
  scroller.scrollTop = scrolledTo(scroller);
}

export function scrollableMessage(words: HTMLElement, action: HTMLButtonElement): () => void {
  const updateTabStop = () => {
    if (words.scrollHeight > words.clientHeight) {
      if (words.tabIndex !== 0) words.tabIndex = 0;
    } else if (words === document.activeElement && action.disabled) {
      words.tabIndex = -1;
    } else {
      if (words === document.activeElement) action.focus();
      words.removeAttribute("tabindex");
    }
  };
  words.addEventListener("keydown", (event) => scrollByKey(words, event));
  new ResizeObserver(updateTabStop).observe(words);
  return updateTabStop;
}
