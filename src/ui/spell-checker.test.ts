import { afterEach, describe, expect, it, vi } from "vitest";
import { FailingWorker, inProcessWorker } from "./fixtures/workers.ts";
import { workerChecker } from "./spell-checker.ts";

afterEach(() => {
  loading.failure = null;
  loading.reads = 0;
  vi.unstubAllGlobals();
});

const loading = vi.hoisted(() => ({ failure: null as Error | null, reads: 0 }));

vi.mock("./dictionary.ts", async () => {
  const { bundledDictionary } = await import("./fixtures/dictionary.ts");
  return {
    loadDictionary: () => {
      loading.reads++;
      return new Promise((resolve, reject) =>
        setTimeout(() =>
          loading.failure ? reject(loading.failure) : resolve(bundledDictionary()),
        ),
      );
    },
  };
});

describe("checking spelling off the interface thread", () => {
  it("checks and finds spellings in the worker, with the dictionary it read once", async () => {
    vi.resetModules();
    const worker = await inProcessWorker(() => import("./spelling.worker.ts"));
    const checker = workerChecker(() => worker as unknown as Worker);
    expect(
      await checker.check([
        { type: "action", text: "Teh tide turns." },
        { type: "character", text: "Okafr" },
      ]),
    ).toEqual([[{ start: 0, end: 3, text: "Teh" }], [{ start: 0, end: 5, text: "Okafr" }]]);
    expect((await checker.suggest("okafr", ["okafor"], ["Halcyon"]))[0]).toBe("Okafor");
    expect((await checker.suggest("halcyn", [], ["Halcyon"]))[0]).toBe("Halcyon");
    expect(worker.posted).toHaveLength(3);
    expect(loading.reads).toBe(1);
  });

  it.each<[string, () => Promise<() => Worker>, unknown[][]]>([
    [
      "in the worker",
      async () => {
        const worker = await inProcessWorker(() => import("./spelling.worker.ts"));
        return () => worker as unknown as Worker;
      },
      [],
    ],
    [
      "on the interface thread when no worker starts, saying so",
      async () => () => {
        throw new Error("No workers here.");
      },
      [["Tir checks spelling on the interface thread:", new Error("No workers here.")]],
    ],
  ])("checks each element as the script shows it, %s", async (_, making, logged) => {
    vi.resetModules();
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const checker = workerChecker(await making());
    expect(
      await checker.check([
        { type: "action", text: "Teh tide turns on monday." },
        { type: "character", text: "monday" },
      ]),
    ).toEqual([
      [
        { start: 0, end: 3, text: "Teh" },
        { start: 18, end: 24, text: "monday" },
      ],
      [],
    ]);
    expect((await checker.suggest("okafr", ["okafor"], ["Halcyon"]))[0]).toBe("Okafor");
    expect((await checker.suggest("halcyn", [], ["Halcyon"]))[0]).toBe("Halcyon");
    expect(loading.reads).toBe(1);
    expect(error.mock.calls).toEqual(logged);
    error.mockRestore();
  });

  it("refuses a check the worker cannot make, with the worker's reason", async () => {
    vi.resetModules();
    loading.failure = new Error("The dictionary could not be loaded (404).");
    const worker = await inProcessWorker(() => import("./spelling.worker.ts"));
    const checker = workerChecker(() => worker as unknown as Worker);
    await expect(checker.check([{ type: "action", text: "Teh tide." }])).rejects.toThrow(
      "The dictionary could not be loaded (404).",
    );
    await expect(checker.suggest("teh", [], [])).rejects.toThrow(
      "The dictionary could not be loaded (404).",
    );
  });

  it("checks on the interface thread once the worker fails, for the waiting requests too", async () => {
    const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
    const worker = new FailingWorker();
    const checker = workerChecker(() => worker as unknown as Worker);
    const waiting = checker.check([{ type: "action", text: "Teh tide turns." }]);
    expect(worker.posted).toHaveLength(1);
    worker.fail();
    expect(await waiting).toEqual([[{ start: 0, end: 3, text: "Teh" }]]);
    expect((await checker.suggest("teh", [], []))[0]).toBe("the");
    expect(worker.posted).toHaveLength(1);
    quiet.mockRestore();
  });
});
