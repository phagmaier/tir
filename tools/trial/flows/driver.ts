import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { TIR_WINDOW_TITLE } from "../../hyprland.ts";
import { type Page, until } from "../../inspector.ts";
import { sleep } from "../../waits.ts";
import type { Run } from "../capture.ts";
import { DISPLAY, fromFlakeNixpkgs } from "../display.ts";
import { SALT_LINE } from "../library.ts";
import { EXPORTS, glanceUntil, TRIAL } from "../trial.ts";

const OPEN_PROJECT = SALT_LINE.info.name;
const OPEN_PROJECT_SHOWN_MS = 30_000;
const KEY_GAP_MS = 150;
const TYPED_KEY_DELAY_MS = 30;
const TYPED_SETTLE_MS = 200;
const POINTER_SETTLE_MS = 80;
const CLICK_SETTLE_MS = 250;
const STEP_SETTLE_MS = 300;
const IDLE_MS = 30_000;
const IDLE_SETTLE_MS = 500;
const NATIVE_DIALOG_MS = 15_000;
const NATIVE_DIALOG_SETTLE_MS = 700;
const ACTIVE_WINDOW_POLL_MS = 100;
const FOCUS_TEXT_SHOWN = 40;
const CLICK_INSET_PX = 12;
const RESIZED_MS = 5_000;
const RESIZE_SETTLE_MS = 500;

const WINDOW_BUSY = [
  "#topbar[inert]",
  "#sidebar[inert]",
  "#canvas[inert]",
  "#statusbar[inert]",
  "#projects[aria-busy]",
].join(", ");

const COUNTED_IDENTITIES = `(() => {
  const random = crypto.getRandomValues.bind(crypto);
  let drawn = 0;
  crypto.getRandomValues = (bytes) => {
    if (bytes instanceof Uint8Array && bytes.length === 16) {
      bytes.fill(++drawn);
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

export class Driver {
  private readonly page: Page;
  private readonly run: Run;
  private readonly pictures: Pictures;
  private readonly xdotool: string;
  private readonly window: string;

  private constructor(page: Page, run: Run, pictures: Pictures, xdotool: string) {
    this.page = page;
    this.run = run;
    this.pictures = pictures;
    this.xdotool = xdotool;
    this.window = this.xdo("search", "--name", `^${TIR_WINDOW_TITLE}$`).split("\n").at(-1) ?? "";
  }

  static async start(page: Page, run: Run, pictures: Pictures): Promise<Driver> {
    const { xdotool } = fromFlakeNixpkgs(["xdotool"]);
    const driver = new Driver(page, run, pictures, join(xdotool, "bin", "xdotool"));
    await driver.until(
      `${OPEN_PROJECT} to open`,
      `document.getElementById("title").textContent === ${JSON.stringify(OPEN_PROJECT)}`,
      OPEN_PROJECT_SHOWN_MS,
    );
    await page.evaluate(COUNTED_IDENTITIES);
    return driver;
  }

  private xdo(...args: string[]): string {
    return execFileSync(this.xdotool, args, {
      env: { ...process.env, DISPLAY },
      encoding: "utf8",
    }).trim();
  }

  until(description: string, condition: string, ms?: number): Promise<void> {
    return until(this.page, description, condition, ms);
  }

  glanceUntil(description: string, condition: string): Promise<void> {
    return glanceUntil(this.page, description, condition);
  }

  async resize(width: number, height: number): Promise<void> {
    this.xdo("windowsize", this.window, String(width), String(height));
    await this.until(
      `a ${width} by ${height} window`,
      `innerWidth === ${width} && innerHeight === ${height}`,
      RESIZED_MS,
    );
    await sleep(RESIZE_SETTLE_MS);
  }

  evaluate<T>(expression: string): Promise<T> {
    return this.page.evaluate<T>(expression);
  }

  async json<T>(expression: string): Promise<T> {
    return JSON.parse(await this.page.evaluate<string>(`JSON.stringify(${expression})`)) as T;
  }

  async key(...keys: string[]): Promise<void> {
    for (const key of keys) {
      this.xdo("key", "--clearmodifiers", key);
      await sleep(KEY_GAP_MS);
    }
  }

  async type(text: string): Promise<void> {
    this.xdo("type", "--delay", String(TYPED_KEY_DELAY_MS), text);
    await sleep(TYPED_SETTLE_MS);
  }

  async focusScript(): Promise<void> {
    await this.page.evaluate("(tirView.focus(), true)");
  }

  async clickOn(selector: string, text?: string): Promise<void> {
    const point = await this.json<{ x: number; y: number } | null>(
      clickPointIn(selector, text ?? null),
    );
    if (!point) throw new Error(`Nothing to click: ${selector} ${text ?? ""}`);
    this.xdo(
      "mousemove",
      "--window",
      this.window,
      ...[point.x, point.y].map(Math.round).map(String),
    );
    await sleep(POINTER_SETTLE_MS);
    this.xdo("click", "1");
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
      return this.xdo("getactivewindow");
    } catch {
      return undefined;
    }
  }

  async nativeDialog(): Promise<void> {
    const deadline = Date.now() + NATIVE_DIALOG_MS;
    while (Date.now() < deadline) {
      const active = this.activeWindowIfAny();
      if (active && active !== this.window) {
        await sleep(NATIVE_DIALOG_SETTLE_MS);
        return;
      }
      await sleep(ACTIVE_WINDOW_POLL_MS);
    }
    throw new Error("No native dialog opened.");
  }

  async saveAs(file: string): Promise<void> {
    await this.nativeDialog();
    await this.key("ctrl+a");
    await this.type(join(TRIAL, EXPORTS, file));
    await this.key("Return");
    await this.idle();
  }
}
