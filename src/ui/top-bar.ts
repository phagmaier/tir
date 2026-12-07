/**
 * Fits the top bar to the window (prototype piece 10; brief, "Look"). The
 * undo, element and format buttons sit over the page's centre, or as near it as
 * the title at the left and the buttons at the right allow, so the bar's
 * empty space matches the desk either side of the page. Where the window is
 * too narrow for everything, the bar gives up what is missed least, one
 * step at a time, and never lets its parts overlap.
 */

/** The widths of the bar's three parts. */
export interface BarWidths {
  readonly left: number;
  readonly tools: number;
  readonly right: number;
}

/**
 * Where the tools start, from the bar's inner left edge: centred on
 * `centre`, or as near as leaves `gap` between them and the parts either
 * side. Null when the three do not fit in `room`.
 */
export function toolsStart(
  widths: BarWidths,
  room: number,
  centre: number,
  gap: number,
): number | null {
  const first = widths.left + gap;
  const last = room - widths.right - gap - widths.tools;
  if (last < first) return null;
  return Math.max(first, Math.min(centre - widths.tools / 2, last));
}

/**
 * What the bar gives up as the window narrows, in order, each a class on
 * the bar that `app.css` acts on: the elements' long names, the draft's
 * name, the buttons' padding, then the format buttons for the Format menu,
 * the element buttons for the element menu, and more of the project's title.
 */
const FOLDS = [
  "fold-names",
  "fold-draft",
  "fold-tight",
  "fold-formats",
  "fold-elements",
  "fold-title",
] as const;

/** The least room left between the bar's parts. */
const GAP = 16;

export interface TopBarParts {
  readonly bar: HTMLElement;
  readonly left: HTMLElement;
  readonly tools: HTMLElement;
  readonly right: HTMLElement;
  readonly sidebar: HTMLElement;
}

/**
 * Fits the bar now, and again whenever the window's width, the title or
 * draft shown, or the bars' layout (the sidebar, focus mode, the title
 * page) changes. The fit measures the bar at each step, so it runs on those
 * changes only, never on an edit.
 */
export function fitTopBar({ bar, left, tools, right, sidebar }: TopBarParts): void {
  const arrange = () => {
    // The title page shows its own line in the tools' place.
    if (tools.getClientRects().length === 0) return;
    const style = getComputedStyle(bar);
    const inset = Number.parseFloat(style.paddingLeft);
    const room = bar.clientWidth - inset - Number.parseFloat(style.paddingRight);
    // The page centres in what the sidebar leaves; focus mode gives it the whole window.
    const beside = document.body.classList.contains("focus") ? 0 : sidebar.offsetWidth;
    const centre = (beside + document.documentElement.clientWidth) / 2 - inset;
    for (let level = 0; level <= FOLDS.length; level++) {
      FOLDS.forEach((fold, at) => {
        bar.classList.toggle(fold, at < level);
      });
      tools.style.marginLeft = "0";
      const widths = { left: left.offsetWidth, tools: tools.offsetWidth, right: right.offsetWidth };
      const start = toolsStart(widths, room, centre, GAP);
      // With everything given up, the tools follow the title whatever the room.
      if (start !== null || level === FOLDS.length) {
        tools.style.marginLeft = `${(start ?? widths.left + GAP) - widths.left}px`;
        return;
      }
    }
  };
  arrange();
  addEventListener("resize", arrange);
  // Before the next frame, so the tools move with what changed.
  const changed = new MutationObserver(arrange);
  changed.observe(left, {
    subtree: true,
    childList: true,
    characterData: true,
    attributes: true,
    attributeFilter: ["hidden"],
  });
  changed.observe(document.body, { attributes: true, attributeFilter: ["class"] });
  changed.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
  // The widths are the fonts': fit again once they have loaded.
  void document.fonts.ready.then(arrange);
}
