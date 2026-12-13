import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { DEFAULT_SETTINGS, type Theme } from "../../src/core/settings.ts";
import { runFolder } from "./capture.ts";
import { runInTrial, type TrialRun } from "./flows/flow.ts";

const COLLECT_PAGE_ERRORS = `(() => {
  globalThis.tirOneOffErrors = [];
  addEventListener("error", (event) => tirOneOffErrors.push(event.message));
  addEventListener("unhandledrejection", (event) => tirOneOffErrors.push(String(event.reason)));
  return true;
})()`;

export interface OneOff extends TrialRun {
  log(line: string): void;
  check(what: string, ok: boolean, detail?: unknown): void;
  picture(file: string): Promise<void>;
}

export interface OneOffStart {
  readonly theme?: Theme;
  readonly prepare?: (() => void) | undefined;
}

export async function oneOff(
  name: string,
  { theme = DEFAULT_SETTINGS.theme, prepare }: OneOffStart,
  use: (trial: OneOff) => Promise<void>,
): Promise<void> {
  let failures = 0;
  try {
    const closed = await runInTrial(
      name,
      { pictures: "chosen steps", theme, prepare },
      async (trial) => {
        const log = (line: string) => {
          console.log(line);
          trial.run.note(line);
        };
        const check = (what: string, ok: boolean, detail: unknown = "") => {
          if (!ok) failures++;
          log(
            `${ok ? "ok  " : "FAIL"} ${what}${detail === "" ? "" : ` ${JSON.stringify(detail)}`}`,
          );
        };
        const picture = async (file: string) =>
          writeFileSync(join(runFolder(name), `${file}.png`), await trial.page.picture());
        await trial.driver.evaluate(COLLECT_PAGE_ERRORS);
        await use({ ...trial, log, check, picture });
        const errors = await trial.driver.json<string[]>("tirOneOffErrors");
        check("no page errors", errors.length === 0, errors);
      },
    );
    console.log(closed);
  } catch (failure) {
    failures++;
    console.error(failure);
  }
  console.log(failures ? `${failures} FAILED` : "all ok");
  if (failures) process.exitCode = 1;
}
