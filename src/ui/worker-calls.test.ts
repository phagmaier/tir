import { afterEach, expect, it, vi } from "vitest";
import { flush } from "./fixtures/waits.ts";
import { FailingWorker, inProcessWorker } from "./fixtures/workers.ts";
import { answerCalls, WorkerCalls } from "./worker-calls.ts";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const FALLING_BACK = "Answering on the interface thread.";

interface Call {
  readonly id: number;
  readonly request: number;
}

type Reply = { readonly answer: string } | { readonly error: string };

interface Outcome {
  answer?: string;
  error?: string;
}

const answeringHere = () => vi.fn(async (request: number) => `here ${request}`);

function outcome(answer: Promise<string>): Outcome {
  const seen: Outcome = {};
  void answer.then(
    (made) => {
      seen.answer = made;
    },
    (error: Error) => {
      seen.error = error.message;
    },
  );
  return seen;
}

function answerAt(worker: FailingWorker, index: number, reply: (request: number) => Reply): void {
  const call = (worker.posted as Call[])[index];
  if (!call) throw new Error(`No call ${index} was posted.`);
  const data = { id: call.id, ...reply(call.request) };
  worker.dispatchEvent(new MessageEvent("message", { data }));
}

function callingWorker() {
  const here = answeringHere();
  const worker = new FailingWorker();
  const calls = new WorkerCalls(() => worker as unknown as Worker, here, FALLING_BACK);
  return { worker, calls, here };
}

it("answers each call in flight with its own answer, in whatever order the worker answers", async () => {
  const { worker, calls, here } = callingWorker();
  const seen = [1, 2, 3].map((request) => outcome(calls.call(request)));
  for (const index of [2, 0, 1]) answerAt(worker, index, (n) => ({ answer: `worker ${n}` }));
  await flush();
  expect(seen).toEqual([{ answer: "worker 1" }, { answer: "worker 2" }, { answer: "worker 3" }]);
  expect(here).not.toHaveBeenCalled();
});

it("rejects only the call the worker answers with an error, with the worker's message", async () => {
  const { worker, calls } = callingWorker();
  const seen = [1, 2].map((request) => outcome(calls.call(request)));
  answerAt(worker, 1, () => ({ error: "No such font." }));
  answerAt(worker, 0, (n) => ({ answer: `worker ${n}` }));
  await flush();
  expect(seen).toEqual([{ answer: "worker 1" }, { error: "No such font." }]);
});

it("answers the waiting calls on the interface thread when the worker fails, and later calls there without posting", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  const { worker, calls } = callingWorker();
  const seen = [1, 2].map((request) => outcome(calls.call(request)));
  worker.fail();
  expect(worker.terminated).toBe(true);
  const later = outcome(calls.call(3));
  expect(worker.posted).toHaveLength(2);
  await flush();
  expect(seen).toEqual([{ answer: "here 1" }, { answer: "here 2" }]);
  expect(later).toEqual({ answer: "here 3" });
});

it("hands the interface thread only the calls the worker had not answered when it fails", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  const { worker, calls, here } = callingWorker();
  const seen = [1, 2].map((request) => outcome(calls.call(request)));
  answerAt(worker, 0, (n) => ({ answer: `worker ${n}` }));
  worker.fail();
  await flush();
  expect(seen).toEqual([{ answer: "worker 1" }, { answer: "here 2" }]);
  expect(here.mock.calls).toEqual([[2]]);
});

it("answers every call on the interface thread when no worker can be made", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  const calls = new WorkerCalls(
    () => {
      throw new Error("Workers are not allowed here.");
    },
    answeringHere(),
    FALLING_BACK,
  );
  expect(await Promise.all([calls.call(1), calls.call(2)])).toEqual(["here 1", "here 2"]);
});

it("ends the worker, and answers later calls on the interface thread", async () => {
  const { worker, calls } = callingWorker();
  calls.end();
  expect(worker.terminated).toBe(true);
  const later = outcome(calls.call(1));
  expect(worker.posted).toEqual([]);
  await flush();
  expect(later).toEqual({ answer: "here 1" });
});

it("answers calls inside the worker, and posts back the reason a request has no answer", async () => {
  const worker = await inProcessWorker(async () =>
    answerCalls((request: number) => {
      if (request < 0) throw new Error(`Page ${request} does not exist.`);
      return `worker ${request}`;
    }),
  );
  const calls = new WorkerCalls(() => worker as unknown as Worker, answeringHere(), FALLING_BACK);
  const seen = [1, -1].map((request) => outcome(calls.call(request)));
  await flush();
  expect(seen).toEqual([{ answer: "worker 1" }, { error: "Page -1 does not exist." }]);
});
