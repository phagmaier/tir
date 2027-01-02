import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { DEFAULT_SETTINGS, THEMES } from "../../src/core/settings.ts";
import { Page, usingPage } from "../inspector.ts";
import { Run, runFolder } from "./capture.ts";
import { compareBookmarked } from "./compare-bookmarked.ts";
import { startDisplay, stopDisplay } from "./display.ts";
import { drafts } from "./flows/drafts.ts";
import { type Flow, runFlow } from "./flows/flow.ts";
import { pdf } from "./flows/pdf.ts";
import { projects } from "./flows/projects.ts";
import { sidebar } from "./flows/sidebar.ts";
import { surfaces } from "./flows/surfaces.ts";
import { sync } from "./flows/sync.ts";
import { versions } from "./flows/versions.ts";
import { close, launch } from "./launch.ts";
import { HYPRLAND, KIT_DISPLAY } from "./screen.ts";
import { GIT_WITHOUT_CONFIG, prepare, pushFromOtherMachine, RUNS, reset, TRIAL } from "./trial.ts";

const FLOWS: ReadonlyMap<string, Flow> = new Map([
  ["drafts", drafts],
  ["pdf", pdf],
  ["projects", projects],
  ["sidebar", sidebar],
  ["surfaces", surfaces],
  ["sync", sync],
  ["versions", versions],
]);

const USAGE = `Usage: mise run trial <command>
  prepare                                     build the pristine trial
  reset                                       copy it to the trial folder and print that
  display start|stop                          start or stop the private X display
  launch [--hyprland]                         run Tir on it, or on Hyprland; return once its page loads
  close                                       close Tir's window and wait until it exits
  capture <run> <step> [--picture] [<css>…]   record the page (default body) and files
  commands <run>                              run and record the scripted library commands
  flow <flow> <run> [--pictures] [--light | --eink] [--bookmarked]
                                              reset, launch, drive and record a kept flow, close
  other <path> [<file>]                       push a file from the stand-in other machine
  diff <run> <run>                            compare two runs
  compare-bookmarked <plain> <bookmarked>     check annotations and all captured files
Flows: ${[...FLOWS.keys()].join(", ")}`;

const NOT_RUN = 2;

function diffRuns(names: readonly string[]): number {
  const runs = names.map(runFolder);
  const missing = runs.filter((run) => !existsSync(run));
  if (missing.length > 0) {
    console.error(`No run in ${missing.join(" or ")}.`);
    return NOT_RUN;
  }
  const { status } = spawnSync(
    "git",
    ["--no-pager", "diff", "--no-index", "--no-ext-diff", "--", ...runs],
    { stdio: "inherit", env: GIT_WITHOUT_CONFIG, cwd: RUNS },
  );
  if (status === 0) console.log("No differences.");
  return status ?? NOT_RUN;
}

async function onPage(use: (page: Page) => Promise<string>): Promise<void> {
  console.log(await usingPage(Page.open(TRIAL), use));
}

const [command, ...rest] = process.argv.slice(2);
const [first, second, ...others] = rest;
const flow = first === undefined ? undefined : FLOWS.get(first);
if (command === "prepare" && !first) console.log(prepare());
else if (command === "reset" && !first) console.log(reset());
else if (command === "display" && first === "start" && !second) console.log(await startDisplay());
else if (command === "display" && first === "stop" && !second) console.log(await stopDisplay());
else if (command === "launch" && !first) console.log(await launch(KIT_DISPLAY));
else if (command === "launch" && first === "--hyprland" && !second)
  console.log(await launch(HYPRLAND));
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
  others.every((other) => ["--pictures", "--light", "--eink", "--bookmarked"].includes(other)) &&
  !(others.includes("--light") && others.includes("--eink")) &&
  new Set(others).size === others.length
) {
  const pictures = others.includes("--pictures") ? "every step" : "chosen steps";
  const theme = THEMES.find((each) => others.includes(`--${each}`)) ?? DEFAULT_SETTINGS.theme;
  console.log(await runFlow(flow, second, pictures, theme, others.includes("--bookmarked")));
} else if (command === "other" && first && others.length === 0) {
  pushFromOtherMachine(first, second ? readFileSync(second, "utf8") : "Not a Tir file.\n");
} else if (command === "compare-bookmarked" && first && second && others.length === 0) {
  const checked = compareBookmarked(first, second);
  console.log(`Checked ${checked} annotated drafts. All captured files match.`);
} else if (command === "diff" && first && second && others.length === 0) {
  process.exitCode = diffRuns([first, second]);
} else {
  console.error(USAGE);
  process.exitCode = NOT_RUN;
}
