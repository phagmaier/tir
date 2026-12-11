export interface BarWidths {
  readonly left: number;
  readonly tools: number;
  readonly right: number;
}

interface BarRoom {
  readonly room: number;
  readonly pageCentre: number;
  readonly leastGap: number;
}

export function toolsStart(
  widths: BarWidths,
  { room, pageCentre, leastGap }: BarRoom,
): number | null {
  const first = widths.left + leastGap;
  const last = room - widths.right - leastGap - widths.tools;
  if (last < first) return null;
  return Math.max(first, Math.min(pageCentre - widths.tools / 2, last));
}

const FOLDS_IN_THE_ORDER_GIVEN_UP = [
  "fold-names",
  "fold-draft",
  "fold-tight",
  "fold-formats",
  "fold-elements",
  "fold-title",
] as const;

const LEAST_GAP_BETWEEN_PARTS_PX = 16;

export interface TopBarParts {
  readonly bar: HTMLElement;
  readonly left: HTMLElement;
  readonly tools: HTMLElement;
  readonly right: HTMLElement;
  readonly sidebar: HTMLElement;
}

export function topBarCover(bar: HTMLElement): number {
  return getComputedStyle(bar).pointerEvents === "none" ? 0 : bar.offsetHeight;
}

const titlePageShowsInTheToolsPlace = (tools: HTMLElement) => tools.getClientRects().length === 0;

function pageCentreInWindow(sidebar: HTMLElement): number {
  const besideThePage = document.body.classList.contains("focus") ? 0 : sidebar.offsetWidth;
  return (besideThePage + document.documentElement.clientWidth) / 2;
}

function foldTo(bar: HTMLElement, level: number): void {
  FOLDS_IN_THE_ORDER_GIVEN_UP.forEach((fold, at) => {
    bar.classList.toggle(fold, at < level);
  });
}

export function fitTopBar({ bar, left, tools, right, sidebar }: TopBarParts): void {
  const arrange = () => {
    if (titlePageShowsInTheToolsPlace(tools)) return;
    const centre = pageCentreInWindow(sidebar);
    const style = getComputedStyle(bar);
    const everyFold = FOLDS_IN_THE_ORDER_GIVEN_UP.length;
    for (let level = 0; level <= everyFold; level++) {
      foldTo(bar, level);
      tools.style.marginLeft = "0";
      const inset = Number.parseFloat(style.paddingLeft);
      const room = bar.clientWidth - inset - Number.parseFloat(style.paddingRight);
      const widths = { left: left.offsetWidth, tools: tools.offsetWidth, right: right.offsetWidth };
      const start = toolsStart(widths, {
        room,
        pageCentre: centre - inset,
        leastGap: LEAST_GAP_BETWEEN_PARTS_PX,
      });
      if (start !== null) {
        tools.style.marginLeft = `${start - widths.left}px`;
        return;
      }
    }
  };
  arrange();
  addEventListener("resize", arrange);
  const changedBeforeTheNextFrame = new MutationObserver(arrange);
  changedBeforeTheNextFrame.observe(left, {
    subtree: true,
    childList: true,
    characterData: true,
    attributes: true,
    attributeFilter: ["hidden"],
  });
  changedBeforeTheNextFrame.observe(tools, { subtree: true, childList: true, characterData: true });
  changedBeforeTheNextFrame.observe(document.body, {
    attributes: true,
    attributeFilter: ["class"],
  });
  changedBeforeTheNextFrame.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["class"],
  });
  const fontsThatSetTheWidthsLoaded = document.fonts.ready;
  void fontsThatSetTheWidthsLoaded.then(arrange);
}
