import { TYPING_PAUSE_MS } from "../../src/ui/saving.ts";
import { SPELL_CHECK_DELAY_MS } from "../../src/ui/spell-check.ts";
import type { PageModule } from "../page-module.ts";

export type TimingPage = PageModule<typeof import("./in-page.ts")>;

export interface Key {
  readonly name: string;
  readonly key: string;
  readonly mods?: string;
}

export interface Scenario {
  readonly edit: string;
  readonly fixture: "spike" | "feature";
  readonly setUp: (inPage: TimingPage) => Promise<unknown>;
  readonly letter?: string;
  readonly gapMs?: () => number;
  readonly inTheStateItNames?: (inPage: TimingPage) => Promise<boolean>;
  readonly note?: (inPage: TimingPage) => Promise<string>;
}

const FIRST_ACTION = 1;
const FEATURE_ACTION = 4;
const FIRST_CUE = 17;
const LONGEST_SAVE_MS = 1200;
const LONGEST_SPELL_CHECK_MS = 100;
const MOST_OF_THE_SQUIGGLES = 3000;

const caretInFirstAction = (inPage: TimingPage) => inPage("placeCaret", FIRST_ACTION, 2);
const caretAmongSquiggles = async (inPage: TimingPage) => {
  await inPage("misspellEveryTheAndWaitForMarks");
  await caretInFirstAction(inPage);
};
const asASaveStartsRunsOrHasEnded = () => TYPING_PAUSE_MS + Math.random() * LONGEST_SAVE_MS;
const asASpellCheckAnswers = () => SPELL_CHECK_DELAY_MS + Math.random() * LONGEST_SPELL_CHECK_MS;

export const PAGE_BOUNDARY: Scenario = {
  edit: "Crossing the page-removal boundary",
  fixture: "spike",
  setUp: (inPage) => inPage("fillPageOneSoOneLetterAddsAPage"),
};

export const SCENARIOS: readonly Scenario[] = [
  { edit: "Ordinary typing in an action", fixture: "spike", setUp: caretInFirstAction },
  {
    edit: "Typing that adds or removes a line",
    fixture: "spike",
    setUp: (inPage) => inPage("fillLastLineSoOneLetterWraps", FIRST_ACTION),
  },
  PAGE_BOUNDARY,
  {
    edit: "Line change, ?fixture=feature",
    fixture: "feature",
    setUp: (inPage) => inPage("fillLastLineSoOneLetterWraps", FEATURE_ACTION),
  },
  {
    edit: "Typing in a cue, the autocomplete popup open",
    fixture: "spike",
    setUp: (inPage) => inPage("startCueWithSuggestions", FIRST_CUE),
    letter: "a",
    inTheStateItNames: (inPage) => inPage("suggestionsShown"),
  },
  {
    edit: "Typing as a save starts or runs",
    fixture: "spike",
    setUp: async (inPage) => {
      await caretInFirstAction(inPage);
      await inPage("countSaves");
    },
    gapMs: asASaveStartsRunsOrHasEnded,
    note: async (inPage) => `${await inPage("finishedSaves")} saves finished during it`,
  },
  {
    edit: "Typing as a spell check runs",
    fixture: "spike",
    setUp: caretInFirstAction,
    gapMs: asASpellCheckAnswers,
  },
  {
    edit: "Typing among 5,280 squiggles",
    fixture: "spike",
    setUp: caretAmongSquiggles,
    inTheStateItNames: async (inPage) => (await inPage("misspelledWords")) > MOST_OF_THE_SQUIGGLES,
    note: (inPage) => inPage("howMarkingWent"),
  },
  {
    edit: "Typing among 5,280 squiggles as a spell check runs",
    fixture: "spike",
    setUp: caretAmongSquiggles,
    gapMs: asASpellCheckAnswers,
  },
];

export const WINDOW_KEYS: readonly (readonly [Key, Key])[] = [
  [
    { name: "Zoom in a step", key: "equal", mods: "CTRL" },
    { name: "Zoom out a step", key: "minus", mods: "CTRL" },
  ],
  [
    { name: "Focus mode on", key: "F", mods: "CTRL SHIFT" },
    { name: "Focus mode off", key: "F", mods: "CTRL SHIFT" },
  ],
];
