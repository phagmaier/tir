import { isAbsolute } from "node:path";
import { focusWindow, mainWindowIfOnHyprland, type Window } from "./hyprland.ts";
import { loopbackListener, trialProcesses } from "./processes.ts";
import { sleep, waitFor } from "./waits.ts";

const INSPECTOR_PORT = 9339;
export const INSPECTOR = `127.0.0.1:${INSPECTOR_PORT}`;
const APP = "http://localhost:1420/";
const TARGET_NAMED_MS = 2_000;
const REPLY_MS = 15_000;
const NAVIGATION_MS = 500;
const LOAD_POLL_MS = 500;
const LOAD_POLLS = 60;

export function inspectorOwner(): number | undefined {
  return loopbackListener(INSPECTOR_PORT);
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
    if (owner === undefined || !trialProcesses(trial).includes(owner)) {
      throw new Error(`The inspector at ${INSPECTOR} does not belong to the Tir in ${trial}.`);
    }
    const hyprland = await mainWindowIfOnHyprland(trial);
    const listing = await (await fetch(`http://${INSPECTOR}/`)).text();
    const path = listing.match(/socket\/\d+\/\d+\/WebPage/g)?.at(-1);
    if (!path) throw new Error("No page in the inspector yet.");
    const socket = new WebSocket(`ws://${INSPECTOR}/${path}`);
    const opened = Promise.withResolvers<void>();
    socket.onopen = () => opened.resolve();
    socket.onerror = () => opened.reject(new Error(`Cannot reach the inspector at ${INSPECTOR}.`));
    await opened.promise;
    const page = new Page(socket, hyprland);
    try {
      if (inspectorOwner() !== owner) {
        throw new Error(`The inspector at ${INSPECTOR} no longer belongs to ${trial}.`);
      }
      await waitFor("the inspector to name a target", () => page.target !== "", TARGET_NAMED_MS);
    } catch (error) {
      page.close();
      throw error;
    }
    return page;
  }

  static async openWhen(trial: string, condition: string): Promise<Page | undefined> {
    const page = await Page.open(trial).catch(() => undefined);
    if (await page?.evaluate<boolean>(condition).catch(() => false)) return page;
    page?.close();
    return undefined;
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
    }, REPLY_MS);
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

  async evaluate<T>(expression: string): Promise<T> {
    const reply = await this.call("Runtime.evaluate", {
      expression: `Promise.resolve((${expression}))`,
    });
    const promise = reply.result?.wasThrown ? undefined : reply.result?.result?.objectId;
    const settled = promise
      ? await this.call("Runtime.awaitPromise", { promiseObjectId: promise, returnByValue: true })
      : reply;
    if (settled.error || settled.result?.wasThrown) {
      throw new Error(
        `${expression.slice(0, 60)}…: ${JSON.stringify(settled.error ?? settled.result)}`,
      );
    }
    return settled.result?.result?.value as T;
  }

  navigateWithoutReply(url: string): void {
    this.evaluate(`location.href = ${JSON.stringify(url)}`).catch(() => {});
  }
}

export async function usingPage<T>(
  opening: Promise<Page>,
  use: (page: Page) => Promise<T>,
): Promise<T> {
  const page = await opening;
  try {
    return await use(page);
  } finally {
    page.close();
  }
}

export async function navigate(trial: string, path: string, loaded: string): Promise<Page> {
  const leaving = await Page.open(trial);
  leaving.navigateWithoutReply(APP + path);
  await sleep(NAVIGATION_MS);
  leaving.close();
  for (let poll = 0; poll < LOAD_POLLS; poll++) {
    await sleep(LOAD_POLL_MS);
    const page = await Page.openWhen(trial, loaded);
    if (page) return page;
  }
  throw new Error(`The trial did not load ${APP}${path} (is it the dev build?).`);
}

export async function load(trial: string, query: string): Promise<Page> {
  const loaded = `!!globalThis.tirView && location.search === ${JSON.stringify(query)}`;
  const page = await navigate(trial, query, loaded);
  try {
    if (page.hyprland) await focusWindow(page.hyprland);
  } catch (error) {
    page.close();
    throw error;
  }
  return page;
}

export function until(
  page: Page,
  description: string,
  condition: string,
  ms = 5_000,
): Promise<void> {
  return waitFor(description, () => page.evaluate<boolean>(condition), ms);
}
