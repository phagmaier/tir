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
