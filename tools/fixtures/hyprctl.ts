import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { onTestFinished, vi } from "vitest";
import type { Window } from "../hyprland.ts";

export type ListedWindow = Pick<Window, "address" | "title" | "pid">;

interface Session {
  readonly windows: readonly ListedWindow[];
  readonly dispatching?: string;
}

export function hyprctlAnswering({ windows, dispatching = "echo ok" }: Session) {
  const folder = mkdtempSync(join(tmpdir(), "tir-hyprctl-"));
  const clients = join(folder, "clients.json");
  const dispatched = join(folder, "dispatched");
  writeFileSync(clients, JSON.stringify(windows));
  writeFileSync(dispatched, "");
  writeFileSync(
    join(folder, "hyprctl"),
    `#!/bin/sh
case "$3" in
  clients) cat '${clients}' ;;
  dispatch) echo "$4" >> '${dispatched}'; ${dispatching} ;;
esac
`,
    { mode: 0o755 },
  );
  vi.stubEnv("PATH", `${folder}${delimiter}${process.env.PATH}`);
  onTestFinished(() => {
    vi.unstubAllEnvs();
    rmSync(folder, { recursive: true, force: true });
  });
  return { dispatched: () => readFileSync(dispatched, "utf8").split("\n").filter(Boolean) };
}
