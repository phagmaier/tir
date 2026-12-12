import { execFileSync } from "node:child_process";
import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, isAbsolute, join, normalize, sep } from "node:path";
import type { Page } from "../inspector.ts";
import { trialProcesses } from "../processes.ts";
import { waitFor } from "../waits.ts";
import {
  LIBRARY,
  SALT_LINE,
  TIDE_LINE,
  writeProjectFolder,
  writeTrialSettings,
} from "./library.ts";

export const KIT = join(tmpdir(), "tir-trial");
export const WORKING_TREE = join(import.meta.dirname, "..", "..");
const PRISTINE = join(KIT, "pristine");
export const TRIAL = join(KIT, "trial");
export const RUNS = join(KIT, "runs");
export const EXPORTS = "out";
export const FILE_TIME = new Date("2025-03-01T12:00:00Z");
const REMOTES = "remotes";
const PUBLIC = "public";
const REPOSITORY = "you/screenplays.git";
export const REMOTE_ADDRESS = `git@github.com:${REPOSITORY}`;
export const REMOTE = join(TRIAL, REMOTES, REPOSITORY);
const OTHER_MACHINE = join(TRIAL, "other");
const OTHER_MACHINE_TIME = "2025-03-02T12:00:00Z";
const GLANCE_EVERY_MS = 3_000;
const GLANCE_AT_GITHUB = `import("/src/ui/ipc.ts").then(({ call }) => call("glance_at_github"))`;

export const GIT_WITHOUT_CONFIG = {
  ...process.env,
  GIT_CONFIG_GLOBAL: "/dev/null",
  GIT_CONFIG_NOSYSTEM: "1",
};

const GIT_ENV = {
  ...GIT_WITHOUT_CONFIG,
  GIT_AUTHOR_NAME: "Other machine",
  GIT_AUTHOR_EMAIL: "other@localhost",
  GIT_AUTHOR_DATE: OTHER_MACHINE_TIME,
  GIT_COMMITTER_NAME: "Other machine",
  GIT_COMMITTER_EMAIL: "other@localhost",
  GIT_COMMITTER_DATE: OTHER_MACHINE_TIME,
};

export function git(args: readonly string[]): string {
  return execFileSync("git", args, { env: GIT_ENV, encoding: "utf8" });
}

function urls(folder: string, prefixes: readonly string[]): string {
  const insteadOf = prefixes.map((prefix) => `\tinsteadOf = ${prefix}`);
  return [`[url "${join(TRIAL, folder)}/"]`, ...insteadOf, ""].join("\n");
}

export function prepare(): string {
  rmSync(PRISTINE, { recursive: true, force: true });
  const library = join(PRISTINE, LIBRARY);
  writeProjectFolder(library, SALT_LINE);
  writeProjectFolder(library, TIDE_LINE);
  writeTrialSettings(PRISTINE, SALT_LINE.folder);
  mkdirSync(join(PRISTINE, EXPORTS));
  mkdirSync(join(PRISTINE, PUBLIC));
  git(["init", "--bare", "--quiet", "--initial-branch=main", join(PRISTINE, REMOTES, REPOSITORY)]);
  writeFileSync(
    join(PRISTINE, "gitconfig"),
    urls(REMOTES, ["git@github.com:", "https://github.com/"]),
  );
  writeFileSync(join(PRISTINE, "gitconfig-anonymous"), urls(PUBLIC, ["https://github.com/"]));
  return PRISTINE;
}

export function setFileTimes(path: string): void {
  for (const entry of readdirSync(path, { withFileTypes: true })) {
    if (entry.isDirectory()) setFileTimes(join(path, entry.name));
    else utimesSync(join(path, entry.name), FILE_TIME, FILE_TIME);
  }
  utimesSync(path, FILE_TIME, FILE_TIME);
}

export function removeTrial(): void {
  const running = trialProcesses(TRIAL);
  if (running.length > 0) {
    throw new Error(`Close the Tir running in ${TRIAL} first (processes ${running.join(", ")}).`);
  }
  rmSync(TRIAL, { recursive: true, force: true });
}

export function reset(): string {
  if (!existsSync(PRISTINE)) throw new Error("No pristine trial: run `mise run trial prepare`.");
  removeTrial();
  cpSync(PRISTINE, TRIAL, { recursive: true });
  setFileTimes(join(TRIAL, LIBRARY));
  return TRIAL;
}

function catchUpOtherMachine(): void {
  if (existsSync(OTHER_MACHINE)) git(["-C", OTHER_MACHINE, "pull", "--quiet", "--ff-only"]);
  else git(["clone", "--quiet", REMOTE, OTHER_MACHINE]);
}

function pushOtherMachine(message: string): void {
  git(["-C", OTHER_MACHINE, "commit", "--quiet", "--message", message]);
  git(["-C", OTHER_MACHINE, "push", "--quiet", "origin", "HEAD"]);
}

function otherMachineFile(path: string): string {
  const parts = normalize(path).split(sep);
  const [first] = parts;
  if (isAbsolute(path) || first === "." || first === ".." || parts.includes(".git")) {
    throw new Error(`${JSON.stringify(path)} is not a path inside the other machine's clone.`);
  }
  return join(OTHER_MACHINE, path);
}

export function pushFromOtherMachine(path: string, text: string): void {
  const file = otherMachineFile(path);
  catchUpOtherMachine();
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, text);
  git(["-C", OTHER_MACHINE, "add", "--force", "--", path]);
  pushOtherMachine(`Change ${path} elsewhere`);
}

export function deleteFromOtherMachine(path: string): void {
  catchUpOtherMachine();
  git(["-C", OTHER_MACHINE, "rm", "-r", "--quiet", "--", path]);
  pushOtherMachine(`Delete ${path} elsewhere`);
}

export async function glanceUntil(
  page: Page,
  description: string,
  condition: string,
  ms = 90_000,
): Promise<void> {
  let glanced = Number.NEGATIVE_INFINITY;
  await waitFor(
    description,
    async () => {
      if (await page.evaluate<boolean>(condition)) return true;
      if (Date.now() - glanced >= GLANCE_EVERY_MS) {
        glanced = Date.now();
        await page.evaluate(GLANCE_AT_GITHUB);
      }
      return false;
    },
    ms,
    100,
  );
}
