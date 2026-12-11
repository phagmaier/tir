import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Page } from "../inspector.ts";
import { Run } from "./capture.ts";
import { startDisplay, stopDisplay } from "./display.ts";
import { drafts } from "./flows/drafts.ts";
import { type Flow, runFlow } from "./flows/flow.ts";
import { projects } from "./flows/projects.ts";
import { sidebar } from "./flows/sidebar.ts";
import { surfaces } from "./flows/surfaces.ts";
import { sync } from "./flows/sync.ts";
import { close, launch } from "./launch.ts";
import { prepare, pushFromOtherMachine, RUNS, reset, TRIAL } from "./trial.ts";

const FLOWS: ReadonlyMap<string, Flow> = new Map([
  ["drafts", drafts],
  ["projects", projects],
  ["sidebar", sidebar],
  ["surfaces", surfaces],
  ["sync", sync],
]);

const USAGE = `Usage: mise run trial <command>
  prepare                                     build the pristine trial
  reset                                       copy it to the trial folder and print that
  display start|stop                          start or stop the private X display
  launch                                      run Tir there and return once its page loads
  close                                       close Tir's window and wait until it exits
  capture <run> <step> [--picture] [<css>…]   record the page (default body) and files
  commands <run>                              run and record the scripted library commands
  flow <flow> <run> [--pictures]              reset, launch, drive and record a kept flow, close
  other <path> [<file>]                       push a file from the stand-in other machine
  diff <run> <run>                            compare two runs
Flows: ${[...FLOWS.keys()].join(", ")}`;

async function onPage(use: (page: Page) => Promise<string>): Promise<void> {
  const page = await Page.open(TRIAL);
  try {
    console.log(await use(page));
  } finally {
    page.close();
  }
}

const [command, ...rest] = process.argv.slice(2);
const [first, second, ...others] = rest;
const flow = first === undefined ? undefined : FLOWS.get(first);
if (command === "prepare" && !first) console.log(prepare());
else if (command === "reset" && !first) console.log(reset());
else if (command === "display" && first === "start" && !second) console.log(await startDisplay());
else if (command === "display" && first === "stop" && !second) console.log(await stopDisplay());
else if (command === "launch" && !first) console.log(await launch());
else if (command === "close" && !first) console.log(await close());
else if (command === "capture" && first && second) {
  const picture = others.includes("--picture");
  const selectors = others.filter((other) => other !== "--picture");
  const panels = selectors.length > 0 ? selectors : ["body"];
  await onPage((page) => Run.open(first).capture(page, second, { panels, picture }));
} else if (command === "commands" && first && !second) {
  await onPage((page) => Run.open(first).commands(page));
} else if (
  command === "flow" &&
  flow &&
  second &&
  !second.startsWith("--") &&
  others.every((other) => other === "--pictures") &&
  others.length <= 1
) {
  const pictures = others.length === 1 ? "every step" : "chosen steps";
  console.log(await runFlow(flow, second, pictures));
} else if (command === "other" && first && others.length === 0) {
  pushFromOtherMachine(first, second ? readFileSync(second, "utf8") : "Not a Tir file.\n");
} else if (command === "diff" && first && second && others.length === 0) {
  const { status } = spawnSync(
    "git",
    ["--no-pager", "diff", "--no-index", "--", join(RUNS, first), join(RUNS, second)],
    { stdio: "inherit" },
  );
  if (status === 0) console.log("No differences.");
  process.exitCode = status ?? 2;
} else {
  console.error(USAGE);
  process.exitCode = 2;
}
