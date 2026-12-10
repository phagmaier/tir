import { type ChildProcess, spawn } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";

interface Mutation {
  name: string;
  file: string;
  find: string;
  replace: string;
  test: string;
}

type Outcome =
  | "killed"
  | "survived"
  | "did not build"
  | "did not finish"
  | "fails unmutated"
  | "pattern missing"
  | "pattern not unique";

interface Run {
  passed: boolean;
  finished: boolean;
  output: string;
}

const BUILD_FAILURE = /could not compile|Transform failed|Parse failure|Failed to parse/;
const SHOWN_LINES = 15;
const STOPPING_SIGNALS = ["SIGINT", "SIGTERM", "SIGHUP"] as const;

const specPath = process.argv[2];
if (!specPath) {
  console.error(
    "Usage: mise run mutate <mutations.json>, a JSON list of { name, file, find, replace, test }.\n" +
      "Each `find` must occur exactly once in `file`; `test` runs in a shell from the repository root.",
  );
  process.exit(2);
}
const mutations = JSON.parse(readFileSync(specPath, "utf8")) as Mutation[];

let stopped = false;
let running: ChildProcess | undefined;
let mutated: { file: string; original: Buffer } | undefined;

function restore() {
  if (!mutated) return;
  writeFileSync(mutated.file, mutated.original);
  mutated = undefined;
}

function signalGroup(child: ChildProcess, signal: NodeJS.Signals) {
  if (child.pid === undefined) return;
  try {
    process.kill(-child.pid, signal);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ESRCH") throw error;
  }
}

for (const signal of STOPPING_SIGNALS) {
  process.on(signal, () => {
    stopped = true;
    restore();
    if (running) signalGroup(running, signal);
  });
}

function run(test: string): Promise<Run> {
  const { promise, resolve } = Promise.withResolvers<Run>();
  const output: Buffer[] = [];
  const child = spawn(test, { shell: true, detached: true, stdio: ["ignore", "pipe", "pipe"] });
  running = child;
  const finish = (code: number | null) => {
    if (running === child) running = undefined;
    resolve({
      passed: code === 0,
      finished: code !== null,
      output: Buffer.concat(output).toString("utf8"),
    });
  };
  child.stdout.on("data", (chunk: Buffer) => output.push(chunk));
  child.stderr.on("data", (chunk: Buffer) => output.push(chunk));
  child.on("error", (error) => {
    output.push(Buffer.from(`${error}\n`));
    finish(null);
  });
  child.on("close", finish);
  return promise;
}

const unmutated = new Map<string, Run>();

async function baseline(test: string): Promise<Run> {
  const known = unmutated.get(test);
  if (known) return known;
  const result = await run(test);
  unmutated.set(test, result);
  return result;
}

async function attempt(mutation: Mutation): Promise<{ outcome: Outcome; output: string }> {
  const original = readFileSync(mutation.file);
  const text = original.toString("utf8");
  const found = text.split(mutation.find).length - 1;
  if (found === 0) return { outcome: "pattern missing", output: "" };
  if (found > 1) return { outcome: "pattern not unique", output: "" };
  const before = await baseline(mutation.test);
  if (!before.finished || stopped) return { outcome: "did not finish", output: before.output };
  if (!before.passed) return { outcome: "fails unmutated", output: before.output };
  mutated = { file: mutation.file, original };
  writeFileSync(
    mutation.file,
    text.replace(mutation.find, () => mutation.replace),
  );
  try {
    const after = await run(mutation.test);
    if (!after.finished) return { outcome: "did not finish", output: after.output };
    if (after.passed) return { outcome: "survived", output: after.output };
    return {
      outcome: BUILD_FAILURE.test(after.output) ? "did not build" : "killed",
      output: after.output,
    };
  } finally {
    restore();
  }
}

let unkilled = 0;
for (const mutation of mutations) {
  if (stopped) break;
  const { outcome, output } = await attempt(mutation);
  console.log(`${mutation.name}: ${outcome}`);
  if (outcome === "killed") continue;
  unkilled++;
  if (output) console.log(output.trimEnd().split("\n").slice(-SHOWN_LINES).join("\n"));
}
process.exitCode = unkilled > 0 || stopped ? 1 : 0;
