import type { Settings } from "../../src/core/settings.ts";
import { sendKey, type Window } from "../hyprland.ts";
import { load, usingPage } from "../inspector.ts";
import { pageModule } from "../page-module.ts";
import { sleep } from "../waits.ts";
import { changeSettings } from "../window-settings.ts";
import type { Effect, KeyTimes, Watch } from "./in-page.ts";
import type { Timed } from "./report.ts";
import type { Key, Scenario, TimingPage } from "./scenarios.ts";

const IN_PAGE = new URL("./in-page.ts", import.meta.url);
const LAST_KEY_RECORDED_MS = 400;

export const BLOCKED_WITHIN_MS: Readonly<Record<Effect, number>> = {
  typing: 70,
  "window key": 150,
};

export interface Session {
  readonly window: Window;
  readonly inPage: TimingPage;
}

interface Measured {
  readonly trial: string;
  readonly fixture: Scenario["fixture"];
  readonly settings: Partial<Settings>;
  readonly effect: Effect;
}

export function measuring<T>(
  { trial, fixture, settings, effect }: Measured,
  use: (session: Session) => Promise<T>,
): Promise<T> {
  return usingPage(load(trial, `?fixture=${fixture}`), async (page) => {
    await changeSettings(page, settings);
    const inPage: TimingPage = pageModule(page, IN_PAGE);
    await inPage("timeKeys", effect, BLOCKED_WITHIN_MS[effect]);
    await inPage("focusEditor");
    return use({ window: page.window, inPage });
  });
}

export interface Presses {
  readonly keys: readonly Key[];
  readonly pairs: number;
  readonly gapMs: () => number;
}

async function press(
  { window, inPage }: Session,
  { keys, pairs, gapMs }: Presses,
  watch: Watch,
): Promise<readonly KeyTimes[]> {
  await inPage("startRecording", watch);
  for (let pair = 0; pair < pairs; pair++) {
    for (const { key, mods } of keys) {
      await sendKey(window, key, mods);
      await sleep(gapMs());
    }
  }
  await sleep(LAST_KEY_RECORDED_MS);
  return inPage("recordedTimes");
}

export async function timePresses(session: Session, presses: Presses): Promise<Timed> {
  const alone = await press(session, presses, "keys alone");
  const watched = await press(session, presses, "blocked time too");
  return { alone, watched };
}

export function timedWhere(
  { alone, watched }: Timed,
  kept: (times: KeyTimes, index: number) => boolean,
): Timed {
  return { alone: alone.filter(kept), watched: watched.filter(kept) };
}

export function everyPressTimed({ alone, watched }: Timed, presses: number): boolean {
  return alone.length === presses && watched.length === presses;
}
