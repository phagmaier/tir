import { shownInterfaceText } from "./interface-text.ts";

export interface TopBarParts {
  readonly bar: HTMLElement;
  readonly left: HTMLElement;
  readonly tools: HTMLElement;
  readonly right: HTMLElement;
}

export const takesTwoRows = () => innerWidth <= shownInterfaceText().twoRowsUpTo;

export function topBarCover(bar: HTMLElement): number {
  return getComputedStyle(bar).pointerEvents === "none" ? 0 : bar.offsetHeight;
}

const backButtonShowsInTheToolsPlace = (tools: HTMLElement) => tools.getClientRects().length === 0;

function sidesFitInOneRow({ left, right }: TopBarParts): boolean {
  const column = left.clientWidth;
  return !takesTwoRows() && left.scrollWidth <= column && right.offsetWidth <= column;
}

export function fitTopBar(parts: TopBarParts): void {
  const { bar, left, tools } = parts;
  let fittedWidth: number;
  const arrange = () => {
    const active = document.activeElement;
    const wasFolded = bar.classList.contains("fold-formats");
    bar.classList.remove("hide-labels", "fold-formats");
    bar.classList.add("measuring");
    fittedWidth = bar.offsetWidth;
    if (!backButtonShowsInTheToolsPlace(tools) && !sidesFitInOneRow(parts)) {
      bar.classList.add("hide-labels");
      if (!sidesFitInOneRow(parts)) bar.classList.add("fold-formats");
    }
    bar.classList.remove("measuring");
    const folded = bar.classList.contains("fold-formats");
    if (
      folded !== wasFolded &&
      tools.contains(active) &&
      active?.closest(".formats, #format-menu")
    ) {
      tools.querySelector<HTMLElement>(folded ? ".formats .fold" : ".format")?.focus();
    }
  };
  const refit = () => {
    const previousWidth = fittedWidth;
    arrange();
    if (fittedWidth !== previousWidth) {
      bar.querySelector('[aria-expanded="true"]')?.dispatchEvent(new Event("refit"));
    }
  };
  arrange();
  addEventListener("resize", arrange);
  new ResizeObserver(() => {
    if (bar.offsetWidth !== fittedWidth) refit();
  }).observe(bar, { box: "border-box" });
  const changedBeforeTheNextFrame = new MutationObserver(refit);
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
  void fontsThatSetTheWidthsLoaded.then(refit);
}
