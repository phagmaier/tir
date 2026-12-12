import { type ChildProcess, spawn } from "node:child_process";
import { closeSync, openSync, readFileSync } from "node:fs";
import { waitFor } from "../waits.ts";

const LOG_LINES_SHOWN = 30;
const STOP_POLL_MS = 100;

export class BackgroundProcess {
  readonly name: string;
  readonly log: string;
  private readonly child: ChildProcess;
  private failedToStart: Error | undefined;

  constructor(
    name: string,
    [command, ...args]: readonly [string, ...string[]],
    log: string,
    { env, cwd }: { env: NodeJS.ProcessEnv; cwd?: string },
  ) {
    this.name = name;
    this.log = log;
    const output = openSync(log, "w");
    try {
      this.child = spawn(command, args, {
        env,
        ...(cwd ? { cwd } : {}),
        detached: true,
        stdio: ["ignore", output, output],
      });
    } finally {
      closeSync(output);
    }
    this.child.once("error", (error) => {
      this.failedToStart = error;
    });
    this.child.unref();
  }

  get pid(): number | undefined {
    return this.child.pid;
  }

  stillRunning(): true {
    if (this.failedToStart) {
      throw new Error(`${this.name} did not start: ${this.failedToStart.message}`);
    }
    const { exitCode, signalCode } = this.child;
    if (exitCode === null && signalCode === null) return true;
    const lines = readFileSync(this.log, "utf8").trimEnd().split("\n").slice(-LOG_LINES_SHOWN);
    throw new Error(`${this.name} exited (${exitCode ?? signalCode}):\n${lines.join("\n")}`);
  }
}

function terminateUnlessGone(pid: number): void {
  try {
    process.kill(pid, "SIGTERM");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ESRCH") throw error;
  }
}

export function stopEvery(
  description: string,
  processes: () => readonly number[],
  ms: number,
): Promise<void> {
  const noneLeftToTerminate = () => {
    const left = processes();
    for (const pid of left) terminateUnlessGone(pid);
    return left.length === 0;
  };
  return waitFor(`${description} to stop`, noneLeftToTerminate, ms, STOP_POLL_MS);
}
