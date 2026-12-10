import { vi } from "vitest";

interface WorkerScope {
  onmessage: ((event: { data: unknown }) => unknown) | null;
}

export class InProcessWorker extends EventTarget {
  readonly posted: unknown[] = [];
  terminated = false;

  postMessage(data: unknown): void {
    this.posted.push(data);
    const scope = globalThis as unknown as WorkerScope;
    void Promise.resolve().then(() => scope.onmessage?.({ data: structuredClone(data) }));
  }

  answer(data: unknown): void {
    if (!this.terminated) this.dispatchEvent(new MessageEvent("message", { data }));
  }

  terminate(): void {
    this.terminated = true;
  }
}

export class FailingWorker extends EventTarget {
  readonly posted: unknown[] = [];
  terminated = false;

  postMessage(message: unknown): void {
    this.posted.push(message);
  }

  terminate(): void {
    this.terminated = true;
  }

  fail(): void {
    this.dispatchEvent(Object.assign(new Event("error"), { message: "failed to load" }));
  }
}

export async function inProcessWorker(load: () => Promise<unknown>): Promise<InProcessWorker> {
  const worker = new InProcessWorker();
  vi.stubGlobal("postMessage", (data: unknown) => worker.answer(structuredClone(data)));
  await load();
  return worker;
}
