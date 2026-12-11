/**
 * Drives the running dev app through WebKitGTK's remote inspector and sends
 * it keys through Hyprland's dispatcher. The window helpers find and close
 * a trial's windows, native dialogs included.
 * Follow the isolated launch in docs/development.md#measuring-the-editor.
 */
import { execFile } from "node:child_process";
import { readdirSync, readFileSync, readlinkSync } from "node:fs";
import { isAbsolute } from "node:path";
import { promisify } from "node:util";

const INSPECTOR_PORT = 9339;
export const INSPECTOR = `127.0.0.1:${INSPECTOR_PORT}`;
const APP = "http://localhost:1420/";
const exec = promisify(execFile);

export function sleep(ms: number): Promise<void> {
  const { promise, resolve } = Promise.withResolvers<void>();
  setTimeout(resolve, ms);
  return promise;
}

// An agent's shell may lack Hyprland's instance variable; its folder names it.
function hyprlandEnv() {
  return process.env.HYPRLAND_INSTANCE_SIGNATURE
    ? process.env
    : {
        ...process.env,
        HYPRLAND_INSTANCE_SIGNATURE: readdirSync(`${process.env.XDG_RUNTIME_DIR}/hypr`)[0],
      };
}

export async function dispatch(command: string): Promise<void> {
  await exec("hyprctl", ["dispatch", command], { env: hyprlandEnv() });
}

/** A window as `hyprctl clients -j` lists it. */
export interface Window {
  readonly address: string;
  readonly title: string;
  readonly pid: number;
  readonly at: readonly [number, number];
  readonly size: readonly [number, number];
}

/**
 * The windows of the Tir started with `TIR_CONFIG_DIR=trial`: its main
 * window and any native dialog it has open, which share its process.
 * Target them by address, never by the shared title "Tir".
 */
export async function trialWindows(trial: string): Promise<Window[]> {
  const { stdout } = await exec("hyprctl", ["clients", "-j"], { env: hyprlandEnv() });
  return (JSON.parse(stdout) as Window[]).filter((window) => runsTrial(window.pid, trial));
}

function environmentUnlessGoneOrForeign(pid: number): string[] {
  try {
    return readFileSync(`/proc/${pid}/environ`, "utf8").split("\0");
  } catch {
    return [];
  }
}

function runsTrial(pid: number, trial: string): boolean {
  return environmentUnlessGoneOrForeign(pid).includes(`TIR_CONFIG_DIR=${trial}`);
}

export function processesWith(entry: string): number[] {
  return readdirSync("/proc")
    .filter((name) => /^\d+$/.test(name))
    .map(Number)
    .filter((pid) => environmentUnlessGoneOrForeign(pid).includes(entry));
}

export function trialProcesses(trial: string): number[] {
  return processesWith(`TIR_CONFIG_DIR=${trial}`);
}

export function inspectorOwner(): number | undefined {
  // /proc/net/tcp lists the local address, state and inode in columns 2, 4 and 10.
  const loopback = `0100007F:${INSPECTOR_PORT.toString(16).toUpperCase()}`;
  const listeners = readFileSync("/proc/self/net/tcp", "utf8")
    .trim()
    .split("\n")
    .map((line) => line.trim().split(/\s+/))
    .filter((fields) => fields[1] === loopback && fields[3] === "0A");
  const inode = listeners[0]?.[9];
  if (listeners.length !== 1 || !inode) return undefined;
  const socket = `socket:[${inode}]`;
  const holds = (dir: string, fd: string) => {
    try {
      return readlinkSync(`${dir}/${fd}`) === socket;
    } catch {
      // The process closed this descriptor while we were looking.
      return false;
    }
  };
  for (const pid of readdirSync("/proc").filter((name) => /^\d+$/.test(name))) {
    const dir = `/proc/${pid}/fd`;
    try {
      if (readdirSync(dir).some((fd) => holds(dir, fd))) return Number(pid);
    } catch {
      // Gone, or another user's process.
    }
  }
  return undefined;
}

/**
 * Sends `key`, an XKB name such as "Return" or "BackSpace", to `window`,
 * focused or not. In a GTK file dialog `wtype`'s named keys did not arrive.
 */
export function sendKey(window: Window, key: string, mods = ""): Promise<void> {
  return dispatch(
    `hl.dsp.send_shortcut({ window = "address:${window.address}", mods = "${mods}", key = "${key}" })`,
  );
}

/** Asks `window` to close, as its close button does: Tir saves first, or asks. */
export function closeWindow(window: Window): Promise<void> {
  return dispatch(`hl.dsp.window.close({ window = "address:${window.address}" })`);
}

interface Message {
  id?: number;
  method?: string;
  params?: { message?: string; targetInfo?: { targetId: string } };
  result?: {
    result?: { value?: unknown; objectId?: string; className?: string };
    dataURL?: string;
    wasThrown?: boolean;
  };
  error?: unknown;
}

/**
 * The page in the WebKit inspector. WebKitGTK's remote inspector reaches the
 * page only through `Target.sendMessageToTarget`; replies come back as
 * `Target.dispatchMessageFromTarget` events.
 */
export class Page {
  private target = "";
  private next = 1;
  private readonly waiting = new Map<number, (message: Message) => void>();
  private readonly socket: WebSocket;
  readonly hyprland: Window | undefined;

  private constructor(socket: WebSocket, hyprland: Window | undefined) {
    this.socket = socket;
    this.hyprland = hyprland;
    socket.onmessage = ({ data }) => {
      const outer = JSON.parse(String(data)) as Message;
      if (outer.method === "Target.targetCreated") {
        this.target = outer.params?.targetInfo?.targetId ?? "";
      } else if (outer.method === "Target.dispatchMessageFromTarget") {
        const inner = JSON.parse(outer.params?.message ?? "{}") as Message;
        if (inner.id !== undefined) this.waiting.get(inner.id)?.(inner);
      }
    };
  }

  get window(): Window {
    if (!this.hyprland) throw new Error("The trial has no Hyprland window to send keys to.");
    return this.hyprland;
  }

  static async open(trial: string): Promise<Page> {
    if (!isAbsolute(trial)) throw new Error("Give the absolute path of an isolated trial.");
    const owner = inspectorOwner();
    if (owner === undefined || !runsTrial(owner, trial)) {
      throw new Error(`The inspector at ${INSPECTOR} does not belong to the Tir in ${trial}.`);
    }
    const windows = (await trialWindows(trial).catch(() => [])).filter(
      ({ title }) => title === "Tir",
    );
    const listing = await (await fetch(`http://${INSPECTOR}/`)).text();
    const path = listing.match(/socket\/\d+\/\d+\/WebPage/g)?.at(-1);
    if (!path) throw new Error("No page in the inspector yet.");
    const socket = new WebSocket(`ws://${INSPECTOR}/${path}`);
    const opened = Promise.withResolvers<void>();
    socket.onopen = () => opened.resolve();
    socket.onerror = () => opened.reject(new Error(`Cannot reach the inspector at ${INSPECTOR}.`));
    await opened.promise;
    if (inspectorOwner() !== owner) {
      socket.close();
      throw new Error(`The inspector at ${INSPECTOR} no longer belongs to ${trial}.`);
    }
    const page = new Page(socket, windows.length === 1 ? windows[0] : undefined);
    for (let i = 0; i < 40 && !page.target; i++) await sleep(50);
    if (!page.target) {
      // An open socket keeps the next connection from being named the target.
      socket.close();
      throw new Error("The inspector named no target.");
    }
    return page;
  }

  close(): void {
    this.socket.close();
  }

  async picture(): Promise<Buffer> {
    const [width, height] = await this.evaluate<[number, number]>("[innerWidth, innerHeight]");
    const reply = await this.call("Page.snapshotRect", {
      x: 0,
      y: 0,
      width,
      height,
      coordinateSystem: "Viewport",
    });
    const url = reply.result?.dataURL;
    if (!url) throw new Error(`Page.snapshotRect: ${JSON.stringify(reply.error ?? reply.result)}`);
    return Buffer.from(url.slice(url.indexOf(",") + 1), "base64");
  }

  private call(method: string, params: object): Promise<Message> {
    const id = this.next++;
    const message = JSON.stringify({ id, method, params });
    const reply = Promise.withResolvers<Message>();
    const timer = setTimeout(() => {
      this.waiting.delete(id);
      reply.reject(new Error(`${method} timed out`));
    }, 15_000);
    this.waiting.set(id, (answer) => {
      clearTimeout(timer);
      this.waiting.delete(id);
      reply.resolve(answer);
    });
    this.socket.send(
      JSON.stringify({
        id,
        method: "Target.sendMessageToTarget",
        params: { targetId: this.target, message },
      }),
    );
    return reply.promise;
  }

  /**
   * Evaluates an expression in the page, waiting for it if it is a promise.
   * The value comes back as JSON. Runtime.evaluate returns a promise only as
   * a reference, so every result is wrapped in one and awaited.
   */
  async evaluate<T>(expression: string): Promise<T> {
    let reply = await this.call("Runtime.evaluate", {
      expression: `Promise.resolve((${expression}))`,
    });
    const promise = reply.result?.result;
    if (promise?.objectId && !reply.result?.wasThrown) {
      reply = await this.call("Runtime.awaitPromise", {
        promiseObjectId: promise.objectId,
        returnByValue: true,
      });
    }
    if (reply.error || reply.result?.wasThrown) {
      throw new Error(
        `${expression.slice(0, 60)}…: ${JSON.stringify(reply.error ?? reply.result)}`,
      );
    }
    return reply.result?.result?.value as T;
  }
}

/** Loads the app at `query` (such as `?fixture=feature`) and focuses its window. */
export async function load(trial: string, query: string): Promise<Page> {
  const old = await Page.open(trial);
  // The page navigates away before it can reply.
  old.evaluate(`location.href = ${JSON.stringify(APP + query)}`).catch(() => {});
  await sleep(500);
  old.close();
  for (let attempt = 0; attempt < 60; attempt++) {
    await sleep(500);
    let page: Page | undefined;
    try {
      page = await Page.open(trial);
      const ready = `!!globalThis.tirView && location.search === ${JSON.stringify(query)}`;
      if (await page.evaluate<boolean>(ready)) {
        if (page.hyprland) {
          await dispatch(`hl.dsp.focus({ window = "address:${page.hyprland.address}" })`);
        }
        return page;
      }
    } catch {
      // The page is still loading.
    }
    // An open connection keeps the next one from being named the target.
    page?.close();
  }
  throw new Error(`The app did not load ${query} with tirView (is it the dev build?).`);
}

export async function waitFor(
  description: string,
  holds: () => boolean | Promise<boolean>,
  ms: number,
  every = 50,
): Promise<void> {
  const deadline = Date.now() + ms;
  do {
    if (await holds()) return;
    await sleep(every);
  } while (Date.now() < deadline);
  throw new Error(`Timed out waiting for ${description}.`);
}

export function until(
  page: Page,
  description: string,
  condition: string,
  ms = 5_000,
): Promise<void> {
  return waitFor(description, () => page.evaluate<boolean>(condition), ms);
}
