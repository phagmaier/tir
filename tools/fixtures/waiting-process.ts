import { spawn } from "node:child_process";
import { once } from "node:events";
import { onTestFinished } from "vitest";

export async function waitingProcess(env: Record<string, string>): Promise<number> {
  const child = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { env });
  onTestFinished(() => {
    child.kill();
  });
  await once(child, "spawn");
  if (child.pid === undefined) throw new Error("The waiting process has no ID.");
  return child.pid;
}
