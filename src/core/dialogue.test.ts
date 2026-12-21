import { describe, expect, it } from "vitest";
import { renaming, reviewCue, speakersIn, speechInScene } from "./dialogue.ts";
import { dialogueScript } from "./fixtures/dialogue.ts";
import { action, cue, dialogue, heading, paren } from "./fixtures/scripts.ts";
import { paginate } from "./paginate.ts";
import { ScriptMap } from "./script-map.ts";

const { elements } = dialogueScript;
const map = new ScriptMap(elements, paginate(elements));

describe("dialogue review", () => {
  it("ranks speakers, counting extensions and equivalent names together but not similar names", () => {
    expect(speakersIn(map).map(({ name, speeches }) => [name, speeches.length])).toEqual([
      ["INÉS O’NEIL", 4],
      ["MARA", 3],
      ["JONAH", 1],
      ["MARAH", 1],
      ["MARA'S VOICE", 1],
    ]);
  });

  it("keeps authored speeches in order across forced and automatic breaks, starting at the cue", () => {
    expect(map.pageAt(19, 0)).toBe(2);
    expect(map.pageAt(24, elements[24]?.text.length ?? 0)).toBe(3);
    expect(speakersIn(map)[0]?.speeches).toEqual([
      { cue: 0, end: 2, scene: null, page: 1 },
      { cue: 10, end: 12, scene: 1, page: 1 },
      { cue: 17, end: 20, scene: 1, page: 1 },
      { cue: 23, end: 25, scene: 2, page: 2 },
    ]);
  });

  it("includes every parenthetical and identifies the other side of a dual pair", () => {
    const [, mara, jonah] = speakersIn(map);
    expect(mara?.speeches).toEqual([
      { cue: 3, end: 8, scene: 1, page: 1, dualWith: "JONAH", partner: { cue: 8, end: 10 } },
      { cue: 21, end: 23, scene: 2, page: 2 },
      { cue: 25, end: 27, scene: 2, page: 3 },
    ]);
    expect(jonah?.speeches).toEqual([
      { cue: 8, end: 10, scene: 1, page: 1, dualWith: "MARA", partner: { cue: 3, end: 8 } },
    ]);
  });

  it("groups accents composed by case folding and names a dual partner by their usual spelling", () => {
    const cast = [
      cue("ǰan o’neil"),
      dialogue("First."),
      cue("ǰan o’neil"),
      dialogue("Second."),
      cue("MARA"),
      dialogue("Third."),
      cue("J\u030CAN O'NEIL", { dual: true }),
      dialogue("Together."),
    ];
    const [jan, mara] = speakersIn(new ScriptMap(cast, paginate(cast)));
    expect(jan?.speeches).toHaveLength(3);
    expect(mara?.speeches[0]?.dualWith).toBe("ǰAN O’NEIL");
  });

  it("moves a review whose speech went to the speaker's next speech, or at the end to the last one left", () => {
    const left = [cue("MARA"), dialogue("One."), action("Rain."), cue("JONAH"), dialogue("Two.")];
    expect(reviewCue(left, 2, "mara")).toBe(0);
    expect(reviewCue(left, 0, "jonah")).toBe(3);
    expect(reviewCue(left, 2, "teo")).toBeUndefined();
  });

  it("lists nobody for action, orphan dialogue or cues without a name", () => {
    const quiet = [action("Hiss."), dialogue("Testing."), cue(" (V.O.)"), dialogue("One.")];
    expect(speakersIn(new ScriptMap(quiet, paginate(quiet)))).toEqual([]);
  });
});

describe("a speaker's speech in the current scene (brief, Dialogue review)", () => {
  const speeches = (script: typeof elements, name: string) =>
    speakersIn(new ScriptMap(script, paginate(script))).find((speaker) => speaker.name === name)
      ?.speeches ?? [];
  const cues = (found: ReturnType<typeof speechInScene>) => ({
    found: found.found?.cue,
    before: found.before?.cue,
    after: found.after?.cue,
  });

  it("finds the first speech in the scene, whether it is one side of a dual pair or continued", () => {
    const [ines, mara] = speakersIn(map);
    expect(cues(speechInScene(mara?.speeches ?? [], 1))).toEqual({ found: 3 });
    expect(cues(speechInScene(mara?.speeches ?? [], 2))).toEqual({ found: 21 });
    expect(cues(speechInScene(ines?.speeches ?? [], 1))).toEqual({ found: 10 });
    expect(cues(speechInScene(ines?.speeches ?? [], 2))).toEqual({ found: 23 });
  });

  it("treats the part before the first heading as its own scene", () => {
    const [ines, mara] = speakersIn(map);
    expect(cues(speechInScene(ines?.speeches ?? [], null))).toEqual({ found: 0 });
    expect(cues(speechInScene(mara?.speeches ?? [], null))).toEqual({ after: 3 });
  });

  it("finds the first speech anywhere in a script without headings", () => {
    const unheaded = [
      action("Hiss."),
      cue("ELIN"),
      dialogue("One."),
      cue("ELIN"),
      dialogue("Two."),
    ];
    expect(cues(speechInScene(speeches(unheaded, "ELIN"), null))).toEqual({ found: 1 });
  });

  it("offers the nearest speech on each side of a scene the speaker misses, where there is one", () => {
    const script = [
      cue("ELIN"),
      dialogue("Before."),
      heading("INT. ONE"),
      cue("ELIN"),
      dialogue("First."),
      cue("ELIN"),
      dialogue("Again."),
      heading("INT. TWO"),
      cue("JONAH"),
      dialogue("Silent."),
      heading("INT. THREE"),
      action("Rain."),
      heading("INT. FOUR"),
      cue("ELIN"),
      dialogue("Last."),
      heading("INT. FIVE"),
    ];
    const elin = speeches(script, "ELIN");
    expect(cues(speechInScene(elin, 2))).toEqual({ before: 5, after: 13 });
    expect(cues(speechInScene(elin, 3))).toEqual({ before: 5, after: 13 });
    expect(cues(speechInScene(elin, 5))).toEqual({ before: 13 });
    const jonah = speeches(script, "JONAH");
    expect(cues(speechInScene(jonah, 1))).toEqual({ after: 8 });
    expect(cues(speechInScene(jonah, null))).toEqual({ after: 8 });
    expect(cues(speechInScene(jonah, 4))).toEqual({ before: 8 });
    expect(cues(speechInScene([], 1))).toEqual({});
  });
});

describe("renaming a speaker (brief, Targeted rewrites)", () => {
  const SIGNAL = [
    action("signal"),
    heading("INT. SIGNAL HOUSE - DUSK"),
    action("A signal flashes."),
    cue("SIGNAL (V.O.)"),
    paren("(on signal)"),
    dialogue("That was the signal."),
    cue("  signal  (cont’d)"),
    dialogue("Signal."),
    cue("SIGNALMAN"),
    dialogue("Signal received."),
    cue("SIGNAL", { dual: true }),
    dialogue("Again."),
    cue("SIGNA\u0301L"),
    dialogue("Not the same name."),
    cue(" (O.S.)"),
    dialogue("Nobody."),
  ];

  it("finds every cue of the speaker, whatever its case, spacing, extension or side of a pair", () => {
    expect(renaming(SIGNAL, "signal", "Beacon")).toEqual({
      ok: true,
      name: "Beacon",
      from: { key: "signal", name: "SIGNAL" },
      to: { key: "beacon", name: "BEACON" },
      cues: [3, 6, 10],
    });
  });

  it("counts canonically equivalent spellings and either apostrophe as one speaker", () => {
    const cast = [cue("INE\u0301S O'NEIL"), dialogue("One."), cue("INÉS O’NEIL"), dialogue("Two.")];
    expect(renaming(cast, "inés o'neil", "INÉS")).toMatchObject({ ok: true, cues: [0, 2] });
  });

  it("trims the name and drops control characters, as a field's paste does", () => {
    expect(renaming(SIGNAL, "signal", "  BEA\u0007CON\t ")).toMatchObject({
      ok: true,
      name: "BEACON",
    });
  });

  it.each([
    ["an empty name", "   ", { kind: "empty" }],
    ["only control characters", "\u0001\u0002", { kind: "empty" }],
    ["a name on two lines", "BEA\nCON", { kind: "multiline" }],
    ["a name broken by a line separator", "BEA\u2028CON", { kind: "multiline" }],
    ["an extension", "BEACON (V.O.)", { kind: "parenthesised" }],
    ["a parenthesised name", "(BEACON)", { kind: "parenthesised" }],
    ["a lone closing parenthesis", "BEACON)", { kind: "parenthesised" }],
    ["the same name", "SIGNAL", { kind: "unchanged" }],
    ["the same name in other capitals", "Signal", { kind: "unchanged" }],
    ["another speaker's name", "signalman", { kind: "taken", speaker: "SIGNALMAN" }],
    [
      "a canonically equivalent name of another speaker",
      "SIGNÁL",
      { kind: "taken", speaker: "SIGNÁL" },
    ],
  ])("refuses %s", (_, typed, refusal) => {
    expect(renaming(SIGNAL, "signal", typed)).toEqual({ ok: false, refusal, cues: [3, 6, 10] });
  });

  it("refuses a speaker no cue names any more", () => {
    expect(renaming(SIGNAL, "beacon", "LAMP")).toEqual({
      ok: false,
      refusal: { kind: "gone" },
      cues: [],
    });
  });
});
