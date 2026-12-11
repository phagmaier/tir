import { isDeepStrictEqual } from "node:util";
import { type Command, EditorState, TextSelection } from "prosemirror-state";
import { describe, expect, it } from "vitest";
import type { Element } from "../core/model.ts";
import { toBlocks } from "../core/paginate-cuts.ts";
import { FORMATS } from "./command-records.ts";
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

describe("in every script of up to four elements, wherever the caret", () => {
  const cases = everyCaretInEveryShortScript();
  const withoutMark = ({ dual: _, ...rest }: Element) => rest;
  const withoutBreak = ({ pageBreakBefore: _, ...rest }: Element) => rest;

  it("Dual dialogue changes nothing but one cue's mark, and marks only a cue whose speech the page then sets beside the one before", () => {
    const wrong: Element[][] = [];
    let marked = 0;
    let cleared = 0;
    for (const { before, state } of cases) {
      const now = scriptAfter(state, dual.command);
      const changed = changedAt(before, now);
      if (changed.length === 0) continue;
      const cue = changed[0] as number;
      const was = before[cue] as Element;
      const expected = was.dual ? withoutMark(was) : { ...was, dual: true };
      const onThePage =
        was.dual || toBlocks(now).some((block) => block.kind === "dual" && block.right.cue === cue);
      if (changed.length > 1 || !isDeepStrictEqual(now[cue], expected) || !onThePage) {
        wrong.push(before);
      }
      if (was.dual) cleared++;
      else marked++;
    }
    expect(wrong).toEqual([]);
    expect({ marked, cleared }).toEqual({ marked: 1420, cleared: 14158 });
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

  it("Page break adds a break only where the page sets the same speeches side by side with it, and says where it cannot", () => {
    const wrong: Element[][] = [];
    let added = 0;
    let refused = 0;
    for (const { before, state, caretIn } of cases) {
      const was = before[caretIn] as Element;
      if (was.pageBreakBefore) continue;
      const now = scriptAfter(state, pageBreak.command);
      const changed = changedAt(before, now);
      if (changed.length === 0) {
        if (pageBreak.command(state)) wrong.push(before);
        refused++;
        continue;
      }
      added++;
      if (
        !isDeepStrictEqual(changed, [caretIn]) ||
        !isDeepStrictEqual(now[caretIn], { ...was, pageBreakBefore: true }) ||
        !isDeepStrictEqual(sideBySide(now), sideBySide(before))
      ) {
        wrong.push(before);
      }
    }
    expect(wrong).toEqual([]);
    expect({ added, refused }).toEqual({ added: 19937, refused: 1668 });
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
