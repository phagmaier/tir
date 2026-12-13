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

function sidesFit({ left, right }: TopBarParts): boolean {
  const column = left.clientWidth;
  return left.scrollWidth <= column && right.offsetWidth <= column;
}

export function fitTopBar(parts: TopBarParts): void {
  const { bar, left, tools } = parts;
  let fittedWidth: number;
  const arrange = () => {
    bar.classList.remove("hide-labels", "fold-formats");
    bar.classList.add("measuring");
    fittedWidth = bar.offsetWidth;
    if (!titlePageShowsInTheToolsPlace(tools) && !sidesFit(parts)) {
      bar.classList.add("hide-labels");
      if (!sidesFit(parts)) bar.classList.add("fold-formats");
    }
    bar.classList.remove("measuring");
  };
  arrange();
  addEventListener("resize", arrange);
  new ResizeObserver(() => {
    if (bar.offsetWidth !== fittedWidth) arrange();
  }).observe(bar, { box: "border-box" });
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
