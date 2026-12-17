import { type Page, until } from "../../inspector.ts";
import { sleep } from "../../waits.ts";
import type { Run } from "../capture.ts";
import { SALT_LINE } from "../library.ts";
import { glanceUntil } from "../trial.ts";
import { TirWindow } from "../window.ts";

const OPEN_PROJECT = SALT_LINE.info.name;
const OPEN_PROJECT_SHOWN_MS = 30_000;
const KEY_GAP_MS = 150;
const TYPED_KEY_DELAY_MS = 30;
const TYPED_SETTLE_MS = 200;
const POINTER_SETTLE_MS = 80;
const CLICK_SETTLE_MS = 250;
const DRAG_MOVES = 8;
const DRAG_MOVE_MS = 60;
const DRAG_HELD_MS = 30_000;
const STEP_SETTLE_MS = 300;
const IDLE_MS = 30_000;
const IDLE_SETTLE_MS = 500;
const NATIVE_DIALOG_MS = 15_000;
const NATIVE_DIALOG_SETTLE_MS = 700;
const ACTIVE_WINDOW_POLL_MS = 100;
const FOCUS_TEXT_SHOWN = 40;
const CLICK_INSET_PX = 12;

const WINDOW_BUSY = [
  "#topbar[inert]",
  "#sidebar[inert]",
  "#canvas[inert]",
  "#statusbar[inert]",
  "#projects[aria-busy]",
].join(", ");

const countedIdentities = (offset: number) => `(() => {
  const random = crypto.getRandomValues.bind(crypto);
  let drawn = 0;
  crypto.getRandomValues = (bytes) => {
    if (bytes instanceof Uint8Array && bytes.length === 16) {
      bytes.fill(++drawn);
      bytes[0] += ${offset};
      return bytes;
    }
    return random(bytes);
  };
  return true;
})()`;

const FOCUSED = `(() => {
  const focused = document.activeElement;
  if (!focused) return "none";
  const text = (focused.textContent ?? "").trim().slice(0, ${FOCUS_TEXT_SHOWN});
  return focused.tagName + "#" + focused.id + "." + focused.className + " " + text;
})()`;

function clickPointIn(selector: string, text: string | null): string {
  return `(() => {
    const text = ${JSON.stringify(text)};
    const shown = [...document.querySelectorAll(${JSON.stringify(selector)})].filter(
      (element) => element.getClientRects().length > 0,
    );
    const target =
      text === null ? shown[0] : shown.find((element) => element.textContent.trim().startsWith(text));
    if (!target) return null;
    target.scrollIntoView({ block: "nearest" });
    const box = target.getBoundingClientRect();
    return { x: box.left + Math.min(box.width / 2, ${CLICK_INSET_PX}), y: box.top + box.height / 2 };
  })()`;
}

export type Pictures = "chosen steps" | "every step";

export interface Point {
  readonly x: number;
  readonly y: number;
}

export class Driver {
  private readonly page: Page;
  private readonly run: Run;
  private readonly pictures: Pictures;
  private readonly window = new TirWindow();
  readonly bookmarked: boolean;

  private constructor(page: Page, run: Run, pictures: Pictures, bookmarked: boolean) {
    this.page = page;
    this.run = run;
    this.pictures = pictures;
    this.bookmarked = bookmarked;
  }

  static async start(
    page: Page,
    run: Run,
    pictures: Pictures,
    offset = 0,
    bookmarked = false,
  ): Promise<Driver> {
    const driver = new Driver(page, run, pictures, bookmarked);
    await driver.until(
      `${OPEN_PROJECT} to open`,
      `document.getElementById("title").textContent === ${JSON.stringify(OPEN_PROJECT)}`,
      OPEN_PROJECT_SHOWN_MS,
    );
    await page.evaluate(countedIdentities(offset));
    return driver;
  }

  until(description: string, condition: string, ms?: number): Promise<void> {
    return until(this.page, description, condition, ms);
  }

  glanceUntil(description: string, condition: string): Promise<void> {
    return glanceUntil(this.page, description, condition);
  }

  resize(width: number, height: number): Promise<void> {
    return this.window.resize(this.page, width, height);
  }

  evaluate<T>(expression: string): Promise<T> {
    return this.page.evaluate<T>(expression);
  }

  async json<T>(expression: string): Promise<T> {
    return JSON.parse(
      await this.page.evaluate<string>(`(async () => JSON.stringify(await (${expression})))()`),
    ) as T;
  }

  async key(...keys: string[]): Promise<void> {
    for (const key of keys) {
      this.window.xdo("key", "--clearmodifiers", key);
      await sleep(KEY_GAP_MS);
    }
  }

  async type(text: string): Promise<void> {
    this.window.xdo("type", "--delay", String(TYPED_KEY_DELAY_MS), text);
    await sleep(TYPED_SETTLE_MS);
  }

  async focusScript(): Promise<void> {
    await this.page.evaluate("(tirView.focus(), true)");
  }

  async clickOn(selector: string, text?: string): Promise<void> {
    const point = await this.json<Point | null>(clickPointIn(selector, text ?? null));
    if (!point) throw new Error(`Nothing to click: ${selector} ${text ?? ""}`);
    this.window.pointAt(point.x, point.y);
    await sleep(POINTER_SETTLE_MS);
    this.window.xdo("click", "1");
    await sleep(CLICK_SETTLE_MS);
  }

  async dragUntil(from: Point, to: Point, description: string, condition: string): Promise<void> {
    this.window.pointAt(from.x, from.y);
    await sleep(POINTER_SETTLE_MS);
    this.window.xdo("mousedown", "1");
    try {
      for (let move = 1; move <= DRAG_MOVES; move++) {
        const part = move / DRAG_MOVES;
        this.window.pointAt(from.x + (to.x - from.x) * part, from.y + (to.y - from.y) * part);
        await sleep(DRAG_MOVE_MS);
      }
      await this.until(description, condition, DRAG_HELD_MS);
    } finally {
      this.window.xdo("mouseup", "1");
    }
    await sleep(CLICK_SETTLE_MS);
  }

  async idle(): Promise<void> {
    await this.until(
      "the window to accept input",
      `!document.querySelector(${JSON.stringify(WINDOW_BUSY)})`,
      IDLE_MS,
    );
    await sleep(IDLE_SETTLE_MS);
  }

  async step(name: string, { picture = false }: { picture?: boolean } = {}): Promise<void> {
    await sleep(STEP_SETTLE_MS);
    this.run.note(`${name}: ${await this.page.evaluate<string>(FOCUSED)}`);
    await this.run.capture(this.page, name, {
      picture: picture || this.pictures === "every step",
    });
  }

  private activeWindowIfAny(): string | undefined {
    try {
      return this.window.xdo("getactivewindow");
    } catch {
      return undefined;
    }
  }

  async nativeDialog(): Promise<void> {
    const deadline = Date.now() + NATIVE_DIALOG_MS;
    while (Date.now() < deadline) {
      const active = this.activeWindowIfAny();
      if (active && active !== this.window.id) {
        await sleep(NATIVE_DIALOG_SETTLE_MS);
        return;
      }
      await sleep(ACTIVE_WINDOW_POLL_MS);
    }
    throw new Error("No native dialog opened.");
  }
}
