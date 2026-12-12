import { existsSync, mkdirSync } from "node:fs";
import { expect, test } from "vitest";
import { waitingProcess } from "../fixtures/waiting-process.ts";
import { inAnEmptyKit } from "./fixtures/empty-kit.ts";

const trial = await inAnEmptyKit(() => import("./trial.ts"));

test("the working trial is not removed while a process runs in it", async () => {
  mkdirSync(trial.TRIAL, { recursive: true });
  const running = await waitingProcess({ TIR_CONFIG_DIR: trial.TRIAL });
  expect(() => trial.removeTrial()).toThrow(`first (processes ${running}).`);
  expect(existsSync(trial.TRIAL)).toBe(true);
});

test("the other machine pushes a file inside its clone", () => {
  trial.git(["init", "--bare", "--quiet", "--initial-branch=main", trial.REMOTE]);
  trial.pushFromOtherMachine("Salt Line/notes.txt", "Changed elsewhere.\n");
  expect(trial.git(["-C", trial.REMOTE, "show", "main:Salt Line/notes.txt"])).toBe(
    "Changed elsewhere.\n",
  );
});

test.each([".", "./", "", "Salt Line/.."])(
  "the other machine refuses to write its clone's own folder, given as %j",
  (path) => {
    expect(() => trial.pushFromOtherMachine(path, "")).toThrow(
      `${JSON.stringify(path)} is not a path inside the other machine's clone.`,
    );
  },
);

test.each(["..", "../beside.txt", "Salt Line/../../beside.txt", "/elsewhere.txt"])(
  "the other machine refuses %j, outside its clone",
  (path) => {
    expect(() => trial.pushFromOtherMachine(path, "")).toThrow("is not a path inside");
  },
);

test.each([".git/config", "Salt Line/.git/config"])(
  "the other machine refuses %j, in a Git folder",
  (path) => {
    expect(() => trial.pushFromOtherMachine(path, "")).toThrow("is not a path inside");
  },
);
