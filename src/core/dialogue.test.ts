import { describe, expect, it } from "vitest";
import { reviewCue, speakersIn } from "./dialogue.ts";
import { dialogueScript } from "./fixtures/dialogue.ts";
import { action, cue, dialogue } from "./fixtures/scripts.ts";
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
