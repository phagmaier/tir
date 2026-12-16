import { PITCH_PX, ROW_PX, SHEET_PX } from "./projection.ts";

export const PAGE_TURNS = ["nextPage", "previousPage", "firstPage", "lastPage"] as const;

export type PageTurn = (typeof PAGE_TURNS)[number];

export const isPageTurn = (action: string): action is PageTurn =>
  (PAGE_TURNS as readonly string[]).includes(action);

const SPACE = " ";

export const PAGE_TURN_KEYS: Readonly<Record<PageTurn, readonly string[]>> = {
  nextPage: ["PageDown", SPACE],
  previousPage: ["PageUp", `Shift-${SPACE}`],
  firstPage: ["Home", "Mod-Home"],
  lastPage: ["End", "Mod-End"],
};

export interface Sheets {
  readonly count: number;
  readonly zoom: number;
  readonly firstTop: number;
  readonly landing: number;
  readonly ceiling: number;
  readonly floor: number;
}

const SHOWS_WITHIN_PX = 1;

function pageBeingRead({ count, zoom, firstTop, landing }: Sheets): number {
  const intoTheScript = (landing - firstTop) / zoom;
  const firstWithItsFootBelow = Math.floor((intoTheScript - SHEET_PX) / PITCH_PX) + 2;
  return Math.min(Math.max(firstWithItsFootBelow, 1), count);
}

function unrounded(turn: PageTurn, sheets: Sheets): number {
  const { count, zoom, firstTop, landing, ceiling, floor } = sheets;
  const top = (page: number) => firstTop + (page - 1) * PITCH_PX * zoom;
  const foot = (page: number) => top(page) + SHEET_PX * zoom;
  const toTheTopOf = (page: number) => top(page) - landing;
  if (turn === "firstPage") return toTheTopOf(1);
  if (turn === "lastPage") return toTheTopOf(count);
  const page = pageBeingRead(sheets);
  const row = ROW_PX * zoom;
  const screenful = Math.max(floor - ceiling - row, row);
  if (turn === "nextPage") {
    const footHidden = foot(page) - floor;
    if (footHidden > SHOWS_WITHIN_PX) return Math.min(screenful, footHidden);
    return page < count ? toTheTopOf(page + 1) : 0;
  }
  if (ceiling - top(page) > SHOWS_WITHIN_PX) return -Math.min(screenful, landing - top(page));
  return page > 1 ? toTheTopOf(page - 1) : 0;
}

export const turnBy = (turn: PageTurn, sheets: Sheets): number =>
  Math.round(unrounded(turn, sheets));
