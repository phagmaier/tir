import { isDeepStrictEqual } from "node:util";
import { type Command, EditorState, TextSelection } from "prosemirror-state";
import { describe, expect, it } from "vitest";
import { cue, dialogue } from "../core/fixtures/scripts.ts";
import type { Element } from "../core/model.ts";
import { toBlocks } from "../core/paginate-cuts.ts";
import { FORMATS } from "./command-records.ts";
import { run, show, stateOf } from "./editor-harness.ts";
import { fromDocument, toDocument } from "./editor-model.ts";

const format = (id: string) => FORMATS.find((each) => each.id === id) as (typeof FORMATS)[number];
const dual = format("dual");
const pageBreak = format("pageBreak");

const EITHER = [false, true];
const EVERY_ELEMENT: readonly Element[] = EITHER.flatMap((forced): Element[] => {
  const more: Partial<Element> = forced ? { pageBreakBefore: true } : {};
  return [
    { type: "action", text: "Rain.", ...more },
    { type: "character", text: "MAYA", ...more },
    { type: "character", text: "TOMÁS", dual: true, ...more },
    { type: "parenthetical", text: "(low)", ...more },
    { type: "dialogue", text: "Six.", ...more },
  ];
});

function everyScriptOf(length: number): Element[][] {
  if (length === 0) return [[]];
  return everyScriptOf(length - 1).flatMap((script) =>
    EVERY_ELEMENT.map((element) => [...script, element]),
  );
}

interface Case {
  readonly before: Element[];
  readonly state: EditorState;
  readonly caretIn: number;
}

function scriptAfter(state: EditorState, command: Command): Element[] {
  let next = state;
  command(state, (tr) => {
    next = state.apply(tr);
  });
  return fromDocument(next.doc);
}

function everyCaretInEveryShortScript(): Case[] {
  const cases: Case[] = [];
  for (const length of [1, 2, 3, 4]) {
    for (const before of everyScriptOf(length)) {
      const doc = toDocument(before);
      let pos = 0;
      for (let caretIn = 0; caretIn < length; caretIn++) {
        const selection = TextSelection.create(doc, pos + 1);
        cases.push({ before, state: EditorState.create({ doc, selection }), caretIn });
        pos += doc.child(caretIn).nodeSize;
      }
    }
  }
  return cases;
}

const changedAt = (before: readonly Element[], now: readonly Element[]) =>
  before.flatMap((element, i) => (isDeepStrictEqual(element, now[i]) ? [] : [i]));

const sideBySide = (elements: readonly Element[]) =>
  toBlocks(elements).flatMap((block) =>
    block.kind === "dual" ? [`${block.left.cue} beside ${block.right.cue}`] : [],
  );

const keepsEveryPair = (before: readonly Element[], now: readonly Element[]) =>
  sideBySide(before).every((pair) => sideBySide(now).includes(pair));

function cueOfSpeechHolding(script: readonly Element[], index: number): number | undefined {
  for (let i = index; i >= 0; i--) {
    const { type } = script[i] as Element;
    if (type === "character") return i;
    if (type !== "dialogue" && type !== "parenthetical") return undefined;
  }
  return undefined;
}

describe("in every script of up to four elements, wherever the caret", () => {
  const cases = everyCaretInEveryShortScript();
  const withoutMark = ({ dual: _, ...rest }: Element) => rest;
  const withoutBreak = ({ pageBreakBefore: _, ...rest }: Element) => rest;

  it("Dual dialogue changes nothing but one cue's mark, and marks only a cue whose speech the page then sets beside the one before, parting no pair", () => {
    const wrong: Element[][] = [];
    let marked = 0;
    let cleared = 0;
    for (const { before, state } of cases) {
      const now = scriptAfter(state, dual.command);
      const changed = changedAt(before, now);
      if (changed.length === 0) continue;
      const changedCue = changed[0] as number;
      const was = before[changedCue] as Element;
      const expected = was.dual ? withoutMark(was) : { ...was, dual: true };
      const onThePage =
        was.dual ||
        (keepsEveryPair(before, now) &&
          toBlocks(now).some((block) => block.kind === "dual" && block.right.cue === changedCue));
      if (changed.length > 1 || !isDeepStrictEqual(now[changedCue], expected) || !onThePage) {
        wrong.push(before);
      }
      if (was.dual) cleared++;
      else marked++;
    }
    expect(wrong).toEqual([]);
    expect({ marked, cleared }).toEqual({ marked: 2228, cleared: 14158 });
  });

  it("Dual dialogue shows pressed exactly where it then clears a cue's mark", () => {
    const wrong = cases.filter(({ before, state }) => {
      const now = scriptAfter(state, dual.command);
      return dual.active(state) !== changedAt(before, now).some((cue) => before[cue]?.dual);
    });
    expect(wrong.map(({ before }) => before)).toEqual([]);
  });

  it("Dual dialogue can apply exactly where it then changes a mark", () => {
    const wrong = cases.filter(
      ({ before, state }) =>
        dual.command(state) !== changedAt(before, scriptAfter(state, dual.command)).length > 0,
    );
    expect(wrong.map(({ before }) => before)).toEqual([]);
  });

  it("Dual dialogue refuses only where no one mark would set the caret's speech beside a neighbour, parting no pair", () => {
    const wrong = cases.filter(({ before, state, caretIn }) => {
      const speech = cueOfSpeechHolding(before, caretIn);
      if (dual.command(state) || speech === undefined) return false;
      return before.some((element, at) => {
        if (element.type !== "character" || element.dual) return false;
        const now = before.with(at, { ...element, dual: true });
        const pairsTheSpeech = sideBySide(now).some(
          (pair) =>
            !sideBySide(before).includes(pair) &&
            (pair.startsWith(`${speech} beside `) || pair.endsWith(` beside ${speech}`)),
        );
        return pairsTheSpeech && keepsEveryPair(before, now);
      });
    });
    expect(wrong.map(({ before }) => before)).toEqual([]);
  });

  it("Page break adds a break exactly where the page sets the same speeches side by side with it, and says where it cannot", () => {
    const wrong: Element[][] = [];
    for (const { before, state, caretIn } of cases) {
      const was = before[caretIn] as Element;
      if (was.pageBreakBefore) continue;
      const withBreak = before.with(caretIn, { ...was, pageBreakBefore: true });
      const applies = isDeepStrictEqual(sideBySide(withBreak), sideBySide(before));
      const now = scriptAfter(state, pageBreak.command);
      if (
        pageBreak.command(state) !== applies ||
        !isDeepStrictEqual(now, applies ? withBreak : before)
      ) {
        wrong.push(before);
      }
    }
    expect(wrong).toEqual([]);
  });

  it("Page break always takes away a break that is there", () => {
    const wrong = cases.filter(({ before, state, caretIn }) => {
      const was = before[caretIn] as Element;
      if (!was.pageBreakBefore) return false;
      const now = scriptAfter(state, pageBreak.command);
      return (
        !isDeepStrictEqual(changedAt(before, now), [caretIn]) ||
        !isDeepStrictEqual(now[caretIn], withoutBreak(was))
      );
    });
    expect(wrong.map(({ before }) => before)).toEqual([]);
  });
});

describe("Dual dialogue", () => {
  const leeBetween = (...after: Element[]) => [
    cue("MAYA"),
    dialogue("Six."),
    cue("LEE|"),
    dialogue("Seven."),
    ...after,
  ];

  it("sets the next speech beside the caret's", () => {
    const script = leeBetween(cue("TOMÁS"), dialogue("Eight."));
    expect(show(run(stateOf(script), dual.command))).toEqual(
      script.with(4, cue("TOMÁS", { dual: true })),
    );
  });

  it("sets the caret's speech beside the one before when the next is already beside another", () => {
    const script = leeBetween(
      cue("TOMÁS"),
      dialogue("Eight."),
      cue("ANA", { dual: true }),
      dialogue("Nine."),
    );
    expect(show(run(stateOf(script), dual.command))).toEqual(
      script.with(2, cue("LEE|", { dual: true })),
    );
  });

  it("sets the caret's speech beside a speech whose own mark the page ignores", () => {
    const script = [
      cue("TOMÁS", { dual: true }),
      dialogue("Eight."),
      cue("MAYA|"),
      dialogue("Six."),
    ];
    expect(show(run(stateOf(script), dual.command))).toEqual(
      script.with(2, cue("MAYA|", { dual: true })),
    );
  });
});
