import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";

interface Mutation {
  name: string;
  file: string;
  find: string;
  replace: string;
  test: string;
}

type Outcome = "killed" | "survived" | "did not build" | "pattern missing" | "pattern not unique";

const BUILD_FAILURE = /could not compile|Transform failed|Parse failure|Failed to parse/;
const SHOWN_LINES = 15;

const specPath = process.argv[2];
if (!specPath) {
  console.error(
    "Usage: mise run mutate <mutations.json>, a JSON list of { name, file, find, replace, test }.\n" +
      "Each `find` must occur exactly once in `file`; `test` runs in a shell from the repository root.",
  );
  process.exit(2);
}
const mutations = JSON.parse(readFileSync(specPath, "utf8")) as Mutation[];

let interrupted = false;
process.on("SIGINT", () => {
  interrupted = true;
});

function attempt(mutation: Mutation): { outcome: Outcome; output: string } {
  const original = readFileSync(mutation.file, "utf8");
  const found = original.split(mutation.find).length - 1;
  if (found === 0) return { outcome: "pattern missing", output: "" };
  if (found > 1) return { outcome: "pattern not unique", output: "" };
  writeFileSync(
    mutation.file,
    original.replace(mutation.find, () => mutation.replace),
  );
  try {
    const run = spawnSync(mutation.test, { shell: true, encoding: "utf8", maxBuffer: 1 << 28 });
    const output = `${run.stdout}${run.stderr}`;
    if (run.status === 0) return { outcome: "survived", output };
    return { outcome: BUILD_FAILURE.test(output) ? "did not build" : "killed", output };
  } finally {
    writeFileSync(mutation.file, original);
  }
}

let unkilled = 0;
for (const mutation of mutations) {
  if (interrupted) break;
  const { outcome, output } = attempt(mutation);
  console.log(`${mutation.name}: ${outcome}`);
  if (outcome === "killed") continue;
  unkilled++;
  if (output) console.log(output.trimEnd().split("\n").slice(-SHOWN_LINES).join("\n"));
}
process.exitCode = unkilled > 0 || interrupted ? 1 : 0;
