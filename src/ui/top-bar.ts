export interface TopBarParts {
  readonly bar: HTMLElement;
  readonly left: HTMLElement;
  readonly tools: HTMLElement;
  readonly right: HTMLElement;
}

export function topBarCover(bar: HTMLElement): number {
  return getComputedStyle(bar).pointerEvents === "none" ? 0 : bar.offsetHeight;
}

const titlePageShowsInTheToolsPlace = (tools: HTMLElement) => tools.getClientRects().length === 0;

function sidesFitWhateverTheNames({ bar, left, right }: TopBarParts): boolean {
  bar.classList.add("measuring");
  const column = left.clientWidth;
  const fit = left.scrollWidth <= column && right.offsetWidth <= column;
  bar.classList.remove("measuring");
  return fit;
}

export function fitTopBar(parts: TopBarParts): void {
  const { bar, left, tools } = parts;
  const arrange = () => {
    if (titlePageShowsInTheToolsPlace(tools)) return;
    bar.classList.remove("fold-formats");
    bar.classList.toggle("fold-formats", !sidesFitWhateverTheNames(parts));
  };
  arrange();
  addEventListener("resize", arrange);
  const changedBeforeTheNextFrame = new MutationObserver(arrange);
  changedBeforeTheNextFrame.observe(left, {
    subtree: true,
    attributes: true,
    attributeFilter: ["hidden"],
  });
  changedBeforeTheNextFrame.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["class"],
  });
  const fontsThatSetTheWidthsLoaded = document.fonts.ready;
  void fontsThatSetTheWidthsLoaded.then(arrange);
}
