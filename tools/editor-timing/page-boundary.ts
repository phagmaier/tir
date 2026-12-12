import assert from "node:assert/strict";
import { sendKey } from "../hyprland.ts";
import { sleep } from "../waits.ts";
import type { PageBoundary } from "./in-page.ts";
import type { Session } from "./session.ts";

const PAGES = 120;
const OWN_UNDO_STEP_MS = 550;
const SHOWN_MS = 140;

type Pages = "a page added" | "the page removed";

const STEPS: readonly {
  readonly step: string;
  readonly key: string;
  readonly mods?: string;
  readonly leaves: Pages;
  readonly waitMs: number;
}[] = [
  { step: "Add", key: "x", leaves: "a page added", waitMs: OWN_UNDO_STEP_MS },
  { step: "Remove", key: "BackSpace", leaves: "the page removed", waitMs: SHOWN_MS },
  { step: "Undo removal", key: "z", mods: "CTRL", leaves: "a page added", waitMs: SHOWN_MS },
  {
    step: "Redo removal",
    key: "z",
    mods: "CTRL SHIFT",
    leaves: "the page removed",
    waitMs: SHOWN_MS,
  },
];

function expected(typed: string, pages: Pages): PageBoundary {
  const added = pages === "a page added";
  const count = added ? PAGES + 1 : PAGES;
  return {
    text: added ? `${typed}x` : typed,
    caretAtItsEnd: true,
    nativeCaret: true,
    caretVisible: true,
    indicator: `Page 1 of ${count}`,
    sheets: count,
    nextHeadingAligned: true,
    frameFits: true,
  };
}

export async function realKeysCrossThePageBoundary({ window, inPage }: Session): Promise<void> {
  const typed = await inPage("pageOneActionText");
  for (const { step, key, mods, leaves, waitMs } of STEPS) {
    await sendKey(window, key, mods);
    await sleep(waitMs);
    const nextHeadingSheet = leaves === "a page added" ? 2 : 1;
    assert.deepEqual(await inPage("pageBoundary", nextHeadingSheet), expected(typed, leaves), step);
  }
}
