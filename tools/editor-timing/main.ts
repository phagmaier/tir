import { runTool } from "../options.ts";
import { puttingSettingsBack } from "../window-settings.ts";
import { type Options, optionsFrom, USAGE } from "./options.ts";
import { realKeysCrossThePageBoundary } from "./page-boundary.ts";
import { type Timed, tableHead, tableRow } from "./report.ts";
import { type Key, PAGE_BOUNDARY, SCENARIOS, type Scenario, WINDOW_KEYS } from "./scenarios.ts";
import {
  BLOCKED_WITHIN_MS,
  everyPressTimed,
  measuring,
  type Session,
  timedWhere,
  timePresses,
} from "./session.ts";

const BACKSPACE: Key = { name: "Backspace", key: "BackSpace" };
const DEFAULT_LETTER = "x";
const BETWEEN_KEYS_MS = 140;
const BARS_FADED_MS = 700;

interface TimedEdit {
  readonly timed: Timed;
  readonly keyLost: boolean;
}

async function timeEdit(
  session: Session,
  { setUp, letter = DEFAULT_LETTER, gapMs = () => BETWEEN_KEYS_MS }: Scenario,
  pairs: number,
): Promise<TimedEdit> {
  const { inPage } = session;
  await setUp(inPage);
  const before = await inPage("scriptText");
  const keys = [{ name: letter, key: letter }, BACKSPACE];
  const timed = await timePresses(session, { keys, pairs, gapMs });
  return { timed, keyLost: (await inPage("scriptText")) !== before };
}

function timedByKey({ letter = DEFAULT_LETTER }: Scenario, timed: Timed): [string, Timed][] {
  return [letter, BACKSPACE.name].map((typed) => [
    typed,
    timedWhere(timed, ({ key }) => key === typed),
  ]);
}

function printEditRows(scenario: Scenario, timed: Timed): void {
  for (const [typed, own] of timedByKey(scenario, timed)) {
    console.log(tableRow(scenario.edit, typed, own));
  }
}

function measuringEdit<T>(
  { trial, zoom, focus }: Options,
  { fixture }: Scenario,
  use: (session: Session) => Promise<T>,
): Promise<T> {
  return measuring({ trial, fixture, settings: { zoom, focus }, effect: "typing" }, use);
}

async function timeScenario(options: Options, scenario: Scenario): Promise<string | undefined> {
  const { edit, inTheStateItNames, note } = scenario;
  return measuringEdit(options, scenario, async (session) => {
    const { timed, keyLost } = await timeEdit(session, scenario, options.pairs);
    if (keyLost) {
      console.error(`${edit}: the text changed, so a key was lost; the times are suspect.`);
    }
    if (inTheStateItNames && !(await inTheStateItNames(session.inPage))) {
      console.error(`${edit}: the page was not in the state measured; the times are suspect.`);
    }
    printEditRows(scenario, timed);
    return note && `${edit}: ${await note(session.inPage)}.`;
  });
}

async function timeTyping(options: Options): Promise<void> {
  const notes: string[] = [];
  for (const scenario of SCENARIOS) {
    const note = await timeScenario(options, scenario);
    if (note) notes.push(note);
  }
  console.log(`\n${notes.join("\n")}`);
}

async function timePageBoundary(options: Options): Promise<void> {
  await measuringEdit(options, PAGE_BOUNDARY, async (session) => {
    const { timed, keyLost } = await timeEdit(session, PAGE_BOUNDARY, options.pairs);
    const everyKeyTimed = timedByKey(PAGE_BOUNDARY, timed).every(([, own]) =>
      everyPressTimed(own, options.pairs),
    );
    if (keyLost || !everyKeyTimed) {
      throw new Error(`${PAGE_BOUNDARY.edit}: a key was lost.`);
    }
    await realKeysCrossThePageBoundary(session);
    printEditRows(PAGE_BOUNDARY, timed);
  });
  console.log("\nPage count, heading placement, native caret, and undo/redo passed.");
}

async function timeWindowKeys({ trial, pairs, zoom }: Options): Promise<void> {
  console.log(
    `\nThe window's keys from ${Math.round(zoom * 100)}%, ${pairs} pairs each, on ?fixture=spike with the caret in the middle; busy over ${BLOCKED_WITHIN_MS["window key"]} ms.\n`,
  );
  console.log(tableHead("Change"));
  for (const keys of WINDOW_KEYS) {
    const timed = await measuring(
      { trial, fixture: "spike", settings: { zoom, focus: false }, effect: "window key" },
      async (session) => {
        await session.inPage("showCaretInTheMiddle");
        return timePresses(session, { keys, pairs, gapMs: () => BARS_FADED_MS });
      },
    );
    if (!everyPressTimed(timed, 2 * pairs)) {
      console.error(`${keys[0].name}: a key was lost; the times are suspect.`);
    }
    for (const [turn, { name, key, mods }] of keys.entries()) {
      const combination = [...(mods?.split(" ") ?? []), key].join("+");
      console.log(
        tableRow(
          name,
          combination,
          timedWhere(timed, (_, index) => index % 2 === turn),
        ),
      );
    }
  }
}

async function timeEditor(options: Options): Promise<number> {
  const { trial, pairs, zoom, focus, only } = options;
  await puttingSettingsBack(trial, async () => {
    const at = `${Math.round(zoom * 100)}%${focus ? " in focus mode" : ""}`;
    console.log(
      `At ${at}, ${pairs} pairs of a letter and Backspace per edit; times in ms, median (p95).\n`,
    );
    console.log(tableHead("Edit"));
    if (only === "page boundary") return timePageBoundary(options);
    await timeTyping(options);
    await timeWindowKeys(options);
  });
  return 0;
}

await runTool(USAGE, optionsFrom, timeEditor);
