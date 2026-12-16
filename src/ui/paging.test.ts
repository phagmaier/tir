import { describe, expect, it } from "vitest";
import { type PageTurn, type Sheets, turnBy } from "./paging.ts";
import { GUTTER_PX, PITCH_PX, ROW_PX } from "./projection.ts";

const HEADER = 52;
const STATUS_BAR = 42;
const DESK_ABOVE_THE_PAGES = 24;
const DESK_BELOW_THE_PAGES = 24;
const LANDING = HEADER + DESK_ABOVE_THE_PAGES;
const PAGES = 4;

interface Window {
  readonly zoom: number;
  readonly height: number;
  readonly room?: number;
}

function reading({ zoom, height, room = 0 }: Window) {
  let scroll = 0;
  const pagesHeight = (PAGES * PITCH_PX - GUTTER_PX) * zoom;
  const documentHeight =
    HEADER + DESK_ABOVE_THE_PAGES + pagesHeight + DESK_BELOW_THE_PAGES + room + STATUS_BAR;
  const lowest = Math.max(0, documentHeight - height);
  const floor = height - STATUS_BAR;
  const sheets = (): Sheets => ({
    count: PAGES,
    zoom,
    firstTop: LANDING - scroll,
    landing: LANDING,
    ceiling: HEADER,
    floor,
  });
  const top = (page: number) => LANDING - scroll + (page - 1) * PITCH_PX * zoom;
  return {
    floor,
    top,
    press(turn: PageTurn): number {
      const before = scroll;
      scroll = Math.min(Math.max(0, scroll + turnBy(turn, sheets())), lowest);
      return scroll - before;
    },
  };
}

describe("paging through a script being read (brief, Look)", () => {
  it("at 200% in a 720 px high window, Page Up goes up a screen less a row until the page's top shows, then to the previous page's top", () => {
    const zoom = 2;
    const desk = reading({ zoom, height: 720 });
    const usable = desk.floor - HEADER;
    desk.press("lastPage");
    desk.press("nextPage");
    desk.press("nextPage");
    const steps: number[] = [];
    while (desk.top(PAGES) < LANDING) steps.push(desk.press("previousPage"));
    expect(steps.slice(0, -1)).toEqual(steps.slice(0, -1).map(() => ROW_PX * zoom - usable));
    expect(-(steps.at(-1) ?? 0)).toBeLessThanOrEqual(usable - ROW_PX * zoom);
    expect(desk.top(PAGES)).toBe(LANDING);
    desk.press("previousPage");
    expect(desk.top(PAGES - 1)).toBe(LANDING);
  });

  it("with typewriter scrolling's room below the last page, lands End on the last page's top and stops Page Down at its foot", () => {
    const zoom = 0.5;
    const height = 900;
    const desk = reading({ zoom, height, room: (height - HEADER - STATUS_BAR) / 2 });
    desk.press("lastPage");
    expect(desk.top(PAGES)).toBe(LANDING);
    expect(desk.press("nextPage")).toBe(0);
    expect(desk.top(PAGES)).toBe(LANDING);
  });
});
