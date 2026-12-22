import { describe, expect, it } from "vitest";
import { compareScripts } from "./comparison.ts";
import { speakersIn } from "./dialogue.ts";
import { dialogueScript } from "./fixtures/dialogue.ts";
import {
  action,
  cue,
  dialogue,
  featureScript,
  general,
  heading,
  paren,
  shot,
  transition,
} from "./fixtures/scripts.ts";
import type { Element } from "./model.ts";
import {
  type LengthChange,
  lengthChanges,
  type SceneLength,
  type SceneLengths,
  type SceneRun,
  sceneLengths,
  sceneLocations,
  scenesIn,
  scriptTotals,
  speakingCharacters,
  wordCount,
} from "./overview.ts";
import { paginate } from "./paginate.ts";
import { ScriptMap } from "./script-map.ts";

const totalsOf = (elements: readonly Element[]) =>
  scriptTotals(new ScriptMap(elements, paginate(elements)));

describe("script totals", () => {
  it("counts headings and cues in the script's words but only Dialogue and Action in theirs", () => {
    expect(
      totalsOf([heading("INT. ROOM"), action("A door opens."), cue("ADA"), dialogue("Come in.")]),
    ).toEqual({ pages: 1, scenes: 1, words: 8, dialogue: 2, action: 3 });
  });

  it("counts every other element in the script's words alone, before the first scene too", () => {
    expect(
      totalsOf([
        transition("FADE IN:"),
        action("Rain."),
        heading("EXT. PIER"),
        shot("CLOSE ON THE LAMP"),
        cue("SIGNAL (V.O.)"),
        paren("(on signal)"),
        dialogue("That was the signal."),
        general("A sign."),
      ]),
    ).toEqual({ pages: 1, scenes: 1, words: 19, dialogue: 4, action: 1 });
  });

  it("finds a new draft's one empty scene, and nothing said or done after a cue alone", () => {
    expect(totalsOf([heading("")])).toEqual({
      pages: 1,
      scenes: 1,
      words: 0,
      dialogue: 0,
      action: 0,
    });
    expect(totalsOf([cue("ADA")])).toEqual({
      pages: 1,
      scenes: 0,
      words: 1,
      dialogue: 0,
      action: 0,
    });
  });

  it("counts a speech once across pages, without its printed (MORE) and (CONT’D)", () => {
    const elements = [
      ...Array.from({ length: 24 }, () => action("Rain.")),
      cue("ADA"),
      dialogue("We should go now. ".repeat(60).trim()),
    ];
    const pages = paginate(elements);
    const kinds = new Set(pages.flatMap(({ lines }) => lines.map(({ kind }) => kind)));
    expect(kinds).toEqual(new Set(["element", "more", "continued"]));
    expect(scriptTotals(new ScriptMap(elements, pages))).toEqual({
      pages: pages.length,
      scenes: 0,
      words: 265,
      dialogue: 240,
      action: 24,
    });
  });
});

const lengthsOf = (elements: readonly Element[]) =>
  sceneLengths(new ScriptMap(elements, paginate(elements)));
const linesIn = ({ scenes }: SceneLengths) => scenes.map(({ lines }) => lines);

describe("scene lengths", () => {
  it("counts the printed lines of scenes that start on one page, with their average and the longest", () => {
    const lengths = lengthsOf([
      heading("int. room"),
      action("A door opens."),
      cue("ADA"),
      dialogue("Come in."),
      heading("EXT. PIER - DUSK"),
      action("Rain."),
    ]);
    const room = { number: 1, heading: "INT. ROOM", page: 1, lines: 4 };
    const pier = { number: 2, heading: "EXT. PIER - DUSK", page: 1, lines: 2 };
    expect(lengths).toEqual({ scenes: [room, pier], average: 3, longest: [room] });
  });

  it("names every scene that ties for the longest, in script order", () => {
    const { average, longest } = lengthsOf([
      heading("INT. A"),
      action("One.\nTwo."),
      heading("INT. B"),
      heading("INT. C"),
      action("One.\nTwo."),
      heading("INT. D"),
    ]);
    expect(longest.map(({ number }) => number)).toEqual([1, 3]);
    expect(average).toBe(2);
  });

  it("counts each line of a wrapped heading, and one for a heading alone", () => {
    const wrapped =
      "INT. THE OLD HARBOUR MASTER’S OFFICE ABOVE THE FERRY TERMINAL - LATER THAT NIGHT";
    expect(linesIn(lengthsOf([heading(wrapped), heading("EXT. PIER")]))).toEqual([2, 1]);
  });

  it("counts a speech across pages without its printed (MORE) and (CONT’D)", () => {
    const elements = [
      heading("INT. ROOM"),
      ...Array.from({ length: 22 }, () => action("Rain.")),
      cue("ADA"),
      dialogue(Array(30).fill("We go.").join("\n")),
    ];
    const pages = paginate(elements);
    expect(pages[1]?.lines[0]?.kind).toBe("continued");
    expect(linesIn(sceneLengths(new ScriptMap(elements, pages)))).toEqual([1 + 22 + 1 + 30]);
  });

  it.each([
    ["left", "One.\nTwo.\nThree.", "One."],
    ["right", "One.", "One.\nTwo.\nThree."],
    ["right beside a blank line", "One.\n \nThree.", "One.\nTwo.\nThree."],
  ])("counts dual lines side by side once, with lines of its own on the %s", (_, left, right) => {
    const pair = [cue("ADA"), dialogue(left), cue("BEN", { dual: true }), dialogue(right)];
    expect(linesIn(lengthsOf([heading("INT. ROOM"), ...pair]))).toEqual([1 + 1 + 3]);
  });

  it("measures a passage split between pages as if it weren't, wherever its scene falls", () => {
    const speech = Array(12).fill("The tide is turning now.").join(" ");
    const positions = Array.from({ length: 12 }, (_, index) => [
      heading("INT. ROOM"),
      action(
        Array(36 + index)
          .fill("Rain.")
          .join("\n"),
      ),
      heading("EXT. PIER"),
      cue("ADA"),
      dialogue(speech),
    ]);
    const splits = positions.map(
      (elements) => paginate(elements)[1]?.lines[0]?.kind === "continued",
    );
    expect(new Set(splits)).toEqual(new Set([true, false]));
    const lengths = positions.map((elements) => linesIn(lengthsOf(elements))[1]);
    expect(new Set(lengths)).toEqual(new Set([1 + 1 + 9]));
  });

  it("isn't changed by forced breaks between scenes or inside one", () => {
    const { scenes } = lengthsOf([
      heading("INT. ROOM"),
      action("Rain."),
      action("Wind.", { pageBreakBefore: true }),
      heading("EXT. PIER", { pageBreakBefore: true }),
      action("Fog."),
    ]);
    expect(scenes.map(({ page, lines }) => [page, lines])).toEqual([
      [1, 3],
      [3, 2],
    ]);
  });

  it("leaves blank lines out, typed ones and an empty heading's too", () => {
    const lengths = lengthsOf([
      heading("INT. ROOM"),
      action("High water\n \nLow water"),
      action(""),
      heading(""),
      action("Fog."),
    ]);
    expect(linesIn(lengths)).toEqual([3, 1]);
    const blank = { number: 1, heading: "", page: 1, lines: 0 };
    expect(lengthsOf([heading("")])).toEqual({ scenes: [blank], average: 0, longest: [] });
  });

  it("gives text before the first heading to no scene, and finds none without headings", () => {
    const preamble = [transition("FADE IN:"), action("Rain.\nWind.")];
    expect(linesIn(lengthsOf([...preamble, heading("INT. ROOM"), action("Fog.")]))).toEqual([2]);
    expect(lengthsOf(preamble)).toEqual({ scenes: [], average: 0, longest: [] });
  });
});

const charactersOf = (elements: readonly Element[]) =>
  speakingCharacters(new ScriptMap(elements, paginate(elements)));
const says = (name: string, words: string) => [cue(name), dialogue(words)];

describe("speaking characters", () => {
  it("ranks by words of dialogue, not by speeches, with the scenes each speaks in", () => {
    const { ranked, unnamedWords } = charactersOf([
      heading("INT. SIGNAL HOUSE - DUSK"),
      action("A signal flashes."),
      ...says("ADA", "Look."),
      ...says("ADA", "There."),
      heading("EXT. PIER"),
      cue("SIGNAL (V.O.)"),
      paren("(on signal)"),
      dialogue("That was the signal."),
      heading("EXT. BOAT"),
      ...says("ada (o.s.)", "Gone."),
    ]);
    expect(ranked).toEqual([
      {
        name: "SIGNAL",
        words: 4,
        speeches: 1,
        beforeScenes: false,
        speaksIn: [{ from: 2, to: 2 }],
        longestSilences: [
          { from: 1, to: 1 },
          { from: 3, to: 3 },
        ],
      },
      {
        name: "ADA",
        words: 3,
        speeches: 3,
        beforeScenes: false,
        speaksIn: [
          { from: 1, to: 1 },
          { from: 3, to: 3 },
        ],
        longestSilences: [{ from: 2, to: 2 }],
      },
    ]);
    expect(unnamedWords).toBe(0);
  });

  it("puts tied words in order of speeches, then of appearance", () => {
    const { ranked } = charactersOf([
      ...says("CLEO", "Two words."),
      ...says("BEN", "Two words."),
      ...says("ADA", "Two."),
      ...says("ADA", "Words."),
    ]);
    expect(ranked.map(({ name }) => name)).toEqual(["ADA", "CLEO", "BEN"]);
  });

  it("joins neighbouring scenes, and finds the longest silence at the start, middle or end", () => {
    const speaking = (scenes: readonly number[]) =>
      charactersOf(
        Array.from({ length: 9 }, (_, index) => [
          heading(`INT. ROOM ${index + 1}`),
          ...(scenes.includes(index + 1) ? says("ADA", "Here.") : [action("ADA waits.")]),
        ]).flat(),
      ).ranked[0];
    const runs = (scenes: readonly number[]) => {
      const { speaksIn = [], longestSilences = [] } = speaking(scenes) ?? {};
      return [speaksIn, longestSilences].map((each) => each.map(({ from, to }) => [from, to]));
    };
    expect(runs([5, 6, 7, 9])).toEqual([
      [
        [5, 7],
        [9, 9],
      ],
      [[1, 4]],
    ]);
    expect(runs([1, 2, 6, 9])[1]).toEqual([[3, 5]]);
    expect(runs([1, 3])[1]).toEqual([[4, 9]]);
    expect(runs([1, 4, 7, 9])[1]).toEqual([
      [2, 3],
      [5, 6],
    ]);
    expect(runs([1, 2, 3, 4, 5, 6, 7, 8, 9])).toEqual([[[1, 9]], []]);
  });

  it("counts speech before the first scene, belonging to no scene", () => {
    const [ada, ben] = charactersOf([
      ...says("ADA (V.O.)", "Long before all of this."),
      ...says("BEN", "Before."),
      heading("INT. ROOM"),
      ...says("BEN", "After."),
    ]).ranked;
    expect(ada).toMatchObject({
      words: 5,
      beforeScenes: true,
      speaksIn: [],
      longestSilences: [{ from: 1, to: 1 }],
    });
    expect(ben).toMatchObject({ beforeScenes: true, speaksIn: [{ from: 1, to: 1 }] });
  });

  it("gives a draft without headings no scenes to speak in or be silent in", () => {
    expect(charactersOf(says("ADA", "Hello.")).ranked).toEqual([
      {
        name: "ADA",
        words: 1,
        speeches: 1,
        beforeScenes: true,
        speaksIn: [],
        longestSilences: [],
      },
    ]);
  });

  it("counts each side of dual dialogue for its own speaker", () => {
    const { ranked } = charactersOf([
      heading("INT. ROOM"),
      ...says("ADA", "One two three."),
      cue("BEN", { dual: true }),
      paren("(over her)"),
      dialogue("Four five."),
    ]);
    expect(ranked.map(({ name, words, speeches }) => [name, words, speeches])).toEqual([
      ["ADA", 3, 1],
      ["BEN", 2, 1],
    ]);
  });

  it("counts a speech over pages once, and one the writer continued under its own cue again", () => {
    const elements = [
      heading("INT. ROOM"),
      ...Array.from({ length: 22 }, () => action("Rain.")),
      ...says("ADA", Array(30).fill("We go.").join("\n")),
      action("A knock."),
      ...says("ADA (CONT’D)", "Now."),
    ];
    expect(paginate(elements)[1]?.lines[0]?.kind).toBe("continued");
    expect(charactersOf(elements).ranked).toMatchObject([{ name: "ADA", words: 61, speeches: 2 }]);
  });

  it("keeps words without a character name apart, so every dialogue word is accounted for", () => {
    const elements = [
      heading("INT. ROOM"),
      dialogue("Nobody said this."),
      ...says(" (O.S.)", "Or this."),
      ...says("ADA", "Hello."),
      cue("BEN"),
    ];
    const { ranked, unnamedWords } = charactersOf(elements);
    expect(ranked.map(({ name, words, speeches }) => [name, words, speeches])).toEqual([
      ["ADA", 1, 1],
      ["BEN", 0, 1],
    ]);
    expect(unnamedWords).toBe(5);
    expect(totalsOf(elements).dialogue).toBe(6);
  });

  it("finds nobody in a draft without dialogue, whoever its action names", () => {
    expect(charactersOf([heading("INT. ROOM"), action("ADA waits.")])).toEqual({
      ranked: [],
      unnamedWords: 0,
    });
  });

  it("agrees with Dialogue review's speakers, speeches and scenes, and with the script's total", () => {
    const { elements } = dialogueScript;
    const { ranked, unnamedWords } = charactersOf(elements);
    const reviewed = speakersIn(new ScriptMap(elements, paginate(elements)));
    const scenesOf = (runs: readonly { from: number; to: number }[]) =>
      runs.flatMap(({ from, to }) => Array.from({ length: to - from + 1 }, (_, at) => from + at));
    const byName = (a: readonly unknown[], b: readonly unknown[]) =>
      String(a[0]).localeCompare(String(b[0]));
    expect(
      ranked
        .map(({ name, speeches, beforeScenes, speaksIn }) => [
          name,
          speeches,
          [...(beforeScenes ? [null] : []), ...scenesOf(speaksIn)],
        ])
        .sort(byName),
    ).toEqual(
      reviewed
        .map(({ name, speeches }) => [
          name,
          speeches.length,
          [...new Set(speeches.map(({ scene }) => scene))],
        ])
        .sort(byName),
    );
    const spoken = ranked.reduce((sum, { words }) => sum + words, unnamedWords);
    expect(unnamedWords).toBe(1);
    expect(spoken).toBe(totalsOf(elements).dialogue);
  });
});

const locationsOf = (elements: readonly Element[]) =>
  sceneLocations(new ScriptMap(elements, paginate(elements)));
const numbers = (runs: readonly SceneRun[]) => runs.map(({ from, to }) => [from, to]);

describe("scene locations", () => {
  it("ranks by scenes, inside and outside together and each place within a place apart", () => {
    const { ranked } = locationsOf([
      heading("INT. FERRY - WHEELHOUSE - DAY"),
      heading("INT. FERRY TERMINAL - DAY"),
      heading("EXT. FERRY TERMINAL - NIGHT"),
      heading("INT. FERRY - ENGINE ROOM - DAY"),
      heading("INT./EXT. FERRY TERMINAL"),
      action("INT. FERRY TERMINAL - DAY"),
      heading("INT. FERRY - ENGINE ROOM"),
      heading("INT. FERRY TERMINAL - LATER"),
    ]);
    expect(ranked.map(({ name, scenes }) => [name, numbers(scenes)])).toEqual([
      [
        "FERRY TERMINAL",
        [
          [2, 3],
          [5, 5],
          [7, 7],
        ],
      ],
      [
        "FERRY - ENGINE ROOM",
        [
          [4, 4],
          [6, 6],
        ],
      ],
      ["FERRY - WHEELHOUSE", [[1, 1]]],
    ]);
  });

  it("puts tied locations in the order they appear", () => {
    const headings = ["INT. PIER", "INT. ATTIC", "INT. HOLD", "EXT. ATTIC", "EXT. PIER"];
    const { ranked } = locationsOf(headings.map((text) => heading(text)));
    expect(ranked.map(({ name }) => name)).toEqual(["PIER", "ATTIC", "HOLD"]);
  });

  it("joins spellings that differ by case, spaces, accents or apostrophes, under the usual one", () => {
    const { ranked } = locationsOf([
      heading("INT. INÉS'S CAFÉ - DAY"),
      heading("int. inés’s  café - night"),
      heading("INT. INE\u0301S’S CAFE\u0301 - DAWN"),
      heading("INT. INES’S CAFE"),
    ]);
    expect(ranked.map(({ name, scenes }) => [name, scenesIn(scenes)])).toEqual([
      ["INÉS’S CAFÉ", 3],
      ["INES’S CAFE", 1],
    ]);
  });

  it("keeps empty headings and those without a location apart, so every scene is accounted for", () => {
    const elements = [
      transition("FADE IN:"),
      heading(""),
      heading("INT. FERRY - DAY"),
      heading("LATER"),
      heading("INT. - NIGHT"),
      heading("   "),
    ];
    const { ranked, empty, unread } = locationsOf(elements);
    expect(numbers(empty)).toEqual([
      [1, 1],
      [5, 5],
    ]);
    expect(numbers(unread)).toEqual([[3, 4]]);
    const placed = ranked.flatMap(({ scenes }) => scenes);
    expect(numbers(placed)).toEqual([[2, 2]]);
    expect(scenesIn([...placed, ...empty, ...unread])).toBe(totalsOf(elements).scenes);
  });

  it("finds none in a draft without headings", () => {
    expect(locationsOf([action("INT. FERRY - DAY")])).toEqual({
      ranked: [],
      empty: [],
      unread: [],
    });
  });
});

describe("a word count", () => {
  it.each([
    ["punctuation", "Wait... what?! — no.", 3],
    ["either apostrophe in a contraction", "Don't. Don’t.", 2],
    ["a hyphen between words", "A half-open door.", 4],
    ["words on separate lines", "TIDE\nTABLE", 2],
    ["numbers", "Route 66", 2],
    ["composed accents", "Café Zoë", 2],
    ["the same accents typed as marks", "Café Zoë".normalize("NFD"), 2],
    ["spaces alone", " \n ", 0],
  ])("takes %s as a reader would", (_, text, words) => {
    expect(wordCount(text)).toBe(words);
  });
});

const mapOf = (elements: readonly Element[]) => new ScriptMap(elements, paginate(elements));
const shownChange = (change: LengthChange) => {
  const lengths = (scenes: readonly SceneLength[]) =>
    scenes.map(({ number, lines }) => `${number}: ${lines}`).join(", ");
  if (change.kind === "ambiguous") {
    return `ambiguous ${lengths(change.from)} | ${lengths(change.to)}`;
  }
  if (change.kind === "removed") return `removed ${lengths([change.from])}`;
  if (change.kind === "added") return `added ${lengths([change.to])}`;
  return `${change.kind} ${lengths([change.from])} | ${lengths([change.to])}`;
};
const changesOf = (from: readonly Element[], to: readonly Element[]) =>
  lengthChanges(from, mapOf(to)).map(shownChange);

describe("length changes against another draft", () => {
  const steam = [heading("INT. KITCHEN - DAY"), action("Steam rises from the kettle.")];
  const washing = [heading("EXT. YARD - DAY"), action("Washing snaps on the line.")];
  const dust = [heading("INT. LOFT - DAY"), action("Dust hangs in the beams.")];
  const climbs = [heading("INT. STAIR - DAY"), action("She climbs past the window.")];

  it("gives both lengths of each matched scene, grown, cut or alike, by its number in each", () => {
    const from = [action("FADE IN:"), ...steam, ...washing, action("A gate.\nA dog."), ...dust];
    const to = [
      ...steam,
      action("It whistles.\nShe waits."),
      ...washing,
      action("A dog."),
      ...dust,
    ];
    expect(changesOf(from, to)).toEqual([
      "kept 1: 2 | 1: 4",
      "kept 2: 4 | 2: 3",
      "kept 3: 2 | 3: 2",
    ]);
    expect(lengthChanges(from, mapOf(to))[0]).toEqual({
      kind: "kept",
      from: { number: 1, heading: "INT. KITCHEN - DAY", page: 1, lines: 2 },
      to: { number: 1, heading: "INT. KITCHEN - DAY", page: 1, lines: 4 },
    });
  });

  it("finds no change in scenes that only fall across other page breaks", () => {
    const from = featureScript(60);
    const to = from.toSpliced(1, 0, ...Array.from({ length: 10 }, () => action("Rain.")));
    const changed = lengthChanges(from, mapOf(to)).flatMap((change) =>
      change.kind === "kept" && change.from.lines !== change.to.lines
        ? [[change.to.number, change.to.lines - change.from.lines]]
        : [],
    );
    expect(changed).toEqual([[1, 10]]);
  });

  it("measures a moved scene where it now stands, edited or not", () => {
    const from = [...steam, ...washing, ...dust, ...climbs];
    expect(changesOf(from, [...washing, ...dust, ...climbs, ...steam])).toEqual([
      "kept 2: 2 | 1: 2",
      "kept 3: 2 | 2: 2",
      "kept 4: 2 | 3: 2",
      "moved 1: 2 | 4: 2",
    ]);
    expect(
      changesOf(from, [...washing, ...dust, ...climbs, ...steam, action("It whistles.")]).at(-1),
    ).toBe("moved 1: 2 | 4: 3");
  });

  it("keeps added and removed scenes apart from growth, a removed one where it stood", () => {
    expect(changesOf([...steam, ...washing, ...dust], [...steam, ...climbs, ...dust])).toEqual([
      "kept 1: 2 | 1: 2",
      "removed 2: 2",
      "added 2: 2",
      "kept 3: 2 | 3: 2",
    ]);
  });

  it("measures the edited one of two scenes with the same heading", () => {
    const night = [heading("INT. KITCHEN - DAY"), action("The kettle is cold.")];
    expect(
      changesOf(
        [...steam, ...washing, ...night],
        [...steam, ...washing, ...night, action("Dark.")],
      ),
    ).toEqual(["kept 1: 2 | 1: 2", "kept 2: 2 | 2: 2", "kept 3: 2 | 3: 3"]);
  });

  it("measures nothing between identical scenes when any could be the one added", () => {
    expect(changesOf([...steam, ...washing], [...steam, ...washing, ...washing])).toEqual([
      "kept 1: 2 | 1: 2",
      "ambiguous 2: 2 | 2: 2, 3: 2",
    ]);
  });

  it("pairs scenes as a comparison of the same drafts does", () => {
    const from = featureScript(30);
    const starts = from.flatMap(({ type }, at) => (type === "sceneHeading" ? [at] : []));
    const cut = (first: number, last: number) => from.slice(starts[first], starts[last]);
    const to = [...cut(0, 4), ...cut(9, 12), ...cut(4, 7), action("Rain."), ...cut(12, 30)];
    const measured = lengthChanges(from, mapOf(to)).flatMap((change) => {
      if (change.kind === "moved") return [`moved ${change.from.number} to ${change.to.number}`];
      return change.kind === "removed" ? [`removed ${change.from.number}`] : [];
    });
    const compared = compareScripts(from, to).flatMap((change) => {
      if (change.kind === "moved" || change.kind === "movedAndChanged")
        return [`moved ${change.from.scene} to ${change.to.scene}`];
      return change.kind === "removed" ? [`removed ${change.from.scene}`] : [];
    });
    expect(measured).toEqual([
      "removed 8",
      "removed 9",
      "moved 5 to 8",
      "moved 6 to 9",
      "moved 7 to 10",
    ]);
    expect([...compared].sort()).toEqual([...measured].sort());
  });

  it("finds only additions or removals beside a draft without scenes, and nothing between two", () => {
    const bare = [action("Rain.")];
    expect(changesOf(bare, steam)).toEqual(["added 1: 2"]);
    expect(changesOf(steam, bare)).toEqual(["removed 1: 2"]);
    expect(changesOf(bare, bare)).toEqual([]);
  });
});
