import type { Settings } from "../core/settings.ts";
import { combinedMessage, UPDATED } from "./backup.ts";
import { type Arrival, atLaunch, broughtArrival, lastProjectAfterSync } from "./combining.ts";
import { showTheme } from "./desk.ts";
import { showInterfaceText } from "./interface-text.ts";
import { call, type Tell } from "./ipc.ts";
import { listLibrary, openDraft } from "./library.ts";
import { type Opening, openAtLaunch, type Problem, unplaced } from "./opening.ts";
import { loadSettings } from "./settings-file.ts";
import type { Toast } from "./toast.ts";

const LONGEST_WAIT_FOR_GITHUB_MS = 3000;

export interface Launch {
  readonly settings: Settings;
  readonly opening: Opening | null;
  readonly problem: Problem | null;
  readonly brought: Arrival | null;
}

async function bringInAtLaunch(): Promise<Arrival | null> {
  try {
    const recovered = await call("recover_inbound");
    if (recovered?.result === "updated") return broughtArrival(recovered);
    if (recovered?.result === "failed") return null;
    await call("backup_at_launch", { within: LONGEST_WAIT_FOR_GITHUB_MS });
    return await atLaunch(
      {
        describe: () => call("describe_divergence"),
        bringIn: () => call("bring_in", { keep: { kind: "nothing" } }),
        combine: (plan) => call("combine", { plan }),
      },
      new Date(),
    );
  } catch (error) {
    console.error("Tir could not bring in changes at launch:", error);
    return null;
  }
}

export async function launch(): Promise<Launch> {
  const settings = await loadSettings();
  showTheme(settings.theme);
  showInterfaceText(settings.interfaceText);
  const fixture = import.meta.env.DEV ? new URLSearchParams(location.search).get("fixture") : null;
  if (fixture) {
    const { devScript } = await import("./development.ts");
    return { settings, opening: unplaced(devScript(fixture)), problem: null, brought: null };
  }
  const brought = await bringInAtLaunch();
  const last = lastProjectAfterSync(settings.project, brought);
  const { opening, problem } = await openAtLaunch(last, { list: listLibrary, read: openDraft });
  return { settings, opening, problem, brought };
}

export function tellAtLaunch({ problem, brought }: Launch, tell: Tell, toast: Toast): void {
  if (problem) void tell(problem.title, problem.message);
  const combined = brought?.notes ? combinedMessage(brought.notes) : null;
  if (combined) void tell(combined.title, combined.message);
  else if (brought?.changes.length) toast(UPDATED);
}
