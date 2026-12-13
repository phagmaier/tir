import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { TIR_WINDOW_TITLE } from "../hyprland.ts";
import { type Page, until } from "../inspector.ts";
import { sleep } from "../waits.ts";
import { DISPLAY, fromFlakeNixpkgs } from "./display.ts";

const RESIZED_MS = 5_000;
const RESIZE_SETTLE_MS = 500;

export class TirWindow {
  readonly id: string;
  private readonly xdotool: string;

  constructor() {
    const { xdotool } = fromFlakeNixpkgs(["xdotool"]);
    this.xdotool = join(xdotool, "bin", "xdotool");
    this.id = this.xdo("search", "--name", `^${TIR_WINDOW_TITLE}$`).split("\n").at(-1) ?? "";
  }

  xdo(...args: string[]): string {
    return execFileSync(this.xdotool, args, {
      env: { ...process.env, DISPLAY },
      encoding: "utf8",
    }).trim();
  }

  async resize(page: Page, width: number, height: number): Promise<void> {
    this.xdo("windowsize", this.id, String(width), String(height));
    await until(
      page,
      `a ${width} by ${height} window`,
      `innerWidth === ${width} && innerHeight === ${height}`,
      RESIZED_MS,
    );
    await sleep(RESIZE_SETTLE_MS);
  }

  pointAt(x: number, y: number): void {
    this.xdo("mousemove", "--window", this.id, String(Math.round(x)), String(Math.round(y)));
  }
}
